import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../config/app_config.dart';
import '../services/google_sign_in_error.dart';
import '../state/auth_controller.dart';
import '../state/theme_controller.dart';
import '../themes/theme_catalog.dart';
import '../widgets/miyo_logo.dart';

/// Layar masuk: logo brand, penjelasan singkat E2EE, dan tombol Google.
/// Google Sign-In "perlu uji di perangkat" — emulator tanpa Play Services
/// akan menampilkan error konfigurasi.
class SignInScreen extends StatelessWidget {
  const SignInScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthController>();
    final theme = context.watch<ThemeController>().theme;
    final issues = AppConfig.configurationIssues();

    return Scaffold(
      body: Container(
        decoration: const BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.topCenter,
            end: Alignment.bottomCenter,
            colors: MiyoThemeCatalog.brandGradient,
          ),
        ),
        child: SafeArea(
          child: Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.symmetric(horizontal: 28, vertical: 40),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const MiyoLogo(size: 104),
                  const SizedBox(height: 20),
                  const Text(
                    'MiyoChat',
                    style: TextStyle(
                      color: Colors.white,
                      fontSize: 36,
                      fontWeight: FontWeight.w800,
                      letterSpacing: -1.2,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    'Chat, simply. End-to-end encrypted.',
                    textAlign: TextAlign.center,
                    style: TextStyle(color: Colors.white.withOpacity(0.92), fontSize: 14.5),
                  ),
                  const SizedBox(height: 34),
                  Container(
                    padding: const EdgeInsets.all(22),
                    decoration: BoxDecoration(
                      color: theme.surface.withOpacity(0.92),
                      borderRadius: BorderRadius.circular(theme.cardRadius),
                      border: Border.all(color: theme.border),
                      boxShadow: [
                        BoxShadow(
                          color: Colors.black.withOpacity(0.22),
                          blurRadius: 40,
                          offset: const Offset(0, 18),
                        ),
                      ],
                    ),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        if (issues.isNotEmpty)
                          Container(
                            width: double.infinity,
                            margin: const EdgeInsets.only(bottom: 16),
                            padding: const EdgeInsets.all(12),
                            decoration: BoxDecoration(
                              color: const Color(0xFFFFF3CD),
                              borderRadius: BorderRadius.circular(12),
                            ),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                const Text(
                                  'Build belum dikonfigurasi',
                                  style: TextStyle(
                                    fontWeight: FontWeight.w700,
                                    color: Color(0xFF7A5C00),
                                    fontSize: 13,
                                  ),
                                ),
                                const SizedBox(height: 4),
                                Text(
                                  issues.join('\n'),
                                  style: const TextStyle(color: Color(0xFF7A5C00), fontSize: 12),
                                ),
                              ],
                            ),
                          ),
                        SizedBox(
                          width: double.infinity,
                          child: FilledButton.icon(
                            onPressed: () => context.read<AuthController>().signInWithGoogle(),
                            icon: const Icon(Icons.g_mobiledata_rounded, size: 30),
                            label: const Text(
                              'Lanjutkan dengan Google',
                              style: TextStyle(fontWeight: FontWeight.w700),
                            ),
                          ),
                        ),
                        if (auth.error != null) ...[
                          const SizedBox(height: 12),
                          // Dibatasi tingginya: pesan diagnosis bisa panjang,
                          // dan tanpa batas ia mendorong tombol keluar layar.
                          ConstrainedBox(
                            constraints: const BoxConstraints(maxHeight: 190),
                            child: SingleChildScrollView(
                              child: SelectableText(
                                auth.error!,
                                textAlign: TextAlign.center,
                                style: const TextStyle(
                                  color: Color(0xFFE5484D),
                                  fontSize: 11,
                                  height: 1.45,
                                ),
                              ),
                            ),
                          ),
                        ],
                        // Konfigurasi yang benar-benar tertanam di APK ini.
                        // Dibaca dari HP, bukan dari berkas build: inilah
                        // satu-satunya cara memastikan APK mana yang terpasang
                        // dan client ID apa yang dipakainya. Bukan rahasia —
                        // nilainya sudah ada di dalam APK.
                        const SizedBox(height: 10),
                        SelectableText(
                          'APK ini · project '
                          '${AppConfig.googleWebClientId.isEmpty ? '-' : AppConfig.googleWebClientId.split('-').first}',
                          textAlign: TextAlign.center,
                          style: TextStyle(color: theme.muted, fontSize: 10.5),
                        ),
                        SelectableText(
                          'package ${GoogleSignInError.applicationId}',
                          textAlign: TextAlign.center,
                          style: TextStyle(color: theme.muted, fontSize: 9.5),
                        ),
                        SelectableText(
                          'SHA-1 ${AppConfig.certSha1.isEmpty ? '-' : AppConfig.certSha1.toUpperCase()}',
                          textAlign: TextAlign.center,
                          style: TextStyle(color: theme.muted, fontSize: 9),
                        ),
                        const SizedBox(height: 14),
                        Text(
                          'Kami tidak meminta password. Kunci pesan hanya ada di perangkat ini.',
                          textAlign: TextAlign.center,
                          style: TextStyle(color: theme.muted, fontSize: 11.5, height: 1.5),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 22),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Icon(Icons.lock_rounded, size: 13, color: Colors.white.withOpacity(0.85)),
                      const SizedBox(width: 6),
                      Text(
                        'E2EE per perangkat · v${AppConfig.appName == 'MiyoChat' ? '2.0.0' : ''}',
                        style: TextStyle(color: Colors.white.withOpacity(0.85), fontSize: 12),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
