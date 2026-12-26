// Route integration tests using Express and an in-memory Prisma-shaped test double.
// Run: node --test tests/sgv-routes.test.js (requires existing backend dependencies).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { createSgvRouter, canTransition } = require('../src/routes/sgv');
const { signAccess } = require('../src/lib/authTokens');
process.env.JWT_SECRET = 'local-test-signing-key-not-for-production';
const user = (id, role = 'CUSTOMER') => ({
  id,
  role,
  name: 'User ' + id,
  phone: '99999999' + String(id).padStart(2, '0'),
  isActive: true,
});
function makeDb() {
  const tables = {
    user: [user(1), user(2), user(3), user(9, 'SUPER_ADMIN'), user(8, 'FINANCE_ADMIN')],
    sgvPartnerReview: [],
    sgvAppointmentSlot: [],
    sgvAstrologer: [],
    sgvConsultation: [],
    sgvConsultationMessage: [],
    sgvServiceRequest: [],
    sgvDirectoryLink: [],
    sgvCommunity: [],
    sgvCommunityMember: [],
    sgvCommunityPost: [],
    sgvShopOrder: [],
    sgvCommerce: [],
    product: [{ id: 1, name: 'Lamp', price: 125, stock: 5, active: true }],
    pandit: [{ id: 1, name: 'Pandit', active: true, phone: 'PRIVATE' }],
  };
  const db = {};
  const match = (row, where = {}) =>
    Object.entries(where).every(([k, v]) =>
      v && typeof v === 'object' && !Array.isArray(v)
        ? k === 'communityId_userId'
          ? match(row, v)
          : 'in' in v
            ? v.in.includes(row[k])
            : 'gt' in v
              ? row[k] > v.gt
              : 'gte' in v
                ? row[k] >= v.gte
                : false
        : row[k] === v,
    );
  const pick = (r, select) =>
    !r
      ? null
      : select
        ? Object.fromEntries(
            Object.keys(select)
              .filter((k) => select[k])
              .map((k) => [k, r[k]]),
          )
        : { ...r };
  const defaults = {
    sgvPartnerReview: { revision: 1 },
    sgvAppointmentSlot: { state: 'OPEN', consultationId: null },
    sgvAstrologer: { approved: false, active: true, available: false },
    sgvConsultation: { status: 'PENDING' },
    sgvShopOrder: { status: 'PENDING', paymentMethod: 'COD' },
    sgvCommunity: { active: true },
    sgvCommunityPost: { active: true },
    sgvServiceRequest: { status: 'PENDING' },
  };
  for (const [name, arr] of Object.entries(tables)) {
    const m = (db[name] = {
      findUnique: async ({ where, select }) =>
        pick(
          arr.find((r) => match(r, where)),
          select,
        ),
      findFirst: async ({ where, select }) =>
        pick(
          arr.find((r) => match(r, where)),
          select,
        ),
      findMany: async ({ where, select, orderBy, take } = {}) => {
        let found = arr.filter((r) => match(r, where));
        if (orderBy?.id === 'desc') found = found.slice().sort((a, b) => b.id - a.id);
        if (orderBy?.id === 'asc') found = found.slice().sort((a, b) => a.id - b.id);
        return found.slice(0, take || found.length).map((r) => pick(r, select));
      },
      create: async ({ data }) => {
        const row = {
          id: Math.max(0, ...arr.map((x) => x.id)) + 1,
          createdAt: new Date(),
          ...defaults[name],
          ...data,
        };
        arr.push(row);
        return { ...row };
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const r of arr.filter((x) => match(x, where))) {
          for (const [k, v] of Object.entries(data)) {
            r[k] =
              v && typeof v === 'object' && 'increment' in v
                ? r[k] + v.increment
                : v && typeof v === 'object' && 'decrement' in v
                  ? r[k] - v.decrement
                  : v;
          }
          count++;
        }
        return { count };
      },
      update: async ({ where, data }) => {
        const r = arr.find((x) => match(x, where));
        if (!r) throw Object.assign(Error('missing'), { code: 'P2025' });
        await m.updateMany({ where, data });
        return { ...r };
      },
      upsert: async ({ where, create, update }) =>
        (await m.findUnique({ where })) ? m.update({ where, data: update }) : m.create({ data: create }),
    });
  }
  db.$transaction = async (fn) => {
    const backup = structuredClone(tables);
    try {
      return await fn(db);
    } catch (e) {
      for (const key in tables) tables[key].splice(0, tables[key].length, ...backup[key]);
      throw e;
    }
  };
  return { db, tables };
}
test('state transitions reject reopening closed consultations', () => {
  assert.equal(canTransition('PENDING', 'CONFIRMED'), true);
  assert.equal(canTransition('COMPLETED', 'CONFIRMED'), false);
  assert.equal(canTransition('CANCELLED', 'PENDING'), false);
});
test('end-to-end route contracts with fake persistence', async (t) => {
  const { db, tables } = makeDb();
  const app = express();
  app.use(express.json());
  app.use('/api/v1', createSgvRouter(db));
  app.use((err, req, res, next) => res.status(500).json({ message: err.message }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port + '/api/v1';
  const call = async (path, uid, method = 'GET', body) => {
    const res = await fetch(base + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(uid ? { Authorization: 'Bearer ' + signAccess(tables.user.find((u) => u.id === uid)) } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    return { status: res.status, data: await res.json() };
  };
  const profile = {
    identity: { legalName: 'Test', city: 'Bengaluru', proofType: 'PASSPORT', consent: true },
    name: 'Astro A',
    specialization: 'Vedic',
    languages: 'Kannada',
    experience: 5,
    approved: true,
    available: true,
  };
  let r = await call('/astrologer/profile', 2, 'POST', profile);
  assert.equal(r.status, 201);
  assert.equal(r.data.approved, false);
  assert.equal(r.data.available, false);
  const astrologerId = r.data.id;
  assert.equal((await call('/astrologers')).data.length, 0);
  assert.equal((await call('/astrologer/availability', 2, 'PATCH', { available: true })).status, 403);
  assert.equal(
    (await call('/admin/astrologers/' + astrologerId, 2, 'PATCH', { approved: true })).status,
    403,
  );
  assert.equal(
    (
      await call('/admin/astrologers/' + astrologerId, 9, 'PATCH', {
        approved: true,
        active: true,
        revision: 1,
        identityChecked: true,
      })
    ).status,
    200,
  );
  assert.equal((await call('/astrologer/availability', 2, 'PATCH', { available: true })).status, 200);
  r = await call('/astrologers');
  assert.equal(r.data.length, 1);
  assert.equal(r.data[0].userId, undefined);
  assert.equal(
    (await call('/consultations', null, 'POST', { astrologerId, topic: 'Job', question: 'Question' }))
      .status,
    401,
  );
  r = await call('/consultations', 1, 'POST', {
    astrologerId,
    topic: 'Job',
    question: 'Question',
    birthDate: '1998-01-01',
  });
  assert.equal(r.status, 201);
  const id = r.data.id;
  assert.equal((await call('/consultations/' + id, 3)).status, 404);
  assert.equal((await call('/consultations/' + id + '/messages', 3)).status, 404);
  assert.equal(
    (await call('/consultations/' + id + '/messages', 1, 'POST', { body: 'Hello' })).status,
    409,
  );
  assert.equal(
    (await call('/consultations/' + id + '/status', 1, 'PATCH', { status: 'CONFIRMED' })).status,
    403,
  );
  assert.equal(
    (await call('/consultations/' + id + '/status', 2, 'PATCH', { status: 'CONFIRMED' })).status,
    200,
  );
  assert.equal(
    (
      await call('/consultations/' + id + '/messages', 1, 'POST', {
        body: 'Hello',
        senderRole: 'ASTROLOGER',
      })
    ).data.senderRole,
    'CUSTOMER',
  );
  assert.equal(
    (await call('/consultations/' + id + '/messages', 2, 'POST', { body: 'Reply' })).data.senderRole,
    'ASTROLOGER',
  );
  assert.equal((await call('/consultations/' + id + '/messages', 1)).data.length, 2);
  assert.equal((await call('/admin/consultations', 9)).data[0].birthDate, undefined);
  assert.equal(
    (await call('/consultations/' + id + '/status', 2, 'PATCH', { status: 'COMPLETED' })).status,
    200,
  );
  assert.equal(
    (await call('/consultations/' + id + '/messages', 1, 'POST', { body: 'No' })).status,
    409,
  );
  // Links reject unsafe schemes and are managed by scoped admins.
  assert.equal(
    (
      await call('/admin/directoryLinks', 1, 'POST', {
        kind: 'CAMPAIGN',
        title: 'Test',
        url: 'https://example.org',
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await call('/admin/directoryLinks', 9, 'POST', {
        kind: 'CAMPAIGN',
        title: 'Test',
        url: 'javascript:alert(1)',
      })
    ).status,
    400,
  );
  r = await call('/admin/directoryLinks', 9, 'POST', {
    kind: 'CAMPAIGN',
    title: 'Test',
    url: 'https://example.org',
  });
  assert.equal(r.status, 201);
  assert.equal((await call('/links?kind=CAMPAIGN')).data.length, 1);
  // Purohit directory must not reveal private phone fields.
  assert.equal((await call('/purohits')).data[0].phone, undefined);
  assert.equal(
    (
      await call('/service-requests', 1, 'POST', {
        kind: 'POOJA',
        title: 'Gruhapravesha',
        place: 'Bengaluru',
        details: 'Request',
        panditId: 1,
      })
    ).status,
    201,
  );
  assert.equal((await call('/service-requests/my', 3)).data.length, 0);
  // Community membership gating.
  r = await call('/communities', 1, 'POST', { name: 'Vedic learning', description: 'Learn together' });
  assert.equal(r.status, 201);
  const group = r.data.id;
  assert.equal((await call('/communities/' + group + '/posts', 3, 'POST', { body: 'Hi' })).status, 403);
  assert.equal((await call('/communities/' + group + '/join', 3, 'POST')).status, 200);
  assert.equal((await call('/communities/' + group + '/posts', 3, 'POST', { body: 'Hi' })).status, 201);
  // Totals come from server and stock is restored exactly once on cancellation.
  r = await call('/shop/orders', 1, 'POST', {
    items: [{ productId: 1, quantity: 2, unitPrice: 1 }],
    shippingAddress: 'Bengaluru',
    total: 1,
  });
  assert.equal(r.status, 201);
  assert.equal(Number(r.data.total), 250);
  assert.equal(tables.product[0].stock, 3);
  const order = r.data.id;
  assert.equal(
    (
      await call('/shop/orders', 1, 'POST', {
        items: [{ productId: 1, quantity: 10 }],
        shippingAddress: 'Test',
      })
    ).status,
    409,
  );
  assert.equal((await call('/shop/orders/my', 3)).data.length, 0);
  assert.equal(
    (await call('/admin/shopOrders/' + order, 9, 'PATCH', { status: 'CANCELLED' })).status,
    200,
  );
  assert.equal(tables.product[0].stock, 5);
  assert.equal(
    (await call('/admin/shopOrders/' + order, 9, 'PATCH', { status: 'CANCELLED' })).status,
    409,
  );
  assert.equal(tables.product[0].stock, 5);
});
