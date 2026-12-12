# Tahap 4 — HTTPS selesai, dengan bukti

Ditulis 2026-12-08, diperbarui setelah tunnel terverifikasi.

## Status: SELESAI

```
DNS   : OK -> 172.67.206.197, 104.21.66.185
TLS   : OK (HTTP 200)
HASIL: SIAP. Nilai aman untuk diisi:
  API_BASE_URL=https://api.miyo.my.id/api
  WS_BASE_URL=wss://api.miyo.my.id/ws
```

Balasan nyata dari `https://api.miyo.my.id/api/health`:

```json
{"ok":true,"service":"miyochat-api","time":"2026-12-12T06:11:24.843Z",
 "features":{"push":false,"e2ee":"x25519+aes-256-gcm"}}
```

Header: `HTTP/2 200`, `server: cloudflare`, `cf-cache-status: DYNAMIC`.
Diperiksa dari runner GitHub — bukan dari sandbox saya (lihat bagian 3).
Bukti mentah: `ci-logs/host-48940197071.txt`.

---

## 1. Tiga hal yang akhirnya membuat tunnel menyala

### `vars` vs `secrets`

`deploy-server.yml` membaca `${{ vars.CLOUDFLARE_TUNNEL_ID }}` saja, padahal
nilainya ada di tab **Secrets**. Yang terkirim jadi string kosong.

Diperbaiki: `${{ secrets.X || vars.X }}`.

### `.env` tidak dibaca oleh skrip tunnel

`start-with-tunnel.mjs` berjalan sebagai proses terpisah
(`node scripts/start-with-tunnel.mjs`), sehingga **tidak mewarisi** pembacaan
`.env` yang dilakukan `src/config.js`. Semua `CLOUDFLARE_*` terbaca kosong.

Diperbaiki: `import 'dotenv/config'`.

### Deploy harus `restart`, bukan `start`

Pterodactyl **mengabaikan** perintah `start` bila server sudah berjalan. Akibatnya
payload dan `.env` baru tidak pernah dipakai — deploy "sukses" tapi server tetap
menjalankan versi lama.

Diperbaiki: kirim `restart`.

---

## 2. Koreksi: klaim `curl` saya salah

Saya sempat menyimpulkan bug ketiga adalah **`curl` tidak ada di image panel**,
berdasarkan pembacaan dokumentasi image.

**Itu salah.** Log panel membuktikan sebaliknya:

```
[tunnel] cloudflared sudah ada (cloudflared version 2026.12.0 (built 2026-12-03))
```

`cloudflared` ±40 MB itu **berhasil diunduh oleh `curl`**. Jadi `curl` ada dan
berfungsi di `ghcr.io/parkervcp/yolks:nodejs_22`.

Pelajarannya: saya menyimpulkan dari dokumentasi, bukan dari bukti. Dua bug
pertama sudah cukup menjelaskan seluruh gejalanya.

---

## 3. Koreksi lebih besar: pengujian dari sandbox tidak sah

Selama beberapa putaran saya melaporkan "TLS masih `ECONNRESET`" dari
`node tools/check-host.mjs` di sandbox. **Itu mengukur firewall sandbox, bukan
server Anda.**

Bukti kalibrasi:

| Host | Dari sandbox |
|---|---|
| `registry.npmjs.org` (allowlist) | **200** |
| `google.com` | 000 |
| `github.com` | 000 |
| `api.miyo.my.id` | 000 `ECONNRESET` |

Karena `google.com` pun gagal, `ECONNRESET` di `api.miyo.my.id` tidak
membuktikan apa pun. Semua kesimpulan "tunnel belum menyala" dari sandbox harus
diabaikan.

**Alat ukur yang sah sekarang ada:** `.github/workflows/check-host.yml`.
Runner GitHub punya internet penuh, jadi hasilnya nyata.

Kode keluarnya tidak bisa salah tafsir:

| Kode | Arti |
|---|---|
| 0 | Siap dipakai |
| 1 | DNS belum ada |
| 2 | Tunnel belum terhubung ke origin |
| 3 | **Tunnel sudah menyala**, aplikasi tidak membalas |

---

## 4. Catatan dari log: transport QUIC terdegradasi

```
UDP Connectivity region2.v2.argotunnel.com  FAIL   QUIC connection failed
SUMMARY: Environment ready with degraded transport.
         cloudflared will proceed using 'http2'.
```

Cloudflare menyebut ini **degraded**, bukan gagal, dan `cloudflared`
otomatis beralih ke `http2`. Tunnel tetap terhubung lewat 4 koneksi
(`hkg01`, `hkg09`, `hkg11`, `hkg13`). Tidak perlu tindakan.

Kalau suatu saat ingin QUIC penuh, buka UDP keluar port `7844`. Tidak wajib.

---

## 5. Yang berubah setelah HTTPS menyala

| Isian | Nilai |
|---|---|
| `API_BASE_URL` | `https://api.miyo.my.id/api` |
| `WS_BASE_URL` | `wss://api.miyo.my.id/ws` |

Keduanya kini menjadi **bawaan** di `build-apk.yml`, jadi APK yang dibangun dari
`main` langsung bisa login tanpa mengisi Variables/Secrets. Override tetap
didahulukan: input → secret → variable → bawaan.

`CORS_ORIGINS` juga mendapat bawaan `https://miyochat.vercel.app` supaya klien
web tidak ditolak. Aplikasi Android tidak terpengaruh CORS.

### Masih kosong (opsional)

| Isian | Akibat bila kosong |
|---|---|
| `FIREBASE_SERVICE_ACCOUNT_BASE64` | Push notification nonaktif; server tetap jalan |
| `GOOGLE_CLIENT_ID` / `GOOGLE_WEB_CLIENT_ID` | Login Google gagal |

Ini **tidak** menghalangi tahap 4.
