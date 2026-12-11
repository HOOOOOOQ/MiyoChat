import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:uuid/uuid.dart';

import '../models/models.dart';
import '../services/api_service.dart';
import '../services/e2ee_service.dart';
import '../services/realtime_service.dart';

/// State chat: daftar percakapan, pesan aktif, indikator mengetik, kehadiran,
/// dan pengiriman pesan E2EE (optimistic + ACK + fallback REST).
class ChatController extends ChangeNotifier {
  final RealtimeService realtime = RealtimeService();
  final _uuid = const Uuid();

  String? myUserId;
  List<ConversationSummary> conversations = [];
  final Map<String, List<ChatMessage>> _messages = {};
  final Map<String, RecipientKey> _keyCache = {};
  final Map<String, DateTime> typingUntil = {};
  final Set<String> online = {};
  final Map<String, String> unread = {};

  String? activeConversationId;
  RealtimeStatus connection = RealtimeStatus.disconnected;
  String? error;
  bool loadingConversations = false;

  StreamSubscription? _eventSub;
  StreamSubscription? _statusSub;

  List<ChatMessage> messagesFor(String conversationId) =>
      _messages[conversationId] ?? const [];

  ConversationSummary? get activeConversation {
    for (final conversation in conversations) {
      if (conversation.id == activeConversationId) return conversation;
    }
    return null;
  }

  bool peerIsTyping(String conversationId) {
    final until = typingUntil[conversationId];
    return until != null && until.isAfter(DateTime.now());
  }

  /// Dipanggil setelah login: muat percakapan lalu sambungkan realtime.
  Future<void> start({required String userId, required String token}) async {
    myUserId = userId;
    _eventSub ??= realtime.events.listen(_onEvent);
    _statusSub ??= realtime.status.listen((status) {
      connection = status;
      notifyListeners();
    });
    realtime.connect(token);
    await refreshConversations();
  }

  Future<void> stop() async {
    await _eventSub?.cancel();
    await _statusSub?.cancel();
    _eventSub = null;
    _statusSub = null;
    realtime.close();
    conversations = [];
    _messages.clear();
    activeConversationId = null;
    notifyListeners();
  }

  // ----------------------------- Realtime ---------------------------------

  Future<void> _onEvent(Map<String, dynamic> packet) async {
    final event = packet['event'] as String?;
    final data = (packet['data'] as Map?)?.cast<String, dynamic>() ?? const {};
    switch (event) {
      case 'chat:receive':
        final raw = (data['message'] as Map).cast<String, dynamic>();
        final message = ChatMessage.fromJson(raw);
        final decrypted = await _decryptMessage(message);
        _appendMessage(decrypted);
        realtime.send('message:delivered', {
          'conversationId': message.conversationId,
          'messageId': message.id,
        });
        if (message.conversationId == activeConversationId) {
          realtime.send('message:read', {
            'conversationId': message.conversationId,
            'messageId': message.id,
          });
          unread[message.conversationId] = '0';
        }
        notifyListeners();
        break;
      case 'message:read':
        _patchMessage(data['conversationId'] as String?, data['messageId'] as String?,
            (message) {
          final readers = {...message.readBy, data['userId'] as String};
          return message.copyWith(readBy: readers.toList());
        });
        _updateSummaryRead(data['conversationId'] as String?, true);
        break;
      case 'message:delivered':
        _patchMessage(data['conversationId'] as String?, data['messageId'] as String?,
            (message) {
          final delivered = {...message.deliveredBy, data['userId'] as String};
          return message.copyWith(deliveredBy: delivered.toList());
        });
        break;
      case 'typing:start':
        typingUntil[data['conversationId'] as String] =
            DateTime.now().add(const Duration(seconds: 4));
        notifyListeners();
        break;
      case 'typing:stop':
        typingUntil[data['conversationId'] as String] = DateTime.now();
        notifyListeners();
        break;
      case 'presence':
        final userId = data['userId'] as String?;
        if (userId == null) break;
        if (data['online'] == true) {
          online.add(userId);
        } else {
          online.remove(userId);
        }
        notifyListeners();
        break;
      case 'error':
        error = (data['message'] as String?) ?? 'Kesalahan realtime';
        notifyListeners();
        break;
    }
  }

