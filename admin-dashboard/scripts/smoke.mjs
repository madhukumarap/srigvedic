// Optional end-to-end browser smoke test. Uses a synthetic mocked API, never real accounts.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

const port = 4175,
  base = `http://127.0.0.1:${port}/admin-dashboard/`;
const bin =
  process.env.CHROMIUM_PATH || (process.platform === 'linux' ? '/usr/bin/chromium' : undefined);
const vite = spawn(
  process.execPath,
  [
    'node_modules/vite/bin/vite.js',
    'preview',
    '--host',
    '127.0.0.1',
    '--port',
    String(port),
    '--strictPort',
  ],
  { stdio: 'pipe' },
);
let output = '';
vite.stdout.on('data', (d) => (output += d));
vite.stderr.on('data', (d) => (output += d));
let browser;
try {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(base)).ok) break;
    } catch {}
    if (i === 59) throw new Error('Preview not ready: ' + output);
    await delay(200);
  }
  browser = await chromium.launch({ executablePath: bin, headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(6500);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const user = {
    id: 1,
    name: 'Demo Administrator',
    email: 'demo@example.com',
    role: 'SUPER_ADMIN',
    isActive: true,
  };
  const shopOrder = {
    id: 15,
    userId: 12,
    total: '251',
    status: 'PROCESSING',
    paymentMethod: 'RAZORPAY',
    paymentStatus: 'CAPTURED',
    providerOrderId: 'order_example',
    paymentReference: 'pay_example',
    shippingAddress: 'Test buyer, Bengaluru 560001',
    contact: '9000000000',
    hasDeliveryDetails: true,
    items: [{ quantity: 2, unitPrice: 125.5, name: 'Lamp' }],
    channelOrderId: 'SGV-Test-15',
    scans: [],
  };
  const rows = {
    shopOrders: [shopOrder],
    astrologers: [
      {
        id: 7,
        userId: 77,
        name: 'Test Advisor',
        legalName: 'Test Applicant',
        revision: 2,
        approved: false,
        active: true,
        reviewStatus: 'PENDING',
        phone: '0000000000',
        consentAt: '2026-12-22T10:00:00Z',
        proofType: 'VOTER_ID',
        city: 'Mysuru',
        specialization: 'Vedic',
        experience: 5,
      },
    ],
    products: [
      { id: 11, name: 'Brass diya', nameKn: 'ದೀಪ', price: 200, stock: 12, active: true, categoryId: 1 },
      { id: 12, name: 'Incense sticks', price: 75, stock: 40, active: true, categoryId: 2 },
    ],
    users: [{ id: 12, name: 'Demo Customer', phone: '9876543210', role: 'CUSTOMER', isActive: true }],
    events: [],
    temples: [{ id: 10, name: 'Demo Temple', active: true }],
    rooms: [],
  };
  const writes = [];
  let expire = false;
  await page.route('**/api/v1/**', async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname.replace('/api/v1', ''),
      method = req.method();
    const fulfill = (status, data) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        headers: {
          'access-control-allow-origin': '*',
          'access-control-allow-methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
          'access-control-allow-headers': 'content-type,authorization',
        },
        body: JSON.stringify(data),
      });
    if (method === 'OPTIONS') return fulfill(200, {});
    if (path === '/auth/admin-login') return fulfill(200, { token: 'mock-access-token', user });
    if (expire) return fulfill(401, { message: 'Invalid token' });
    if (req.headers().authorization !== 'Bearer mock-access-token')
      return fulfill(401, { message: 'Authentication required' });
    if (path === '/auth/me') return fulfill(200, { user });
    if (path === '/admin/overview')
      return fulfill(200, {
        users: 12,
        products: rows.products.length,
        orders: 4,
        poojaBookings: 8,
        roomBookings: 3,
      });
    if (path.startsWith('/admin/shopOrders/15')) {
      const action = path.split('/').pop();
      if (action === 'quotes')
        return fulfill(200, { rates: [{ name: 'Example Express', rate: 55, days: '2', id: 2 }] });
      if (action === 'create')
        Object.assign(shopOrder, {
          shipmentId: '900',
          shippingOrderId: '800',
          dimensions: req.postDataJSON(),
        });
      if (action === 'assign') Object.assign(shopOrder, { awb: 'TEST900', courier: 'Example Express' });
      if (action === 'pickup')
        Object.assign(shopOrder, { pickupAt: '2026-12-29', pickupReference: 'PICKUP900' });
      if (action === 'tracking')
        Object.assign(shopOrder, {
          shipmentStatus: 'In transit',
          scans: [{ activity: 'Left sorting centre', date: '2026-12-30', location: 'Bengaluru' }],
        });
      return fulfill(200, shopOrder);
    }
    const [, , resource, id] = path.split('/');
    if (!rows[resource]) rows[resource] = [];
    if (method === 'GET') return fulfill(200, rows[resource]);
    if (method === 'POST') {
      const body = req.postDataJSON();
      writes.push({ method, resource, body });
      const created = { id: 99, ...body };
      rows[resource].push(created);
      return fulfill(201, created);
    }
    if (method === 'PATCH') {
      const body = req.postDataJSON();
      writes.push({ method, resource, id, body });
      const row = rows[resource].find((x) => String(x.id) === id);
      Object.assign(row, body);
      return fulfill(200, row);
    }
    return fulfill(405, { message: 'Unsupported method' });
  });
  await page.goto(base);
  await page.getByLabel('Email address').fill('demo@example.com');
  await page.locator('input[type="password"]').fill('test-password');
  if (process.env.SMOKE_SCREENSHOTS) {
    await mkdir(process.env.SMOKE_SCREENSHOTS, { recursive: true });
    await page.screenshot({ path: process.env.SMOKE_SCREENSHOTS + '/login.png' });
  }
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
  await page.getByText('Registered users', { exact: true }).waitFor();
  await page
    .getByRole('button', { name: /Registered users/ })
    .getByText('12', { exact: true })
    .waitFor();
  if (process.env.SMOKE_SCREENSHOTS)
    await page.screenshot({ path: process.env.SMOKE_SCREENSHOTS + '/overview.png', fullPage: true });
  await page.locator('nav').getByRole('button', { name: 'Products', exact: true }).click();
  await page.getByText('Brass diya', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Add product', exact: true }).click();
  await page.getByLabel(/Product name/).fill('Pooja lamp');
  await page.getByLabel(/Price \(₹\)/).fill('100');
  await page.getByLabel('Category ID').fill('3');
  await page.getByRole('button', { name: 'Save product', exact: true }).click();
  await page.getByText('Pooja lamp', { exact: true }).waitFor();
  assert.deepEqual(writes[0], {
    method: 'POST',
    resource: 'products',
    body: { name: 'Pooja lamp', categoryId: 3, price: 100, stock: 0, active: true },
  });
  await page.getByRole('button', { name: 'Edit Pooja lamp', exact: true }).click();
  await page.getByLabel(/Price \(₹\)/).fill('125');
  await page.getByRole('switch', { name: 'Visible in mobile app' }).click();
  await page.getByRole('button', { name: 'Save product', exact: true }).click();
  await page.getByText('Product updated successfully.').waitFor();
  assert.deepEqual(writes[1], {
    method: 'PATCH',
    resource: 'products',
    id: '99',
    body: { price: 125, active: false },
  });
  await page.getByRole('button', { name: 'View Pooja lamp', exact: true }).click();
  await page.getByRole('heading', { name: 'Product details' }).waitFor();
  await page.getByRole('button', { name: 'Close', exact: true }).last().click();
  await page.getByRole('textbox', { name: 'Search records' }).fill('nonexistent');
  await page.getByText('No matching records').waitFor();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await page.getByRole('combobox', { name: 'Filter by status' }).selectOption('INACTIVE');
  await page.getByText('Pooja lamp', { exact: true }).waitFor();
  assert.equal(await page.getByText('Brass diya', { exact: true }).count(), 0);
  await page.getByRole('combobox', { name: 'Filter by status' }).selectOption('');
  await page.getByText('Brass diya', { exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: /^Delete / }).count(), 0);
  if (process.env.SMOKE_SCREENSHOTS)
    await page.screenshot({ path: process.env.SMOKE_SCREENSHOTS + '/products.png', fullPage: true });
  await page.locator('nav').getByRole('button', { name: 'Community events', exact: true }).click();
  await page.getByRole('button', { name: 'Add event', exact: true }).first().click();
  await page.getByLabel(/Event title/).fill('Temple festival');
  await page.getByLabel(/Starts \(local time\)/).fill('2027-01-01T09:00');
  await page.getByLabel('Venue').fill('Demo Temple');
  if (process.env.SMOKE_SCREENSHOTS)
    await page.screenshot({ path: process.env.SMOKE_SCREENSHOTS + '/event-form.png' });
  await page.getByRole('button', { name: 'Save event' }).click();
  await page.getByText('Temple festival', { exact: true }).waitFor();
  assert.equal(writes[2].body.title, 'Temple festival');
  assert.ok(writes[2].body.startsAt);
  assert.equal('startDate' in writes[2].body, false);
  assert.equal('status' in writes[2].body, false);
  await page.locator('nav').getByRole('button', { name: 'Users', exact: true }).click();
  await page.getByText('Demo Customer', { exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Add user', exact: true }).count(), 0);
  assert.equal(await page.getByRole('button', { name: 'Edit Demo Customer', exact: true }).count(), 0);
  await page.locator('nav').getByRole('button', { name: 'Astrologers', exact: true }).click();
  await page.getByRole('button', { name: 'Edit Test Advisor', exact: true }).click();
  await page.getByText('Test Applicant', { exact: true }).waitFor();
  await page.getByRole('switch', { name: 'Approved' }).click();
  await page.getByRole('button', { name: 'Save astrologer', exact: true }).click();
  await page.getByText(/manual identity check are required/).waitFor();
  assert.equal(writes.length, 3);
  await page.getByRole('checkbox', { name: /checked the applicant/ }).check();
  await page.getByRole('button', { name: 'Save astrologer', exact: true }).click();
  await page.getByText('Astrologer updated successfully.').waitFor();
  assert.deepEqual(writes[3].body, {
    approved: true,
    active: true,
    identityChecked: true,
    revision: 2,
    reviewNote: null,
  });
  await page.locator('nav').getByRole('button', { name: 'Shop orders', exact: true }).click();
  await page.getByRole('button', { name: 'View Shop order #15' }).click();
  for (const [name, value] of [
    ['Length', '15'],
    ['Breadth', '10'],
    ['Height', '5'],
    ['Weight', '0.3'],
  ])
    await page.getByLabel(name).fill(value);
  await page.getByRole('button', { name: 'Compare rates' }).click();
  await page.getByLabel('Courier', { exact: true }).selectOption('2');
  if (process.env.SMOKE_SCREENSHOTS)
    await page.screenshot({ path: process.env.SMOKE_SCREENSHOTS + '/rates.png' });
  page.on('dialog', (d) => d.accept());
  for (const name of ['Create shipment', 'Assign AWB', 'Request pickup', 'Refresh tracking'])
    await page.getByRole('button', { name, exact: true }).click();
  await page.getByText('Left sorting centre').waitFor();
  await page.getByText(/PICKUP900/).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  const fit = await page.locator('.ship-view').evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
  assert.equal(fit, true, 'Order modal should fit a narrow viewport');
  if (process.env.SMOKE_SCREENSHOTS)
    await page.screenshot({ path: process.env.SMOKE_SCREENSHOTS + '/ship.png' });
  await page.getByRole('button', { name: 'Close', exact: true }).last().click();

  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.locator('nav').getByRole('button', { name: 'Overview', exact: true }).click();
  await page.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
  if (process.env.SMOKE_SCREENSHOTS)
    await page.screenshot({ path: process.env.SMOKE_SCREENSHOTS + '/mobile.png', fullPage: true });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  expire = true;
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await page.getByRole('heading', { name: 'Welcome back', exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    'PASS: shipping rates, shipment, AWB, pickup and tracking, manual application review, admin login, overview, POST/PATCH product, event schema, view, search, filters, permissions, responsive drawer and expired session.',
  );
} finally {
  await browser?.close();
  vite.kill();
}
