# Keputusan Teknis (ADR ringkas)

Setiap keputusan diambil tanpa bertanya ke pemilik proyek, sesuai instruksi.
Alasan ditulis di sini agar bisa ditinjau ulang.

## D1 — E2EE: X25519 (Flutter) + P-256 (Web)

**Keputusan:** Perangkat punya keypair ECDH; algoritma disimpan per perangkat.
Flutter memakai X25519 (`cryptography`), web memakai P-256 (WebCrypto) karena X25519 belum
tersedia di Safari dan Chrome stabil lama.

**Alasan:** WebCrypto adalah satu-satunya jalur yang memungkinkan kunci privat
*non-extractable* di browser — ini lebih penting daripada keseragaman kurva.
Server menyimpan `algorithm` sehingga klien tahu batas kompatibilitasnya.

**Konsekuensi:** Envelope hanya dibuat untuk perangkat yang punya kunci dengan algoritma yang
bisa dipakai pengirim. Web tidak mengirim ke perangkat X25519 dan sebaliknya. UI menampilkan
"🔒 Tidak bisa didekripsi" alih-alih crash. Didokumentasikan sebagai batasan.

## D2 — Content key per pesan + wrap per perangkat

**Keputusan:** Satu AES-256-GCM content key per pesan, di-wrap sekali per perangkat penerima.

**Alasan:** Isi pesan hanya dienkripsi sekali (hemat untuk pesan panjang & fan-out banyak
perangkat), sekaligus memberi sebagian forward secrecy per pesan. Alternatif (enkripsi penuh per
perangkat) membuat ukuran pesan × jumlah perangkat.

## D3 — WebSocket auth lewat pesan pertama

**Keputusan:** `?auth=` dihapus. Koneksi mengirim `{event:"auth"}` sebagai paket pertama, dengan
batas waktu 10 detik.

**Alasan:** Query string bocor ke access log, referer, dan histori proxy. Cookie tidak dipakai
karena klien Android memakai Bearer token. Biaya: satu round-trip tambahan + kompleksitas
timeout — layak ditukar.

## D4 — Refresh token opaque + hash di MongoDB

**Keputusan:** Refresh token berupa 48 byte acak (bukan JWT), disimpan sebagai SHA-256, dirotasi
tiap pemakaian, dan mendeteksi reuse.

**Alasan:** Token opaque bisa dicabut seketika (JWT tidak). Deteksi reuse memberi sinyal
pencurian token. Biaya: satu query DB per refresh — dapat diterima.

## D5 — Media di disk privat + URL bertanda tangan

**Keputusan:** `UPLOAD_DIR` (default `/home/container/uploads` di Pterodactyl), nama file acak,
mode 0600, akses via `?exp=&sig=` HMAC-SHA256 berumur 300 detik.

**Alasan:** Pterodactyl tidak menyediakan object storage S3 dan web root tidak boleh publik.
URL bertanda tangan membuat `<img src>` dan download manager bekerja tanpa header Authorization,
sambil tetap mencegah akses tebak-tebakan. Alternatif (S3 presigned) ditunda.

## D6 — Push FCM generik, opsional

**Keputusan:** `firebase-admin` diinisialisasi hanya bila `FIREBASE_SERVICE_ACCOUNT_BASE64` ada.
Isi notifikasi generik: "Pesan baru. Buka aplikasi untuk membacanya."

**Alasan:** Server tidak bisa membaca pesan (E2EE), jadi tidak mungkin membuat pratinjau.
Server harus tetap hidup tanpa Firebase agar pengguna Pterodactyl bisa deploy tanpa akun FCM.

## D7 — 21 tema dari satu sumber (`design/themes.json`)

**Keputusan:** `tools/gen-themes.mjs` menghasilkan `web/src/app/themes.generated.css` dan
`mobile/lib/themes/theme_catalog.dart` dari satu file JSON.

**Alasan:** Instruksi meminta 21 tema "nyata" yang sama di web & Android. Menduplikasi 42 palet
secara manual pasti akan menyimpang. Gradien disimpan sebagai `bubbleOutGradient` di Dart.

**Kontras:** Semua pasangan warna diuji ≥ 3:1 (bubble) dan ≥ 4.5:1 (teks utama) — lihat
`mobile/test/widget_test.dart` dan skrip verifikasi di riwayat PR.

## D8 — Aset brand dari SVG, dengan 3 renderer

**Keputusan:** `tools/build_assets.sh` mencoba `rsvg-convert` → ImageMagick → `sharp` (npm
fallback), dan **memvalidasi renderer dengan gambar uji** sebelum dipakai.

**Alasan:** ImageMagick sering terpasang tanpa delegate rsvg (justru terjadi di sandbox ini) dan
menghasilkan error yang membingungkan. Probe kecil membuat skrip gagal cepat dengan pesan jelas.
Aset PNG hasil render di-commit agar build Android tidak bergantung pada tool image saat runtime.

## D9 — `flutter create` dijalankan di CI, bukan di-commit

**Keputusan:** `mobile/android/` tidak ada di repo. Workflow menjalankan
`flutter create --platforms=android --org com.miyochat --project-name miyochat .` bila belum ada,
lalu `tools/patch_android.sh`.

**Alasan:** Mengikuti kondisi awal repo (android/ belum ada) dan menghindari konflik versi
template Gradle antar versi Flutter. `patch_android.sh` idempoten dan diuji pada Gradle Groovy
**dan** Kotlin DSL.

