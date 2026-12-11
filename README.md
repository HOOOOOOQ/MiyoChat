<div align="center">

<img src="branding/out/og-banner.png" alt="MiyoChat — Chat, simply. End-to-end encrypted." width="100%" />

# MiyoChat

**Chat, simply. End-to-end encrypted.**

Flutter (Android) · Next.js (Web) · Node.js + Express + `ws` (API) · MongoDB

<a href="docs/SETUP-CHECKLIST.md"><strong>🚀 Mulai dari nol (hanya HP/browser) →</strong></a>

</div>

---

## Apa itu MiyoChat?

Messenger ringan yang serius soal privasi:

- **E2EE per perangkat** — X25519 + HKDF-SHA256 + AES-256-GCM. Kunci privat tidak pernah
  meninggalkan perangkat (Keystore/Keychain di Android, IndexedDB non-extractable di web).
- **Tautkan browser lewat QR** — tanpa password. Token polling dipisah dari token QR.
- **21 tema nyata** — Liquid Glass, Manga, Cyberpunk, Pixel Art, Sakura Pink, … dengan palet,
  radius, gaya bubble, dan blur yang sama persis di web & Android.
- **Status kirim/baca** — terkirim, sampai, dibaca; indikator mengetik; pagination cursor.
- **Lampiran terenkripsi** — maks 10 MB, dienkripsi di klien, kunci dikirim di dalam pesan.
- **Push FCM generik** — isi notifikasi tidak pernah memuat pesan (server tidak bisa membacanya).

> **Tanpa panggilan suara/video.** Itu keputusan produk, bukan keterbatasan yang disembunyikan.

## Arsitektur

```text
┌────────────────────┐        ┌────────────────────┐
│  Android (Flutter) │        │   Web (Next.js)    │
│  secure storage    │        │  memory token +    │
│  X25519 keypair    │        │  IndexedDB keys    │
└─────────┬──────────┘        └─────────┬──────────┘
          │ HTTPS + WSS                   │ HTTPS + WSS
          ▼                               ▼
    ┌──────────────────────────────────────────────┐
    │  miyochat-server (Node 20, Express, ws)      │
    │  REST /api · WS /ws (auth pesan pertama)     │
    │  MongoDB: user, device, ciphertext, media    │
    │  Disk privat UPLOAD_DIR + URL bertanda tangan│
    └──────────────────────────────────────────────┘
                          │
        ┌─────────────────┼─────────────────┐
        ▼                 ▼                 ▼
   MongoDB Atlas     FCM (opsional)    Google OAuth
```

## Struktur repo

```text
branding/            SVG sumber: logo, adaptive icon, banner, OG, splash
design/themes.json   Sumber tunggal 21 tema (web + Flutter digenerate dari sini)
tools/               build_assets.sh, patch_android.sh, gen-keystore.sh,
                     gen-themes.mjs, check-contrast.py, check-dart.py, make-ico.mjs
server/              Express + ws + Mongoose, tes node:test
web/                 Next.js 15 App Router
mobile/              Flutter (android/ dibuat oleh CI)
docs/                API, WEBSOCKET, DEPLOYMENT, E2EE, DECISIONS, APK, SECRETS, SETUP-CHECKLIST
.github/workflows/   setup-keystore.yml, build-apk.yml
```

## Mulai cepat (lokal)

```bash
# 1. Server
cd server && cp .env.example .env      # isi MONGODB_URI, JWT_SECRET, GOOGLE_CLIENT_ID
npm install && npm run dev             # http://0.0.0.0:3000

# 2. Web
cd web && cp .env.example .env.local
npm install && npm run dev             # http://localhost:3001

# 3. Android
cd mobile && flutter pub get
flutter run --dart-define=API_BASE_URL=http://10.0.2.2:3000/api \
            --dart-define=WS_BASE_URL=ws://10.0.2.2:3000/ws \
            --dart-define=GOOGLE_WEB_CLIENT_ID=xxx.apps.googleusercontent.com
```

Untuk build APK + SHA-1 Google Sign-In, ikuti **[docs/SETUP-CHECKLIST.md](docs/SETUP-CHECKLIST.md)**
(10 langkah, dirancang untuk pengguna yang hanya punya HP + browser).

## Dokumentasi

| Dokumen | Isi |
|---|---|
| [docs/SETUP-CHECKLIST.md](docs/SETUP-CHECKLIST.md) | Dari nol: repo → keystore → Google → Firebase → deploy → APK |
| [docs/API.md](docs/API.md) | Semua endpoint REST, payload, dan error |
| [docs/WEBSOCKET.md](docs/WEBSOCKET.md) | Protokol realtime, auth pesan pertama, status |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Pterodactyl, Vercel, MongoDB, reverse proxy |
| [docs/E2EE.md](docs/E2EE.md) | Skema kripto + **batasan jujur** |
| [docs/SECRETS.md](docs/SECRETS.md) | **Semua** secret/variable GitHub, env server & Vercel |
| [docs/APK.md](docs/APK.md) | Keystore, SHA-1/SHA-256, signing, troubleshooting |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Keputusan teknis & alasannya |

## Status verifikasi (jujur)

| Bagian | Status |
|---|---|
| `server` — `npm test` | ✅ **24/24 lulus di CI** (unit + integrasi MongoDB asli, 0 skip). Lokal: 15 lulus + 9 skip karena sandbox tanpa MongoDB |
| `web` — `tsc --noEmit`, `next build` | ✅ lulus |
| `tools/build_assets.sh` | ✅ menghasilkan semua PNG (renderer sharp; fallback rsvg/ImageMagick) |
| `tools/patch_android.sh` | ✅ diuji pada project Gradle Groovy & Kotlin DSL, idempoten |
| `python3 tools/check-contrast.py` | ✅ 21/21 tema lolos WCAG AA |
| `python3 tools/check-dart.py` | ✅ 22 berkas Dart bersih (termasuk deteksi kelas tanpa import) |
| `mobile` — `flutter analyze` | ✅ **lulus di CI** (24 error diperbaiki — lihat D27) |
| `mobile` — `flutter test` | ✅ **7/7 lulus di CI** |
| `mobile` — `flutter build apk --release` | ✅ **APK terbangun di CI** (37,7 MB) |
| Tanda tangan APK | ⚠️ APK dari CI saat ini **debug signing** — isi secrets keystore untuk APK rilis (lihat `docs/APK.md`) |
| Google Sign-In, FCM, scan QR, E2EE antar perangkat | ⚠️ **perlu uji di perangkat** — perilakunya belum bisa diuji di runner CI |

Lihat [docs/DECISIONS.md § Verifikasi](docs/DECISIONS.md#verifikasi-yang-sudah-dijalankan) untuk detail.

## Lisensi aset

Semua logo, banner, dan ikon dibuat orisinal untuk proyek ini (SVG murni di `branding/`).
Tidak ada karakter atau merek pihak ketiga.

## ⚠️ Sebelum menjalankan workflow

Aktifkan **GitHub Actions**: Settings → Actions → General → **Allow all actions**.
Repo sudah privat ✅ (artifact keystore aman), tetapi Actions harus dinyalakan manual.
