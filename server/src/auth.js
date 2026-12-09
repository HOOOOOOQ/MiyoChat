import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { OAuth2Client } from 'google-auth-library';
import { config } from './config.js';
import { Device, RefreshToken, User } from './models.js';

// ---------------------------------------------------------------------------
// Token
//  - access : JWT 15 menit (typ: access), membawa userId + deviceId
//  - refresh: string opaque 256-bit, hanya hash-nya yang disimpan di MongoDB.
//             Rotasi setiap kali dipakai; token lama langsung dicabut.
//  - device : JWT lama (kompatibilitas) — tetap diterima sampai 30 hari,
//             tapi klien baru selalu memakai access+refresh.
// ---------------------------------------------------------------------------

const ACCESS_ISSUER = 'miyochat';
const REFRESH_BYTES = 48;

export const hashToken = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');

export function signAccessToken(user, deviceId = null) {
  return jwt.sign(
    { sub: String(user._id), deviceId: deviceId ? String(deviceId) : null, typ: 'access' },
    config.jwtSecret,
    { expiresIn: config.accessTtl, issuer: ACCESS_ISSUER, audience: 'miyochat-client' }
  );
}

export function signDeviceToken(user, device) {
  return jwt.sign(
    { sub: String(user._id), deviceId: String(device._id), typ: 'device' },
    config.jwtSecret,
    { expiresIn: '30d', issuer: ACCESS_ISSUER }
  );
}

export function verifyToken(token) {
  return jwt.verify(token, config.jwtSecret, { issuer: ACCESS_ISSUER });
}

export function accessExpiresAt() {
  const decoded = jwt.decode(signAccessToken({ _id: '000000000000000000000000' }));
  return new Date(decoded.exp * 1000);
}

/**
 * Membuat pasangan access+refresh untuk sebuah perangkat.
 * Dipanggil saat login Google, saat registration device, dan saat rotasi.
 */
export async function issueSession(user, device, meta = {}) {
  const refreshToken = crypto.randomBytes(REFRESH_BYTES).toString('base64url');
  const expiresAt = new Date(Date.now() + config.refreshTtlDays * 24 * 60 * 60 * 1000);
  await RefreshToken.create({
    tokenHash: hashToken(refreshToken),
    userId: user._id,
    deviceId: device._id,
    expiresAt,
    userAgent: String(meta.userAgent || '').slice(0, 300),
    ipHash: meta.ip ? hashToken(meta.ip) : undefined
  });
  return {
    accessToken: signAccessToken(user, device._id),
    refreshToken,
    accessExpiresIn: config.accessTtl,
    refreshExpiresAt: expiresAt,
    tokenType: 'Bearer',
    device: publicDevice(device)
  };
}

/**
 * Rotasi refresh token. Bila token yang sudah dicabut dipakai lagi
 * (indikasi pencurian), seluruh sesi perangkat dicabut.
 */
export async function rotateRefreshToken(rawToken, meta = {}) {
  const tokenHash = hashToken(rawToken);
  const stored = await RefreshToken.findOne({ tokenHash });
  if (!stored) throw Object.assign(new Error('Refresh token tidak dikenal'), { status: 401 });
  if (stored.revokedAt) {
    await RefreshToken.updateMany({ deviceId: stored.deviceId, revokedAt: null }, { revokedAt: new Date() });
    throw Object.assign(new Error('Token sudah dicabut — semua sesi perangkat diakhiri'), { status: 401 });
  }
  if (stored.expiresAt <= new Date()) {
    throw Object.assign(new Error('Refresh token kedaluwarsa'), { status: 401 });
  }
  const device = await Device.findOne({ _id: stored.deviceId, userId: stored.userId, revokedAt: null });
  const user = await User.findById(stored.userId);
  if (!device || !user) throw Object.assign(new Error('Sesi tidak valid'), { status: 401 });

  const next = crypto.randomBytes(REFRESH_BYTES).toString('base64url');
  const nextHash = hashToken(next);
  stored.revokedAt = new Date();
  stored.replacedByHash = nextHash;
  await stored.save();
  await RefreshToken.create({
    tokenHash: nextHash,
    userId: user._id,
    deviceId: device._id,
    expiresAt: new Date(Date.now() + config.refreshTtlDays * 24 * 60 * 60 * 1000),
    userAgent: String(meta.userAgent || '').slice(0, 300),
    ipHash: meta.ip ? hashToken(meta.ip) : undefined
  });
  device.lastSeenAt = new Date();
  await device.save();
  return {
    accessToken: signAccessToken(user, device._id),
    refreshToken: next,
    accessExpiresIn: config.accessTtl,
    tokenType: 'Bearer',
    user: publicUser(user),
    device: publicDevice(device)
  };
}