## D10 — Signing: secrets, dengan fallback debug yang berisik

**Keputusan:** Bila `KEYSTORE_BASE64` ada → keystore release. Bila tidak → build tetap jalan
dengan debug signing dan workflow mencetak peringatan besar + SHA-1 APK tersebut.

**Alasan:** Pengguna yang baru mulai tetap bisa mendapatkan APK untuk uji; tetapi tidak boleh
mengira itu APK produksi. SHA-1 selalu dicetak dari **APK hasil build**, bukan dari keystore —
itu satu-satunya cara memastikan yang didaftarkan di Google benar-benar cocok.

## D11 — Keamanan input: Zod `.strict()` + cek ObjectId

**Keputusan:** Semua body divalidasi Zod dengan `.strict()` (field tak dikenal ditolak), semua
parameter id dicek `ObjectId` 24-hex sebelum query Mongoose.

**Alasan:** Mencegah overposting dan mencegah `CastError` bocor sebagai 500 (yang juga bisa
dipakai untuk membedakan id valid/invalid).

## D12 — Rate limit berlapis, normalisasi IPv6

**Keputusan:** Global 300/15mnt/IP, auth 20/15mnt, pairing 10/15mnt, tulis 120/mnt/user
(per userId bila login). IP IPv6 dinormalisasi ke /64.

**Alasan:** Tanpa normalisasi, penyerang bisa memutar alamat dalam /64 yang sama untuk
melewati limit, sementara satu pengguna IPv6 jujur bisa memblokir seluruh /64-nya.

## D13 — Tanpa panggilan suara/video

Sesuai instruksi. Tidak ada dependensi WebRTC, tidak ada signaling, tidak ada izin mikrofon.
Tombol panggilan tidak ditampilkan agar tidak menyesatkan.

## D14 — Bahasa

Kode & komentar: Bahasa Indonesia singkat untuk logika penting. Nama variabel/API: Inggris.
Dokumentasi pengguna: Bahasa Indonesia.

---

## D15 — Perbaikan pada ronde verifikasi akhir

| Masalah | Keputusan |
|---|---|
| `authRouter` di-mount di `/auth` padahal path-nya sudah `/auth/*` → semua login 404 | Mount di root router; rate limit `/auth` dipindah ke dalam router (`authRouter.use('/auth', authRateLimit)`) |
| `ZodError` dari `.parse()` di dalam handler tampil sebagai 500 | Ditambah `toHttpError()` + wrapper `withValidation()` → konsisten 400 dengan `details` |
| Mongo tidak terjangkau → respons 500 bocor stack | Dipetakan ke **503** "Database sedang tidak tersedia" |
| `patch_android.sh`: Groovy dapat `buildscript` kedua; KTS `buildscript` jatuh setelah `apply plugin` | Classpath digabung ke `buildscript.dependencies` yang sudah ada (`// miyochat-patch-root-line`); KTS tanpa buildscript disisipkan di awal file |
| `patch_android.sh` tidak membersihkan patch FCM saat `GOOGLE_SERVICES_JSON_BASE64` dihapus | Jalur `else` menghapus `apply plugin` + baris classpath + `google-services.json` |
| `RealtimeService._scheduleReconnect` bisa terpanggil ganda (sink close → onDone) | Guard `_retryTimer.isActive`, lepas listener sebelum tutup kanal |
| `sendWithAck` crash bila `clientMessageId` null | Validasi tipe → `ArgumentError`, bukan `TypeError` |
| Antrean offline membuang pesan baru saat penuh (50) | Buang pesan **terlama**; `ping` tidak pernah diantre |
| Kontras teks 4 tema gagal WCAG AA (anime 2.83, aurora 4.15, retro-90s 4.12, neon-blue 4.41) | `design/themes.json` disetel: anime → teks gelap `#2A1B33`; aurora → gradien `#0D7361→#3E31A0` + teks putih; retro-90s → `#0E7D7F`; neon-blue → gradien `#48B8FA→#9A88FF` + teks `#0A0F1F`. Hasil: **21/21 tema ≥ 4.5:1** (terburuk 4.88) |
| `branding/out/` di-ignore padahal README memakai bannernya | `branding/out/*.png` di-commit (776 KB) |
| `*.tsbuildinfo` ikut ter-commit | Ditambahkan ke `.gitignore` |

---

## Verifikasi yang sudah dijalankan

| Perintah | Hasil |
|---|---|
| `cd server && npm test` | **22 tes: 13 lulus, 0 gagal, 9 integrasi di-skip** (tanpa MongoDB) |
| `cd web && npx tsc --noEmit` | lulus, 0 error |
| `cd web && npm run build` | lulus (7 halaman statis) |
| `SKIP_FLUTTER=1 bash tools/build_assets.sh` | semua PNG/ICO dibuat (renderer: sharp) |
| `bash tools/patch_android.sh` pada project Groovy & Kotlin DSL | lulus, idempoten 2 arah (dengan/tanpa `google-services.json`, 3× jalan) |
| `bash -n tools/*.sh` | sintaks valid |
| `node tools/gen-themes.mjs` | 21 tema → CSS + Dart |
| `python3 tools/check-contrast.py` | **21/21 tema ≥ 4.5:1** (terburuk 4.88) |
| `python3 tools/check-dart.py` | **22 berkas Dart bersih** (import, dependensi, Provider, kurung) |
| `flutter analyze` / `flutter test` | **TIDAK dijalankan** — Flutter SDK tidak ada di sandbox |
| Smoke test HTTP `createApp()` (health, meta, validasi 400, 401, 503 DB-down) | lulus |
| Google Sign-In / FCM / scan QR / E2EE antar perangkat | **Perlu uji di perangkat** |

