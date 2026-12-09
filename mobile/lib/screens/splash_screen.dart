import 'package:flutter/material.dart';

import '../themes/theme_catalog.dart';
import '../widgets/miyo_logo.dart';

/// Splash dalam aplikasi (native splash dibuat flutter_native_splash).
/// Latar gradien brand + logo + indikator memulihkan sesi.
class SplashScreen extends StatelessWidget {
  final String? message;
  const SplashScreen({super.key, this.message});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: Container(
        decoration: const BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: MiyoThemeCatalog.brandGradient,
          ),
        ),
        child: Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const MiyoLogo(size: 120),
              const SizedBox(height: 22),
              const Text(
                'MiyoChat',
                style: TextStyle(
                  color: Colors.white,
                  fontSize: 32,
                  fontWeight: FontWeight.w800,
                  letterSpacing: -1,
                ),
              ),
              const SizedBox(height: 6),
              const Text(
                'CHAT, SIMPLY.',
                style: TextStyle(
                  color: Color(0xE6FFFFFF),
                  fontSize: 12,
                  letterSpacing: 4,
                  fontWeight: FontWeight.w600,
                ),
              ),
              const SizedBox(height: 34),
              const SizedBox(
                width: 26,
                height: 26,
                child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2.4),
              ),
              if (message != null) ...[
                const SizedBox(height: 16),
                Text(message!, style: const TextStyle(color: Color(0xCCFFFFFF), fontSize: 12)),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
