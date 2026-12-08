import 'dotenv/config';

const required = ['MONGODB_URI', 'JWT_SECRET', 'GOOGLE_CLIENT_ID'];
for (const key of required) {
  if (!process.env[key]) throw new Error(`Missing required environment variable: ${key}`);
}

export const config = {
  port: Number(process.env.PORT || 3000),
  mongoUri: process.env.MONGODB_URI,
  jwtSecret: process.env.JWT_SECRET,
  accessTtl: process.env.JWT_ACCESS_TTL || '15m',
  deviceTtl: process.env.JWT_DEVICE_TTL || '30d',
  googleClientId: process.env.GOOGLE_CLIENT_ID,
  corsOrigins: (process.env.CORS_ORIGINS || '').split(',').map(x => x.trim()).filter(Boolean),
  pairingTtlSeconds: Number(process.env.PAIRING_TTL_SECONDS || 120)
};