---

---

## D16 — Verifikasi yang tidak bisa dijalankan di sandbox ini

| Percobaan | Hasil |
|---|---|
| `flutter analyze` / `flutter test` | **Gagal dijalankan.** Dart/Flutter SDK hanya tersedia dari `storage.googleapis.com` (diblokir jaringan sandbox); `pub.dev` juga diblokir. Clone `github.com/flutter/flutter` berhasil, tetapi `flutter` butuh mengunduh Dart SDK dari host terblokir itu. Satu-satunya SDK Dart yang ter-commit di GitHub adalah build **Windows** (`dart.exe`), tidak bisa dipakai di Linux. |
| Menjalankan workflow GitHub Actions | **Gagal.** `gh workflow run` → HTTP 404, `actions/workflows` → `total_count: 0`, `actions/permissions` → 403. Diuji ulang **setelah repo dijadikan privat**: tetap 0 workflow, dan push nyata ke `main` (commit probe `4b4d6c5`, lalu di-revert `59bdde1` — tree identik dengan base) **tidak memicu run apa pun**. Kesimpulan: **GitHub Actions nonaktif di repo/akun ini**, bukan masalah izin file. |
| Mengubah repo jadi privat | **Gagal dari sandbox** (`PATCH /repos` → 403), tetapi **dilakukan manual oleh pengguna** — sekarang `private=true` ✅. Artifact keystore tidak lagi dapat diunduh publik. |

Kompensasi: dibuat `tools/check-dart.py` untuk menangkap kelas kesalahan yang paling sering lolos
tanpa SDK, dan sudah dijalankan di CI sebelum `flutter analyze`. Alat ini menemukan satu bug nyata
(`firstOrNull` tanpa `package:collection` di `qr_scan_screen.dart`) yang sudah diperbaiki.

## D17 — Satu mark induk untuk semua aset brand

**Masalah:** setiap SVG punya geometri huruf "M" sendiri (`M 388 594…`, `M 424 590…`,
`M 476 1150…`), sehingga ikon terlihat berbeda antar-aset. Huruf "M" yang berdiri sendiri
juga menyisakan celah putih di lembah huruf karena gelembung aslinya berlubang.

**Keputusan:** `branding/logo-icon.svg` ditetapkan sebagai **mark induk**. Semua aset lain
memakai ulang jalur yang sama persis lewat `transform`:

| Aset | Transform |
|---|---|
| `banner.svg` | `scale(0.225)` @ (97, 166) |
| `og-banner.svg` | `scale(0.38)` @ (427.6, 113.6) |
| `logo-horizontal.svg` | `scale(0.338)` @ (51, 51) |
| `logo-foreground.svg` | `scale(0.56)` @ (225.3, 225.3) |
| `logo-monochrome.svg` | jalur langsung (plot tunggal, tanpa gradien) |
| `logo-maskable.svg` | `scale(0.725)` @ (140.8, 140.8) |
| `splash.svg` | `scale(0.42)` @ (325, 841) |
| `logo-icon-fullbleed.svg` | `scale(0.86)` @ (71.7, 71.7) |

Mark: gelembung `M 512 246 C 704 246 …` + huruf `M 392 590 V 430 L 512 520 L 632 430 V 590`
(stroke 62, `round` cap/join). Puncak tengah **520** (bukan 512) membuat huruf terlihat
seimbang di dalam gelembung yang tidak simetris vertikal.

## D18 — Logo Flutter digambar dengan geometri SVG, bukan huruf "M"

**Masalah:** `MiyoLogo` di Flutter memakai widget `Text('M')` di dalam kotak putih membulat.
Hasilnya **berbeda** dari ikon launcher: tidak ada ekor gelembung, proporsi huruf lain,
dan tidak ikut berubah saat aset brand diperbarui.

**Keputusan:** `_MiyoMarkPainter` (`CustomPainter`) menggambar `Path` dengan koordinat
**apa adanya** dari `logo-icon.svg` (viewBox 0..1024), lalu `canvas.scale(size/1024)`.
Canvas dibuat selebar tile sehingga gelembung mengisi ~63% tile — sama seperti SVG.
Radius sudut tile disamakan (`0.23 × size`, dari `rx="236"` / 1024).

**Konsekuensi:** logo di aplikasi dan ikon launcher kini identik, tanpa perlu memuat PNG.
Wordmark `showWordmark` diubah dari teks bergradien menjadi **teks solid + aksen bar**
mengikuti `logo-horizontal.svg`, dan warnanya ikut `colorScheme.onSurface` agar tetap
terbaca di 21 tema (teks gradien bisa jatuh di bawah kontras minimum).

## D19 — Favicon memakai versi full-bleed, bukan rounded-rect

**Masalah:** `logo-icon.svg` memakai `rx="236"`, jadi render 16×16 menyisakan **3.3% piksel
transparan** di pojok (terukur: `[0,0,0,0]`). Di tab browser sudut itu terlihat kotor, dan
bayangan `feDropShadow` (yang terbukti **didukung** sharp) hilang di ukuran sekecil itu.

