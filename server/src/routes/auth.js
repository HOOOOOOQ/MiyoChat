import { Router } from 'express';
import { Device, DeviceToken, RefreshToken, User, Conversation } from '../models.js';
import {
  issueSession,
  publicUser,
  revokeRefreshToken,
  rotateRefreshToken,
  verifyGoogleIdToken
} from '../auth.js';
import { requireAuth } from '../auth.js';
import { conflict, unauthorized } from '../errors.js';
import { googleAuthSchema, profileSchema, usernameSchema, withValidation } from '../validate.js';
import { authRateLimit } from '../middleware/rate-limits.js';
import { z } from 'zod';

export const authRouter = Router();

// Rate limit ketat untuk seluruh endpoint /auth (brute force, refresh abuse).
authRouter.use('/auth', authRateLimit);

const refreshSchema = z
  .object({ refreshToken: z.string().min(20).max(200).optional() })
  .strict();

const clientMeta = (req) => ({
  userAgent: req.headers['user-agent'],
  ip: req.ip
});

/**
 * Login Google. Server membuat/menemukan user, mendaftarkan perangkat,
 * lalu mengembalikan access (15m) + refresh (30d) + info E2EE publik.
 */
authRouter.post(
  '/auth/google',
  withValidation(async (req, res) => {
    const body = googleAuthSchema.parse(req.body ?? {});
    const profile = await verifyGoogleIdToken(body.idToken);

    let user = await User.findOne({ googleSub: profile.googleSub });
    if (!user) {
      user = await User.create(profile);
    } else {
      user.email = profile.email;
      user.displayName = profile.displayName || user.displayName;
      user.photoUrl = profile.photoUrl || user.photoUrl;
      user.lastSeenAt = new Date();
      await user.save();
    }

    const deviceInfo = body.device || { platform: 'android', label: 'Android' };
    const device = await Device.create({
      userId: user._id,
      label: (deviceInfo.label || 'Android').slice(0, 60),
      platform: deviceInfo.platform || 'android',
      lastSeenAt: new Date()
    });

    const session = await issueSession(user, device, clientMeta(req));
    res.json({
      ...session,
      user: publicUser(user),
      needsUsername: !user.usernameSet,
      e2ee: {
        algorithm: 'x25519+aes-256-gcm',
        deviceId: String(device._id),
        mustRegisterKey: true
      }
    });
  })
);

/**
 * Rotasi refresh token. Token lama dicabut; token baru dikembalikan.
 * Bila token lama sudah dicabut lalu dipakai lagi → semua sesi perangkat itu dicabut.
 */
authRouter.post(
  '/auth/refresh',
  withValidation(async (req, res) => {
    const body = refreshSchema.parse(req.body ?? {});
    const raw = body.refreshToken || req.cookies?.refresh_token;
    if (!raw) throw unauthorized('Refresh token tidak ada');
    const session = await rotateRefreshToken(raw, clientMeta(req));
    res.json(session);
  })
);

authRouter.post(
  '/auth/logout',
  withValidation(async (req, res) => {
    const raw = String(req.body?.refreshToken || '');
    if (raw) await revokeRefreshToken(raw);
    const deviceId = String(req.body?.deviceId || '');
    if (deviceId) {
      await RefreshToken.updateMany({ deviceId, revokedAt: null }, { revokedAt: new Date() });
    }
    res.json({ ok: true });
  })
);

authRouter.post(
  '/auth/username',
  requireAuth,
  withValidation(async (req, res) => {
    const username = usernameSchema.parse(req.body?.username);
    const taken = await User.findOne({ username, _id: { $ne: req.user._id } }).lean();
    if (taken) throw conflict('Username sudah dipakai');
    req.user.username = username;
    req.user.usernameSet = true;
    try {
      await req.user.save();
    } catch (error) {
      if (error?.code === 11000) throw conflict('Username sudah dipakai');
      throw error;
    }
    res.json({ user: publicUser(req.user) });
  })
);

authRouter.get(
  '/me',
  requireAuth,
  withValidation(async (req, res) => {
    const counts = await Conversation.countDocuments({ participants: req.user._id });
    res.json({
      user: publicUser(req.user),
      device: req.device ? { id: String(req.device._id), label: req.device.label } : null,
      stats: { conversations: counts }
    });
  })
);

authRouter.patch(
  '/me',
  requireAuth,
  withValidation(async (req, res) => {
    const patch = profileSchema.parse(req.body ?? {});
    if (patch.displayName !== undefined) req.user.displayName = patch.displayName;
    if (patch.about !== undefined) req.user.about = patch.about;
    if (patch.privacy) {
      const current = req.user.privacy?.toObject ? req.user.privacy.toObject() : req.user.privacy || {};
      req.user.privacy = { ...current, ...patch.privacy };
    }
    req.user.lastSeenAt = new Date();
    await req.user.save();
    res.json({ user: publicUser(req.user) });
  })
);

/** Statistik ringan untuk health/ops dashboard (tidak membocorkan data user). */
authRouter.get(
  '/me/devices',
  requireAuth,
  withValidation(async (req, res) => {
    const devices = await Device.find({ userId: req.user._id }).select('-__v').lean();
    const tokens = await DeviceToken.find({ userId: req.user._id }).select('deviceId platform lastUsedAt').lean();
    res.json({
      devices: devices.map((d) => ({
        id: String(d._id),
        label: d.label,
        platform: d.platform,
        lastSeenAt: d.lastSeenAt || null,
        revokedAt: d.revokedAt || null,
        createdAt: d.createdAt,
        current: req.device ? String(req.device._id) === String(d._id) : false,
        pushTokens: tokens.filter((t) => String(t.deviceId) === String(d._id)).length
      }))
    });
  })
);
