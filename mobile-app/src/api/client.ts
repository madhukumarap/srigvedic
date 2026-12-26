import { Platform } from 'react-native';
export const API_BASE = (
  process.env.EXPO_PUBLIC_API_URL ||
  (Platform.OS === 'android' ? 'http://10.0.2.2:4000/api/v1' : 'http://localhost:4000/api/v1')
).replace(/\/+$/, '');
// Dev only. Keep credentials, headers, customer information and payment data out of logs.
const debugApi = __DEV__ && process.env.EXPO_PUBLIC_API_DEBUG !== 'false';
let sequence = 0;

function displayBase(): string {
  try {
    const url = new URL(API_BASE);
    // No userinfo, query string, fragment, or arbitrary proxy secrets.
    const prefix = /^\/(?:srigvedicapi\/)?api\/v1$/i.test(url.pathname) ? url.pathname : '/…';
    return url.origin + prefix;
  } catch {
    return '[check EXPO_PUBLIC_API_URL]';
  }
}

function displayRoute(path: string): string {
  return path
    .split(/[?#]/, 1)[0]
    .split('/')
    .map((part) => (!part || /^[a-z]+(?:-[a-z]+)*$/.test(part) ? part : ':id'))
    .join('/');
}

if (debugApi) console.log('[API] Logging enabled • ' + displayBase());

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}
let onUnauthorized: ((token: string) => void) | undefined;
export function setUnauthorizedHandler(handler?: (token: string) => void) {
  onUnauthorized = handler;
}
export async function api<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH';
    body?: unknown;
    token?: string;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  const method = options.method || 'GET';
  const started = Date.now();
  const tag = debugApi ? `[API #${++sequence}] ${method} ${displayRoute(path)}` : '';
  if (debugApi) console.log(`${tag} → sending`);
  let timedOut = false;
  let result = 'request failed';
  let httpStatus: number | undefined;
  const controller = new AbortController();
  const abort = () => controller.abort();
  options.signal?.addEventListener('abort', abort, { once: true });
  if (options.signal?.aborted) abort();
  const timer = setTimeout(() => {
    if (!controller.signal.aborted) {
      timedOut = true;
      abort();
    }
  }, 20_000);
  try {
    const response = await fetch(API_BASE + path, {
      method,
      headers: {
        Accept: 'application/json',
        ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(options.token ? { Authorization: 'Bearer ' + options.token } : {}),
      },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      signal: controller.signal,
    });
    httpStatus = response.status;
    const raw = await response.text();
    let data: unknown;
    try {
      data = raw ? JSON.parse(raw) : null;
    } catch {
      data = null;
    }
    if (!response.ok) {
      result = 'HTTP error';
      if (response.status === 401 && options.token) onUnauthorized?.(options.token);
      const msg =
        data && typeof data === 'object' && 'message' in data && typeof data.message === 'string'
          ? data.message
          : `Request failed (HTTP ${response.status})`;
      throw new ApiError(response.status, msg);
    }
    if (raw && data === null && raw.trim() !== 'null') {
      result = 'invalid JSON';
      throw new Error('The server returned an unexpected response.');
    }
    result = Array.isArray(data) ? `OK (${data.length} items)` : 'OK';
    return data as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (controller.signal.aborted) {
      result = timedOut ? 'timeout' : 'cancelled';
      throw new Error('Request timed out or was cancelled. Please try again.');
    }
    if (error instanceof TypeError) {
      result = 'network or request error';
      throw new Error('Cannot connect to Sri G Vedic. Check your connection and API URL.');
    }
    throw error;
  } finally {
    clearTimeout(timer);
    if (debugApi) {
      const status = httpStatus === undefined ? 'no HTTP response' : `HTTP ${httpStatus}`;
      console.log(`${tag} ← ${status} • ${result} • ${Date.now() - started} ms`);
    }
    options.signal?.removeEventListener('abort', abort);
  }
}
export function imageUri(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith('/')) return API_BASE.replace(/\/api\/v1$/, '') + value;
  return undefined;
}
