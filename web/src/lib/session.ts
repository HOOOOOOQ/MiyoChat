import { appConfig, DEVICE_TOKEN_KEY, REFRESH_TOKEN_KEY } from './config';
import { api, setAccessToken, setRefreshHandler } from './api';

// ---------------------------------------------------------------------------
// Sesi web:
//  - Pairing QR menghasilkan token perangkat (30 hari) → disimpan di localStorage
//    sebagai fallback, dan access token disimpan di memory.
//  - Bila server mendukung refresh token (login Google di web), token itu
//    disimpan di cookie httpOnly lewat route /api/session di sisi Next bila ada.
//  - semua akses storage dibungkus try/catch karena SSR / mode privat.
// ---------------------------------------------------------------------------

export type SessionUser = {
  id: string;
  username: string | null;
  usernameSet: boolean;
  displayName: string;
  photoUrl?: string | null;
  about?: string;
};

const isBrowser = typeof window !== 'undefined';

export function readDeviceToken(): string | null {
  if (!isBrowser) return null;
  try {
    return window.localStorage.getItem(DEVICE_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function readRefreshToken(): string | null {
  if (!isBrowser) return null;
  try {
    return window.localStorage.getItem(REFRESH_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function writeSession({ accessToken, refreshToken }: { accessToken: string; refreshToken?: string }) {
  setAccessToken(accessToken);
  if (!isBrowser) return;
  try {
    window.localStorage.setItem(DEVICE_TOKEN_KEY, refreshToken || accessToken);
    if (refreshToken) window.localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
  } catch {
    /* storage penuh/diblokir — sesi tetap berjalan di memory */
  }
}

export function clearSession() {
  setAccessToken(null);
  if (!isBrowser) return;
  try {
    window.localStorage.removeItem(DEVICE_TOKEN_KEY);
    window.localStorage.removeItem(REFRESH_TOKEN_KEY);
    window.localStorage.removeItem(appConfig.storageKeys.deviceId);
  } catch {
    /* abaikan */
  }
}

let refreshPromise: Promise<string | null> | null = null;

/** Rotasi refresh token; mengembalikan access token baru atau null. */
export async function refreshSession(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;
  const refreshToken = readRefreshToken() || readDeviceToken();
  if (!refreshToken) return null;
  refreshPromise = (async () => {
    try {
      const result = await api<{ accessToken: string; refreshToken?: string }>('/auth/refresh', {
        method: 'POST',
        body: { refreshToken },
        auth: false,
        retryOn401: false
      });
      writeSession({ accessToken: result.accessToken, refreshToken: result.refreshToken });
      return result.accessToken;
    } catch {
      clearSession();
      return null;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

/** Dipasang sekali di root component. */
export function bootstrapSession() {
  const token = readDeviceToken() || readRefreshToken();
  if (token) setAccessToken(token);
  setRefreshHandler(refreshSession);
  return token;
}

export async function loadMe(): Promise<SessionUser | null> {
  try {
    const result = await api<{ user: SessionUser }>('/me');
    return result.user;
  } catch {
    return null;
  }
}

export async function logout() {
  const refreshToken = readRefreshToken();
  try {
    await api('/auth/logout', { method: 'POST', body: { refreshToken }, auth: false, retryOn401: false });
  } catch {
    /* tetap bersihkan lokal walau server tidak menjawab */
  }
  clearSession();
}
