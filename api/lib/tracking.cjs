'use strict';
// The SGV tracking implementation uses a local courier and per-run token.
const crypto = require('node:crypto');
const { fail, read, serial, present } = require('./shop.cjs');
const { short, validAwb } = require('./shipping.cjs');

function timestamp(value) {
  if (!value) return 0;
  let s = String(value)
    .trim()
    .replace(/^(\d{2})[ /-](\d{2})[ /-](\d{4})/, '$3-$2-$1')
    .replace(' ', 'T');
  if (/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?$/.test(s)) s += '+05:30';
  return Date.parse(s) || 0;
}
function history(entries, previous) {
  const seen = new Map();
  for (const scan of [...(Array.isArray(entries) ? entries.slice(0, 150) : []), ...(previous || [])]) {
    const row = {
      date: short(scan?.date, 40),
      activity: short(scan?.activity) || short(scan?.['sr-status-label']) || short(scan?.status),
      location: short(scan?.location, 100),
    };
    if (!row.activity && !row.location) continue;
    seen.set(JSON.stringify(row), row);
  }
  return [...seen.values()].sort((a, b) => timestamp(b.date) - timestamp(a.date)).slice(0, 40);
}
const closed = [7, 8, 10, 12, 14];
const shipped = [6, 17, 18, 21, 22, 42];
const returning = [9, 10, 14, 46];
async function merge(db, awb, event) {
  await db.$transaction(async (tx) => {
    const c = await tx.sgvCommerce.findUnique({ where: { awb } });
    if (!c || c.awb !== awb) return;
    if (
      (event.order && String(event.order) !== c.channelOrderId) ||
      (event.srId && String(event.srId) !== c.shippingOrderId) ||
      (event.shipment && String(event.shipment) !== c.shipmentId)
    )
      return;
    const code = Number(event.code);
    if (!Number.isInteger(code) || code < 1) return;
    const row = await tx.sgvShopOrder.findUnique({ where: { id: c.orderId } });
    if (!row || row.status === 'CANCELLED' || closed.includes(c.shipmentCode)) return;
    const scans = history(event.scans, c.scans);
    const when = timestamp(event.date) || timestamp(scans[0]?.date) || Date.now();
    if (
      c.eventAt &&
      (+c.eventAt > when ||
        (+c.eventAt === when &&
          c.shipmentCode === code &&
          scans.length === (c.scans || []).length &&
          !event.poll))
    )
      return;
    if (row.status === 'SHIPPED' && [1, 2, 3, 4, 5, 11, 19].includes(code)) return;
    if (returning.includes(c.shipmentCode) && !returning.includes(code) && code !== 12) return;
    let status = row.status;
    if (code === 7) status = 'DELIVERED';
    else if (shipped.includes(code)) status = 'SHIPPED';
    else if (returning.includes(code)) status = code === 10 || code === 14 ? 'RETURNED' : 'RETURNING';
    else if ([8, 12].includes(code)) status = 'DELIVERY_EXCEPTION';
    await tx.sgvCommerce.update({
      where: { orderId: c.orderId },
      data: {
        shipmentCode: code,
        shipmentStatus:
          short(event.label) ||
          {
            6: 'Shipped',
            7: 'Delivered',
            8: 'Cancelled',
            9: 'Returning',
            10: 'Returned',
            17: 'Out for delivery',
            18: 'In transit',
            42: 'Picked up',
          }[code] ||
          'Courier update ' + code,
        courier: short(event.courier) || c.courier,
        eta: short(event.eta, 50) || c.eta,
        pickupAt: short(event.pickup) || c.pickupAt,
        scans,
        eventAt: new Date(when),
        checkedAt: new Date(),
      },
    });
    if (status !== row.status)
      await tx.sgvShopOrder.updateMany({ where: { id: row.id, status: row.status }, data: { status } });
  }, serial);
}
async function webhook(db, key, body) {
  const expected = db.webhookToken;
  if (
    !expected ||
    !key ||
    Buffer.byteLength(expected) !== Buffer.byteLength(key) ||
    !crypto.timingSafeEqual(Buffer.from(key), Buffer.from(expected))
  )
    throw fail(401, 'Invalid tracking token');
  const awb = String(body?.awb || '');
  if (!validAwb(awb) || awb === '123456') return;
  await merge(db, awb, {
    code: body.shipment_status_id,
    label: body.shipment_status || body.current_status,
    courier: body.courier_name,
    order: body.order_id,
    srId: body.sr_order_id,
    shipment: body.shipment_id,
    eta: body.etd,
    pickup: body.pickup_scheduled_date,
    date: body.current_timestamp || body.date,
    scans: body.scans,
  });
}
async function track(db, orderId, userId) {
  const { row, c } = await read(db, orderId, userId);
  const cached = () => present(row, c, userId == null);
  if (!c?.awb || closed.includes(c.shipmentCode) || +c.checkedAt > Date.now() - 45000) return cached();
  const now = new Date();
  const claimed = await db.sgvCommerce.updateMany({
    where: { orderId, checkedAt: c.checkedAt },
    data: { checkedAt: now },
  });
  if (!claimed.count) return cached();
  try {
    const result = await db.courier('/courier/track/awb/' + encodeURIComponent(c.awb));
    const data = result.tracking_data,
      item = data?.shipment_track?.[0];
    if (Number(data?.track_status) !== 1 || !item || String(item.awb_code) !== c.awb)
      throw fail(502, 'No new courier scans yet. The saved status is shown.');
    await merge(db, c.awb, {
      code: data.shipment_status,
      label: item.current_status,
      courier: item.courier_name,
      shipment: item.shipment_id,
      srId: item.order_id,
      eta: data.etd || item.edd,
      scans: data.shipment_track_activities,
      date: (data.shipment_track_activities || [])[0]?.date || now.toISOString(),
      poll: true,
    });
  } catch (e) {
    const fresh = await read(db, orderId, userId);
    if (+fresh.c.checkedAt !== +now) return present(fresh.row, fresh.c, userId == null);
    return {
      ...cached(),
      checkedAt: now,
      trackingWarning: e.httpStatus ? e.message : 'Could not refresh. Showing the last saved status.',
    };
  }
  const fresh = await read(db, orderId, userId);
  return present(fresh.row, fresh.c, userId == null);
}
module.exports = { track, webhook, history, timestamp };
