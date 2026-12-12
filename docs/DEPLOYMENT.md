# Deploy

## Server di Pterodactyl (rekomendasi)

1. **Egg Node.js** (Node 20/22). Startup command: `npm start`.
2. Unggah isi folder `server/` ke root server (bukan folder pembungkusnya).
3. Jalankan **Install** (`npm install --omit=dev`) lalu **Start**.
4. Variabel environment (tab Startup):

   ```env
   NODE_ENV=production
   PORT=3000                 # pakai port alokasi panel
   TRUST_PROXY=1             # 1 hop reverse proxy (Cloudflare/Nginx)
   MONGODB_URI=mongodb+srv://…
   JWT_SECRET=<≥32 karakter acak>
   JWT_ACCESS_TTL=15m
   JWT_REFRESH_TTL=30d
   GOOGLE_CLIENT_ID=<web client id>
   CORS_ORIGINS=https://miyochat.vercel.app
   UPLOAD_DIR=/home/container/uploads
   MAX_UPLOAD_BYTES=10485760
   MEDIA_URL_TTL_SECONDS=300
   FIREBASE_SERVICE_ACCOUNT_BASE64=<opsional>
   ```

5. **Reverse proxy TLS** wajib mendukung WebSocket. Contoh Nginx:

   ```nginx
   server {
     listen 443 ssl http2;
     server_name api.contoh.com;

     client_max_body_size 12m;

     location /ws {
       proxy_pass http://127.0.0.1:3000;
       proxy_http_version 1.1;
       proxy_set_header Upgrade $http_upgrade;
       proxy_set_header Connection "upgrade";
       proxy_set_header Host $host;
       proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
       proxy_set_header X-Forwarded-Proto $scheme;
       proxy_read_timeout 90s;
     }

     location /api/ {
       proxy_pass http://127.0.0.1:3000;
       proxy_set_header Host $host;
       proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
       proxy_set_header X-Forwarded-Proto $scheme;
     }
   }
   ```

6. Cek: `curl https://api.contoh.com/api/health`.

> **Port & bind:** server bind ke `0.0.0.0` dan membaca `PORT` dari environment, sesuai
> kebutuhan Pterodactyl.

### Disk upload

`UPLOAD_DIR` harus berada di volume yang persisten (di Pterodactyl: `/home/container/uploads`).
Folder dibuat otomatis, file disimpan mode `0600`, dan nama file acak. **Jangan** mengarahkan
`UPLOAD_DIR` ke folder web publik.

Backup: sertakan `UPLOAD_DIR` + database MongoDB. Ciphertext yang ter-backup tidak bisa dibaca
tanpa kunci perangkat (lihat `E2EE.md`).

## Deploy otomatis lewat GitHub Actions (cara utama)

Workflow **Deploy Server** (`.github/workflows/deploy-server.yml`) berjalan saat ada push ke
`main` yang mengubah `server/**`, atau manual lewat **Run workflow**.

Urutannya: `npm ci` → `npm test` (berhenti bila gagal) → validasi secret → susun `.env` →
kirim kode sebagai **satu arsip tar.gz** → `npm ci --omit=dev` → restart → cek `/api/health`.

### Secret & variable yang dibaca

| Nama | Jenis | Wajib | Isi |
|---|---|---|---|
| `MONGODB_URI` | secret | ✅ | string koneksi MongoDB |
| `JWT_SECRET` | secret | ✅ | ≥ 32 karakter acak |
| `GOOGLE_CLIENT_ID` | secret | ✅ | OAuth client ID tipe **Web** |
| `PTERO_PANEL_URL` | secret | ✅ | `https://panel.domain.com` (tanpa `/api`) |
| `PTERO_API_KEY` | secret | ✅ | Client API key akun panel (**bukan** Application API key) |
| `PTERO_SERVER_ID` | secret | ✅ | ID server di panel (angka) atau UUID/identifier-nya |
| `CORS_ORIGINS` | secret/variable | — | origin web, dipisah koma |
| `FIREBASE_SERVICE_ACCOUNT_BASE64` | secret | — | kosong = push mati, server tetap jalan |
| `NODE_ENV`, `JWT_ACCESS_TTL`, `JWT_REFRESH_TTL`, `UPLOAD_DIR`, `TRUST_PROXY` | variable | — | default aman sudah dipakai bila kosong |
| `API_BASE_URL` | secret/variable | — | bila diisi, workflow mengecek `{API_BASE_URL}/health` |

