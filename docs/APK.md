# APK, Keystore, dan SHA-1 / SHA-256

Dokumen ini menjelaskan bagian yang paling sering membuat Google Sign-In gagal:
**fingerprint sertifikat penandatangan APK harus sama dengan yang didaftarkan di Google Cloud
dan Firebase.**

## Tiga hal yang harus cocok

| Hal | Nilai | Di mana |
|---|---|---|
| Package name | `com.miyochat.app` | `applicationId` Gradle, OAuth client Android, Firebase app |
| SHA-1 | sidik jari keystore | Google Cloud (OAuth Android) + Firebase |
| SHA-256 | sidik jari keystore | Firebase (disarankan), App Links |

Bila salah satu tidak cocok → Google Sign-In gagal dengan **`ApiException: 10` /
`DEVELOPER_ERROR`**.

## Alur yang disarankan (CI)

```text
1. Actions → "Setup Keystore" → Run workflow → ketik BUAT-KEYSTORE
   ↓
2. Salin SHA-1 & SHA-256 dari job summary
   ↓
3. Daftarkan di Google Cloud (OAuth client Android) & Firebase (+ google-services.json)
   ↓
4. Simpan 4 secrets: KEYSTORE_BASE64, KEYSTORE_PASSWORD, KEY_ALIAS, KEY_PASSWORD
   ↓
5. HAPUS artifact "keystore-SIMPAN-LALU-HAPUS" (retention 1 hari)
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
tools/gen-keystore.sh ./keystore-miyochat
```

Menghasilkan:

```text
keystore-miyochat/
├── miyochat-release.jks      # keystore RSA 2048, 10000 hari, alias "miyochat"
├── keystore-base64.txt       # → secret KEYSTORE_BASE64
├── passwords.txt             # → KEYSTORE_PASSWORD, KEY_PASSWORD (rahasia!)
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
keyAlias=miyochat
storeFile=miyochat-release.jks
```

> `key.properties` dan `*.jks` sudah ada di `.gitignore`. Jangan pernah commit.

## Debug signing vs release signing

| | Debug | Release (keystore) |
|---|---|---|
| Sumber kunci | `~/.android/debug.keystore` (dibuat otomatis) | `miyochat-release.jks` |
| Stabil antar mesin | ❌ (SHA-1 berbeda tiap mesin CI) | ✅ |
| Bisa update Play Store | ❌ | ✅ |
| Google Sign-In | Hanya jika SHA-1 debug didaftarkan | ✅ bila terdaftar |

Workflow `Build APK` **tetap membangun** tanpa `KEYSTORE_BASE64`, tetapi menulis peringatan besar
di job summary dan mencetak SHA-1 debug-nya.

## Troubleshooting Google Sign-In

| Gejala | Penyebab umum | Solusi |
|---|---|---|
| `ApiException: 10` / `DEVELOPER_ERROR` | SHA-1 atau package name tidak cocok | Daftarkan SHA-1 dari **Build APK summary**; pastikan package `com.miyochat.app` |
| `ApiException: 12500` | OAuth consent belum dikonfigurasi | Isi OAuth consent screen di Google Cloud |
| `ApiException: 12501` | Pengguna membatalkan | Bukan error |
| `ApiException: 7` | Tidak ada koneksi / Play Services | Coba di perangkat nyata dengan Play Services |
| ID token null | `serverClientId` kosong | Pastikan `--dart-define=GOOGLE_WEB_CLIENT_ID=…` (tipe **Web**, bukan Android) |
| Server `401` "audience" | `GOOGLE_CLIENT_ID` server ≠ Web client ID APK | Samakan nilainya |
| Login berhasil di debug, gagal di release | Dua SHA-1 berbeda | Daftarkan **keduanya** (debug & release) atau pakai keystore release saja |
| Push tidak masuk | `google-services.json` tidak ada / package beda | Secret `GOOGLE_SERVICES_JSON_BASE64`; package harus `com.miyochat.app` |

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
