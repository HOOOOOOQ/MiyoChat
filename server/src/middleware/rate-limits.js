import rateLimit from 'express-rate-limit';
import net from 'node:net';
import { config } from '../config.js';

// ---------------------------------------------------------------------------
// Rate limit berlapis:
//  - global    : perlindungan umum untuk semua /api
//  - auth      : login/refresh/username (anti brute force)
//  - pairRate  : pembuatan & polling QR (anti spam pairing)
//  - write     : pengiriman pesan/unggahan (anti flood)
// Kunci memakai IP ternormalisasi agar pengguna IPv6 tidak saling memblokir
// seluruh /64 mereka dan agar tidak mudah diakali dengan variasi alamat.
// ---------------------------------------------------------------------------

/** Normalisasi IP: IPv6 dipotong ke /64, IPv4 dikembalikan apa adanya. */
export function normalizeIp(ip = '') {
  const value = String(ip).replace(/^::ffff:/, '');
  if (net.isIPv4(value)) return value;
  if (net.isIPv6(value)) {
    const parts = value.split(':').slice(0, 4);
    return `${parts.join(':')}::/64`;
  }
  return value || 'unknown';
}

const byIp = (req) => normalizeIp(req.ip);

const reject = (_req, res) =>
  res.status(429).json({ error: 'Terlalu banyak permintaan. Coba lagi beberapa saat lagi.' });

export const globalRateLimit = rateLimit({
  windowMs: config.rateLimit.windowMs,
  limit: config.rateLimit.max,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: byIp,
  handler: reject,
  skip: () => config.isTest
});

export const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.rateLimit.authMax,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: byIp,
  handler: reject,
  skip: () => config.isTest
});

export const pairRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.rateLimit.pairingMax,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: byIp,
  handler: reject,
  skip: () => config.isTest
});

export const writeRateLimit = rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  // Pengguna login dibatasi per userId agar satu IP kantor tidak saling mengganggu.
  keyGenerator: (req) => (req.user ? `u:${req.user._id}` : byIp(req)),
  handler: reject,
  skip: () => config.isTest
});
