const KEY = 'sgv-token';
export function getToken(): string {
  try {
    const inSession = sessionStorage.getItem(KEY);
    if (inSession) return inSession;
    const previous = localStorage.getItem(KEY);
    if (previous) {
      sessionStorage.setItem(KEY, previous);
      localStorage.removeItem(KEY);
      return previous;
    }
  } catch {}
  return '';
}
export function saveToken(token: string) {
  try {
    sessionStorage.setItem(KEY, token);
    localStorage.removeItem(KEY);
  } catch {}
}
export function clearToken() {
  try {
    sessionStorage.removeItem(KEY);
    localStorage.removeItem(KEY);
  } catch {}
}
