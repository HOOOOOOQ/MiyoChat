import http from 'node:http';
import { createApp } from './app.js';
import { config } from './config.js';
import { connectDatabase, disconnectDatabase } from './db.js';
import { attachMiyoWebSocket } from './ws.js';
import { closeWebSocket } from './realtime.js';
import { prunePairings } from './pairing.js';
import { shutdownPush, pushEnabled } from './push.js';

// ---------------------------------------------------------------------------
// Entry point produksi (Pterodactyl / VPS / Docker).
// Server bind ke 0.0.0.0 agar bisa dijangkau reverse proxy di container.
// ---------------------------------------------------------------------------

await connectDatabase();

const app = createApp();
const server = http.createServer(app);

// WebSocket memakai server HTTP yang sama (upgrade pada path /ws).
attachMiyoWebSocket(server);

const pruneTimer = setInterval(() => {
  prunePairings().catch((error) => console.warn('[pairing] prune gagal:', error.message));
}, 10 * 60 * 1000);
pruneTimer.unref?.();

server.listen(config.port, config.host, () => {
  console.log(`MiyoChat API listening on http://${config.host}:${config.port}`);
  console.log(`  REST       : /api (health: /api/health)`);
  console.log(`  WebSocket  : ${config.wsPath} (auth via first message)`);
  console.log(`  CORS       : ${config.corsOrigins.join(', ') || '(tidak ada origin web)'}`);
  console.log(`  Push (FCM) : ${pushEnabled() ? 'aktif' : 'nonaktif'}`);
  console.log(`  E2EE       : x25519 + AES-256-GCM (server hanya menyimpan ciphertext)`);
});

async function shutdown(signal) {
  console.log(`\n[server] ${signal} diterima, menutup dengan rapi...`);
  clearInterval(pruneTimer);
  closeWebSocket();
  server.close(async () => {
    await shutdownPush();
    await disconnectDatabase();
    process.exit(0);
  });
  // Jangan menggantung selamanya bila ada koneksi keras kepala.
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (reason) => console.error('[server] unhandledRejection:', reason));
process.on('uncaughtException', (error) => {
  console.error('[server] uncaughtException:', error);
  shutdown('uncaughtException');
});
