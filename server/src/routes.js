import { Router } from 'express';
import { requireAuth, publicUser } from './auth.js';
import { Conversation, Device, DeviceKey, Pairing, RefreshToken } from './models.js';
import { asyncHandler, badRequest, notFound } from './errors.js';
import { assertObjectId } from './errors.js';
import { approvePairing } from './pairing.js';
import { pairingApproveSchema, withValidation } from './validate.js';
import { pairRateLimit } from './middleware/rate-limits.js';
import { authRouter } from './routes/auth.js';
import { devicesRouter } from './routes/devices.js';
import { conversationsRouter } from './routes/conversations.js';
import { messagesRouter } from './routes/messages-router.js';
import { pairingRouter } from './routes/pairing-routes.js';
import { features } from './config.js';
import { pushEnabled } from './push.js';
import { recipientKeysForConversation, devicesWithoutKeys } from './device-keys.js';
import { registerDeviceKey } from './device-keys.js';

export const router = Router();

router.get('/health', (_req, res) =>
  res.json({
    ok: true,
    service: 'miyochat-api',
    time: new Date().toISOString(),
    features: { push: pushEnabled(), e2ee: 'x25519+aes-256-gcm' }
  })
);

// Autentikasi — path di authRouter sudah memuat prefix /auth, jadi di-mount
// di root router; rate limit ketat hanya dipasang untuk prefix itu.
router.use(authRouter);

// Konversasi & pesan
router.use(conversationsRouter);
router.use(messagesRouter);

// Perangkat, kunci E2EE, media, push token
router.use(devicesRouter);

// QR pairing publik (tanpa login) — dibuat dengan secret polling terpisah.
router.use(pairingRouter);

/**
 * HP yang sudah login menyetujui pairing setelah pengguna melihat layar konfirmasi.
 * Token QR hanya boleh dipakai sekali; browser token dikembalikan lewat polling.
 */
router.post(
  '/devices/pairing/approve',
  requireAuth,
  pairRateLimit,
  withValidation(async (req, res) => {
    const body = pairingApproveSchema.parse(req.body ?? {});
    // Daftarkan kunci publik perangkat browser yang tertaut bila dikirim.
    const result = await approvePairing({
      token: body.token,
      user: req.user,
      label: body.label,
      platform: body.platform,
      deviceId: req.device?._id
    });
    if (req.body?.publicKey) {
      await registerDeviceKey({
        userId: req.user._id,
        deviceId: result.device.id,
        publicKey: String(req.body.publicKey),
        algorithm: req.body?.algorithm === 'p256' ? 'p256' : 'x25519'
      });
    }
    res.json(result);
  })
);

/** Riwayat perangkat tertaut: daftar + cabut (logout paksa dari browser). */
router.get(
  '/devices',
  requireAuth,
  asyncHandler(async (req, res) => {
    const devices = await Device.find({ userId: req.user._id }).sort({ createdAt: -1 }).lean();
    const keys = await DeviceKey.find({ userId: req.user._id }).select('deviceId').lean();
    const withKey = new Set(keys.map((k) => String(k.deviceId)));
    res.json({
      devices: devices.map((d) => ({
        id: String(d._id),
        label: d.label,
        platform: d.platform,
        lastSeenAt: d.lastSeenAt || null,
        revokedAt: d.revokedAt || null,
        createdAt: d.createdAt,
        hasE2eeKey: withKey.has(String(d._id)),
        current: req.device ? String(req.device._id) === String(d._id) : false
      }))
    });
  })
);

router.delete(
  '/devices/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const deviceId = assertObjectId(req.params.id, 'deviceId');
    const device = await Device.findOne({ _id: deviceId, userId: req.user._id, revokedAt: null });
    if (!device) throw notFound('Perangkat tidak ditemukan');
    if (req.device && String(req.device._id) === String(device._id)) {
      throw badRequest('Tidak bisa mencabut perangkat yang sedang dipakai — gunakan logout');
    }
    device.revokedAt = new Date();
    await device.save();
    await RefreshToken.updateMany({ deviceId: device._id, revokedAt: null }, { revokedAt: new Date() });
    await Pairing.deleteMany({ browserDeviceId: device._id });
    res.json({ ok: true });
  })
);

/**
 * Kunci publik perangkat peserta percakapan.
 * GET /e2ee/keys?conversationId=...  (atau POST { conversationId })
 */
router.get(
  '/e2ee/keys',
  requireAuth,
  asyncHandler(async (req, res) => {
    const conversationId = assertObjectId(req.query.conversationId, 'conversationId');
    const keys = await recipientKeysForConversation({ conversationId, userId: req.user._id });
    res.json({ algorithm: 'x25519', keys, generatedAt: new Date().toISOString() });
  })
);

/** Perangkat yang belum punya kunci publik (tidak bisa membaca pesan baru). */
router.get(
  '/e2ee/coverage',
  requireAuth,
  asyncHandler(async (req, res) => {
    const conversationId = assertObjectId(req.query.conversationId, 'conversationId');
    const keys = await recipientKeysForConversation({ conversationId, userId: req.user._id });
    const conversation = await Conversation.findOne({ _id: conversationId, participants: req.user._id })
      .select('participants')
      .lean();
    if (!conversation) throw notFound('Percakapan tidak ditemukan');
    const missing = await devicesWithoutKeys(conversation.participants);
    res.json({ ready: keys, missing });
  })
);

/** Info publik untuk klien (tidak rahasia) — membantu debugging konfigurasi. */
router.get('/meta', (_req, res) =>
  res.json({
    name: 'MiyoChat',
    version: '2.0.0',
    e2ee: { algorithms: ['x25519', 'p256'], cipher: 'aes-256-gcm', kdf: 'hkdf-sha256', envelopeVersion: 1 },
    features: { push: features.firebase }
  })
);

export { publicUser };
