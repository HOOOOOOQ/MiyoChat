import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import {
  connectTestDatabase,
  resetDatabase,
  disconnectTestDatabase,
  databaseAvailable,
  databaseUnavailableReason
} from './helpers/test-db.js';
import { auth, createUserWithDevice, fakeCiphertext, signInViaApi, fakePublicKey } from './helpers/fixtures.js';

// ---------------------------------------------------------------------------
// Tes integrasi REST. Dijalankan bila MongoDB tersedia (MONGO_TEST_URI atau
// mongodb-memory-server). Bila tidak ada MongoDB, tes di-skip dengan alasan
// yang dicetak — tidak pernah dilaporkan "lulus" secara palsu.
// ---------------------------------------------------------------------------

const { createApp } = await import('../src/app.js');
const { Conversation } = await import('../src/models.js');

const app = createApp({ withRateLimit: false });
let ready = false;

before(async () => {
  await connectTestDatabase();
  ready = databaseAvailable();
  if (!ready) {
    console.warn(`\n[SKIP] Tes integrasi dilewati — MongoDB tidak tersedia: ${databaseUnavailableReason()}`);
    console.warn('[SKIP] Jalankan dengan MONGO_TEST_URI=mongodb://127.0.0.1:27017/miyochat_test npm test\n');
  }
});

after(async () => {
  await disconnectTestDatabase();
});

beforeEach(async () => {
  if (ready) await resetDatabase();
});

test('GET /api/health mengembalikan status dan feature flag', async (t) => {
  const res = await request(app).get('/api/health');
  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.features.e2ee, 'x25519+aes-256-gcm');
});

