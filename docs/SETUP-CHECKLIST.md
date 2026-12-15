# Setup Checklist — dari nol, hanya dengan HP + browser

Ikuti berurutan. Setiap langkah punya "selesai bila…" agar tidak ada yang terlewat.
Total waktu realistis: **60–90 menit** (kebanyakan menunggu build).

> Anda **tidak perlu** laptop. Semua langkah bisa dikerjakan dari browser di Android,
> dan keystore bisa dibuat oleh GitHub Actions.

---

## 1. Buat repo GitHub PRIVATE & unggah project

**Selesai bila:** repo berisi folder `server/`, `web/`, `mobile/`, `branding/`, `tools/`,
`docs/`, `design/`, dan `.github/workflows/`.

1. Buka <https://github.com/new>.
2. Nama: `miyochat` (atau bebas). **Pilih Private** — wajib, karena artifact keystore
   berisi password.
3. Jangan centang README/gitignore (project sudah punya).
4. Unggah file:
   - Cara mudah: **Add file → Upload files**, seret semua isi ZIP (bukan folder pembungkusnya).
   - Cara git (opsional):
     ```bash
     git init && git add -A && git commit -m "MiyoChat 2.0"
     git branch -M main
     git remote add origin https://github.com/USERNAME/miyochat.git
     git push -u origin main
     ```
5. Pastikan branch **main**.

> **Jangan** unggah `server/.env`, `.jks`, `google-services.json`, atau isi `keystore-miyochat-new/`.

> ⚠️ Pastikan repo **PRIVATE** sebelum menjalankan langkah 2. Artifact `miyochat-new-keystore-SIMPAN-LALU-HAPUS` berisi keystore + password; jangan biarkan artifact tersedia di repo publik dan hapus setelah secrets tersimpan.

---

## 2. Jalankan workflow "Setup Keystore" → salin SHA-1 & SHA-256

**Selesai bila:** job summary menampilkan blok berisi `SHA-1` dan `SHA-256`, dan artifact
`miyochat-new-keystore-SIMPAN-LALU-HAPUS` ada.

0. **Aktifkan GitHub Actions dulu** (kalau tidak, sidebar workflow kosong dan tombol
   *Run workflow* tidak muncul):
   **Settings → Actions → General → Actions permissions → Allow all actions and reusable workflows → Save**.
   Cek: tab **Actions** harus menampilkan **Setup Keystore** dan **Build APK** di sidebar.
   > Repo privat tidak otomatis punya Actions aktif — ini penyebab paling umum
   > "workflow tidak muncul" padahal file `.github/workflows/*.yml` sudah ada.
1. Repo → tab **Actions**.
2. Pilih **Setup Keystore** di sidebar → **Run workflow** (kanan).
3. Isi `confirm` dengan **`BUAT-KEYSTORE-BARU`** (huruf besar, persis). `alias` biarkan `miyochat-prod`.
4. Jalankan → tunggu ±1 menit.
5. Buka run tersebut → **Summary** → salin:
   ```text
   Package name : apps.miyochat.my.id
   SHA-1        : AB:CD:…
   SHA-256      : 12:34:…
   ```
   Simpan sementara di catatan HP.

> Workflow hanya menolak bila secret `MIYOCHAT_NEW_KEYSTORE_BASE64` sudah ada. Secret `KEYSTORE_BASE64` lama sengaja diabaikan dan dibiarkan utuh. Jangan timpa atau hapus secret legacy; key baru memakai namespace `MIYOCHAT_NEW_*`.

---

## 3. Firebase/GCP project baru + OAuth consent + client IDs

**Selesai bila:** ada satu project baru `miyochat-production` dan 2 Client ID: satu tipe **Web**, satu tipe **Android**.

1. Buka <https://console.firebase.google.com/> → **Add project** → beri nama `miyochat-production`. Jika Project ID persis itu tidak tersedia, gunakan ID unik yang ditawarkan dan catat ID serta nomor project. Project Firebase ini sekaligus project Google Cloud; jangan membuat project kedua.
2. **APIs & Services → OAuth consent screen**:
   - User type: **External** → Create.
   - App name: `MiyoChat`, email dukungan: email Anda.
   - Scopes: tambahkan `.../auth/userinfo.email` dan `.../auth/userinfo.profile`.
   - **Test users**: tambahkan email Google yang akan dipakai login (selama status "Testing",
     hanya test user yang bisa masuk).
