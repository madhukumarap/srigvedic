const { z } = require('zod');
const { assertVisible } = require('./adminTrash');
const crypto = require('node:crypto');
const fail = (httpStatus, message) => Object.assign(new Error(message), { httpStatus });
const serial = { isolationLevel: 'Serializable' };
const id = z.coerce.number().int().positive().max(2147483647);
const text = (min, max) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((s) => !/[\x00-\x1f]/.test(s), 'Use a single line');
const address = z.object({
  name: text(2, 80),
  phone: z.string().regex(/^[6-9]\d{9}$/, 'Enter a valid Indian mobile number'),
  email: z.string().trim().max(120).email(),
  line: text(5, 180),
  city: text(2, 60),
  state: text(2, 60),
  pincode: z.string().regex(/^[1-9]\d{5}$/, 'Enter a valid six-digit PIN code'),
});
const cart = z.object({
  checkoutId: z
    .string()
    .regex(/^[A-Za-z0-9_-]{16,80}$/)
    .optional(),
  paymentMethod: z.enum(['COD', 'RAZORPAY']).default('COD'),
  recipient: address.optional(),
  shippingAddress: z.string().trim().min(1).max(1000).optional(),
  expectedPaise: z.number().int().nonnegative().optional(),
  items: z
    .array(z.object({ productId: id, quantity: z.coerce.number().int().min(1).max(99) }))
    .min(1)
    .max(30),
});
function present(row, c, admin = false) {
  return {
    ...row,
    paymentStatus: c?.paymentStatus ?? (row.paymentMethod === 'COD' ? 'COD' : 'REVIEW'),
    expiresAt: c?.expiresAt,
    paidAt: c?.paidAt,
    awb: c?.awb,
    courier: c?.courier,
    shipmentStatus: c?.shipmentStatus,
    eta: c?.eta,
    scans: c?.scans || [],
    checkedAt: c?.checkedAt,
    pickupAt: c?.pickupAt,
    paymentReference: c?.providerPaymentId,
    ...(admin
      ? {
          hasDeliveryDetails: !!c?.recipient,
          recipient: c?.recipient,
          channelOrderId: c?.channelOrderId,
          shippingOrderId: c?.shippingOrderId,
          shipmentId: c?.shipmentId,
          dimensions: c?.dimensions,
          pickupReference: c?.pickupReference,
          providerOrderId: c?.providerOrderId,
          shippingAction: c?.action,
        }
      : {}),
  };
}
async function read(db, orderId, userId) {
  const row = await db.sgvShopOrder.findFirst({
    where: { id: orderId, ...(userId == null ? {} : { userId }) },
  });
  if (!row) throw fail(404, 'Shop order not found');
  const c = await db.sgvCommerce.findUnique({ where: { orderId } });
  return { row, c };
}
async function list(db, userId, adminQuery) {
  const rows = await db.sgvShopOrder.findMany({
    orderBy: { id: 'desc' },
    take: 200,
    ...(userId == null ? adminQuery : { where: { userId } }),
  });
  if (!rows.length) return [];
  const state = await db.sgvCommerce.findMany({
    where: { orderId: { in: rows.map((row) => row.id) } },
  });
  const byId = new Map(state.map((c) => [c.orderId, c]));
  return rows.map((row) => present(row, byId.get(row.id), userId == null));
}
async function checkout(db, user, input) {
  const data = cart.parse(input),
    online = data.paymentMethod === 'RAZORPAY',
    a = data.recipient;
  if (!a && (!data.shippingAddress || online)) throw fail(400, 'Complete the delivery address');
  if (a && !data.checkoutId) throw fail(400, 'Missing checkout ID');
  if (online && (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET))
    throw fail(503, 'Online payments are unavailable. Your cart has not been charged.');
  if (new Set(data.items.map((i) => i.productId)).size !== data.items.length)
    throw fail(400, 'Duplicate products');
  data.items.sort((a, b) => a.productId - b.productId);
  const checkoutKey = user.id + '_' + (data.checkoutId || crypto.randomUUID());
  const requestHash = crypto.createHash('sha256').update(JSON.stringify(data)).digest('hex');
  const existing = async (tx) => {
    const c = await tx.sgvCommerce.findUnique({ where: { checkoutKey } });
    if (!c) return null;
    if (c.requestHash !== requestHash)
      throw fail(409, 'This checkout ID has already been used. Review My orders.');
    const { row } = await read(tx, c.orderId, user.id);
    return present(row, c);
  };
  try {
    return await db.$transaction(async (tx) => {
      if (a) {
        const replay = await existing(tx);
        if (replay) return replay;
      }
      const items = [];
      let paise = 0;
      for (const line of data.items) {
        const p = await tx.product.findFirst({ where: { id: line.productId, active: true } });
        if (!p) throw fail(404, 'Product unavailable');
        const unit = Math.round(Number(p.price) * 100);
        if (!Number.isSafeInteger(unit) || unit < 0) throw fail(400, 'Invalid product price');
        const moved = await tx.product.updateMany({
          where: { id: p.id, active: true, stock: { gte: line.quantity } },
          data: { stock: { decrement: line.quantity } },
        });
        if (!moved.count) throw fail(409, p.name + ' is out of stock');
        paise += unit * line.quantity;
        items.push({ ...line, name: p.name, unitPrice: unit / 100, sku: p.sku || 'SGV-' + p.id });
      }
      if (!Number.isSafeInteger(paise) || paise > 999999999999 || (online && paise < 100))
        throw fail(400, 'Order total outside the supported range');
      if (data.expectedPaise != null && paise !== data.expectedPaise)
        throw fail(409, 'Prices changed. Refresh the products in your cart.');
      const row = await tx.sgvShopOrder.create({
        data: {
          userId: user.id,
          items,
          total: (paise / 100).toFixed(2),
          paymentMethod: data.paymentMethod,
          contact: a?.phone || user.phone,
          shippingAddress: a
            ? [a.name, a.line, a.city, a.state, a.pincode, 'India'].join(', ')
            : data.shippingAddress,
        },
      });
      await require('./duties').order(tx, row);
      if (!a) return present(row, null); // Older versions of the app send only a free-text COD address.
      const minutes = Number(process.env.SHOP_HOLD_MINUTES);
      const expiresAt = online
        ? new Date(
            Date.now() +
              60000 * (Number.isInteger(minutes) && minutes >= 5 && minutes <= 1440 ? minutes : 30),
          )
        : null;
      const c = await tx.sgvCommerce.create({
        data: {
          orderId: row.id,
          checkoutKey,
          requestHash,
          recipient: a,
          channelOrderId: 'SGV' + row.id + '-' + crypto.randomBytes(6).toString('hex'),
          paymentStatus: online ? 'PENDING' : 'COD',
          expiresAt,
          nextCheckAt: expiresAt,
        },
      });
      return present(row, c);
    }, serial);
  } catch (e) {
    if (a && ['P2002', 'P2034'].includes(e.code)) {
      const replay = await existing(db);
      if (replay) return replay;
    }
    throw e;
  }
}
async function cancel(tx, row) {
  const changed = await tx.sgvShopOrder.updateMany({
    where: { id: row.id, status: row.status },
    data: { status: 'CANCELLED' },
  });
  if (!changed.count) throw fail(409, 'Order changed. Refresh and retry.');
  for (const line of row.items)
    await tx.product.update({
      where: { id: line.productId },
      data: { stock: { increment: line.quantity } },
    });
}
const funded = (row, c) =>
  row.paymentMethod === 'COD' || (row.paymentMethod === 'RAZORPAY' && c?.paymentStatus === 'CAPTURED');
