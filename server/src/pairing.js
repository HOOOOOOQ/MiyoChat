import crypto from 'node:crypto';
import { nanoid } from 'nanoid';
import { Pairing, Device } from './models.js';
import { config } from './config.js';
import { signDeviceToken } from './auth.js';

const hash = value => crypto.createHash('sha256').update(value).digest('hex');

export async function createPairing() {
  const token = nanoid(48);
  const expiresAt = new Date(Date.now() + config.pairingTtlSeconds * 1000);
  await Pairing.create({ tokenHash: hash(token), expiresAt, browserLabel: 'MiyoChat Web' });
  return { token, expiresAt, qrPayload: `miyochat://link?token=${token}` };
}

export async function approvePairing(token, user, label = 'MiyoChat Web') {
  const pairing = await Pairing.findOne({ tokenHash: hash(token), status: 'pending', expiresAt: { $gt: new Date() } });
  if (!pairing) throw new Error('Pairing code is invalid or expired');
  const device = await Device.create({ userId: user._id, label, platform: 'web', lastSeenAt: new Date() });
  pairing.userId = user._id;
  pairing.browserDeviceId = device._id;
  pairing.browserToken = signDeviceToken(user, device);
  pairing.status = 'approved';
  await pairing.save();
  return { ok: true };
}

export async function pairingStatus(token) {
  const pairing = await Pairing.findOne({ tokenHash: hash(token) });
  if (!pairing) return { status: 'expired' };
  if (pairing.expiresAt <= new Date() && pairing.status === 'pending') {
    pairing.status = 'expired'; await pairing.save();
  }
  if (pairing.status === 'approved') {
    const browserToken = pairing.browserToken;
    pairing.status = 'consumed';
    pairing.browserToken = undefined;
    await pairing.save();
    return { status: 'approved', browserToken };
  }
  return { status: pairing.status };
}