**`PORT` tidak ditulis ke `.env`.** Pterodactyl menyuntikkan port alokasi sendiri lewat
environment container; menulisnya di `.env` justru bisa bentrok. Server membaca `PORT`
atau `SERVER_PORT` dan bind ke `0.0.0.0`.

### Yang dijaga workflow

- **Secret tidak pernah dicetak.** Semua nilai di-mask dengan `::add-mask::` sebelum dipakai.
  Bila ada yang kosong, workflow gagal dan menyebut **nama** variabel yang hilang.
- **`uploads/` tidak pernah disentuh.** Arsip hanya berisi kode; folder `uploads/` dibuat
  ulang bila belum ada, tidak pernah dihapus.
- **Satu arsip, bukan banyak unggahan.** Client API Pterodactyl hanya bisa mengunggah satu
  berkas per request; mengunggah 40 file satu per satu rawan gagal di tengah sehingga server
  berisi campuran kode lama dan baru.
- **`GOOGLE_CLIENT_ID` dibandingkan dengan `GOOGLE_WEB_CLIENT_ID`.** Bila berbeda, workflow
  memberi **peringatan** (bukan gagal) tanpa mencetak nilai keduanya.

### Startup Command di panel (wajib, sekali saja)

Client API Pterodactyl **tidak bisa menjalankan perintah shell**, dan pada sebagian
hosting (termasuk panel yang dipakai proyek ini) endpoint `files/upload?directory=/`
menjawab sukses tetapi berkas tidak muncul, sementara `files/decompress` ditolak daemon
(`500 DaemonConnectionException`).

Karena itu alurnya:

1. Workflow menulis **satu berkas** `miyochat-payload.b64` ke root server lewat
   `files/write` (endpoint teks biasa yang andal).
2. Panel menjalankan Startup Command berikut saat Start:

   ```bash
   node scripts/prestart.mjs && npm start
   ```

3. `server/scripts/prestart.mjs` mengekstrak payload, menghapusnya, lalu memasang
   dependensi (`npm ci --omit=dev`) bila `package-lock.json` lebih baru dari
   `node_modules`. Folder `uploads/` tidak pernah disentuh.

Setel sekali di **Startup → Startup Command**, lalu cukup tekan **Start** pada setiap deploy.
Bila `prestart` gagal, server berhenti dengan pesan jelas — tidak diam-diam memakai kode lama.

### Bila Pterodactyl API tidak tersedia

Gejalanya: `Pterodactyl GET / → 401/403/404`, `Server X tidak terlihat oleh API key ini`, atau
`deploy` berhenti di langkah "mengambil identitas server". Penyebab umum: API key salah tipe
(Application vs Client), key dicabut, IP GitHub diblokir, atau panel mematikan Client API.

Jalur manual (tidak butuh API sama sekali):

1. **Susun paket di runner lokal/CI** — workflow selalu bisa dijalankan dalam mode
   *dry run* (Run workflow → `dry_run: true`). Paket `miyochat-server.tar.gz` dibuat di folder
   sementara runner; alternatifnya jalankan sendiri:
   ```bash
   MONGODB_URI=... JWT_SECRET=... GOOGLE_CLIENT_ID=... \
     node tools/deploy_pterodactyl.mjs --dry-run --keep-package
   ```
   Perintah itu mencetak lokasi `miyochat-server.tar.gz` (sudah memuat `.env`).
2. **Bila tidak bisa menjalankan skrip**, buat arsip manual dari isi `server/` (tanpa
   `node_modules`, tanpa `.env`):
   ```bash
   cd server && tar -czf ../miyochat-server.tar.gz \
     --exclude=node_modules --exclude=.env --exclude=uploads --exclude='*.log' .
   ```
