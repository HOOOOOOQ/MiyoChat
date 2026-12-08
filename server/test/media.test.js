import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { sniffMatchesMime, guessMimeFromBuffer, signMedia, verifyMediaSignature } from '../src/media.js';
import { verifyToken } from '../src/auth.js';
import { normalizeIp } from '../src/middleware/rate-limits.js';

// Tes murni: magic bytes, HMAC media, normalisasi IP.

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const PDF = Buffer.from('%PDF-1.7\n');
const ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14]);

test('magic bytes: JPEG/PNG/PDF/ZIP dikenali dengan benar', () => {
  assert.equal(sniffMatchesMime(JPEG, 'image/jpeg'), true);
  assert.equal(sniffMatchesMime(PNG, 'image/png'), true);
  assert.equal(sniffMatchesMime(PDF, 'application/pdf'), true);
  assert.equal(sniffMatchesMime(ZIP, 'application/zip'), true);
  assert.equal(guessMimeFromBuffer(PNG), 'image/png');
  assert.equal(guessMimeFromBuffer(Buffer.from('teks biasa')), null);
});

test('magic bytes: file yang menyamar sebagai gambar ditolak', () => {
  const fakePng = Buffer.from('<script>alert(1)</script>');
  assert.equal(sniffMatchesMime(fakePng, 'image/png'), false);
});

test('magic bytes: tipe di luar whitelist ditolak', () => {
  assert.equal(sniffMatchesMime(Buffer.from('MZ'), 'application/x-msdownload'), false);
});

test('tanda tangan media: valid, kedaluwarsa, dan sig salah', () => {
  const id = '507f1f77bcf86cd799439011';
  const exp = Math.floor(Date.now() / 1000) + 60;
  const sig = signMedia(id, exp);
  assert.equal(verifyMediaSignature(id, exp, sig), true);
  assert.throws(() => verifyMediaSignature(id, exp, 'salah'), /tidak valid/);
  assert.throws(() => verifyMediaSignature(id, Math.floor(Date.now() / 1000) - 5, sig), /kedaluwarsa/);
  assert.throws(() => verifyMediaSignature('507f1f77bcf86cd799439012', exp, sig), /tidak valid/);
});

test('normalizeIp: IPv4 apa adanya, IPv6 ke /64', () => {
  assert.equal(normalizeIp('::ffff:203.0.113.5'), '203.0.113.5');
  assert.equal(normalizeIp('2001:db8:1234:5678:aaaa:bbbb:cccc:dddd'), '2001:db8:1234:5678::/64');
});

test('access token membawa typ access dan issuer miyochat', async () => {
  const { signAccessToken } = await import('../src/auth.js');
  const token = signAccessToken({ _id: '507f1f77bcf86cd799439011' }, '507f1f77bcf86cd799439012');
  const claims = verifyToken(token);
  assert.equal(claims.typ, 'access');
  assert.equal(claims.iss, 'miyochat');
  assert.equal(claims.deviceId, '507f1f77bcf86cd799439012');
  assert.ok(crypto.randomUUID());
});
