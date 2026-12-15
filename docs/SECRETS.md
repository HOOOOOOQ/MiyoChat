# Secrets, Variables, dan Environment — rujukan tunggal

Semua nilai yang dibutuhkan MiyoChat, di mana menaruhnya, dan apa yang terjadi kalau kosong.
Halaman ini adalah **satu-satunya** rujukan; dokumen lain hanya menautkan ke sini.

---

## 1. Ringkasan cepat

| Tempat | Untuk apa | Wajib? |
|---|---|---|
| GitHub → Settings → Secrets and variables → **Actions → Secrets** | Keystore, password, base64 `google-services.json`, service account Firebase | Ya untuk APK bertanda tangan release |
| GitHub → Settings → Secrets and variables → **Actions → Variables** | `API_BASE_URL`, `WS_BASE_URL`, `MIYOCHAT_NEW_GOOGLE_WEB_CLIENT_ID` | Ya untuk APK yang bisa login |
| Pterodactyl (server) → **Startup / Environment** | `MONGODB_URI`, `JWT_SECRET`, dll. | Ya |
| Vercel → Project → **Settings → Environment Variables** | `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_WS_URL` | Ya untuk web |
| Build APK (`--dart-define`) | Nilai yang dibakar ke APK saat build | Diisi workflow dari Secrets/Variables |

---

## 2. GitHub Actions → Secrets

Buka: **repo → Settings → Secrets and variables → Actions → tab Secrets → New repository secret**

> Untuk identitas `apps.miyochat.my.id`, hanya gunakan secret `MIYOCHAT_NEW_*` di bawah. Biarkan secret lama utuh sebagai backup; workflow baru tidak membacanya.

| Nama | Isi | Wajib | Catatan |
|---|---|---|---|
| `MIYOCHAT_NEW_KEYSTORE_BASE64` | isi `keystore-base64.txt` dari artifact Setup Keystore | Ya (release) | Satu baris, tanpa spasi/enter |
| `MIYOCHAT_NEW_KEYSTORE_PASSWORD` | dari `passwords.txt` | Ya (release) | |
| `MIYOCHAT_NEW_KEY_ALIAS` | `miyochat-prod` | Ya (release) | |
| `MIYOCHAT_NEW_KEY_PASSWORD` | **sama persis** dengan `MIYOCHAT_NEW_KEYSTORE_PASSWORD` | Ya (release) | Lihat §6 — PKCS12 memaksa ini |
| `MIYOCHAT_NEW_GOOGLE_CLIENT_ID` | Web client ID **baru** untuk server | Ya | Nilainya harus sama persis dengan client ID Web di bawah |
| `MIYOCHAT_NEW_GOOGLE_SERVICES_JSON_BASE64` | `base64 -w0 google-services.json` dari Firebase project **baru** | Opsional | Tanpa ini FCM di Android nonaktif; package harus `apps.miyochat.my.id` |
| `MIYOCHAT_NEW_FIREBASE_SERVICE_ACCOUNT_BASE64` | base64 service-account JSON dari Firebase project **baru** | Opsional (push) | Secret deploy; jangan bagikan atau commit |

> Tanpa `MIYOCHAT_NEW_KEYSTORE_BASE64`, APK tetap dibangun tetapi ditandatangani **debug key** dan workflow
> mencetak `::warning::` besar. APK itu bisa dipasang untuk uji, **tidak bisa** dipakai di Play
> Store, dan Google Sign-In akan gagal karena SHA-1 tidak terdaftar di Google Cloud.

---

## 3. GitHub Actions → Variables

Buka: **repo → Settings → Secrets and variables → Actions → tab Variables → New repository variable**

| Nama | Contoh | Wajib | Catatan |
|---|---|---|---|
| `API_BASE_URL` | `https://api.domain-anda.com/api` | Ya | Termasuk `/api`, tanpa trailing slash |
| `WS_BASE_URL` | `wss://api.domain-anda.com/ws` | Tidak | Diturunkan otomatis dari `API_BASE_URL` bila kosong |
| `MIYOCHAT_NEW_GOOGLE_WEB_CLIENT_ID` | `1234567890-abc.apps.googleusercontent.com` | Ya | Tipe **Web**, **bukan** Android; sama dengan secret `MIYOCHAT_NEW_GOOGLE_CLIENT_ID` |
| `MIYOCHAT_NEW_RELEASE_SHA1` | Fingerprint SHA-1 dari keystore baru | Ya untuk verifikasi | Jangan isi dengan SHA-1 lama |

