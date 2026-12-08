import { Router } from 'express';
import { Conversation, Message, ReadState } from '../models.js';
import { requireAuth } from '../auth.js';
import { asyncHandler, notFound } from '../errors.js';
import { assertObjectId } from '../errors.js';
import { markDelivered, markRead, persistMessage, wireMessage } from '../messages.js';
import { emitToUser } from '../realtime.js';
import { sendGenericPush } from '../push.js';
import { sendMessageSchema, withValidation } from '../validate.js';
import { writeRateLimit } from '../middleware/rate-limits.js';

// ---------------------------------------------------------------------------
// Pengiriman pesan via REST (fallback ketika WebSocket terputus).
// Logika inti sama dengan jalur WS: idempoten, ciphertext-only, fan-out status.
// ---------------------------------------------------------------------------

export const messagesRouter = Router();

messagesRouter.post(
  '/messages',
  requireAuth,
  writeRateLimit,
  withValidation(async (req, res) => {
    const payload = sendMessageSchema.parse(req.body ?? {});
    const conversation = await Conversation.findOne({
      _id: payload.conversationId,
      participants: req.user._id
    });
    if (!conversation) throw notFound('Percakapan tidak ditemukan');

    const { message, duplicate } = await persistMessage({
      conversation,
      sender: { id: req.user._id, deviceId: req.device?._id },
      payload
    });

    const recipients = conversation.participants.map(String).filter((id) => id !== String(req.user._id));
    const wireViewer = req.device?._id;

    if (!duplicate) {
      // Kirim ke perangkat lain pengirim + semua peserta.
      emitToUser(req.user._id, 'chat:receive', {
        message: wireMessage(message, wireViewer)
      });
      for (const recipientId of recipients) {
        const deliveredCount = emitToUser(recipientId, 'chat:receive', {
          message: wireMessage(message, null) // ciphertext dikirim per perangkat di klien via WS
        });
        if (deliveredCount > 0) {
          await markDelivered({ conversationId: conversation._id, userId: recipientId, messageId: message._id });
        }
        await sendGenericPush({ userId: recipientId, conversationId: conversation._id });
      }
    }

    res.status(duplicate ? 200 : 201).json({
      message: wireMessage(message, wireViewer),
      duplicate
    });
  })
);

/** Tandai beberapa pesan sekaligus sudah sampai (dipakai saat reconnect). */
messagesRouter.post(
  '/messages/delivered',
  requireAuth,
  asyncHandler(async (req, res) => {
    const conversationId = assertObjectId(req.body?.conversationId, 'conversationId');
    const messageId = assertObjectId(req.body?.messageId, 'messageId');
    const count = await markDelivered({ conversationId, userId: req.user._id, messageId });
    emitToUser(req.body?.senderId || '', 'message:delivered', {
      conversationId,
      messageId,
      userId: String(req.user._id)
    });
    res.json({ ok: true, count });
  })
);

/** Cari pesan berdasarkan clientMessageId (rekonsiliasi setelah offline). */
messagesRouter.get(
  '/messages/by-client-id/:clientMessageId',
  requireAuth,
  asyncHandler(async (req, res) => {
    const clientMessageId = String(req.params.clientMessageId || '').slice(0, 80);
    const message = await Message.findOne({ senderId: req.user._id, clientMessageId }).lean();
    if (!message) throw notFound('Pesan tidak ditemukan');
    res.json({ message: wireMessage(message, req.device?._id) });
  })
);
