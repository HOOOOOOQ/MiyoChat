# Secrets, Variables, dan Environment — rujukan tunggal

Semua nilai yang dibutuhkan MiyoChat, di mana menaruhnya, dan apa yang terjadi kalau kosong.
Halaman ini adalah **satu-satunya** rujukan; dokumen lain hanya menautkan ke sini.

---

## 1. Ringkasan cepat

| Tempat | Untuk apa | Wajib? |
|---|---|---|
| GitHub → Settings → Secrets and variables → **Actions → Secrets** | Keystore, password, base64 `google-services.json`, service account Firebase | Ya untuk APK bertanda tangan release |
| GitHub → Settings → Secrets and variables → **Actions → Variables** | `API_BASE_URL`, `WS_BASE_URL`, `GOOGLE_WEB_CLIENT_ID` | Ya untuk APK yang bisa login |
| Pterodactyl (server) → **Startup / Environment** | `MONGODB_URI`, `JWT_SECRET`, dll. | Ya |
| Vercel → Project → **Settings → Environment Variables** | `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_WS_URL` | Ya untuk web |
| Build APK (`--dart-define`) | Nilai yang dibakar ke APK saat build | Diisi workflow dari Secrets/Variables |

---

## 2. GitHub Actions → Secrets

Buka: **repo → Settings → Secrets and variables → Actions → tab Secrets → New repository secret**

| Nama | Isi | Wajib | Catatan |
|---|---|---|---|
| `KEYSTORE_BASE64` | isi `keystore-base64.txt` dari artifact Setup Keystore | Ya (release) | Satu baris, tanpa spasi/enter |
| `KEYSTORE_PASSWORD` | dari `passwords.txt` | Ya (release) | |
| `KEY_ALIAS` | `miyochat` | Ya (release) | |
| `KEY_PASSWORD` | **sama persis** dengan `KEYSTORE_PASSWORD` | Ya (release) | Lihat §6 — PKCS12 memaksa ini |
| `GOOGLE_SERVICES_JSON_BASE64` | `base64 -w0 google-services.json` | Opsional | Tanpa ini FCM tidak aktif, app tetap jalan. Package di file harus `com.miyochat.app` |
| `FIREBASE_SERVICE_ACCOUNT_BASE64` | base64 service account Firebase | Tidak | Hanya untuk **server**, bukan APK |

> Tanpa `KEYSTORE_BASE64`, APK tetap dibangun tetapi ditandatangani **debug key** dan workflow
> mencetak `::warning::` besar. APK itu bisa dipasang untuk uji, **tidak bisa** dipakai di Play
> Store, dan Google Sign-In akan gagal karena SHA-1 tidak terdaftar di Google Cloud.

---

## 3. GitHub Actions → Variables

Buka: **repo → Settings → Secrets and variables → Actions → tab Variables → New repository variable**

| Nama | Contoh | Wajib | Catatan |
|---|---|---|---|
| `API_BASE_URL` | `https://api.domain-anda.com/api` | Ya | Termasuk `/api`, tanpa trailing slash |
| `WS_BASE_URL` | `wss://api.domain-anda.com/ws` | Tidak | Diturunkan otomatis dari `API_BASE_URL` bila kosong |
| `GOOGLE_WEB_CLIENT_ID` | `1234567890-abc.apps.googleusercontent.com` | Ya | Tipe **Web**, **bukan** Android |

Workflow membaca dengan urutan prioritas: **input dispatch → Secret → Variable**.
Jadi mengisi di tab Secrets juga berfungsi; Variables lebih tepat karena nilainya bukan rahasia.

Bila `GOOGLE_WEB_CLIENT_ID` kosong, workflow mencetak
`::warning::GOOGLE_WEB_CLIENT_ID kosong — Google Sign-In akan gagal di APK ini.`

---

## 4. Pterodactyl (server)

Buka: **panel → server Anda → Startup** (atau berkas `.env` di direktori server).

Isi lengkap ada di [`server/.env.example`](../server/.env.example). Nilai **wajib**:

| Variabel | Contoh | Tanpa ini |
|---|---|---|
| `MONGODB_URI` | `mongodb+srv://user:pass@cluster/miyochat` | Server gagal start |
| `JWT_SECRET` | `openssl rand -base64 48` | Server gagal start |
| `GOOGLE_CLIENT_ID` | Web Client ID (sama dengan `GOOGLE_WEB_CLIENT_ID`) | Login Google ditolak (401) |
| `CORS_ORIGINS` | `https://miyochat.vercel.app` | Browser memblokir request (CORS) |

Nilai opsional yang sering dilupakan:

| Variabel | Akibat bila kosong |
|---|---|
| `FIREBASE_SERVICE_ACCOUNT_BASE64` | Push notification nonaktif; aplikasi tetap jalan |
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

