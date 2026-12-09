import { appConfig } from './config';

// ---------------------------------------------------------------------------
// Klien HTTP tipis. Menyimpan access token di MEMORY (bukan localStorage)
// untuk mengurangi risiko XSS. Refresh token disimpan terpisah oleh session.ts.
// ---------------------------------------------------------------------------

let accessToken: string | null = null;
let refreshHandler: (() => Promise<string | null>) | null = null;

export class ApiError extends Error {
  status: number;
  details?: unknown;
  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function setAccessToken(token: string | null) {
  accessToken = token;
}

export function getAccessToken() {
  return accessToken;
}

/** Didaftarkan oleh session.ts: dipanggil sekali saat server membalas 401. */
export function setRefreshHandler(handler: () => Promise<string | null>) {
  refreshHandler = handler;
}

type RequestOptions = {
  method?: string;
  body?: unknown;
  auth?: boolean;
  retryOn401?: boolean;
  signal?: AbortSignal;
  raw?: boolean;
};

export async function api<T = any>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, auth = true, retryOn401 = true, signal, raw } = options;
  const headers: Record<string, string> = {};
  if (!raw) headers['Content-Type'] = 'application/json';
  if (auth && accessToken) headers.Authorization = `Bearer ${accessToken}`;

  const response = await fetch(`${appConfig.apiUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : raw ? (body as BodyInit) : JSON.stringify(body),
    cache: 'no-store',
    signal
  });

  if (response.status === 401 && auth && retryOn401 && refreshHandler) {
    const fresh = await refreshHandler();
    if (fresh) {
      headers.Authorization = `Bearer ${fresh}`;
      const retried = await fetch(`${appConfig.apiUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : raw ? (body as BodyInit) : JSON.stringify(body),
        cache: 'no-store',
        signal
      });
      return parse<T>(retried);
    }
  }
  return parse<T>(response);
}

async function parse<T>(response: Response): Promise<T> {
  const text = await response.text();
  const data = text ? safeJson(text) : {};
  if (!response.ok) {
    const message = (data && (data.error as string)) || `Permintaan gagal (${response.status})`;
    throw new ApiError(response.status, message, data?.details);
  }
  return data as T;
}

function safeJson(text: string) {
  try {
    return JSON.parse(text);
  } catch {
    return { error: text.slice(0, 200) };
  }
}

/** Untuk unduhan file (media bertanda tangan tidak butuh Authorization). */
export async function fetchBlob(url: string, signal?: AbortSignal): Promise<Blob> {
  const absolute = url.startsWith('http') ? url : `${appConfig.apiUrl.replace(/\/api$/, '')}${url}`;
  const response = await fetch(absolute, { signal });
  if (!response.ok) throw new ApiError(response.status, 'Gagal mengunduh file');
  return response.blob();
}
