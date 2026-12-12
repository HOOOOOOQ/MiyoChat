import 'dart:async';

import 'package:flutter/foundation.dart';

import '../models/models.dart';
import '../services/api_service.dart';
import '../services/google_sign_in_error.dart';
import '../services/push_service.dart';
import '../services/session.dart';

enum AuthStatus { booting, signedOut, needsUsername, signedIn, error }

/// Status sesi global. Dipakai MaterialApp untuk memilih layar awal
/// (splash → login → username → chat) dan auto-login saat aplikasi dibuka.
class AuthController extends ChangeNotifier {
  AuthStatus _status = AuthStatus.booting;
  UserProfile? _user;
  String? _deviceId;
  String? _error;

  AuthStatus get status => _status;
  UserProfile? get user => _user;
  String? get deviceId => _deviceId;
  String? get error => _error;

  Future<void> boot() async {
    _status = AuthStatus.booting;
    notifyListeners();
    try {
      final session = await SessionService.instance.restoreSession();
      if (session == null) {
        _status = AuthStatus.signedOut;
      } else {
        _user = UserProfile.fromJson(session.user);
        _deviceId = session.deviceId;
        _status = session.needsUsername ? AuthStatus.needsUsername : AuthStatus.signedIn;
      }
    } catch (error) {
      _error = error.toString();
      _status = AuthStatus.signedOut;
    }
    notifyListeners();
    // Auto-login juga harus mendaftarkan ulang token (token FCM bisa berputar
    // saat aplikasi tidak berjalan). Tidak menunggu: push bukan hal kritis.
    if (_status == AuthStatus.signedIn) unawaited(_setupPush());
  }

  Future<void> signInWithGoogle() async {
    _error = null;
    notifyListeners();
    try {
      final session = await SessionService.instance.signInWithGoogle();
      if (session == null) return; // dibatalkan
      _user = UserProfile.fromJson(session.user);
      _deviceId = session.deviceId;
      _status = session.needsUsername ? AuthStatus.needsUsername : AuthStatus.signedIn;
    } on ApiException catch (error) {
      _error = error.message;
    } catch (error) {
      // PlatformException mentah ("p1.b: 10") tidak berarti apa pun bagi
      // pengguna. Terjemahkan bila dikenali; kalau tidak, tampilkan apa adanya
      // supaya tetap ada jejak untuk dilaporkan.
      _error = GoogleSignInError.describe(error) ?? error.toString();
    }
    notifyListeners();
    if (_status == AuthStatus.signedIn) unawaited(_setupPush());
  }

  Future<void> saveUsername(String username) async {
    _error = null;
    notifyListeners();
    try {
      await SessionService.instance.setUsername(username.trim().toLowerCase());
      final current = _user;
      if (current != null) {
        _user = UserProfile(
          id: current.id,
          username: username.trim().toLowerCase(),
          displayName: current.displayName,
          photoUrl: current.photoUrl,
          about: current.about,
          usernameSet: true,
        );
      }
      _status = AuthStatus.signedIn;
    } on ApiException catch (error) {
      _error = error.message;
    }
    notifyListeners();
    // Alur "pilih username" juga berakhir di status signedIn.
    if (_status == AuthStatus.signedIn) unawaited(_setupPush());
  }

  Future<void> logout() async {
    // Hapus token push SEBELUM sesi dihapus: endpoint butuh access token.
    try {
      await PushService.instance.unregister();
    } catch (_) {
      // Offline / server mati tidak boleh menghalangi logout.
    }
    await SessionService.instance.logout();
    _user = null;
    _deviceId = null;
    _status = AuthStatus.signedOut;
    notifyListeners();
  }

  void clearError() {
    _error = null;
    notifyListeners();
  }

  /// Daftarkan perangkat untuk push. Aman dipanggil berkali-kali dan tidak
  /// pernah melempar error: tanpa google-services.json push hanya nonaktif.
  Future<void> _setupPush() async {
    try {
      await PushService.instance.registerForUser();
    } catch (error) {
      debugPrint('[auth] push dilewati: $error');
    }
  }
}