3. **APIs & Services → Credentials → Create credentials → OAuth client ID**:
   - **Tipe Android**
     - Name: `MiyoChat Android`
     - Package name: **`apps.miyochat.my.id`**
     - SHA-1: tempel SHA-1 dari langkah 2.
   - **Create credentials → OAuth client ID → tipe Web application**
     - Name: `MiyoChat Web`
     - Authorized JavaScript origins: `https://<domain-vercel-anda>.vercel.app` (boleh diisi
       nanti setelah deploy).
     - **Salin Web Client ID baru** (`…apps.googleusercontent.com`) — simpan sebagai `MIYOCHAT_NEW_GOOGLE_WEB_CLIENT_ID` (Actions Variable) dan `MIYOCHAT_NEW_GOOGLE_CLIENT_ID` (Actions Secret; server runtime menerimanya sebagai `GOOGLE_CLIENT_ID`). **Bukan** client secret.

> Client secret tidak dipakai di mana pun. Aplikasi Android & web memakai ID token.

---

## 4. Firebase: tambah app Android + fingerprint → google-services.json

**Selesai bila:** Anda punya file `google-services.json` dari project `miyochat-production` dan isi base64-nya.

1. Gunakan project Firebase BARU yang dibuat pada langkah 3—jangan buat project kedua atau pakai project lama.
2. Project settings (⚙️) → **Your apps** → ikon Android → **Add app**:
   - Android package name: **`apps.miyochat.my.id`**
   - App nickname: `MiyoChat`
   - Register app → di app settings, tambahkan **SHA-1 dan SHA-256 release** dari langkah 2.
   - **Download google-services.json** lagi setelah fingerprint didaftarkan.
3. Simpan isi file itu sebagai secret (langkah 5). Untuk membuat base64 dari HP:
   - Buka <https://base64guru.com/> (atau aplikasi base64 apa pun), pilih file
     `google-services.json`, salin hasil base64 (satu baris panjang).
   - **Hati-hati:** file ini bukan rahasia super, tetapi tetap jangan di-commit.
4. (Opsional) **Cloud Messaging** sudah aktif otomatis. Untuk push dari server, buka
   **Project settings → Service accounts → Generate new private key** → simpan JSON →
   base64 → secret `MIYOCHAT_NEW_FIREBASE_SERVICE_ACCOUNT_BASE64` (untuk server).

---

## 5. Simpan keystore ke Secrets, hapus artifact

> Rujukan lengkap semua secret/variable: [`docs/SECRETS.md`](SECRETS.md).

**Selesai bila:** empat signing secret baru tersimpan, OAuth/Firebase values baru sudah terdaftar, dan artifact sudah dihapus.

1. Unduh artifact **miyochat-new-keystore-SIMPAN-LALU-HAPUS** dari run langkah 2 (di halaman run →
   bagian **Artifacts**).
2. Buka `keystore-base64.txt` (satu baris panjang).
3. Repo → **Settings → Secrets and variables → Actions → New repository secret**:

   | Nama | Nilai |
   |---|---|
   | `MIYOCHAT_NEW_KEYSTORE_BASE64` | isi `keystore-base64.txt` (satu baris, tanpa spasi/enter) |
   | `MIYOCHAT_NEW_KEYSTORE_PASSWORD` | dari `passwords.txt` |
   | `MIYOCHAT_NEW_KEY_ALIAS` | `miyochat-prod` |
   | `MIYOCHAT_NEW_KEY_PASSWORD` | **HARUS SAMA PERSIS** dengan `MIYOCHAT_NEW_KEYSTORE_PASSWORD` — lihat catatan di bawah |
   | `MIYOCHAT_NEW_GOOGLE_SERVICES_JSON_BASE64` | base64 `google-services.json` (opsional, untuk FCM) |
   | `MIYOCHAT_NEW_FIREBASE_SERVICE_ACCOUNT_BASE64` | base64 service account dari Firebase project baru (khusus server, opsional) |

   > ⚠️ **`MIYOCHAT_NEW_KEY_PASSWORD` harus sama dengan `MIYOCHAT_NEW_KEYSTORE_PASSWORD`.**
   > Log Setup Keystore menampilkan: `Different store and key passwords not supported
   > for PKCS12 Keystores. Ignoring user-specified keypass value.`
   > Artinya keytool **mengabaikan** `-keypass` dan memakai password store. Kalau Anda mengisi
   > `MIYOCHAT_NEW_KEY_PASSWORD` dengan nilai berbeda, penandatanganan APK akan gagal dengan
   > `Given final block not properly padded` atau `Cannot recover key`.
   > Cukup salin nilai yang sama ke dua secret tersebut, atau **lewati `MIYOCHAT_NEW_KEY_PASSWORD`
   > sama sekali** — `tools/patch_android.sh` otomatis memakai `MIYOCHAT_NEW_KEYSTORE_PASSWORD`.
   >
   > Versi baru Setup Keystore membuat alias/password untuk signing key BARU. Jangan gunakan fingerprint atau keystore legacy untuk package baru; nama secret `MIYOCHAT_NEW_*` sengaja terpisah agar credential lama tetap menjadi backup.

