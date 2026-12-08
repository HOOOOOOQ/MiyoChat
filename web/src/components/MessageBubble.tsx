'use client';

import { useEffect, useState } from 'react';
import type { Message } from '../lib/types';
import { fetchBlob } from '../lib/api';
import { decryptFile } from '../lib/crypto';
import { CheckIcon, ClockIcon, AlertIcon, DoubleCheckIcon, DownloadIcon, LockIcon } from './Icons';
import { formatBytes, formatTime } from './ui';

// Bubble pesan: teks E2EE, media terenkripsi, dan status kirim/baca.
// Status: Clock = mengirim, Check = terkirim, DoubleCheck = dibaca (warna aksen).

type Props = {
  message: Message;
  mine: boolean;
  onRetry?: (message: Message) => void;
};

export function MessageBubble({ message, mine, onRetry }: Props) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  // Untuk pesan sendiri: "dibaca" bila ada peserta lain di readBy selain pengirim.
  const isRead = mine ? message.readBy.some((id) => id !== message.senderId) : false;
  const isDelivered = mine ? message.deliveredBy.some((id) => id !== message.senderId) : false;

  useEffect(() => {
    let url: string | null = null;
    let cancelled = false;
    (async () => {
      if (!message.media) return;
      try {
        const blob = await fetchBlob(message.media.url);
        const plain = message.media.keyB64
          ? await decryptFile(blob, message.media.keyB64, message.media.ivB64 || '')
          : blob;
        if (cancelled) return;
        url = URL.createObjectURL(plain);
        setObjectUrl(url);
      } catch (error: any) {
        if (!cancelled) setMediaError(error.message || 'Gagal memuat media');
      }
    })();
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [message.media?.url]);

  async function download() {
    if (!message.media) return;
    setDownloading(true);
    try {
      const blob = await fetchBlob(message.media.url);
      const plain = message.media.keyB64
        ? await decryptFile(blob, message.media.keyB64, message.media.ivB64 || '')
        : blob;
      const link = document.createElement('a');
      link.href = URL.createObjectURL(plain);
      link.download = message.media.name || 'miyochat-file';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 4000);
    } catch (error: any) {
      setMediaError(error.message);
    } finally {
      setDownloading(false);
    }
  }

  const isImage = message.media?.mime?.startsWith('image/');
  const locked = !message.text && !message.media && message.ciphertext === null && !message.local;

  return (
    <div className={`row ${mine ? 'out' : 'in'}`}>
      <div
        className={`bubble ${mine ? 'out' : 'in'} ${message.media ? 'media' : ''} ${message.failed ? 'failed' : ''}`}
        title={message.failed ? 'Gagal terkirim — klik untuk mencoba lagi' : undefined}
        onClick={() => message.failed && onRetry?.(message)}
      >
        {message.hint === 'media' || message.media ? (
          <div>
            {mediaError ? (
              <div className="media-file">
                <AlertIcon size={18} /> <span>{mediaError}</span>
              </div>
            ) : !message.media ? (
              <div className="media-file">
                <LockIcon size={16} /> <span>Media terenkripsi</span>
              </div>
            ) : !objectUrl ? (
              <div className="media-file">
                <ClockIcon size={16} /> <span>Mendekripsi {message.media.name}</span>
              </div>
            ) : isImage ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="media-img" src={objectUrl} alt={message.media.name || 'Gambar'} />
            ) : (
              <div className="media-file">
                <DownloadIcon size={18} />
                <span style={{ flex: 1 }}>
                  {message.media.name}
                  <br />
                  <span className="small muted">
                    {formatBytes(message.media.size)} · terenkripsi
                  </span>
                </span>
                <button className="btn ghost" onClick={download} disabled={downloading} type="button">
                  {downloading ? '…' : 'Unduh'}
                </button>
              </div>
            )}
            {message.media && (message.text || message.media.name) ? (
              <div className="caption">{message.media.name}</div>
            ) : null}
          </div>
        ) : locked ? (
          <span className="locked-chip">
            <LockIcon size={14} /> Pesan terenkripsi untuk perangkat lain
          </span>
        ) : message.text ? (
          message.text
        ) : (
          <span className="locked-chip">
            <LockIcon size={14} /> Tidak bisa didekripsi di perangkat ini
          </span>
        )}

        <div className="meta">
          {formatTime(message.createdAt)}
          {mine ? (
            message.failed ? (
              <AlertIcon size={13} />
            ) : message.local && !isRead ? (
              <ClockIcon size={13} />
            ) : isRead ? (
              <span className="status read" title="Dibaca">
                <DoubleCheckIcon size={14} />
              </span>
            ) : isDelivered ? (
              <DoubleCheckIcon size={14} />
            ) : (
              <CheckIcon size={13} />
            )
          ) : null}
        </div>
      </div>
    </div>
  );
}
