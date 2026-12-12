import 'package:flutter/services.dart';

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
  static const String applicationId = 'com.miyochat.app';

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
      return 'Google menolak aplikasi ini (DEVELOPER_ERROR).\n\n'
          'Daftarkan di Google Cloud Console → APIs & Services → Credentials:\n'
          '• OAuth client ID tipe Android\n'
          '• Package name: $applicationId\n'
          '• SHA-1: lihat nilai di halaman build (ci-logs), harus sama persis\n\n'
          'Lalu unduh ulang APK. Tidak perlu menunggu — perubahan berlaku segera.';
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