4. **Hapus artifact**: halaman run → Artifacts → ikon 🗑. (Retention otomatis 1 hari.)
5. Simpan salinan `miyochat-new-release.jks` + password di password manager. Kehilangan = tidak bisa
   update aplikasi.

---

## 6. MongoDB + deploy server di Pterodactyl

**Selesai bila:** `https://api.domain-anda.com/api/health` mengembalikan `{"ok":true,...}`.

1. **MongoDB Atlas** (<https://cloud.mongodb.com>): buat cluster gratis → Database Access →
   user + password → Network Access → `0.0.0.0/0` (atau IP node) → Connect → salin
   connection string `mongodb+srv://…/miyochat`.
2. **Pterodactyl panel**: buat server baru dengan egg **Node.js**:
   - Node version: **20** (atau 22).
   - Startup command: `npm start`
   - Alokasi port (mis. `3000`) → variabel `PORT` diisi port itu.
3. Unggah isi folder **`server/`** (bukan folder pembungkusnya) lewat File Manager, atau
   gunakan Git deploy bila tersedia.
4. Di tab **Startup / Variables**, isi environment:
   ```env
   NODE_ENV=production
   PORT=3000
   TRUST_PROXY=1
   MONGODB_URI=mongodb+srv://…
   JWT_SECRET=<openssl rand -base64 48 — buat di https://randomkeygen.com/ (512-bit)>
   JWT_ACCESS_TTL=15m
   JWT_REFRESH_TTL=30d
   GOOGLE_CLIENT_ID=<Web client ID dari langkah 3>
   CORS_ORIGINS=https://<domain-vercel-anda>.vercel.app
   UPLOAD_DIR=/home/container/uploads
   FIREBASE_SERVICE_ACCOUNT_BASE64=<opsional>
   ```
5. **Cara utama: biarkan GitHub Actions yang deploy.** Isi 6 secret berikut, lalu jalankan
   workflow **Deploy Server** (Actions → Deploy Server → Run workflow):

   | Secret | Isi |
   |---|---|
   | `MONGODB_URI` | connection string Atlas |
   | `JWT_SECRET` | ≥ 32 karakter acak |
   | `GOOGLE_CLIENT_ID` | Web client ID dari langkah 3 |
   | `PTERO_PANEL_URL` | `https://panel.domain-anda.com` (tanpa `/api`) |
   | `PTERO_API_KEY` | **Client API key** dari panel: Account → API Credentials |
   | `PTERO_SERVER_ID` | ID server (angka) di URL panel, mis. `/server/1` → `1` |

   Workflow akan: tes → susun `.env` → unggah kode sebagai satu arsip → `npm ci --omit=dev`
   → restart → (bila `API_BASE_URL` diisi) cek `/api/health`.
   `.env` di server **tidak** memuat `PORT` — panel yang menyuntikkan port.

6. **Cara manual** (bila API panel tidak bisa dipakai): buat arsip `server/` tanpa
   `node_modules`/`.env`, unggah lewat **File Manager → Upload**, klik kanan → **Unarchive**,
   lalu buat berkas `.env` lewat File Manager. Kerangka `.env` dan langkah lengkapnya ada di
   [DEPLOYMENT.md](DEPLOYMENT.md) (§ Deploy manual lewat panel). **Jangan** hapus `uploads/`.
7. Jalankan **Start**. Cek Console: `MiyoChat API listening on http://0.0.0.0:<port>`.
8. Pasang reverse proxy TLS (Cloudflare / Nginx) ke port server, dengan dukungan **WebSocket
   upgrade** untuk `/ws`. Lihat [DEPLOYMENT.md](DEPLOYMENT.md).
   > Aplikasi Android **release menolak `http://` dan `ws://`**. Tanpa HTTPS, APK tidak bisa
   > login. Lihat § HTTPS di DEPLOYMENT.md untuk dua pilihan (Cloudflare Tunnel atau
   > domain + reverse proxy).
9. Uji di browser HP: `https://api.domain-anda.com/api/health` → harus `{"ok":true,...}`.

---

## 7. Deploy web di Vercel

**Selesai bila:** halaman web terbuka dan menampilkan QR pairing.

1. <https://vercel.com/new> → **Import Git Repository** → pilih repo `miyochat`.
2. **Root Directory**: `web` (penting!).
3. Framework: Next.js (terdeteksi otomatis).
4. Environment Variables (Production + Preview):
   ```env
   NEXT_PUBLIC_API_URL=https://api.domain-anda.com/api
   NEXT_PUBLIC_WS_URL=wss://api.domain-anda.com/ws
   NEXT_PUBLIC_SITE_URL=https://<project>.vercel.app
   ```
5. **Deploy**.
6. Kembali ke langkah 6: tambahkan domain Vercel ke `CORS_ORIGINS` server, lalu **Restart**.

---

## 8. Isi secrets/vars API_BASE_URL, WS_BASE_URL, MIYOCHAT_NEW_GOOGLE_WEB_CLIENT_ID

> Rujukan lengkap: [`docs/SECRETS.md`](SECRETS.md).

**Selesai bila:** `Build APK` membaca nilai yang benar (lihat log "API_BASE_URL = …").

Repo → **Settings → Secrets and variables → Actions**:

Tidak ada nilai yang benar-benar rahasia di sini, jadi **Variables** lebih tepat
(Settings → Secrets and variables → Actions → tab **Variables**):

| Nama | Nilai |
|---|---|
| `API_BASE_URL` | `https://api.domain-anda.com/api` |
| `WS_BASE_URL` | `wss://api.domain-anda.com/ws` |
| `MIYOCHAT_NEW_GOOGLE_WEB_CLIENT_ID` | `…apps.googleusercontent.com` (tipe **Web**) |
| `MIYOCHAT_NEW_RELEASE_SHA1` | SHA-1 dari signing key baru; dipakai untuk membandingkan APK. Tidak ada nilai bawaan — jangan isi SHA-1 lama |

> Workflow membaca **Secrets lebih dulu, lalu Variables** — isi salah satu saja sudah cukup.
> `WS_BASE_URL` diturunkan otomatis dari `API_BASE_URL` bila kosong.

---

## 9. Jalankan "Build APK" → unduh APK, cocokkan SHA-1 di summary

**Selesai bila:** artifact `MiyoChat-release.apk` terunduh dan SHA-1 di summary Build APK
**sama** dengan SHA-1 di summary Setup Keystore.

1. Actions → **Build APK** → **Run workflow** (branch `main`).
2. Tunggu ±10–15 menit (build pertama mengunduh Gradle + Flutter).
3. Buka run → **Summary** → periksa blok:
   ```text
   Package name : apps.miyochat.my.id
   SHA-1        : AB:CD:…   ← harus sama dengan langkah 2
   SHA-256      : 12:34:…
   ```
   - Bila muncul **⚠️ PERINGATAN: APK DITANDATANGANI DEBUG KEY**, berarti `MIYOCHAT_NEW_KEYSTORE_BASE64`
     belum terbaca. Periksa nama secret.
4. Unduh artifact → pasang APK di HP (izinkan "Install unknown apps").
5. Buka aplikasi → **Lanjutkan dengan Google** → pilih username → mulai chat.

### Uji fungsional minimum (perlu perangkat)

- [ ] Login Google berhasil (bukan DEVELOPER_ERROR).
- [ ] Bisa membuat username & masuk ke daftar chat.
- [ ] Buka web di browser → QR muncul → scan dari HP → **layar konfirmasi label** → setujui.
- [ ] Browser masuk otomatis, daftar chat web tampil.
- [ ] Kirim pesan dari HP → muncul di web dalam < 2 detik, centang berubah.
- [ ] Kirim gambar dari web → tampil di HP setelah dekripsi.
- [ ] Tutup HP (offline) → kirim dari web → buka HP → pesan masuk saat reconnect.
- [ ] Buka dua akun berbeda → percakapan tidak bisa diakses akun ketiga.
- [ ] Push: matikan layar HP → kirim pesan → notifikasi generik muncul (bila FCM disetel).
- [ ] Ganti tema di Pengaturan → seluruh UI berubah, teks tetap terbaca.

---

## 10. Troubleshooting Google Sign-In

| Pesan | Arti | Perbaikan |
|---|---|---|
| `ApiException: 10` / `DEVELOPER_ERROR` | **SHA-1 atau package name tidak cocok** | Daftarkan SHA-1 dari summary **Build APK** (bukan dari keystore lama). Pastikan package `apps.miyochat.my.id` di OAuth Android & Firebase |
| `ApiException: 12500` | OAuth consent belum diisi | Lengkapi OAuth consent screen |
| `ApiException: 12501` | Dibatalkan pengguna | Normal |
| `ApiException: 7` | Tidak ada jaringan / Play Services | Coba perangkat dengan Play Store |
| ID token `null` | `serverClientId` kosong / tipe client salah | `MIYOCHAT_NEW_GOOGLE_WEB_CLIENT_ID` harus tipe **Web** |
| Workflow tidak muncul di tab Actions | Actions nonaktif | Settings → Actions → General → **Allow all actions** → Save |
| Server: `401 Token Google tidak valid` | `GOOGLE_CLIENT_ID` server ≠ Web client | Samakan nilainya |
| Server: `401 audience mismatch` | APK memakai Web client lain | Cek secret `MIYOCHAT_NEW_GOOGLE_WEB_CLIENT_ID` |
| Login OK di debug, gagal di release | Dua SHA-1 berbeda | Daftarkan keduanya, atau pakai keystore release |
| Web tidak bisa connect | `CORS_ORIGINS` belum memuat domain Vercel | Tambahkan lalu restart server |
| WebSocket gagal (`wss`) | Reverse proxy tidak meneruskan upgrade | Lihat DEPLOYMENT.md |
| `https://api.…` → `ECONNRESET` | Connector tunnel belum jalan | Isi 3 nilai `CLOUDFLARE_*`, lalu **Deploy Server** |
| `[tunnel] dinonaktifkan` | Ketiga nilai tunnel belum terbaca | Cek nama secret: `CLOUDFLARE_TUNNEL_ID`, `CLOUDFLARE_HOSTNAME`, `CLOUDFLARE_TUNNEL_CREDENTIALS` |
| `TunnelID (…) tidak sama` | `CLOUDFLARE_TUNNEL_ID` ≠ isi berkas kredensial | Salin dari tunnel yang sama (`cloudflared tunnel list`) |
| `bukan base64 dari JSON` | Yang di-base64 salah berkas | Harus `<uuid>.json`, bukan `cert.pem`/`config.yml` |

---

## Setelah semuanya jalan

- [ ] Ganti `JWT_SECRET` hanya bila Anda siap semua pengguna login ulang.
- [ ] Backup MongoDB secara berkala.
- [ ] Pantau `/api/health` dan `/healthz`.
- [ ] Baca [../docs/E2EE.md](E2EE.md) dan [DECISIONS.md](DECISIONS.md) untuk batasan yang perlu
      diketahui pengguna.
- [ ] Jangan pernah menjalankan **Setup Keystore** lagi.

---

## Kesiapan HTTPS (Cloudflare Tunnel)

APK release **menolak** `http://` dan `ws://`, jadi HTTPS wajib sebelum aplikasi bisa
login. Alur lengkapnya ada di [DEPLOYMENT.md](DEPLOYMENT.md); ringkasnya:

- [ ] `miyo.my.id` memakai nameserver Cloudflare (cek: `nslookup -type=NS miyo.my.id`).
- [ ] Tunnel dibuat dan CNAME `api.miyo.my.id` terpasang
      (`cloudflared tunnel route dns miyochat api.miyo.my.id`).
- [ ] Tiga nilai terisi: `CLOUDFLARE_TUNNEL_ID`, `CLOUDFLARE_HOSTNAME`,
      `CLOUDFLARE_TUNNEL_CREDENTIALS` (secret — berisi `TunnelSecret`, jangan commit).
- [ ] **Deploy Server** dijalankan ulang setelah secret diisi. Mengisi secret saja
      tidak berefek sampai ada deploy, karena `.env` disusun saat deploy.
- [ ] `node tools/check-host.mjs api.miyo.my.id` keluar dengan kode `0`.
- [ ] `API_BASE_URL=https://api.miyo.my.id/api` dan
      `WS_BASE_URL=wss://api.miyo.my.id/ws` terisi sebagai **Variable**.
- [ ] **Build APK** dijalankan ulang agar APK memakai alamat baru.
