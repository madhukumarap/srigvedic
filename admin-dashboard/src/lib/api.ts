import { sanitizeRecord, type DataRow } from './format';
export const API = (import.meta.env.VITE_API_URL || 'http://localhost:4000/api/v1').replace(/\/+$/, '');
export const flags = {
  userEdit: import.meta.env.VITE_ADMIN_ENABLE_USER_EDIT !== 'false',
  delete: import.meta.env.VITE_ADMIN_ENABLE_DELETE !== 'false',
};
export const updateMethod = import.meta.env.VITE_ADMIN_UPDATE_METHOD === 'PUT' ? 'PUT' : 'PATCH';
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}
export class AuthError extends ApiError {
  constructor(message = 'Your session expired. Sign in again.') {
    super(401, message);
    this.name = 'AuthError';
  }
}
export async function request<T = unknown>(
  path: string,
  {
    token = '',
    method = 'GET',
    body,
    signal,
  }: { token?: string; method?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  const controller = new AbortController();
  let timedOut = false;
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) abort();
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 20000);
  try {
    const res = await fetch(API + path, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: controller.signal,
      cache: 'no-store',
    });
    const raw = await res.text();
    let data: unknown = null;
    if (raw)
      try {
        data = JSON.parse(raw);
      } catch {
        if (res.ok)
          throw new ApiError(res.status, 'The API returned an unexpected response. Check the API URL.');
      }
    if (res.status === 401 && token) throw new AuthError();
    if (!res.ok) {
      const json = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
      let message =
        typeof json.message === 'string'
          ? json.message
          : typeof json.error === 'string'
            ? json.error
            : `Request failed (HTTP ${res.status}).`;
      const unknown = message.match(/Unknown argument `([\w]+)`/);
      const missing = message.match(/Argument `([\w]+)` is missing/);
      if (unknown)
        message = `The backend does not accept field "${unknown[1]}". Check the Prisma schema.`;
      else if (missing)
        message = `The backend requires field "${missing[1]}". Check the form and Prisma schema.`;
      else if (message.includes('Invalid `') || message.length > 300)
        message = 'The backend rejected the request. Check server logs and schema.';
      if (Array.isArray(json.issues)) {
        const issues = json.issues
          .map((x) => (x && typeof x === 'object' ? ('message' in x ? String(x.message) : '') : ''))
          .filter(Boolean);
        if (issues.length) message += ' ' + issues.join('; ').slice(0, 240);
      }
      if (res.status === 429) {
        const wait = res.headers.get('Retry-After');
        if (wait) message += ' Please retry after ' + wait + ' seconds.';
      }
      throw new ApiError(res.status, message);
    }
    const sanitized = sanitizeRecord(data);
    // Preserve exactly the access token returned by the explicit admin login endpoint.
    if (
      path === '/auth/admin-login' &&
      data &&
      typeof data === 'object' &&
      'token' in data &&
      typeof data.token === 'string' &&
      sanitized &&
      typeof sanitized === 'object'
    ) {
      return { ...sanitized, token: data.token } as T;
    }
    return sanitized as T;
  } catch (error) {
    if (signal?.aborted) throw new DOMException('Request cancelled', 'AbortError');
    if (timedOut) throw new Error('The server took too long to respond. Please retry.');
    if (error instanceof ApiError) throw error;
    if (error instanceof TypeError)
      throw new Error(
        'Cannot reach the server. Check that the API is running and CORS allows this dashboard.',
      );
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}
export function unwrapList(value: unknown): DataRow[] {
  const raw = value && typeof value === 'object' && 'data' in value ? value.data : value;
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object'
      ? ['items', 'records', 'rows', 'results'].map((key) => (raw as DataRow)[key]).find(Array.isArray)
      : null;
  if (
    !Array.isArray(list) ||
    list.some((item) => !item || typeof item !== 'object' || Array.isArray(item))
  )
    throw new Error('The API did not return a record list.');
  return list as DataRow[];
}
export const errorText = (error: unknown) =>
  error instanceof Error ? error.message : 'Something went wrong. Try again.';
export const isAbort = (error: unknown) => error instanceof Error && error.name === 'AbortError';
export function assetUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  try {
    const u = value.startsWith('/') ? new URL(value, new URL(API).origin) : new URL(value);
    return ['http:', 'https:'].includes(u.protocol) ? u.href : undefined;
  } catch {
    return undefined;
  }
}
