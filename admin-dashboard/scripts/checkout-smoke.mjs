// Run after installing both projects. The Razorpay SDK and all external calls are intercepted.
import { chromium } from 'playwright-core';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire(new URL('../../backend/package.json', import.meta.url));
const app = require('express')();
app.use(require('helmet')());
app.use(require('express').json());
const hosted = require('./src/routes/hostedCheckout');
const service = require('./src/services/shopPayments');
service.fromTicket = async (_, ticket) => {
  assert.equal(ticket, 'simulated');
  return { row: {}, c: {} };
};
service.options = () => ({ paymentId: 15, amount: 25100, keyId: 'mock', razorpayOrderId: 'order_demo' });
service.verify = async (_, c, body) => {
  assert.equal(body.razorpay_payment_id, 'pay_demo');
  return { status: 'CAPTURED' };
};
const router = require('express').Router();
hosted(router, {}, (fn) => (req, res, next) => fn(req, res).catch(next));
app.use('/srigvedicapi/api/v1/payments', router);
const server = app.listen(0, '127.0.0.1');
await new Promise((resolve) => server.once('listening', resolve));
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
    headless: true,
    args: ['--no-sandbox'],
  });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === '127.0.0.1') return route.continue();
    if (url.hostname === 'checkout.razorpay.com')
      return route.fulfill({
        contentType: 'application/javascript',
        body: "window.Razorpay=class{constructor(options){this.op=options} open(){this.op.handler({razorpay_payment_id:'pay_demo'})}}",
      });
    return route.abort();
  });
  await page.goto(
    'http://127.0.0.1:' + server.address().port + '/srigvedicapi/api/v1/payments/checkout#simulated',
  );
  await page.getByText('Total due · ₹251.00').waitFor();
  assert.equal(new URL(page.url()).hash, '');
  await page.getByRole('button', { name: 'Pay with Razorpay' }).click();
  await page.getByText(/Payment received/).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    'PASS hosted checkout, subpath routing, amount, fragment removal and verification callback.',
  );
} finally {
  await browser?.close();
  server.close();
}
