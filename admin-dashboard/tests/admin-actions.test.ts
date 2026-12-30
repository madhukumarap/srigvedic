import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actionsFor, nextStatuses } from '../src/config/recordActions';
import { permissions, navGroups, type AdminUser, type ResourceKey } from '../src/config/resources';

const actor: AdminUser = { id: 1, role: 'SUPER_ADMIN' };
function actions(key: ResourceKey, fields: Record<string, unknown> = {}) {
  return actionsFor(
    key,
    {
      id: 10,
      active: true,
      isActive: true,
      published: true,
      status: 'PENDING',
      paymentMethod: 'COD',
      paymentStatus: 'COD',
      ...fields,
    },
    actor,
    permissions(key, actor.role),
  );
}
test('All 21 dashboard modules have edit and removal actions on eligible records', () => {
  const keys = navGroups.flatMap((group) => group.items);
  assert.equal(new Set(keys).size, 21);
  for (const key of keys) {
    assert(actions(key).editable, key);
    assert(actions(key).removal, key);
    assert.equal(permissions(key, 'CONTENT_ADMIN').delete, false, key);
  }
});
test('User protection and explicit configuration are enforced', () => {
  for (const fields of [{ id: '1' }, { role: 'SUPER_ADMIN' }]) {
    const state = actions('users', fields);
    assert.equal(state.editable, false);
    assert.equal(state.removal, undefined);
  }
  assert.equal(permissions('users', 'CONTENT_ADMIN').edit, false);
  assert.equal(permissions('users', 'SUPER_ADMIN', { delete: false, userEdit: false }).edit, false);
  assert.equal(permissions('products', 'SUPER_ADMIN', { delete: false, userEdit: false }).delete, false);
  assert.equal(permissions('shopOrders', 'FINANCE_ADMIN').edit, false);
});
test('The archive, unpublish and deactivate options stay separate from permanent deletion', () => {
  assert.equal(actions('products').removal, 'Archive');
  assert.equal(actions('products', { active: false }).removal, undefined);
  assert.equal(actions('users', { isActive: false }).removal, undefined);
  assert.equal(actions('communityPosts', { active: false }).removal, undefined);
  assert.equal(actions('panchanga').removal, 'Unpublish');
  assert.equal(actions('astrologers').removal, 'Deactivate');
});
test('Only valid status changes are offered', () => {
  assert.deepEqual(
    nextStatuses('consultations', { status: 'CONFIRMED', scheduledAt: '2100-01-01T00:00:00Z' }),
    ['CANCELLED'],
  );
  assert.deepEqual(
    nextStatuses('consultations', { status: 'PENDING', scheduledAt: '2000-01-01T00:00:00Z' }),
    ['CANCELLED'],
  );
  assert.equal(actions('orders', { status: 'PAID' }).removal, undefined);
  assert.equal(
    actions('shopOrders', { paymentMethod: 'RAZORPAY', paymentStatus: 'CAPTURED' }).removal,
    undefined,
  );
  assert.equal(actions('shopOrders', { shipmentId: 'SHIPPED' }).editable, false);
  assert.equal(actions('roomBookings', { status: 'COMPLETED' }).editable, false);
  assert.equal(actions('serviceRequests', { status: 'CANCELLED' }).removal, undefined);
});

test('Only the 11 catalog modules offer direct Delete for active and archived records', () => {
  const expected = [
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
  ];
  for (const key of navGroups.flatMap((g) => g.items)) {
    assert.equal(actions(key).canDeletePermanently, expected.includes(key), key);
    assert.equal(
      actions(key, { active: false, published: false }).canDeletePermanently,
      expected.includes(key),
      key,
    );
    assert.equal(actions(key, { id: null }).canDeletePermanently, false);
    assert.equal(
      actionsFor(
        key,
        { id: 10, active: true, published: true },
        { id: 2, role: 'CONTENT_ADMIN' },
        { edit: true, delete: true },
      ).canDeletePermanently,
      false,
    );
    assert.equal(
      actionsFor(key, { id: 10, active: true, published: true }, actor, { edit: true, delete: false })
        .canDeletePermanently,
      false,
    );
  }
});
