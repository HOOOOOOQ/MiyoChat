import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { Media } from './models.js';
import { badRequest, forbidden, notFound } from './errors.js';

// ---------------------------------------------------------------------------
// Penyimpanan file di DISK PRIVAT (UPLOAD_DIR), aman untuk Pterodactyl karena
// tidak berada di web root dan tidak pernah disajikan Express.static.
// Akses memakai URL bertanda tangan berumur pendek (HMAC-SHA256).
// File bisa dienkripsi di klien; server hanya menyimpan blob apa adanya.
// ---------------------------------------------------------------------------

// Whitelist MIME -> ekstensi + magic bytes yang wajib cocok.
export const ALLOWED_TYPES = {
  'image/jpeg': { ext: '.jpg', magic: [[0xff, 0xd8, 0xff]] },
  'image/png': { ext: '.png', magic: [[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]] },
  'image/webp': { ext: '.webp', magic: [[0x52, 0x49, 0x46, 0x46]] },
  'application/pdf': { ext: '.pdf', magic: [[0x25, 0x50, 0x44, 0x46]] },
  'application/zip': { ext: '.zip', magic: [[0x50, 0x4b, 0x03, 0x04], [0x50, 0x4b, 0x05, 0x06]] },
  'text/plain': { ext: '.txt', magic: [] },
  // Blob terenkripsi di klien (tidak punya magic bytes asli).
  'application/octet-stream': { ext: '.bin', magic: [] }
};

export function uploadDir() {
  const dir = path.resolve(config.uploadDir);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** Cek magic bytes: lapisan kedua setelah klien mengirim Content-Type. */
export function sniffMatchesMime(buffer, mime) {
  const rule = ALLOWED_TYPES[mime];
  if (!rule) return false;
  if (rule.magic.length === 0) return true;
  return rule.magic.some((sig) => sig.every((byte, i) => buffer[i] === byte));
}

export function guessMimeFromBuffer(buffer) {
  for (const [mime, rule] of Object.entries(ALLOWED_TYPES)) {
    if (rule.magic.length && rule.magic.some((sig) => sig.every((b, i) => buffer[i] === b))) return mime;
  }
  return null;
}

/**
 * Simpan buffer ke disk dengan nama acak. Nama asli hanya disimpan sebagai
 * metadata untuk ditampilkan klien, tidak pernah dipakai sebagai path.
 */
export async function storeUpload({ buffer, originalName, mime, ownerId, conversationId, encrypted }) {
  const rule = ALLOWED_TYPES[mime];
  if (!rule) throw badRequest('Tipe file tidak diizinkan');
  if (buffer.length === 0) throw badRequest('File kosong');
  if (buffer.length > config.maxUploadBytes) throw badRequest('File melebihi batas 10 MB');
  // Untuk blob E2EE, magic bytes tidak bisa diperiksa — penanda encrypted wajib.
  if (!encrypted && !sniffMatchesMime(buffer, mime)) {
    throw badRequest('Isi file tidak cocok dengan tipe yang diklaim');
  }

  const storedName = `${Date.now().toString(36)}-${crypto.randomBytes(16).toString('hex')}${rule.ext}`;
  const dir = uploadDir();
  const fullPath = path.join(dir, storedName);
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  await fs.promises.writeFile(fullPath, buffer, { mode: 0o600 });

  const record = await Media.create({
    ownerId,
    conversationId: conversationId || undefined,
    storedName,
    originalName: path.basename(String(originalName || 'file')).slice(0, 200),
    mime,
    size: buffer.length,
    sha256,
    encrypted: Boolean(encrypted)
  });
  return record;
}

/** Pastikan peminta adalah pemilik file atau peserta percakapan terkait. */
export async function canAccessMedia({ media, userId, participantIds }) {
  if (String(media.ownerId) === String(userId)) return true;
  if (participantIds?.some((id) => String(id) === String(userId))) return true;
  return false;
}

/** Path bertanda tangan relatif terhadap API base (…/api). */
export function signedMediaUrl(mediaId, ttlSeconds = config.mediaUrlTtlSeconds) {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = signMedia(mediaId, exp);
  return `/media/${mediaId}?exp=${exp}&sig=${sig}`;
}

/** Versi absolut untuk langsung dibuka di browser/aplikasi. */
export function absoluteMediaUrl(req, mediaId) {
  const path = signedMediaUrl(mediaId);
  const proto = req.protocol || 'https';
  return `${proto}://${req.get('host')}/api${path}`;
}

export function signMedia(mediaId, exp) {
  return crypto
    .createHmac('sha256', config.mediaSigningSecret)
    .update(`${mediaId}.${exp}`)
    .digest('base64url');
}

export function verifyMediaSignature(mediaId, exp, sig) {
  const expNum = Number(exp);
  if (!Number.isFinite(expNum) || expNum < Math.floor(Date.now() / 1000)) {
    throw forbidden('Tautan media kedaluwarsa');
  }
  const expected = signMedia(mediaId, expNum);
  const a = Buffer.from(expected);
  const b = Buffer.from(String(sig || ''));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw forbidden('Tanda tangan media tidak valid');
  return true;
}

export async function openMediaForDownload(mediaId) {
  const media = await Media.findById(mediaId);
  if (!media) throw notFound('Media tidak ditemukan');
  const fullPath = path.join(uploadDir(), media.storedName);
  if (!fs.existsSync(fullPath)) throw notFound('File sudah tidak tersedia');
  return { media, fullPath };
}

/** Hapus file lama yang tidak lagi direferensikan (dipanggil cron/manual). */
export async function deleteMediaRecord(mediaId) {
  const media = await Media.findByIdAndDelete(mediaId);
  if (!media) return false;
  await fs.promises.unlink(path.join(uploadDir(), media.storedName)).catch(() => {});
  return true;
}
