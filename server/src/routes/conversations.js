import { Router } from 'express';
import mongoose from 'mongoose';
import { Conversation, Message, ReadState, User } from '../models.js';
import { requireAuth, publicUser } from '../auth.js';
import { asyncHandler, badRequest, notFound } from '../errors.js';
import { toHttpError } from '../validate.js';
import { assertObjectId } from '../errors.js';
import { emitToUser } from '../realtime.js';
import { markRead, toPlainCiphertexts, wireMessage } from '../messages.js';
import { usernameSchema } from '../validate.js';

export const conversationsRouter = Router();

// ---------------------------------------------------------------------------
// Daftar chat dengan pesan terakhir (hanya ciphertext untuk perangkat peminta),
// badge unread, pencarian lawan bicara, dan pagination cursor.
// ---------------------------------------------------------------------------

const DIRECT_KEY = (a, b) => [String(a), String(b)].sort().join(':');

conversationsRouter.post(
  '/conversations/direct',
  requireAuth,
  asyncHandler(async (req, res) => {
    let username;
    try {
      username = usernameSchema.parse(String(req.body?.username || ''));
    } catch (error) {
      throw toHttpError(error);
    }

    const other = await User.findOne({ username, usernameSet: true });
    if (!other) throw notFound('Pengguna tidak ditemukan');
    if (String(other._id) === String(req.user._id)) throw badRequest('Tidak bisa mengobrol dengan diri sendiri');

    const directKey = DIRECT_KEY(req.user._id, other._id);
    let conversation = await Conversation.findOne({ directKey });
    if (!conversation) {
      try {
        conversation = await Conversation.create({
          type: 'direct',
          participants: [req.user._id, other._id],
          directKey,
          lastMessageAt: new Date()
        });
      } catch (error) {
        if (error?.code === 11000) conversation = await Conversation.findOne({ directKey });
        else throw toHttpError(error);
      }
    }
    res.json({
      conversation: {
        id: String(conversation._id),
        type: conversation.type,
        createdAt: conversation.createdAt,
        peer: publicUser(other)
      }
    });
  })
);

/** Cari pengguna berdasarkan username (prefix, maks 10 hasil). */
conversationsRouter.get(
  '/users/search',
  requireAuth,
  asyncHandler(async (req, res) => {
    const query = String(req.query.q || '').trim().toLowerCase();
    if (query.length < 2) throw badRequest('Minimal 2 karakter');
    const users = await User.find({
      _id: { $ne: req.user._id },
      usernameSet: true,
      username: { $regex: `^${query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}` }
    })
      .limit(10)
      .select('username displayName photoUrl about usernameSet')
      .lean();
    res.json({
      users: users.map((u) => ({
        id: String(u._id),
        username: u.username,
        displayName: u.displayName,
        photoUrl: u.photoUrl,
        about: u.about
      }))
    });
  })
);

/** Daftar percakapan: peer, pesan terakhir terdekripsi di klien, unread count. */
conversationsRouter.get(
  '/conversations',
  requireAuth,
  asyncHandler(async (req, res) => {
    const rows = await Conversation.find({ participants: req.user._id })
      .sort({ lastMessageAt: -1, createdAt: -1 })
      .limit(100)
      .lean();
    if (rows.length === 0) return res.json({ conversations: [] });

    const conversationIds = rows.map((c) => c._id);
    const peerIds = [...new Set(rows.flatMap((c) => c.participants.map(String)))].filter(
      (id) => id !== String(req.user._id)
    );
    const peers = await User.find({ _id: { $in: peerIds } })
      .select('username displayName photoUrl about lastSeenAt usernameSet')
      .lean();
    const peerById = new Map(peers.map((p) => [String(p._id), p]));

    const lastMessages = await Message.aggregate([
      { $match: { conversationId: { $in: conversationIds } } },
      { $sort: { conversationId: 1, createdAt: -1 } },
      { $group: { _id: '$conversationId', doc: { $first: '$$ROOT' } } }
    ]);
    const lastByConversation = new Map(lastMessages.map((row) => [String(row._id), row.doc]));

    const readStates = await ReadState.find({ conversationId: { $in: conversationIds }, userId: req.user._id }).lean();
    const unreadByConversation = new Map(readStates.map((r) => [String(r.conversationId), r.unreadCount || 0]));

    const viewerDeviceId = req.device ? String(req.device._id) : null;
    res.json({
      conversations: rows.map((c) => {
        const peerId = c.participants.map(String).find((id) => id !== String(req.user._id));
        const peer = peerId ? peerById.get(peerId) : null;
        const last = lastByConversation.get(String(c._id));
        let lastMessage = null;
        if (last) {
          const cipherMap = toPlainCiphertexts(last.ciphertexts);
          const cipher = viewerDeviceId ? cipherMap[viewerDeviceId] : undefined;
          lastMessage = {
            id: String(last._id),
            senderId: String(last.senderId),
            kind: last.kind || 'text',
            hint: last.hint || null,
            hasMedia: Boolean(last.hasMedia),
            ciphertext: cipher || null,
            createdAt: last.createdAt,
            readBy: (last.readBy || []).map(String),
            deliveredBy: (last.deliveredTo || []).map(String)
          };
        }
        return {
          id: String(c._id),
          type: c.type,
          createdAt: c.createdAt,
          lastMessageAt: c.lastMessageAt || c.createdAt,
          unreadCount: unreadByConversation.get(String(c._id)) || 0,
          peer: peer
            ? {
                id: String(peer._id),
                username: peer.username,
                displayName: peer.displayName,
                photoUrl: peer.photoUrl,
                about: peer.about,
                lastSeenAt: peer.lastSeenAt || null
              }
            : null,
          lastMessage
        };
      })
    });
  })
);

