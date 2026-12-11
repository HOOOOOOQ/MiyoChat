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

/**
 * Ubah "30d" / "12h" / "90m" menjadi hari (dibulatkan ke atas, minimal 1).
 * Mengembalikan 0 bila format tidak dikenali supaya pemanggil bisa memakai
 * default — nilai aneh tidak boleh membuat sesi kedaluwarsa seketika.
 */
const parseDurationDays = (value) => {
  const match = /^\s*(\d+)\s*([smhd])\s*$/i.exec(String(value || ''));
  if (!match) return 0;
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  if (!amount) return 0;
  const days = { s: amount / 86400, m: amount / 1440, h: amount / 24, d: amount }[unit];
  return Math.max(1, Math.ceil(days));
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

// PORT (Pterodactyl/VPS) atau SERVER_PORT (beberapa platform PaaS). PORT menang.
const portRaw = process.env.PORT ?? process.env.SERVER_PORT;
const portValue = Number(portRaw);
const portFromEnv = Number.isFinite(portValue) && portValue > 0 ? portValue : 3000;
if (portRaw && !(Number.isFinite(portValue) && portValue > 0)) {
  console.warn(`[config] PORT/SERVER_PORT tidak valid ("${portRaw}") — memakai ${portFromEnv}.`);
}

const missing = [];
if (!process.env.MONGODB_URI && !isTest) missing.push('MONGODB_URI');
if (!process.env.JWT_SECRET && !isTest) missing.push('JWT_SECRET');
if (!process.env.GOOGLE_CLIENT_ID && isProduction) missing.push('GOOGLE_CLIENT_ID');
if (missing.length) {
  // Pesan sengaja menyebut NAMA variabel, bukan nilainya.
  throw new Error(
    `Environment belum lengkap: ${missing.join(', ')}. ` +
      'Isi di tab Startup/Environment panel hosting atau server/.env — lihat server/.env.example.'
  );
}
if (isProduction && !process.env.CORS_ORIGINS) {
  // Jangan pernah jatuh ke "*": tanpa CORS_ORIGINS hanya permintaan tanpa
  // origin (aplikasi mobile, curl) yang diizinkan. Web akan ditolak browser.
  console.warn(
    '[config] CORS_ORIGINS kosong — permintaan dari browser web akan ditolak. ' +
      'Isi dengan origin web Anda, dipisahkan koma (mis. https://miyochat.vercel.app).'
  );
}

if (isProduction && process.env.JWT_SECRET && process.env.JWT_SECRET.length < 32) {
  throw new Error('JWT_SECRET harus minimal 32 karakter di production');
}

export const config = {
  env: process.env.NODE_ENV || 'development',
  isProduction,
  isTest,
  port: portFromEnv,
  // Selalu bind ke semua antarmuka: di Pterodactyl/Docker server harus bisa
  // dijangkau dari luar container, dan reverse proxy memakai loopback.
  // HOST hanya bisa mempersempit secara eksplisit, bukan mengubah default.
  host: process.env.HOST || '0.0.0.0',
  trustProxy,

  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/miyochat_test',

  jwtSecret: process.env.JWT_SECRET || 'test-secret-jangan-dipakai-di-production',
  accessTtl: process.env.JWT_ACCESS_TTL || '15m',
  // `JWT_REFRESH_TTL` adalah nama yang dipakai dokumen & workflow (mis. "30d").
  // Versi lama hanya membaca REFRESH_TTL_DAYS sehingga nilai "30d" diabaikan
  // diam-diam. Urutan: REFRESH_TTL_DAYS (angka) → JWT_REFRESH_TTL → 30.
  refreshTtlDays: Math.max(
    1,
    Math.round(num(process.env.REFRESH_TTL_DAYS, 0)) ||
      parseDurationDays(process.env.JWT_REFRESH_TTL) ||
      30
  ),

  googleClientId: process.env.GOOGLE_CLIENT_ID || 'test-google-client-id.apps.googleusercontent.com',

  // `list()` membuang entri kosong. Nilai "*" dibuang di production: memakai
  // wildcard bersama `credentials: true` adalah konfigurasi tidak aman dan
  // ditolak browser modern, jadi lebih baik tidak ada origin daripada semua.
  corsOrigins: list(process.env.CORS_ORIGINS || (isProduction ? '' : 'http://localhost:3001')).filter(
    (origin) => !(isProduction && origin === '*')
  ),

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
