import type { AdminUser, ResourceKey } from './resources';
import type { DataRow } from '../lib/format';

type Permissions = { edit: boolean; delete: boolean };
export type Removal = 'Archive' | 'Unpublish' | 'Deactivate' | 'Cancel' | 'Delete permanently';
const catalog = new Set<ResourceKey>([
  'products',
  'temples',
  'pandits',
  'poojas',
  'rooms',
  'courses',
  'publications',
  'services',
  'events',
  'panchanga',
  'directoryLinks',
]);
const bookings: Record<string, string[]> = {
  PENDING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['COMPLETED', 'CANCELLED'],
};
const orders: Record<string, string[]> = {
  PENDING: ['PROCESSING', 'CANCELLED'],
  PAID: ['PROCESSING'],
  PROCESSING: ['SHIPPED', 'CANCELLED'],
  SHIPPED: ['DELIVERED'],
};

export function nextStatuses(key: ResourceKey, row: DataRow): string[] | undefined {
  const current = String(row.status);
  if (key === 'orders') return orders[current] ?? [];
  if (key === 'shopOrders') {
    if (!row.paymentStatus || current === 'PAID') return [];
    if (row.shipmentId || row.shippingAction || row.dimensions || row.awb || row.shippingOrderId)
      return [];
    if (row.paymentMethod === 'COD') return orders[current] ?? [];
    if (row.paymentMethod !== 'RAZORPAY' || row.paymentStatus !== 'CAPTURED') return [];
    return (orders[current] ?? []).filter((s) => s !== 'CANCELLED');
  }
  if (['poojaBookings', 'roomBookings', 'serviceRequests', 'consultations'].includes(key)) {
    const choices = bookings[current] ?? [];
    if (key !== 'consultations' || !row.scheduledAt) return choices;
    const scheduled = Date.parse(String(row.scheduledAt));
    return choices.filter(
      (s) => s === 'CANCELLED' || (s === 'COMPLETED' ? scheduled <= Date.now() : scheduled > Date.now()),
    );
  }
}

export function actionsFor(key: ResourceKey, row: DataRow, actor: AdminUser, permissions: Permissions) {
  const protectedAccount =
    key === 'users' && (String(row.id) === String(actor.id) || row.role === 'SUPER_ADMIN');
  const choices = nextStatuses(key, row);
  const editable =
    row.id != null && !protectedAccount && permissions.edit && (!choices || choices.length > 0);
  const visible = row[key === 'panchanga' ? 'published' : 'active'];
  const canDeletePermanently =
    actor.role === 'SUPER_ADMIN' &&
    permissions.delete &&
    row.id != null &&
    catalog.has(key) &&
    typeof visible === 'boolean';
  let removal: Removal | undefined;
  if (row.id != null && !protectedAccount && permissions.delete) {
    if (choices) {
      if (choices.includes('CANCELLED')) removal = 'Cancel';
    } else if (key === 'users' || key === 'astrologers') {
      if (row[key === 'users' ? 'isActive' : 'active']) removal = 'Deactivate';
    } else if (visible === true) {
      removal = key === 'panchanga' ? 'Unpublish' : 'Archive';
    }
  }
  return { editable, removal, canDeletePermanently };
}

export function consequence(key: ResourceKey, action: Removal) {
  if (action === 'Delete permanently')
    return 'This permanently removes the record from the app and dashboard. You cannot undo this. If other records depend on it, nothing will change.';
  if (action === 'Deactivate')
    return key === 'users'
      ? 'This blocks sign-in and keeps the account history. Edit the user to reactivate access.'
      : 'This removes the astrologer from the directory and clears approval and availability. A new approval is required to return.';
  if (action === 'Cancel') {
    if (key === 'shopOrders')
      return 'The order will be cancelled and the items returned to stock. The order history stays available.';
    if (key === 'consultations')
      return 'This ends the consultation and releases any future appointment slot. The history stays available.';
    if (key === 'serviceRequests')
      return 'The request will be cancelled and kept in the service history.';
    return 'The record will remain in the history. This action does not issue a refund. Open payments must be reviewed first.';
  }
  if (action === 'Unpublish')
    return 'This entry will become a draft. You can publish it again from Edit.';
  return 'This hides the record from the app and keeps its history. You can restore visibility from Edit.';
}
