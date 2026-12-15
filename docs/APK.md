# APK, Keystore, dan SHA-1 / SHA-256

Dokumen ini menjelaskan bagian yang paling sering membuat Google Sign-In gagal:
**fingerprint sertifikat penandatangan APK harus sama dengan yang didaftarkan di Google Cloud
dan Firebase.**

## Tiga hal yang harus cocok

| Hal | Nilai | Di mana |
|---|---|---|
| Package name | `apps.miyochat.my.id` | `applicationId` Gradle, OAuth client Android, Firebase app |
| SHA-1 | sidik jari keystore | Google Cloud (OAuth Android) + Firebase |
| SHA-256 | sidik jari keystore | Firebase (disarankan), App Links |

Bila salah satu tidak cocok → Google Sign-In gagal dengan **`ApiException: 10` /
`DEVELOPER_ERROR`**.

## Alur yang disarankan (CI)

```text
1. Actions → "Setup Keystore" → Run workflow → ketik BUAT-KEYSTORE-BARU
   ↓
2. Salin SHA-1 & SHA-256 dari job summary
   ↓
3. Daftarkan di Google Cloud (OAuth client Android) & Firebase (+ google-services.json)
   ↓
4. Simpan 4 secret `MIYOCHAT_NEW_KEY_*`; simpan Web client ID baru, Firebase config baru, dan variable `MIYOCHAT_NEW_RELEASE_SHA1` sesuai `docs/RESET-IDENTITAS.md`
   ↓
5. HAPUS artifact "miyochat-new-keystore-SIMPAN-LALU-HAPUS" (retention 1 hari)
   ↓
6. Actions → "Build APK" → unduh artifact MiyoChat-release.apk
   ↓
7. Cocokkan SHA-1 di job summary Build APK dengan langkah 2
```

### Kenapa SHA-1 dicetak dua kali?

- Di **Setup Keystore**: fingerprint dari *keystore* (`keytool -list -v`).
- Di **Build APK**: fingerprint dari *APK hasil build* (`apksigner verify --print-certs`).

Kalau keduanya berbeda, berarti APK tidak ditandatangani dengan keystore itu (mis. secrets salah
nama, atau Gradle jatuh ke debug signing). **Selalu percayai angka dari Build APK**, karena itu
yang benar-benar dipakai di HP.

## Alur lokal (PC / Termux)

```bash
# Termux: pkg install openjdk-17
tools/gen-keystore.sh ./keystore-miyochat-new
```

Menghasilkan:

```text
keystore-miyochat-new/
├── miyochat-new-release.jks      # keystore RSA 2048, 10000 hari, alias "miyochat-prod"
├── keystore-base64.txt       # → secret MIYOCHAT_NEW_KEYSTORE_BASE64
├── passwords.txt             # → MIYOCHAT_NEW_KEYSTORE_PASSWORD, MIYOCHAT_NEW_KEY_PASSWORD (rahasia!)
└── SHA-1-SHA-256.txt         # → Google Cloud & Firebase
```

Setelah secret tersimpan: **hapus folder itu** (simpan salinan di password manager).

## Build lokal tanpa CI

```bash
cd mobile
flutter build apk --release \
  --dart-define=API_BASE_URL=https://api.contoh.com/api \
  --dart-define=WS_BASE_URL=wss://api.contoh.com/ws \
  --dart-define=GOOGLE_WEB_CLIENT_ID=123-abc.apps.googleusercontent.com

# Verifikasi fingerprint APK
$ANDROID_HOME/build-tools/34.0.0/apksigner verify --print-certs \
  build/app/outputs/flutter-apk/app-release.apk | grep -E "SHA-1|SHA-256"
```

Letakkan `android/key.properties` + `.jks` seperti yang dilakukan `patch_android.sh`:

```properties
storePassword=…
keyPassword=…
keyAlias=miyochat-prod
storeFile=miyochat-new-release.jks
```

> `key.properties` dan `*.jks` sudah ada di `.gitignore`. Jangan pernah commit.

## Debug signing vs release signing

| | Debug | Release (keystore) |
|---|---|---|
| Sumber kunci | `~/.android/debug.keystore` (dibuat otomatis) | `miyochat-new-release.jks` |
| Stabil antar mesin | ❌ (SHA-1 berbeda tiap mesin CI) | ✅ |
| Bisa update Play Store | ❌ | ✅ |
| Google Sign-In | Hanya jika SHA-1 debug didaftarkan | ✅ bila terdaftar |

Workflow `Build APK` **tetap membangun** tanpa `MIYOCHAT_NEW_KEYSTORE_BASE64`, tetapi menulis peringatan besar
di job summary dan mencetak SHA-1 debug-nya.

## Troubleshooting Google Sign-In

| Gejala | Penyebab umum | Solusi |
|---|---|---|
| `ApiException: 10` / `DEVELOPER_ERROR` | SHA-1 atau package name tidak cocok | Daftarkan SHA-1 dari **Build APK summary**; pastikan package `apps.miyochat.my.id` |
| `ApiException: 12500` | OAuth consent belum dikonfigurasi | Isi OAuth consent screen di Google Cloud |
| `ApiException: 12501` | Pengguna membatalkan | Bukan error |
| `ApiException: 7` | Tidak ada koneksi / Play Services | Coba di perangkat nyata dengan Play Services |
| ID token null | `serverClientId` kosong | Pastikan `--dart-define=GOOGLE_WEB_CLIENT_ID=…` (tipe **Web**, bukan Android) |
| Server `401` "audience" | `GOOGLE_CLIENT_ID` server ≠ Web client ID APK | Samakan nilainya |
| Login berhasil di debug, gagal di release | Dua SHA-1 berbeda | Daftarkan **keduanya** (debug & release) atau pakai keystore release saja |
| Push tidak masuk | `google-services.json` tidak ada / package beda | Secret `MIYOCHAT_NEW_GOOGLE_SERVICES_JSON_BASE64`; package harus `apps.miyochat.my.id` |