**Keputusan:** dibuat `branding/logo-icon-fullbleed.svg` — mark yang sama, `rect` penuh tanpa
sudut membulat, mark diperbesar ke `scale(0.86)`. Dipakai untuk `favicon-16/48` dan
`apple-touch-icon.png` (180×180, iOS membulatkan sendiri). Sisa aset tetap memakai versi
dengan sudut membulat. Diverifikasi: **0 piksel transparan** pada favicon 16×16.

## D20 — Kontras teks brand diukur dari piksel, bukan dari stop gradien

**Masalah:** banner lama memakai teks `#3B1F5E`/`#2F2160` di atas gradien pink→ungu→biru.
Rasio terhadap stop gradien terlihat aman (8.18:1 di atas pink), tetapi **jatuh ke 3.90:1
dan 3.70:1** di area ungu/biru — gagal WCAG AA (4.5:1). Splash juga gagal: teks putih di
atas `#8B5CF6` hanya **3.43:1** (diukur langsung dari piksel render).

**Keputusan:**
1. Banner & OG memakai **panel gelap solid** `#241242`→`#1A0F33`, sehingga latar teks
   deterministik: putih 16.93:1, `#D9CCFF` 11.31:1.
2. Splash tidak memakai panel (agar tetap terlihat seperti splash), melainkan gradien
   latar digelapkan di area teks (`#6D3FC9` → `#3A1F6E` → `#241242`). Hasil ukur piksel:
   wordmark **7.36:1**, tagline **6.87:1**.
3. Dibuat `tools/check-brand-contrast.py` — daftar pasangan warna brand beserta ambangnya
   (3.0 untuk teks besar/elemen UI, 4.5 untuk teks biasa). Nilai splash diambil dari
   `tools/scan-splash.cjs` yang memindai seluruh kotak teks pada render 1080×2400.

**Penting saat mengukur:** render SVG dengan `density: 72` agar 1 satuan viewBox = 1 piksel.
Dengan `density: 96` hasilnya 1440×3200 dan koordinat sampel meleset 1.33× (sempat
menghasilkan bacaan latar `#ffffff` yang menyesatkan).

## D21 — Mark baru: gelembung + dua mata (glassmorphism), diekstrak dari desain

**Perubahan:** mark lama (huruf "M" di dalam gelembung) diganti gelembung kaca dengan
**dua mata**. Semua aset diturunkan dari satu mark induk di `branding/logo-icon.svg`.

**Cara geometri didapat (supaya bisa diulang):**
1. Kontur gelembung diekstrak dari render 1254px dengan **flood fill** dari pusat gelembung.
   Mata yang terang harus "ditambal" dulu, kalau tidak flood fill bocor melewatinya
   (percobaan pertama menghasilkan kontur berbentuk jam pasir).
2. Kontur (36 titik @10°) dihaluskan **Catmull-Rom → cubic Bezier**, lalu dipetakan ke
   viewBox 1024 dengan skala `900/1093` (tile sumber x 80..1173 → tile SVG 62..962).
3. Hasilnya: gelembung bbox `190..829 × 256..768`, mata r=63 di `(428,491)` dan `(618,492)`.

**Kenapa diekstrak, bukan digambar tangan:** gambar tangan menghasilkan bentuk yang
"hampir mirip" — meleset beberapa persen di setiap aset. Ekstraksi + pemetaan membuat semua
turunan memakai angka yang sama, jadi ikon di banner, splash, dan launcher benar-benar identik.

**Efek kaca dibuat tanpa gradient mesh** (SVG tidak punya): rim = garis tebal + `feGaussianBlur`
di-clip ke dalam bentuk gelembung, ditambah specular ellipse yang di-blur. Pada ukuran 16–48px
efek ini hilang sendiri, jadi favicon memakai versi full-bleed yang lebih sederhana.

## D22 — Kontras aset brand diukur dari PIKEL, bukan dari stop gradien

**Masalah:** banner baru dinyatakan "aman" oleh `check-brand-contrast.py`, tetapi pengukuran
piksel menunjukkan teks putih hanya **1.0–2.6:1** — praktis tak terbaca. Penyebabnya bukan
gradien, melainkan **elemen lain yang menimpa area teks**:

| Penimpa | Akibat |
|---|---|
| Tile ikon menjulur sampai huruf "M" | kontras 1.43:1 di sudut wordmark |
| Garis tepi pita (`stroke` putih) melintasi teks | luminans latar 0.62 → 2.62:1 |
| Pita kaca terang di kanan banner | 1.71–2.14:1 |

**Keputusan:** dibuat `tools/check-brand-pixels.cjs`. Cara kerjanya:
1. Hapus `<text>` **beserta halo/panel-nya** (halo adalah bagian teks; kalau ikut terukur,
   hasilnya "aman" palsu — kesalahan ini sempat terjadi dan menyembunyikan masalah nyata).
2. Render pada `density: 72` supaya 1 satuan viewBox = 1 piksel.
3. Pindai tiap kotak teks, ambil latar yang rasionya **terkecil** terhadap warna teks.

Skrip ini dijalankan otomatis di akhir `tools/build_assets.sh` dan di CI. Ambang: 3.0 untuk
teks besar, 4.5 untuk teks biasa.

