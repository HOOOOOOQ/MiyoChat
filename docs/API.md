# REST API

Base path: `/api` · Semua body JSON · Waktu dalam ISO-8601 UTC.

## Autentikasi

- `Authorization: Bearer <accessToken>` untuk endpoint terproteksi.
- Access token: **JWT 15 menit** (`typ: "access"`, issuer `miyochat`).
- Refresh token: **string opaque 30 hari**, hanya hash SHA-256 yang disimpan server.
  Rotasi setiap refresh; pemakaian token lama yang sudah dicabut akan mencabut seluruh sesi perangkat.
- Token perangkat lama (`typ: "device"`, 30 hari) masih diterima untuk kompatibilitas,
  termasuk token hasil QR pairing.

### `POST /auth/google`

Body: `{ "idToken": "<Google ID token>", "device": { "label": "Android", "platform": "android" } }`

Server membuat/menemukan user, mendaftarkan perangkat baru, dan mengembalikan sesi.

```json
{
  "accessToken": "eyJ…",
  "refreshToken": "8fK…",
  "accessExpiresIn": "15m",
  "refreshExpiresAt": "2027-01-07T10:00:00.000Z",
  "tokenType": "Bearer",
  "user": { "id": "…", "username": "budi", "usernameSet": true, "displayName": "Budi", "email": "…", "photoUrl": "…", "about": "…", "privacy": {} },
  "device": { "id": "…", "label": "Android", "platform": "android" },
  "needsUsername": false,
  "e2ee": { "algorithm": "x25519+aes-256-gcm", "deviceId": "…", "mustRegisterKey": true }
}
```

Error: `400` input invalid · `401` token Google tidak valid / audience salah / email belum verified.

### `POST /auth/refresh`

Body: `{ "refreshToken": "…" }` → `{ accessToken, refreshToken, user, device }`

- `401` token tidak dikenal/kedaluwarsa/dicabut.
- **Deteksi reuse**: memakai refresh token yang sudah dirotasi akan mencabut semua sesi perangkat itu.

### `POST /auth/logout`

Body: `{ "refreshToken": "…" }` (opsional `deviceId`) → `{ "ok": true }`

### `POST /auth/username`

Auth. Body: `{ "username": "budi_01" }` · pola `^[a-z0-9_]{3,20}$` · `409` bila sudah dipakai.

### `GET /me`

Auth. → `{ user, device, stats: { conversations } }`

### `PATCH /me`

Auth. Body: `{ "displayName"?, "about"?, "privacy": { "lastSeen": "everyone|contacts|nobody" } }`

## Pengguna & percakapan

### `GET /users/search?q=bu`

Auth. Minimal 2 karakter, prefix match, maksimal 10 hasil.

### `POST /conversations/direct`

Auth. Body: `{ "username": "budi" }`

Membuat atau mengambil percakapan direct. Dijaga `directKey` unik sehingga tidak ada duplikat
walau dua klien memanggil bersamaan.

```json
{ "conversation": { "id": "…", "type": "direct", "createdAt": "…", "peer": { "id": "…", "username": "budi", "displayName": "Budi", "photoUrl": null } } }
```

### `GET /conversations`

Auth. → Daftar 100 percakapan terakhir, terurut `lastMessageAt`, termasuk:

```json
{
  "conversations": [{
    "id": "…",
    "type": "direct",
    "lastMessageAt": "…",
    "unreadCount": 2,
    "peer": { "id": "…", "username": "budi", "displayName": "Budi" },
    "lastMessage": {
      "id": "…",
      "senderId": "…",
      "kind": "text",
      "hint": null,
      "hasMedia": false,
      "ciphertext": { "ciphertext": "base64…", "nonce": "base64…", "version": 1 },
      "createdAt": "…",
      "readBy": ["…"],
      "deliveredBy": ["…"]
    }
  }]
}
```

> `ciphertext` hanya berisi envelope **untuk perangkat peminta**. Perangkat lain mendapat `null`.

### `GET /conversations/:id`

Auth. → `{ conversation, peers[], e2ee: { algorithm, recipientKeys[] } }`

`recipientKeys[]`: `{ deviceId, userId, label, platform, publicKey, algorithm }`
untuk fan-out enkripsi.

### `GET /conversations/:id/messages?limit=30&before=<messageId>`

Auth. Pagination cursor berbasis `_id` (monotonik).

```json
{
  "messages": [{
    "id": "…", "conversationId": "…", "senderId": "…", "senderDeviceId": "…",
    "kind": "text", "ciphertext": { "ciphertext": "…", "nonce": "…", "version": 1 },
    "hasMedia": false, "hint": null, "clientMessageId": "…",
    "deliveredBy": ["…"], "readBy": ["…"], "createdAt": "…"
  }],
  "nextCursor": "…",
  "hasMore": true
}
```

### `POST /conversations/:id/read`

Auth. Body: `{ "messageId"?: "…" }` → menandai semua pesan sampai `messageId` sudah dibaca dan
memancarkan `message:read` lewat WebSocket.

### `DELETE /conversations/:id`

Auth. Menghapus percakapan dari daftar pengguna (riwayat lawan tidak terpengaruh).

## Pesan

### `POST /messages`

