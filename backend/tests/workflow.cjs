// Exercise real Express and Prisma in an isolated disposable database.
// Generate a separate client. Leave the main MySQL client and schema untouched.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsPath = require('node:path');
const { execFileSync } = require('node:child_process');
const root = fsPath.join(__dirname, '..');
const temp = fs.mkdtempSync(fsPath.join(root, '.workflow-'));
Object.assign(process.env, {
  NODE_ENV: 'test',
  JWT_SECRET: 'test-suite-ephemeral-secret-not-for-live-use',
  OTP_DEV_MODE: 'true',
  AUTH_REGISTRATION_FLOW: 'legacy',
  DATABASE_URL: 'file:./temporary.db',
  PRISMA_HIDE_UPDATE_MESSAGE: '1',
});
const run = (...args) => execFileSync(process.execPath, args, { cwd: root, stdio: 'pipe' });
test(
  'Seed, OTP registration, manual review, appointment lifecycle and commerce',
  { timeout: 150000 },
  async (t) => {
    t.after(() => {
      fs.rmSync(temp, { force: true, recursive: true, maxRetries: 4, retryDelay: 200 });
    });
    const schema = fsPath.join(temp, 'schema.prisma');
    run('scripts/install-sgv-schema.js', '--new', schema);
    const source = fs.readFileSync(schema, 'utf8');
    run('scripts/install-sgv-schema.js', schema);
    assert.equal(fs.readFileSync(schema, 'utf8'), source);
    require('../scripts/local-sandbox.cjs')(temp);
    const db = require('../src/lib/prisma');
    t.after(async () => db.$disconnect());
    const options = { apply: true, confirm: true };
    const seed = require('../scripts/seed-demo-data.cjs');
    await seed.main(options);
    await assert.rejects(seed.main(options), /refusing duplicate seed/);
    const fixtures = require('../demo-data/dummy-data.json').groups;
    const expected = new Map();
    for (const group of fixtures)
      expected.set(group.model, (expected.get(group.model) || 0) + group.records.length);
    for (const [model, count] of expected)
      assert.equal(await db[model[0].toLowerCase() + model.slice(1)].count(), count, model);
    const server = require('../src/server').listen(0, '127.0.0.1');
    await new Promise((ok) => server.once('listening', ok));
    t.after(() => new Promise((ok) => server.close(ok)));
    const base = 'http://127.0.0.1:' + server.address().port + '/api/v1';
    async function request(path, token, body, method = body ? 'POST' : 'GET') {
      const res = await fetch(base + path, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      return { status: res.status, data: await res.json() };
    }
    async function call(path, token, body, method, expected = body ? 201 : 200) {
      const r = await request(path, token, body, method);
      assert.equal(r.status, expected, path + ' ' + r.status + ' ' + (r.data?.message || ''));
      return r.data;
    }
    const patch = (path, token, body, code = 200) => call(path, token, body, 'PATCH', code);
    const { signAccess } = require('../src/lib/authTokens');
    const other = signAccess(await db.user.findFirst({ where: { phone: '0001000002' } }));
    const adminRow = await db.user.create({
      data: {
        phone: '0000000099',
        email: 'test@example.invalid',
        role: 'SUPER_ADMIN',
        name: 'Test Admin',
        passwordHash: await require('bcryptjs').hash('testpassword', 4),
      },
    });
    const admin = (
      await call(
        '/auth/admin-login',
        null,
        { email: adminRow.email, password: 'testpassword' },
        'POST',
        200,
      )
    ).token;
    const newAccount = async (phone, name) => {
      const original = console.info;
      let code;
      try {
        console.info = (line) => {
          code = String(line).match(/(\d{6})$/)?.[1];
        };
        await call('/auth/send-otp', null, { phone }, 'POST', 200);
      } finally {
        console.info = original;
      }
      assert.ok(code);
      const res = await call('/auth/verify-otp', null, { phone, otp: code }, 'POST', 200);
      assert.equal(res.code, 'REGISTRATION_REQUIRED');
      assert.ok(res.registrationToken);
      await call('/auth/me', res.registrationToken, null, 'GET', 401);
      const session = await call('/auth/profile', res.registrationToken, {
        name,
        place: 'Bengaluru',
        role: 'SUPER_ADMIN',
      });
      assert.equal(session.user.role, 'CUSTOMER');
      return session.token;
    };
    const provider = await newAccount('9999999911', 'Test Partner');
    const customer = await newAccount('9999999912', 'Demo Customer');
    const identity = { legalName: 'Test Partner', proofType: 'AADHAAR', city: 'Mysuru', consent: true };
    const profile = {
      identity,
      name: 'Partner',
      specialization: 'Career',
      languages: 'Kannada',
      experience: 4,
      approved: true,
    };
    await call(
      '/astrologer/profile',
      provider,
      { ...profile, identity: { ...identity, consent: false } },
      'POST',
      400,
    );
    await call(
      '/astrologer/profile',
      provider,
      { ...profile, identity: { ...identity, aadhaarNumber: 'forbidden' } },
      'POST',
      400,
    );
    const actor = await call('/astrologer/profile', provider, profile);
    assert.equal(actor.approved, false);
    const review = '/admin/astrologers/' + actor.id;
    await call('/admin/astrologers', customer, null, 'GET', 403);
    await call('/astrologer/slots', provider, null, 'GET', 403);
    await patch(review, admin, { approved: true, active: true, revision: 1 }, 400);
    await patch(review, admin, {
      approved: false,
      active: true,
      revision: 1,
      reviewNote: 'Update specialisation',
    });
    assert.equal(
      (await call('/astrologer/profile', provider)).identity.reviewNote,
      'Update specialisation',
    );
    await patch('/astrologer/profile', provider, { ...profile, specialization: 'Career and education' });
    const approval = { approved: true, active: true, identityChecked: true, revision: 3 };
    await patch(review, admin, { ...approval, revision: 1 }, 409);
    await patch(review, admin, approval);
    await patch('/astrologer/availability', provider, { available: true });
    const publicProfile = (await call('/astrologers')).find((x) => x.id === actor.id);
    assert.ok(publicProfile);
    for (const field of ['identity', 'userId', 'legalName', 'proofType', 'phone', 'city'])
      assert.equal(publicProfile[field], undefined);
    const start = Math.ceil((Date.now() + 3600000) / 1800000) * 1800000;
    const startsAt = new Date(start).toISOString();
    const [a, b, c] = await call('/astrologer/slots', provider, { startsAt, count: 3 });
    await call('/astrologer/slots', provider, { startsAt }, 'POST', 409);
    await patch('/astrologer/slots/' + c.id, provider, { state: 'CLOSED' });
    const slots = '/astrologers/' + actor.id + '/slots';
    assert.equal((await call(slots)).length, 2);
    const book = {
      astrologerId: actor.id,
      topic: 'Education',
      question: 'How can I plan?',
      slotId: a.id,
      birthDate: '1999-04-01',
    };
    await call('/consultations', provider, book, 'POST', 400);
    await call('/consultations', customer, { ...book, scheduledAt: startsAt }, 'POST', 400);
    await call('/consultations', customer, { ...book, slotId: c.id }, 'POST', 409);
    const attempts = await Promise.all(
      [customer, other].map((token) => request('/consultations', token, book)),
    );
    assert.deepEqual(attempts.map((x) => x.status).sort(), [201, 409]);
    const winner = attempts[0].status === 201 ? customer : other,
      loser = winner === customer ? other : customer;
    const row = attempts.find((x) => x.status === 201).data,
      path = '/consultations/' + row.id;
    assert.equal(row.scheduledAt, startsAt);
    assert.equal((await call('/astrologer/consultations', provider)).length, 1);
    await call(path, loser, null, 'GET', 404);
    await patch(path + '/reschedule', winner, { slotId: c.id }, 409);
    assert.deepEqual(
      (await call(slots)).map((x) => x.id),
      [b.id],
    );
    await patch(path + '/reschedule', winner, { slotId: b.id });
    assert.deepEqual(
      (await call(slots)).map((x) => x.id),
      [a.id],
    );
    await patch(path + '/status', winner, { status: 'CONFIRMED' }, 403);
    await patch(
      path + '/status',
      provider,
      { status: 'CONFIRMED', expectedScheduledAt: a.startsAt },
      409,
    );
    await patch(path + '/status', provider, { status: 'CONFIRMED', expectedScheduledAt: b.startsAt });
    await call(path + '/messages', winner, { body: 'Message' });
    await call(path + '/messages', provider, { body: 'Answer' });
    assert.equal((await call(path + '/messages', winner)).length, 2);
    await call(path + '/messages', admin, null, 'GET', 403);
    await patch(path + '/status', winner, { status: 'CANCELLED' });
    assert.equal((await call(slots)).length, 2);
    await call(path + '/messages', provider, { body: 'Too late' }, 'POST', 409);
    const chat = await call('/consultations', winner, { ...book, slotId: null });
    await patch('/consultations/' + chat.id + '/status', provider, { status: 'CONFIRMED' });
    await patch('/consultations/' + chat.id + '/status', provider, {
      status: 'COMPLETED',
      summary: 'Your session summary',
    });
    assert.equal(
      (await call('/consultations/' + chat.id + '/messages', winner))[0].body,
      'Your session summary',
    );
    const temple = (await call('/temples'))[0];
    const date = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
    const days = { checkIn: date(60), checkOut: date(62) };
    const rooms = await call(
      '/temple-rooms/availability?' + new URLSearchParams({ ...days, templeId: temple.id }),
    );
    const room = { ...days, roomId: rooms[0].id, guests: 1 };
    const stay = await call('/room-bookings', customer, room);
    await call('/room-bookings', other, room, 'POST', 409);
    await patch('/bookings/room/' + stay.id + '/cancel', other, {}, 409);
    await patch('/bookings/room/' + stay.id + '/cancel', customer, {});
    await call('/room-bookings', other, room);
    const pandit = (await call('/temples/' + temple.id + '/pandits'))[0];
    const pooja = (await call('/poojas'))[0];
    const poojaBody = {
      templeId: temple.id,
      panditId: pandit.id,
      poojaId: pooja.id,
      scheduledAt: startsAt,
      devoteeDetails: 'Test',
      amount: 1,
    };
    const saved = await call('/pooja-bookings', customer, poojaBody);
    assert.equal(Number(saved.amount), Number(pooja.price));
    await call('/pooja-bookings', other, poojaBody, 'POST', 409);
    assert.equal((await call('/bookings/my', customer)).poojas.length, 1);
    await patch('/admin/poojaBookings/' + saved.id, admin, { status: 'CONFIRMED' });
    await patch('/admin/poojaBookings/' + saved.id, admin, { status: 'COMPLETED' });
    const service = await call('/service-requests', customer, {
      kind: 'COURSE',
      title: 'Learning',
      details: 'New batch',
      place: 'Mysuru',
    });
    await patch('/service-requests/' + service.id + '/cancel', customer, {});
    const product = (await call('/products'))[0];
    const order = await call('/shop/orders', customer, {
      items: [{ productId: product.id, quantity: 2 }],
      shippingAddress: 'Bengaluru',
    });
    assert.equal(Number(order.total), Number(product.price) * 2);
    await patch('/admin/shopOrders/' + order.id, admin, { status: 'CANCELLED' });
    assert.equal((await call('/products'))[0].stock, product.stock);
  },
);