Untuk `API_BASE_URL`, prioritasnya **input dispatch → Secret → Variable**. `MIYOCHAT_NEW_GOOGLE_WEB_CLIENT_ID` dibaca dari secret, lalu variable; tidak ada override bebas agar ID legacy tidak bisa tersisip lewat input workflow. Client ID bukan rahasia, jadi variable disarankan.

Bila `MIYOCHAT_NEW_GOOGLE_WEB_CLIENT_ID` kosong, workflow mencetak
`::warning::MIYOCHAT_NEW_GOOGLE_WEB_CLIENT_ID kosong — Google Sign-In akan gagal di APK ini.`

---

## 4. Pterodactyl (server)

Buka: **panel → server Anda → Startup** (atau berkas `.env` di direktori server).

Deploy workflow mengambil ID/service account dari secret `MIYOCHAT_NEW_*`, lalu memetakannya ke nama runtime server standar (`GOOGLE_CLIENT_ID` dan `FIREBASE_SERVICE_ACCOUNT_BASE64`).

Isi lengkap ada di [`server/.env.example`](../server/.env.example). Nilai **wajib**:

| Variabel | Contoh | Tanpa ini |
|---|---|---|
| `MONGODB_URI` | `mongodb+srv://user:pass@cluster/miyochat` | Server gagal start |
| `JWT_SECRET` | `openssl rand -base64 48` | Server gagal start |
| `GOOGLE_CLIENT_ID` | Web Client ID (sama dengan secret `MIYOCHAT_NEW_GOOGLE_CLIENT_ID` dan `MIYOCHAT_NEW_GOOGLE_WEB_CLIENT_ID`) | Login Google ditolak (401) |
| `CORS_ORIGINS` | `https://miyochat.vercel.app` | Browser memblokir request (CORS) |

Nilai opsional yang sering dilupakan:

| Variabel | Akibat bila kosong |
|---|---|
| `FIREBASE_SERVICE_ACCOUNT_BASE64` | Runtime env server; diisi oleh deploy dari secret `MIYOCHAT_NEW_FIREBASE_SERVICE_ACCOUNT_BASE64`. Kosong = push nonaktif |
| `MEDIA_SIGNING_SECRET` | Memakai `JWT_SECRET`; aman, tetapi memutar `JWT_SECRET` akan membatalkan URL media |
| `TRUST_PROXY` | Rate limit menghitung semua pengguna sebagai satu IP saat di belakang Cloudflare |

Buat `JWT_SECRET`:
```bash
openssl rand -base64 48
```
Atau, dari HP tanpa terminal, kunjungi generator acak tepercaya dan tempel hasilnya (minimal 32 karakter).

---

## 5. Vercel (web)

Buka: **Vercel → Project → Settings → Environment Variables** (Production **dan** Preview).

| Nama | Contoh |
|---|---|
| `NEXT_PUBLIC_API_URL` | `https://api.domain-anda.com/api` |
| `NEXT_PUBLIC_WS_URL` | `wss://api.domain-anda.com/ws` |
| `NEXT_PUBLIC_SITE_URL` | `https://miyochat.vercel.app` |

Semua berawalan `NEXT_PUBLIC_` sehingga **terekspos ke browser** — jangan pernah menaruh
rahasia (JWT secret, service account) di sini.

---

## 6. Kenapa `MIYOCHAT_NEW_KEY_PASSWORD` harus sama dengan `MIYOCHAT_NEW_KEYSTORE_PASSWORD`

Log Setup Keystore berisi baris:

```
Warning: Different store and key passwords not supported for PKCS12 Keystores.
Ignoring user-specified keypass value.
```

Format keystore **PKCS12** (default keytool modern) hanya mendukung satu password untuk
store dan key. Keytool mengabaikan `-keypass` yang berbeda dan memakai password store.

Karena itu `tools/patch_android.sh` menulis `key.properties` seperti ini:

```properties
storePassword=<MIYOCHAT_NEW_KEYSTORE_PASSWORD>
keyPassword=<MIYOCHAT_NEW_KEY_PASSWORD atau MIYOCHAT_NEW_KEYSTORE_PASSWORD bila kosong>
keyAlias=<MIYOCHAT_NEW_KEY_ALIAS atau miyochat-prod>
```

Kalau `MIYOCHAT_NEW_KEY_PASSWORD` diisi nilai **berbeda**, Gradle akan gagal saat menandatangani dengan
`Cannot recover key` / `Given final block not properly padded`.
Cara paling aman: **salin nilai yang sama** ke kedua secret.

### Cara mengenali gejalanya

