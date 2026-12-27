'use strict';
/*
 * Sri G Vedic • temporary delivery preview for the deployed apps
 *
 * Put this one file beside the server's package.json, in the backend folder.
 * Keep this filename. Run commands with the same OS account as the PM2 API.
 * No npm install, frontend replacement, new port, test login or .env edit.
 *
 * First run "node sgv-deployed-test.cjs check". Run "help" for setup, cleanup,
 * and the separate optional Shiprocket dummy webhook check. Preview mode never
 * calls a courier, inserts an order, reserves stock, or uses a payment SDK.
 */
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');

const ROOT = __dirname;
const SCRIPT = 'sgv-deployed-test.cjs';
const INDEX = path.join(ROOT, 'src/routes/index.js');
const SESSION = path.join(ROOT, '.sgv-delivery-preview-session.json');
const ANCHOR = "router.use(require('./sgv').createSgvRouter(prisma));";
const HOOK = "require('../../sgv-deployed-test.cjs').mount(router, auth); // SGV temporary delivery preview";
const ID = 9000009021; // Outside the deployed Prisma Int order namespace.
const EVERY = 75_000;
const TTL = 20 * 60_000;
const CALLBACK = 'https://server.astropandith.com/delivery-events';
const STEPS = [
  ['PROCESSING', 'Order created',      'Test shipment created',             'Bengaluru'],
  ['PROCESSING', 'AWB assigned',       'Test tracking number assigned',     'Bengaluru'],
  ['PROCESSING', 'Pickup scheduled',   'Sample pickup scheduled',          'Basavanagudi'],
  ['SHIPPED',    'Picked up',          'Parcel collected at the store',    'Basavanagudi'],
  ['SHIPPED',    'In transit',         'Parcel sorted at the hub',         'Richmond Town'],
  ['SHIPPED',    'Out for delivery',   'Parcel left the delivery hub',     'Bengaluru'],
  ['DELIVERED',  'Delivered',          'Sample delivery completed',        'Bengaluru'],
];
const validId = n => Number.isSafeInteger(n) && n > 0 && n <= 2147483647;
const iso = t => new Date(t).toISOString();
const ist = t => iso(t + 330 * 60000).slice(0, 19).replace('T', ' ') + ' IST';

function validSession(s, now) {
  return s && s.v === 1 && validId(s.customer) && validId(s.admin) && s.customer !== s.admin &&
    Number.isSafeInteger(s.since) && s.since <= now && now < s.since + TTL &&
    Number.isInteger(s.first) && s.first >= 0 && s.first < STEPS.length &&
    Number.isSafeInteger(s.changed) && s.changed >= s.since && s.changed <= now &&
    Array.isArray(s.times) && s.times.length === s.first+1 && s.times[0] === s.since &&
    s.times.every((v,i) => Number.isSafeInteger(v) && v >= s.since && v <= s.changed &&
      (!i || v >= s.times[i-1]));
}
function decodeSession(raw, now) {
  const data = JSON.parse(raw);
  return validSession(data, now) ? data : null;
}
function progression(s, now) {
  const index = Math.min(STEPS.length - 1, s.first + Math.floor((now - s.changed) / EVERY));
  const times = [...s.times];
  for (let i = s.first + 1; i <= index; i++) times.push(s.changed + (i-s.first)*EVERY);
  return {index, times};
}
function sample(s, isAdmin, now) {
  const {index, times} = progression(s, now);
  const [status, stage] = STEPS[index];
  const scans = times.slice(1).map((t,i) => ({
    activity: 'TEST · ' + STEPS[i+1][2], location: STEPS[i+1][3], date: ist(t),
  })).reverse();
  return {
    id: ID, userId: s.customer, preview: true, status, paymentMethod: 'COD', paymentStatus: 'COD',
    createdAt: iso(s.since), updatedAt: iso(times[index]), total: '225.00',
    items: [{productId:18, sku:'SGV-PREVIEW', name:'TEST ONLY · Steel bowls · ' + stage, quantity:1, unitPrice:225}],
    contact:'TEST ONLY', shippingAddress:'SIMULATED DELIVERY · Bengaluru · Do not dispatch',
    shipmentStatus:'TEST · ' + stage, awb:index ? 'TEST-SGV-'+ID : null,
    courier:index ? 'Simulated courier' : null, checkedAt:iso(now), scans,
    pickupAt:index >= 2 ? ist(times[2]) : null, eta:index && index < 6 ? ist(now).slice(0,10) : null,
    ...(isAdmin ? {
      hasDeliveryDetails:true, channelOrderId:'TEST-ONLY-'+ID, shippingOrderId:'TEST-ORDER',
      shipmentId:'TEST-SHIPMENT', pickupReference:index >= 2 ? 'TEST-PICKUP' : null,
      dimensions:{length:5, breadth:5, height:5, weight:1},
    } : {}),
  };
}

