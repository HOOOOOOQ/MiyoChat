import 'dart:async';
import 'dart:convert';

import 'package:web_socket_channel/web_socket_channel.dart';

import '../config/app_config.dart';

enum RealtimeStatus { disconnected, connecting, connected, reconnecting }

/// Klien WebSocket MiyoChat.
///
/// - Autentikasi lewat PESAN PERTAMA `{event:"auth", data:{token}}` — token
///   tidak pernah masuk URL (tidak muncul di log proxy).
/// - Reconnect exponential backoff + jitter.
/// - Antrean maksimal 50 paket selama offline.
/// - Ping aplikasi tiap 25 detik sebagai pelengkap heartbeat server.
class RealtimeService {
  final _events = StreamController<Map<String, dynamic>>.broadcast();
  final _status = StreamController<RealtimeStatus>.broadcast();

  WebSocketChannel? _channel;
  StreamSubscription? _subscription;
  Timer? _retryTimer;
  Timer? _pingTimer;

  String? _token;
  bool _manualClose = false;
  int _attempt = 0;
  RealtimeStatus _current = RealtimeStatus.disconnected;
  final List<String> _queue = [];

  Stream<Map<String, dynamic>> get events => _events.stream;
  Stream<RealtimeStatus> get status => _status.stream;
  RealtimeStatus get currentStatus => _current;

  void connect(String token) {
    _token = token;
    _manualClose = false;
    _open();
  }

  void _setStatus(RealtimeStatus status) {
    if (_current == status) return;
    _current = status;
    _status.add(status);
  }

  void _open() {
    if (_token == null) return;
    _setStatus(_attempt == 0 ? RealtimeStatus.connecting : RealtimeStatus.reconnecting);
    try {
      final channel = WebSocketChannel.connect(Uri.parse(AppConfig.wsBaseUrl));
      _channel = channel;
      _subscription = channel.stream.listen(
        _onData,
        onError: (_) => _scheduleReconnect(),
        onDone: _scheduleReconnect,
        cancelOnError: true,
      );
      // Autentikasi sebagai pesan pertama setelah koneksi terbuka.
      channel.sink.add(jsonEncode({
        'event': 'auth',
        'data': {'token': _token},
      }));
    } catch (_) {
      _scheduleReconnect();
    }
  }

  void _onData(dynamic raw) {
    Map<String, dynamic> packet;
    try {
      packet = jsonDecode(raw as String) as Map<String, dynamic>;
    } catch (_) {
      return;
    }
    final event = packet['event'] as String?;
    if (event == 'connected') {
      _attempt = 0;
      _setStatus(RealtimeStatus.connected);
      _flush();
      _startPing();
    }
    if (event == 'error') {
      final code = (packet['data'] as Map?)?['code'];
      if (code == 'UNAUTHORIZED') {
        close();
        return;
      }
    }
    _events.add(packet);
  }

  void _scheduleReconnect() {
    if (_manualClose) {
      _setStatus(RealtimeStatus.disconnected);
      return;
    }
    if (_retryTimer?.isActive ?? false) return; // sudah dijadwalkan, jangan dobel
    _stopPing();
    // Lepas listener & saluran lama TANPA memicu onDone lagi (cancelOnError).
    final oldSub = _subscription;
    _subscription = null;
    unawaited(oldSub?.cancel());
    final oldChannel = _channel;
    _channel = null;
    if (oldChannel != null) {
      unawaited(Future<void>(() => oldChannel.sink.close()).catchError((_) {}));
    }
    _attempt += 1;
    final base = 800 * (1 << (_attempt - 1).clamp(0, 5));
    final delayMs = (base.clamp(800, 20000) * (0.8 + 0.4 * (DateTime.now().millisecond / 1000)))
        .round();
    _setStatus(RealtimeStatus.reconnecting);
    _retryTimer?.cancel();
    _retryTimer = Timer(Duration(milliseconds: delayMs), _open);
  }

  void _startPing() {
    _stopPing();
    _pingTimer = Timer.periodic(const Duration(seconds: 25), (_) {
      send('ping', {'t': DateTime.now().millisecondsSinceEpoch});
    });
  }

  void _stopPing() {
    _pingTimer?.cancel();
    _pingTimer = null;
  }

  void _flush() {
    if (_current != RealtimeStatus.connected) return;
    while (_queue.isNotEmpty) {
      _channel?.sink.add(_queue.removeAt(0));
    }
  }

  void send(String event, Map<String, dynamic> data) {
    final payload = jsonEncode({'event': event, 'data': data});
    if (_current == RealtimeStatus.connected) {
      _channel?.sink.add(payload);
      return;
    }
    // Ping tidak perlu diantre: saat tersambung kembali akan dikirim ulang.
    if (event == 'ping') return;
    if (_queue.length >= 50) _queue.removeAt(0); // buang yang paling lama
    _queue.add(payload);
  }

  /// Kirim pesan dan tunggu `chat:ack` dengan clientMessageId yang sama.
  /// Bila ACK tidak datang dalam [timeout], pemanggil harus fallback ke REST.
  Future<void> sendWithAck(
    String event,
    Map<String, dynamic> data, {
    Duration timeout = const Duration(seconds: 10),
  }) {
    final rawId = data['clientMessageId'];
    if (rawId is! String || rawId.isEmpty) {
      return Future.error(ArgumentError('clientMessageId wajib berupa String'));
    }
    final clientMessageId = rawId;
    final completer = Completer<void>();
    late StreamSubscription subscription;
    final timer = Timer(timeout, () {
      subscription.cancel();
      if (!completer.isCompleted) {
        completer.completeError(TimeoutException('ACK tidak diterima'));
      }
    });
    subscription = _events.stream.listen((packet) {
      if (packet['event'] == 'chat:ack' &&
          (packet['data'] as Map?)?['clientMessageId'] == clientMessageId) {
        timer.cancel();
        subscription.cancel();
        if (!completer.isCompleted) completer.complete();
      }
    });
    send(event, data);
    return completer.future;
  }

  void close() {
    _manualClose = true;
    _retryTimer?.cancel();
    _stopPing();
    _subscription?.cancel();
    _channel?.sink.close();
    _channel = null;
    _queue.clear();
    _setStatus(RealtimeStatus.disconnected);
  }

  void dispose() {
    close();
    _events.close();
    _status.close();
  }
}
