import { displayValue, humanize, type DataRow } from './format';

export type BookingKey = 'poojaBookings' | 'roomBookings';
type Named = { id: number; name: string };
type Attempt = {
  id: number;
  amount: string | number;
  status: string;
  createdAt: string;
  providerOrderId?: string;
  providerPaymentId?: string | null;
};
export type Booking = DataRow & {
  id: number;
  userId: number;
  customer?: (Named & { phone?: string; email?: string }) | null;
  temple?: Named;
  pooja?: Named & { durationMinutes?: number; description?: string };
  pandit?: Named | null;
  room?: Named & { temple?: Named; capacity?: number; description?: string };
  status: string;
  paymentStatus?: string;
  payments?: Attempt[];
  createdAt: string;
  adminTrash?: { removedAt: string; removedBy: number };
  canTrash?: boolean;
  cancelBlocked?: boolean;
};
const istDay = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: 'short',
  day: 'numeric',
});
const istTime = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});
export function when(value: unknown, part: 'day' | 'time' | 'both' = 'both') {
  const d = new Date(String(value));
  if (!Number.isFinite(+d)) return '—';
  if (part === 'day') return istDay.format(d);
  const clock = istTime.format(d).toUpperCase() + ' IST';
  return part === 'time' ? clock : istDay.format(d) + ' · ' + clock;
}
export function notes(input: unknown): string {
  if (typeof input !== 'string') return displayValue(input);
  const value = input.trim();
  if (value.startsWith('"') && value.endsWith('"')) {
    try {
      const text = JSON.parse(value);
      if (typeof text === 'string') return text.trim() || '—';
    } catch {
      /* Keep free-form text intact. */
    }
  }
  return value || '—';
}
export function bookingInfo(row: Booking, resource: BookingKey) {
  const pooja = resource === 'poojaBookings';
  const item = pooja ? row.pooja : row.room;
  const place = pooja ? row.temple : row.room?.temple;
  const templeId = place?.id ?? row.templeId;
  const name = item?.name || (pooja ? 'Pooja #' + row.poojaId : 'Room #' + row.roomId);
  const temple = place?.name || (templeId ? 'Temple #' + templeId : 'Temple unavailable');
  const pandit = row.pandit?.name || (row.panditId ? 'Pandit #' + row.panditId : 'Unassigned');
  const customer = row.customer?.name || 'Customer #' + row.userId;
  const schedule = pooja ? when(row.scheduledAt, 'day') : displayValue(row.checkIn, 'date');
  const time = pooja ? when(row.scheduledAt, 'time') : 'to ' + displayValue(row.checkOut, 'date');
  const devotee = notes(row.devoteeDetails);
  const amount = displayValue(row.amount, 'money');
  const status = row.paymentStatus || 'UNAVAILABLE';
  const title = (pooja ? 'Pooja' : 'Room') + ' booking #' + row.id;
  const search = [
    title,
    name,
    temple,
    customer,
    row.customer?.phone,
    row.customer?.email,
    pooja && pandit,
    devotee,
    row.userId,
    row.poojaId,
    row.roomId,
    row.panditId,
    templeId,
    schedule,
    time,
    amount,
    row.status,
    humanize(status),
    ...(row.payments || []).flatMap((p) => [p.providerOrderId, p.providerPaymentId, p.id]),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return {
    title,
    name,
    temple,
    templeId,
    pandit,
    customer,
    schedule,
    time,
    devotee,
    amount,
    status,
    search,
    description: item?.description,
  };
}