// Only this server-side file controls playback. There is no HTTP start or admin bypass.
// Existing signed-in users must pass the app's own authentication and role check.
function mount(router, auth) {
  if (typeof auth !== 'function') throw Error('SGV authentication middleware is missing.');
  router.use(async function deliveryPreview(req, res, next) {
    const route = req.path.replace(/\/+$/, '').toLowerCase();
    const match = /^\/(admin\/shoporders|shop\/orders)(?:\/(.*))?$/.exec(route);
    if (!match || req.method === 'OPTIONS') return next();
    const isAdmin = match[1] === 'admin/shoporders';
    const suffix = match[2] || '';
    const reserved = suffix.split('/')[0] === String(ID);
    const fallback = () => reserved
      ? res.status(404).set('Cache-Control','private, no-store').json({message:'Preview unavailable.'})
      : next();
    let s;
    try {
      const raw = await fs.promises.readFile(SESSION,'utf8');
      s = decodeSession(raw, Date.now());
    } catch { return fallback(); }
    if (!s) return fallback();
    try {
      await auth(req, res, err => {
        if (err) return next(err);
        const u = req.user;
        const selected = u?.isActive === true && (isAdmin
          ? u.id === s.admin && ['SUPER_ADMIN','STORE_ADMIN'].includes(u.role)
          : u.id === s.customer && u.role === 'CUSTOMER');
        if (!selected || !validSession(s,Date.now())) return fallback();
        res.set('Cache-Control','private, no-store').vary('Authorization');
        const list = isAdmin ? suffix === '' : suffix === 'my';
        const detail = suffix === String(ID) || suffix === ID+'/tracking';
        if (!['GET','HEAD'].includes(req.method) || (!list && !detail))
          return res.status(409).json({message:'Preview is read-only. Stop the server preview before using live shop orders.'});
        const order = sample(s, isAdmin, Date.now());
        return res.json(list ? [order] : order);
      });
    } catch (err) { return next(err); }
  });
}

