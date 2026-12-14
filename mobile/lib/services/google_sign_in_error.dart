import 'package:flutter/services.dart';

import '../config/app_config.dart';

/// Menerjemahkan kegagalan Google Sign-In menjadi pesan yang bisa ditindak.
///
/// Tanpa ini, pengguna melihat `PlatformException(sign_in_failed, p1.b: 10,
/// null, null)` — teks yang tidak memberi tahu apa pun. Kode `p1.b: 10` adalah
/// `COMMON_STATUS_DEVELOPER_ERROR` dari Google Sign-In: konfigurasi OAuth di
/// Google Cloud tidak cocok dengan APK yang sedang berjalan.
///
/// Penyebab tersering, berurut dari yang paling sering:
///   1. `applicationId` APK tidak terdaftar sebagai package name di
///      OAuth client ID tipe **Android**.
///   2. SHA-1 sertifikat penandatangan tidak terdaftar di client ID itu.
///   3. Client ID tipe **Android** belum dibuat sama sekali (hanya Web yang ada).
///   4. `GOOGLE_WEB_CLIENT_ID` yang ditanam saat build bukan client ID tipe Web.
class GoogleSignInError {
  const GoogleSignInError._();

  /// applicationId APK. HARUS sama dengan package name di OAuth client ID
  /// Android. Nilai ini diubah oleh tools/patch_android.sh (APP_ID).
  static const String applicationId = 'apps.miyochat.my.id';

  /// Client ID Web yang benar-benar tertanam di APK ini, atau penanda bila
  /// kosong. Bukan rahasia: nilai ini sudah ada di dalam APK yang dibagikan.
  ///
  /// Ditampilkan utuh dengan sengaja — inilah satu-satunya cara memastikan
  /// APK yang terpasang memakai client ID yang benar, tanpa menebak dari
  /// berkas build.
  static String describeClientId() {
    final id = AppConfig.googleWebClientId;
    if (id.isEmpty) return '(KOSONG - build tanpa GOOGLE_WEB_CLIENT_ID)';
    return id;
  }

  /// SHA-1 sertifikat APK ini, atau penanda bila build tidak menanamkannya.
  static String describeSha1() {
    final sha = AppConfig.certSha1.trim();
    return sha.isEmpty ? '(tidak tertanam di build ini)' : sha.toUpperCase();
  }

  /// Nomor project Google dari client ID (bagian sebelum tanda hubung).
  /// Client ID Android harus berada di project dengan nomor ini.
  static String projectNumber() {
    final id = AppConfig.googleWebClientId;
    if (id.isEmpty) return '-';
    final dash = id.indexOf('-');
    return dash > 0 ? id.substring(0, dash) : '(format tidak dikenal)';
  }

  /// Menerjemahkan error menjadi pesan siap tampil, atau null bila bukan
  /// kegagalan yang dikenal (biar pemanggil memakai pesan aslinya).
  static String? describe(Object error) {
    if (error is! PlatformException) return null;

    final kode = error.code;
    final detail = (error.message ?? '').trim();

    // Status DEVELOPER_ERROR: muncul sebagai "p1.b: 10", "10:", atau "10".
    final developerError = detail.contains(': 10') ||
        detail.endsWith(' 10') ||
        kode == 'sign_in_failed' && detail.contains('10');

    if (developerError) {
      // Mencetak konfigurasi APK itu sendiri. Tanpa ini, kita hanya bisa
      // menebak APK mana yang terpasang dan client ID apa yang tertanam di
      // dalamnya — dan tebakan sudah terbukti menghabiskan banyak putaran.
      return 'Google menolak aplikasi ini (DEVELOPER_ERROR).\n\n'
          'Data dari APK ini:\n'
          '• Package : $applicationId\n'
          '• Project : ${projectNumber()}\n'
          '• SHA-1   : ${describeSha1()}\n\n'
          'Client ID Android harus ada di project bernomor sama, dengan\n'
          'package dan SHA-1 di atas. Detail lengkap ada di bawah.';
    }

    return switch (kode) {
      'sign_in_failed' => 'Google Sign-In gagal: $detail',
      'network_error' => 'Tidak ada koneksi internet. Periksa jaringan lalu coba lagi.',
      'sign_in_canceled' => 'Masuk dibatalkan.',
      'sign_in_required' => 'Akun Google perlu masuk ulang. Buka aplikasi Google lalu coba lagi.',
      'sign_in_current_user' => 'Google meminta konfirmasi akun. Coba lagi.',
      'sign_in_failed_account' => 'Akun ini tidak dapat dipakai untuk masuk.',
      _ => null,
    };
  }
}
