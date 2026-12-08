'use client';
import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { api } from '../lib/api';

export default function Home() {
  const [token,setToken] = useState('');
  const [status,setStatus] = useState('Membuat QR...');
  const [access,setAccess] = useState('');
  const [error,setError] = useState('');
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setInterval>;
    (async () => {
      try {
        const pair = await api('/devices/pairing', { method:'POST', body:JSON.stringify({}) });
        if (!active) return;
        setToken(pair.token); setStatus('Buka MiyoChat di HP, pilih Perangkat Tertaut, lalu scan QR.');
        timer = setInterval(async () => {
          try {
            const result = await api(`/devices/pairing/${encodeURIComponent(pair.token)}`);
            if (result.status === 'approved' && result.browserToken) {
              setAccess(result.browserToken); setStatus('Perangkat berhasil ditautkan.');
              clearInterval(timer);
            } else if (['expired','rejected'].includes(result.status)) {
              setStatus('QR kedaluwarsa. Muat ulang halaman untuk membuat QR baru.');
              clearInterval(timer);
            }
          } catch (e:any) { setError(e.message); }
        }, 1800);
      } catch(e:any) { setError(e.message); setStatus('Tidak dapat membuat QR.'); }
    })();
    return () => { active = false; if (timer) clearInterval(timer); };
  },[]);
  useEffect(() => {
    if (!access) return;
    localStorage.setItem('miyochat_device_token', access);
    const wsUrl = process.env.NEXT_PUBLIC_WS_URL;
    const ws = new WebSocket(`${wsUrl}?auth=${encodeURIComponent(access)}`);
    ws.onmessage = ev => {
      const packet = JSON.parse(ev.data);
      if (packet.event === 'connected') setStatus('Terhubung ke MiyoChat.');
    };
    return () => ws.close();
  },[access]);
  return <main className="shell">
    <h1>MiyoChat Web</h1>
    <p className="muted">Tautkan browser ke akun MiyoChat menggunakan aplikasi Android.</p>
    {token && !access && <div className="qr"><QRCodeSVG value={`miyochat://link?token=${token}`} size={230} level="M"/></div>}
    <p>{status}</p>{error && <p className="error">{error}</p>}
    {access && <p className="muted">Sesi perangkat tersimpan di browser ini. UI percakapan dapat dikembangkan pada tahap berikutnya.</p>}
  </main>;
}
