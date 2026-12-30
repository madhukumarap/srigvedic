const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('./admin-fixture.cjs');
let env, db, server, base;
before(async () => {
  env = await start();
  db = env.db;
  await new Promise((resolve) => {
    server = env.app.listen(0, '127.0.0.1', resolve);
  });
  base = 'http://127.0.0.1:' + server.address().port + '/api/v1/admin/';
});
after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (env) await env.close();
});
async function send(method, path, body, expected = 200, role = 'SUPER_ADMIN') {
  const res = await fetch(base + path, {
    method,
    headers: {
      ...(role ? { authorization: 'Bearer ' + env.accounts[role].token } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  assert.equal(
    res.status,
    expected,
    method + ' ' + path + ' returned ' + res.status + ' ' + JSON.stringify(data),
  );
  return data;
}
const active = { active: true };
const confirmed = { status: 'CONFIRMED' };
const processing = { status: 'PROCESSING' };
const edits = {
  users: { name: 'Updated user', age: 30 },
  products: { price: 120 },
  temples: { name: 'Updated temple' },
  pandits: { name: 'Updated pandit' },
  poojas: { durationMinutes: 35 },
  rooms: { capacity: 3 },
  courses: { title: 'New course' },
  publications: { author: 'Test author' },
  services: { price: 50 },
  events: { venue: 'Hall' },
  panchanga: { tithi: 'New tithi' },
  directoryLinks: { title: 'Updated link' },
  communities: active,
  communityPosts: active,
  astrologers: { approved: true, active: true, revision: 1, identityChecked: true },
  consultations: confirmed,
  orders: processing,
  shopOrders: processing,
  poojaBookings: confirmed,
  roomBookings: confirmed,
  serviceRequests: confirmed,
};
for (const method of ['PATCH', 'PUT']) {
  test(method + ' and DELETE for each of the 21 modules', async (t) => {
    const rows = await env.seed();
    assert.equal(Object.keys(rows).length, 21);
    for (const [key, row] of Object.entries(rows)) {
      await t.test(key, async () => {
        const path = key + '/' + row.id;
        const edit = edits[key];
        const updated = await send(method, path, edit);
        assert.equal(updated.id, row.id);
        assert(!('passwordHash' in updated || 'birthPlace' in updated || 'question' in updated));
        const [name, value] = Object.entries(edit)[0];
        assert.equal(String(updated[name]), String(value));
        await send('DELETE', path, null, 403, 'CONTENT_ADMIN');
        const removed = await send('DELETE', path);
        const list = await send('GET', key);
        const saved = list.find((r) => r.id === row.id);
        assert(saved);
        if (edit.status) {
          assert.equal(removed.action, 'cancelled');
          assert.equal(saved.status, 'CANCELLED');
          await send('DELETE', path, null, 409);
          await send(method, path, edit, 409);
        } else {
          const flag = key === 'users' ? 'isActive' : key === 'panchanga' ? 'published' : 'active';
          assert.equal(saved[flag], false);
          if (key === 'astrologers') {
            assert(!saved.approved && !saved.available);
            await send(method, path, edit, 409);
          } else {
            const restored = await send(method, path, { [flag]: true });
            assert.equal(restored[flag], true);
          }
        }
      });
    }
    const slot = await db.sgvAppointmentSlot.findFirst({
      where: { astrologerId: rows.consultations.astrologerId },
    });
    assert.equal(slot.state, 'OPEN');
    assert.equal(slot.consultationId, null);
    const product = await db.product.findUnique({ where: { id: rows.products.id } });
    assert.equal(product.stock, 10, 'Cancellations must restock exactly once');
  });
}
test('Administrative access, protected accounts, body allowlists and invalid IDs', async () => {
  const rows = await env.seed();
  const user = 'users/' + rows.users.id;
  await send('DELETE', user, null, 401, '');
  await send('PATCH', user, { name: 'Other' }, 403, 'CUSTOMER');
  await send('PATCH', user, { name: 'Other' }, 403, 'CONTENT_ADMIN');
  await send('PATCH', user, { role: 'SUPER_ADMIN' }, 400);
  await send('PUT', user, { passwordHash: 'test' }, 400);
  await send('PATCH', user, { age: 0 }, 400);
  await send('DELETE', 'users/' + env.accounts.SUPER_ADMIN.id, null, 403);
  await send('PUT', 'users/' + env.accounts.SUPER_ADMIN.id, { isActive: false }, 403);
  const other = await db.user.create({
    data: { name: 'Second admin', phone: '9999999999', role: 'SUPER_ADMIN' },
  });
  await send('DELETE', 'users/' + other.id, null, 403);
  await send('DELETE', user + '?permanent=true', null, 409);
  await send('PATCH', 'products/1', { name: { set: 'test' } }, 400);
  await send('PATCH', 'products/1', {}, 400);
  await send('PATCH', 'products/1', { id: 1 }, 400);
  await send('DELETE', 'products/bad', null, 400);
  await send('DELETE', 'products/2147483648', null, 400);
  await send('DELETE', 'products/2147483647', null, 404);
  await send('DELETE', 'payments/1', null, 404);
  await send('DELETE', 'constructor/1', null, 404);
  await send('DELETE', 'products/1?permanent=yes', null, 400);
  await send('PUT', 'directoryLinks/' + rows.directoryLinks.id, { url: 'http://example.org' }, 400);
  await send(
    'PATCH',
    'astrologers/' + rows.astrologers.id,
    { active: true, approved: true, revision: 1 },
    400,
  );
  await send(
    'PATCH',
    'consultations/' + rows.consultations.id,
    { status: 'CONFIRMED', question: 'No' },
    400,
  );
  await send('DELETE', 'astrologers/' + rows.consultations.astrologerId, null, 409);
  await send('DELETE', 'users/' + env.accounts.CUSTOMER.id, null, 409);
  await send('PATCH', 'shopOrders/' + rows.shopOrders.id, processing, 403, 'FINANCE_ADMIN');
  await send('PATCH', 'shopOrders/' + rows.shopOrders.id, processing, 200, 'STORE_ADMIN');
  await send('PATCH', 'serviceRequests/' + rows.serviceRequests.id, confirmed, 200, 'TEMPLE_ADMIN');
});
test('Permanent deletion requires an archived, unlinked catalog entry and Super Admin', async () => {
  const rows = await env.seed();
  for (const key of [
    'products',
    'temples',
    'poojas',
    'rooms',
    'pandits',
    'courses',
    'publications',
    'services',
    'events',
    'panchanga',
    'directoryLinks',
  ]) {
    const path = key + '/' + rows[key].id;
    await send('DELETE', path + '?permanent=true', null, 409);
    await send('DELETE', path);
    await send('DELETE', path + '?permanent=true', null, 403, 'STORE_ADMIN');
    if (['products', 'temples', 'poojas', 'rooms', 'pandits'].includes(key)) {
      await send('DELETE', path + '?permanent=true', null, 409);
    } else {
      const deleted = await send('DELETE', path + '?permanent=true');
      assert.equal(deleted.action, 'deleted');
      await send('DELETE', path + '?permanent=true', null, 404);
    }
  }
  const product = await db.product.create({ data: { name: 'Unlinked', price: 4, active: false } });
  await send('DELETE', 'products/' + product.id + '?permanent=true');
});
test('Paid, pending checkout and shipped records are protected on every verb', async () => {
  const rows = await env.seed();
  for (const [key, field, status] of [
    ['orders', 'orderId', 'CAPTURED'],
    ['poojaBookings', 'poojaBookingId', 'CREATED'],
    ['roomBookings', 'roomBookingId', 'AUTHORIZED'],
  ]) {
    await db.payment.create({
      data: {
        userId: env.accounts.CUSTOMER.id,
        [field]: rows[key].id,
        amount: 10,
        providerOrderId: 'provider-' + field,
        status,
      },
    });
    const path = key + '/' + rows[key].id;
    await send('DELETE', path, null, 409);
    await send('PATCH', path, { status: 'CANCELLED' }, 409);
    await send('PUT', path, { status: 'CANCELLED' }, 409);
  }
  const path = 'shopOrders/' + rows.shopOrders.id;
  await db.sgvShopOrder.update({
    where: { id: rows.shopOrders.id },
    data: { paymentMethod: 'RAZORPAY' },
  });
  await send('DELETE', path, null, 409);
  await db.sgvCommerce.create({
    data: {
      orderId: rows.shopOrders.id,
      checkoutKey: 'test',
      requestHash: 'test',
      recipient: {},
      paymentStatus: 'CAPTURED',
      channelOrderId: 'test',
    },
  });
  await send('DELETE', path, null, 409);
  await db.sgvCommerce.update({
    where: { orderId: rows.shopOrders.id },
    data: { shipmentId: 'example' },
  });
  await send('PUT', path, processing, 409);
  const consult = 'consultations/' + rows.consultations.id;
  await send('PATCH', consult, confirmed);
  await send('PATCH', consult, { status: 'COMPLETED' }, 409);
});
test('Confirmed direct delete handles all 11 active catalog modules and keeps linked records visible', async () => {
  const rows = await env.seed();
  const keys = [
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
  for (const key of keys) {
    const id = rows[key].id;
    const path = key + '/' + id + '?permanent=true&confirmId=';
    await send('DELETE', path + (id + 1), null, 400);
    await send('DELETE', path + id, null, 403, 'CONTENT_ADMIN');
    const linked = ['products', 'temples', 'pandits', 'poojas', 'rooms'].includes(key);
    const result = await send('DELETE', path + id, null, linked ? 409 : 200);
    const current = (await send('GET', key)).find((r) => r.id === id);
    if (linked) assert.equal(current.active, true, key + ' must remain active after rollback');
    else {
      assert.equal(result.action, 'deleted');
      assert.equal(current, undefined, key);
    }
  }
  for (const key of Object.keys(rows).filter((k) => !keys.includes(k))) {
    const id = rows[key].id;
    await send('DELETE', key + '/' + id + '?permanent=true&confirmId=' + id, null, 409);
  }
  const item = await db.product.create({ data: { name: 'Spare product', price: 12 } });
  const path = 'products/' + item.id;
  await send('DELETE', path + '?confirmId=' + item.id, null, 400);
  await send('DELETE', path + '?permanent=true&confirmId=' + item.id);
  assert.equal(await db.product.findUnique({ where: { id: item.id } }), null);
});
