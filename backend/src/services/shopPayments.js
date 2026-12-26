const crypto = require('node:crypto');
const { read, serial, fail, cancel, present } = require('./shop');
const paise = (row) => Math.round(Number(row.total) * 100);
const keyId = () => process.env.RAZORPAY_KEY_ID;
const secret = () => process.env.RAZORPAY_KEY_SECRET;
const validId = (s, prefix) => typeof s === 'string' && s.startsWith(prefix) && /^[\w-]{5,100}$/.test(s);
const signature = (data) => crypto.createHmac('sha256', secret()).update(data).digest('hex');
function same(a, b) {
  return (
    typeof a === 'string' &&
    /^[a-f0-9]{64}$/i.test(a) &&
    crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'))
  );
}
async function rp(path, payload) {
  if (!keyId() || !secret()) throw fail(503, 'Razorpay is not configured');
  try {
    const res = await fetch('https://api.razorpay.com/v1/' + path, {
      method: payload ? 'POST' : 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(8500),
      headers: {
        Authorization: 'Basic ' + Buffer.from(keyId() + ':' + secret()).toString('base64'),
        'Content-Type': 'application/json',
      },
      ...(payload ? { body: JSON.stringify(payload) } : {}),
    });
    if (!res.ok) throw Error('Razorpay request failed');
    return await res.json();
  } catch {
    throw fail(502, 'Unable to confirm payment with Razorpay. Check My orders before retrying.');
  }
}
function payable(row, c) {
  if (
    !c ||
    row.paymentMethod !== 'RAZORPAY' ||
    row.status !== 'PENDING' ||
    c.paymentStatus !== 'PENDING'
  )
    throw fail(409, 'Order cannot be paid again. Check My orders.');
  if (!c.expiresAt || c.expiresAt.getTime() <= Date.now())
    throw fail(409, 'Payment window expired. Check My orders.');
  if (!secret() || !keyId()) throw fail(503, 'Razorpay is not configured');
}
function options(row, c) {
  payable(row, c);
  return {
    paymentId: row.id,
    razorpayOrderId: c.providerOrderId,
    amount: paise(row),
    currency: 'INR',
    keyId: keyId(),
  };
}
// A short-lived capability only for this order's hosted checkout. No account JWT or PII in the link.
function ticket(c) {
  const data = c.providerOrderId + '.' + Math.min(+c.expiresAt, Date.now() + 15 * 60000);
  return data + '.' + signature('checkout:' + data);
}
async function fromTicket(db, value, verify = false) {
  const [order, exp, sig, extra] = String(value || '').split('.');
  if (
    !secret() ||
    !validId(order, 'order_') ||
    extra !== undefined ||
    !/^\d{13}$/.test(exp) ||
    Number(exp) + (verify ? 600000 : 0) < Date.now() ||
    !same(sig, signature('checkout:' + order + '.' + exp))
  )
    throw fail(403, 'Checkout link expired. Return to My orders.');
  const c = await db.sgvCommerce.findUnique({ where: { providerOrderId: order } });
  if (!c || c.providerOrderId !== order) throw fail(404, 'Unknown checkout');
  return read(db, c.orderId);
}
async function create(db, orderId, userId) {
  let { row, c } = await read(db, orderId, userId);
  payable(row, c);
  if (c.providerOrderId) {
    // Reconcile a lost SDK callback before showing the existing checkout again.
    await sync(db, orderId, userId);
    ({ row, c } = await read(db, orderId, userId));
    payable(row, c);
  } else {
    const paymentLease = new Date(Date.now() + 30000);
    const lock = await db.sgvCommerce.updateMany({
      where: {
        orderId,
        paymentStatus: 'PENDING',
        providerOrderId: null,
        OR: [{ paymentLease: null }, { paymentLease: { lt: new Date() } }],
      },
      data: { paymentLease },
    });
    if (!lock.count) throw fail(409, 'Checkout is already being opened. Refresh My orders.');
    try {
      const amount = paise(row);
      const p = await rp('orders', { amount, currency: 'INR', receipt: c.channelOrderId });
      if (!validId(p.id, 'order_') || Number(p.amount) !== amount || p.currency !== 'INR')
        throw fail(502, 'Razorpay returned an invalid order');
      const saved = await db.sgvCommerce.updateMany({
        where: { orderId, paymentLease, providerOrderId: null, paymentStatus: 'PENDING' },
        data: { providerOrderId: p.id, paymentLease: null },
      });
      if (!saved.count) throw fail(409, 'Order changed. Check My orders.');
      c.providerOrderId = p.id;
    } finally {
      await db.sgvCommerce.updateMany({
        where: { orderId, paymentLease },
        data: { paymentLease: null },
      });
    }
  }
  return { ...options(row, c), ticket: ticket(c) };
}
async function record(db, key, entity) {
  return db.$transaction(async (tx) => {
    const { row, c } = await read(tx, key);
    if (
      !c ||
      row.paymentMethod !== 'RAZORPAY' ||
      !validId(entity?.id, 'pay_') ||
      !entity.order_id ||
      entity.order_id !== c.providerOrderId ||
      entity.currency !== 'INR' ||
      Number(entity.amount) !== paise(row)
    )
      throw fail(400, 'Payment does not match this order');
    if (!['authorized', 'captured', 'refunded', 'failed'].includes(entity.status))
      throw fail(409, 'Payment is still pending');
    if (['REFUNDED', 'REVIEW'].includes(c.paymentStatus) && entity.status !== 'refunded')
      return c.paymentStatus;
    if (c.paymentStatus === 'CAPTURED' && entity.id !== c.providerPaymentId) {
      if (entity.status === 'failed' || entity.status === 'authorized') return c.paymentStatus;
      throw fail(409, 'Conflicting payment. Contact support.');
    }
    const save = async (paymentStatus, fields = {}) => {
      await tx.sgvCommerce.update({ where: { orderId: key }, data: { paymentStatus, ...fields } });
      return paymentStatus;
    };
    if (entity.status === 'refunded' || Number(entity.amount_refunded) > 0) {
      if (c.paymentStatus === 'REFUNDED') return c.paymentStatus;
      const full = Number(entity.amount_refunded) === paise(row);
      if (
        full &&
        !c.shipmentId &&
        !c.action &&
        !c.dimensions &&
        ['PENDING', 'PROCESSING'].includes(row.status)
      )
        await cancel(tx, row);
      return save(full ? 'REFUNDED' : 'REVIEW', { providerPaymentId: entity.id, nextCheckAt: null });
    }
    if (c.paymentStatus === 'CAPTURED') return c.paymentStatus;
    if (entity.status === 'failed') {
      if (c.paymentStatus === 'AUTHORIZED' && c.providerPaymentId === entity.id)
        return save('PENDING', { providerPaymentId: null, nextCheckAt: c.expiresAt });
      return c.paymentStatus;
    }
    if (entity.status === 'authorized') {
      if (row.status === 'CANCELLED') return c.paymentStatus;
      return save('AUTHORIZED', {
        providerPaymentId: entity.id,
        nextCheckAt: new Date(Date.now() + 120000),
      });
    }
    // Late captures are visible to finance but can never dispatch a cancelled order.
    const moved = await tx.sgvShopOrder.updateMany({
      where: { id: key, status: 'PENDING', paymentMethod: 'RAZORPAY' },
      data: { status: 'PROCESSING' },
    });
    return save(moved.count ? 'CAPTURED' : 'REVIEW', {
      providerPaymentId: entity.id,
      paidAt: new Date(),
      nextCheckAt: null,
    });
  }, serial);
}
async function verify(db, c, data) {
  const pid = data.razorpay_payment_id;
  if (
    !secret() ||
    !validId(pid, 'pay_') ||
    !c.providerOrderId ||
    data.razorpay_order_id !== c.providerOrderId ||
    !same(data.razorpay_signature, signature(c.providerOrderId + '|' + pid))
  )
    throw fail(400, 'Invalid payment signature');
  const entity = await rp('payments/' + pid);
  if (entity?.id !== pid) throw fail(400, 'Payment reference mismatch');
  const status = await record(db, c.orderId, entity);
  return {
    status,
    message: status === 'CAPTURED' ? 'Payment received' : 'Check payment status in My orders.',
  };
}
async function sync(db, orderId, userId) {
  const { row, c } = await read(db, orderId, userId);
  if (!c || row.paymentMethod !== 'RAZORPAY') throw fail(409, 'Not an online order');
  if (
    c.providerOrderId &&
    ['PENDING', 'AUTHORIZED', 'CAPTURED', 'EXPIRED', 'REVIEW'].includes(c.paymentStatus)
  ) {
    const result = await rp('orders/' + c.providerOrderId + '/payments');
    if (!Array.isArray(result?.items)) throw fail(502, 'Invalid Razorpay response');
    const items = result.items;
    const payment =
      items.find((x) => x.status === 'captured') ||
      items.find((x) => x.status === 'refunded') ||
      items.find((x) => x.status === 'authorized') ||
      items.find((x) => x.id === c.providerPaymentId && x.status === 'failed');
    if (payment) await record(db, orderId, payment);
    else if (c.paymentStatus !== 'PENDING' && c.paymentStatus !== 'EXPIRED')
      throw fail(409, 'Payment not confirmed. Contact support.');
  }
  if (c.expiresAt <= new Date()) {
    await db.$transaction(async (tx) => {
      const expired = await tx.sgvCommerce.updateMany({
        where: { orderId, paymentStatus: 'PENDING', expiresAt: { lte: new Date() } },
        data: { paymentStatus: 'EXPIRED', nextCheckAt: null },
      });
      if (expired.count) {
        const latest = await tx.sgvShopOrder.findUnique({ where: { id: orderId } });
        if (latest.status === 'PENDING') await cancel(tx, latest);
      }
    }, serial);
  }
  const latest = await read(db, orderId, userId);
  return present(latest.row, latest.c, userId == null);
}
// Run from the API process. Claim due work atomically across PM2 workers.
// A provider outage defers expiry instead of releasing stock on an uncertain payment.
async function sweep(db) {
  const now = new Date();
  const due = await db.sgvCommerce.findMany({
    where: { paymentStatus: { in: ['PENDING', 'AUTHORIZED'] }, nextCheckAt: { lte: now } },
    take: 25,
    orderBy: { nextCheckAt: 'asc' },
  });
  for (const c of due) {
    const claim = await db.sgvCommerce.updateMany({
      where: { orderId: c.orderId, nextCheckAt: c.nextCheckAt },
      data: { nextCheckAt: new Date(Date.now() + 120000) },
    });
    if (claim.count)
      try {
        await sync(db, c.orderId);
      } catch {
        console.warn('[commerce] Retry reconciliation', c.orderId);
      }
  }
}
async function webhook(db, event, payload) {
  if (event === 'refund.processed') {
    const pid = payload?.refund?.entity?.payment_id;
    if (!validId(pid, 'pay_')) return;
    const c = await db.sgvCommerce.findUnique({ where: { providerPaymentId: pid } });
    if (c) {
      const p = await rp('payments/' + pid);
      if (p?.id !== pid) throw fail(400, 'Payment reference mismatch');
      await record(db, c.orderId, p);
    }
    return;
  }
  const expected = {
    'payment.captured': 'captured',
    'order.paid': 'captured',
    'payment.authorized': 'authorized',
    'payment.failed': 'failed',
  }[event];
  const entity = payload?.payment?.entity;
  if (!expected || !entity?.order_id) return;
  const c = await db.sgvCommerce.findUnique({ where: { providerOrderId: entity.order_id } });
  if (!c) return;
  if (entity.status !== expected) throw fail(400, 'Unexpected payment event');
  await record(db, c.orderId, entity);
  return true;
}
module.exports = { create, verify, sync, sweep, webhook, options, fromTicket };