function fail(message) { throw Object.assign(new Error(message), {safe:true}); }
const source = name => fs.readFileSync(path.join(ROOT, name),'utf8');
const exists = name => fs.existsSync(path.join(ROOT, name));
function layout() {
  if (path.basename(__filename) !== SCRIPT || !exists('src/routes/index.js') || !exists('src/routes/sgv.js') ||
      !exists('package.json') || !exists('src/middleware/auth.js') || !exists('src/lib/prisma.js'))
    fail('Place '+SCRIPT+' in the backend directory beside package.json and src. Keep the original filename.');
  const index = source('src/routes/index.js');
  const sgv = source('src/routes/sgv.js');
  const tracking = exists('src/services/tracking.js') ? source('src/services/tracking.js') : '';
  const shop = exists('src/routes/shop.js') ? source('src/routes/shop.js') : '';
  const shipping = !!(sgv.includes("require('./shop')") && shop.includes("'/shipping/events'") &&
    shop.includes("'/admin/shopOrders/:id/shipping/:action'") && tracking.includes("awb === '123456'") &&
    tracking.includes('SHIPROCKET_WEBHOOK_TOKEN') && exists('src/services/shiprocket.js'));
  const legacy = sgv.includes("'/shop/orders/my'") && sgv.includes("shopOrders: 'sgvShopOrder'");
  const ok = index.split(ANCHOR).length === 2 && index.includes("const { auth, allow } = require('../middleware/auth');") &&
    index.includes("const router = require('express').Router();") && (shipping || legacy) &&
    source('src/middleware/auth.js').includes('req.user = publicUser(user)') &&
    source('src/lib/authTokens.js').includes('isActive') &&
    !index.slice(0,index.indexOf(ANCHOR)).includes('shopOrders');
  const installed = index.includes(HOOK);
  const eol = index.includes('\r\n') ? '\r\n' : '\n';
  return {ok, shipping, legacy, installed, index, eol};
}
function session(now = Date.now()) {
  try { return decodeSession(fs.readFileSync(SESSION,'utf8'), now); }
  catch (err) {
    if (err.code === 'ENOENT') return null;
    fail('Could not read preview state. Verify the PM2 user and run stop before trying again.');
  }
}
function writeSession(s) {
  const tmp = SESSION+'.'+randomUUID();
  try {
    fs.writeFileSync(tmp,JSON.stringify(s),{flag:'wx',mode:0o600});
    fs.renameSync(tmp,SESSION);
  } finally { fs.rmSync(tmp, {force:true}); }
}
function stop() {
  fs.rmSync(SESSION, {force:true});
  console.log('Preview stopped. Refresh both order lists. Their normal live behavior resumes.');
}
function report(s,now=Date.now()) {
  if (!s) return console.log('Preview inactive.');
  const row = sample(s, true, now);
  console.log('Test #'+ID+' · '+row.shipmentStatus+' · '+row.status+' · '+row.scans.length+' scans');
  console.log('Customer '+s.customer+' and admin '+s.admin+' only. Ends at '+ist(s.since+TTL)+'.');
}
function changeRouter(info,install) {
  if (info.installed === install) return console.log(install ? 'Hook already installed on disk.' : 'Hook already absent.');
  if (install && (!info.ok || info.index.includes(SCRIPT))) fail('Unrecognised router. No change made. Use the current deployed source for review.');
  const before = info.index, line = HOOK + info.eol;
  if (!install && before.split(line).length !== 2) fail('The hook line changed. Review the route manually.');
  const after = install ? before.replace(ANCHOR,line+ANCHOR) : before.replace(line,'');
  const st = fs.lstatSync(INDEX);
  if (!st.isFile() || st.nlink !== 1 || (process.getuid && process.getuid() !== st.uid))
    fail('Use the owner of the regular src/routes/index.js file. No change made.');
  const tmp = INDEX+'.'+randomUUID()+'.js';
  const backup = INDEX+'.before-sgv-'+(install?'install-':'remove-')+Date.now()+'.bak';
  try {
    fs.writeFileSync(tmp,after,{flag:'wx',mode:st.mode & 0o777});
    if (spawnSync(process.execPath,['--check',tmp],{stdio:'ignore'}).status !== 0)
      fail('The modified router did not pass the Node syntax check. No change made.');
    if (fs.readFileSync(INDEX,'utf8') !== before) fail('Router changed during preparation. No change made.');
    fs.copyFileSync(INDEX,backup,fs.constants.COPYFILE_EXCL);
    fs.chmodSync(tmp,st.mode & 0o777);
    if (process.getuid && process.getuid() === 0) fs.chownSync(tmp,st.uid,st.gid);
    fs.renameSync(tmp,INDEX);
  } finally { fs.rmSync(tmp,{force:true}); }
  console.log('Backup '+backup+'\nPreview hook '+(install?'installed':'removed')+' on disk. Reload the API and check health.');
}

function loadEnv() {
  process.chdir(ROOT);
  require('dotenv').config({path:path.join(ROOT,'.env'),quiet:true});
}
async function validateAccounts(customer,admin) {
  if (!validId(customer) || !validId(admin) || customer === admin) fail('Use distinct positive customer and admin user IDs.');
  loadEnv();
  const db = require('./src/lib/prisma');
  try {
    const rows = await db.user.findMany({where:{id:{in:[customer,admin]}},select:{id:true,role:true,isActive:true}});
    if (!rows.some(u=>u.id===customer&&u.role==='CUSTOMER'&&u.isActive))
      fail('The selected ID must be an active CUSTOMER account you control.');
    if (!rows.some(u=>u.id===admin&&['STORE_ADMIN','SUPER_ADMIN'].includes(u.role)&&u.isActive))
      fail('The second ID must be an active STORE_ADMIN or SUPER_ADMIN account you control.');
  } finally { await db.$disconnect(); }
}
async function start(args) {
  if (session()) fail('A preview is already active. Use status, next or stop.');
  if (!args.length && process.stdin.isTTY) {
    const rl = require('node:readline/promises').createInterface({input:process.stdin,output:process.stdout});
    try {
      args = [await rl.question('Test customer user ID (not an order ID): '),
              await rl.question('Test admin user ID: ')];
    } finally { rl.close(); }
  }
  if (args.length!==2 || !args.every(a=>/^[1-9]\d{0,9}$/.test(a))) fail('Run start with the customer user ID followed by the admin user ID.');
  const [customer,admin] = args.map(Number);
  await validateAccounts(customer,admin);
  const now=Date.now();
  const s={v:1,customer,admin,since:now,changed:now,first:0,times:[now]};
  writeSession(s);
  report(s,now);
  console.log('Open My orders and Commerce > Shop orders. Look only for #'+ID+'. A step advances every 75 seconds. Use next to skip ahead.');
}
function nextStep() {
  const now=Date.now(), s=session(now);
  if (!s) fail('No preview active. Start one first.');
  const {index,times}=progression(s,now);
  if(index<STEPS.length-1) {
    s.first=index+1; s.times=[...times,now]; s.changed=now;
    writeSession(s);
  }
  report(s,now);
}

