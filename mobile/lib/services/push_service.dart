import 'dart:async';
import 'dart:ui' show Color;

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';

import 'api_service.dart';
import 'secure_store.dart';

/// Push notification MiyoChat (FCM).
///
/// Aturan penting:
///  1. **Tidak boleh crash tanpa `google-services.json`.** File itu dibuat
///     hanya saat build CI yang punya secret. Build lokal tanpa file tersebut
///     harus tetap jalan (push nonaktif), bukan gagal di layar hitam.
///     Caranya: Firebase diinisialisasi di dalam try/catch, dan setiap metode
///     publik langsung keluar bila [available] == false.
///  2. Isi notifikasi GENERIK (server tidak bisa membaca pesan karena E2EE).
///  3. Token FCM hanya dikirim ke server setelah login; token dihapus saat
///     logout agar perangkat tidak menerima notifikasi akun sebelumnya.
class PushService {
  PushService._();
  static final PushService instance = PushService._();

  /// Channel yang sama dengan `patch_android.sh`
  /// (`default_notification_channel_id=miyochat_messages`). Harus identik,
  /// kalau tidak Android memakai channel default tanpa ikon brand.
  static const String channelId = 'miyochat_messages';
  static const String channelName = 'Pesan MiyoChat';
  static const String channelDescription = 'Notifikasi pesan baru (isi disembunyikan)';

  final _local = FlutterLocalNotificationsPlugin();

  /// Dipancarkan SETIAP kali pengguna mengetuk notifikasi (foreground lokal,
  /// background, maupun cold start). Root widget mendengarkan stream ini agar
  /// chat langsung terbuka tanpa perlu memulai ulang aplikasi.
  final _openController = StreamController<String>.broadcast();

  /// Aliran percakapan yang harus dibuka karena ketukan notifikasi.
  Stream<String> get onOpenConversation => _openController.stream;

  StreamSubscription<String>? _tokenSub;
  StreamSubscription<RemoteMessage>? _messageSub;
  StreamSubscription<RemoteMessage>? _openedSub;

  bool _initialized = false;
  bool _available = false;
  String? _pendingConversationId;

  /// True bila Firebase benar-benar siap (google-services.json ada + init OK).
  bool get available => _available;

  /// Catat + pancarkan permintaan membuka percakapan.
  /// Disimpan juga di [_pendingConversationId] untuk kasus cold start: saat
  /// notifikasi diketuk, widget root belum tentu sudah berlangganan stream.
  void _emitOpen(String conversationId) {
    if (conversationId.isEmpty) return;
    _pendingConversationId = conversationId;
    if (!_openController.isClosed) _openController.add(conversationId);
  }

  /// Percakapan yang harus dibuka karena pengguna mengetuk notifikasi.
  /// Diambil SEKALI oleh root widget setelah navigator siap.
  String? takePendingConversation() {
    final value = _pendingConversationId;
    _pendingConversationId = null;
    return value;
  }

  /// Dipanggil sekali dari `main()`. Tidak pernah melempar exception.
  Future<void> initialize() async {
    if (_initialized) return;
    _initialized = true;
    // `defaultTargetPlatform` dipakai, bukan `Platform.isAndroid` dari
    // dart:io, supaya berkas ini tetap bisa dikompilasi untuk web/desktop
    // (tes `flutter test` berjalan di VM, bukan Android).
    if (kIsWeb || defaultTargetPlatform != TargetPlatform.android) {
      // Proyek ini hanya mengonfigurasi Android; platform lain tidak diinisialisasi.
      return;
    }
    try {
      if (Firebase.apps.isEmpty) {
        await Firebase.initializeApp();
      }
      await _initLocalNotifications();
      _available = true;
      _listenOpenedFromBackground();
    } catch (error) {
      // Penyebab paling umum: google-services.json tidak ada / package salah.
      _available = false;
      debugPrint('[push] dinonaktifkan: $error');
    }
  }

  Future<void> _initLocalNotifications() async {
    const androidInit = AndroidInitializationSettings('ic_stat_miyo');
    await _local.initialize(
      const InitializationSettings(android: androidInit),
      onDidReceiveNotificationResponse: _onLocalTap,
    );

    const channel = AndroidNotificationChannel(
      channelId,
      channelName,
      description: channelDescription,
      importance: Importance.high,
      playSound: true,
    );
    await _local
        .resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>()
        ?.createNotificationChannel(channel);
  }

  void _onLocalTap(NotificationResponse response) {
    final conversationId = response.payload;
    if (conversationId != null) _emitOpen(conversationId);
  }

  /// Notifikasi yang diketuk saat aplikasi benar-benar tertutup.
  void _listenOpenedFromBackground() {
    FirebaseMessaging.instance.getInitialMessage().then((message) {
      final id = message?.data['conversationId'];
      if (id is String) _emitOpen(id);
    }).catchError((_) {});
  }

