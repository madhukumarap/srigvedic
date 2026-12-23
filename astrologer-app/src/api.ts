import { Platform } from 'react-native';
export const API_BASE = (
  process.env.EXPO_PUBLIC_API_URL ||
  (Platform.OS === 'android' ? 'http://10.0.2.2:4000/api/v1' : 'http://localhost:4000/api/v1')
).replace(/\/+$/, '');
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
      if (
        response.status === 404 &&
        data &&
        typeof data === 'object' &&
        'code' in data &&
        data.code === 'REGISTRATION_REQUIRED'
      )
        throw new ApiError(
          404,
          'This server needs the OTP registration update. Ask the administrator to update the backend, then request a fresh OTP.',
        );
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
      throw new Error('Cannot connect to Sri G Vedic. Check your connection and API URL.');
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