test('POST /api/auth/google membuat user + perangkat + refresh token', async (t) => {
  if (!ready) return t.skip('MongoDB tidak tersedia');
  const res = await signInViaApi(app, { username: 'alice', email: 'alice@example.com' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.ok(res.body.accessToken);
  assert.ok(res.body.refreshToken);
  // Klien di sini TIDAK mengirim username, jadi server wajib meminta user
  // memilih username (app punya UsernameScreen). Nilai `false` justru salah:
  // alur /auth/username tidak akan pernah dijalankan.
  assert.equal(
    res.body.needsUsername,
    true,
    `needsUsername seharusnya true untuk user baru; user=${JSON.stringify(res.body.user)}`,
  );
  assert.equal(res.body.e2ee.deviceId.length, 24);
});

test('refresh token: rotasi, token lama tidak bisa dipakai lagi, deteksi reuse', async (t) => {
  if (!ready) return t.skip('MongoDB tidak tersedia');
  const login = await signInViaApi(app, { username: 'bob', email: 'bob@example.com' });
  const first = login.body.refreshToken;

  const rotated = await request(app).post('/api/auth/refresh').send({ refreshToken: first });
  assert.equal(rotated.status, 200, JSON.stringify(rotated.body));
  assert.notEqual(rotated.body.refreshToken, first);
  const second = rotated.body.refreshToken;

  // Token lama dipakai ulang → 401 dan sesi perangkat dicabut seluruhnya.
  const reuse = await request(app).post('/api/auth/refresh').send({ refreshToken: first });
  assert.equal(reuse.status, 401);

  const afterReuse = await request(app).post('/api/auth/refresh').send({ refreshToken: second });
  assert.equal(afterReuse.status, 401, 'token anak juga harus dicabut setelah terdeteksi reuse');
});

test('endpoint terproteksi menolak tanpa token dan ObjectId tidak valid -> 400', async (t) => {
  if (!ready) return t.skip('MongoDB tidak tersedia');
  const anon = await request(app).get('/api/conversations');
  assert.equal(anon.status, 401);

  const alice = await createUserWithDevice({ username: 'carol', email: 'carol@example.com' });
  const bad = await request(app).get('/api/conversations/not-an-object-id/messages').set(auth(alice.accessToken));
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /tidak valid/);
});

test('pairing: QR dibuat dengan secret polling terpisah, disetujui HP, token diambil sekali', async (t) => {
  if (!ready) return t.skip('MongoDB tidak tersedia');
  const alice = await createUserWithDevice({ username: 'dave', email: 'dave@example.com' });

  const created = await request(app).post('/api/devices/pairing').send({ label: 'Chrome di Android' });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const { token, pollSecret, qrPayload } = created.body;
  assert.ok(token && pollSecret);
  assert.match(qrPayload, /^miyochat:\/\/link\?token=/);

  // Polling tanpa secret ditolak (QR tidak bisa dipantau orang lain).
  const noSecret = await request(app).get(`/api/devices/pairing/${token}`);
  assert.equal(noSecret.status, 400);

  const wrongSecret = await request(app).get(`/api/devices/pairing/${token}?secret=${'x'.repeat(30)}`);
  assert.equal(wrongSecret.status, 403);

  const approved = await request(app)
    .post('/api/devices/pairing/approve')
    .set(auth(alice.accessToken))
    .send({ token, label: 'Chrome di Android', platform: 'web' });
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  assert.equal(approved.body.device.label, 'Chrome di Android');

  const polled = await request(app).get(`/api/devices/pairing/${token}?secret=${pollSecret}`);
  assert.equal(polled.status, 200);
  assert.equal(polled.body.status, 'approved');
  assert.ok(polled.body.browserToken);

  // Sekali pakai: polling kedua tidak lagi mengembalikan token.
  const second = await request(app).get(`/api/devices/pairing/${token}?secret=${pollSecret}`);
  assert.equal(second.body.status, 'consumed');
  assert.equal(second.body.browserToken, undefined);
});

test('pesan: idempoten via clientMessageId, ciphertext per perangkat, read receipt', async (t) => {
  if (!ready) return t.skip('MongoDB tidak tersedia');
  const alice = await createUserWithDevice({ username: 'erin', email: 'erin@example.com' });
  const bob = await createUserWithDevice({ username: 'frank', email: 'frank@example.com' });

  const conversation = await request(app)
    .post('/api/conversations/direct')
    .set(auth(alice.accessToken))
    .send({ username: 'frank' });
  assert.equal(conversation.status, 200, JSON.stringify(conversation.body));
  const conversationId = conversation.body.conversation.id;

  // Percakapan direct tidak boleh terduplikasi.
  const again = await request(app)
    .post('/api/conversations/direct')
    .set(auth(alice.accessToken))
    .send({ username: 'frank' });
  assert.equal(again.body.conversation.id, conversationId);
  assert.equal(await Conversation.countDocuments({}), 1);

  const body = {
    conversationId,
    clientMessageId: 'client-abc-123',
    hint: 'media',
    ciphertexts: {
      [String(alice.device._id)]: fakeCiphertext(1),
      [String(bob.device._id)]: fakeCiphertext(2)
    }
  };
  const sent = await request(app).post('/api/messages').set(auth(alice.accessToken)).send(body);
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  const messageId = sent.body.message.id;

  // Server hanya menyimpan ciphertext — tidak ada field teks.
  assert.equal(sent.body.message.ciphertext.ciphertext.length > 0, true);
  assert.equal(sent.body.message.text, undefined);

  const duplicate = await request(app).post('/api/messages').set(auth(alice.accessToken)).send(body);
  assert.equal(duplicate.status, 200);
  assert.equal(duplicate.body.duplicate, true);
  assert.equal(duplicate.body.message.id, messageId);

  // Bob melihat ciphertext milik perangkatnya saja.
  const bobView = await request(app)
    .get(`/api/conversations/${conversationId}/messages`)
    .set(auth(bob.accessToken));
  assert.equal(bobView.status, 200);
  assert.equal(bobView.body.messages.length, 1);
  assert.equal(bobView.body.messages[0].ciphertext.ciphertext, fakeCiphertext(2).ciphertext);

  // Read receipt dari Bob.
  const read = await request(app)
    .post(`/api/conversations/${conversationId}/read`)
    .set(auth(bob.accessToken))
    .send({ messageId });
  assert.equal(read.status, 200);
  assert.equal(read.body.ok, true);

  // Daftar percakapan Alice menampilkan badge unread 0 setelah Bob membaca,
  // sedangkan Bob punya 0 unread juga.
  const list = await request(app).get('/api/conversations').set(auth(alice.accessToken));
  assert.equal(list.status, 200);
  assert.equal(list.body.conversations.length, 1);
  assert.equal(list.body.conversations[0].lastMessage.ciphertext.ciphertext.length > 0, true);
  assert.ok(list.body.conversations[0].lastMessage.readBy.includes(String(bob.user._id)));
});

test('pesan: pengguna bukan peserta tidak bisa mengirim/membaca', async (t) => {
  if (!ready) return t.skip('MongoDB tidak tersedia');
  const alice = await createUserWithDevice({ username: 'grace', email: 'grace@example.com' });
  const bob = await createUserWithDevice({ username: 'heidi', email: 'heidi@example.com' });
  const eve = await createUserWithDevice({ username: 'ivan', email: 'ivan@example.com' });

  const conversation = await request(app)
    .post('/api/conversations/direct')
    .set(auth(alice.accessToken))
    .send({ username: 'heidi' });
  const conversationId = conversation.body.conversation.id;

  const intruder = await request(app)
    .get(`/api/conversations/${conversationId}/messages`)
    .set(auth(eve.accessToken));
  assert.equal(intruder.status, 404);

  const sendAttempt = await request(app)
    .post('/api/messages')
    .set(auth(eve.accessToken))
    .send({
      conversationId,
      clientMessageId: 'client-eve-1',
      ciphertexts: { [String(bob.device._id)]: fakeCiphertext(3) }
    });
  assert.equal(sendAttempt.status, 404);
});

test('media: tanda tangan URL wajib dan berumur pendek', async (t) => {
  if (!ready) return t.skip('MongoDB tidak tersedia');
  const alice = await createUserWithDevice({ username: 'judy', email: 'judy@example.com' });
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);

  const upload = await request(app)
    .post('/api/media')
    .set(auth(alice.accessToken))
    .attach('file', png, { filename: 'foto.png', contentType: 'image/png' });
  assert.equal(upload.status, 201, JSON.stringify(upload.body));
  const { mediaId, url } = upload.body;
  assert.match(url, /exp=\d+&sig=/);

  // Tanpa exp/sig: 400 (validasi) atau 403 (tanda tangan) — keduanya menolak.
  const unsigned = await request(app).get(`/api/media/${mediaId}`);
  assert.ok([400, 403].includes(unsigned.status), `status tak terduga: ${unsigned.status}`);

  const signed = await request(app).get(new URL(url).pathname + new URL(url).search);
  assert.equal(signed.status, 200);
  assert.equal(signed.headers['content-type'], 'image/png');

  const tamperedPath = url.replace('sig=', 'sig=x');
  const tampered = await request(app).get(new URL(tamperedPath).pathname + new URL(tamperedPath).search);
  assert.equal(tampered.status, 403);

  // File menyamar sebagai PNG harus ditolak.
  const fake = await request(app)
    .post('/api/media')
    .set(auth(alice.accessToken))
    .attach('file', Buffer.from('bukan png sama sekali'), { filename: 'evil.png', contentType: 'image/png' });
  assert.equal(fake.status, 400);
});

