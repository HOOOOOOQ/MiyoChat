import { WebSocket, WebSocketServer } from 'ws';

// ---------------------------------------------------------------------------
// Registry koneksi realtime.
//  - Satu user boleh punya beberapa tab/perangkat, dibatasi WS_MAX_CONNECTIONS_PER_USER.
//  - Autentikasi lewat pesan pertama { event: "auth", data: { token } }, bukan query string.
//  - Heartbeat ping/pong memutus koneksi mati agar tidak menumpuk.
//  - Emit dipakai oleh routes.js agar REST dan WS berbagi jalur pengiriman yang sama.
// ---------------------------------------------------------------------------

const registry = {
  wss: null,
  socketsByUser: new Map(), // userId -> Set<ws>
  heartbeat: null
};

export const send = (ws, event, data) => {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ event, data }));
};

export function onlineUsers() {
  return new Set(registry.socketsByUser.keys());
}

/** Kirim event ke semua koneksi milik user (kecuali yang dikecualikan). */
export function emitToUser(userId, event, data, { except } = {}) {
  const sockets = registry.socketsByUser.get(String(userId));
  if (!sockets) return 0;
  let sent = 0;
  for (const ws of sockets) {
    if (ws === except) continue;
    if (ws.readyState === WebSocket.OPEN && ws.authenticated) {
      send(ws, event, data);
      sent += 1;
    }
  }
  return sent;
}

export function emitToConversation(participants, event, data, opts = {}) {
  let sent = 0;
  for (const participant of participants) sent += emitToUser(String(participant), event, data, opts);
  return sent;
}

export function isUserOnline(userId) {
  const set = registry.socketsByUser.get(String(userId));
  return Boolean(set && set.size > 0);
}

function addSocket(ws, userId) {
  const key = String(userId);
  const set = registry.socketsByUser.get(key) || new Set();
  if (set.size >= registry.maxPerUser) {
    // Putus koneksi paling lama agar perangkat baru tetap bisa masuk.
    const oldest = set.values().next().value;
    if (oldest) {
      send(oldest, 'error', { code: 'TOO_MANY_CONNECTIONS', message: 'Koneksi lama diputus' });
      oldest.close(4001, 'Too many connections');
      set.delete(oldest);
    }
  }
  set.add(ws);
  registry.socketsByUser.set(key, set);
  return set.size;
}

function removeSocket(ws) {
  const key = String(ws.userId);
  const set = registry.socketsByUser.get(key);
  if (!set) return 0;
  set.delete(ws);
  if (set.size === 0) registry.socketsByUser.delete(key);
  return set.size;
}

/**
 * @param {import('http').Server} server
 * @param {object} options
 * @param {(token:string)=>Promise<{user:object,device:object|null}>} options.authenticate
 * @param {string} options.path
 * @param {(ws:WebSocket, packet:object)=>Promise<void>} options.onPacket
 * @param {(ws:WebSocket, event:string)=>void} options.onDisconnect
 */
export function attachWebSocket(server, options) {
  const { path = '/ws', authenticate, onPacket, onDisconnect } = options;
  const wss = new WebSocketServer({ server, path, maxPayload: 256 * 1024 });
  registry.wss = wss;
  registry.maxPerUser = options.maxPerUser || 5;

  wss.on('connection', (ws, req) => {
    // Batas waktu untuk mengirim pesan auth pertama (cegah koneksi menggantung).
    const authTimer = setTimeout(() => {
      if (!ws.authenticated) {
        send(ws, 'error', { code: 'AUTH_TIMEOUT', message: 'Autentikasi terlalu lama' });
        ws.close(4002, 'Auth timeout');
      }
    }, 10_000);

    ws.isAlive = true;
    ws.authenticated = false;
    ws.ip = req.socket.remoteAddress;

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    ws.on('message', async (raw) => {
      let packet;
      try {
        packet = JSON.parse(raw.toString());
      } catch {
        return send(ws, 'error', { code: 'MALFORMED', message: 'JSON tidak valid' });
      }
      if (!packet || typeof packet.event !== 'string') {
        return send(ws, 'error', { code: 'MALFORMED', message: 'Format paket salah' });
      }

      // Satu-satunya event yang boleh dikirim sebelum terautentikasi.
      if (!ws.authenticated) {
        if (packet.event !== 'auth') {
          return send(ws, 'error', { code: 'UNAUTHENTICATED', message: 'Kirim {event:"auth"} dulu' });
        }
        try {
          const { user, device } = await authenticate(packet.data?.token);
          clearTimeout(authTimer);
          ws.authenticated = true;
          ws.userId = String(user._id);
          ws.deviceId = device ? String(device._id) : null;
          const count = addSocket(ws, ws.userId);
          send(ws, 'connected', {
            userId: ws.userId,
            deviceId: ws.deviceId,
            connections: count,
            serverTime: new Date().toISOString()
          });
          if (onDisconnect) onDisconnect(ws, 'connected');
        } catch (error) {
          send(ws, 'error', { code: 'UNAUTHORIZED', message: error.message || 'Token tidak valid' });
          ws.close(1008, 'Unauthorized');
        }
        return;
      }

      if (packet.event === 'ping') return send(ws, 'pong', { t: Date.now() });
      try {
        await onPacket(ws, packet);
      } catch (error) {
        if (error?.status && error.status < 500) {
          send(ws, 'error', { code: error.code || 'BAD_REQUEST', message: error.message });
        } else {
          console.error('[ws] packet error', error);
          send(ws, 'error', { code: 'INTERNAL', message: 'Gagal memproses permintaan' });
        }
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimer);
      if (!ws.authenticated) return;
      const remaining = removeSocket(ws);
      if (onDisconnect) onDisconnect(ws, 'close', remaining);
    });

    ws.on('error', () => {
      /* error koneksi individual tidak boleh mematikan server */
    });
  });

  // Heartbeat: tandai mati bila tidak ada pong dalam satu interval.
  const intervalMs = (options.heartbeatSeconds || 30) * 1000;
  registry.heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.isAlive === false) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      try {
        ws.ping();
      } catch {
        ws.terminate();
      }
    }
  }, intervalMs);
  registry.heartbeat.unref?.();

  wss.on('close', () => clearInterval(registry.heartbeat));
  return wss;
}

export function closeWebSocket() {
  clearInterval(registry.heartbeat);
  registry.wss?.close();
  registry.socketsByUser.clear();
}