3. Di panel: **File Manager** → masuk ke root server → **Upload** arsip → klik kanan arsip →
   **Unarchive**. Root server adalah `/home/container`.
4. Buat `.env` lewat **File Manager → New file** bernama `.env`, isi dengan variabel di bawah
   (nilai asli Anda, **jangan** ditempel ke chat atau commit). `.env` di server berbeda dari
   variabel tab Startup: keduanya sama-sama dibaca `dotenv`, tetapi `.env` lebih mudah diperiksa.
5. **Jangan** unggah/hapus folder `uploads/`.
6. Jalankan **Install** (bila egg menyediakan) atau buka **Console** lalu:
   ```
   npm ci --omit=dev
   ```
7. **Start** server, cek Console: `MiyoChat API listening on http://0.0.0.0:<port>`.

Kerangka `.env` versi placeholder (ganti setiap `…` dengan nilai Anda; **tanpa** `PORT`):

```env
NODE_ENV=production
MONGODB_URI=mongodb+srv://USER:PASSWORD@cluster.example.mongodb.net/miyochat
JWT_SECRET=GANTI_DENGAN_48_KARAKTER_ACAK
JWT_ACCESS_TTL=15m
JWT_REFRESH_TTL=30d
GOOGLE_CLIENT_ID=xxxxx.apps.googleusercontent.com
CORS_ORIGINS=https://domain-web-anda
UPLOAD_DIR=/home/container/uploads
TRUST_PROXY=1
FIREBASE_SERVICE_ACCOUNT_BASE64=
```

> `JWT_REFRESH_TTL` menerima format `30d` / `12h` / `90m` (dibulatkan ke atas, minimal 1 hari).
> `REFRESH_TTL_DAYS` (angka) masih didukung dan menang bila keduanya diisi.

### Cek keberhasilan

- `/healthz` → `{"ok":true,...}` (tanpa rate limit, untuk uptime monitor).
- `/api/health` → `{"ok":true,"features":{"push":true|false,...}}`.
- Bila `API_BASE_URL` diisi, workflow menunggu hingga 2 menit sampai `/api/health` menjawab 200.

## HTTPS untuk server Pterodactyl (wajib untuk APK release)

Aplikasi Android versi release **menolak** `http://` dan `ws://` (Android memblokir
cleartext traffic). Jadi `API_BASE_URL` harus `https://…` dan `WS_BASE_URL` harus `wss://…`.
Pterodactyl memberikan **IP:port** mentah, bukan domain, sehingga perlu satu lapisan tambahan.

### Pilihan 1 — Cloudflare Tunnel (disarankan)

Cocok untuk panel Pterodactyl: tanpa membuka port, tanpa SSH, tanpa VPS tambahan.
`cloudflared` berjalan **di dalam container** di samping aplikasi.

Server sudah punya dukungan bawaan: `npm start` menjalankan
`scripts/start-with-tunnel.mjs`, yang mengunduh `cloudflared` sekali lalu
menjalankannya bila variabel tunnel diisi. Bila tidak diisi, server tetap jalan
tanpa HTTPS (hanya ada peringatan di console).

#### Prasyarat — `miyo.my.id` harus memakai nameserver Cloudflare

Cloudflare Tunnel **hanya** bisa menerbitkan hostname untuk domain yang
nameserver-nya sudah di Cloudflare. Periksa dulu:

```bash
# harus muncul 2 nameserver berakhiran .ns.cloudflare.com
nslookup -type=NS miyo.my.id
```

Bila masih kosong atau menunjuk nameserver registrar lain:

1. Buka **dash.cloudflare.com** → **Add a site** → masukkan `miyo.my.id`
2. Pilih paket **Free**.
3. Cloudflare menampilkan 2 nameserver, mis. `ada.ns.cloudflare.com`
   dan `bob.ns.cloudflare.com`.
4. Salin keduanya ke **registrar** tempat Anda membeli `miyo.my.id`
   (menu "Nameservers" / "Ubah Nameserver"), ganti nameserver bawaan.
