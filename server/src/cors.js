import cors from 'cors';
import { config } from './config.js';

// ---------------------------------------------------------------------------
// CORS ketat: hanya origin yang terdaftar di CORS_ORIGINS.
// Permintaan tanpa origin (aplikasi mobile native, curl, health check)
// tetap diizinkan karena tidak memakai cookie browser. WebSocket tidak
// memakai CORS — autentikasi token di pesan pertama yang melindunginya.
// ---------------------------------------------------------------------------

export function buildCors() {
  const allowed = new Set(config.corsOrigins);
  return cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      if (allowed.has(origin)) return callback(null, true);
      // Jangan melempar error (menghasilkan 500); cukup tolak header CORS-nya.
      return callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    exposedHeaders: ['Retry-After', 'RateLimit-Reset'],
    maxAge: 600
  });
}

/** Daftar origin yang diizinkan — berguna untuk health/debug. */
export function allowedOrigins() {
  return [...config.corsOrigins];
}
