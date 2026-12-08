import crypto from 'node:crypto';
import { nanoid } from 'nanoid';
import { Pairing, Device } from './models.js';
import { config } from './config.js';
import { hashToken, publicDevice, signDeviceToken } from './auth.js';
import { badRequest, forbidden, notFound } from './errors.js';

// ---------------------------------------------------------------------------
// QR pairing:
//  1. Browser POST /devices/pairing  -> { token, pollSecret, expiresAt, qrPayload }
//     - token      : isi QR (ditunjukkan ke kamera HP)
//     - pollSecret : HANYA disimpan browser; tanpa ini status tidak bisa dipoll
//  2. HP (login) memindai QR, menampilkan konfirmasi (label perangkat), lalu
//     POST /devices/pairing/approve { token, label }.
//  3. Browser GET /devices/pairing/:token?secret=... menerima browserToken SEKALI.
//  Selain itu pembuatan dibatasi per IP (lihat rate limit di routes.js).
// ---------------------------------------------------------------------------

const hashIp = (ip) => hashToken(String(ip || 'unknown')).slice(0, 32);

export async function createPairing({ ip, label, platform = 'web' } = {}) {
  const token = nanoid(48);
  const pollSecret = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + config.pairingTtlSeconds * 1000);
  await Pairing.create({
    tokenHash: hashToken(token),
    pollSecretHash: hashToken(pollSecret),
    expiresAt,
    createdByIpHash: hashIp(ip),
    browserLabel: label || 'MiyoChat Web',
    status: 'pending'
  });
  return {
    token,
    pollSecret,
    expiresAt,
    intervalMs: 1800,
    platform,
    // Payload QR: hanya token sekali pakai, tidak pernah berisi kredensial.
    qrPayload: `miyochat://link?token=${token}`,
    instructions:
      'Buka MiyoChat di HP → Perangkat tertaut → Tautkan perangkat → pindai QR ini. QR berlaku ' +
      Math.round(config.pairingTtlSeconds / 60) + ' menit.'
  };
}

/** Dipanggil HP yang sudah login setelah pengguna menyetujui di layar konfirmasi. */
export async function approvePairing({ token, user, label, platform = 'web', deviceId = null, publicKey = null }) {
  const pairing = await Pairing.findOne({
    tokenHash: hashToken(String(token || '')),
    status: 'pending',
    expiresAt: { $gt: new Date() }
  });
  if (!pairing) throw badRequest('Kode pairing tidak valid atau sudah kedaluwarsa');

  // Satu akun tidak boleh menyetujui pairing dari dirinya sendiri berulang kali.
  const duplicate = await Pairing.findOne({
    _id: { $ne: pairing._id },
    tokenHash: pairing.tokenHash,
    status: { $in: ['approved', 'consumed'] }
  });
  if (duplicate) throw badRequest('Kode pairing sudah dipakai');

  const device = await Device.create({
    userId: user._id,
    label: String(label || pairing.browserLabel || 'MiyoChat Web').slice(0, 60),
    platform: ['web', 'android', 'ios'].includes(platform) ? platform : 'web',
    lastSeenAt: new Date()
  });
  // Refresh token browser dibuat lewat jalur sesi standar (auth.js) di route.
  pairing.userId = user._id;
  pairing.browserDeviceId = device._id;
  pairing.browserToken = signDeviceToken(user, device); // token perangkat lama, kompatibilitas
  pairing.approvedAt = new Date();
  pairing.status = 'approved';
  await pairing.save();

  return {
    ok: true,
    device: publicDevice(device),
    approvingDeviceId: deviceId,
    approvingPublicKey: publicKey
  };
}

/**
 * Poll status. Wajib menyertakan pollSecret yang dibuat bersama token.
 * browserToken dikirim SEKALI lalu pairing menjadi consumed.
 */
export async function pairingStatus({ token, pollSecret }) {
  const pairing = await Pairing.findOne({ tokenHash: hashToken(String(token || '')) });
  if (!pairing) throw notFound('Pairing tidak ditemukan');
  if (pairing.pollSecretHash !== hashToken(String(pollSecret || ''))) {
    throw forbidden('Secret polling tidak cocok');
  }
  if (pairing.expiresAt <= new Date() && pairing.status === 'pending') {
    pairing.status = 'expired';
    await pairing.save();
  }
  if (pairing.status === 'approved') {
    if (!pairing.browserToken) return { status: 'consumed' };
    const browserToken = pairing.browserToken;
    const device = pairing.browserDeviceId ? await Device.findById(pairing.browserDeviceId) : null;
    pairing.status = 'consumed';
    pairing.browserToken = undefined;
    await pairing.save();
    return {
      status: 'approved',
      browserToken,
      device: publicDevice(device),
      note: 'Token perangkat berlaku ' + config.refreshTtlDays + ' hari. Simpan di secure storage.'
    };
  }
  return { status: pairing.status, expiresAt: pairing.expiresAt };
}

/** Batalkan dari sisi HP (tombol "Tolak" di layar konfirmasi). */
export async function rejectPairing({ token }) {
  const result = await Pairing.updateOne(
    { tokenHash: hashToken(String(token || '')), status: 'pending' },
    { status: 'rejected' }
  );
  return { ok: result.modifiedCount > 0 };
}

/** Bersihkan data pairing kedaluwarsa (dijalankan berkala di server). */
export async function prunePairings() {
  const result = await Pairing.deleteMany({
    $or: [{ expiresAt: { $lt: new Date(Date.now() - 60 * 60 * 1000) } }, { status: 'consumed' }]
  });
  return result.deletedCount;
}
