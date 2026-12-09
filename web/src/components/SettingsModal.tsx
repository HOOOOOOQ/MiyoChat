'use client';

import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useStore } from '../lib/store';
import { useTheme, THEMES, type ThemeId } from '../lib/theme';
import type { DeviceInfo } from '../lib/types';
import { Avatar, Toast, formatTime } from './ui';
import { CloseIcon, LaptopIcon, LockIcon, LogoutIcon, PaletteIcon, PhoneIcon, ShieldIcon } from './Icons';

// Pengaturan: profil, tema (21), perangkat tertaut, dan logout.

export function SettingsModal({ onClose }: { onClose: () => void }) {
  const { state, loadDevices, revokeDevice, signOut } = useStore();
  const { theme, setTheme } = useTheme();
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [loadingDevices, setLoadingDevices] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState(state.user?.displayName || '');
  const [about, setAbout] = useState(state.user?.about || '');
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        setDevices(await loadDevices());
      } catch (error: any) {
        setToast(error.message);
      } finally {
        setLoadingDevices(false);
      }
    })();
  }, [loadDevices]);

  async function saveProfile() {
    setSavingProfile(true);
    try {
      await api('/me', { method: 'PATCH', body: { displayName, about } });
      setToast('Profil disimpan');
    } catch (error: any) {
      setToast(error.message);
    } finally {
      setSavingProfile(false);
    }
  }

  async function removeDevice(device: DeviceInfo) {
    if (!window.confirm(`Cabut akses "${device.label}"? Perangkat itu harus menautkan ulang.`)) return;
    try {
      await revokeDevice(device.id);
      setDevices((list) => list.map((d) => (d.id === device.id ? { ...d, revokedAt: new Date().toISOString() } : d)));
      setToast('Perangkat dicabut');
    } catch (error: any) {
      setToast(error.message);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div className="modal" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-label="Pengaturan">
        <div className="modal-header">
          <h2 className="modal-title">Pengaturan</h2>
          <button className="icon-btn" style={{ marginLeft: 'auto' }} onClick={onClose} aria-label="Tutup" type="button">
            <CloseIcon />
          </button>
        </div>

        <div className="profile-row">
          <Avatar peer={state.user ? { ...state.user, id: state.user.id } : null} size="lg" />
          <div>
            <div style={{ fontWeight: 750, fontSize: 17 }}>{state.user?.displayName}</div>
            <div className="muted small">@{state.user?.username || 'belum diatur'}</div>
            <div className="small" style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 4, color: 'var(--accent)' }}>
              <ShieldIcon size={14} /> Kunci E2EE tersimpan di perangkat ini
            </div>
          </div>
        </div>

        <h3 className="section-title">Profil</h3>
        <label className="small muted">Nama tampilan</label>
        <input
          className="search-box"
          style={{ width: '100%', marginTop: 4 }}
          value={displayName}
          maxLength={80}
          onChange={(event) => setDisplayName(event.target.value)}
          aria-label="Nama tampilan"
        />
        <label className="small muted" style={{ display: 'block', marginTop: 10 }}>
          Tentang
        </label>
        <input
          className="search-box"
          style={{ width: '100%', marginTop: 4 }}
          value={about}
          maxLength={200}
          onChange={(event) => setAbout(event.target.value)}
          aria-label="Tentang"
        />
        <button className="btn" style={{ marginTop: 12 }} onClick={saveProfile} disabled={savingProfile} type="button">
          {savingProfile ? 'Menyimpan…' : 'Simpan profil'}
        </button>

        <h3 className="section-title">
          <PaletteIcon size={13} /> Tema ({THEMES.length})
        </h3>
        <div className="theme-grid">
          {THEMES.map((item) => (
            <button
              key={item.id}
              className={`theme-card ${theme === item.id ? 'selected' : ''}`}
              onClick={() => setTheme(item.id as ThemeId)}
              type="button"
              aria-pressed={theme === item.id}
            >
              <span
                className="theme-swatch"
                style={{ background: `linear-gradient(135deg, ${item.swatch[0]} 0%, ${item.swatch[1]} 100%)` }}
              />
              <span className="theme-name">{item.name}</span>
              <span className="small muted" style={{ display: 'block', fontSize: 10.5 }}>
                {item.mode === 'dark' ? 'gelap' : 'terang'}
              </span>
            </button>
          ))}
        </div>

        <h3 className="section-title">
          <LaptopIcon size={13} /> Perangkat tertaut
        </h3>
        {loadingDevices ? <div className="small muted">Memuat perangkat…</div> : null}
        {devices.map((device) => (
          <div key={device.id} className={`device-row ${device.revokedAt ? 'revoked' : ''}`}>
            <span className="icon-btn" style={{ cursor: 'default' }}>
              {device.platform === 'web' ? <LaptopIcon /> : <PhoneIcon />}
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 650, fontSize: 13.5 }}>
                {device.label}{' '}
                {device.current ? <span className="badge">ini</span> : null}
                {device.revokedAt ? <span className="badge muted-badge">dicabut</span> : null}
              </div>
              <div className="small muted">
                {device.platform} · terakhir aktif {formatTime(device.lastSeenAt)} ·{' '}
                {device.hasE2eeKey ? (
                  <span style={{ color: 'var(--accent)' }}>
                    <LockIcon size={11} /> E2EE siap
                  </span>
                ) : (
                  'belum punya kunci'
                )}
              </div>
            </div>
            {!device.revokedAt && !device.current ? (
              <button className="btn ghost small" onClick={() => removeDevice(device)} type="button">
                Cabut
              </button>
            ) : null}
          </div>
        ))}

        <h3 className="section-title">Sesi</h3>
        <button
          className="btn ghost"
          style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}
          onClick={async () => {
            if (window.confirm('Keluar dari perangkat ini? Kunci E2EE tetap tersimpan sampai data browser dibersihkan.')) {
              await signOut();
            }
          }}
          type="button"
        >
          <LogoutIcon size={17} /> Keluar
        </button>
        <p className="small muted" style={{ marginTop: 10, lineHeight: 1.6 }}>
          Perangkat yang dicabut tidak bisa lagi mengirim/menerima pesan baru, tetapi pesan lama yang sudah
          tersimpan di perangkat itu tetap ada. Kunci E2EE dihapus hanya bila Anda membersihkan data browser.
        </p>

        <Toast message={toast} onDone={() => setToast(null)} />
      </div>
    </div>
  );
}
