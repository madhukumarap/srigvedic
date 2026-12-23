import type { Config, Field, Column } from '../config/resources';
export type DataRow = Record<string, unknown>;
export type Values = Record<string, string>;
export const humanize = (v: string) =>
  v
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .toLowerCase()
    .replace(/^./, (c) => c.toUpperCase());
export function recordTitle(row: DataRow, config?: Config): string {
  const key = config?.titleKeys.find(
    (k) => row[k] !== null && row[k] !== undefined && String(row[k]).trim() !== '',
  );
  if (key === 'id') return (config?.singular || 'Record') + ' #' + row.id;
  return key
    ? String(row[key])
    : String(
        row.name ||
          row.title ||
          row.fullName ||
          row.orderNumber ||
          row.email ||
          row.phone ||
          `${config?.singular || 'Record'} #${row.id ?? '—'}`,
      );
}
export function toInput(value: unknown, field: Field): string {
  if (value === undefined || value === null) return '';
  if (field.type === 'boolean')
    return value === true || value === 1 || String(value).toLowerCase() === 'true' ? 'true' : 'false';
  if (field.type === 'json') {
    try {
      return JSON.stringify(typeof value === 'string' ? JSON.parse(value) : value, null, 2);
    } catch {
      return String(value);
    }
  }
  if (field.type === 'date') return String(value).slice(0, 10);
  if (field.type === 'datetime-local') {
    const d = new Date(String(value));
    return Number.isNaN(d.getTime())
      ? ''
      : new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }
  return String(value);
}
export function initialValues(fields: Field[], row?: DataRow | null): Values {
  return Object.fromEntries(
    fields.map((f) => [f.name, row ? toInput(row[f.name], f) : (f.defaultValue ?? '')]),
  );
}
export function validDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00.000Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
export function buildBody(fields: Field[], values: Values, row?: DataRow | null): DataRow {
  const body: DataRow = {};
  for (const f of fields) {
    const raw = values[f.name] ?? '',
      v = raw.trim();
    if (row && raw === toInput(row[f.name], f)) continue;
    if (v === '') {
      if (f.required) throw new Error(f.label + ' is required.');
      if (row && row[f.name] != null) {
        if (f.type === 'json') throw new Error(f.label + ': enter {} or [] to clear its contents.');
        if (f.nullable) body[f.name] = null;
      }
      continue;
    }
    if (f.type === 'integer' || f.type === 'decimal') {
      const n = Number(v);
      if (
        !Number.isFinite(n) ||
        (f.type === 'integer' && !Number.isSafeInteger(n)) ||
        (f.min !== undefined && n < f.min) ||
        (f.max !== undefined && n > f.max)
      )
        throw new Error(
          f.label +
            ' must be a valid ' +
            (f.type === 'integer' ? 'whole number' : 'number') +
            (f.min !== undefined ? ' ≥ ' + f.min : '') +
            (f.max !== undefined ? ' and ≤ ' + f.max : '') +
            '.',
        );
      body[f.name] = n;
    } else if (f.type === 'boolean') {
      if (v !== 'true' && v !== 'false') throw new Error(f.label + ' must be true or false.');
      body[f.name] = v === 'true';
    } else if (f.type === 'date') {
      if (!validDate(v)) throw new Error(f.label + ' is not a valid date.');
      body[f.name] = v + 'T00:00:00.000Z';
    } else if (f.type === 'datetime-local') {
      const d = new Date(v);
      if (
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v) ||
        !validDate(v.slice(0, 10)) ||
        !Number.isFinite(d.getTime())
      )
        throw new Error(f.label + ' is not a valid time.');
      body[f.name] = d.toISOString();
    } else if (f.type === 'json') {
      try {
        const data = JSON.parse(v);
        if (data === null || typeof data !== 'object') throw new Error();
        body[f.name] = data;
      } catch {
        throw new Error(f.label + ' must be a valid JSON object or array.');
      }
    } else if (f.type === 'select') {
      if (!f.options?.includes(v)) throw new Error(f.label + ' is not a supported value.');
      body[f.name] = v;
    } else if (f.type === 'url') {
      try {
        const parsed = new URL(v);
        if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error();
      } catch {
        throw new Error(f.label + ' must be a valid HTTP or HTTPS URL.');
      }
      body[f.name] = v;
    } else if (f.type === 'email') {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new Error('Enter a valid email address.');
      body[f.name] = v;
    } else body[f.name] = v;
  }
  const effective = { ...row, ...body };
  if (
    (Object.hasOwn(body, 'startsAt') || Object.hasOwn(body, 'endsAt')) &&
    effective.startsAt &&
    effective.endsAt &&
    Date.parse(String(effective.endsAt)) <= Date.parse(String(effective.startsAt))
  )
    throw new Error('End time must be later than the start time.');
  return body;
}
export function displayValue(value: unknown, format?: Column['format']): string {
  if (value === undefined || value === null || value === '') return '—';
  if (format === 'money') {
    const n = Number(value);
    return Number.isFinite(n)
      ? new Intl.NumberFormat('en-IN', {
          style: 'currency',
          currency: 'INR',
          maximumFractionDigits: 2,
        }).format(n)
      : '—';
  }
  if (format === 'date') {
    const date = new Date(String(value));
    return Number.isNaN(date.getTime())
      ? String(value)
      : new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' }).format(date);
  }
  if (format === 'datetime') {
    const date = new Date(String(value));
    return Number.isNaN(date.getTime())
      ? String(value)
      : new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
  }
  if (format === 'number') {
    const n = Number(value);
    return Number.isFinite(n) ? n.toLocaleString('en-IN') : String(value);
  }
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'object') return JSON.stringify(value, null, 2);
  if (format === 'status') return humanize(String(value));
  return String(value);
}
export function statusOf(row: DataRow, key?: string): string {
  if (!key) return '';
  const value = row[key];
  if (value === undefined || value === null || value === '') return '';
  if (
    typeof value === 'boolean' ||
    value === 1 ||
    value === 0 ||
    value === 'true' ||
    value === 'false'
  ) {
    const truth = value === true || value === 1 || value === 'true';
    return key === 'approved'
      ? truth
        ? 'APPROVED'
        : 'PENDING APPROVAL'
      : key === 'published'
        ? truth
          ? 'PUBLISHED'
          : 'DRAFT'
        : truth
          ? 'ACTIVE'
          : 'INACTIVE';
  }
  return String(value).toUpperCase();
}
const PRIVATE_KEYS =
  /^(password|passwordhash|hashedpassword|token|accesstoken|refreshtoken|registrationtoken|secret|otp|hash|rawresponse|providersignature)$/i;
// Defensive display filtering; the API itself must never return these secrets.
export function sanitizeRecord(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitizeRecord);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .filter(([k]) => !PRIVATE_KEYS.test(k))
        .map(([k, v]) => [k, sanitizeRecord(v)]),
    );
  return value;
}
