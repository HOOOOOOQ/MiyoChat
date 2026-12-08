// Konfigurasi publik web. Semua nilai berasal dari NEXT_PUBLIC_* saat build.
// Tidak ada secret di sini — web hanya memegang token perangkat milik pengguna.

export const appConfig = {
  apiUrl: (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000/api').replace(/\/$/, ''),
  wsUrl: process.env.NEXT_PUBLIC_WS_URL || 'ws://localhost:3000/ws',
  siteUrl: process.env.NEXT_PUBLIC_SITE_URL || 'https://miyochat.vercel.app',
  storageKeys: {
    deviceToken: 'miyochat_device_token',
    refreshToken: 'miyochat_refresh_token',
    theme: 'miyochat_theme',
    e2eeKeys: 'miyochat_e2ee_keys',
    deviceId: 'miyochat_device_id'
  }
};

export const THEME_STORAGE_KEY = appConfig.storageKeys.theme;
export const DEVICE_TOKEN_KEY = appConfig.storageKeys.deviceToken;
export const REFRESH_TOKEN_KEY = appConfig.storageKeys.refreshToken;
