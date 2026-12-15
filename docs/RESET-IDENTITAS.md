# Reset identitas Android/Firebase/OAuth — panduan pelaksanaan

Ditulis 2026-12-08. Langkah 2–7 **hanya bisa Anda lakukan**: semuanya butuh
akses Console Google/Firebase dan pembuatan keystore. Sandbox tidak punya
kredensial itu, dan password tidak boleh lewat obrolan.

Yang **sudah** dikerjakan di repo ada di bagian 1.

---

## 1. Yang sudah diubah di kode

| Berkas | Perubahan |
|---|---|
| `tools/patch_android.sh` | `APP_ID` → `apps.miyochat.my.id`; **`namespace` kini ikut diubah** |
| `build-apk.yml` | package baru; SHA-1 release lama **dihapus** dari nilai bawaan |
| `show-config.yml` | package baru; tidak lagi mencetak SHA-1 lama sebagai "wajib" |
| `setup-keystore.yml` | package baru |
| `gen-keystore.sh` | package baru |
| `google_sign_in_error.dart` | `applicationId` → package baru |

Semua referensi `com.miyochat.app` di kode aktif **sudah nol**. Yang tersisa
hanya di `docs/` dan `ci-logs/` (riwayat, sengaja dipertahankan).

### Mengapa `namespace` penting

`flutter create` menghasilkan `namespace = "com.miyochat.miyochat"`.
`patch_android.sh` dulu hanya mengubah `applicationId`. Untuk identitas baru,
**keduanya harus sama** — kalau tidak, kelas `R` tergenerate di namespace lama
dan `MainActivity` gagal dikompilasi.

### SHA-1 lama dihapus dari nilai bawaan

Sebelumnya workflow memakai SHA-1 keystore lama sebagai bawaan. Dengan
keystore baru itu berbahaya: build akan melaporkan `sha1_match: cocok`
terhadap sidik jari yang **salah**, sehingga peringatan yang justru penting
malah hilang. Sekarang kosong → build berkata jujur "pembanding tidak ada".

---

## 2. Keystore baru — jalankan di Termux

Jangan menimpa yang lama. Skrip menolak bila berkas tujuan sudah ada.

```bash
pkg install openjdk-17        # sekali saja
git clone https://github.com/HOOOOOOQ/MiyoChat
cd MiyoChat
MIYOCHAT_NEW_KEY_ALIAS=miyochat-prod tools/gen-keystore.sh ./keystore-baru
```

Menghasilkan:

```
keystore-baru/miyochat-new-release.jks     keystore baru
keystore-baru/keystore-base64.txt      untuk secret MIYOCHAT_NEW_KEYSTORE_BASE64
keystore-baru/passwords.txt            JANGAN dibagikan
keystore-baru/SHA-1-SHA-256.txt        fingerprint asli
```

**Yang saya butuhkan dari Anda:** isi `SHA-1-SHA-256.txt` — hanya SHA-1 dan
SHA-256. Bukan password.

> Kehilangan keystore = tidak bisa memperbarui aplikasi selamanya. Simpan
> `keystore-baru/` di dua tempat aman (bukan hanya HP).

---

## 3. Firebase project baru

`https://console.firebase.google.com` → **Add project** → nama
`miyochat-production`. Nomor project akan menjadi **identitas auth baru**;
catat nomornya.

Lalu **Add app → Android**:

| Kolom | Nilai |
|---|---|
| Package name | `apps.miyochat.my.id` |
| SHA-1 | dari `SHA-1-SHA-256.txt` |

Unduh `google-services.json`, jadikan base64:

```bash
base64 -w0 google-services.json > gs.txt
```

**Jangan menyalin `google-services.json` proyek lama.**

### Yang perlu dipahami soal Authentication

Backend MiyoChat **tidak memakai Firebase Authentication**. Login diverifikasi
di server sendiri (`server/src/auth.js` → `verifyGoogleIdToken`), memakai
MongoDB sebagai basis data (`mongoose`, bukan Firestore). Firebase hanya dipakai
untuk **FCM (push notification)** lewat `server/src/push.js`.

Jadi:

- **Jangan** mengaktifkan/mengonfigurasi Firestore atau Realtime Database —
  tidak ada kode yang memakainya, dan menyalakannya hanya menambah
  permukaan serangan.
- **Google Sign-In** tetap lewat OAuth client, bukan Firebase Auth.
- **Authentication** di Firebase hanya perlu bila kelak ingin memakainya;
  sekarang tidak wajib.

Saya menandai ini karena permintaan Anda menyebut "aktifkan Firebase
Authentication" dan "konfigurasikan Firebase Database". Keduanya akan
menambah komponen yang tidak terpakai tanpa mengubah apa pun pada login.