**Perbaikan yang dihasilkan:** tile diperkecil & digeser agar tidak menyentuh teks, garis pita
dipendekkan (hanya di sisi kiri), pita diredupkan, dan panel gelap lembut ditambahkan di
belakang teks. Hasil akhir: banner 5.29–8.68:1, OG 6.87–8.09:1, splash 8.15–9.56:1.

## D23 — Node 20 tidak meng-expand `**` pada `node --test`

**Gejala:** langkah "Tes server" di CI gagal **dalam 0 detik** setiap kali dijalankan.
Dari log: `Could not find '…/server/test/**/*.test.js'`.

**Penyebab:** `server/package.json` memakai
`node --test "test/**/*.test.js"`. Node **>= 22** meng-expand sendiri pola glob itu,
tetapi **Node 20** (versi di CI) memperlakukan argumen sebagai path literal.
Karena tidak ada berkas bernama persis `**/*.test.js`, Node langsung keluar dengan kode 1.
Di sandbox pengembangan (Node 22) perintah yang sama lulus, jadi bug ini **tidak pernah
muncul saat uji lokal** — hanya terlihat di CI.

**Perbaikan:** pola diketik tanpa tanda kutip sehingga **shell** yang meng-expand:

```json
"test": "NODE_ENV=test node --test test/*.test.js"
```

Dasar: `test/` hanya berisi `*.test.js` satu level, jadi `test/*.test.js` sudah lengkap
(terverifikasi: 22 tes, 13 lulus, 9 skip).

**Pelajaran:** kegagalan 0 detik adalah tanda kuat "perintah tidak pernah start" —
bukan tes yang gagal. Untuk ke depan, log tes diringkas ke job summary dan
dipublikasikan ke `ci-logs/` lewat Contents API, karena log mentah Actions
(`results-receiver.actions.githubusercontent.com`) dan artifact
(`blob.core.windows.net`) tidak dapat diunduh dari jaringan terbatas.

## D24 — Bug enum privasi: setiap pembuatan user gagal

**Ditemukan oleh:** tes integrasi di CI, setelah D23 memperbaiki pola glob. Tes ini
sebelumnya **tidak pernah berjalan** karena dua bug bertumpuk.

**Bug:** `server/src/models.js` mendefinisikan

```js
const privacy = { type: String, enum: ['lastSeen', 'profilePhoto', 'about'], default: 'everyone' };
```

`enum` berisi **nama field**, bukan nilai yang sah. Akibatnya nilai default `'everyone'`
tidak ada di daftar dan Mongoose menolak setiap user baru:

```
User validation failed: privacy.lastSeen: `everyone` is not a valid enum value for path `privacy.lastSeen`.
```

Dampaknya di produksi: **login Google gagal total** — user pertama pun tidak bisa dibuat.
`validate.js` (Zod) sudah benar memakai `everyone | contacts | nobody`, jadi perbedaan
antara dua lapisan validasi itulah yang membocorkan bug.

**Perbaikan:** `enum: ['everyone', 'contacts', 'nobody']` + komentar penjelas.

**Regresi dijaga** oleh dua tes murni di `server/test/validate.test.js` (tanpa database):
default harus lolos validasi, dan nilai lama yang salah harus ditolak.

## D25 — MongoDB service container untuk tes integrasi di CI

**Masalah:** `mongodb-memory-server` mengunduh biner dari `fastdl.mongodb.org` saat pertama
kali dipakai. Di CI unduhan itu gagal, sehingga 9 tes integrasi tidak pernah berjalan —
dan justru di situlah bug D24 bersembunyi.

**Keputusan:** workflow memakai **service container** `mongo:7` dengan health check,
lalu mengisi `MONGO_TEST_URI=mongodb://127.0.0.1:27017/miyochat_test`.
Keuntungan: tidak ada unduhan pihak ketiga, versi MongoDB eksplisit, dan tes berjalan
seperti di produksi. `mongodb-memory-server` tetap dipertahankan sebagai fallback lokal.

## D25b — Dua tes dengan ekspektasi salah (bukan bug aplikasi)

Setelah MongoDB berjalan di CI (D25), tinggal dua tes yang gagal. Keduanya **tes yang salah**,
bukan kode server — penting dibedakan dari D24 yang memang bug nyata.

| Tes | Ekspektasi lama | Kenyataan | Keputusan |
|---|---|---|---|
| `POST /auth/google` | `needsUsername === false` | `true` | **Ekspektasi yang salah.** Klien tidak mengirim username, jadi `true` memang benar — aplikasi punya `username_screen.dart` yang muncul saat status `needsUsername`. `false` justru akan membuat alur `/auth/username` tidak pernah berjalan. |
| `username: duplikat` | `409` saat 'mia' dipakai lagi | `200` | **Skenario yang salah.** Permintaan dikirim oleh **alice sendiri**, dan endpoint mengembalikan 200 karena username sama dengan miliknya sendiri (bukan duplikat). Uji duplikat harus dari user lain. |

**Perbaikan:** ekspektasi dibetulkan + skenario duplikat memakai user lain (`bobby` mencoba
mengambil `mia`), ditambah satu asersi alur normal (`200` saat pertama kali memilih username)
supaya kedua cabang teruji.