/**
 * Detail percakapan + daftar kunci publik perangkat peserta.
 * Klien memakai daftar ini untuk fan-out enkripsi sebelum mengirim pesan.
 */
conversationsRouter.get(
  '/conversations/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const conversationId = assertObjectId(req.params.id, 'conversationId');
    const conversation = await Conversation.findOne({ _id: conversationId, participants: req.user._id }).lean();
    if (!conversation) throw notFound('Percakapan tidak ditemukan');
    const peers = await User.find({
      _id: { $in: conversation.participants },
      _id: { $ne: req.user._id }
    })
      .select('username displayName photoUrl about lastSeenAt')
      .lean();
    const { recipientKeysForConversation } = await import('../device-keys.js');
    const keys = await recipientKeysForConversation({ conversationId, userId: req.user._id });
    res.json({
      conversation: {
        id: String(conversation._id),
        type: conversation.type,
        createdAt: conversation.createdAt,
        participants: conversation.participants.map(String)
      },
      peers: peers.map((p) => ({
        id: String(p._id),
        username: p.username,
        displayName: p.displayName,
        photoUrl: p.photoUrl,
        about: p.about,
        lastSeenAt: p.lastSeenAt || null
      })),
      e2ee: { algorithm: 'x25519+aes-256-gcm', recipientKeys: keys }
    });
  })
);

/**
 * Riwayat pesan dengan cursor (id pesan terakhir yang sudah diterima).
 * GET /conversations/:id/messages?before=<messageId>&limit=30
 */
conversationsRouter.get(
  '/conversations/:id/messages',
  requireAuth,
  asyncHandler(async (req, res) => {
    const conversationId = assertObjectId(req.params.id, 'conversationId');
    const conversation = await Conversation.findOne({ _id: conversationId, participants: req.user._id })
      .select('participants')
      .lean();
    if (!conversation) throw notFound('Percakapan tidak ditemukan');

    const limit = Math.min(Math.max(Number(req.query.limit) || 30, 1), 100);
    const filter = { conversationId };
    if (req.query.before) {
      const beforeId = assertObjectId(req.query.before, 'before');
      if (!mongoose.Types.ObjectId.isValid(beforeId)) throw badRequest('Cursor tidak valid');
      filter._id = { $lt: new mongoose.Types.ObjectId(beforeId) };
    }
    const rows = await Message.find(filter)
      .sort({ _id: -1 })
      .limit(limit + 1)
      .lean();
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit).reverse();
    const viewerDeviceId = req.device ? String(req.device._id) : null;

    res.json({
      messages: page.map((m) => wireMessage(m, viewerDeviceId)),
      nextCursor: hasMore ? String(page[0]._id) : null,
      hasMore
    });
  })
);

/** Tandai percakapan dibaca (REST) — memancarkan message:read via WS. */
conversationsRouter.post(
  '/conversations/:id/read',
  requireAuth,
  asyncHandler(async (req, res) => {
    const conversationId = assertObjectId(req.params.id, 'conversationId');
    const messageId = req.body?.messageId ? assertObjectId(req.body.messageId, 'messageId') : undefined;
    const result = await markRead({ conversationId, userId: req.user._id, messageId });
    for (const participant of result.participants) {
      emitToUser(participant, 'message:read', {
        conversationId,
        messageId: messageId || null,
        userId: String(req.user._id),
        lastReadAt: result.lastReadAt,
        unreadCount: 0
      });
    }
    res.json({ ok: true, lastReadAt: result.lastReadAt });
  })
);

/** Tinggalkan percakapan (hapus dari daftar pengguna); riwayat tetap untuk lawan. */
conversationsRouter.delete(
  '/conversations/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const conversationId = assertObjectId(req.params.id, 'conversationId');
    const conversation = await Conversation.findOne({ _id: conversationId, participants: req.user._id });
    if (!conversation) throw notFound('Percakapan tidak ditemukan');
    conversation.participants = conversation.participants.filter((id) => String(id) !== String(req.user._id));
    await conversation.save();
    await ReadState.deleteOne({ conversationId, userId: req.user._id });
    res.json({ ok: true });
  })
);