5. Tunggu propagasi — biasanya 5 menit sampai beberapa jam. Cloudflare
   mengirim email saat domain sudah **Active**.

> Catatan: `notmemc.my.id` sudah aktif di Cloudflare, sedangkan `miyo.my.id`
> belum. Tunnel harus dibuat di akun yang memegang `miyo.my.id`.

#### Langkah A — buat tunnel di dashboard Cloudflare

1. Buka **Cloudflare Zero Trust** → **Networks** → **Tunnels** → **Create a tunnel**.
2. Pilih **Cloudflared**, beri nama mis. `miyochat`.
3. Di halaman **Install connector**, salin **token** yang ditampilkan
   (bentuknya panjang, berawalan `eyJ...`). Jangan tempel di chat atau screenshot.
4. Lanjut ke tab **Public Hostname** → **Add a public hostname**:
   - **Subdomain**: `api`
   - **Domain**: `miyo.my.id` (domain Anda)
   - **Type**: `HTTP`
   - **URL**: `localhost:7833`
     > Port harus sama dengan yang tercetak di console panel:
     > `MiyoChat API listening on http://0.0.0.0:7833`.
     > Bila panel memberi port lain, sesuaikan.
   - **Jangan** isi IP publik atau domain panel di sini — tunnel berjalan di
     dalam container, jadi cukup `localhost`.
5. **Save**.

#### Langkah B — simpan token sebagai secret GitHub

Settings → Secrets and variables → Actions → **New repository secret**:

| Nama | Isi |
|---|---|
| `CLOUDFLARE_TUNNEL_TOKEN` | token dari langkah A.3 |

#### Langkah C — deploy dan verifikasi

Jalankan workflow **Deploy Server** (atau push perubahan `server/**`).
Setelah itu buka console panel; bila berhasil akan muncul:

```text
[tunnel] mengunduh cloudflared (sekali saja, ±40 MB)
[tunnel] cloudflared siap (cloudflared version ...)
[tunnel] menjalankan tunnel mode token (dashboard)
... Registered tunnel connection
MiyoChat API listening on http://0.0.0.0:7833
```

Lalu uji dari sisi publik:

```bash
curl -sS https://api.miyo.my.id/api/health
```

Harus membalas `200` dengan JSON berisi status server.

#### Langkah D — isi API_BASE_URL dan WS_BASE_URL

Setelah health membalas 200:

| Nama | Nilai |
|---|---|
| `API_BASE_URL` | `https://api.miyo.my.id/api` |
| `WS_BASE_URL` | `wss://api.miyo.my.id/ws` |

Keduanya boleh berupa **Variable** (bukan secret) karena bukan rahasia.
Setelah itu jalankan **Build APK** — APK akan langsung bisa login.

#### Mode kredensial — alur `cloudflared` di Termux/CLI

Cara ini dipakai bila tunnel dibuat lewat perintah `cloudflared tunnel create`
(seperti di Termux/Android), bukan lewat dashboard. Ciri-cirinya: ada berkas
`~/.cloudflared/<uuid>.json` dan perintah `route dns` berhasil.

**Penting:** `route dns` hanya membuat CNAME. Connector tetap **belum jalan**,
jadi `https://api.miyo.my.id` akan gagal TLS sampai tiga nilai di bawah diisi
dan server di-deploy ulang.

Ambil tiga nilai dari mesin Termux Anda:

```bash
# 1. Tunnel ID (dari output `cloudflared tunnel list`)
cloudflared tunnel list

# 2. Isi berkas kredensial sebagai base64 SATU BARIS
base64 -w0 ~/.cloudflared/0c7a3d6b-939c-4968-a79f-2944f5808f8b.json
```

Simpan di GitHub → Settings → Secrets and variables → Actions:

| Nama | Jenis | Isi |
|---|---|---|
| `CLOUDFLARE_TUNNEL_ID` | Variable | `0c7a3d6b-939c-4968-a79f-2944f5808f8b` |
| `CLOUDFLARE_HOSTNAME` | Variable | `api.miyo.my.id` |
| `CLOUDFLARE_TUNNEL_CREDENTIALS` | **Secret** | keluaran `base64 -w0` di atas |