| Gejala di log GitHub Actions | Arti |
|---|---|
| `KeytoolException: Failed to read key … not properly padded` | `MIYOCHAT_NEW_KEY_PASSWORD` ≠ `MIYOCHAT_NEW_KEYSTORE_PASSWORD` |
| `Cannot recover key` | Sama seperti di atas |
| `APK ditandatangani DEBUG padahal MIYOCHAT_NEW_KEYSTORE_BASE64 ada` | Perbaikan signing belum jalan / keystore salah |

Sejak perbaikan terbaru, `tools/patch_android.sh` **berhenti lebih awal** (dalam hitungan
detik, bukan 7 menit) dengan pesan:

```
[android][err] MIYOCHAT_NEW_KEY_PASSWORD BERBEDA dari MIYOCHAT_NEW_KEYSTORE_PASSWORD. …
```

Bila itu muncul, cukup samakan kedua secret itu lalu jalankan ulang **Build APK** — tidak ada
yang perlu diubah di kode.

### Kenapa ini mudah terjadi

`tools/gen-keystore.sh` versi lama membuat **dua** password acak terpisah, lalu mencetak
keduanya ke `passwords.txt`. Saat keytool membuat keystore PKCS12, ia mengabaikan `-keypass`
dan hanya menyimpan password store. Akibatnya `passwords.txt` berisi `MIYOCHAT_NEW_KEY_PASSWORD` yang
secara teknis **tidak pernah tersimpan di dalam keystore**.

Skrip sekarang menyamakan keduanya secara eksplisit dan menolak `MIYOCHAT_NEW_KEY_PASSWORD` yang berbeda,
jadi kesalahan ini tidak bisa terulang saat membuat keystore baru.

Untuk identitas baru, gunakan hanya pasangan secret `MIYOCHAT_NEW_*` dari keystore baru dan daftarkan SHA-1 barunya. Jangan salin keystore/fingerprint legacy; workflow memang memisahkan namespace agar key lama tetap menjadi backup.

---

## 7. Alur nilai dari secret sampai ke APK

```
GitHub Secret/Variable
        │
        ├─ API_BASE_URL / WS_BASE_URL / MIYOCHAT_NEW_GOOGLE_WEB_CLIENT_ID
        │        └─ step "Tentukan konfigurasi build"  → outputs api/ws/google
        │                └─ flutter build apk --dart-define=API_BASE_URL=... 
        │                        └─ dibaca AppConfig (mobile/lib/config/app_config.dart)
        │
        ├─ MIYOCHAT_NEW_KEYSTORE_BASE64 + password + alias
        │        └─ tools/patch_android.sh → android/app/miyochat-new-release.jks
        │                                  + android/key.properties
        │                └─ Gradle signingConfig release
        │
        └─ MIYOCHAT_NEW_GOOGLE_SERVICES_JSON_BASE64
                 └─ tools/patch_android.sh → android/app/google-services.json
                         └─ settings.gradle.kts : plugin google-services 4.4.4 (apply false)
                                 └─ app/build.gradle.kts : apply(plugin) + desugaring
                                         └─ FCM (firebase_messaging di Flutter)
```

Nilai yang dibakar ke APK bersifat **permanen** untuk build itu. Mengubah `API_BASE_URL`
berarti harus build ulang APK.

---

## 8. Kalau ada yang salah

| Gejala | Penyebab paling sering |
|---|---|
| `flutter build apk` gagal: `Cannot recover key` | `MIYOCHAT_NEW_KEY_PASSWORD` ≠ `MIYOCHAT_NEW_KEYSTORE_PASSWORD` (§6) |
| `Keystore file not found` | `MIYOCHAT_NEW_KEYSTORE_BASE64` kosong atau terpotong saat menempel |
| APK terpasang, login Google error 10 / `DEVELOPER_ERROR` | SHA-1 APK belum didaftarkan di Google Cloud / `google-services.json` beda project |
| Web: `Failed to fetch` | `CORS_ORIGINS` di server belum memuat domain Vercel |
| Web: WebSocket langsung putus | `NEXT_PUBLIC_WS_URL` masih `ws://` padahal situs `https://` |
| Push tidak masuk | `MIYOCHAT_NEW_FIREBASE_SERVICE_ACCOUNT_BASE64` kosong atau `MIYOCHAT_NEW_GOOGLE_SERVICES_JSON_BASE64` beda project |
| Semua pengguna kena rate limit bersamaan | `TRUST_PROXY` belum diisi saat di belakang Cloudflare |

Lihat juga [`docs/SETUP-CHECKLIST.md`](SETUP-CHECKLIST.md) untuk urutan 10 langkah dari HP,
dan [`docs/DEPLOYMENT.md`](DEPLOYMENT.md) untuk detail deploy server.