  // --------------------------- Percakapan ----------------------------------

  Future<void> refreshConversations() async {
    loadingConversations = true;
    notifyListeners();
    try {
      final result = await ApiService.instance.get('/conversations') as Map<String, dynamic>;
      final list = (result['conversations'] as List)
          .map((item) => ConversationSummary.fromJson(item as Map<String, dynamic>))
          .toList();
      conversations = await Future.wait(list.map(_decryptSummary));
      for (final conversation in conversations) {
        unread[conversation.id] = conversation.unreadCount.toString();
      }
    } on ApiException catch (exception) {
      error = exception.message;
    } finally {
      loadingConversations = false;
      notifyListeners();
    }
  }

  Future<ConversationSummary> _decryptSummary(ConversationSummary summary) async {
    // Server menyertakan ciphertext pesan terakhir khusus untuk perangkat ini.
    if (summary.lastCiphertext == null || summary.lastNonce == null) return summary;
    final plaintext = await E2eeService.instance.decrypt(
      CipherEnvelope(ciphertext: summary.lastCiphertext!, nonce: summary.lastNonce!),
    );
    if (plaintext == null) {
      return summary.copyWith(lastText: '🔒 Pesan terenkripsi');
    }
    try {
      final parsed = jsonDecode(plaintext) as Map<String, dynamic>;
      final media = parsed['m'] == null
          ? null
          : MessageMedia.fromJson((parsed['m'] as Map).cast<String, dynamic>());
      return summary.copyWith(
        lastText: (parsed['t'] as String?) ?? media?.name ?? 'Lampiran',
        lastIsMedia: media != null,
      );
    } catch (_) {
      return summary.copyWith(lastText: plaintext);
    }
  }

  Future<void> openConversation(String conversationId) async {
    activeConversationId = conversationId;
    unread[conversationId] = '0';
    typingUntil.remove(conversationId);
    notifyListeners();
    if ((_messages[conversationId] ?? []).isEmpty) {
      await loadMessages(conversationId);
    }
    await markRead(conversationId);
  }

  Future<void> loadMessages(String conversationId, {String? before}) async {
    try {
      final result = await ApiService.instance.get(
        '/conversations/$conversationId/messages',
        query: {'limit': '30', if (before != null) 'before': before},
      ) as Map<String, dynamic>;
      final list = <ChatMessage>[];
      for (final raw in result['messages'] as List) {
        list.add(await _decryptMessage(
            ChatMessage.fromJson((raw as Map).cast<String, dynamic>())));
      }
      list.sort((a, b) => a.createdAt.compareTo(b.createdAt));
      final existing = _messages[conversationId] ?? [];
      final byId = {for (final message in existing) message.id: message};
      for (final message in list) {
        byId.putIfAbsent(message.id, () => message);
      }
      final merged = byId.values.toList()
        ..sort((a, b) => a.createdAt.compareTo(b.createdAt));
      _messages[conversationId] = merged;
      notifyListeners();
    } on ApiException catch (exception) {
      error = exception.message;
      notifyListeners();
    }
  }

  /// Membuat/membuka percakapan langsung dengan [username].
  /// Mengembalikan id percakapan agar pemanggil bisa langsung membukanya.
  Future<String> startChatWith(String username) async {
    final result = await ApiService.instance.post('/conversations/direct',
        body: {'username': username}) as Map<String, dynamic>;
    final conversation = (result['conversation'] as Map).cast<String, dynamic>();
    final peer = Peer.fromJson((conversation['peer'] as Map).cast<String, dynamic>());
    final summary = ConversationSummary(
      id: conversation['id'] as String,
      peer: peer,
      lastAt: DateTime.now(),
    );
    if (!conversations.any((c) => c.id == summary.id)) {
      conversations = [summary, ...conversations];
    }
    notifyListeners();
    return summary.id;
  }

  // ----------------------------- Pesan -------------------------------------

