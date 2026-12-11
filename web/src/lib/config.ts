// Konfigurasi publik web. Semua nilai berasal dari NEXT_PUBLIC_* saat build.
// Tidak ada secret di sini — web hanya memegang token perangkat milik pengguna.

// Di Vercel, API dilayani fungsi `api/index.js` pada origin yang SAMA,
// sedangkan Next.js berjalan di origin itu juga. Jadi JANGAN pakai
// localhost — browser pengguna bukan sandbox/server. Fallback di bawah
// memakai path relatif agar bekerja tanpa Environment Variable sama sekali.
const isBrowser = typeof window !== 'undefined';
const sameOriginApi = isBrowser ? `${window.location.origin}/api` : '/api';
const sameOriginWs = isBrowser
  ? `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/ws`
  : '';

export const appConfig = {
  apiUrl: (process.env.NEXT_PUBLIC_API_URL || sameOriginApi).replace(/\/$/, ''),
  wsUrl: process.env.NEXT_PUBLIC_WS_URL || sameOriginWs,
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
