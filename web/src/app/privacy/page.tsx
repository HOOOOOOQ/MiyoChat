import Link from 'next/link';

// Halaman privasi ringkas — menjelaskan data apa yang disimpan server
// (shadow dari E2EE) secara jujur, bukan klaim pemasaran.

export const metadata = {
  title: 'Privasi & Batasan E2EE',
  description: 'Apa yang MiyoChat simpan, apa yang tidak, dan batasan enkripsinya.'
};

export default function PrivacyPage() {
  return (
    <main className="landing" style={{ maxWidth: 760 }}>
      <Link href="/" className="small muted">
        ← Kembali
      </Link>
      <h1 style={{ marginTop: 18 }}>Privasi & Batasan E2EE</h1>
      <p className="muted">
        Halaman ini merangkum <code>docs/E2EE.md</code>. Ringkasnya: isi pesan dan file terenkripsi di
        perangkat; server hanya menyimpan ciphertext dan metadata yang diperlukan untuk mengantar pesan.
      </p>

      <h2>Yang disimpan server</h2>
      <ul>
        <li>Ciphertext AES-256-GCM per perangkat penerima + nonce (tidak bisa dibuka tanpa kunci privat).</li>
        <li>Metadata: pengirim, penerima, waktu, status kirim/baca, kunci publik perangkat.</li>
        <li>Akun Google: sub, email, nama, foto (untuk login).</li>
        <li>Token FCM perangkat untuk notifikasi, isi notifikasi selalu generik.</li>
      </ul>

      <h2>Yang tidak pernah dikirim ke server</h2>
      <ul>
        <li>Kunci privat ECDH/X25519 — disimpan non-extractable di IndexedDB (web) atau Keychain/Keystore (Android).</li>
        <li>Isi pesan plaintext dan kunci file.</li>
        <li>Password — tidak ada password; autentikasi lewat Google ID token.</li>
      </ul>

      <h2>Batasan jujur</h2>
      <ul>
        <li>Tidak ada verifikasi identitas kunci antar pengguna (model TOFU) — belum ada safety number.</li>
        <li>Metadata tidak dirahasiakan dari operator server.</li>
        <li>Web: keamanan bergantung pada HTTPS dan integritas JS yang disajikan; XSS di origin ini berbahaya.</li>
        <li>Perangkat yang dicabut tetap memegang pesan lama yang sudah tersimpan.</li>
        <li>Tidak ada panggilan suara/video.</li>
      </ul>

      <p className="footer-note">
        <Link href="/app">Buka messenger</Link> · <Link href="/">Beranda</Link>
      </p>
    </main>
  );
}
