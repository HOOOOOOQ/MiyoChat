# Enkripsi End-to-End (E2EE)

Dokumen ini menjelaskan **apa yang benar-benar dienkripsi**, bagaimana kuncinya dikelola, dan —
sama pentingnya — **apa yang tidak dilindungi**. Kami tidak mengklaim lebih dari yang ada.

## Skema

```text
Perangkat A                          Server                          Perangkat B
───────────                          ──────                          ───────────
keypair X25519 (privat lokal)        simpan publicKey                keypair X25519
                                                                     
contentKey = AES-256-GCM acak                                        
data = AES-GCM(contentKey, pesan)                                    
untuk setiap perangkat penerima:                                     
  eph = X25519 baru                                                  
  wrapKey = HKDF-SHA256(ECDH(eph, pub_i))                            
  wrapped_i = AES-GCM(wrapKey, contentKey)                           
                                                                     
kirim { device_i: { ciphertext_i, nonce, v } } ──► simpan ciphertext ──► kirim envelope milik B
                                                    (tanpa kunci)         B: unwrap → decrypt
```

- **Kurva:** X25519 (Flutter, `cryptography`), P-256 ECDH (web, WebCrypto — X25519 belum
  tersedia di Safari). Algoritma disimpan per perangkat sehingga klien tahu cara menurunkan kunci.
- **KDF:** HKDF-SHA256, `info = "miyochat-e2ee-v1"`, salt 32 byte tetap.
- **Cipher:** AES-256-GCM (nonce 12 byte acak per pesan; content key baru tiap pesan).
- **Envelope data:** `{"v":1,"data":<ciphertext>,"key":{"wrapped","iv","ephemeralPublicKey"}}`
  lalu di-base64 menjadi `ciphertext`; `nonce` ikut disimpan sebagai field terpisah.

## Penyimpanan kunci privat

| Platform | Lokasi | Extractable? |
|---|---|---|
| Android | `flutter_secure_storage` → EncryptedSharedPreferences (Keystore) | Tidak dari UI; proses aplikasi bisa membacanya |
| Web | IndexedDB, objek `CryptoKey` | **Non-extractable** — JS tidak bisa mengekspornya |
| Server | — | Server tidak pernah menerima kunci privat |

Logout **tidak** menghapus kunci E2EE di Android agar riwayat masih terbuka; kunci hilang hanya
bila pengguna memilih reset atau menghapus data aplikasi/browser. **Kehilangan kunci = riwayat
pesan lama tidak bisa dibuka lagi.** Tidak ada escrow, tidak ada pemulihan kata sandi.

## File / media

1. Klien membuat kunci AES-256-GCM acak, mengenkripsi file, mengunggah **blob terenkripsi**
   (`encrypted=true`, disimpan sebagai `application/octet-stream`).
2. Kunci + IV file dikirim **di dalam** pesan terenkripsi (`m.keyB64`, `m.ivB64`), bukan di URL.
3. URL unduhan bertanda tangan HMAC berumur 300 detik dan hanya diberikan ke peserta percakapan.

Server tidak bisa memvalidasi magic bytes blob terenkripsi (memang tidak mungkin); yang dijaga
adalah ukuran (10 MB), whitelist tipe, dan kepemilikan percakapan.

## Yang dilindungi

- ✅ Isi pesan teks.
- ✅ Isi file/gambar.
- ✅ Kunci konten per pesan.

## Yang TIDAK dilindungi (batasan jujur)

1. **Metadata**: server tahu siapa mengirim ke siapa, kapan, ukuran pesan, perangkat mana yang
   online, status baca. Ini tidak dirahasiakan.
2. **Tanpa verifikasi identitas kunci.** Modelnya TOFU (trust on first use). Server yang jahat
   atau dikompromikan bisa menyisipkan kunci publik sendiri lalu membaca pesan baru. Belum ada
   *safety number*, transparansi kunci, atau verifikasi manual antar pengguna.
3. **Tanpa forward secrecy penuh.** Content key per pesan memberi sebagian forward secrecy,
   tetapi kompromi kunci privat perangkat memungkinkan dekripsi pesan **baru** untuk perangkat
   itu. Pesan lama di server tetap hanya bisa dibuka bila kunci kontennya bisa di-unwrap —
   envelope lama tersimpan, jadi kunci privat yang bocor bisa membuka riwayat yang masih ada.
4. **Multi-perangkat = fan-out.** Pesan dienkripsi untuk semua perangkat peserta yang punya
   kunci. Perangkat baru **tidak** bisa membaca pesan lama (tidak ada riwayat terenkripsi ulang).
   Perangkat tanpa kunci dilewati; pengirim diberi peringatan bila daftar kunci kosong.
5. **Kompatibilitas lintas platform**: Flutter hanya X25519, web P-256. Perangkat yang tidak
   punya kunci kompatibel tidak menerima envelope → melihat "🔒 Tidak bisa didekripsi".
6. **Web bergantung pada integritas JS.** XSS di origin yang sama (atau CDN yang disusupi)
   bisa membaca pesan saat didekripsi di halaman. Kebijakan: tanpa dependensi analitik, CSP
   ketat, token akses di memori (bukan localStorage).
7. **Notifikasi push generik** karena server tidak bisa membaca isi pesan — ini konsekuensi
   yang disengaja, bukan bug.
8. **Tidak ada panggilan suara/video**, sehingga tidak ada isu enkripsi media realtime.
9. **Backup server**: ciphertext ikut ter-backup. Tanpa kunci privat, isinya tidak terbaca, tetapi
   metadata tetap ada.
10. **Perangkat yang dicabut** tidak bisa mengirim/menerima pesan baru, tetapi pesan yang sudah
    tersimpan di perangkat itu tetap ada dan bisa dibuka.

## Ancaman yang sudah dimitigasi

| Ancaman | Mitigasi |
|---|---|
| Token di URL WebSocket bocor lewat log | Auth lewat pesan pertama |
| Refresh token dicuri & dipakai ulang | Rotasi + deteksi reuse → cabut semua sesi perangkat |
| Brute force login / spam pairing | `express-rate-limit` global, `/auth`, `/devices/pairing` + per-IP |
| QR dipantau pihak lain | `pollSecret` terpisah dari token QR, sekali pakai, TTL 120 detik |
| Path traversal / file menyamar | Nama file acak, `basename`, whitelist MIME + magic bytes |
| CastError 500 dari id sembarang | Validasi ObjectId di semua route |
| XSS mencuri token web | Access token di memori; refresh di storage terpisah; header keamanan |
| Overposting body | Skema Zod `.strict()` |

## Audit mandiri yang disarankan

- Verifikasi bahwa `ciphertexts` di MongoDB benar-benar tidak bisa dibaca (buka dokumennya).
- Coba login dengan APK yang SHA-1-nya belum terdaftar → harus gagal (membuktikan fingerprint dipakai).
- Coba kirim pesan dari perangkat yang dicabut → harus `401`.
- Coba akses `/api/media/<id>` tanpa `sig` → harus `403`.
