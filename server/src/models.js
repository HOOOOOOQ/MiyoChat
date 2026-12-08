import mongoose from 'mongoose';

const { Schema, model } = mongoose;

const userSchema = new Schema({
  googleSub: { type: String, unique: true, sparse: true, index: true },
  email: { type: String, lowercase: true, trim: true },
  displayName: { type: String, trim: true, maxlength: 80 },
  photoUrl: String,
  username: { type: String, lowercase: true, trim: true, unique: true, sparse: true, index: true },
  usernameSet: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now }
});

const deviceSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', index: true },
  label: { type: String, default: 'Browser' },
  platform: String,
  tokenVersion: { type: Number, default: 0 },
  lastSeenAt: Date,
  revokedAt: Date,
  createdAt: { type: Date, default: Date.now }
});

const pairingSchema = new Schema({
  tokenHash: { type: String, unique: true, index: true },
  status: { type: String, enum: ['pending', 'approved', 'consumed', 'expired', 'rejected'], default: 'pending' },
  expiresAt: { type: Date, index: { expires: 0 } },
  userId: { type: Schema.Types.ObjectId, ref: 'User' },
  browserDeviceId: { type: Schema.Types.ObjectId, ref: 'Device' },
  browserToken: String,
  browserLabel: { type: String, default: 'MiyoChat Web' }
});

const conversationSchema = new Schema({
  type: { type: String, enum: ['direct', 'group'], default: 'direct' },
  participants: [{ type: Schema.Types.ObjectId, ref: 'User', index: true }],
  title: String,
  createdAt: { type: Date, default: Date.now },
  lastMessageAt: Date
});

const messageSchema = new Schema({
  conversationId: { type: Schema.Types.ObjectId, ref: 'Conversation', index: true },
  senderId: { type: Schema.Types.ObjectId, ref: 'User', index: true },
  text: { type: String, maxlength: 10000 },
  clientMessageId: String,
  createdAt: { type: Date, default: Date.now },
  readBy: [{ type: Schema.Types.ObjectId, ref: 'User' }]
});
messageSchema.index({ conversationId: 1, createdAt: -1 });

export const User = model('User', userSchema);
export const Device = model('Device', deviceSchema);
export const Pairing = model('Pairing', pairingSchema);
export const Conversation = model('Conversation', conversationSchema);
export const Message = model('Message', messageSchema);
