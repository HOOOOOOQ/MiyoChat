'use client';

import { useState } from 'react';
import { StoreProvider, useStore } from '../../lib/store';
import { ThemeProvider } from '../../lib/theme';
import { Sidebar } from '../../components/Sidebar';
import { ChatPane } from '../../components/ChatPane';
import { SettingsModal } from '../../components/SettingsModal';
import { PairingScreen } from '../../components/PairingScreen';
import { ChatIcon } from '../../components/Icons';

// Halaman messenger: memilih tampilan berdasarkan fase sesi.

export default function Page() {
  return (
    <ThemeProvider>
      <StoreProvider>
        <MessengerShell />
      </StoreProvider>
    </ThemeProvider>
  );
}

function MessengerShell() {
  const { state, setActiveId } = useStore();
  const [settingsOpen, setSettingsOpen] = useState(false);

  if (state.phase === 'booting') {
    return (
      <main className="auth-shell">
        <div className="auth-card">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="MiyoChat" className="auth-logo" width={96} height={96} />
          <h1 className="auth-title">MiyoChat</h1>
          <div className="pair-progress">
            <span style={{ width: '45%' }} />
          </div>
          <p className="muted small">{state.bootMessage}</p>
        </div>
      </main>
    );
  }

  if (state.phase === 'pairing') {
    return <PairingScreen message={state.bootMessage === 'Sesi berakhir' ? undefined : state.bootMessage} />;
  }

  if (state.phase === 'error') {
    return (
      <main className="auth-shell">
        <div className="auth-card">
          <h1 className="auth-title">Terjadi kesalahan</h1>
          <p className="error-text">{state.bootMessage}</p>
          <p className="small muted">
            Periksa koneksi ke API (<code>NEXT_PUBLIC_API_URL</code>) lalu muat ulang.
          </p>
          <button className="btn" onClick={() => window.location.reload()} type="button">
            Muat ulang
          </button>
        </div>
      </main>
    );
  }

  return (
    <>
      <div className={`app-shell ${state.activeId ? 'chat-open' : ''}`}>
        <Sidebar
          onOpenSettings={() => setSettingsOpen(true)}
          onNewChat={() => {
            // Fokus ke kotak pencarian: chat baru selalu dimulai dari username.
            const input = document.querySelector<HTMLInputElement>('input[aria-label="Cari username"]');
            input?.focus();
          }}
        />
        <ChatPane onBack={() => setActiveId(null)} />
        {settingsOpen ? <SettingsModal onClose={() => setSettingsOpen(false)} /> : null}
      </div>
      {/* Tombol pengaturan mengambang untuk layar kecil saat chat terbuka. */}
      <button
        className="icon-btn settings-fab"
        onClick={() => setSettingsOpen(true)}
        aria-label="Pengaturan"
        type="button"
      >
        <ChatIcon />
      </button>
    </>
  );
}
