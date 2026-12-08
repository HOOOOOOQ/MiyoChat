import { WebSocketServer, WebSocket } from 'ws';
import { verifyToken } from './auth.js';
import { Conversation, Message, Device } from './models.js';

const socketsByUser = new Map();
const send = (ws, data) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data)); };

export function attachWebSocket(server) {
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });
  wss.on('connection', async (ws, req) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const claims = verifyToken(url.searchParams.get('auth') || '');
      if (!['access', 'device'].includes(claims.typ)) throw new Error('Invalid token');
      ws.userId = claims.sub; ws.deviceId = claims.deviceId;
      if (claims.deviceId) await Device.updateOne({ _id: claims.deviceId, userId: claims.sub, revokedAt: null }, { lastSeenAt: new Date() });
      const set = socketsByUser.get(ws.userId) || new Set();
      set.add(ws); socketsByUser.set(ws.userId, set);
      send(ws, { event: 'connected', data: { userId: ws.userId } });
    } catch {
      ws.close(1008, 'Unauthorized'); return;
    }

    ws.on('message', async raw => {
      try {
        const packet = JSON.parse(raw.toString());
        if (packet.event === 'chat:send') {
          const { conversationId, text, clientMessageId } = packet.data || {};
          const body = String(text || '').trim();
          if (!body || body.length > 10000) return send(ws, { event: 'error', data: { message: 'Invalid message text' } });
          const conversation = await Conversation.findOne({ _id: conversationId, participants: ws.userId });
          if (!conversation) return send(ws, { event: 'error', data: { message: 'Conversation not found' } });
          const message = await Message.create({ conversationId, senderId: ws.userId, text: body, clientMessageId });
          conversation.lastMessageAt = message.createdAt; await conversation.save();
          const payload = { event: 'chat:receive', data: { message } };
          for (const participant of conversation.participants) {
            for (const peer of socketsByUser.get(String(participant)) || []) send(peer, payload);
          }
        } else if (packet.event === 'typing:start' || packet.event === 'typing:stop') {
          const { conversationId } = packet.data || {};
          const conversation = await Conversation.findOne({ _id: conversationId, participants: ws.userId });
          if (!conversation) return;
          for (const participant of conversation.participants) {
            if (String(participant) !== ws.userId) {
              for (const peer of socketsByUser.get(String(participant)) || []) send(peer, { event: packet.event, data: { conversationId, userId: ws.userId } });
            }
          }
        } else {
          send(ws, { event: 'error', data: { message: 'Unknown event' } });
        }
      } catch { send(ws, { event: 'error', data: { message: 'Malformed event' } }); }
    });

    ws.on('close', () => {
      const set = socketsByUser.get(ws.userId);
      if (set) { set.delete(ws); if (!set.size) socketsByUser.delete(ws.userId); }
    });
  });
  return wss;
}
