import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import 'config/app_config.dart';
import 'screens/chat_screen.dart';
import 'screens/home_screen.dart';
import 'screens/sign_in_screen.dart';
import 'screens/splash_screen.dart';
import 'screens/username_screen.dart';
import 'services/push_service.dart';
import 'services/secure_store.dart';
import 'state/auth_controller.dart';
import 'state/chat_controller.dart';
import 'state/theme_controller.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // Push diinisialisasi lebih dulu agar notifikasi yang "membuka" aplikasi
  // tidak hilang. Tidak pernah melempar: tanpa google-services.json push
  // hanya nonaktif (lihat PushService.initialize).
  await PushService.instance.initialize();
  SystemChrome.setSystemUIOverlayStyle(
    const SystemUiOverlayStyle(
      statusBarColor: Colors.transparent,
      statusBarIconBrightness: Brightness.light,
    ),
  );
  runApp(const MiyoChatApp());
}

/// Navigator global supaya notifikasi bisa membuka ruang chat dari mana pun.
final GlobalKey<NavigatorState> miyoNavigatorKey = GlobalKey<NavigatorState>();

class MiyoChatApp extends StatelessWidget {
  const MiyoChatApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MultiProvider(
      providers: [
        ChangeNotifierProvider(create: (_) => ThemeController()..load()),
        ChangeNotifierProvider(create: (_) => AuthController()..boot()),
        ChangeNotifierProvider(create: (_) => ChatController()),
      ],
      child: Consumer<ThemeController>(
        builder: (context, themeController, _) {
          return MaterialApp(
            navigatorKey: miyoNavigatorKey,
            title: AppConfig.appName,
            debugShowCheckedModeBanner: false,
            theme: themeController.themeData,
            // Tema gelap/terang mengikuti tema katalog yang dipilih.
            darkTheme: themeController.themeData,
            themeMode: themeController.theme.isDark ? ThemeMode.dark : ThemeMode.light,
            home: const _RootScreen(),
          );
        },
      ),
    );
  }
}

/// Memilih layar berdasarkan status sesi: splash → login/username → chat.
/// Juga menyambungkan realtime setelah sesi siap.
class _RootScreen extends StatefulWidget {
  const _RootScreen();

  @override
  State<_RootScreen> createState() => _RootScreenState();
}

class _RootScreenState extends State<_RootScreen> {
  String? _connectedFor;
  bool _handlingNotification = false;
  StreamSubscription<String>? _pushOpenSub;

  @override
  void initState() {
    super.initState();
    // Notifikasi yang diketuk SAAT aplikasi sudah berjalan (foreground/background)
    // tidak lewat getInitialMessage — stream ini yang menanganinya.
    _pushOpenSub = PushService.instance.onOpenConversation.listen((conversationId) {
      _openConversation(conversationId);
    });
  }

  @override
  void dispose() {
    _pushOpenSub?.cancel();
    super.dispose();
  }

  /// Buka ruang chat bila aplikasi dibuka lewat ketukan notifikasi.
  /// Dijalankan HANYA setelah status signedIn, supaya tidak mendorong
  /// layar login ke tumpukan navigasi yang belum siap.
  Future<void> _openFromNotification() async {
    final conversationId = PushService.instance.takePendingConversation();
    if (conversationId == null) return;
    await _openConversation(conversationId);
  }

  /// Dorong ruang chat. Aman dipanggil berulang: ketukan notifikasi saat
  /// aplikasi sudah menampilkan chat yang sama tidak menumpuk layar.
  Future<void> _openConversation(String conversationId) async {
    // Jangan membuka chat bila pengguna belum login: layar itu butuh sesi
    // dan akan gagal memuat pesan. Notifikasi memang tidak dikirim server ke
    // perangkat yang logout, ini hanya jaring pengaman.
    if (!mounted || context.read<AuthController>().status != AuthStatus.signedIn) {
      return;
    }
    if (_handlingNotification) return;
    _handlingNotification = true;
    try {
      final navigator = miyoNavigatorKey.currentState;
      if (navigator == null) {
        // Navigator belum siap — JANGAN hapus ID-nya. Biarkan tetap pending
        // supaya _openFromNotification membukanya setelah sesi siap.
        return;
      }
      await navigator.push(
        MaterialPageRoute(
          builder: (_) => ChatScreen(conversationId: conversationId),
        ),
      );
    } finally {
      _handlingNotification = false;
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthController>();

    // Setelah sesi siap, sambungkan realtime + muat percakapan satu kali.
    if (auth.status == AuthStatus.signedIn &&
        auth.user != null &&
        _connectedFor != auth.user!.id) {
      _connectedFor = auth.user!.id;
      WidgetsBinding.instance.addPostFrameCallback((_) async {
        final token = await SecureStore.instance.readAccessToken();
        if (token == null) return;
        if (!mounted) return;
        await context.read<ChatController>().start(userId: auth.user!.id, token: token);
        // Baru setelah sesi + realtime siap: buka chat dari notifikasi (bila ada).
        if (!mounted) return;
        await _openFromNotification();
      });
    }

    switch (auth.status) {
      case AuthStatus.booting:
        return const SplashScreen(message: 'Memulihkan sesi perangkat…');
      case AuthStatus.signedOut:
        _connectedFor = null;
        return const SignInScreen();
      case AuthStatus.needsUsername:
        return const UsernameScreen();
      case AuthStatus.signedIn:
        return const HomeScreen();
      case AuthStatus.error:
        return Scaffold(
          body: Center(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const Icon(Icons.error_outline_rounded, size: 48),
                  const SizedBox(height: 12),
                  Text(auth.error ?? 'Terjadi kesalahan', textAlign: TextAlign.center),
                  const SizedBox(height: 16),
                  FilledButton(
                    onPressed: () => context.read<AuthController>().boot(),
                    child: const Text('Coba lagi'),
                  ),
                ],
              ),
            ),
          ),
        );
    }
  }
}
