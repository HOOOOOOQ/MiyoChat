'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { api } from '../lib/api';
import { appConfig } from '../lib/config';
import { writeSession } from '../lib/session';
import { QrIcon, ShieldIcon, PhoneIcon, LaptopIcon, ClockIcon, LockIcon } from './Icons';

// ---------------------------------------------------------------------------
// Halaman tautkan perangkat. Alur:
//  1. POST /devices/pairing → { token, pollSecret, qrPayload, expiresAt }
//  2. Tampilkan QR (isi = miyochat://link?token=...)
//  3. Poll GET /devices/pairing/:token?secret=... sampai approved/expired
//  4. Simpan token perangkat lalu muat ulang aplikasi (StoreProvider boot)
// ---------------------------------------------------------------------------

type PairData = { token: string; pollSecret: string; qrPayload: string; expiresAt: string; intervalMs: number };

export function PairingScreen({ message }: { message?: string }) {
  const [pair, setPair] = useState<PairData | null>(null);
  const [status, setStatus] = useState<'loading' | 'waiting' | 'approved' | 'expired' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [remaining, setRemaining] = useState(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const clockRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const createPairing = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await api<PairData>('/devices/pairing', {
        method: 'POST',
        body: {},
        auth: false,
        retryOn401: false
      });
      setPair(data);
      setStatus('waiting');
      const expires = new Date(data.expiresAt).getTime();
      setRemaining(Math.max(0, Math.round((expires - Date.now()) / 1000)));
    } catch (e: any) {
      setError(e.message);
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    createPairing();
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (clockRef.current) clearInterval(clockRef.current);
    };
  }, [createPairing]);

  // Polling status. QR hanya bisa dipantau oleh browser yang punya pollSecret.
  useEffect(() => {
    if (!pair || status !== 'waiting') return;
    const interval = setInterval(async () => {
      try {
        const result = await api<{ status: string; browserToken?: string; device?: { label: string } }>(
          `/devices/pairing/${pair.token}?secret=${encodeURIComponent(pair.pollSecret)}`,
          { auth: false, retryOn401: false }
        );
        if (result.status === 'approved' && result.browserToken) {
          // Simpan token perangkat, lalu boot ulang aplikasi.
          writeSession({ accessToken: result.browserToken });
          setStatus('approved');
          setPair(null);
          setTimeout(() => window.location.replace('/app'), 700);
        } else if (['expired', 'rejected', 'consumed'].includes(result.status)) {
          setStatus('expired');
        }
      } catch (e: any) {
        setError(e.message);
      }
    }, pair.intervalMs || 1800);
    timerRef.current = interval;
    return () => clearInterval(interval);
  }, [pair, status]);

  // Hitung mundur masa berlaku QR.
  useEffect(() => {
    if (status !== 'waiting') return;
    clockRef.current = setInterval(() => {
      setRemaining((value) => {
        if (value <= 1) {
          setStatus('expired');
          return 0;
        }
        return value - 1;
      });
    }, 1000);
    return () => {
      if (clockRef.current) clearInterval(clockRef.current);
    };
  }, [status]);

  // Total masa berlaku QR (detik) dihitung dari respons server.
  const totalRef = useRef(120);
  useEffect(() => {
    if (pair) {
      const total = Math.round((new Date(pair.expiresAt).getTime() - Date.now()) / 1000);
      totalRef.current = Math.max(30, total);
    }
  }, [pair]);
  const progress = pair ? Math.max(0, Math.min(100, (remaining / totalRef.current) * 100)) : 0;

  return (
    <main className="auth-shell">
      <div className="auth-card">
        {/* Logo brand di layar masuk/tautkan */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="MiyoChat" className="auth-logo" width={96} height={96} />
        <h1 className="auth-title">MiyoChat</h1>
        <p className="muted small" style={{ marginTop: 0 }}>
          Chat, simply. End-to-end encrypted.
        </p>

        {status === 'loading' ? (
          <div className="empty-state">
            <ClockIcon size={26} className="spin" />
            <p>Membuat QR pairing…</p>
          </div>
        ) : null}

        {status === 'error' ? (
          <div>
            <p className="error-text">{error || 'Gagal membuat QR.'}</p>
            <button className="btn" onClick={createPairing} type="button">
              Coba lagi
            </button>
          </div>
        ) : null}

        {status === 'waiting' && pair ? (
          <>
            <div className="qr-frame">
              <QRCodeSVG value={pair.qrPayload} size={214} level="M" includeMargin={false} />
            </div>
            <div className="pair-progress">
              <span style={{ width: `${Math.max(4, progress)}%` }} />
            </div>
            <p className="small muted" style={{ marginTop: 4 }}>
              <ClockIcon size={12} /> Berlaku {remaining} detik · diperbarui otomatis bila habis
            </p>

            <ol className="steps">
              <li>
                <strong style={{ color: 'var(--text)' }}>
                  <PhoneIcon size={13} /> Buka aplikasi MiyoChat di Android
                </strong>
              </li>
              <li>Pengaturan → Perangkat tertaut → Tautkan perangkat</li>
              <li>Pindai QR ini dan periksa label perangkat</li>
              <li>Setujui — browser langsung masuk otomatis</li>
            </ol>

            <p className="small muted" style={{ marginTop: 16, lineHeight: 1.6 }}>
              <QrIcon size={13} /> QR hanya berisi token sekali pakai. Jangan bagikan tangkapan layar ini —
              siapa pun yang menautkan duluan akan menjadi perangkat Anda.
            </p>
          </>
        ) : null}

        {status === 'expired' ? (
          <div>
            <p className="muted">QR kedaluwarsa atau sudah dipakai.</p>
            <button className="btn" onClick={createPairing} type="button">
              Buat QR baru
            </button>
          </div>
        ) : null}

        {status === 'approved' ? (
          <div className="empty-state">
            <ShieldIcon size={30} />
            <p style={{ color: 'var(--text)', fontWeight: 700 }}>Perangkat berhasil ditautkan!</p>
            <p>Membuka aplikasi…</p>
          </div>
        ) : null}

        {message ? <p className="small error-text">{message}</p> : null}

        <div className="footer-note" style={{ marginTop: 24 }}>
          <LockIcon size={12} /> Tidak ada password. Autentikasi memakai Google di aplikasi Android.{' '}
          <a href="/" style={{ textDecoration: 'underline' }}>
            Kembali
          </a>
        </div>
      </div>
    </main>
  );
}