  Future<ChatMessage> _decryptMessage(ChatMessage message) async {
    if (message.ciphertext == null) return message;
    final plaintext = await E2eeService.instance.decrypt(message.ciphertext);
    if (plaintext == null) {
      return message.copyWith(text: '🔒 Pesan terenkripsi untuk perangkat lain');
    }
    try {
      final parsed = jsonDecode(plaintext) as Map<String, dynamic>;
      final media = parsed['m'] == null
          ? null
          : MessageMedia.fromJson((parsed['m'] as Map).cast<String, dynamic>());
      return message.copyWith(
        text: parsed['t'] as String? ?? (media != null ? media.name : null),
        media: media,
      );
    } catch (_) {
      // Pesan versi lama bisa berupa plaintext JSON sederhana.
      return message.copyWith(text: plaintext);
    }
  }

  Future<List<RecipientKey>> _recipients(String conversationId) async {
    final result = await ApiService.instance
        .get('/e2ee/keys', query: {'conversationId': conversationId}) as Map<String, dynamic>;
    final keys = (result['keys'] as List)
        .map((json) => RecipientKey.fromJson((json as Map).cast<String, dynamic>()))
        .where((key) => key.algorithm == 'x25519')
        .toList();
    for (final key in keys) {
      _keyCache[key.deviceId] = key;
    }
    return keys;
  }

  Future<void> sendText(String conversationId, String text) async {
    final clean = text.trim();
    if (clean.isEmpty) return;
    await _send(conversationId, content: {'t': clean});
  }

  Future<void> sendFile({
    required String conversationId,
    required String filename,
    required String mimeType,
    required List<int> bytes,
  }) async {
    if (bytes.length > 10 * 1024 * 1024) {
      throw ApiException(0, 'Ukuran file maksimal 10 MB');
    }
    // 1) enkripsi file di klien, 2) unggah blob terenkripsi,
    // 3) kunci file ikut di dalam pesan E2EE.
    final encryptedFile = await E2eeService.instance.encryptBytes(bytes);
    final upload = await ApiService.instance.upload(
      '/media',
      bytes: encryptedFile.bytes,
      filename: '${_uuid.v4()}.bin',
      fields: {'conversationId': conversationId, 'encrypted': 'true'},
    ) as Map<String, dynamic>;
    await _send(conversationId, content: {
      't': filename,
      'm': {
        'url': upload['url'],
        'name': filename,
        'mime': mimeType,
        'size': bytes.length,
        'keyB64': encryptedFile.keyBase64,
        'ivB64': encryptedFile.ivBase64,
        'msgMacB64': encryptedFile.macBase64,
      },
    });
  }

  Future<void> _send(String conversationId, {required Map<String, dynamic> content}) async {
    final recipients = await _recipients(conversationId);
    if (recipients.isEmpty) {
      throw ApiException(0, 'Belum ada perangkat penerima dengan kunci E2EE');
    }
    final envelopes =
        await E2eeService.instance.encryptForDevices(jsonEncode(content), recipients);
    if (envelopes.isEmpty) {
      throw ApiException(0, 'Tidak ada perangkat penerima yang kompatibel dengan kunci ini');
    }

    final clientMessageId = _uuid.v4();
    final isMedia = content.containsKey('m');
    final local = ChatMessage(
      id: 'local-$clientMessageId',
      conversationId: conversationId,
      senderId: myUserId ?? 'me',
      kind: isMedia ? 'media' : 'text',
      ciphertext: null,
      clientMessageId: clientMessageId,
      deliveredBy: const [],
      readBy: const [],
      createdAt: DateTime.now(),
      text: content['t'] as String?,
      media: isMedia
          ? MessageMedia.fromJson((content['m'] as Map).cast<String, dynamic>())
          : null,
      pending: true,
    );
    _appendMessage(local);
    _bumpConversation(conversationId, local);
    notifyListeners();

    final payload = {
      'conversationId': conversationId,
      'clientMessageId': clientMessageId,
      'kind': isMedia ? 'media' : 'text',
      'hasMedia': isMedia,
      if (isMedia) 'hint': 'media',
      'ciphertexts': envelopes.map((deviceId, envelope) => MapEntry(deviceId, envelope.toJson())),
    };

    try {
      if (connection == RealtimeStatus.connected) {
        await realtime.sendWithAck('chat:send', payload);
      } else {
        await ApiService.instance.post('/messages', body: payload);
      }
      _patchLocal(local.id, (message) => message.copyWith(pending: false));
    } catch (_) {
      // Fallback REST bila WS putus/ACK tidak datang.
      try {
        await ApiService.instance.post('/messages', body: payload);
        _patchLocal(local.id, (message) => message.copyWith(pending: false));
      } catch (exception) {
        _patchLocal(local.id, (message) => message.copyWith(pending: false, failed: true));
        // Jangan pakai nama `error`: itu field state (final), bukan variabel lokal.
        error = exception is ApiException ? exception.message : 'Gagal mengirim pesan';
      }
    }
    notifyListeners();
  }

