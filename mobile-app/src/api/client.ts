// Test copy. Use only a private IPv4 address supplied by the local launcher.
const host = process.env.EXPO_PUBLIC_SGV_TEST_IP || '';
const local = /^(?:127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+)$/.test(host);
export const API_BASE = local ? 'http://' + host + ':4022/api/v1' : '';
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
  if (!__DEV__ || !API_BASE) throw new Error('Restart the local delivery test using your laptop Wi-Fi IP.');
  const controller = new AbortController();
  const abort = () => controller.abort();
  options.signal?.addEventListener('abort', abort, { once: true });
  if (options.signal?.aborted) abort();
  const timer = setTimeout(abort, 20_000);
  try {
    const response = await fetch(API_BASE + path, {
      method: options.method || 'GET',
      headers: {
        Accept: 'application/json',
        ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(options.token ? { Authorization: 'Bearer ' + options.token } : {}),
      },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      signal: controller.signal,
    });
    if (response.headers.get('x-sgv-test') !== 'apps-v1') throw new Error('Wrong test server. Check the laptop address.');
    const raw = await response.text();
    let data: unknown;
    try {
      data = raw ? JSON.parse(raw) : null;
    } catch {
      data = null;
    }
    if (!response.ok) {
      if (response.status === 401 && options.token) onUnauthorized?.(options.token);
      const msg =
        data && typeof data === 'object' && 'message' in data && typeof data.message === 'string'
          ? data.message
          : `Request failed (HTTP ${response.status})`;
      throw new ApiError(response.status, msg);
    }
    if (raw && data === null && raw.trim() !== 'null')
      throw new Error('The server returned an unexpected response.');
    return data as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (controller.signal.aborted)
      throw new Error('Request timed out or was cancelled. Please try again.');
    if (error instanceof TypeError)
      throw new Error('Cannot reach the demo at ' + API_BASE + '. Check Wi-Fi, then tap Retry.');
    throw error;
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', abort);
  }
}
export function imageUri(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith('/')) return API_BASE.replace(/\/api\/v1$/, '') + value;
  return undefined;
}