  /// Minta izin POST_NOTIFICATIONS (Android 13+) dan siapkan listener.
  /// Dipanggil setelah login berhasil.
  Future<bool> requestPermission() async {
    if (!_available) return false;
    try {
      final settings = await FirebaseMessaging.instance.requestPermission(
        alert: true,
        badge: true,
        sound: true,
      );
      return settings.authorizationStatus == AuthorizationStatus.authorized ||
          settings.authorizationStatus == AuthorizationStatus.provisional;
    } catch (error) {
      debugPrint('[push] permintaan izin gagal: $error');
      return false;
    }
  }

  /// Ambil token FCM lalu kirim ke server (`POST /devices/push-token`).
  /// Juga memasang listener refresh dan notifikasi foreground.
  Future<void> registerForUser() async {
    if (!_available) return;
    try {
      final granted = await requestPermission();
      if (!granted) {
        debugPrint('[push] izin notifikasi ditolak pengguna');
        return;
      }
      // Token hanya tersedia di Android/iOS.
      final token = await FirebaseMessaging.instance.getToken();
      // Simpan agar logout bisa menghapus token yang SAMA (token bisa berubah
      // setelah refresh, jadi yang disimpan adalah nilai terakhir).
      if (token != null) {
        try {
          await SecureStore.instance.savePushToken(token);
        } catch (error) {
          // Tanpa cache lokal, logout tidak bisa menghapus token ini nanti —
          // catat saja, jangan sampai registrasi ikut gagal.
          debugPrint('[push] token tidak bisa disimpan: $error');
        }
        await _sendToken(token);
      }
      _listenRefresh();
      _listenForeground();
    } catch (error) {
      debugPrint('[push] registrasi gagal: $error');
    }
  }

  Future<void> _sendToken(String token) async {
    try {
      await ApiService.instance.post('/devices/push-token', body: {
        'token': token,
        'platform': 'android',
      });
    } catch (error) {
      // Jangan mengganggu pengguna: push bersifat pelengkap.
      debugPrint('[push] server menolak token: $error');
    }
  }

  void _listenRefresh() {
    _tokenSub?.cancel();
    _tokenSub = FirebaseMessaging.instance.onTokenRefresh.listen((token) async {
      try {
        await SecureStore.instance.savePushToken(token);
      } catch (error) {
        debugPrint('[push] token refresh tidak bisa disimpan: $error');
      }
      await _sendToken(token);
    });
  }

  /// FCM TIDAK menampilkan notifikasi saat aplikasi di foreground di Android,
  /// jadi kita render sendiri lewat flutter_local_notifications.
  void _listenForeground() {
    _messageSub?.cancel();
    _messageSub = FirebaseMessaging.onMessage.listen((message) async {
      final conversationId = message.data['conversationId'];
      final title = message.notification?.title ?? 'MiyoChat';
      final body = message.notification?.body ?? 'Pesan baru. Buka aplikasi untuk membacanya.';
      try {
        await _local.show(
          // id tetap per percakapan agar notifikasi berturut-turut menggantikan
          // yang lama (sama seperti collapseKey di server), bukan menumpuk.
          conversationId is String ? conversationId.hashCode & 0x7fffffff : 0,
          title,
          body,
          NotificationDetails(
            android: AndroidNotificationDetails(
              channelId,
              channelName,
              channelDescription: channelDescription,
              importance: Importance.high,
              priority: Priority.high,
              icon: 'ic_stat_miyo',
              // Warna aksen brand (sama dengan patch_android.sh).
              color: const Color(0xFF8B5CF6),
            ),
          ),
          payload: conversationId is String ? conversationId : null,
        );
      } catch (error) {
        debugPrint('[push] gagal menampilkan notifikasi lokal: $error');
      }
    });

    // Ketuk notifikasi saat aplikasi di background (masih di memori).
    _openedSub?.cancel();
    _openedSub = FirebaseMessaging.onMessageOpenedApp.listen((message) {
      final id = message.data['conversationId'];
      if (id is String) _emitOpen(id);
    });
  }

  /// Hapus token di server + berhenti mendengarkan. Dipanggil saat logout.
  Future<void> unregister() async {
    // Secure storage bisa tidak tersedia (mis. lingkungan tes, atau keystore
    // perangkat rusak). Logout TIDAK boleh gagal karena push.
    String? token;
    try {
      token = await SecureStore.instance.readPushToken();
    } catch (error) {
      debugPrint('[push] token lokal tidak terbaca: $error');
    }
    await _tokenSub?.cancel();
    await _messageSub?.cancel();
    await _openedSub?.cancel();
    _tokenSub = null;
    _messageSub = null;
    _openedSub = null;
    if (token == null) return;
    try {
      await ApiService.instance.delete('/devices/push-token', body: {'token': token});
    } catch (error) {
      // Offline / server mati tetap boleh logout; server juga memangkas token
      // yang gagal dikirim, jadi tidak ada token yatim yang tertinggal.
      debugPrint('[push] gagal menghapus token: $error');
    }
    try {
      await SecureStore.instance.clearPushToken();
    } catch (error) {
      debugPrint('[push] gagal menghapus token lokal: $error');
    }
    if (_available) {
      try {
        await FirebaseMessaging.instance.deleteToken();
      } catch (error) {
        debugPrint('[push] gagal menghapus token FCM lokal: $error');
      }
    }
  }
}
