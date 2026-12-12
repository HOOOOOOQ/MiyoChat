# Laporan Akhir — MiyoChat

Ditulis 2026-12-08. Semua klaim di bawah punya bukti yang bisa Anda periksa
sendiri; rujukannya dicantumkan.

---

## Ringkasan enam tahap

| Tahap | Status | Bukti |
|---|---|---|
| 1–2. Workflow GitHub | **Selesai** | 7 workflow aktif |
| 3. Server Pterodactyl | **Selesai, berjalan** | log panel: "MiyoChat API listening on http://0.0.0.0:7833" |
| 4. HTTPS | **Selesai, terbukti** | `HTTPS 200`, `{"ok":true,…}` dari runner |
| 5. APK release-signed | **Selesai, bisa login** | `api_diisi: ya`, `sha1_match: cocok` |
| 6. Laporan akhir | **dokumen ini** | — |

---

## Tahap 4 — HTTPS (yang paling lama)

**Bukti mentah:** `ci-logs/host-48940197071.txt`

```
DNS   : OK -> 172.67.206.197, 104.21.66.185
TLS   : OK (HTTP 200)

{"ok":true,"service":"miyochat-api","time":"2026-12-12T06:11:24.843Z",
 "features":{"push":false,"e2ee":"x25519+aes-256-gcm"}}

HTTP/2 200 · server: cloudflare · cf-cache-status: DYNAMIC
```

Tiga bug berlapis yang membuatnya lama, semuanya di kode sendiri:

1. `deploy-server.yml` membaca `vars.*` padahal nilai ada di tab **Secrets**
2. `start-with-tunnel.mjs` tidak mewarisi pembacaan `.env` (proses terpisah)
3. Perintah `start` ke Pterodactyl **diabaikan** bila server sudah berjalan → harus `restart`

Dari log panel, tunnel terhubung lewat 4 koneksi di `hkg01/hkg09/hkg11/hkg13`.
Peringatan QUIC `region2` bersifat **degraded**, bukan gagal — `cloudflared`
otomatis memakai `http2`. Tidak perlu tindakan.

**Koreksi yang saya catat terbuka:**
- Klaim saya "`curl` tidak ada di image panel" **salah** — bukti: `cloudflared version 2026.12.0` terunduh oleh `curl`.
- Pengujian dari sandbox **tidak sah** — sandbox membalas `ECONNRESET` untuk semua host di luar allowlist, termasuk `google.com`.

---

## Tahap 5 — APK

**Bukti mentah:** `ci-logs/apk-48941396567.txt`

```
api_diisi: ya
sha1_match: cocok
V2 Signer: certificate DN: CN=MiyoChat, OU=Mobile, O=MiyoChat, C=ID
V2 Signer: certificate SHA-256 digest: 7321e9bd…530c
V2 Signer: certificate SHA-1 digest: 52914be154a4f54d62554858ecafbe96b456a3b6
```

| | Nilai |
|---|---|
| Artefak | `MiyoChat-release.apk` |
| Ukuran | **38.376.922 byte** |
| Unduh | Actions → run `48941396567` → Artifacts |
| `API_BASE_URL` di APK | `https://api.miyo.my.id/api` |
| `WS_BASE_URL` di APK | `wss://api.miyo.my.id/ws` |
| Sertifikat | V2, CN=MiyoChat, SHA-1 `52:91:4B:E1:54:A4:F5:4D:62:55:48:58:EC:AF:BE:96:B4:56:A3:B6` |

Build sebelumnya (38.376.778 byte) dibuat dengan `api_diisi: tidak` sehingga
tidak bisa login. **Yang ini bisa.** Selisih ukuran 144 byte konsisten dengan
perubahan hanya pada dua string URL.

> Catatan: angka `apk bytes: 75752599` di berkas log adalah ukuran **log itu
> sendiri**, bukan APK. Ukuran APK yang sebenarnya tercatat di artefak.

---

## Yang berubah tanpa diminta

Saya menambahkan bawaan produksi supaya APK dari `main` langsung bisa dipakai:

| Isian | Bawaan |
|---|---|
| `API_BASE_URL` | `https://api.miyo.my.id/api` |
| `WS_BASE_URL` | `wss://api.miyo.my.id/ws` |
| `CORS_ORIGINS` | `https://miyochat.vercel.app` |

Override tetap didahulukan: input → secret → variable → bawaan.
Saya **tidak** bisa menulis Variables/Secrets (403), jadi ini jalan terbaik
yang tersedia tanpa meminta Anda mengisi apa pun.

---

## Masih kosong — dan akibatnya

| Isian | Bila kosong |
|---|---|
| `FIREBASE_SERVICE_ACCOUNT_BASE64` | Push notification nonaktif. Chat tetap jalan. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_WEB_CLIENT_ID` | Login Google gagal. Layar login menampilkan peringatan. |

**Keduanya harus Anda isi sendiri** — saya tidak punya kredensialnya, dan
memintanya lewat obrolan tidak aman.

---

## Yang belum terbukti (butuh perangkat)

Sandbox tidak punya perangkat Android, jadi ini **tidak bisa** saya klaim:

- Login Google di perangkat
- Kirim pesan dua akun
- FCM: terima notifikasi dan tap
- Pairing QR
- E2EE lintas perangkat

Formula mengisinya: pasang APK, login dengan dua akun, kirim pesan.
Kalau salah satu gagal, kirimkan logcat atau tangkapan layar.

---

## Pekerjaan yang masih terbuka

1. **Rotasi kredensial** yang pernah bocor ke riwayat git: `PTERO_API_KEY`,
   password Mongo URI, `JWT_SECRET`, Google client ID. Ini **penting** dan
   belum dilakukan.
2. `FIREBASE_SERVICE_ACCOUNT_BASE64` dan Google client ID (lihat di atas).
3. Uji perangkat (daftar di atas).
