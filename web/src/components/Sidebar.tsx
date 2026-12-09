'use client';

import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useStore } from '../lib/store';
import type { Peer } from '../lib/types';
import { Avatar, formatTime, useDebounced } from './ui';
import { ChatIcon, SearchIcon, SettingsIcon, PlusIcon, LockIcon, CheckIcon } from './Icons';

// Sidebar: brand header, pencarian username, dan daftar percakapan.

export function Sidebar({
  onOpenSettings,
  onNewChat
}: {
  onOpenSettings: () => void;
  onNewChat: () => void;
}) {
  const { state, openConversation, startChatWith, dismissError } = useStore();
  const [query, setQuery] = useState('');
  const debounced = useDebounced(query, 320);
  const [results, setResults] = useState<Peer[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  // Pencarian username: hanya dijalankan bila >= 2 karakter.
  async function runSearch(value: string) {
    setSearchError(null);
    if (value.trim().length < 2) {
      setResults([]);
      return;
    }
    setSearching(true);
    try {
      const data = await api<{ users: Peer[] }>(`/users/search?q=${encodeURIComponent(value.trim())}`);
      setResults(data.users);
    } catch (error: any) {
      setSearchError(error.message);
    } finally {
      setSearching(false);
    }
  }

  // Debounce: pencarian dijalankan setelah pengguna berhenti mengetik.
  useEffect(() => {
    void runSearch(debounced);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);

  async function openWith(username: string) {
    try {
      const conversation = await startChatWith(username);
      setQuery('');
      setResults([]);
      await openConversation(conversation.id);
    } catch (error: any) {
      setSearchError(error.message);
    }
  }

  const statusLabel =
    state.realtime === 'open'
      ? 'Terhubung'
      : state.realtime === 'reconnecting'
        ? 'Menyambung ulang…'
        : state.realtime === 'closed'
          ? 'Terputus'
          : 'Menghubungkan…';

  return (
    <aside className="sidebar">
      <header className="brand-header">
        {/* Logo brand juga dipakai di favicon & OG image */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icon-192.png" alt="MiyoChat" className="brand-logo" width={36} height={36} />
        <div>
          <div className="brand-title">MiyoChat</div>
          <div className="small muted" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <span className={`status-dot ${state.realtime}`} /> {statusLabel}
          </div>
        </div>
        <div className="header-actions">
          <button className="icon-btn" onClick={onNewChat} title="Chat baru" aria-label="Chat baru" type="button">
            <PlusIcon />
          </button>
          <button className="icon-btn" onClick={onOpenSettings} title="Pengaturan" aria-label="Pengaturan" type="button">
            <SettingsIcon />
          </button>
        </div>
      </header>

      <div className="search-wrap">
        <label className="search-box">
          <SearchIcon size={17} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Cari username…"
            aria-label="Cari username"
            autoComplete="off"
          />
        </label>
      </div>

      {query.trim().length >= 2 ? (
        <div className="search-results">
          {searching ? <div className="search-empty">Mencari…</div> : null}
          {searchError ? <div className="search-empty error-text">{searchError}</div> : null}
          {!searching && !searchError && results.length === 0 ? (
            <div className="search-empty">Tidak ada pengguna dengan username itu.</div>
          ) : null}
          {results.map((user) => (
            <button key={user.id} className="search-result" onClick={() => openWith(user.username!)} type="button">
              <Avatar peer={user} size="sm" />
              <span>
                <strong>@{user.username}</strong>
                <br />
                <span className="small muted">{user.displayName}</span>
              </span>
            </button>
          ))}
        </div>
      ) : null}

      <div className="conversation-list">
        {state.conversations.length === 0 ? (
          <div className="empty-state">
            <ChatIcon size={30} />
            <p>Belum ada percakapan.</p>
            <p>Cari username di atas atau tekan tombol + untuk mulai chat.</p>
          </div>
        ) : null}

        {state.conversations.map((conversation) => {
          const peer = conversation.peer;
          const last = conversation.lastMessage;
          const typingUntil = state.typing[conversation.id] || 0;
          const isTyping = typingUntil > Date.now();
          return (
            <button
              key={conversation.id}
              className={`conversation-item ${state.activeId === conversation.id ? 'active' : ''}`}
              onClick={() => openConversation(conversation.id)}
              type="button"
            >
              <Avatar peer={peer} online={peer ? state.presence[peer.id] : false} />
              <div className="conv-body">
                <div className="conv-top">
                  <span className="conv-name">{peer?.displayName || peer?.username || 'Percakapan'}</span>
                  <span className="conv-time">{formatTime(last?.createdAt || conversation.lastMessageAt)}</span>
                </div>
                <div className="conv-bottom">
                  <span className="conv-preview">
                    {isTyping ? (
                      <em>sedang mengetik…</em>
                    ) : last?.senderId === state.user?.id ? (
                      <span style={{ display: 'inline-flex', color: 'var(--accent)' }} title="Pesan Anda">
                        <CheckIcon size={13} />
                      </span>
                    ) : null}
                    {last?.hint === 'media' ? '📎 Media' : last?.text || 'Belum ada pesan'}
                  </span>
                  {conversation.unreadCount > 0 ? (
                    <span className="unread-badge">{conversation.unreadCount > 99 ? '99+' : conversation.unreadCount}</span>
                  ) : null}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      <div style={{ padding: '10px 16px calc(12px + env(safe-area-inset-bottom))', borderTop: '1px solid var(--border)' }}>
        <div className="small muted" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <LockIcon size={14} /> E2EE aktif — kunci hanya di perangkat ini
        </div>
        {state.error ? (
          <button
            className="small error-text"
            onClick={dismissError}
            style={{ background: 'none', border: 0, padding: 0, marginTop: 6, cursor: 'pointer' }}
            type="button"
          >
            {state.error} (tutup)
          </button>
        ) : null}
      </div>
    </aside>
  );
}
