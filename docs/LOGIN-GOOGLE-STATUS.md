# Login Google — keadaan sebenarnya dan apa yang tersisa

Ditulis 2026-12-08, setelah APK melaporkan konfigurasinya sendiri dari HP.

## Yang sudah terbukti cocok

Data langsung dari APK yang berjalan (screenshot 16:28):

```
Package name : com.miyochat.app          ✅ sama dengan APP_ID
Client ID Web: 133403461369-6i2bi1elk…   ✅ tertanam
Nomor proyek : 133403461369              ✅ punya client Android
SHA-1 APK    : 52:91:4B:…:A3:B6          ✅ terdaftar di client itu
```

Empat syarat yang **bisa** diperiksa semuanya terpenuhi. Ini membatalkan
empat teori saya sebelumnya:

| Teori | Status |
|---|---|
| APK lama dengan client ID berbeda | **salah** — APK melaporkan `133403461369` |
| Client Android belum dibuat | **salah** — sudah ada, package + SHA-1 cocok |
| SHA-1 salah (debug key) | **salah** — cocok di 4 sumber |
| `vars` vs `secrets` mengirim kosong | **salah** — client ID terisi |

## Yang tersisa, dan mengapa saya tidak bisa memastikannya

Tiga kemungkinan ini ada di **luar jangkauan** repo dan luar jangkauan
observasi saya. Tidak satu pun bisa dibuktikan atau disangkal tanpa melihat
konsol atau logcat perangkat.

### 1. OAuth consent screen di project `133403461369` belum diisi

Google menolak login bila layar persetujuan belum dikonfigurasi. Ini muncul
sebagai `DEVELOPER_ERROR` juga — sama persis.

Periksa: **Google Cloud Console → project `133403461369` → APIs & Services →
OAuth consent screen**. Harus ada: User type, email dukungan, dan nama aplikasi.
Bila masih "not configured", isi dulu.

### 2. Client yang dipakai ternyata tipe Web

Google Sign-In Android **mencari** client bertipe Android. Bila client yang
dibuat ternyata bertipe Web (mudah terjadi — pilihannya berdampingan), maka
Google tidak menemukan client Android mana pun, dan membalas 10.

Periksa: **Credentials → client `miyochat apk` → Type harus `Android`**,
bukan `Web application`. Screenshot Anda menunjukkan tipe Android, tetapi
tidak ada salahnya dipastikan sekali lagi pada client yang benar.

### 3. Cache Google Play Services di perangkat

Google Play Services menyimpan konfigurasi client. Setelah mengubah apa pun di
Cloud, cache ini bisa bertahan berjam-jam.

Perbaikan: **Settings → Apps → Google Play Services → Storage → Clear cache**.
Bukan "Clear data" — itu menghapus akun dari perangkat.

## Yang berubah di APK sekarang

Aplikasi melaporkan konfigurasinya **sendiri**, bukan dari berkas build:

- Package name
- Nomor proyek
- **SHA-1 sertifikat** (kini ditanamkan lewat `--dart-define=CERT_SHA1`)
- Client ID lengkap, bisa disalin

Pesan galatnya dibatasi tingginya dan bisa digulir, sehingga tidak lagi
mendorong tombol keluar layar seperti pada screenshot terakhir.

## Batas kejujuran

Saya tidak bisa menyelesaikan masalah ini dari sisi kode, karena kode bukan
penyebabnya. Empat syarat di aplikasi sudah benar; sisanya konfigurasi Cloud
dan keadaan perangkat yang tidak bisa saya lihat.

Yang bisa saya lakukan berikutnya, dan hanya bila Anda memberi bahan:

| Bahan dari Anda | Yang bisa saya lakukan |
|---|---|
| Screenshot OAuth consent screen | Pastikan apakah ia penyebabnya |
| `adb logcat` saat login | Baca pesan asli Google, bukan yang diterjemahkan app |
| Screenshot tipe client `miyochat apk` | Pastikan tipenya Android |

Tanpa salah satu dari itu, saran berikutnya hanya akan menjadi tebakan
kesembilan — dan delapan tebakan sebelumnya semuanya salah.
