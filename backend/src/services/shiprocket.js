const { z } = require('zod');
const { fail, read, serial, funded, present } = require('./shop');
const payments = require('./shopPayments');
const base = 'https://apiv2.shiprocket.in/v1/external';
let token,
  expiry = 0,
  login;
const size = z.coerce.number().finite().min(1).max(300);
const dimensions = z.object({
  length: size,
  breadth: size,
  height: size,
  weight: z.coerce.number().finite().min(0.01).max(100),
});
const short = (value, n = 150) => (typeof value === 'string' ? value.trim().slice(0, n) : '');
const validAwb = (awb) => /^[\w-]{4,80}$/.test(String(awb || ''));
const numeric = (x) => Number.isSafeInteger(Number(x)) && Number(x) > 0;
function enabled() {
  if (
    process.env.SHIPROCKET_ENABLED !== 'true' ||
    !process.env.SHIPROCKET_EMAIL ||
    !process.env.SHIPROCKET_PASSWORD
  )
    throw fail(503, 'Configure Shiprocket API access on the server.');
}
async function send(path, body, access) {
  let r;
  try {
    r = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      signal: AbortSignal.timeout(7500),
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(access ? { Authorization: 'Bearer ' + access } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw fail(502, 'Shiprocket did not respond. Check the shipment before retrying.');
  }
  if (r.status === 401 && access) return null;
  if (!r.ok) {
    const message =
      r.status === 429
        ? 'Shiprocket rate limit reached. Try later.'
        : !access
          ? 'Shiprocket API login failed.'
          : [400, 422].includes(r.status)
            ? 'Shiprocket rejected the request. Check the address, package and pickup details.'
            : 'Shiprocket could not complete the request. Check your shipping dashboard.';
    throw Object.assign(fail(502, message), { rejected: [400, 401, 403, 422, 429].includes(r.status) });
  }
  const result = await r.json().catch(() => null);
  if (!result || typeof result !== 'object') throw fail(502, 'Unexpected Shiprocket response');
  return result;
}
async function authenticate() {
  if (token && expiry > Date.now()) return token;
  if (!login)
    login = send('/auth/login', {
      email: process.env.SHIPROCKET_EMAIL,
      password: process.env.SHIPROCKET_PASSWORD,
    })
      .then((data) => {
        if (!data?.token) throw fail(502, 'Shiprocket API authentication failed');
        token = data.token;
        expiry = Date.now() + 8 * 3600000;
        return token;
      })
      .finally(() => {
        login = null;
      });
  return login;
}
async function call(path, body) {
  enabled();
  const access = await authenticate();
  let result = await send(path, body, access);
  if (result === null) {
    if (token === access) token = null;
    result = await send(path, body, await authenticate());
    if (!result) throw fail(502, 'Shiprocket authorization failed');
  }
  return result;
}
function ready(row, c) {
  if (!c?.recipient) throw fail(409, 'This older order only supports manual delivery.');
  if (!funded(row, c) || !['PENDING', 'PROCESSING'].includes(row.status))
    throw fail(409, 'This order is not ready for shipment.');
  if (row.paymentMethod === 'RAZORPAY' && process.env.RAZORPAY_KEY_ID?.startsWith('rzp_test_'))
    throw fail(409, 'Test payments cannot be used to book real shipments.');
}
async function quotes(row, c, body) {
  ready(row, c);
  const pin = process.env.SHIPROCKET_PICKUP_PINCODE;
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
    pickup_location: process.env.SHIPROCKET_PICKUP_LOCATION,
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
  enabled();
  if (!['create', 'assign', 'pickup', 'reconcile', 'label'].includes(action))
    throw fail(404, 'Unknown shipping operation');
  let { row, c } = await read(db, orderId);
  if (!c) throw fail(409, 'Use manual delivery for this order.');
  if (action === 'label') {
    if (!c.awb || !funded(row, c)) throw fail(409, 'No eligible AWB');
    const result = await call('/courier/generate/label', { shipment_id: [Number(c.shipmentId)] });
    const url = String(result.label_url || '');
    if (Number(result.label_created) !== 1 || !/^https:\/\//i.test(url))
      throw fail(502, 'Label unavailable. Try again after AWB assignment.');
    return { labelUrl: url };
  }
  if (action !== 'reconcile') {
    ready(row, c);
    if (row.paymentMethod === 'RAZORPAY') await payments.sync(db, orderId);
  }
  const until = new Date(Date.now() + 60000);
  // Only one process may issue a shipping write. A timeout never triggers an automatic AWB retry.
  const held = await db.$transaction(async (tx) => {
    const { row, c } = await read(tx, orderId);
    if (action === 'create') {
      const items = await tx.sgvDuty.findMany({ where: { kind: 'ORDER', recordId: orderId } });
      if (
        new Set(items.map((t) => t.userId)).size > 1 ||
        items.some((t) => t.info.shipment) ||
        (items.length && items.length !== row.items.length)
      )
        throw fail(409, 'This order has separate seller parcels. Use the seller shipment records.');
    }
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
    if (action === 'create' && !process.env.SHIPROCKET_PICKUP_LOCATION)
      throw fail(503, 'Configure the Shiprocket pickup location');
    if (action === 'assign') z.number().int().positive().parse(body.courierId);
    if (action === 'pickup' && body.ewayBill)
      z.string()
        .regex(/^\d{12}(\d{2})?$/)
        .parse(body.ewayBill);
    if (
      action === 'pickup' &&
      Number(row.total) >= 50000 &&
      !/^\d{12}(\d{2})?$/.test(body.ewayBill || '')
    )
      throw fail(400, 'Enter an e-way bill number for this order.');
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
      console.log('Shiprocket create response:', JSON.stringify(p));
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
        ...(body.ewayBill
          ? {
              eway_bill_number: z
                .string()
                .regex(/^\d{12}(\d{2})?$/)
                .parse(body.ewayBill),
            }
          : {}),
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
          ? { dimensions: require('../lib/client').get().Prisma.DbNull }
          : {}),
      },
    });
    throw e;
  }
}
module.exports = { call, quotes, run, short, validAwb, payload };
