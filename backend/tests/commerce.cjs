// API integration tests use a fresh SQLite database and deterministic provider responses.
// No external request is permitted, including when a developer has a real .env file.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const key = () => crypto.randomBytes(32).toString('hex');
Object.assign(process.env, {
  JWT_SECRET: key(),
  NODE_ENV: 'test',
  OTP_DEV_MODE: 'false',
  RAZORPAY_KEY_ID: 'mock_key',
  RAZORPAY_KEY_SECRET: key(),
  RAZORPAY_WEBHOOK_SECRET: key(),
  SHIPROCKET_ENABLED: 'true',
  SHIPROCKET_EMAIL: 'shipping@example.invalid',
  SHIPROCKET_PASSWORD: key(),
  SHIPROCKET_WEBHOOK_TOKEN: key(),
  SHIPROCKET_PICKUP_LOCATION: 'Test warehouse',
  SHIPROCKET_PICKUP_PINCODE: '560001',
  SHOP_HOLD_MINUTES: '30',
});
const temp = fs.mkdtempSync(path.join(__dirname, '../.workflow-commerce-'));
const env = process.env;
const hmac = (key, s) => crypto.createHmac('sha256', key).update(s).digest('hex');
const sign = (order, id) => ({
  razorpay_order_id: order,
  razorpay_payment_id: id,
  razorpay_signature: hmac(env.RAZORPAY_KEY_SECRET, order + '|' + id),
});
const recipient = {
  name: 'Demo Customer',
  email: 'buyer@example.invalid',
  phone: '9000000001',
  line: '10 Test Street',
  city: 'Bengaluru',
  pincode: '560002',
  state: 'Karnataka',
};
const pack = { length: 15, breadth: 10, height: 5, weight: 0.3 };
const reply = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });
test(
  'Shop integration with local Express, Prisma and simulated providers',
  { timeout: 120000 },
  async (t) => {
    t.after(() => fs.rmSync(temp, { force: true, recursive: true, maxRetries: 4, retryDelay: 200 }));
    require('../scripts/local-sandbox.cjs')(temp);
    const db = require('../src/lib/prisma');
    t.after(() => db.$disconnect());
    const { signAccess } = require('../src/lib/authTokens');
    const server = require('../src/server').listen(0, '127.0.0.1');
    await new Promise((ok) => server.once('listening', ok));
    t.after(() => new Promise((ok) => server.close(ok)));
    const url = 'http://127.0.0.1:' + server.address().port + '/api/v1';
    const local = global.fetch;
    t.after(() => {
      global.fetch = local;
    });
    let created = 0,
      shipped = 0,
      awbs = 0,
      pickups = 0,
      logins = 0,
      failAssign = false,
      failRate = true,
      failRp = false;
    const payments = new Map(),
      bodies = [];
    global.fetch = async (input, init) => {
      const u = new URL(input),
        p = u.pathname,
        body = init?.body && JSON.parse(init.body);
      if (u.hostname === 'api.razorpay.com') {
        assert.equal(
          init.headers.Authorization,
          'Basic ' + Buffer.from('mock_key:' + env.RAZORPAY_KEY_SECRET).toString('base64'),
        );
        if (failRp) return reply({}, 500);
        if (p === '/v1/orders') {
          created++;
          assert.equal(body.amount, 25100);
          assert.equal(body.currency, 'INR');
          return reply({ id: 'order_' + created, ...body });
        }
        if (p.startsWith('/v1/payments/')) return reply(payments.get(p.split('/').pop()) || {});
        if (p.endsWith('/payments'))
          return reply({ items: [...payments.values()].filter((e) => e.order_id === p.split('/')[3]) });
      } else if (u.hostname === 'apiv2.shiprocket.in') {
        if (p.endsWith('/auth/login')) return reply({ token: 'token' + ++logins });
        assert.equal(init.headers.Authorization, 'Bearer token' + logins);
        if (p.endsWith('/courier/serviceability/')) {
          if (failRate) {
            failRate = false;
            return reply({}, 401);
          }
          return reply({
            data: {
              available_courier_companies: [
                { courier_company_id: 1, courier_name: 'Unknown', rate: 'N/A' },
                {
                  courier_company_id: 2,
                  courier_name: 'Demo Express',
                  rate: 55,
                  estimated_delivery_days: '2',
                },
              ],
            },
          });
        }
        if (p.endsWith('/orders/create/adhoc')) {
          bodies.push(body);
          shipped++;
          return reply({ status_code: 1, order_id: 800 + shipped, shipment_id: 900 + shipped });
        }
        if (p.endsWith('/courier/assign/awb')) {
          awbs++;
          if (failAssign) return reply({ awb_assign_status: 0, status_code: 350 });
          return reply({
            awb_assign_status: 1,
            response: { data: { awb_code: 'TEST' + body.shipment_id, courier_name: 'Demo Express' } },
          });
        }
        if (p.endsWith('/courier/generate/pickup')) {
          pickups++;
          return reply({
            pickup_status: 1,
            response: { pickup_scheduled_date: '2026-12-29 10:00:00', pickup_token_number: 1234 },
          });
        }
        if (p.endsWith('/courier/generate/label'))
          return reply({ label_created: 1, label_url: 'https://example.invalid/label.pdf' });
        if (p.endsWith('/shipments/902'))
          return reply({
            data: { id: 902, order_id: 802, awb: 'DETAIL902', courier_name: 'Recovered Express' },
          });
        if (p.endsWith('/courier/track/awb/TEST901'))
          return reply({
            tracking_data: {
              track_status: 1,
              shipment_status: 18,
              shipment_track: [
                { awb_code: 'TEST901', order_id: 801, shipment_id: 901, current_status: 'In Transit' },
              ],
              shipment_track_activities: [
                {
                  date: '2026-12-01 11:10:00',
                  activity: 'In transit',
                  location: 'Bengaluru',
                  private: 'hidden',
                },
              ],
              etd: '2026-12-29',
            },
          });
      }
      throw Error('Unexpected provider endpoint ' + p);
    };
    async function call(path, token, body, status = 200, headers = {}, method = body ? 'POST' : 'GET') {
      const r = await local(url + path, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(token ? { authorization: 'Bearer ' + token } : {}),
          ...headers,
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const data = await r.json();
      assert.equal(
        r.status,
        status,
        method + ' ' + path + ' ' + r.status + ': ' + (data?.message || ''),
      );
      return data;
    }
    const users = [];
    for (const role of ['CUSTOMER', 'CUSTOMER', 'SUPER_ADMIN', 'FINANCE_ADMIN', 'STORE_ADMIN']) {
      users.push(
        signAccess(
          await db.user.create({ data: { name: 'Example', phone: '900000000' + users.length, role } }),
        ),
      );
    }
    const [buyer, other, admin, finance, store] = users;
    const product = await db.product.create({ data: { name: 'Brass lamp', price: 125.5, stock: 20 } });
    const stock = async () => (await db.product.findUnique({ where: { id: product.id } })).stock;
    const body = (id = crypto.randomUUID()) => ({
      paymentMethod: 'RAZORPAY',
      checkoutId: id,
      recipient,
      items: [{ productId: product.id, quantity: 2, unitPrice: 1 }],
      total: 1,
      expectedPaise: 25100,
    });
    const place = (data = body()) => call('/shop/orders', buyer, data, 201);
    const start = (id, token = buyer, status = 200) =>
      call('/payments/create-order', token, { shopOrderId: id, amount: 1 }, status);
    const payEvent = (event, entity, status = 200, valid = true) => {
      const data = { event, payload: { payment: { entity } } };
      return call('/payments/webhook', null, data, status, {
        'x-razorpay-signature': valid
          ? hmac(env.RAZORPAY_WEBHOOK_SECRET, JSON.stringify(data))
          : '0'.repeat(64),
      });
    };
    const event = (data, status = 200, valid = true) =>
      call('/shipping/events', null, data, status, {
        'x-api-key': valid ? env.SHIPROCKET_WEBHOOK_TOKEN : 'wrong',
      });
    const data = body();
    let row, order, entity, base, ship;
    await t.test(
      'Validates delivery and totals, rolls back stock, and replays one checkout',
      async () => {
        await call('/shop/orders', buyer, { ...data, recipient: { ...recipient, pincode: '000' } }, 400);
        await call('/shop/orders', buyer, { ...data, expectedPaise: 1 }, 409);
        assert.equal(await stock(), 20);
        row = await place(data);
        base = '/admin/shopOrders/' + row.id;
        ship = base + '/shipping/';
        assert.equal(row.total, '251');
        assert.equal(row.paymentStatus, 'PENDING');
        assert.equal((await place(data)).id, row.id);
        assert.equal(
          (await call('/shop/checkout-lookup', buyer, { checkoutId: data.checkoutId })).id,
          row.id,
        );
        assert.equal(await call('/shop/checkout-lookup', other, { checkoutId: data.checkoutId }), null);
        await call('/shop/orders', buyer, { ...data, paymentMethod: 'COD' }, 409);
        assert.equal(await stock(), 18);
      },
    );
    await t.test('Enforces ownership, admin permissions and payment before dispatch', async () => {
      await call('/shop/orders/' + row.id + '/tracking', other, null, 404);
      await call('/shop/orders/' + row.id + '/payment-sync', other, {}, 404);
      await call('/admin/shopOrders', buyer, null, 403);
      await call(ship + 'create', finance, pack, 403);
      await call(ship + 'create', store, pack, 409);
      await call(base, admin, { status: 'PROCESSING' }, 409, {}, 'PATCH');
      await start(row.id, other, 404);
      await call('/payments/create-order', buyer, { shopOrderId: row.id, orderId: 1 }, 400);
      assert.equal(created, 0);
      assert.equal(shipped, 0);
    });
    await t.test(
      'Reuses provider order, checks browser ticket, amount and signed verification',
      async () => {
        order = await start(row.id);
        assert.equal((await start(row.id)).razorpayOrderId, order.razorpayOrderId);
        assert.equal(created, 1);
        const hosted = await call('/payments/checkout/details', null, { ticket: order.ticket });
        assert.equal(hosted.amount, 25100);
        assert.equal(hosted.keyId, 'mock_key');
        await call('/payments/checkout/details', null, { ticket: order.ticket + 'x' }, 403);
        const html = await local(url + '/payments/checkout');
        assert.equal(html.status, 200);
        assert.match(await html.text(), /checkout.razorpay.com/);
        const details = sign(order.razorpayOrderId, 'pay_first');
        await call('/payments/verify', buyer, { ...details, razorpay_signature: '0'.repeat(64) }, 400);
        await call('/payments/verify', other, details, 404);
        entity = {
          id: 'pay_first',
          order_id: order.razorpayOrderId,
          currency: 'INR',
          amount: 25100,
          status: 'authorized',
        };
        payments.set(entity.id, { ...entity, amount: 25 });
        await call('/payments/verify', buyer, details, 400);
        payments.set(entity.id, entity);
        assert.equal(
          (await call('/payments/checkout/verify', null, { ticket: order.ticket, ...details })).status,
          'AUTHORIZED',
        );
        await start(row.id, buyer, 409);
        await call(ship + 'create', admin, pack, 409);
      },
    );
    await t.test(
      'Captured webhook rejects tampering, tolerates duplicates and late authorization',
      async () => {
        entity.status = 'captured';
        await payEvent('payment.captured', entity, 400, false);
        await payEvent('payment.captured', { ...entity, currency: 'USD' }, 400);
        await payEvent('payment.captured', entity);
        await payEvent('order.paid', entity);
        await payEvent('payment.authorized', { ...entity, status: 'authorized' });
        const result = await call('/payments/verify', buyer, sign(entity.order_id, entity.id));
        assert.equal(result.status, 'CAPTURED');
        const view = await call(base, finance);
        assert.equal(view.status, 'PROCESSING');
        assert.equal(view.paymentStatus, 'CAPTURED');
        assert.equal(await stock(), 18);
        await start(row.id, buyer, 409);
        await call(base, admin, { status: 'CANCELLED' }, 409, {}, 'PATCH');
      },
    );
    await t.test(
      'Quotes, refreshes expired token, creates exactly one prepaid shipment and pickup',
      async () => {
        const q = await call(ship + 'quotes', store, pack);
        assert.equal(logins, 2);
        assert.equal(q.rates.length, 1);
        await call(ship + 'create', store, { ...pack, weight: 0 }, 400);
        const result = await call(ship + 'create', store, pack);
        assert.equal(result.shipmentId, '901');
        assert.equal(bodies[0].sub_total, 251);
        assert.equal(bodies[0].billing_email, recipient.email);
        assert.equal(bodies[0].order_items[0].selling_price, 125.5);
        assert.equal(bodies[0].payment_method, 'Prepaid');
        await call(ship + 'create', admin, pack, 409);
        assert.equal(shipped, 1);
        await call(ship + 'pickup', admin, {}, 409);
        const b = await call(ship + 'assign', admin, { courierId: 2 });
        assert.equal(b.awb, 'TEST901');
        await call(ship + 'assign', admin, { courierId: 2 }, 409);
        assert.equal(awbs, 1);
        const pickup = await call(ship + 'pickup', admin, {});
        assert.ok(pickup.pickupAt);
        await call(ship + 'pickup', admin, {}, 409);
        assert.equal(pickups, 1);
        assert.match((await call(ship + 'label', store, {})).labelUrl, /label.pdf/);
        await call(base, store, { status: 'DELIVERED' }, 409, {}, 'PATCH');
      },
    );
    await t.test(
      'AWB polling, authenticated events, duplicate and old scans, final delivery',
      async () => {
        const path = '/shop/orders/' + row.id + '/tracking';
        const view = await call(path, buyer);
        assert.equal(view.status, 'SHIPPED');
        assert.equal(view.scans[0].location, 'Bengaluru');
        assert.equal(view.scans[0].private, undefined);
        assert.equal(view.providerOrderId, undefined);
        const delivery = {
          awb: 'TEST901',
          shipment_status_id: 7,
          shipment_status: 'DELIVERED',
          current_timestamp: '28 12 2099 11:00:00',
          scans: [{ activity: 'Delivered', date: '2099-12-28 11:00:00' }],
        };
        await event(delivery, 401, false);
        await event({ ...delivery, awb: '123456' });
        await event({ ...delivery, sr_order_id: 888 });
        assert.equal((await call(base, admin)).status, 'SHIPPED');
        await event(delivery);
        await event(delivery);
        await event({
          ...delivery,
          shipment_status_id: 18,
          shipment_status: 'IN TRANSIT',
          current_timestamp: '27 12 2099 11:00:00',
        });
        const done = await call(path, buyer);
        assert.equal(done.status, 'DELIVERED');
        assert.equal(done.scans.length, 2);
      },
    );
    await t.test(
      'COD uses the correct amount and an ambiguous AWB is recovered without a second charge',
      async () => {
        const cod = await place({ ...body(), paymentMethod: 'COD' });
        await start(cod.id, buyer, 409);
        const s = '/admin/shopOrders/' + cod.id + '/shipping/';
        await call(s + 'create', store, pack);
        assert.equal(bodies[1].payment_method, 'COD');
        failAssign = true;
        await call(s + 'assign', store, { courierId: 2 }, 502);
        await call(s + 'assign', store, { courierId: 2 }, 409);
        assert.equal(awbs, 2);
        assert.equal((await call(s + 'reconcile', store, {})).awb, 'DETAIL902');
        await event({ awb: 'DETAIL902', shipment_status_id: 10, shipment_status: 'RTO DELIVERED' });
        assert.equal((await call('/shop/orders/' + cod.id, buyer)).status, 'RETURNED');
      },
    );
    const { sweep } = require('../src/services/shopPayments');
    async function expire(id) {
      await db.sgvCommerce.update({
        where: { orderId: id },
        data: { expiresAt: new Date(0), nextCheckAt: new Date(0) },
      });
      await sweep(db);
    }
    await t.test(
      'Unpaid expiry returns stock once, outage defers release and late capture requires review',
      async () => {
        const before = await stock(),
          cart = await place(),
          payment = await start(cart.id);
        failRp = true;
        await expire(cart.id);
        assert.equal(await stock(), before - 2);
        failRp = false;
        await expire(cart.id);
        await sweep(db);
        assert.equal(await stock(), before);
        await payEvent('payment.captured', {
          ...entity,
          id: 'pay_late',
          order_id: payment.razorpayOrderId,
        });
        const review = await call('/admin/shopOrders/' + cart.id, finance);
        assert.equal(review.status, 'CANCELLED');
        assert.equal(review.paymentStatus, 'REVIEW');
        await call('/admin/shopOrders/' + cart.id + '/shipping/create', admin, pack, 409);
      },
    );
    await t.test(
      'Missed callback recovers via provider fetch, full refund before shipment restores stock',
      async () => {
        const before = await stock(),
          cart = await place(),
          payment = await start(cart.id);
        const p = { ...entity, id: 'pay_synced', order_id: payment.razorpayOrderId };
        payments.set(p.id, p);
        const result = await call('/shop/orders/' + cart.id + '/payment-sync', buyer, {});
        assert.equal(result.paymentStatus, 'CAPTURED');
        assert.equal(await stock(), before - 2);
        Object.assign(p, { status: 'refunded', amount_refunded: 25100 });
        const body = {
          event: 'refund.processed',
          payload: { refund: { entity: { payment_id: p.id } } },
        };
        for (let i = 0; i < 2; i++)
          await call('/payments/webhook', null, body, 200, {
            'x-razorpay-signature': hmac(env.RAZORPAY_WEBHOOK_SECRET, JSON.stringify(body)),
          });
        assert.equal(await stock(), before);
        assert.equal((await call('/shop/orders/' + cart.id, buyer)).paymentStatus, 'REFUNDED');
      },
    );
  },
);
