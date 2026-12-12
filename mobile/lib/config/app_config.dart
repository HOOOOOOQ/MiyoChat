/// Konfigurasi build. TIDAK ADA SECRET di file ini.
///
/// Nilai diisi saat build lewat `--dart-define`, contoh:
///   flutter build apk --release \
///     --dart-define=API_BASE_URL=https://api.contoh.com/api \
///     --dart-define=WS_BASE_URL=wss://api.contoh.com/ws \
///     --dart-define=GOOGLE_WEB_CLIENT_ID=123-abc.apps.googleusercontent.com
///
/// Default di bawah hanya untuk pengembangan lokal (emulator Android
/// menjangkau host lewat 10.0.2.2).
class AppConfig {
  const AppConfig._();

  static const String apiBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'http://10.0.2.2:3000/api',
  );

  static const String wsBaseUrl = String.fromEnvironment(
    'WS_BASE_URL',
    defaultValue: 'ws://10.0.2.2:3000/ws',
  );

  /// Web OAuth client ID dari Google Cloud (bukan client secret).
  /// Google Sign-In di Android memakai ini sebagai `serverClientId` agar
  /// server bisa memverifikasi audience ID token.
  static const String googleWebClientId = String.fromEnvironment(
    'GOOGLE_WEB_CLIENT_ID',
    defaultValue: '',
  );

  /// SHA-1 sertifikat penandatangan APK ini, ditanamkan saat build oleh
  /// tools/patch_android.sh. Dipakai untuk MELAPORKAN sidik jari sebenarnya
  /// saat login gagal — bukan untuk menentukan apa pun.
  static const String certSha1 = String.fromEnvironment('CERT_SHA1');

  static const String appName = 'MiyoChat';
  static const int maxUploadBytes = 10 * 1024 * 1024;
  static const int pageSize = 30;

  /// Dipakai untuk menampilkan peringatan konfigurasi di layar login.
  static bool get isConfigured =>
      googleWebClientId.isNotEmpty && !apiBaseUrl.contains('example.com');

  /// Validasi sederhana agar kesalahan konfigurasi terlihat cepat.
  static List<String> configurationIssues() {
    final issues = <String>[];
    if (googleWebClientId.isEmpty) {
      issues.add('GOOGLE_WEB_CLIENT_ID belum diisi (--dart-define).');
    }
    if (!apiBaseUrl.startsWith('http')) {
      issues.add('API_BASE_URL harus berupa URL http(s).');
    }
    if (!wsBaseUrl.startsWith('ws')) {
      issues.add('WS_BASE_URL harus berupa URL ws(s).');
    }
    return issues;
  }
}