test('kunci E2EE: registrasi per perangkat dan daftar kunci peserta', async (t) => {
  if (!ready) return t.skip('MongoDB tidak tersedia');
  const alice = await createUserWithDevice({ username: 'ken', email: 'ken@example.com' });
  const bob = await createUserWithDevice({ username: 'laura', email: 'laura@example.com' });
  const conversation = await request(app)
    .post('/api/conversations/direct')
    .set(auth(alice.accessToken))
    .send({ username: 'laura' });
  const conversationId = conversation.body.conversation.id;

  const rotated = await request(app)
    .put(`/api/devices/${alice.device._id}/key`)
    .set(auth(alice.accessToken))
    .send({ publicKey: fakePublicKey(7) });
  assert.equal(rotated.status, 200, JSON.stringify(rotated.body));

  const keys = await request(app).get(`/api/e2ee/keys?conversationId=${conversationId}`).set(auth(alice.accessToken));
  assert.equal(keys.status, 200);
  const deviceIds = keys.body.keys.map((k) => k.deviceId);
  assert.ok(deviceIds.includes(String(alice.device._id)));
  assert.ok(deviceIds.includes(String(bob.device._id)));
});

test('username: validasi format dan duplikat', async (t) => {
  if (!ready) return t.skip('MongoDB tidak tersedia');
  // 'mia' sudah dipakai alice.
  await createUserWithDevice({ username: 'mia', email: 'mia@example.com' });

  // Uji duplikat HARUS dari user lain yang belum punya username. Sebelumnya
  // memakai alice sendiri — server mengembalikan 200 karena username sama
  // dengan miliknya sendiri (bukan duplikat), lalu tes gagal tanpa alasan jelas.
  const bob = await createUserWithDevice({ username: 'bobby', email: 'bob@example.com' });
  const dup = await request(app).post('/api/auth/username').set(auth(bob.accessToken)).send({ username: 'mia' });
  assert.equal(dup.status, 409);

  // Alur ambil username pertama kali → 200.
  const bob2 = await createUserWithDevice({ username: 'bob2', email: 'bob2@example.com' });
  const first = await request(app).post('/api/auth/username').set(auth(bob2.accessToken)).send({ username: 'miyo_baru' });
  assert.equal(first.status, 200);

  const invalid = await request(app).post('/api/auth/username').set(auth(bob.accessToken)).send({ username: 'x' });
  assert.equal(invalid.status, 400);
});
