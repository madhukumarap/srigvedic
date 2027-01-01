const { z } = require('zod');
const { allow } = require('../middleware/auth');
const shop = require('../services/shop');
const { adminList } = require('../services/adminTrash');
const payments = require('../services/shopPayments');
const shipping = require('../services/shiprocket');
const tracking = require('../services/tracking');
const customer = allow('CUSTOMER'),
  store = allow('SUPER_ADMIN', 'STORE_ADMIN'),
  finance = allow('SUPER_ADMIN', 'STORE_ADMIN', 'FINANCE_ADMIN');
const order = (req) => shop.id.parse(req.params.id);
module.exports = (r, db, auth, wrap) => {
  r.post(
    '/shop/orders',
    auth,
    customer,
    wrap(async (req, res) => res.status(201).json(await shop.checkout(db, req.user, req.body))),
  );
  r.post(
    '/shop/checkout-lookup',
    auth,
    customer,
    wrap(async (req, res) => {
      const key = z
        .string()
        .regex(/^[A-Za-z0-9_-]{16,80}$/)
        .parse(req.body?.checkoutId);
      const c = await db.sgvCommerce.findUnique({
        where: { checkoutKey: req.user.id + '_' + key },
      });
      if (!c) return res.json(null);
      const { row } = await shop.read(db, c.orderId, req.user.id);
      res.json(shop.present(row, c));
    }),
  );
  r.get(
    '/shop/orders/my',
    auth,
    customer,
    wrap(async (req, res) => res.json(await shop.list(db, req.user.id))),
  );
  r.get(
    '/admin/shopOrders',
    auth,
    finance,
    wrap(async (req, res) =>
      adminList(db, req, res, 'shopOrders', (query) => shop.list(db, undefined, query)),
    ),
  );
  r.patch(
    '/admin/shopOrders/:id',
    auth,
    store,
    wrap(async (req, res) => {
      const body = z
        .object({ status: z.enum(['PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED']) })
        .strict()
        .parse(req.body);
      res.json(await shop.change(db, order(req), body.status));
    }),
  );
  for (const [prefix, role, admin] of [
    ['/shop/orders', customer, false],
    ['/admin/shopOrders', finance, true],
  ]) {
    r.get(
      prefix + '/:id',
      auth,
      role,
      wrap(async (req, res) => {
        const { row, c } = await shop.read(db, order(req), admin ? undefined : req.user.id);
        res.json(shop.present(row, c, admin));
      }),
    );
    r.post(
      prefix + '/:id/payment-sync',
      auth,
      admin ? allow('SUPER_ADMIN', 'FINANCE_ADMIN') : role,
      wrap(async (req, res) => {
        res.json(await payments.sync(db, order(req), admin ? undefined : req.user.id));
      }),
    );
    r.get(
      prefix + '/:id/tracking',
      auth,
      role,
      wrap(async (req, res) => {
        res
          .set('Cache-Control', 'no-store')
          .json(await tracking.track(db, order(req), admin ? undefined : req.user.id));
      }),
    );
  }
  r.post(
    '/admin/shopOrders/:id/shipping/quotes',
    auth,
    store,
    wrap(async (req, res) => {
      const { row, c } = await shop.read(db, order(req));
      res.json(await shipping.quotes(row, c, req.body || {}));
    }),
  );
  r.post(
    '/admin/shopOrders/:id/shipping/:action',
    auth,
    store,
    wrap(async (req, res) => {
      res.json(await shipping.run(db, order(req), req.params.action, req.body || {}));
    }),
  );
  r.post(
    '/shipping/events',
    wrap(async (req, res) => {
      await tracking.webhook(db, req.get('x-api-key'), req.body);
      res.json({ received: true });
    }),
  );
};
