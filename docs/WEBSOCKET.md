# Protokol WebSocket

Endpoint: `wss://<host>/ws` (path diatur `WS_PATH`).

## Autentikasi (pesan pertama, bukan query string)

Token **tidak pernah** dimasukkan ke URL karena URL tercatat di log proxy, referer,
dan histori. Alurnya:

```text
Klien → server:  { "event": "auth", "data": { "token": "<accessToken>" } }
Server → klien:  { "event": "connected", "data": { "userId": "…", "deviceId": "…", "connections": 1, "serverTime": "…" } }
```

- Koneksi yang tidak mengirim `auth` dalam **10 detik** ditutup (`4002 Auth timeout`).
- Event selain `auth` sebelum terautentikasi → `{ "event":"error", "data":{ "code":"UNAUTHENTICATED" } }`.
- Token invalid → `{ "event":"error", "data":{ "code":"UNAUTHORIZED" } }` lalu close `1008`.
- Maksimum **5 koneksi per user** (`WS_MAX_CONNECTIONS_PER_USER`). Koneksi tertua diputus
  dengan kode `4001 Too many connections` bila melebihi batas.
- Heartbeat: server mengirim ping tiap `WS_HEARTBEAT_SECONDS` (30 dtk); klien wajib menjawab
  pong (otomatis di browser/Dart). Klien juga boleh mengirim `{"event":"ping"}` → dibalas `pong`.

## Event klien → server

| Event | Data | Efek |
|---|---|---|
| `auth` | `{ token }` | Wajib pertama |
| `ping` | `{ t? }` | Balasan `pong` |
| `chat:send` | `{ conversationId, ciphertexts, clientMessageId, kind?, hasMedia?, hint? }` | Simpan pesan, ACK, broadcast, push |
| `message:delivered` | `{ conversationId, messageId }` | Tandai sampai |
| `message:read` / `conversation:read` | `{ conversationId, messageId? }` | Tandai dibaca sampai pesan itu |
| `typing:start` | `{ conversationId }` | Relay ke peserta lain (auto-expire 4 dtk) |
| `typing:stop` | `{ conversationId }` | Hentikan indikator |

Contoh `chat:send` (server **menolak** pesan tanpa ciphertext):

```json
{
  "event": "chat:send",
  "data": {
    "conversationId": "507f1f77bcf86cd799439011",
    "clientMessageId": "7f3c…",
    "kind": "text",
    "ciphertexts": {
      "507f1f77bcf86cd799439012": { "ciphertext": "base64…", "nonce": "base64…", "version": 1 }
    }
  }
}
```

## Event server → klien

| Event | Data | Kapan |
|---|---|---|
| `connected` | `{ userId, deviceId, connections, serverTime }` | Setelah `auth` sukses |
| `pong` | `{ t }` | Balasan ping |
| `chat:ack` | `{ clientMessageId, messageId, createdAt, duplicate }` | Pesan tersimpan (dipakai untuk ubah status ke "terkirim") |
| `chat:receive` | `{ message }` | Pesan baru (ciphertext khusus perangkat penerima) |
| `message:delivered` | `{ conversationId, messageId, userId, at }` | Perangkat penerima online |
| `message:read` | `{ conversationId, messageId, userId, lastReadAt, unreadCount }` | Peserta membaca |
| `typing:start` / `typing:stop` | `{ conversationId, userId, until }` | Relay |
| `presence` | `{ userId, online }` | Perangkat terakhir user terputus |
| `error` | `{ code, message }` | Lihat tabel kode |

### Kode error

| Code | Arti |
|---|---|
| `MALFORMED` | JSON/paket tidak valid |
| `UNAUTHENTICATED` | Kirim `auth` dulu |
| `UNAUTHORIZED` | Token tidak valid, koneksi ditutup |
| `AUTH_TIMEOUT` | Tidak ada `auth` dalam 10 dtk |
| `UNKNOWN_EVENT` | Event tidak dikenal |
| `BAD_REQUEST` | Payload gagal validasi (mis. ObjectId salah) |
| `TOO_MANY_CONNECTIONS` | Batas koneksi per user |
| `INTERNAL` | Kesalahan server (detail tidak dibocorkan) |

## Aturan pengiriman pesan

1. Validasi payload (Zod) → `400` bila gagal.
2. Pastikan pengirim peserta percakapan (bukan peserta → `404`).
3. Simpan dengan idempotensi `(senderId, clientMessageId)` unik. Duplikat → `chat:ack` dengan
   `duplicate: true` dan **tidak** di-broadcast ulang.
4. Perbarui `lastMessageAt` + `unreadCount` penerima.
5. ACK ke pengirim → broadcast `chat:receive` ke perangkat lain pengirim + semua peserta.
6. Untuk peserta yang online: tandai `delivered` dan kirim `message:delivered` ke pengirim.
7. Untuk peserta yang offline: kirim push FCM generik (bila dikonfigurasi).

## Reconnect (sisi klien)

Web dan Android memakai exponential backoff **0.8s → 1.6s → 3.2s … maks 20s** dengan jitter
±20%. Selama offline, maksimal 50 paket disimpan di antrean memori; `chat:send` tanpa ACK
dalam 10–12 detik otomatis **fallback ke `POST /api/messages`**.

Setelah reconnect, klien wajib:

1. `GET /conversations` (sinkron daftar + unread).
2. `GET /conversations/:id/messages` untuk pesan yang terlewat.
3. Mengirim `message:delivered` / `message:read` untuk pesan yang baru dimuat.

## Batasan

- Broadcast hanya ke koneksi yang sedang terbuka; tidak ada replika antrean server. Pesan yang
  terlewat tetap diambil lewat REST.
- Payload maksimum 256 KB (`maxPayload`). Media **tidak** dikirim lewat WS.
- Tidak ada rate limit per-paket di WS (hanya per koneksi saat `auth` + batas koneksi per user);
  pengiriman massal tetap dibatasi oleh rate limit REST bila fallback dipakai.
