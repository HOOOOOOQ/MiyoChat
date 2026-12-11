// ---------------------------------------------------------------------------
// Entry serverless untuk Vercel.
//
// Server MiyoChat adalah Express murni, jadi bisa langsung dipakai sebagai
// handler Vercel (`(req, res)`) tanpa adapter. Yang perlu dijaga hanya dua:
//
//   1. Koneksi MongoDB di-cache. Serverless memanggil fungsi berkali-kali;
//      membuka koneksi baru tiap request akan menghabiskan koneksi Atlas.
//   2. WebSocket TIDAK didukung Vercel Functions → klien memakai fallback
//      REST (sudah ada di app: chat_controller.dart & web store.tsx).
//
// Deploy: project Vercel memakai root repo (vercel.json di root). Semua
// request /api/* masuk ke fungsi ini; sisanya dilayani Next.js (web/).
// ---------------------------------------------------------------------------
import mongoose from 'mongoose';

import { createApp } from '../server/src/app.js';
import { connectDatabase } from '../server/src/db.js';

const app = createApp();

// Cache koneksi di scope modul: dipakai ulang selama instance masih hidup.
let connectionPromise = null;

function ensureConnection() {
  // readyState 1 = connected; 2 = connecting. Selain itu (0/3) sambung ulang.
  if (mongoose.connection.readyState === 1 || mongoose.connection.readyState === 2) {
    return connectionPromise ?? Promise.resolve();
  }
  if (!connectionPromise) {
    connectionPromise = connectDatabase().catch((error) => {
      // Jangan simpan promise gagal, agar percobaan berikutnya bisa berhasil.
      connectionPromise = null;
      throw error;
    });
  }
  return connectionPromise;
}

export default async function handler(req, res) {
  try {
    await ensureConnection();
  } catch (error) {
    // Kegagalan database harus jelas, bukan 404 yang membingungkan.
    console.error('[api] gagal menyambung MongoDB:', error.message);
    res.status(503).json({
      error: {
        message: 'Database belum siap. Periksa MONGODB_URI di Environment Variables.',
        code: 'DB_UNAVAILABLE',
      },
    });
    return;
  }

  return app(req, res);
}

// Vercel butuh deklarasi ini untuk function berbasis Node (bukan Edge).
export const runtime = 'nodejs';
export const maxDuration = 30;