**Catatan:** diagnostik sementara yang mencetak `needsUsername` + objek user dipertahankan
sebagai pesan kegagalan — kalau tes ini pecah lagi, penyebabnya langsung terlihat.

## D27 — Aplikasi Flutter TIDAK PERNAH terkompilasi (24 error) — ditemukan di CI

`flutter analyze` baru benar-benar dijalankan pada run `48253165423`. Hasilnya:
**24 error**, artinya APK tidak akan pernah bisa dibangun. Ini kelas bug yang tidak
terlihat oleh tes Node maupun `next build`. Akar masalah & perbaikannya:

| # | Masalah | Dampak | Perbaikan |
|---|---|---|---|
| 1 | `bubbleOutGradient` dipakai di 8 tema tapi tidak ada di konstruktor `MiyoTheme` | semua tema gagal | tambah `this.bubbleOutGradient` **di generator** `tools/gen-themes.mjs`, bukan hanya di file hasil |
| 2 | `_tileGradient`/`_tileStops` dipakai `PeerAvatar` tapi dideklarasikan di dalam kelas `MiyoLogo` | analisis gagal | pindahkan ke tingkat file |
| 3 | `MiyoThemeCatalog` dipakai `username_screen.dart` tanpa impor | analisis gagal | impor ditambahkan |
| 4 | `DialogThemeData` tidak ada (API Flutter baru) | analisis gagal | pakai `DialogTheme` |
| 5 | `startChatWith` deklarasasi `Future<void>` tapi `return summary.id` | chat baru tidak pernah terbuka | ubah ke `Future<String>` |
| 6 | `catch (error)` menimpa field `final` `error` | gagal kompilasi | ganti nama variabel lokal |
| 7 | `SecretBox` tanpa `mac` (3 tempat) | **E2EE tidak bisa didekripsi & integritas tak terverifikasi** | lihat D28 |

**Pelajaran:** `check-dart.py` hanya memeriksa impor/heuristik, bukan tipe. Karena itu
langkah "Pemeriksaan statis Dart" **tidak boleh** dianggap pengganti `flutter analyze`,
dan `flutter analyze` kini dijalankan lebih awal + output-nya dipublikasikan (D29).

## D28 — Bug E2EE lintas platform: tag AES-GCM hilang

`AesGcm` mengembalikan `SecretBox` berisi `cipherText` **dan** `mac` (tag 16 byte).
Kode lama menyimpan hanya `cipherText`:

- `_wrapFor` → tag kunci terbalut hilang;
- `encryptForDevices` → tag isi pesan hilang;
- `encryptBytes` → tag file hilang.

Akibatnya (a) dekripsi GCM **selalu** gagal ("wrong MAC"), dan (b) integritas pesan
tidak pernah diuji — penyerang bisa mengubah ciphertext tanpa terdeteksi.

Lebih buruk lagi, **web dan Flutter memakai format berbeda**: WebCrypto menempelkan
tag di akhir (`cipherText||tag`), sedangkan package `cryptography` Dart meminta `mac`
terpisah. Jadi pesan web tidak bisa dibaca Flutter dan sebaliknya.

**Keputusan:** satu format untuk semua klien — **`data = cipherText || tag`** (format
WebCrypto) dengan helper `_splitTag()` di Dart yang memisahkan 16 byte terakhir sebelum
membuat `SecretBox`. Kunci terbalut juga memakai bentuk gabungan yang sama.

Server ikut diperbaiki: `cipherEnvelope` (zod) **membuang** field yang tidak
dideklarasikan, sehingga `mac` hilang sebelum sampai ke MongoDB. Field `mac` ditambahkan
ke zod **dan** ke sub-skema Mongoose, lalu `version` dinaikkan ke **2**.
Media: kunci `msgMacB64` (disepakati web ⇄ Flutter).

**Perlu uji di perangkat:** E2EE nyata (web ⇄ Android) belum dijalankan; unit test
Flutter hanya menguji tema/logo/status.

## D29 — Publikasi diagnosa CI ke `ci-logs/` (log Actions & artifact tidak bisa diunduh)

Log mentah GitHub Actions (`results-receiver...`) dan artifact (`blob.core.windows.net`)
**diblokir** dari lingkungan build. Tanpa akal-akalan, kegagalan hanya terlihat sebagai
"exit code 1".

**Keputusan:** langkah terakhir (selalu jalan) menulis `ci-logs/run-<id>.txt` ke `main`
via Contents API, berisi output `flutter analyze --write`, `flutter test`, dan tes server.
`continue-on-error: true` supaya publikasi tidak pernah menggagalkan build.

## D30 — APK gagal dibangun: `android/` tidak ada + versi Kotlin terlalu tua

Setelah `flutter analyze` & `flutter test` hijau, `flutter build apk --release` masih gagal.
Dua sebab berlapis:

1. **`mobile/android/` tidak pernah dibuat.** Langkah "Siapkan project Android" digating
   `github.event_name != 'pull_request'`, jadi di PR selalu *skipped*. Akibatnya ikon &
   splash gagal (`AndroidManifest.xml` tidak ada) dan build mati dengan
   *"No pubspec.yaml file found"*. **Keputusan:** gating dihapus — membangun APK di PR
   justru bukti nyata bahwa proyek bisa di-build.