> ⚠️ Berkas `<uuid>.json` berisi `TunnelSecret` — itu kredensial penuh.
> Jangan commit, jangan tempel di chat/issue/screenshot. Bila bocor:
> `cloudflared tunnel delete miyochat` lalu buat tunnel baru.

Setelah ketiganya terisi, **Deploy Server**. Skrip akan menulis
`cloudflared-config.yml` dan berkas kredensial (mode 600) sendiri, lalu
menjalankan cloudflared di samping aplikasi.

Bila ada yang salah, console panel menyebut penyebabnya secara spesifik
(base64 bukan JSON, `TunnelID` tidak cocok, dsb.) dan **server tetap jalan**
tanpa HTTPS — bukan crash.

#### Catatan penting

- **WebSocket** didukung Cloudflare Tunnel tanpa konfigurasi tambahan.
- Token tunnel adalah **kredensial**: hanya simpan sebagai GitHub Secret.
  Bila bocor, hapus tunnel di dashboard dan buat yang baru.
- Batas unggahan Cloudflare gratis 100 MB, di atas `MAX_UPLOAD_BYTES` (10 MB).
- `cloudflared` diunduh sekali ke `server/bin/` dan tidak ikut git.
- Bila unduhan gagal (jaringan/disk), server **tetap menyala** tanpa HTTPS dan
  alasannya dicetak di console — bukan crash.

### Pilihan 2 — domain + reverse proxy (Nginx/Caddy) di VPS

