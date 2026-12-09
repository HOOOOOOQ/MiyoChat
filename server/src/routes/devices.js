import { Router } from 'express';
import crypto from 'node:crypto';
import multer from 'multer';
import { DeviceKey, DeviceToken, Media } from '../models.js';
import { requireAuth } from '../auth.js';
import { asyncHandler, badRequest, notFound } from '../errors.js';
import { assertObjectId } from '../errors.js';
import { registerDeviceSchema, deviceTokenSchema, withValidation } from '../validate.js';
import { registerDeviceKey } from '../device-keys.js';
import { config } from '../config.js';
import { absoluteMediaUrl, openMediaForDownload, storeUpload, verifyMediaSignature } from '../media.js';
import { Conversation } from '../models.js';
import { registerDeviceToken, unregisterDeviceToken, pushEnabled } from '../push.js';

// ---------------------------------------------------------------------------
// Perangkat, kunci E2EE per perangkat, token FCM, dan unggahan media.
// ---------------------------------------------------------------------------

export const devicesRouter = Router();

/** Daftarkan perangkat baru dari klien yang sudah login (mis. re-login di HP sama). */
devicesRouter.post(
  '/devices',
  requireAuth,
  withValidation(async (req, res) => {
    const body = registerDeviceSchema.parse(req.body ?? {});
    const { Device } = await import('../models.js');
    const device = await Device.create({
      userId: req.user._id,
      label: body.label,
      platform: body.platform,
      lastSeenAt: new Date()
    });
    if (body.publicKey) {
      await registerDeviceKey({ userId: req.user._id, deviceId: device._id, publicKey: body.publicKey });
    }
    const { issueSession } = await import('../auth.js');
    const session = await issueSession(req.user, device, {
      userAgent: req.headers['user-agent'],
      ip: req.ip
    });
    res.status(201).json(session);
  })
);

/** Rotasi kunci publik X25519 untuk perangkat aktif (mis. setelah reset aplikasi). */
devicesRouter.put(
  '/devices/:id/key',
  requireAuth,
  asyncHandler(async (req, res) => {
    const deviceId = assertObjectId(req.params.id, 'deviceId');
    const publicKey = String(req.body?.publicKey || '');
    const key = await registerDeviceKey({ userId: req.user._id, deviceId, publicKey });
    res.json({
      ok: true,
      deviceId: String(key.deviceId),
      algorithm: key.algorithm,
      createdAt: key.createdAt
    });
  })
);

/** Kunci publik perangkat sendiri — dipakai saat klien memulihkan state. */
devicesRouter.get(
  '/devices/keys',
  requireAuth,
  asyncHandler(async (req, res) => {
    const keys = await DeviceKey.find({ userId: req.user._id }).select('deviceId publicKey algorithm createdAt').lean();
    res.json({
      keys: keys.map((k) => ({
        deviceId: String(k.deviceId),
        publicKey: k.publicKey,
        algorithm: k.algorithm,
        createdAt: k.createdAt
      }))
    });
  })
);

// ------------------------------ Token FCM -----------------------------------

devicesRouter.post(
  '/devices/push-token',
  requireAuth,
  withValidation(async (req, res) => {
    const body = deviceTokenSchema.parse(req.body ?? {});
    const record = await registerDeviceToken({
      userId: req.user._id,
      deviceId: req.device?._id,
      token: body.token,
      platform: body.platform
    });
    res.json({ ok: true, id: String(record._id), pushEnabled: pushEnabled() });
  })
);

devicesRouter.delete(
  '/devices/push-token',
  requireAuth,
  asyncHandler(async (req, res) => {
    const token = String(req.body?.token || req.query.token || '');
    if (!token) throw badRequest('token wajib diisi');
    const removed = await unregisterDeviceToken({ userId: req.user._id, token });
    res.json({ ok: removed });
  })
);

// ------------------------------ Media --------------------------------------

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxUploadBytes, files: 1 },
  fileFilter: (_req, file, cb) => {
    // Tolak lebih awal sebelum buffer penuh; magic bytes tetap diperiksa setelahnya.
    const allowed = [
      'image/jpeg',
      'image/png',
      'image/webp',
      'application/pdf',
      'application/zip',
      'text/plain',
      'application/octet-stream'
    ];
    cb(null, allowed.includes(file.mimetype));
  }
});

/**
 * Unggah media. Body multipart: field "file" (+ opsional conversationId, encrypted=true).
 * Respons berisi mediaId + URL bertanda tangan berumur pendek.
 * Untuk E2EE, klien mengunggah blob TERENKRIPSI dan mengirim kunci di pesan.
 */
devicesRouter.post(
  '/media',
  requireAuth,
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw badRequest('File tidak ada atau tipe tidak diizinkan');
    const encrypted = String(req.body?.encrypted || '') === 'true';
    const conversationId = req.body?.conversationId
      ? assertObjectId(req.body.conversationId, 'conversationId')
      : null;
    if (conversationId) {
      const member = await Conversation.exists({ _id: conversationId, participants: req.user._id });
      if (!member) throw notFound('Percakapan tidak ditemukan');
    }
    const media = await storeUpload({
      buffer: req.file.buffer,
      originalName: req.file.originalname,
      mime: encrypted ? 'application/octet-stream' : req.file.mimetype,
      ownerId: req.user._id,
      conversationId,
      encrypted
    });
    res.status(201).json({
      mediaId: String(media._id),
      mime: media.mime,
      size: media.size,
      encrypted: media.encrypted,
      sha256: media.sha256,
      url: absoluteMediaUrl(req, media._id),
      expiresIn: config.mediaUrlTtlSeconds
    });
  })
);

/** URL bertanda tangan baru untuk media yang sudah ada (hanya peserta percakapan). */
devicesRouter.post(
  '/media/:id/sign',
  requireAuth,
  asyncHandler(async (req, res) => {
    const mediaId = assertObjectId(req.params.id, 'mediaId');
    const media = await Media.findById(mediaId);
    if (!media) throw notFound('Media tidak ditemukan');
    if (String(media.ownerId) !== String(req.user._id)) {
      const allowed = media.conversationId
        ? await Conversation.exists({ _id: media.conversationId, participants: req.user._id })
        : false;
      if (!allowed) throw notFound('Media tidak ditemukan');
    }
    res.json({ url: absoluteMediaUrl(req, media._id), expiresIn: config.mediaUrlTtlSeconds });
  })
);

/**
 * Endpoint download PUBLIK tapi bertanda tangan: tidak butuh Bearer token
 * (agar bisa dibuka di <img> / download manager), tetapi URL kedaluwarsa
 * dan tidak bisa ditebak tanpa HMAC.
 */
devicesRouter.get(
  '/media/:id',
  asyncHandler(async (req, res) => {
    const mediaId = assertObjectId(req.params.id, 'mediaId');
    verifyMediaSignature(mediaId, req.query.exp, req.query.sig);
    const { media, fullPath } = await openMediaForDownload(mediaId);
    res.setHeader('Content-Type', media.mime);
    res.setHeader('Content-Length', media.size);
    res.setHeader('Cache-Control', 'private, max-age=60');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${encodeURIComponent(media.originalName || media.storedName)}"`
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(fullPath);
  })
);
