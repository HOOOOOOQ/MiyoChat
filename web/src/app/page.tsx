import Link from 'next/link';
import { ChatIcon, LockIcon, PaletteIcon, QrIcon, ShieldIcon, PhoneIcon, LaptopIcon } from '../components/Icons';

// Landing page publik: banner brand, fitur, dan pintu masuk aplikasi web.
// Banner yang sama dipakai di README dan OG image.

export default function LandingPage() {
  return (
    <main className="landing">
      <div className="landing-hero">
        {/* Banner feature graphic hasil tools/build_assets.sh */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/og-banner.png" alt="MiyoChat — Chat, simply. End-to-end encrypted." className="landing-banner" width={1200} height={630} />
        <h1 style={{ fontSize: 'clamp(28px, 5vw, 44px)', margin: '0 0 10px', letterSpacing: '-1px' }}>
          Chat, simply. <span style={{ color: 'var(--accent)' }}>End-to-end.</span>
        </h1>
        <p className="muted" style={{ maxWidth: 620, margin: '0 auto 22px', fontSize: 16, lineHeight: 1.6 }}>
          Messenger ringan dengan enkripsi per perangkat, 21 tema anime-glass, dan aplikasi Android Flutter.
          Tautkan browser lewat QR — tanpa password, tanpa kompromi.
        </p>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
          <Link href="/app" className="btn" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <QrIcon size={18} /> Buka Web Messenger
          </Link>
          <a
            href="https://github.com/HOOOOOOQ/MiyoChat"
            className="btn secondary"
            style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 8 }}
            rel="noreferrer noopener"
            target="_blank"
          >
            <ChatIcon size={18} /> Lihat kode
          </a>
        </div>
      </div>

      <div className="feature-grid">
        <div className="feature-card">
          <ShieldIcon size={22} />
          <h3>E2EE per perangkat</h3>
          <p>
            Kunci X25519/P-256 hanya hidup di perangkat. Server menyimpan ciphertext AES-256-GCM dan tidak
            pernah bisa membaca pesan Anda.
          </p>
        </div>
        <div className="feature-card">
          <QrIcon size={22} />
          <h3>Tautkan lewat QR</h3>
          <p>
            Scan dari Android, setujui label perangkat, dan browser langsung masuk. Token polling terpisah
            membuat QR tidak bisa dipantau orang lain.
          </p>
        </div>
        <div className="feature-card">
          <PaletteIcon size={22} />
          <h3>21 tema nyata</h3>
          <p>
            Liquid Glass sampai Pixel Art — palet, radius, gaya bubble, dan efek blur yang sama persis di web
            dan Android. Kontras teks dijaga.
          </p>
        </div>
        <div className="feature-card">
          <PhoneIcon size={22} />
          <h3>Android ringan</h3>
          <p>
            Flutter, auto-login dengan secure storage, auto-refresh token, status kirim/baca, dan unduh file
            terenkripsi.
          </p>
        </div>
        <div className="feature-card">
          <LaptopIcon size={22} />
          <h3>Web tanpa instal</h3>
          <p>Next.js di Vercel. Sesi perangkat, reconnect WebSocket dengan backoff, dan lampiran terenkripsi.</p>
        </div>
        <div className="feature-card">
          <LockIcon size={22} />
          <h3>Jujur soal batasan</h3>
          <p>
            Tanpa panggilan suara/video. Tanpa verifikasi kunci antar pengguna (TOFU). Baca docs/E2EE.md untuk
            daftar lengkap batasan.
          </p>
        </div>
      </div>

      <p className="footer-note">
        MiyoChat · Chat, simply. · <Link href="/app">Masuk ke messenger</Link> · <Link href="/privacy">Privasi</Link>
      </p>
    </main>
  );
}
