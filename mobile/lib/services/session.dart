import 'package:google_sign_in/google_sign_in.dart';

import '../config/app_config.dart';
import 'api_service.dart';
import 'e2ee_service.dart';
import 'secure_store.dart';

/// Hasil login: token + informasi user + deviceId.
class AuthSession {
  final String accessToken;
  final String? refreshToken;
  final String? deviceId;
  final Map<String, dynamic> user;
  final bool needsUsername;

  const AuthSession({
    required this.accessToken,
    this.refreshToken,
    this.deviceId,
    required this.user,
    required this.needsUsername,
  });
}

/// Alur autentikasi:
///  1. Google Sign-In di Android → ID token (audience = Web client ID)
///  2. POST /auth/google → access (15m) + refresh (30d) + deviceId
///  3. Simpan di secure storage; daftarkan kunci publik E2EE perangkat ini.
class SessionService {
  SessionService._();
  static final SessionService instance = SessionService._();

  GoogleSignIn? _google;

  GoogleSignIn get google {
    _google ??= GoogleSignIn(
      // null diperbolehkan oleh google_sign_in 6.x
      serverClientId: AppConfig.googleWebClientId.isEmpty ? null : AppConfig.googleWebClientId,
      scopes: const ['email', 'profile'],
    );
    return _google!;
  }

  Future<AuthSession?> signInWithGoogle() async {
    if (AppConfig.googleWebClientId.isEmpty) {
      throw ApiException(0, 'GOOGLE_WEB_CLIENT_ID belum dikonfigurasi pada build ini.');
    }
    final account = await google.signIn();
    if (account == null) return null; // pengguna membatalkan
    final auth = await account.authentication;
    final idToken = auth.idToken;
    if (idToken == null) {
      throw ApiException(0, 'Google tidak memberi ID token. Periksa SHA-1 & package name.');
    }
    final result = await ApiService.instance.post(
      '/auth/google',
      auth: false,
      body: {
        'idToken': idToken,
        'device': {'label': 'Android', 'platform': 'android'},
      },
    ) as Map<String, dynamic>;

    final session = AuthSession(
      accessToken: result['accessToken'] as String,
      refreshToken: result['refreshToken'] as String?,
      deviceId: (result['device'] as Map?)?['id'] as String? ?? (result['e2ee'] as Map?)?['deviceId'] as String?,
      user: (result['user'] as Map).cast<String, dynamic>(),
      needsUsername: result['needsUsername'] == true,
    );
    await SecureStore.instance.saveSession(
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
      deviceId: session.deviceId,
    );
    await registerDeviceKey();
    return session;
  }

  /// Daftarkan kunci publik X25519 perangkat ini ke server.
  Future<void> registerDeviceKey() async {
    final deviceId = await SecureStore.instance.readDeviceId();
    if (deviceId == null) return;
    final publicKey = await E2eeService.instance.ensureIdentity();
    await ApiService.instance.put('/devices/$deviceId/key', body: {
      'publicKey': publicKey,
      'algorithm': 'x25519',
    });
  }

  Future<AuthSession?> restoreSession() async {
    final access = await SecureStore.instance.readAccessToken();
    if (access == null) return null;
    try {
      final me = await ApiService.instance.get('/me') as Map<String, dynamic>;
      await registerDeviceKey();
      return AuthSession(
        accessToken: access,
        deviceId: (me['device'] as Map?)?['id'] as String? ??
            await SecureStore.instance.readDeviceId(),
        user: (me['user'] as Map).cast<String, dynamic>(),
        needsUsername: (me['user'] as Map)['usernameSet'] != true,
      );
    } on ApiException catch (error) {
      if (error.isUnauthorized) {
        // Refresh sudah dicoba otomatis oleh ApiService; bila tetap gagal, sesi mati.
        return null;
      }
      rethrow;
    }
  }

  Future<void> setUsername(String username) async {
    await ApiService.instance.post('/auth/username', body: {'username': username});
  }

  Future<void> logout() async {
    final refresh = await SecureStore.instance.readRefreshToken();
    try {
      await ApiService.instance.post('/auth/logout', auth: false, body: {'refreshToken': refresh});
    } on ApiException {
      // Offline tetap boleh logout lokal.
    }
    try {
      await google.signOut();
    } catch (_) {}
    await SecureStore.instance.clearSession();
  }
}
