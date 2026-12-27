'use strict';
// Adapted from the SGV commerce checkout. Only a fixed sample COD item and
// synthetic address are accepted. No payment clients or external credentials.
const { recipient, product } = require('./sample.cjs');
const crypto = require('node:crypto');
const fail = (httpStatus, message) => Object.assign(new Error(message), { httpStatus });
const serial = { isolationLevel: 'Serializable' };

function checkoutData(input) {
  if (input?.paymentMethod !== 'COD' || !input.recipient ||
      !Object.keys(recipient).every(k => input.recipient[k] === recipient[k]))
    throw fail(400, 'Use the sample COD recipient exactly as printed in the guide.');
  if (!/^[A-Za-z0-9_-]{16,80}$/.test(input.checkoutId || '') ||
      !Array.isArray(input.items) || input.items.length !== 1 ||
      input.items[0]?.productId !== product.id || input.items[0].quantity !== 1)
    throw fail(400, 'Use a valid checkout ID and one unit of demo product 18.');
  return {paymentMethod:'COD', checkoutId:input.checkoutId, recipient:{...recipient},
    items:[{productId:product.id,quantity:1}], expectedPaise:input.expectedPaise};
}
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
async function checkout(db, user, input) {
  const data = checkoutData(input), a = data.recipient;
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
      if (!Number.isSafeInteger(paise) || paise > 999999999999)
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
      const expiresAt = null;
      const c = await tx.sgvCommerce.create({
        data: {
          orderId: row.id,
          checkoutKey,
          requestHash,
          recipient: a,
          channelOrderId: 'DEMO-SGV' + row.id + '-' + crypto.randomBytes(6).toString('hex'),
          paymentStatus: 'COD',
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

const funded = row => row.paymentMethod === 'COD';
module.exports = {checkout, fail, read, present, serial, funded};
