import { Conversation, Message, ReadState } from './models.js';
import { emitToUser, isUserOnline } from './realtime.js';

// ---------------------------------------------------------------------------
// Inti pengiriman pesan. Dipakai oleh REST (POST /messages) dan WebSocket.
// Server hanya menyimpan ciphertext: tidak pernah ada field plaintext.
// ---------------------------------------------------------------------------

const MAX_CIPHERTEXTS_PER_MESSAGE = 50;

/** Ubah Map ciphertexts Mongoose menjadi objek biasa untuk dikirim ke klien. */
export function toPlainCiphertexts(raw) {
  if (!raw) return {};
  if (raw instanceof Map) return Object.fromEntries(raw);
  if (typeof raw.toObject === 'function') return raw.toObject();
  return { ...raw };
}

/**
 * Simpan pesan dengan idempotensi berbasis (senderId, clientMessageId).
 * Mengembalikan { message, duplicate }.
 */
export async function persistMessage({ conversation, sender, payload }) {
  const existing = await Message.findOne({
    senderId: sender.id,
    clientMessageId: payload.clientMessageId
  });
  if (existing) return { message: existing, duplicate: true };

  const keys = Object.keys(payload.ciphertexts || {});
  if (keys.length === 0) throw Object.assign(new Error('Ciphertext kosong'), { status: 400 });
  if (keys.length > MAX_CIPHERTEXTS_PER_MESSAGE) {
    throw Object.assign(new Error('Terlalu banyak ciphertext perangkat'), { status: 400 });
  }

  const participantIds = new Set(conversation.participants.map(String));

  let message;
  try {
    message = await Message.create({
      conversationId: conversation._id,
      senderId: sender.id,
      senderDeviceId: sender.deviceId || null,
      kind: payload.kind || 'text',
      ciphertexts: payload.ciphertexts,
      envelopeVersion: 1,
      hint: payload.hint || undefined,
      hasMedia: Boolean(payload.hasMedia),
      clientMessageId: payload.clientMessageId,
      deliveredTo: [sender.id],
      readBy: [sender.id]
    });
  } catch (error) {
    // Race condition: request duplikat datang bersamaan → ambil yang sudah tersimpan.
    if (error?.code === 11000) {
      const raced = await Message.findOne({ senderId: sender.id, clientMessageId: payload.clientMessageId });
      if (raced) return { message: raced, duplicate: true };
    }
    throw error;
  }

  conversation.lastMessageAt = message.createdAt;
  await conversation.save();

  // Naikkan unreadCount penerima lain (dipakai badge di daftar chat).
  const recipients = [...participantIds].filter((id) => id !== String(sender.id));
  await Promise.all(
    recipients.map((userId) =>
      ReadState.updateOne(
        { conversationId: conversation._id, userId },
        { $inc: { unreadCount: 1 }, $setOnInsert: { lastReadAt: null } },
        { upsert: true }
      )
    )
  );
  // Pastikan pengirim punya ReadState (unread 0).
  await ReadState.updateOne(
    { conversationId: conversation._id, userId: sender.id },
    { $setOnInsert: { unreadCount: 0 } },
    { upsert: true }
  );

  return { message, duplicate: false };
}

/** Tandai pesan (dan semua sebelumnya) sudah sampai ke perangkat user. */
export async function markDelivered({ conversationId, userId, messageId }) {
  const filter = { _id: messageId, conversationId, senderId: { $ne: userId } };
  const message = await Message.findOne(filter).select('deliveredTo deliveredAt createdAt');
  if (!message) return 0;
  if (!message.deliveredTo.some((id) => String(id) === String(userId))) {
    message.deliveredTo.push(userId);
  }
  message.deliveredAt = message.deliveredAt || new Date();
  await message.save();
  // Semua pesan yang lebih lama juga dianggap terkirim.
  await Message.updateMany(
    {
      conversationId,
      senderId: { $ne: userId },
      createdAt: { $lte: message.createdAt },
      deliveredTo: { $ne: userId }
    },
    { $addToSet: { deliveredTo: userId }, $set: { deliveredAt: new Date() } }
  );
  return message.deliveredTo.length;
}

/**
 * Tandai percakapan sudah dibaca sampai messageId (atau semua pesan terbaru).
 * Mengembalikan daftar peserta untuk broadcast.
 */
export async function markRead({ conversationId, userId, messageId }) {
  const conversation = await Conversation.findById(conversationId).select('participants').lean();
  if (!conversation) throw Object.assign(new Error('Percakapan tidak ditemukan'), { status: 404 });

  let target = null;
  if (messageId) {
    target = await Message.findOne({ _id: messageId, conversationId }).select('createdAt').lean();
  } else {
    target = await Message.findOne({ conversationId }).sort({ createdAt: -1 }).select('createdAt').lean();
  }
  const cutoff = target?.createdAt || new Date();

  await Message.updateMany(
    {
      conversationId,
      senderId: { $ne: userId },
      createdAt: { $lte: cutoff },
      readBy: { $ne: userId }
    },
    { $addToSet: { readBy: userId }, $set: { readAt: new Date() } }
  );

  const lastReadAt = new Date();
  await ReadState.updateOne(
    { conversationId, userId },
    {
      $set: {
        lastReadAt,
        unreadCount: 0,
        ...(messageId ? { lastReadMessageId: messageId } : {})
      }
    },
    { upsert: true }
  );

  return {
    participants: conversation.participants.map(String),
    lastReadAt: lastReadAt.toISOString(),
    unreadCount: 0
  };
}

export function wireMessage(message, viewerDeviceId) {
  const obj = message.toObject ? message.toObject() : message;
  return {
    id: String(obj._id),
    conversationId: String(obj.conversationId),
    senderId: String(obj.senderId),
    senderDeviceId: obj.senderDeviceId ? String(obj.senderDeviceId) : null,
    kind: obj.kind || 'text',
    // hanya ciphertext untuk perangkat penonton; perangkat lain tidak perlu tahu
    ciphertext: viewerDeviceId ? toPlainCiphertexts(obj.ciphertexts)[String(viewerDeviceId)] || null : null,
    hasMedia: Boolean(obj.hasMedia),
    hint: obj.hint || null,
    clientMessageId: obj.clientMessageId || null,
    deliveredBy: (obj.deliveredTo || []).map(String),
    readBy: (obj.readBy || []).map(String),
    createdAt: obj.createdAt,
    deletedAt: obj.deletedAt || null
  };
}



