const router = require('express').Router();
const crypto = require('crypto');
const Razorpay = require('razorpay');
const prisma = require('../lib/prisma');
const { auth, allow } = require('../middleware/auth');
const { z } = require('zod');
const shop = require('../services/shopPayments');
const customer = allow('CUSTOMER');
const fail = (httpStatus, message) => Object.assign(new Error(message), { httpStatus });
const run = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (e) {
    if (e.httpStatus) return res.status(e.httpStatus).json({ message: e.message });
    if (e instanceof z.ZodError) return res.status(400).json({ message: 'Invalid payment request' });
    next(e);
  }
};
function razorpay() {
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET)
    throw fail(503, 'Razorpay is not configured');
  return new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET,
  });
}
function sameSignature(a, b) {
  if (
    typeof a !== 'string' ||
    typeof b !== 'string' ||
    !/^[a-f0-9]{64}$/i.test(a) ||
    !/^[a-f0-9]{64}$/i.test(b)
  )
    return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}
const ids = z.object({
  shopOrderId: z.number().int().positive().optional(),
  orderId: z.coerce.number().int().positive().optional(),
  poojaBookingId: z.coerce.number().int().positive().optional(),
  roomBookingId: z.coerce.number().int().positive().optional(),
});
const targets = {
  orderId: { model: 'order', amount: 'total', status: 'PAID' },
  poojaBookingId: { model: 'poojaBooking', amount: 'amount', status: 'CONFIRMED' },
  roomBookingId: { model: 'roomBooking', amount: 'amount', status: 'CONFIRMED' },
};
router.post(
  '/create-order',
  auth,
  customer,
  run(async (req, res) => {
    const parsed = ids.parse(req.body);
    const fields = ['shopOrderId', ...Object.keys(targets)].filter((k) => parsed[k] !== undefined);
    if (fields.length !== 1) throw fail(400, 'Exactly one booking or order ID is required');
    if (parsed.shopOrderId) return res.json(await shop.create(prisma, parsed.shopOrderId, req.user.id));
    const field = fields[0],
      target = targets[field];
    const row = await prisma[target.model].findFirst({
      where: { id: parsed[field], userId: req.user.id },
    });
    if (!row) throw fail(404, 'Booking or order not found');
    if (row.status !== 'PENDING') throw fail(409, 'Only pending bookings or orders can be paid');
    const amount = Math.round(Number(row[target.amount]) * 100);
    if (!Number.isSafeInteger(amount) || amount <= 0) throw fail(400, 'Invalid server-side amount');
    // Reuse an already-open provider order rather than creating another checkout for the same reservation.
    const existing = await prisma.payment.findFirst({
      where: {
        userId: req.user.id,
        [field]: row.id,
        status: { in: ['CREATED', 'AUTHORIZED', 'CAPTURED'] },
      },
      orderBy: { id: 'desc' },
    });
    if (existing?.status === 'AUTHORIZED' || existing?.status === 'CAPTURED')
      throw fail(409, 'Payment already received or awaiting capture. Do not pay again.');
    const rp = existing
      ? {
          id: existing.providerOrderId,
          amount: Math.round(Number(existing.amount) * 100),
          currency: 'INR',
        }
      : await razorpay().orders.create({
          amount,
          currency: 'INR',
          receipt: 'sgv_' + crypto.randomUUID().slice(0, 28),
        });
    if (rp.amount !== amount) throw fail(409, 'Payment order amount changed; contact support');
    const payment =
      existing ||
      (await prisma.payment.create({
        data: { userId: req.user.id, amount: amount / 100, providerOrderId: rp.id, [field]: row.id },
      }));
    res.json({
      paymentId: payment.id,
      razorpayOrderId: rp.id,
      amount: rp.amount,
      currency: rp.currency,
      keyId: process.env.RAZORPAY_KEY_ID,
    });
  }),
);
async function recordPayment(payment, entity) {
  if (
    entity.order_id !== payment.providerOrderId ||
    entity.currency !== 'INR' ||
    Number(entity.amount) !== Math.round(Number(payment.amount) * 100)
  )
    throw fail(400, 'Payment amount or order does not match');
  if (!['authorized', 'captured'].includes(entity.status)) throw fail(409, 'Payment is not authorized');
  if (
    payment.providerPaymentId &&
    payment.status === 'CAPTURED' &&
    payment.providerPaymentId !== entity.id
  )
    throw fail(409, 'A different payment has already been captured; contact support');
  return prisma.$transaction(
    async (tx) => {
      const latest = await tx.payment.findUnique({ where: { id: payment.id } });
      if (latest.status === 'CAPTURED') {
        if (latest.providerPaymentId !== entity.id) throw fail(409, 'Payment order already captured');
        return 'CAPTURED';
      }
      if (entity.status === 'authorized') {
        await tx.payment.update({
          where: { id: payment.id },
          data: { providerPaymentId: entity.id, status: 'AUTHORIZED' },
        });
        return 'AUTHORIZED';
      }
      await tx.payment.update({
        where: { id: payment.id },
        data: { providerPaymentId: entity.id, status: 'CAPTURED' },
      });
      for (const [field, target] of Object.entries(targets))
        if (payment[field]) {
          // Never confirm a cancelled booking or change another user's record.
          await tx[target.model].updateMany({
            where: { id: payment[field], userId: payment.userId, status: 'PENDING' },
            data: { status: target.status },
          });
        }
      return 'CAPTURED';
    },
    { isolationLevel: 'Serializable' },
  );
}
router.post(
  '/verify',
  auth,
  customer,
  run(async (req, res) => {
    const data = z
      .object({
        razorpay_order_id: z.string().min(1).max(100),
        razorpay_payment_id: z.string().min(1).max(100),
        razorpay_signature: z.string().length(64),
      })
      .parse(req.body);
    const cart = await prisma.sgvCommerce.findUnique({
      where: { providerOrderId: data.razorpay_order_id },
    });
    if (cart) {
      await require('../services/shop').read(prisma, cart.orderId, req.user.id);
      return res.json(await shop.verify(prisma, cart, data));
    }
    const payment = await prisma.payment.findFirst({
      where: { providerOrderId: data.razorpay_order_id, userId: req.user.id },
    });
    if (!payment) throw fail(404, 'Payment not found');
    razorpay();
    const expected = crypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
      .update(payment.providerOrderId + '|' + data.razorpay_payment_id)
      .digest('hex');
    if (!sameSignature(expected, data.razorpay_signature)) throw fail(400, 'Invalid payment signature');
    const entity = await razorpay().payments.fetch(data.razorpay_payment_id);
    const status = await recordPayment(payment, entity);
    res.json({
      message: status === 'CAPTURED' ? 'Payment captured' : 'Payment authorized; awaiting capture',
      status,
    });
  }),
);
router.post(
  '/webhook',
  run(async (req, res) => {
    const key = process.env.RAZORPAY_WEBHOOK_SECRET;
    if (!key || !req.rawBody) throw fail(400, 'Invalid webhook configuration');
    const expected = crypto.createHmac('sha256', key).update(req.rawBody).digest('hex');
    if (!sameSignature(expected, req.headers['x-razorpay-signature']))
      throw fail(400, 'Invalid webhook signature');
    if (await shop.webhook(prisma, req.body?.event, req.body?.payload))
      return res.json({ received: true });
    if (req.body?.event === 'payment.captured') {
      const entity = req.body.payload?.payment?.entity;
      if (!entity?.order_id || entity.status !== 'captured') throw fail(400, 'Missing captured payment');
      const payment = await prisma.payment.findUnique({ where: { providerOrderId: entity.order_id } });
      if (payment) await recordPayment(payment, entity);
    }
    res.json({ received: true });
  }),
);
require('./hostedCheckout')(router, prisma, run);
module.exports = router;
