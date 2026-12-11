import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Penyimpanan rahasia perangkat: token sesi dan kunci privat E2EE.
/// Android → EncryptedSharedPreferences (Keystore), iOS → Keychain.
class SecureStore {
  SecureStore._();
  static final SecureStore instance = SecureStore._();

  static const _storage = FlutterSecureStorage(
    aOptions: AndroidOptions(encryptedSharedPreferences: true),
    iOptions: IOSOptions(accessibility: KeychainAccessibility.first_unlock),
  );

  static const _kAccess = 'miyochat.access_token';
  static const _kRefresh = 'miyochat.refresh_token';
  static const _kDeviceId = 'miyochat.device_id';
  static const _kIdentity = 'miyochat.e2ee_identity';
  static const _kTheme = 'miyochat.theme_id';
  // Token FCM terakhir yang sudah dikirim ke server. Disimpan agar logout
  // menghapus token yang PERSIS sama (bukan menebak).
  static const _kPushToken = 'miyochat.push_token';

  Future<void> saveSession({
    required String accessToken,
    String? refreshToken,
    String? deviceId,
  }) async {
    await _storage.write(key: _kAccess, value: accessToken);
    if (refreshToken != null) {
      await _storage.write(key: _kRefresh, value: refreshToken);
    }
    if (deviceId != null) {
      await _storage.write(key: _kDeviceId, value: deviceId);
    }
  }

  Future<String?> readAccessToken() => _storage.read(key: _kAccess);
  Future<String?> readRefreshToken() => _storage.read(key: _kRefresh);
  Future<String?> readDeviceId() => _storage.read(key: _kDeviceId);

  Future<void> clearSession() async {
    await _storage.delete(key: _kAccess);
    await _storage.delete(key: _kRefresh);
    await _storage.delete(key: _kDeviceId);
    // Kunci privat E2EE sengaja TIDAK dihapus saat logout agar riwayat
    // masih bisa dibuka setelah login ulang di perangkat yang sama.
  }

  /// Hapus identitas kriptografis (dipakai saat pengguna memilih "reset E2EE").
  Future<void> wipeIdentity() => _storage.delete(key: _kIdentity);

  Future<Map<String, dynamic>?> readIdentity() async {
    final raw = await _storage.read(key: _kIdentity);
    if (raw == null) return null;
    try {
      return jsonDecode(raw) as Map<String, dynamic>;
    } catch (_) {
      return null;
    }
  }

  Future<void> saveIdentity(Map<String, dynamic> identity) =>
      _storage.write(key: _kIdentity, value: jsonEncode(identity));

  Future<String?> readTheme() => _storage.read(key: _kTheme);
  Future<void> saveTheme(String id) => _storage.write(key: _kTheme, value: id);

  Future<String?> readPushToken() => _storage.read(key: _kPushToken);
  Future<void> savePushToken(String token) => _storage.write(key: _kPushToken, value: token);
  Future<void> clearPushToken() => _storage.delete(key: _kPushToken);
}
