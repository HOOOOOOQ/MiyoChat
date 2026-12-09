import mongoose from 'mongoose';

const { Schema, model } = mongoose;

// Nilai privasi yang SAH. Sebelumnya enum ini berisi nama field
// ('lastSeen','profilePhoto','about') sehingga nilai default 'everyone'
// ditolak oleh validator — akibatnya SETIAP pembuatan user gagal dengan
// "User validation failed". Ditemukan oleh tes integrasi di CI.
const PRIVACY_VALUES = ['everyone', 'contacts', 'nobody'];
const privacy = { type: String, enum: PRIVACY_VALUES, default: 'everyone' };

const userSchema = new Schema({
  googleSub: { type: String, unique: true, sparse: true, index: true },
  email: { type: String, lowercase: true, trim: true },
  displayName: { type: String, trim: true, maxlength: 80 },
  photoUrl: String,
  username: { type: String, lowercase: true, trim: true, unique: true, sparse: true, index: true },
  usernameSet: { type: Boolean, default: false },
  about: { type: String, maxlength: 200, default: 'Hai, saya memakai MiyoChat!' },
  privacy: {
    lastSeen: privacy,
    profilePhoto: privacy,
    about: privacy
  },
  lastSeenAt: Date,
  createdAt: { type: Date, default: Date.now }
});

const deviceSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', index: true },
  label: { type: String, default: 'Perangkat', maxlength: 60 },
  platform: { type: String, enum: ['android', 'ios', 'web', 'unknown'], default: 'unknown' },
  tokenVersion: { type: Number, default: 0 },
  lastSeenAt: Date,
  revokedAt: Date,
  createdAt: { type: Date, default: Date.now }
});
deviceSchema.index({ userId: 1, revokedAt: 1 });

// Kunci identitas E2EE per perangkat. Server hanya melihat kunci publik.
const deviceKeySchema = new Schema({
  deviceId: { type: Schema.Types.ObjectId, ref: 'Device', required: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  publicKey: { type: String, required: true },
  algorithm: { type: String, default: 'x25519' },
  createdAt: { type: Date, default: Date.now }
});
deviceKeySchema.index({ deviceId: 1 }, { unique: true });

// Refresh token: hanya hash SHA-256 yang disimpan, token asli tidak pernah masuk DB.
const refreshTokenSchema = new Schema({
  tokenHash: { type: String, required: true, unique: true, index: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  deviceId: { type: Schema.Types.ObjectId, ref: 'Device', required: true, index: true },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
  revokedAt: Date,
  replacedByHash: String,
  userAgent: String,
  ipHash: String,
  createdAt: { type: Date, default: Date.now }
});

const pairingSchema = new Schema({
  tokenHash: { type: String, unique: true, index: true },
  // secret polling terpisah: hanya browser yang membuat QR yang boleh melihat status.
  pollSecretHash: { type: String, required: true },
  status: {
    type: String,
    enum: ['pending', 'approved', 'consumed', 'rejected', 'expired'],
    default: 'pending'
  },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
  createdByIpHash: String,
  userId: { type: Schema.Types.ObjectId, ref: 'User' },
  browserDeviceId: { type: Schema.Types.ObjectId, ref: 'Device' },
  browserToken: String,
  browserLabel: { type: String, default: 'MiyoChat Web', maxlength: 60 },
  approvedAt: Date,
  createdAt: { type: Date, default: Date.now }
});
pairingSchema.index({ createdAt: 1 });

const conversationSchema = new Schema({
  type: { type: String, enum: ['direct', 'group'], default: 'direct' },
  participants: [{ type: Schema.Types.ObjectId, ref: 'User', index: true }],
  // kunci unik untuk mencegah duplikasi percakapan direct
  directKey: { type: String, unique: true, sparse: true, index: true },
  title: String,
  createdAt: { type: Date, default: Date.now },
  lastMessageAt: { type: Date, index: true }
});

const messageSchema = new Schema({
  conversationId: { type: Schema.Types.ObjectId, ref: 'Conversation', required: true, index: true },
  senderId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  senderDeviceId: { type: Schema.Types.ObjectId, ref: 'Device' },
  kind: { type: String, enum: ['text', 'media', 'system'], default: 'text' },

  // E2EE: ciphertext base64 per perangkat penerima. Server tidak bisa membacanya.
  // Map key = deviceId, value = { ciphertext, nonce, mac, version }.
  // `mac` wajib disimpan agar klien bisa memverifikasi integritas (AES-GCM).
  ciphertexts: {
    type: Map,
    of: new Schema(
      { ciphertext: String, nonce: String, mac: String, version: Number },
      { _id: false },
    ),
  },
  envelopeVersion: { type: Number, default: 1 },
  // Metadata non-rahasia untuk kebutuhan pratinjau/notifikasi generik.
  hint: { type: String, maxlength: 140 },
  hasMedia: { type: Boolean, default: false },

  clientMessageId: { type: String, maxlength: 80, index: true },
  deliveredTo: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  readBy: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  deliveredAt: Date,
  readAt: Date,
  createdAt: { type: Date, default: Date.now },
  editedAt: Date,
  deletedAt: Date
});
messageSchema.index({ conversationId: 1, createdAt: -1 });
// Idempoten: satu clientMessageId hanya boleh sekali per pengirim.
messageSchema.index({ senderId: 1, clientMessageId: 1 }, { unique: true, sparse: true });

// Status "sudah dibaca sampai pesan mana" per peserta — ringan untuk badge unread.
const readStateSchema = new Schema({
  conversationId: { type: Schema.Types.ObjectId, ref: 'Conversation', required: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  lastReadMessageId: { type: Schema.Types.ObjectId, ref: 'Message' },
  lastReadAt: Date,
  unreadCount: { type: Number, default: 0 }
});
readStateSchema.index({ conversationId: 1, userId: 1 }, { unique: true });

// Metadata file di disk privat. Nama file di disk = random, bukan nama asli.
const mediaSchema = new Schema({
  ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  conversationId: { type: Schema.Types.ObjectId, ref: 'Conversation', index: true },
  messageId: { type: Schema.Types.ObjectId, ref: 'Message', index: true },
  storedName: { type: String, required: true, unique: true },
  originalName: { type: String, maxlength: 200 },
  mime: { type: String, required: true },
  size: { type: Number, required: true },
  sha256: String,
  encrypted: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now }
});

// Token push FCM per perangkat; boleh lebih dari satu token per perangkat.
const deviceTokenSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  deviceId: { type: Schema.Types.ObjectId, ref: 'Device', index: true },
  token: { type: String, required: true, unique: true },
  platform: { type: String, default: 'android' },
  createdAt: { type: Date, default: Date.now },
  lastUsedAt: Date,
  failureCount: { type: Number, default: 0 }
});

export const User = model('User', userSchema);
export const Device = model('Device', deviceSchema);
export const DeviceKey = model('DeviceKey', deviceKeySchema);
export const RefreshToken = model('RefreshToken', refreshTokenSchema);
export const Pairing = model('Pairing', pairingSchema);
export const Conversation = model('Conversation', conversationSchema);
export const Message = model('Message', messageSchema);
export const ReadState = model('ReadState', readStateSchema);
export const Media = model('Media', mediaSchema);
export const DeviceToken = model('DeviceToken', deviceTokenSchema);