  Future<void> retry(ChatMessage message) async {
    if (message.text == null) return;
    await sendText(message.conversationId, message.text!);
  }

  Future<void> markRead(String conversationId, {String? messageId}) async {
    realtime.send('message:read', {
      'conversationId': conversationId,
      if (messageId != null) 'messageId': messageId,
    });
    unread[conversationId] = '0';
    try {
      await ApiService.instance.post('/conversations/$conversationId/read',
          body: {if (messageId != null) 'messageId': messageId});
    } on ApiException {
      // offline: status lokal tetap 0 sampai sinkron berikutnya
    }
    notifyListeners();
  }

  void notifyTyping(String conversationId, bool typing) {
    realtime.send(typing ? 'typing:start' : 'typing:stop', {'conversationId': conversationId});
  }

  // ----------------------------- Helper ------------------------------------

  void _appendMessage(ChatMessage message) {
    final list = List<ChatMessage>.from(_messages[message.conversationId] ?? []);
    // Ganti pesan lokal (optimistic) dengan padanan server bila ada,
    // dicocokkan lewat clientMessageId.
    if (message.clientMessageId != null) {
      final index = list.indexWhere((m) =>
          m.id.startsWith('local-') && m.clientMessageId == message.clientMessageId);
      if (index >= 0) {
        list[index] = message;
        list.sort((a, b) => a.createdAt.compareTo(b.createdAt));
        _messages[message.conversationId] = list;
        return;
      }
    }
    if (list.any((m) => m.id == message.id)) return;
    list.add(message);
    list.sort((a, b) => a.createdAt.compareTo(b.createdAt));
    _messages[message.conversationId] = list;
  }

  void _patchMessage(
      String? conversationId, String? messageId, ChatMessage Function(ChatMessage) patch) {
    if (conversationId == null) return;
    final list = _messages[conversationId];
    if (list == null) return;
    _messages[conversationId] = list
        .map((message) => message.id == messageId ? patch(message) : message)
        .toList();
    notifyListeners();
  }

  void _patchLocal(String localId, ChatMessage Function(ChatMessage) patch) {
    for (final entry in _messages.entries) {
      _messages[entry.key] = entry.value
          .map((message) => message.id == localId ? patch(message) : message)
          .toList();
    }
  }

  void _bumpConversation(String conversationId, ChatMessage message) {
    conversations = conversations.map((conversation) {
      if (conversation.id != conversationId) return conversation;
      return conversation.copyWith(
        lastText: message.text,
        lastAt: message.createdAt,
        lastSenderId: message.senderId,
        lastIsMedia: message.kind == 'media',
      );
    }).toList();
    conversations.sort((a, b) => (b.lastAt ?? DateTime(0)).compareTo(a.lastAt ?? DateTime(0)));
  }

  void _updateSummaryRead(String? conversationId, bool readByPeer) {
    if (conversationId == null) return;
    conversations = conversations.map((conversation) {
      if (conversation.id != conversationId) return conversation;
      if (conversation.lastSenderId != myUserId) return conversation;
      return conversation.copyWith(lastReadByPeer: readByPeer);
    }).toList();
  }

  void clearError() {
    error = null;
    notifyListeners();
  }

  @override
  void dispose() {
    realtime.dispose();
    _eventSub?.cancel();
    _statusSub?.cancel();
    super.dispose();
  }
}