export async function revokeRefreshToken(rawToken) {
  if (!rawToken) return;
  await RefreshToken.updateOne({ tokenHash: hashToken(rawToken), revokedAt: null }, { revokedAt: new Date() });
}

export async function revokeAllForDevice(deviceId) {
  await RefreshToken.updateMany({ deviceId, revokedAt: null }, { revokedAt: new Date() });
}

// ----------------------------- Google --------------------------------------

let googleClient = null;
function getGoogleClient() {
  if (!googleClient) googleClient = new OAuth2Client(config.googleClientId);
  return googleClient;
}

// Hook khusus tes: mengganti verifikasi Google tanpa jaringan.
let googleVerifierOverride = null;
export function setGoogleVerifierForTests(fn) {
  googleVerifierOverride = fn;
}

export async function verifyGoogleIdToken(idToken) {
  if (googleVerifierOverride) return googleVerifierOverride(idToken);
  const ticket = await getGoogleClient().verifyIdToken({ idToken, audience: config.googleClientId });
  const payload = ticket.getPayload();
  if (!payload?.sub) throw new Error('Google ID token tidak valid');
  if (!payload.email) throw new Error('Akun Google tidak memiliki email');
  if (payload.email_verified === false) throw new Error('Email Google belum diverifikasi');
  // azp memastikan token memang diterbitkan untuk aplikasi kita (bukan token curian dari app lain).
  if (payload.azp && payload.aud && payload.azp !== config.googleClientId) {
    throw new Error('Google ID token diterbitkan untuk client lain');
  }
  return {
    googleSub: payload.sub,
    email: payload.email,
    displayName: payload.name || payload.email.split('@')[0],
    photoUrl: payload.picture
  };
}

// ----------------------------- Middleware ----------------------------------

async function loadPrincipal(rawToken) {
  const claims = verifyToken(rawToken);
  if (!['access', 'device'].includes(claims.typ)) throw new Error('Invalid token type');
  const user = await User.findById(claims.sub);
  if (!user) throw new Error('User not found');
  let device = null;
  if (claims.deviceId) {
    device = await Device.findOne({ _id: claims.deviceId, userId: user._id, revokedAt: null });
    if (!device) throw new Error('Device revoked');
  }
  return { user, device, claims };
}

/** Untuk REST: wajib Bearer access/device token yang valid. */
export async function requireAuth(req, res, next) {
  try {
    const raw = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!raw) return res.status(401).json({ error: 'Token tidak ada' });
    const { user, device, claims } = await loadPrincipal(raw);
    req.user = user;
    req.device = device;
    req.tokenType = claims.typ;
    if (device) {
      Device.updateOne({ _id: device._id }, { lastSeenAt: new Date() }).catch(() => {});
    }
    next();
  } catch {
    res.status(401).json({ error: 'Token tidak valid atau kedaluwarsa' });
  }
}

/** Sama seperti requireAuth tapi opsional — dipakai untuk endpoint publik. */
export async function optionalAuth(req, _res, next) {
  try {
    const raw = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (raw) {
      const { user, device } = await loadPrincipal(raw);
      req.user = user;
      req.device = device;
    }
  } catch {
    /* abaikan: tetap diperlakukan sebagai anonim */
  }
  next();
}

/** Untuk WebSocket: memverifikasi token dan mengembalikan data sesi. */
export async function authenticateSocketToken(raw) {
  if (!raw || typeof raw !== 'string') throw new Error('Token kosong');
  const { user, device } = await loadPrincipal(raw);
  return { user, device };
}

export function publicUser(user) {
  return {
    id: String(user._id),
    username: user.username,
    usernameSet: Boolean(user.usernameSet),
    displayName: user.displayName,
    email: user.email,
    photoUrl: user.photoUrl,
    about: user.about,
    privacy: user.privacy,
    lastSeenAt: user.lastSeenAt
  };
}

export function publicDevice(device) {
  if (!device) return null;
  return {
    id: String(device._id),
    label: device.label,
    platform: device.platform,
    lastSeenAt: device.lastSeenAt,
    createdAt: device.createdAt
  };
}