## 6. Kenapa `KEY_PASSWORD` harus sama dengan `KEYSTORE_PASSWORD`

Log Setup Keystore berisi baris:

```
Warning: Different store and key passwords not supported for PKCS12 Keystores.
Ignoring user-specified keypass value.
```

Format keystore **PKCS12** (default keytool modern) hanya mendukung satu password untuk
store dan key. Keytool mengabaikan `-keypass` yang berbeda dan memakai password store.

Karena itu `tools/patch_android.sh` menulis `key.properties` seperti ini:

```properties
storePassword=<KEYSTORE_PASSWORD>
keyPassword=<KEY_PASSWORD atau KEYSTORE_PASSWORD bila kosong>
keyAlias=<KEY_ALIAS atau miyochat>
```

Kalau `KEY_PASSWORD` diisi nilai **berbeda**, Gradle akan gagal saat menandatangani dengan
`Cannot recover key` / `Given final block not properly padded`.
Cara paling aman: **salin nilai yang sama** ke kedua secret.

### Cara mengenali gejalanya

| Gejala di log GitHub Actions | Arti |
|---|---|
| `KeytoolException: Failed to read key … not properly padded` | `KEY_PASSWORD` ≠ `KEYSTORE_PASSWORD` |
| `Cannot recover key` | Sama seperti di atas |
| `APK ditandatangani DEBUG padahal KEYSTORE_BASE64 ada` | Perbaikan signing belum jalan / keystore salah |

Sejak perbaikan terbaru, `tools/patch_android.sh` **berhenti lebih awal** (dalam hitungan
detik, bukan 7 menit) dengan pesan:

```
[android][err] KEY_PASSWORD BERBEDA dari KEYSTORE_PASSWORD. …
```

Bila itu muncul, cukup samakan kedua secret itu lalu jalankan ulang **Build APK** — tidak ada
yang perlu diubah di kode.

### Kenapa ini mudah terjadi

`tools/gen-keystore.sh` versi lama membuat **dua** password acak terpisah, lalu mencetak
keduanya ke `passwords.txt`. Saat keytool membuat keystore PKCS12, ia mengabaikan `-keypass`
dan hanya menyimpan password store. Akibatnya `passwords.txt` berisi `KEY_PASSWORD` yang
secara teknis **tidak pernah tersimpan di dalam keystore**.

Skrip sekarang menyamakan keduanya secara eksplisit dan menolak `KEY_PASSWORD` yang berbeda,
jadi kesalahan ini tidak bisa terulang saat membuat keystore baru.

Untuk keystore yang **sudah terlanjur** dibuat, cukup tetapkan `KEY_PASSWORD` =
`KEYSTORE_PASSWORD` di GitHub Secrets. Tidak perlu membuat keystore baru dan tidak perlu
mendaftar ulang SHA-1 ke Firebase.

---

## 7. Alur nilai dari secret sampai ke APK

```
GitHub Secret/Variable
        │
        ├─ API_BASE_URL / WS_BASE_URL / GOOGLE_WEB_CLIENT_ID
        │        └─ step "Tentukan konfigurasi build"  → outputs api/ws/google
        │                └─ flutter build apk --dart-define=API_BASE_URL=... 
        │                        └─ dibaca AppConfig (mobile/lib/config/app_config.dart)
        │
        ├─ KEYSTORE_BASE64 + password + alias
        │        └─ tools/patch_android.sh → android/app/miyochat-release.jks
        │                                  + android/key.properties
        │                └─ Gradle signingConfig release
        │
        └─ GOOGLE_SERVICES_JSON_BASE64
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
| `flutter build apk` gagal: `Cannot recover key` | `KEY_PASSWORD` ≠ `KEYSTORE_PASSWORD` (§6) |
| `Keystore file not found` | `KEYSTORE_BASE64` kosong atau terpotong saat menempel |
| APK terpasang, login Google error 10 / `DEVELOPER_ERROR` | SHA-1 APK belum didaftarkan di Google Cloud / `google-services.json` beda project |
| Web: `Failed to fetch` | `CORS_ORIGINS` di server belum memuat domain Vercel |
| Web: WebSocket langsung putus | `NEXT_PUBLIC_WS_URL` masih `ws://` padahal situs `https://` |
| Push tidak masuk | `FIREBASE_SERVICE_ACCOUNT_BASE64` kosong atau `GOOGLE_SERVICES_JSON_BASE64` beda project |
| Semua pengguna kena rate limit bersamaan | `TRUST_PROXY` belum diisi saat di belakang Cloudflare |

Lihat juga [`docs/SETUP-CHECKLIST.md`](SETUP-CHECKLIST.md) untuk urutan 10 langkah dari HP,
dan [`docs/DEPLOYMENT.md`](DEPLOYMENT.md) untuk detail deploy server.
