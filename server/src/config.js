import 'dotenv/config';

// ---------------------------------------------------------------------------
// Semua konfigurasi dibaca dari environment. Tidak ada nilai rahasia di kode.
// Server tetap bisa hidup tanpa Firebase; hanya Google/JWT/DB yang wajib.
// ---------------------------------------------------------------------------

const bool = (value, fallback = false) => {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
};

const num = (value, fallback) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const list = (value) =>
  String(value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

const isTest = process.env.NODE_ENV === 'test';
const isProduction = process.env.NODE_ENV === 'production';

// trust proxy: angka hop, "true"/"false", atau daftar subnet untuk Express.
const trustProxyRaw = process.env.TRUST_PROXY ?? (isProduction ? '1' : 'false');
let trustProxy = false;
if (['true', '1', 'yes'].includes(String(trustProxyRaw).toLowerCase())) trustProxy = 1;
else if (String(trustProxyRaw) === 'true') trustProxy = true;
else if (/^\d+$/.test(String(trustProxyRaw))) trustProxy = Number(trustProxyRaw);
else if (trustProxyRaw && trustProxyRaw !== 'false') trustProxy = trustProxyRaw;

const missing = [];
if (!process.env.MONGODB_URI && !isTest) missing.push('MONGODB_URI');
if (!process.env.JWT_SECRET && !isTest) missing.push('JWT_SECRET');
if (!process.env.GOOGLE_CLIENT_ID && isProduction) missing.push('GOOGLE_CLIENT_ID');
if (missing.length) {
  throw new Error(`Environment belum lengkap: ${missing.join(', ')}. Lihat server/.env.example`);
}

if (isProduction && process.env.JWT_SECRET && process.env.JWT_SECRET.length < 32) {
  throw new Error('JWT_SECRET harus minimal 32 karakter di production');
}

export const config = {
  env: process.env.NODE_ENV || 'development',
  isProduction,
  isTest,
  port: num(process.env.PORT, 3000),
  host: process.env.HOST || '0.0.0.0',
  trustProxy,

  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/miyochat_test',

  jwtSecret: process.env.JWT_SECRET || 'test-secret-jangan-dipakai-di-production',
  accessTtl: process.env.JWT_ACCESS_TTL || '15m',
  refreshTtlDays: Math.max(1, Math.round(num(process.env.REFRESH_TTL_DAYS, 0)) || 30),

  googleClientId: process.env.GOOGLE_CLIENT_ID || 'test-google-client-id.apps.googleusercontent.com',

  corsOrigins: list(process.env.CORS_ORIGINS || (isProduction ? '' : 'http://localhost:3001')),

  uploadDir: process.env.UPLOAD_DIR || './uploads',
  maxUploadBytes: num(process.env.MAX_UPLOAD_BYTES, 10 * 1024 * 1024),
  mediaUrlTtlSeconds: num(process.env.MEDIA_URL_TTL_SECONDS, 300),
  mediaSigningSecret: process.env.MEDIA_SIGNING_SECRET || process.env.JWT_SECRET || 'dev-media-secret',

  pairingTtlSeconds: num(process.env.PAIRING_TTL_SECONDS, 120),

  wsPath: process.env.WS_PATH || '/ws',
  wsMaxConnectionsPerUser: num(process.env.WS_MAX_CONNECTIONS_PER_USER, 5),
  wsHeartbeatSeconds: num(process.env.WS_HEARTBEAT_SECONDS, 30),

  firebaseServiceAccountBase64: process.env.FIREBASE_SERVICE_ACCOUNT_BASE64 || '',

  rateLimit: {
    windowMs: num(process.env.RATE_LIMIT_WINDOW_MINUTES, 15) * 60 * 1000,
    max: num(process.env.RATE_LIMIT_MAX, 300),
    authMax: num(process.env.AUTH_RATE_LIMIT_MAX, 20),
    pairingMax: num(process.env.PAIRING_RATE_LIMIT_MAX, 10)
  }
};

export const features = {
  firebase: Boolean(config.firebaseServiceAccountBase64),
  google: Boolean(process.env.GOOGLE_CLIENT_ID)
};

if (!features.firebase && !isTest) {
  console.warn('[config] FIREBASE_SERVICE_ACCOUNT_BASE64 kosong — push notification dinonaktifkan (server tetap jalan).');
}
