import request from 'supertest';
import { Device, DeviceKey, User } from '../../src/models.js';
import { issueSession } from '../../src/auth.js';

// Data uji: dua pengguna dengan satu perangkat masing-masing + kunci publik palsu.

export function fakePublicKey(seed) {
  // 32 byte base64 yang deterministik untuk uji (bukan kunci kriptografis nyata).
  return Buffer.alloc(32, seed).toString('base64');
}

export function fakeCiphertext(seed) {
  return {
    ciphertext: Buffer.from(`ciphertext-${seed}`).toString('base64').padEnd(24, 'A'),
    nonce: Buffer.alloc(12, seed % 256).toString('base64'),
    version: 1
  };
}

export async function createUserWithDevice({ username, email, label = 'Test Device', platform = 'android' }) {
  const user = await User.create({
    googleSub: `sub-${username}`,
    email,
    displayName: username,
    username,
    usernameSet: true
  });
  const device = await Device.create({ userId: user._id, label, platform, lastSeenAt: new Date() });
  await DeviceKey.create({ userId: user._id, deviceId: device._id, publicKey: fakePublicKey(user._id.toString().length) });
  const session = await issueSession(user, device, { userAgent: 'test' });
  return { user, device, accessToken: session.accessToken, refreshToken: session.refreshToken };
}

export function auth(token) {
  return { Authorization: `Bearer ${token}` };
}

export async function signInViaApi(app, { username, email }) {
  const { setGoogleVerifierForTests } = await import('../../src/auth.js');
  setGoogleVerifierForTests(async () => ({
    googleSub: `sub-${username}`,
    email,
    displayName: username,
    photoUrl: null
  }));
  const response = await request(app)
    .post('/api/auth/google')
    .send({ idToken: 'x'.repeat(40), device: { label: 'Test Device', platform: 'android' } });
  setGoogleVerifierForTests(null);
  return response;
}
