import test from 'node:test';
import assert from 'node:assert/strict';
import { ciphertextMap, googleAuthSchema, sendMessageSchema, usernameSchema } from '../src/validate.js';
import { assertObjectId } from '../src/errors.js';

// Tes murni: tidak memerlukan database/jaringan.

test('usernameSchema: menerima format valid dan menormalkan huruf besar', () => {
  assert.equal(usernameSchema.parse('  MiYo_01 '), 'miyo_01');
});

test('usernameSchema: menolak karakter/panjang tidak valid', () => {
  for (const bad of ['ab', 'a'.repeat(21), 'miyo chat', 'miyo-chat', '@miyo']) {
    assert.throws(() => usernameSchema.parse(bad), /Username/);
  }
});

test('sendMessageSchema: mewajibkan ciphertext dan clientMessageId', () => {
  const base = {
    conversationId: '507f1f77bcf86cd799439011',
    ciphertexts: {
      '507f1f77bcf86cd799439012': { ciphertext: 'AAAAAAAAAAAAAAAAAAAAAA==', nonce: 'AAAAAAAAAAAAAAAA', version: 1 }
    },
    clientMessageId: 'client-msg-1'
  };
  const parsed = sendMessageSchema.parse(base);
  assert.equal(parsed.kind, 'text');
  assert.throws(() => sendMessageSchema.parse({ ...base, ciphertexts: {} }), /Minimal satu ciphertext/);
  assert.throws(() => sendMessageSchema.parse({ ...base, clientMessageId: 'abc' }), /clientMessageId/);
});

test('ciphertextMap: menolak kunci yang bukan ObjectId', () => {
  assert.throws(() =>
    ciphertextMap.parse({ 'not-an-id': { ciphertext: 'AAAAAAAAAAAAAAAAAAAAAA==', nonce: 'AAAAAAAAAAAAAAAA' } })
  );
});

test('googleAuthSchema: platform default android', () => {
  const parsed = googleAuthSchema.parse({ idToken: 'x'.repeat(30) });
  assert.equal(parsed.device, undefined);
  const withDevice = googleAuthSchema.parse({ idToken: 'x'.repeat(30), device: { label: 'HP' } });
  assert.equal(withDevice.device.platform, 'android');
});

test('assertObjectId: menolak id sembarang (mencegah CastError 500)', () => {
  assert.equal(assertObjectId('507f1f77bcf86cd799439011'), '507f1f77bcf86cd799439011');
  for (const bad of ['', '123', 'zzzzzzzzzzzzzzzzzzzzzzzz', null, undefined]) {
    assert.throws(() => assertObjectId(bad), /tidak valid/);
  }
});
