import { authenticateSocketToken } from './auth.js';
import { config } from './config.js';
import { attachWebSocket, emitToConversation, emitToUser, send } from './realtime.js';
import { Conversation, Device, Message, ReadState } from './models.js';
import { markDelivered, markRead, persistMessage, wireMessage } from './messages.js';
import { typingSchema, validateSocketPayload } from './socket-validation.js';

// ---------------------------------------------------------------------------
// Protokol WebSocket MiyoChat (lihat docs/WEBSOCKET.md)
//
// Klien -> server : auth, ping, chat:send, message:delivered, message:read,
//                   typing:start, typing:stop, conversation:read
// Server -> klien : connected, pong, chat:receive, chat:ack, message:delivered,
//                   message:read, typing:start, typing:stop, presence, error
// ---------------------------------------------------------------------------

async function assertMembership(conversationId, userId) {
  const conversation = await Conversation.findOne({ _id: conversationId, participants: userId });
  if (!conversation) {
    throw Object.assign(new Error('Percakapan tidak ditemukan'), { status: 404 });
  }
  return conversation;
}

async function handleChatSend(ws, data) {
  const payload = validateSocketPayload('chat:send', data);
  const conversation = await assertMembership(payload.conversationId, ws.userId);
  const { message, duplicate } = await persistMessage({
    conversation,
    sender: { id: ws.userId, deviceId: ws.deviceId },
    payload
  });

  // ACK dikirim ke perangkat pengirim agar status "terkirim" muncul instan.
  send(ws, 'chat:ack', {
    clientMessageId: message.clientMessageId,
    messageId: String(message._id),
    createdAt: message.createdAt,
    duplicate
  });

  if (duplicate) return;

  const wire = wireMessage(message, ws.deviceId);
  const otherParticipants = conversation.participants
    .map(String)
    .filter((id) => id !== String(ws.userId));

  // Kirim ke perangkat lain milik pengirim (sinkronisasi multi-device).
  emitToUser(ws.userId, 'chat:receive', { message: wire }, { except: ws });

  for (const participantId of otherParticipants) {
    const deliveredCount = emitToUser(participantId, 'chat:receive', { message: wire });
    if (deliveredCount > 0) {
      await markDelivered({ conversationId: conversation._id, userId: participantId, messageId: message._id });
      emitToUser(ws.userId, 'message:delivered', {
        conversationId: String(conversation._id),
        messageId: String(message._id),
        userId: participantId,
        at: new Date().toISOString()
      });
    }
    // Push FCM generic untuk penerima yang sedang offline (lihat push.js).
    const { sendGenericPush } = await import('./push.js');
    await sendGenericPush({ userId: participantId, conversationId: conversation._id });
  }
}

async function handleDelivered(ws, data) {
  const payload = validateSocketPayload('message:delivered', data);
  const delivered = await markDelivered({
    conversationId: payload.conversationId,
    userId: ws.userId,
    messageId: payload.messageId
  });
  const conversation = await Conversation.findById(payload.conversationId).lean();
  if (!conversation) return;
  for (const participant of conversation.participants) {
    emitToUser(participant, 'message:delivered', {
      conversationId: payload.conversationId,
      messageId: payload.messageId,
      userId: String(ws.userId),
      at: new Date().toISOString(),
      count: delivered
    });
  }
}

async function handleRead(ws, data) {
  const payload = validateSocketPayload('message:read', data);
  const result = await markRead({
    conversationId: payload.conversationId,
    userId: ws.userId,
    messageId: payload.messageId
  });
  for (const participant of result.participants) {
    emitToUser(participant, 'message:read', {
      conversationId: payload.conversationId,
      messageId: payload.messageId || null,
      userId: String(ws.userId),
      lastReadAt: result.lastReadAt,
      unreadCount: result.unreadCount
    });
  }
}

async function handleTyping(ws, event, data) {
  const payload = typingSchema.parse(data ?? {});
  const conversation = await Conversation.findById(payload.conversationId).lean();
  if (!conversation || !conversation.participants.map(String).includes(String(ws.userId))) return;
  for (const participant of conversation.participants) {
    if (String(participant) === String(ws.userId)) continue;
    emitToUser(participant, event, {
      conversationId: String(conversation._id),
      userId: String(ws.userId),
      until: new Date(Date.now() + 4000).toISOString()
    });
  }
}

export function attachMiyoWebSocket(server) {
  return attachWebSocket(server, {
    path: config.wsPath,
    maxPerUser: config.wsMaxConnectionsPerUser,
    heartbeatSeconds: config.wsHeartbeatSeconds,
    authenticate: async (token) => {
      const { user, device } = await authenticateSocketToken(token);
      if (device) {
        Device.updateOne({ _id: device._id }, { lastSeenAt: new Date() }).catch(() => {});
      }
      return { user, device };
    },
    onPacket: async (ws, packet) => {
      const data = packet.data || {};
      switch (packet.event) {
        case 'chat:send':
          return handleChatSend(ws, data);
        case 'message:delivered':
          return handleDelivered(ws, data);
        case 'message:read':
        case 'conversation:read':
          return handleRead(ws, data);
        case 'typing:start':
        case 'typing:stop':
          return handleTyping(ws, packet.event, data);
        default: {
          // Biarkan event tak dikenal tercatat, tapi jangan bocorkan detail.
          return send(ws, 'error', { code: 'UNKNOWN_EVENT', message: `Event tidak dikenal: ${packet.event}` });
        }
      }
    },
    onDisconnect: (ws, reason, remaining) => {
      if (reason === 'close' && remaining === 0) {
        // Broadcast presence "offline" ke lawan bicara yang sedang online.
        Conversation.find({ participants: ws.userId }).select('participants').lean().then((rows) => {
          for (const row of rows) {
            for (const participant of row.participants) {
              if (String(participant) !== String(ws.userId)) {
                emitToUser(participant, 'presence', {
                  userId: String(ws.userId),
                  online: false,
                  lastSeenAt: new Date().toISOString()
                });
              }
            }
          }
        }).catch(() => {});
      }
    }
  });
}

// Re-export agar routes.js dapat memancarkan event yang sama.
export { emitToConversation, emitToUser };