async function change(db, orderId, status) {
  return db.$transaction(async (tx) => {
    await assertVisible(tx, 'shopOrders', orderId);
    const { row, c } = await read(tx, orderId);
    if (c?.action || c?.shipmentId || c?.dimensions || c?.awb || c?.shippingOrderId)
      throw fail(409, 'Shiprocket controls this shipment. Reconcile it there first.');
    if (!funded(row, c)) throw fail(409, 'Payment is pending or needs review.');
    if (
      !{
        PENDING: ['PROCESSING', 'CANCELLED'],
        PROCESSING: ['SHIPPED', 'CANCELLED'],
        SHIPPED: ['DELIVERED'],
      }[row.status]?.includes(status)
    )
      throw fail(409, 'Invalid status transition');
    const parcels = await tx.sgvDuty.findMany({ where: { kind: 'ORDER', recordId: orderId } });
    if (status === 'CANCELLED' && parcels.some((t) => t.info.shipment))
      throw fail(409, 'A seller parcel has already shipped.');
    if (['SHIPPED', 'DELIVERED'].includes(status) && new Set(parcels.map((t) => t.userId)).size > 1)
      throw fail(409, 'Process each seller parcel in Orders and shipping.');
    if (status === 'CANCELLED') {
      if (row.paymentMethod !== 'COD')
        throw fail(409, 'Review and refund the payment before cancelling.');
      await cancel(tx, row);
    } else {
      const moved = await tx.sgvShopOrder.updateMany({
        where: { id: orderId, status: row.status },
        data: { status },
      });
      if (!moved.count) throw fail(409, 'Status changed. Refresh and retry.');
    }
    return present({ ...row, status }, c, true);
  }, serial);
}
module.exports = { read, list, checkout, change, cancel, fail, serial, present, id, funded };
