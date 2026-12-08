import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import 'config/app_config.dart';
import 'screens/home_screen.dart';
import 'screens/sign_in_screen.dart';
import 'screens/splash_screen.dart';
import 'screens/username_screen.dart';
import 'services/secure_store.dart';
import 'state/auth_controller.dart';
import 'state/chat_controller.dart';
import 'state/theme_controller.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  SystemChrome.setSystemUIOverlayStyle(
    const SystemUiOverlayStyle(
      statusBarColor: Colors.transparent,
      statusBarIconBrightness: Brightness.light,
    ),
  );
  runApp(const MiyoChatApp());
}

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