Auth + rate limit (120/menit per pengguna). Idempoten lewat `clientMessageId`.

```json
{
  "conversationId": "507f1f77bcf86cd799439011",
  "clientMessageId": "…",
  "kind": "text",
  "ciphertexts": {
    "<deviceId-penerima>": { "ciphertext": "base64…", "nonce": "base64…", "version": 1 }
  },
  "hint": "media",
  "hasMedia": false
}
```

- `201` pesan baru · `200` duplikat (`duplicate: true`).
- **Tidak ada field plaintext.** Server menolak body tanpa `ciphertexts`.
- Validasi: `conversationId` & setiap kunci ciphertext harus ObjectId 24-hex; maks 50 perangkat.

### `POST /messages/delivered`

Body `{ conversationId, messageId }` → menandai sampai + broadcast `message:delivered`.

### `GET /messages/by-client-id/:clientMessageId`

Rekonsiliasi setelah offline (apakah pesan sudah sampai ke server).

## Perangkat & kunci E2EE

| Method | Path | Keterangan |
|---|---|---|
| `GET` | `/devices` | Daftar perangkat + `hasE2eeKey`, `revokedAt`, `current` |
| `POST` | `/devices` | Daftarkan perangkat baru → sesi baru (access+refresh) |
| `DELETE` | `/devices/:id` | Cabut perangkat (refresh token & pairing terkait ikut dicabut) |
| `PUT` | `/devices/:id/key` | Rotasi kunci publik `{ publicKey, algorithm: "x25519"\|"p256" }` |
| `GET` | `/devices/keys` | Kunci publik perangkat sendiri |
| `GET` | `/e2ee/keys?conversationId=…` | Kunci publik semua perangkat peserta |
| `GET` | `/e2ee/coverage?conversationId=…` | Perangkat peserta yang belum punya kunci |

### QR pairing

| Method | Path | Auth | Keterangan |
|---|---|---|---|
| `POST` | `/devices/pairing` | — | Buat QR. Body opsional `{ label, platform }`. Rate limit ketat per IP |
| `GET` | `/devices/pairing/:token?secret=…` | — | Poll status; `secret` **wajib** |
| `POST` | `/devices/pairing/approve` | ✅ | HP menyetujui: `{ token, label, platform }` |
| `POST` | `/devices/pairing/reject` | — | Batalkan dari sisi HP |

`POST /devices/pairing` →

```json
{
  "token": "QR-only-token",
  "pollSecret": "hanya-disimpan-browser",
  "expiresAt": "2026-12-08T10:02:00.000Z",
  "intervalMs": 1800,
  "qrPayload": "miyochat://link?token=…",
  "instructions": "…"
}
```

Status polling: `pending` → `approved` (sekali, membawa `browserToken`) → `consumed`.
`expired` / `rejected` bila tidak selesai. `403` bila `secret` salah, `400` bila tidak dikirim.

## Media

### `POST /media`

Auth. `multipart/form-data` dengan field `file` + opsional `conversationId`, `encrypted=true`.

- Maks **10 MB**, whitelist MIME: `image/jpeg`, `image/png`, `image/webp`, `application/pdf`,
  `application/zip`, `text/plain`, `application/octet-stream` (blob E2EE).
- **Magic bytes** diperiksa; file yang menyamar ditolak `400`.
- Disimpan di `UPLOAD_DIR` (disk privat, nama acak, mode 0600).

```json
{ "mediaId": "…", "mime": "image/png", "size": 53219, "encrypted": false,
  "sha256": "…", "url": "https://api…/api/media/<id>?exp=1765280000&sig=…", "expiresIn": 300 }
```

### `POST /media/:id/sign`

Auth. URL bertanda tangan baru (hanya pemilik atau peserta percakapan).

### `GET /media/:id?exp=…&sig=…`

**Tanpa Bearer** (agar bisa dibuka di `<img>`/download manager), tetapi wajib tanda tangan HMAC
yang valid dan belum kedaluwarsa. Balasan memakai `Content-Disposition: attachment`.

## Push FCM

| Method | Path | Body |
|---|---|---|
| `POST` | `/devices/push-token` | `{ token, platform }` → `{ ok, pushEnabled }` |
| `DELETE` | `/devices/push-token` | `{ token }` |

## Status & meta

- `GET /health` → `{ ok, service, time, features: { push }, e2ee }`
- `GET /healthz` → `{ ok, uptime }` (tanpa rate limit, untuk monitoring)
- `GET /meta` → versi, algoritma, feature flag

## Format error

```json
{ "error": "Pesan yang bisa ditampilkan ke pengguna", "details": [{ "path": "ciphertexts", "message": "…" }], "requestId": "uuid" }
```

| Status | Arti |
|---|---|
| 400 | Validasi gagal / ObjectId tidak valid |
| 401 | Token tidak ada/invalid/kedaluwarsa |
| 403 | Bukan peserta percakapan, secret polling salah, tanda tangan media salah |
| 404 | Data tidak ditemukan / bukan milik Anda |
| 409 | Username sudah dipakai |
| 429 | Rate limit — lihat header `RateLimit-*` |
| 500 | Kesalahan server (stack trace tidak pernah dikirim ke klien) |