async function inspectOrder(info, arg) {
  if (!/^[1-9]\d{0,9}$/.test(arg) || !validId(+arg)) fail('Use a valid order number.');
  loadEnv();
  const db = require('./src/lib/prisma');
  try {
    const order = await db.sgvShopOrder.findUnique({where:{id:+arg},select:{id:true,status:true}});
    if (!order) fail('Order was not found in this environment.');
    console.log('Saved order #'+order.id+' · '+order.status);
    if (!info.shipping || !db.sgvCommerce) return;
    const c = await db.sgvCommerce.findUnique({where:{orderId:order.id},select:{
      shipmentId:true,awb:true,courier:true,shipmentStatus:true,scans:true,checkedAt:true,
    }});
    console.log(JSON.stringify({hasShipment:!!c?.shipmentId,hasAWB:!!c?.awb,hasCourier:!!c?.courier,
      shipmentStatus:c?.shipmentStatus||null,scans:Array.isArray(c?.scans)?c.scans.length:0,
      checkedAt:c?.checkedAt||null}));
    if (!c?.awb) console.log('No AWB is saved. There are no live AWB scans to fetch yet.');
  } finally { await db.$disconnect(); }
}

// Optional diagnostic. No changes to webhook settings. No real order number is used.
// https://apidocs.shiprocket.in/api/v1/ops/sendTestWebhook/
async function webhookCheck(info) {
  if (!info.shipping) fail('Shipping route or dummy AWB guard not recognised. No webhook sent.');
  loadEnv();
  const key = process.env.SHIPROCKET_WEBHOOK_TOKEN;
  if (!key || key.length>1024 || /[\x00-\x1F\x7F"'\x60\\]/.test(key))
    fail('Check SHIPROCKET_WEBHOOK_TOKEN in the server environment. Do not print it.');
  if (process.env.SHIPROCKET_ENABLED!=='true' || !process.env.SHIPROCKET_EMAIL || !process.env.SHIPROCKET_PASSWORD)
    fail('The existing Shiprocket API configuration is unavailable to this shell. No change made.');
  // Refuse a redirect, an SPA fallback, or an endpoint open without the tracking token.
  const probe = async signed => {
    const r=await fetch(CALLBACK,{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
      headers:{'Content-Type':'application/json',...(signed?{'x-api-key':key}:{})},
      body:JSON.stringify({awb:'123456',shipment_status_id:7})});
    const body=await r.json().catch(()=>null);
    if (!signed && (r.status!==401 || body?.message!=='Invalid tracking token'))
      fail('Expected the SGV token check to return 401 at /delivery-events. Got HTTP '+r.status+'. Verify the Nginx mapping first.');
    if (signed && (r.status!==200 || body?.received!==true))
      fail('The authenticated dummy delivery did not get the expected acknowledgement. HTTP '+r.status+'. Check x-api-key forwarding.');
  };
  await probe(false);
  await probe(true);
  console.log('The deployed callback rejected an unsigned sample and acknowledged the authenticated dummy AWB.');
  const provider=require('./src/services/shiprocket');
  const data=await provider.call('/settings/webhook/test',{url:CALLBACK,key});
  if (data?.status!==true) fail('Shiprocket did not confirm the test. HTTP 200 alone is insufficient. Check URL, permissions and response time.');
  console.log('Shiprocket confirmed its dummy test. Webhook settings were not saved or changed. No order should move.');
}

function help() {
  console.log(`Sri G Vedic deployed delivery check · Node.js 20+ · run from the backend root
Use the PM2 service account with the same backend configuration. Do not share .env, codes or tokens.

No router changes or process reload needed
  node sgv-deployed-test.cjs check       Check the backend files on disk
  node sgv-deployed-test.cjs check 21    Also read saved order facts without refreshing Shiprocket
  node sgv-deployed-test.cjs webhook     Optional live dummy test, only for the shipping integration
The webhook command first checks the fixed HTTPS /delivery-events endpoint on server.astropandith.com
with an unsigned and a signed dummy AWB 123456. It uses the existing backend API credentials to ask
Shiprocket to send one test to that same URL. It sends the webhook token to your endpoint and to
Shiprocket over HTTPS, prints no secrets and does not save webhook settings or update order 21.
Only use it if you control that domain. The expected Nginx mapping is /delivery-events to
http://127.0.0.1:4000/api/v1/shipping/events with x-api-key forwarded.

Optional isolated preview on your deployed Android and dashboard
  1. Use a single server with a shared backend directory and two accounts you control.
     Run check first. Review changes on staging if available. Use a deployment window for PM2.
  2. node sgv-deployed-test.cjs install
     Adds one line in src/routes/index.js and backs it up. It does not change .env or the database.
     pm2 reload srigvedic-backend
     curl -fsS https://server.astropandith.com/srigvedicapi/api/v1/health
     Confirm the running service is healthy. If it fails, run remove and reload to roll back.
  3. node sgv-deployed-test.cjs start
     Enter the CUSTOMER user ID, then a STORE_ADMIN or SUPER_ADMIN user ID. Use IDs from your
     Users screen, never phone numbers or order IDs. The CLI checks roles with a read-only query.
     Use dedicated test accounts. During a run their respective shop order lists show only the
     sample and their matching order actions are read-only. Other modules, users and the real
     webhook remain live. Never place a new order or use live shipping buttons for this test.
  4. Refresh Commerce > Shop orders in the deployed dashboard. Open the eye icon on #9000009021.
     On Android sign in as the chosen customer. Open Profile > My orders and pull down, then tap
     the same TEST order. If it does not appear on both screens, stop. Do not use a real order.
     Shipment stages change every 75 seconds and finish after about 7.5 minutes.
     In the shipping build the open admin modal refreshes every 30 seconds and the active phone
     screen every 60 seconds. Use Refresh tracking or pull down for an immediate read.
     Older builds only show the basic order status and sample item text after manual refresh.
     This checks display, API access and refresh behavior. It does not test real courier movement,
     stock, payments, push notifications or webhook-to-database updates.
  5. node sgv-deployed-test.cjs next     Advance a stage immediately, then refresh both screens
     node sgv-deployed-test.cjs status   Show current stage and expiration
     node sgv-deployed-test.cjs stop     End preview and restore normal order lists
     Close the test order and refresh both apps. After 20 minutes normal live behavior resumes
     automatically. Stop also removes the local session file. The hook stays until removed.
  6. node sgv-deployed-test.cjs remove   Stop and remove only the inserted line
     pm2 reload srigvedic-backend
     curl -fsS https://server.astropandith.com/srigvedicapi/api/v1/health
     Keep this file in place until removal and reload have succeeded. Inspect the backup if needed.
`);
}
async function main(argv) {
  const [cmd,...args] = argv;
  if (!cmd || cmd==='help' || cmd==='--help') return help();
  if (Number(process.versions.node.split('.')[0]) < 20) fail('Use Node.js 20 or newer.');
  const info=layout();
  if(cmd==='check') {
    console.log(info.shipping?'Shiprocket integration found.':info.legacy?'Manual COD backend found. Courier webhook is unavailable.':'Unknown backend version.');
    console.log('Router layout '+(info.ok?'recognised':'not recognised')+'. Preview hook '+(info.installed?'present':'absent')+' on disk.');
    report(session());
    if(!info.ok) fail('Stop here. Check the deployed source version before installing.');
    if(args.length) await inspectOrder(info,args[0]);
  } else if(cmd==='webhook') await webhookCheck(info);
  else if(cmd==='stop') stop();
  else if(cmd==='status') report(session());
  else if(cmd==='install') changeRouter(info,true);
  else if(cmd==='remove') {stop(); changeRouter(info,false);}
  else if(cmd==='start' || cmd==='next') {
    if (!info.ok || !info.installed) fail('Run check, install the hook and reload the API before starting.');
    if (cmd==='start') await start(args);
    else nextStep();
  } else fail('Unknown command. Run help to see the options.');
}
module.exports = {mount};
if(require.main===module) main(process.argv.slice(2)).catch(err=>{
  console.error(err.safe ? err.message : 'Could not complete the check. Verify the active backend, file access, database and network. No credentials were printed.');
  process.exitCode=1;
});