---

## 4. OAuth client baru (di project Firebase baru)

Google Cloud Console → **project baru itu** → APIs & Services → Credentials.

1. **Create client → Android**
   - Package name: `apps.miyochat.my.id`
   - SHA-1: dari keystore baru
2. **Create client → Web application**
3. Aktifkan **Identity Toolkit API** dan **People API** di project itu.

**Yang saya butuhkan:** dua client ID (Android dan Web). Keduanya bukan rahasia.

Kalau muncul *"package name and fingerprint are already in use"*: itu berarti
pasangan tersebut sudah terdaftar di project ini. Jangan hapus milik pihak lain
— laporkan, dan kita periksa bersama. (Kasus sebelumnya terjadi karena klik
Create dua kali.)

---

## 5. Secrets GitHub untuk identitas BARU

Jangan menimpa atau menghapus secret legacy. Workflow identitas baru hanya membaca nama `MIYOCHAT_NEW_*` berikut; nilai lama tetap sebagai backup dan tidak dipakai.

`https://github.com/HOOOOOOQ/MiyoChat/settings/secrets/actions`

| Secret | Nilai baru |
|---|---|
| `MIYOCHAT_NEW_KEYSTORE_BASE64` | isi `keystore-base64.txt` (keystore **baru**) |
| `MIYOCHAT_NEW_KEYSTORE_PASSWORD` | dari `passwords.txt` |
| `MIYOCHAT_NEW_KEY_ALIAS` | alias baru (mis. `miyochat-prod`) |
| `MIYOCHAT_NEW_KEY_PASSWORD` | sama dengan `MIYOCHAT_NEW_KEYSTORE_PASSWORD` (batasan PKCS12) |
| `MIYOCHAT_NEW_GOOGLE_WEB_CLIENT_ID` | client Web **baru** |
| `MIYOCHAT_NEW_GOOGLE_CLIENT_ID` | client Web **baru** (sama persis) |
| `MIYOCHAT_NEW_GOOGLE_SERVICES_JSON_BASE64` | `google-services.json` **baru** |
| `MIYOCHAT_NEW_FIREBASE_SERVICE_ACCOUNT_BASE64` | service-account JSON project Firebase **baru**, Base64; secret server FCM |

Variable (tab Variables):

| Variable | Nilai |
|---|---|
| `MIYOCHAT_NEW_RELEASE_SHA1` | SHA-1 keystore **baru** |

Saya tidak bisa menulis secrets/variables: percobaan sebelumnya ditolak
`403 Resource not accessible by integration`.

Jangan menampilkan nilai secret di log atau chat.

---

## 6. Setelah semua terisi — saya jalankan build

Saya jalankan build APK dari `main`, lalu memverifikasi dari `ci-logs`:

- `applicationId` = `apps.miyochat.my.id`
- SHA-1 APK = SHA-1 keystore baru
- nomor project tertanam = nomor Firebase baru

Kalau ada yang tidak cocok, saya laporkan sebelum Anda memasangnya.

---

## 7. Pengujian yang bisa saya lakukan vs yang tidak

| Uji | Siapa |
|---|---|
| `flutter analyze`, `flutter test` | CI (otomatis di PR) |
| `flutter build apk --release` | CI |
| `./gradlew signingReport` | CI (sudah tercakup `apksigner` + log) |
| Verifikasi applicationId & SHA-1 di APK | saya, dari `ci-logs` |
| `flutter build apk --debug` | CI (tidak wajib, lambat) |
| **Login Google berhasil di HP** | **Anda** |
| **Firebase terhubung / FCM** | **Anda** |

Saya tidak akan mengklaim login berhasil sebelum ada bukti dari perangkat.

---

## 8. Yang tidak dihapus

Sesuai instruksi Anda, dan memang seharusnya:

- Firebase `miyochat-e7d46` dan `miyochat` (lama) — biarkan sebagai backup.
- OAuth client lama di `133403461369` — biarkan.
- Keystore lama — jangan ditimpa (skrip menolak).
- Firebase project `miyochat` di `314020912920` yang dipakai SmartAbsen —
  **jangan** disentuh, itu milik aplikasi lain.

---

## 9. Satu hal yang perlu Anda putuskan

Backend saat ini memakai **MongoDB**, bukan Firebase. Kalau tujuan reset ini
adalah agar MiyoChat memakai Firestore/Firebase Database, itu perubahan
arsitektur besar — bukan bagian dari reset identitas, dan tidak ada kode yang
mendukungnya sekarang.

Kalau tujuannya hanya identitas Android/Firebase/OAuth yang bersih dan login
bisa berhasil, ikuti bagian 2–6 saja; bagian 3 sudah menjelaskan mengapa
Firestore tidak diperlukan.
