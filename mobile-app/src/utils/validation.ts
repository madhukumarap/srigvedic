export function normalizePhone(value: string): string {
  const clean = value.trim().replace(/[\s()-]/g, '');
  return clean.replace(/^\+91/, '').replace(/^91(?=[6-9]\d{9}$)/, '');
}
export const validPhone = (value: string) => /^[6-9]\d{9}$/.test(value);
export const validOtp = (value: string) => /^\d{6}$/.test(value);
export const validEmail = (value: string) =>
  !value.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
export const validAge = (value: string) =>
  !value.trim() || (/^\d+$/.test(value.trim()) && Number(value) >= 1 && Number(value) <= 120);
export function dayIso(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
    ? date.toISOString()
    : null;
}
export function todayIndia(now = new Date()): string {
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}
export function bookingTime(date: string, time: string): string | null {
  if (!dayIso(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const moment = new Date(date + 'T' + time + ':00+05:30');
  return Number.isFinite(moment.getTime()) ? moment.toISOString() : null;
}
export function stayNights(start: string, end: string): number {
  const a = dayIso(start),
    b = dayIso(end);
  return a && b ? Math.max(0, (Date.parse(b) - Date.parse(a)) / 86400000) : 0;
}
export function money(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  const n = Number(value);
  return Number.isFinite(n)
    ? '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: 0 })
    : '—';
}
export const nameOf = (
  item: { name?: string | null; title?: string | null } | null | undefined,
  fallback = 'Sri G Vedic',
) => item?.name || item?.title || fallback;
export function formatDate(value: unknown, dateOnly = false): string {
  if (typeof value !== 'string' || !value) return '—';
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) return value;
  return parsed.toLocaleString('en-IN', {
    timeZone: dateOnly ? 'UTC' : 'Asia/Kolkata',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    ...(dateOnly ? {} : { hour: 'numeric', minute: '2-digit' }),
  });
}
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
}