2. **Kotlin 1.8.0 vs `mobile_scanner` 6.x (Kotlin 2.1).** Error:
   *"Class 'kotlin.Unit' was compiled with an incompatible version of Kotlin"*.
   `patch_android.sh` kini menambal `settings.gradle(.kts)` (plugins DSL) **dan**
   `ext.kotlin_version`, default **Kotlin 2.1.0 / AGP 8.7.3**.
   Bisa ditimpa lewat env `KOTLIN_VERSION` / `AGP_VERSION` bila Flutter stable berubah.

3. Saat menambahkan log build, perintah `flutter build apk` sempat dijalankan dari root
   repo (bukan `mobile/`) → "No pubspec.yaml". Sudah ditambahkan `cd mobile`.

4. **AGP 8.7.3 menuntut Gradle ≥ 8.9**, template masih 8.3 →
   *"Minimum supported Gradle version is 8.9"*. `patch_android.sh` kini juga
   menaikkan `distributionUrl` di `gradle/wrapper/gradle-wrapper.properties`
   (default **8.9**, env `GRADLE_VERSION`).

5. **`compileSdk 34` terlalu rendah.** Dependensi kamera (`mobile_scanner` 6.x →
   `androidx.camera` 1.4, `featurecombinationquery` 1.5) menuntut **35**. Naik ke
   **compileSdk/targetSdk 35**, minSdk tetap 23.

**Catatan desain penambalan:** SDK diubah **di tempat** pada blok `android { }` asli,
BUKAN dengan menambah blok `android { }` kedua — dua blok akan saling menimpa
`defaultConfig`/`buildTypes` dan menghapus setelan Flutter (ndkVersion, Java 17).

6. **Lint Android: `drawable-night/splash_bg.png` tanpa versi dasar.**
   `flutter_native_splash` tetap membuat varian `-night` walau konfigurasi `dark:`
   tidak diisi, tetapi tidak membuat versi defaultnya →
   *"no declaration in the base drawable folder ... can lead to crashes"*.
   **Penyebab sebenarnya:** `tools/build_assets.sh` menulis splash **hanya** ke
   `drawable-night/`. Generator splash di kemudian hari membuat nama yang berbeda,
   jadi resource yatim itu tertinggal dan memicu lint.
   **Keputusan:** (a) `build_assets.sh` tidak lagi menulis ke `drawable-night`,
   hanya ke `assets/icon/splash.png`; (b) `dark:` tetap diisi eksplisit;
   (c) CI membersihkan resource ber-kualifier yang tidak punya versi dasar
   (density `-mdpi` dst. dikecualikan).

7. **`dark:` adalah parameter TIDAK VALID** untuk `flutter_native_splash` 2.4.x.
   Output CI: *"The parameter "dark" was found ... but is not a valid parameter"*.
   Perbaikan yang benar adalah menghapus `dark:`, bukan mengisinya — akar masalahnya
   resource yatim dari `build_assets.sh` (lihat poin 6).

8. **`mobile_scanner` 6.x dikompilasi dengan SDK 36**; `compileSdk 35` hanya
   menghasilkan peringatan. Dinaikkan ke **36** (compileSdk & targetSdk).

9. **NDK tidak cocok** (`configured NDK 23.1`, plugin minta `27.0.12077973`).
   NDK bersifat backward compatible → `patch_android.sh` menyetel **ndkVersion
   27.0.12077973** (dapat dikosongkan lewat env `NDK_VERSION=""`).

**HASIL AKHIR:** CI run `48263273340` **HIJAU** — `flutter analyze` lulus,
`flutter test` 7/7, `flutter build apk --release` sukses, artifact
**`MiyoChat-release.apk` (36.065.290 byte)** terunggah.

**Diuji lokal:**
- template `settings.gradle.kts` sungguhan → Kotlin `1.8.22 → 2.1.0`, AGP `8.7.0 → 8.7.3`;
- `gradle-wrapper.properties` → `gradle-8.3-all.zip → gradle-8.9-all.zip`;
- template `app/build.gradle.kts` & `app/build.gradle` → `compileSdk 35`, `targetSdk 35`,
  `applicationId` benar, dan **idempoten** (dijalankan 2× hasilnya sama).

## D26 — Workflow Build APK juga berjalan di Pull Request (tanpa signing)

**Masalah:** `build-apk.yml` hanya terpicu pada `push` ke `main`. Akibatnya PR tidak pernah
menjalankan gerbang kualitas, dan APK baru hanya muncul **setelah** merge.

**Keputusan:** tambah pemicu `pull_request` untuk `main`. Langkah yang membutuhkan secrets
keystore dan `android/` diberi kondisi:

```yaml
if: ${{ github.event_name != 'pull_request' && (github.event_name != 'workflow_dispatch' || inputs.build_apk) }}
```

Alasan: PR (terutama dari fork) tidak boleh memakai secrets keystore, dan QC tetap berjalan
(tes server, aset, `flutter analyze`, `flutter test`). Build APK penuh tetap eksklusif untuk
push ke `main` dan `workflow_dispatch`.

`workflow_dispatch` juga mendapat input `google_web_client_id` dan `build_apk` (boolean),
sehingga APK bisa dibangun ulang dengan Client ID berbeda tanpa mengubah Variables.

## D31 — Bukti CI: pipeline hijau penuh (dan apa yang MASIH belum diuji)

Run **`48266769449`** (branch `arena/66b00ab6-miyochat`) selesai **sukses** untuk
seluruh 23 langkah:

| Langkah | Hasil |
|---|---|
| Tes server (unit + integrasi, service container `mongo:7`) | ✅ **24/24**, 0 skip |
| Cek kontras 21 tema (WCAG AA) | ✅ |
| Build aset brand (SVG → PNG) | ✅ |
| Siapkan project Android + patch | ✅ |
| Ikon launcher & splash | ✅ (tanpa peringatan) |
| `flutter analyze` | ✅ |
| `flutter test` | ✅ **7/7** |
| `flutter build apk --release` | ✅ artifact **MiyoChat-release.apk 37.767.690 byte** |
| SHA-1/SHA-256 sertifikat APK | ✅ tercatat di `APK-FINGERPRINTS.txt` |

**Jujur soal yang BELUM terverifikasi:**

1. **APK saat ini ditandatangani debug**, bukan keystore rilis. Annotation CI:
   *"APK hanya untuk UJI (debug signing)"*. Sebabnya: secrets `KEYSTORE_BASE64`
   dkk. belum diisi (memang harus dibuat pengguna lewat `setup-keystore.yml`).
2. **`GOOGLE_WEB_CLIENT_ID` kosong** → Google Sign-In **tidak berfungsi** di APK ini
   (annotation CI memberi peringatan eksplisit).
3. **Google Sign-In, FCM push, scan QR kamera, dan E2EE antar perangkat** belum
   dijalankan di perangkat sungguhan. Runner CI hanya membuktikan *build*,
   bukan *perilaku runtime*.
4. `setup-keystore.yml` belum pernah dijalankan (butuh rahasia pengguna).

**Kesimpulan yang boleh diklaim:** kode server teruji (termasuk DB nyata), web
ter-build, aplikasi Flutter lolos analisis + tes + benar-benar menghasilkan APK.
**Tidak boleh diklaim:** "E2EE sudah terbukti jalan", "login Google sudah dicoba".

## D32 — `dark:` bukan parameter flutter_native_splash

Lihat D30 poin 7. Dicatat terpisah karena ini contoh **perbaikan yang salah**
(menambah `dark:` alih-alih membuang resource yatim) dan dibuktikan salah oleh
peringatan generator di CI, bukan oleh asumsi.

## D33 — Deploy Vercel: web + API satu domain, tanpa Environment Variable tambahan

**Masalah:** `docs/DEPLOYMENT.md` versi lama menyuruh menaruh web di Vercel dengan
`Root Directory: web` dan mengisi `NEXT_PUBLIC_API_URL` ke domain lain. Dua akibat:

1. API harus di-deploy terpisah (VPS) — pengguna harus punya dua layanan.
2. `config.ts` jatuh ke fallback `http://localhost:3000/api`. Di browser pengguna
   **localhost bukan server**, jadi aplikasi langsung rusak setelah deploy.

**Keputusan:** satu project Vercel dari **root repo**.

- `vercel.json`: build `web`, output `web/.next`, `/api/*` → `api/index.js`.
- `api/index.js`: Express yang sudah ada dipakai apa adanya, dengan **cache koneksi
  Mongoose** di scope modul (koneksi dibuka sekali per instance, bukan per request).
- `web/src/lib/config.ts`: fallback memakai **origin sendiri** (`location.origin`),
  bukan localhost. `NEXT_PUBLIC_API_URL` jadi opsional.
- `package.json` di root memuat dependensi server agar fungsi bisa di-resolve
  (versinya **disamakan** dengan `server/package.json`).

**Batasan yang didokumentasikan (bukan disembunyikan):**

| Batasan | Akibat |
|---|---|
| Vercel Functions tidak mendukung WebSocket | chat jalan via fallback REST; tidak realtime, tanpa indikator mengetik |
| Filesystem read-only | unggahan media tidak persisten → butuh object storage |
| Durasi fungsi 30 s | unggahan besar bisa terputus |

**Yang diuji lokal:** `api/index.js` diimpor → handler valid; tanpa DB → **503
`DB_UNAVAILABLE`** dengan pesan jelas (bukan crash); dengan `readyState` diset →
`GET /api/health` **200** `{"ok":true,...}`. `tsc --noEmit` + `next build` PASS.

**Yang TIDAK bisa diuji di sandbox:** `vercel build` — `api.vercel.com` diblokir
(`connection reset`). Karena itu konfigurasi diverifikasi secara statis
(lock file ada, script build ada, tujuan rewrite ada, fungsi sintaks valid).

## D34 — Repo privat: cara import ke Vercel yang benar

`docs/SETUP-CHECKLIST.md` langkah 7 masih menyuruh `Root Directory: web` — sudah
tidak berlaku sejak D33 (satu project dari root). Diperbaiki.

Tambahan yang harus dikatakan terus terang: **repo ini privat**, dan akun Vercel
Hobby hanya bisa meng-import repo publik. Jadi salah satu dari:

| Pilihan | Konsekuensi |
|---|---|
| Vercel Pro | repo tetap privat, import langsung |
| `vercel deploy` via CLI | repo tetap privat, tidak lewat Git integration |
| Repo dipublikkan | ⚠️ bertentangan dengan alasan keystore dibuat privat |

**Sikap proyek:** repo **tetap privat** (keputusan pengguna). Deploy Vercel
dilakukan lewat CLI atau akun Pro, bukan dengan membuka repo.