## Push notification (FCM)

MiyoChat memakai FCM untuk memberi tahu ada pesan baru saat aplikasi **tidak** sedang dibuka.
Isi notifikasi sengaja generik ("Pesan baru") karena server tidak bisa membaca pesan — kunci
E2EE hanya ada di perangkat.

### Yang perlu disiapkan

1. **Firebase project** dengan package Android `apps.miyochat.my.id`
   (harus sama dengan `applicationId` di `mobile/pubspec.yaml` — kalau beda, FCM diam saja).
2. Unduh `google-services.json` dari Firebase Console.
3. Simpan sebagai secret `MIYOCHAT_NEW_GOOGLE_SERVICES_JSON_BASE64`:
   ```bash
   base64 -w0 google-services.json | gh secret set MIYOCHAT_NEW_GOOGLE_SERVICES_JSON_BASE64
   ```
   macOS: `base64 -i google-services.json | gh secret set MIYOCHAT_NEW_GOOGLE_SERVICES_JSON_BASE64`
4. Untuk server (mengirim notifikasi), isi `MIYOCHAT_NEW_FIREBASE_SERVICE_ACCOUNT_BASE64` — lihat
   `docs/SECRETS.md`.

**Jangan pernah commit `google-services.json`.** File itu hanya dipasang saat build.

### Perilaku build

| Kondisi | Akibat |
|---|---|
| Secret diisi | `google-services.json` ditulis ke `mobile/android/app/`, plugin di-apply, FCM aktif |
| Secret kosong, file ada lokal | File dipakai apa adanya (build lokal bisa menguji push) |
| Tidak ada file sama sekali | Plugin **tidak** di-apply, push nonaktif, aplikasi tetap jalan normal |

Skrip `tools/patch_android.sh` menangani ketiga kondisi itu. Plugin dideklarasikan **satu kali**
di `settings.gradle.kts` (`id("com.google.gms.google-services") version "4.4.4" apply false`) lalu
di-apply di `app/build.gradle.kts` tanpa versi. Tidak ada `firebase-bom` dan tidak ada
`firebase-analytics`: keduanya menambah ukuran APK tanpa dipakai.

`flutter_local_notifications` membutuhkan **core library desugaring**; skrip menambahkan
`isCoreLibraryDesugaringEnabled = true` dan `coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.4")`.
Tanpa itu build gagal di tahap `checkDebugAarMetadata`.

### Alur di aplikasi

| Momen | Yang terjadi |
|---|---|
| Setelah login | Izin `POST_NOTIFICATIONS` diminta (Android 13+), token FCM dikirim ke `POST /devices/push-token` |
| Token berubah | Listener `onTokenRefresh` menyimpan token baru lalu mengirim ulang ke server |
| Logout | `DELETE /devices/push-token` → token lokal dihapus → `deleteToken()` |
| Aplikasi terbuka | FCM tidak menampilkan apa pun sendiri; aplikasi menampilkan notifikasi lokal di channel `miyochat_messages` |
| Notifikasi diketuk | Aplikasi membuka ruang chat dari `data.conversationId` (cold start maupun background) |

### Troubleshooting

| Gejala | Penyebab umum | Solusi |
|---|---|---|
| Tidak ada notifikasi saat app tertutup | Server tidak punya service account | Isi `MIYOCHAT_NEW_FIREBASE_SERVICE_ACCOUNT_BASE64` |
| Notifikasi masuk tapi tidak membuka chat | Payload tanpa `data.conversationId` | Periksa `server/src/push.js` |
| Build gagal `requires core library desugaring` | `patch_android.sh` tidak dijalankan | Jalankan skrip sebelum `flutter build` |
| Build gagal `plugin already on the classpath` | Versi plugin ditulis di dua tempat | Biarkan hanya di `settings.gradle.kts` |
| Muncul notifikasi dari akun lain | Token lama belum dihapus | Logout, lalu login ulang |

## Play Store (opsional)

- Gunakan **Play App Signing**: Google menyimpan kunci upload Anda dan menandatangani ulang APK.
  Fingerprint yang dipakai di perangkat adalah milik Google — salin SHA-1 dari
  **Play Console → Setup → App signing** dan daftarkan juga di Google Cloud/Firebase.
- `versionCode` dinaikkan lewat `version: 2.0.0+N` di `mobile/pubspec.yaml`.

## Batasan jujur

- APK dari workflow ini belum diuji di perangkat fisik oleh pembuatnya; Google Sign-In, FCM,
  scan QR, dan E2EE antar-perangkat **wajib diuji manual** (lihat checklist di
  `docs/SETUP-CHECKLIST.md` langkah 10).
- Tanpa keystore release, Google Sign-In tidak akan berfungsi pada APK tersebut kecuali Anda
  mendaftarkan SHA-1 debug yang sedang dipakai.
