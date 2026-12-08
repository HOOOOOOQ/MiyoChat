import jwt from 'jsonwebtoken';
import { OAuth2Client } from 'google-auth-library';
import { config } from './config.js';
import { Device, User } from './models.js';

const googleClient = new OAuth2Client(config.googleClientId);

export function signAccessToken(user, deviceId = null) {
  return jwt.sign({ sub: String(user._id), deviceId: deviceId ? String(deviceId) : null, typ: 'access' },
    config.jwtSecret, { expiresIn: config.accessTtl, issuer: 'miyochat' });
}
export function signDeviceToken(user, device) {
  return jwt.sign({ sub: String(user._id), deviceId: String(device._id), typ: 'device' },
    config.jwtSecret, { expiresIn: config.deviceTtl, issuer: 'miyochat' });
}
export function verifyToken(token) {
  return jwt.verify(token, config.jwtSecret, { issuer: 'miyochat' });
}
export async function verifyGoogleIdToken(idToken) {
  const ticket = await googleClient.verifyIdToken({ idToken, audience: config.googleClientId });
  const p = ticket.getPayload();
  if (!p?.sub || !p.email || !p.email_verified) throw new Error('Google account email is not verified');
  return { googleSub: p.sub, email: p.email, displayName: p.name || p.email.split('@')[0], photoUrl: p.picture };
}
export async function requireAuth(req, res, next) {
  try {
    const raw = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!raw) return res.status(401).json({ error: 'Missing bearer token' });
    const claims = verifyToken(raw);
    if (!['access', 'device'].includes(claims.typ)) return res.status(401).json({ error: 'Invalid token type' });
    const user = await User.findById(claims.sub);
    if (!user) return res.status(401).json({ error: 'User not found' });
    if (claims.deviceId) {
      const device = await Device.findOne({ _id: claims.deviceId, userId: user._id, revokedAt: null });
      if (!device) return res.status(401).json({ error: 'Device revoked' });
      req.device = device;
    }
    req.user = user;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}
