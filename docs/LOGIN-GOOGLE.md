# Login Google gagal — `DEVELOPER_ERROR` (kode 10)

Gejala dari layar: `PlatformException(sign_in_failed, p1.b: 10, null, null)`

Angka **10** adalah `COMMON_STATUS_DEVELOPER_ERROR` dari Google Sign-In.
Artinya: **konfigurasi OAuth di Google Cloud tidak cocok dengan APK yang
berjalan.** Ini bukan bug logika login — kode login sudah benar.

---

## Nilai yang HARUS dipakai

Dua nilai ini yang dicocokkan Google. Ambil dari build terakhir, jangan ditebak:

| | Nilai |
|---|---|
| Package name | **`com.miyochat.app`** |
| SHA-1 | **`52:91:4B:E1:54:A4:F5:4D:62:55:48:58:EC:AF:BE:96:B4:56:A3:B6`** |

Package name bukan `com.miyochat.miyochat`. `flutter create` membuat yang
kedua, lalu `tools/patch_android.sh` **mengubahnya** menjadi
`com.miyochat.app` (baris 35, `APP_ID="com.miyochat.app"`).

Kalau di Google Cloud Anda mendaftarkan `com.miyochat.miyochat`, Google akan
menolak dengan kode 10 — persis gejala ini.

---

## Perbaikan, urut dari yang paling mungkin

### 1. OAuth client ID tipe **Android** belum ada / salah isi

`https://console.cloud.google.com/apis/credentials`

- **Create credentials** → **OAuth client ID** → tipe **Android**
- **Package name**: `com.miyochat.app`
- **SHA-1**: `52:91:4B:E1:54:A4:F5:4D:62:55:48:58:EC:AF:BE:96:B4:56:A3:B6`
- Simpan.

Tidak perlu menunggu — perubahan berlaku dalam hitungan detik sampai menit.

Kalau client ID Android **sudah ada**, periksa apakah package name-nya salah
(terutama `com.miyochat.miyochat`), lalu perbaiki.

### 2. `GOOGLE_WEB_CLIENT_ID` kosong atau salah tipe

APK memakai nilai ini sebagai `serverClientId`. Bila kosong, atau yang diisi
adalah client ID **Android** (bukan **Web**), Google menolak dengan kode 10
juga.

Yang benar: **OAuth client ID tipe Web application**.

Set di `https://github.com/HOOOOOOQ/MiyoChat/settings/secrets/actions`:

```
GOOGLE_WEB_CLIENT_ID = <angka>-<acak>.apps.googleusercontent.com
```

Juga butuh `GOOGLE_CLIENT_ID` (boleh nilai yang sama) untuk verifikasi di
server, kalau login lewat aplikasi ingin sampai ke API.

### 3. SHA-1 APK berbeda dari yang terdaftar

Terjadi bila `KEYSTORE_BASE64` berisi keystore berbeda dari yang dipakai
mendaftarkan SHA-1. Ringkasan build akan berbunyi:

```
## ⚠️ SHA-1 APK BERBEDA dari yang terdaftar
```

Kalau begitu, daftarkan **SHA-1 dari build yang sedang dipakai**, bukan
sebaliknya.

---

## Cara memastikan sudah benar

Setelah mengisi, **bangun ulang APK** (build baru akan mencantumkan
`Client ID Web ditanam: …` di ringkasan), lalu pasang dan coba lagi.

Tiga kemungkinan hasil:

| Hasil | Arti |
|---|---|
| Masuk berhasil | Selesai |
| Masih kode 10 | Ada satu dari tiga hal di atas yang belum cocok |
| Kode lain | Kode itu menyebut penyebabnya sendiri di layar |

---

## Yang saya perbaiki di aplikasi

Sebelumnya layar hanya menampilkan teks mentah `PlatformException(p1.b: 10)`.
Sekarang `GoogleSignInError` menerjemahkan setiap kode menjadi instruksi yang
bisa dikerjakan, dan menyebut package name + SHA-1 yang harus didaftarkan.

Diuji untuk 10 kombinasi kode/pesan, termasuk format persis dari screenshot:

| Masukan | Hasil |
|---|---|
| `sign_in_failed` + `p1.b: 10` | panduan package/SHA-1 |
| `sign_in_failed` + `p1.b: 12500` | pesan asli (kode lain) |
| `network_error` | "Tidak ada koneksi internet…" |
| kode tak dikenal | pesan asli |

Ringkasan build juga sekarang **memperingatkan lebih dulu** bila
`GOOGLE_WEB_CLIENT_ID` kosong — sebelum Anda menemukan kode 10 di perangkat.
