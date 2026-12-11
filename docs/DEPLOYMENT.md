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
| `PORT` | ✅ | 3000 | Port dari panel |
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
