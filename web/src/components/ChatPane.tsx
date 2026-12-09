'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import type { Conversation, Message } from '../lib/types';
import { Avatar, AutoTextarea, formatDateLabel, Toast } from './ui';
import { MessageBubble } from './MessageBubble';
import { BackIcon, ImageIcon, LockIcon, PaperclipIcon, SendIcon } from './Icons';

// Ruang chat: pesan, pemisah tanggal, indikator mengetik, komposer, lampiran.

export function ChatPane({ onBack }: { onBack: () => void }) {
  const { state, openConversation, sendText, sendFile, loadOlder, retryMessage, setTyping, markRead } = useStore();
  const conversation: Conversation | undefined = state.conversations.find((c) => c.id === state.activeId);
  const messages = state.activeId ? state.messages[state.activeId] || [] : [];
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const imageRef = useRef<HTMLInputElement>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingSent = useRef(0);

  // Auto-scroll setiap ada pesan baru / ganti percakapan.
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, state.activeId]);

  // Fokus otomatis saat percakapan aktif berubah.
  useEffect(() => {
    if (state.activeId) markRead(state.activeId, state.messages[state.activeId]?.at(-1)?.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.activeId]);

  const typingActive = conversation ? (state.typing[conversation.id] || 0) > Date.now() : false;
  const peerOnline = conversation?.peer ? state.presence[conversation.peer.id] : false;

  const grouped = useMemo(() => groupByDate(messages), [messages]);

  function onDraftChange(value: string) {
    setDraft(value);
    if (!state.activeId) return;
    const now = Date.now();
    // Kirim typing:start maksimal sekali per 2,5 detik.
    if (now - lastTypingSent.current > 2500) {
      lastTypingSent.current = now;
      setTyping(state.activeId, true);
    }
    if (typingTimer.current) clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => {
      if (state.activeId) setTyping(state.activeId, false);
    }, 2500);
  }

  async function submit() {
    if (!state.activeId || !draft.trim() || sending) return;
    setSending(true);
    const text = draft;
    setDraft('');
    try {
      await sendText(state.activeId, text);
      setTyping(state.activeId, false);
    } catch (error: any) {
      setToast(error.message);
      setDraft(text);
    } finally {
      setSending(false);
    }
  }

  async function attach(file: File | null) {
    if (!file || !state.activeId) return;
    setSending(true);
    try {
      await sendFile(state.activeId, file);
    } catch (error: any) {
      setToast(error.message);
    } finally {
      setSending(false);
      if (fileRef.current) fileRef.current.value = '';
      if (imageRef.current) imageRef.current.value = '';
    }
  }

  if (!conversation) {
    return (
      <section className="chat-pane">
        <div className="empty-state" style={{ margin: 'auto' }}>
          {/* Logo brand di header/landing */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="" width={72} height={72} style={{ borderRadius: 20, opacity: 0.9 }} />
          <h3 style={{ margin: '14px 0 6px', color: 'var(--text)' }}>Pilih percakapan</h3>
          <p>
            Tautkan perangkat lewat QR dari aplikasi Android, atau cari username untuk memulai chat baru.
          </p>
          <p className="small">
            <LockIcon size={13} /> Semua pesan terenkripsi end-to-end.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="chat-pane">
      <header className="chat-header">
        <button className="icon-btn back-btn" onClick={onBack} aria-label="Kembali" type="button">
          <BackIcon />
        </button>
        <Avatar peer={conversation.peer} size="sm" online={peerOnline} />
        <div style={{ minWidth: 0 }}>
          <div className="name">{conversation.peer?.displayName || conversation.peer?.username}</div>
          <div className="sub">
            {typingActive ? (
              <span style={{ color: 'var(--accent)' }}>sedang mengetik…</span>
            ) : peerOnline ? (
              'online'
            ) : (
              <>
                <LockIcon size={12} /> terenkripsi end-to-end
              </>
            )}
          </div>
        </div>
      </header>

      <div
        className="messages"
        onScroll={(event) => {
          if (event.currentTarget.scrollTop < 40) loadOlder(conversation.id).catch(() => {});
        }}
      >
        {state.cursors[conversation.id] ? (
          <button className="load-older" onClick={() => loadOlder(conversation.id)} type="button">
            Muat pesan lama
          </button>
        ) : null}

        {grouped.map((group) => (
          <div key={group.date} style={{ display: 'contents' }}>
            <div className="date-separator">{formatDateLabel(group.date)}</div>
            {group.messages.map((message) => (
              <MessageBubble
                key={message.id}
                message={message}
                mine={message.senderId === state.user?.id || Boolean(message.local)}
                onRetry={(failed) => retryMessage(failed).catch((error) => setToast(error.message))}
              />
            ))}
          </div>
        ))}

        {messages.length === 0 ? (
          <div className="empty-state">
            Belum ada pesan. Mulai dengan sapaan yang ramah 👋
            <br />
            <span className="small">Pesan pertama juga sudah terenkripsi.</span>
          </div>
        ) : null}

        <div ref={bottomRef} />
      </div>

      <div className="typing">
        {typingActive ? (
          <>
            <span className="dots">
              <span />
              <span />
              <span />
            </span>
            {conversation.peer?.displayName || 'Lawan bicara'} sedang mengetik
          </>
        ) : null}
      </div>

      <div className="composer">
        <input
          ref={imageRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          hidden
          onChange={(event) => attach(event.target.files?.[0] || null)}
        />
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,application/pdf,application/zip,text/plain"
          hidden
          onChange={(event) => attach(event.target.files?.[0] || null)}
        />
        <button
          className="icon-btn"
          onClick={() => imageRef.current?.click()}
          title="Kirim gambar (maks 10 MB)"
          disabled={sending}
          type="button"
        >
          <ImageIcon />
        </button>
        <button
          className="icon-btn"
          onClick={() => fileRef.current?.click()}
          title="Kirim file (maks 10 MB)"
          disabled={sending}
          type="button"
        >
          <PaperclipIcon />
        </button>
        <AutoTextarea
          value={draft}
          placeholder="Tulis pesan terenkripsi…"
          onChange={(event) => onDraftChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              submit();
            }
          }}
          aria-label="Tulis pesan"
        />
        <button className="send-btn" onClick={submit} disabled={!draft.trim() || sending} aria-label="Kirim" type="button">
          <SendIcon />
        </button>
      </div>

      <Toast message={toast} onDone={() => setToast(null)} />
    </section>
  );
}

function groupByDate(messages: Message[]): { date: string; messages: Message[] }[] {
  const groups: { date: string; messages: Message[] }[] = [];
  for (const message of messages) {
    const date = new Date(message.createdAt).toDateString();
    const last = groups.at(-1);
    if (last && last.date === date) last.messages.push(message);
    else groups.push({ date, messages: [message] });
  }
  return groups;
}
