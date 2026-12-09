import express from 'express';
import helmet from 'helmet';
import crypto from 'node:crypto';
import { buildCors } from './cors.js';
import { config } from './config.js';
import { router } from './routes.js';
import { globalRateLimit } from './middleware/rate-limits.js';
import { HttpError } from './errors.js';

// ---------------------------------------------------------------------------
// Factory Express — dipakai server.js (produksi) dan tes (supertest).
// Urutan middleware penting: helmet → trust proxy (di server.js) → cors →
// body parser → rate limit → routes → 404 → error handler.
// ---------------------------------------------------------------------------

export function createApp({ withRateLimit = true } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  app.use(
    helmet({
      // API tidak merender HTML, jadi CSP ketat tidak relevan; tetap kirim header aman.
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      referrerPolicy: { policy: 'no-referrer' }
    })
  );

  // Request id untuk korelasi log tanpa membocorkan data pengguna.
  app.use((req, res, next) => {
    req.id = req.headers['x-request-id']?.toString().slice(0, 64) || crypto.randomUUID();
    res.setHeader('X-Request-Id', req.id);
    next();
  });

  app.use(buildCors());
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '64kb' }));

  // Health check tersedia tanpa rate limit agar monitoring tidak terblokir.
  app.get('/healthz', (_req, res) => res.json({ ok: true, uptime: process.uptime() }));

  if (withRateLimit && !config.isTest) app.use('/api', globalRateLimit);
  app.use('/api', router);

  app.use((req, res) => {
    res.status(404).json({ error: 'Endpoint tidak ditemukan', requestId: req.id });
  });

  // Error handler terpusat: tidak pernah mengirim stack trace ke klien.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, _next) => {
    const status = err instanceof HttpError ? err.status : err.status || 500;
    if (status >= 500) console.error(`[${req.id}]`, err);
    const body = {
      error: status >= 500 ? 'Terjadi kesalahan pada server' : err.message,
      requestId: req.id
    };
    if (err.details) body.details = err.details;
    if (err.code === 'LIMIT_FILE_SIZE') body.error = 'File terlalu besar (maks 10 MB)';
    if (err?.name === 'ZodError') {
      body.error = 'Input tidak valid';
      body.details = err.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    }
    // Mongoose melempar MongoServerSelectionError/Timeout bila DB tidak terjangkau.
    // Jangan bocorkan detail internal; beri 503 agar klien tahu ini sementara.
    if (err?.name === 'MongooseError' || err?.name === 'MongoServerSelectionError' || err?.name === 'MongoNetworkError') {
      res.status(503).json({ error: 'Database sedang tidak tersedia. Coba lagi.', requestId: req.id });
      return;
    }
    res.status(status).json(body);
  });

  return app;
}