1. Arahkan `api.domain-anda.com` (A record) ke IP VPS yang menjalankan reverse proxy.
2. Pasang Nginx/Caddy, lalu pakai blok Nginx pada bagian di atas (dukung **WebSocket upgrade**).
3. Sertifikat: `certbot --nginx -d api.domain-anda.com` (Let's Encrypt) atau Caddy yang
   mengurus TLS otomatis.

### Cek otomatis sebelum mengisi API_BASE_URL

Ada skrip yang menjawab "alamatnya apa dan sudah HTTPS belum" tanpa menebak:

```bash
PTERO_PANEL_URL=https://panel.domain.com \
PTERO_API_KEY=... PTERO_SERVER_ID=abc123 \
node tools/check-allocation.mjs

# setelah tunnel/proxy jadi:
... node tools/check-allocation.mjs --https-host=api.domain-anda.com
```

Keluarannya menyebut allocation `IP:port`, status server, lalu menguji
`https://HOST/api/health`. Skrip **tidak pernah mencetak API key** dan tidak menulis
apa pun ke repo. Kode keluar: `0` siap, `1` belum ada HTTPS / health bukan 200,
`2` panel tidak bisa dihubungi.

### Yang tidak bisa dipakai

- `http://IP:PORT` langsung → ditolak APK release.
- IP publik dengan port 80/443 tapi tanpa domain → butuh TLS; sertifikat untuk IP jarang
  didukung Let's Encrypt.
- Vercel Functions → tidak mendukung WebSocket (lihat bagian Vercel).

## Web + API di Vercel (satu project, satu domain)

Repo sudah menyertakan `vercel.json` di **root** dan fungsi `api/index.js`, jadi web
**dan** API bisa jalan di satu domain tanpa Environment Variable sama sekali
(kecuali `MONGODB_URI`).

1. Vercel → **Add New → Project** → import repo ini.
2. **Root Directory: `.` (root repo)** — JANGAN `web`. `vercel.json` sudah mengatur:
   - install: `npm ci --prefix web && npm ci --prefix server`
   - build: `npm run build --prefix web`, output `web/.next`
   - `/api/*` diteruskan ke `api/index.js`
3. **Environment Variables** (Production + Preview):

   | Nama | Wajib | Isi |
   |---|---|---|
   | `MONGODB_URI` | ✅ | `mongodb+srv://user:pass@cluster/...` (Atlas) |
   | `JWT_SECRET` | ✅ | string acak ≥32 karakter |
   | `CORS_ORIGINS` | ✅ | `https://<project>.vercel.app` |
   | `NEXT_PUBLIC_SITE_URL` | opsional | `https://<project>.vercel.app` |
   | `NEXT_PUBLIC_API_URL` | **tidak perlu** | web otomatis memakai origin sendiri + `/api` |
   | `GOOGLE_CLIENT_ID`, `FCM_*` | opsional | lihat `docs/SECRETS.md` |
   | `UPLOAD_DIR` | ⚠️ | Vercel **read-only**; unggahan hilang antar-invocation. Pakai object storage untuk produksi |

4. Deploy. Cek `https://<project>.vercel.app/api/health` → `{"ok":true,...}`.

**Batasan Vercel yang harus diketahui (jujur):**

- **WebSocket tidak didukung** Vercel Functions. Server `ws` hanya jalan di VPS
  (lihat bagian Pterodactyl di atas). Tanpa WS, aplikasi tetap berfungsi lewat
  fallback REST yang sudah ada di `chat_controller.dart` dan `web/lib/store.tsx`
  (pesan terkirim, tetapi tidak realtime dan tanpa indikator "sedang mengetik").
- **Filesystem read-only**: `multer` ke `UPLOAD_DIR` lokal tidak persisten.
- Function dibatasi durasi (`maxDuration: 30` di `vercel.json`).

Aset brand (`web/public/*.png`, `favicon.ico`) sudah di-commit sehingga Vercel tidak
perlu menjalankan `build_assets.sh`.

## MongoDB

- Atlas M0 cukup untuk uji. Production: M10+ atau self-hosted dengan replika.
- Buat user khusus aplikasi dengan role `readWrite` pada database `miyochat`.
- Batasi Network Access ke IP node Pterodactyl bila memungkinkan.
- Index yang sudah dibuat kode: `(conversationId, createdAt)`, `(senderId, clientMessageId)`
  unik, TTL pada refresh token & pairing.

## Variabel environment — referensi cepat

| Variabel | Wajib | Default | Catatan |
|---|---|---|---|
| `PORT` / `SERVER_PORT` | — | 3000 | Port dari panel; tidak perlu ditulis di `.env` |
| `MONGODB_URI` | ✅ | — | Server menolak start tanpa ini |
| `JWT_SECRET` | ✅ | — | ≥ 32 karakter di production |
| `GOOGLE_CLIENT_ID` | ✅ (prod) | — | Web client ID, audience ID token |
| `CORS_ORIGINS` | ✅ (prod) | `localhost:3001` | Pisahkan koma, tanpa spasi |
| `TRUST_PROXY` | — | `1` (prod) | Jumlah hop proxy |
| `UPLOAD_DIR` | — | `./uploads` | Harus persisten |
| `MEDIA_URL_TTL_SECONDS` | — | 300 | Umur URL bertanda tangan |
| `FIREBASE_SERVICE_ACCOUNT_BASE64` | — | kosong | Kosong = push mati, server tetap jalan |
| `WS_MAX_CONNECTIONS_PER_USER` | — | 5 | Batas koneksi realtime |
| `RATE_LIMIT_*` | — | aman | Lihat `.env.example` |

## Scaling horizontal (belum didukung penuh)

`socketsByUser` bersifat in-memory. Menjalankan >1 instance Node memerlukan Redis pub/sub agar
broadcast sampai ke instance lain. Untuk sekarang: **satu instance** + reverse proxy.

## Monitoring

- `GET /healthz` (tanpa rate limit) untuk uptime check.
- `GET /api/health` memuat status fitur (push aktif/tidak).
- Log memakai `requestId` (`X-Request-Id`) untuk korelasi. Token dan password tidak pernah
  dicetak.

## Rollback

- Server: deploy commit sebelumnya, `npm ci`, restart. Skema MongoDB kompatibel mundur
  (field baru opsional).
- Web: Vercel → Deployments → Promote to Production pada build lama.
- APK: tidak bisa "rollback" versi yang sudah terpasang kecuali dengan `versionCode` lebih
  besar dan keystore yang sama.
