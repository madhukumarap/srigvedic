'use strict';
// SGV quote, creation, assignment, reconciliation and pickup logic with an
// injected offline courier. No network client, app secrets or production URL.
const { fail, read, serial, funded, present } = require('./shop.cjs');
const { pickupName, pickupPin } = require('./sample.cjs');
const dimensions = {
  parse(body) {
    const data={};
    for (const key of ['length','breadth','height','weight']) {
      const n=Number(body?.[key]);
      if(!Number.isFinite(n) || (key==='weight' ? n<0.01||n>100 : n<1||n>300))
        throw fail(400,'Check the parcel dimensions in cm and weight in kg.');
      data[key]=n;
    }
    return data;
  }
};
const short = (value, n = 150) => (typeof value === 'string' ? value.trim().slice(0, n) : '');
const validAwb = (awb) => /^[\w-]{4,80}$/.test(String(awb || ''));
const numeric = (x) => Number.isSafeInteger(Number(x)) && Number(x) > 0;
function ready(row, c) {
  if (!c?.recipient) throw fail(409, 'This older order only supports manual delivery.');
  if (!funded(row, c) || !['PENDING', 'PROCESSING'].includes(row.status))
    throw fail(409, 'This order is not ready for shipment.');
}
async function quotes(row, c, body, call) {
  ready(row, c);
  const pin = pickupPin;
  if (!/^[1-9]\d{5}$/.test(pin || '')) throw fail(503, 'Configure the pickup PIN code');
  const pack = c.dimensions || dimensions.parse(body);
  const query = new URLSearchParams({
    pickup_postcode: pin,
    delivery_postcode: c.recipient.pincode,
    cod: row.paymentMethod === 'COD' ? '1' : '0',
    ...pack,
    declared_value: String(row.total),
  });
  const response = await call('/courier/serviceability/?' + query);
  const list = response?.data?.available_courier_companies;
  if (!Array.isArray(list)) throw fail(422, 'No couriers available for this PIN code and parcel.');
  const rates = list
    .filter(
      (x) =>
        numeric(x.courier_company_id) &&
        x.rate != null &&
        Number.isFinite(Number(x.rate)) &&
        Number(x.rate) >= 0,
    )
    .map((x) => ({
      id: Number(x.courier_company_id),
      name: short(x.courier_name),
      rate: Number(x.rate),
      days: String(x.estimated_delivery_days || '').slice(0, 15),
    }))
    .sort((a, b) => a.rate - b.rate);
  if (!rates.length) throw fail(422, 'No priced couriers available. Check the address and package.');
  return { rates };
}
function payload(row, c, pack) {
  const a = c.recipient;
  const [first, ...last] = a.name.split(/\s+/);
  return {
    order_id: c.channelOrderId,
    order_date: new Date(+row.createdAt + 330 * 60000).toISOString().slice(0, 16).replace('T', ' '),
    pickup_location: pickupName,
    billing_customer_name: first,
    billing_last_name: last.join(' '),
    billing_address: a.line,
    billing_city: a.city,
    billing_pincode: a.pincode,
    billing_state: a.state,
    billing_country: 'India',
    billing_email: a.email,
    billing_phone: a.phone,
    shipping_is_billing: true,
    order_items: row.items.map((i) => ({
      name: i.name,
      sku: i.sku || 'SGV-' + i.productId,
      units: i.quantity,
      selling_price: i.unitPrice,
    })),
    payment_method: row.paymentMethod === 'COD' ? 'COD' : 'Prepaid',
    sub_total: Number(row.total),
    ...pack,
  };
}
async function run(db, orderId, action, body) {
  const call = db.courier;
  if (!['create', 'assign', 'pickup', 'reconcile', 'label'].includes(action))
    throw fail(404, 'Unknown shipping operation');
  let { row, c } = await read(db, orderId);
  if (!c) throw fail(409, 'Use manual delivery for this order.');
  if (action === 'label') {
    if (!c.awb || !funded(row, c)) throw fail(409, 'No eligible AWB');
    const result = await call('/courier/generate/label', { shipment_id: [Number(c.shipmentId)] });
    const url = String(result.label_url || '');
    if (Number(result.label_created) !== 1 || url !== '/label')
      throw fail(502, 'Label unavailable. Try again after AWB assignment.');
    return { labelUrl: url };
  }
  if (action !== 'reconcile') {
    ready(row, c);
  }
  const until = new Date(Date.now() + 60000);
  // Only one process may issue a shipping write. A timeout never triggers an automatic AWB retry.
  const held = await db.$transaction(async (tx) => {
    const { row, c } = await read(tx, orderId);
    if (c.actionUntil > new Date()) throw fail(409, 'Another shipping action is in progress.');
    if (action !== 'reconcile') ready(row, c);
    if (c.action && action !== 'reconcile' && !(action === 'create' && c.action === 'create'))
      throw fail(409, 'Check the existing shipment before another shipping action.');
    if (action === 'create' && c.shipmentId) throw fail(409, 'Shipment already exists');
    if (action !== 'create' && !c.shipmentId) throw fail(409, 'Create the shipment first.');
    if (action === 'assign' && c.awb) throw fail(409, 'AWB already assigned');
    if (action === 'pickup' && (!c.awb || c.pickupAt))
      throw fail(409, 'Check the AWB and pickup status.');
    const pack = action === 'create' ? c.dimensions || dimensions.parse(body) : c.dimensions;
    if (action === 'create' && !pickupName)
      throw fail(503, 'Configure the Shiprocket pickup location');
    if (action === 'assign' && (!Number.isSafeInteger(body.courierId) || body.courierId <= 0))
      throw fail(400, 'Choose a courier ID from the demo quotes.');
    if (body.ewayBill) throw fail(400, 'This item does not use an e-way bill.');
    await tx.sgvCommerce.update({
      where: { orderId },
      data: { action, actionUntil: until, ...(action === 'create' ? { dimensions: pack } : {}) },
    });
    return { row, c, pack };
  }, serial);
  ({ row, c } = held);
  let changes = {},
    confirmed = false;
  try {
    if (action === 'create') {
      const p = await call('/orders/create/adhoc', payload(row, c, held.pack));
      if (
        !numeric(p.order_id) ||
        !numeric(p.shipment_id) ||
        (p.status_code != null && Number(p.status_code) !== 1)
      )
        throw fail(502, 'Shipment creation unconfirmed. Check Shiprocket using the merchant reference.');
      changes = {
        shippingOrderId: String(p.order_id),
        shipmentId: String(p.shipment_id),
        shipmentStatus: 'Order created',
      };
      if (validAwb(p.awb_code))
        Object.assign(changes, { awb: String(p.awb_code), courier: short(p.courier_name) });
    } else if (action === 'assign') {
      const p = await call('/courier/assign/awb', {
        shipment_id: Number(c.shipmentId),
        courier_id: Number(body.courierId),
      });
      const item = p.response?.data;
      if (Number(p.awb_assign_status) !== 1 || !validAwb(item?.awb_code))
        throw fail(502, 'AWB unconfirmed. Check the shipment and Shiprocket wallet before retrying.');
      changes = {
        awb: String(item.awb_code),
        courier: short(item.courier_name),
        shipmentStatus: 'AWB assigned',
      };
    } else if (action === 'pickup') {
      const p = await call('/courier/generate/pickup', {
        shipment_id: Number(c.shipmentId),
      });
      if (Number(p.pickup_status) !== 1 || !p.response?.pickup_scheduled_date)
        throw fail(502, 'Pickup unconfirmed. Check the shipment in Shiprocket.');
      changes = {
        pickupAt: short(p.response.pickup_scheduled_date),
        pickupReference: String(p.response.pickup_token_number || '').slice(0, 120),
        shipmentStatus: 'Pickup scheduled',
      };
    } else {
      const response = await call('/shipments/' + c.shipmentId);
      const item = response.data;
      if (
        !item ||
        String(item.id ?? item.shipment_id) !== c.shipmentId ||
        (item.order_id && String(item.order_id) !== c.shippingOrderId)
      )
        throw fail(502, 'Shiprocket shipment could not be confirmed.');
      const awb = item.awb || item.awb_code;
      if (validAwb(awb) && !c.awb)
        changes = {
          awb: String(awb),
          courier: short(item.courier_name || item.courier),
          shipmentStatus: 'AWB assigned',
        };
      if (c.awb && awb && String(awb) !== c.awb)
        throw fail(409, 'AWB changed in Shiprocket. Contact support.');
      const date = short(item.pickup_scheduled_date || item.pickup_scheduled_at);
      if (date) Object.assign(changes, { pickupAt: date, shipmentStatus: 'Pickup scheduled' });
    }
    confirmed = true;
    await db.$transaction(async (tx) => {
      const current = await tx.sgvCommerce.findUnique({ where: { orderId } });
      if (current.eventAt && (current.shipmentCode >= 6 || current.shipmentCode === 3))
        delete changes.shipmentStatus;
      const saved = await tx.sgvCommerce.updateMany({
        where: { orderId, action, actionUntil: until },
        data: { ...changes, action: null, actionUntil: null },
      });
      if (!saved.count) throw fail(409, 'Shipping action changed. Check Shiprocket.');
      if (action === 'create')
        await tx.sgvShopOrder.updateMany({
          where: { id: orderId, status: 'PENDING' },
          data: { status: 'PROCESSING' },
        });
    }, serial);
    const latest = await read(db, orderId);
    return present(latest.row, latest.c, true);
  } catch (e) {
    const rejected = e.rejected && !confirmed && !c.action;
    await db.sgvCommerce.updateMany({
      where: { orderId, action, actionUntil: until },
      data: {
        actionUntil: null,
        action: action === 'reconcile' ? c.action : rejected ? null : action,
        ...(rejected && action === 'create' && !c.dimensions
          ? { dimensions: null }
          : {}),
      },
    });
    throw e;
  }
}
module.exports = { quotes, run, short, validAwb, payload };
