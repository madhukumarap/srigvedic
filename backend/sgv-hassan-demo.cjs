'use strict';
/*
 * Sri G Vedic | Hassan to Doorvaninagar | delivery simulation
 * Upload this file as sgv-hassan-demo.cjs next to sgv-deployed-test.cjs.
 * Run "node sgv-hassan-demo.cjs help" before upgrading. Keeps the existing
 * preview route, two-account access and the v1 session until you start route.
 * Playback uses simulated data only. No post to Shiprocket during playback.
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
const LEGACY_STEPS = [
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
    Number.isInteger(s.first) && s.first >= 0 && s.first < LEGACY_STEPS.length &&
    Number.isSafeInteger(s.changed) && s.changed >= s.since && s.changed <= now &&
    Array.isArray(s.times) && s.times.length === s.first+1 && s.times[0] === s.since &&
    s.times.every((v,i) => Number.isSafeInteger(v) && v >= s.since && v <= s.changed &&
      (!i || v >= s.times[i-1]));
}
// Synthetic route for this preview only. Towns and Indian PINs are sample postal
// areas. They do not identify a courier's building, vehicle or actual routing.
// PIN source: https://www.indiapost.gov.in/Financial/DOP_PDFFiles/PostOfficesOnline.pdf
const STOPS = [
  ['Hassan', '573201'],
  ['Channarayapatna', '573116'],
  ['Hirisave', '573124'],
  ['Yediyur', '572142'],
  ['Kunigal', '572130'],
  ['Nelamangala', '562123'],
  ['Peenya, Bengaluru', '560058'],
  ['Hebbal (H.A. Farm), Bengaluru', '560024'],
  ['Kalyan Nagar, Bengaluru', '560043'],
  ['Doorvaninagar, Bengaluru', '560016'],
].map(([name,pincode]) => ({name, pincode}));
const label = i => STOPS[i].name+' '+STOPS[i].pincode;
const END = STOPS.length-1;
const STEPS = [];
function add(code, kind, title, activity, at, from=at, to=at) {
  STEPS.push({code, kind, title, activity, at, from, to});
}
add(null,'created','Order created','Test order created',0);
add(1,'awb','AWB assigned','Tracking number assigned',0);
add(3,'scheduled','Pickup scheduled','Pickup scheduled at the seller',0);
add(42,'collected','Picked up','Collected from the seller',0);
add(18,'arrived','In transit','Arrived at the origin sorting centre',0);
add(18,'sorted','In transit','Sorted for dispatch towards '+label(1),0,0,1);
for (let i=0; i<END; i++) {
  add(18,'departed','In transit','Departed for '+label(i+1),i,i,i+1);
  add(18,'arrived','In transit','Arrived from '+label(i),i+1,i,i+1);
  if (STOPS[i+1].pincode==='560058')
    add(18,'sorted','In transit','Sorted for the Bengaluru delivery network',i+1,i+1,i+2);
}
add(18,'sorted','At delivery centre','Sorted for the local delivery route',END);
add(17,'out','Out for delivery','Handed to the local delivery agent',END);
add(7,'delivered','Delivered','Delivered to the test recipient',END);
const LAST=STEPS.length-1;

function decodeSession(raw, now) {
  const data = JSON.parse(raw);
  if(data?.v===1) return validSession(data,now) ? data : null;
  if(data?.v!==2 || data.route!=='HASSAN-BLR-1' ||
     !Number.isInteger(data.seconds) || data.seconds<3 || data.seconds>120 ||
     typeof data.playing!=='boolean' || !validId(data.customer) || !validId(data.admin) ||
     data.customer===data.admin || !Number.isSafeInteger(data.since) || data.since>now ||
     data.since+TTL<=now || !Number.isSafeInteger(data.changed) ||
     data.changed<data.since || data.changed>now || !Array.isArray(data.times) ||
     data.times.length<1 || data.times.length>STEPS.length || data.times[0]!==data.since ||
     !data.times.every((v,i)=>Number.isSafeInteger(v) && v>=data.since && v<=data.changed &&
        (!i || v>=data.times[i-1]))) return null;
  return data;
}
function stillValid(s,now) {
  return s.v===1 ? validSession(s,now) : now>=s.since && now<s.since+TTL;
}
// Calculate playback on read. No job, cron, database update, or network access.
function journey(s,now) {
  const times=[...s.times];
  const ms=s.seconds*1000;
  const addCount=s.playing? Math.max(0,Math.floor((now-s.changed)/ms)):0;
  for(let j=1;j<=addCount && times.length<STEPS.length;j++) times.push(s.changed+j*ms);
  return {times,index:times.length-1};
}
function rowAt(i,time) {
  const e=STEPS[i];
  return {sequence:i, event:e.kind, shipmentCode:e.code,
    date:ist(time), at:iso(time), activity:'TEST · '+e.activity,
    location:label(e.at), pincode:STOPS[e.at].pincode,
    from:label(e.from),to:label(e.to),
    fromPincode:STOPS[e.from].pincode,toPincode:STOPS[e.to].pincode};
}
function sample(s,isAdmin,now) {
  if(s.v===1) return legacySample(s,isAdmin,now);
  const {times,index}=journey(s,now);
  const e=STEPS[index];
  const here=STOPS[e.at], next=STOPS[e.at+1]||null, prev=STOPS[e.at-1]||null;
  const status=index<3?'PROCESSING':index<LAST?'SHIPPED':'DELIVERED';
  const scans=times.slice(1).map((t,j)=>rowAt(j+1,t)).reverse();
  const place=label(e.at);
  let detail=e.title+' · '+place;
  if(e.kind==='departed') detail='Left '+place+' → '+label(e.to);
  if(e.kind==='arrived') detail='Reached '+place+(e.from!==e.at?' from '+label(e.from):'');
  if(e.kind==='sorted') detail='Sorted at '+place;
  if(e.code===18) detail=(index===LAST-2?'Delivery centre':'In transit')+' · '+detail;
  const eta=index>0 && index<LAST ? ist(s.since+TTL).slice(0,10) : null;
  return {
    preview:true, previewRoute:s.route, id:ID,userId:s.customer, status,
    paymentMethod:'COD',paymentStatus:'COD',total:'225.00',createdAt:iso(s.since),
    updatedAt:iso(times[index]),checkedAt:iso(now),
    items:[{productId:18,sku:'SGV-PREVIEW',name:'TEST ONLY · Steel bowls · '+detail,quantity:1,unitPrice:225}],
    shippingAddress:'TEST · Hassan 573201 → Doorvaninagar, Bengaluru 560016 · No dispatch',contact:'TEST ONLY',
    shipmentStatus:'TEST · '+detail,shipmentCode:e.code,
    awb:index?'TEST-SGV-'+ID:null,courier:index?'Simulated courier':null,eta,
    pickupAt:times[2]!=null ? ist(times[2]) : null,
    pickedUpAt:times[3]!=null ? ist(times[3]) : null,
    deliveredAt:times[LAST]!=null ? ist(times[LAST]) : null,
    scans,canRequestPickup:false,
    routeProgress:{origin:STOPS[0],destination:STOPS[END],lastScan:here,previousStop:prev,nextStop:next,
      stop:e.at+1,stops:STOPS.length,scan:index,scanCount:LAST,action:e.kind,
      from:STOPS[e.from],to:STOPS[e.to],moving:e.kind==='departed'||e.kind==='out',
      auto:s.playing && index<LAST,secondsPerStep:s.seconds,expiresAt:iso(s.since+TTL)},
    ...(isAdmin?{
      hasDeliveryDetails:true,channelOrderId:'TEST-ONLY-'+ID,shippingOrderId:'TEST-ORDER',
      shipmentId:'TEST-SHIPMENT',pickupReference:index>=2?'TEST-PICKUP':null,
      dimensions:{length:5,breadth:5,height:5,weight:1},
    }:{}),
  };
}

function progression(s, now) {
  const index = Math.min(LEGACY_STEPS.length - 1, s.first + Math.floor((now - s.changed) / EVERY));
  const times = [...s.times];
  for (let i = s.first + 1; i <= index; i++) times.push(s.changed + (i-s.first)*EVERY);
  return {index, times};
}
function legacySample(s, isAdmin, now) {
  const {index, times} = progression(s, now);
  const [status, stage] = LEGACY_STEPS[index];
  const scans = times.slice(1).map((t,i) => ({
    activity: 'TEST · ' + LEGACY_STEPS[i+1][2], location: LEGACY_STEPS[i+1][3], date: ist(t),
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
        if (!selected || !stillValid(s,Date.now())) return fallback();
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
function legacyReport(s,now=Date.now()) {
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
function showRoute() {
  console.log('TEST #'+ID+' · '+STOPS.length+' postal areas · '+LAST+' scans');
  STOPS.forEach((p,i)=>{
    const numbers=STEPS.map((e,k)=>e.at===i&&k>0?k:null).filter(Boolean);
    console.log(String(i+1).padStart(2)+'  '+p.pincode+'  '+p.name+'  (scans '+numbers[0]+'–'+numbers.at(-1)+')');
  });
}
function report(s,now=Date.now()) {
  if(!s || s.v===1) return legacyReport(s,now);
  const row=sample(s,true,now);
  const p=row.routeProgress;
  console.log('TEST #'+ID+'  '+row.status+'  '+row.shipmentStatus);
  console.log('Scan '+p.scan+'/'+LAST+' · '+(p.auto?'auto every '+s.seconds+'s':p.scan===LAST?'complete':'paused')+
    ' · customer '+s.customer+' and admin '+s.admin+' · expires '+ist(s.since+TTL));
  if(row.scans[0]) console.log(row.scans[0].date+'  '+row.scans[0].activity+'  ·  '+row.scans[0].location);
  if(p.scan<LAST) {
    const n=STEPS[p.scan+1];
    console.log('Next scan · '+n.activity+' · '+label(n.at));
  }
}
async function begin(args,atAwb) {
  const old=session();
  if(old && !atAwb) fail('A preview is running. To restart from the AWB use route with the same two IDs.');
  if(!args.length && process.stdin.isTTY){
    const rl=require('node:readline/promises').createInterface({input:process.stdin,output:process.stdout});
    try {
      args=[await rl.question('Test customer user ID: '),await rl.question('Test admin user ID: ')];
    } finally { rl.close(); }
  }
  if(args.length!==2 || !args.every(n=>/^[1-9]\d{0,9}$/.test(n))) fail('Supply the customer ID and admin ID.');
  const [customer,admin]=args.map(Number);
  if(old && (old.customer!==customer || old.admin!==admin))
    fail('A different pair of users is testing. Stop their preview before changing IDs.');
  await validateAccounts(customer,admin);
  const now=Date.now();
  const s={v:2,route:'HASSAN-BLR-1',customer,admin,since:now,changed:now,playing:!atAwb,
    seconds:15,times:atAwb?[now,now]:[now]};
  writeSession(s);
  report(s,now);
  console.log('Refresh both apps. Only use #'+ID+'. Control this simulation from the CLI, never with real shipping buttons.');
}
function control(cmd,args) {
  const now=Date.now(),s=session(now);
  if(!s) fail('No preview active. Run node '+SCRIPT+' route CUSTOMER_ID ADMIN_ID.');
  if(s.v===1) {
    if(cmd==='next') return legacyNextStep();
    fail('The old session is active. Run route with the same two IDs to switch it to Hassan.');
  }
  const {times,index}=journey(s,now);
  if(cmd==='history') {
    for(let k=1;k<=index;k++) {
      const scan=rowAt(k,times[k]);
      console.log(String(k).padStart(2)+'  '+scan.date+'  '+scan.location+'  ·  '+scan.activity);
    }
    return report(s,now);
  }
  let target=index;
  s.playing=false;
  if(cmd==='play') {
    const n=args[0]===undefined?s.seconds:Number(args[0]);
    if(!Number.isInteger(n) || n<3 || n>120) fail('Choose 3 to 120 seconds per scan.');
    if(index===LAST) return report(s,now);
    const left=s.since+TTL-now;
    if(n*1000*(LAST-index)>=left)
      fail('The 20 minute preview would end before delivery. Pick a shorter interval or restart the route.');
    s.playing=true;
    s.seconds=n;
  } else if(cmd==='next') {
    target=Math.min(LAST,index+1);
  } else if(cmd==='pickup' || cmd==='picked') {
    const goal=cmd==='pickup'?2:3;
    if(index>=goal) return report(s,now);
    target=goal;
  } else if(cmd==='pin') {
    const place=STOPS.findIndex(p=>p.pincode===args[0]);
    if(place<0) fail('This PIN is not on the demo route. Run stops to see the available PINs.');
    target=STEPS.findIndex(e=>e.at===place && e.kind==='arrived');
    if(target<index) fail('Already beyond this checkpoint. Use history or restart the route to replay.');
  } else if(cmd!=='pause') fail('Unsupported route action.');
  const previous=times[index];
  for(let k=index+1;k<=target;k++)
    times.push(previous+Math.floor((now-previous)*(k-index)/(target-index)));
  s.times=times;
  s.changed=now;
  writeSession(s);
  report(s,now);
}

// Upgrade only the known previous demo helper. Never edit the application router
// during upgrade, start a shipping operation, or restart a production process.
function upgrade() {
  const originalHash='98a559ac8f22988297ce5999575b1add757a0c62cf5f15207126514776962405';
  const hash=raw=>require('node:crypto').createHash('sha256').update(
    raw.toString('utf8').replace(/^\uFEFF/,'').replace(/\r\n/g,'\n')).digest('hex');
  const roots=[ROOT,path.join(ROOT,'backend')].filter(d=>fs.existsSync(path.join(d,'src/routes/index.js')) &&
    fs.existsSync(path.join(d,SCRIPT)) && fs.existsSync(path.join(d,'package.json')));
  if(roots.length!==1) fail('Put this file beside backend/sgv-deployed-test.cjs. Keep the existing helper in place.');
  const dir=roots[0],target=path.join(dir,SCRIPT);
  const router=fs.readFileSync(path.join(dir,'src/routes/index.js'),'utf8');
  if(router.split(HOOK).length!==2) fail('Expected the original installed demo hook. Nothing changed.');
  const st=fs.lstatSync(target);
  if(!st.isFile() || st.nlink!==1 || (process.getuid && process.getuid()!==st.uid))
    fail('Use the owner of the original regular helper file.');
  const src=fs.readFileSync(__filename), prior=fs.readFileSync(target);
  if(hash(src)===hash(prior)) return console.log('Hassan route helper is already installed. Reload PM2 if needed.');
  if(hash(prior)!==originalHash) fail('Existing helper differs from the original. Kept it unchanged. Check the version.');
  const backup=target+'.before-hassan-'+Date.now()+'.bak';
  const tmp=target+'.upgrade-'+randomUUID()+'.cjs';
  try {
    fs.writeFileSync(tmp,src,{flag:'wx',mode:st.mode & 0o777});
    if(spawnSync(process.execPath,['--check',tmp],{stdio:'ignore'}).status!==0)
      fail('Syntax check failed. Nothing changed.');
    if(!prior.equals(fs.readFileSync(target))) fail('The helper changed during upgrade. Nothing written.');
    fs.copyFileSync(target,backup,fs.constants.COPYFILE_EXCL);
    fs.chmodSync(tmp,st.mode & 0o777);
    if(process.getuid && process.getuid()===0) fs.chownSync(tmp,st.uid,st.gid);
    fs.renameSync(tmp,target);
  } finally { fs.rmSync(tmp,{force:true}); }
  console.log('Upgraded '+target+'\nBackup '+backup+'\nReload the API once. Then run the route command in the backend directory.');
}

function legacyNextStep() {
  const now=Date.now(), s=session(now);
  if (!s) fail('No preview active. Start one first.');
  const {index,times}=progression(s,now);
  if(index<LEGACY_STEPS.length-1) {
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
  console.log(`Sri G Vedic | Hassan → Bengaluru | TEST order #9000009021
Updated server helper for the existing authenticated preview. Use Node 20+.
Upload sgv-hassan-demo.cjs to the backend directory next to the previous helper.
  node sgv-hassan-demo.cjs upgrade
  pm2 reload srigvedic-backend
  curl -fsS https://server.astropandith.com/srigvedicapi/api/v1/health
Verify health. The earlier preview hook must already be installed. No install command needed.

Run the commands below from the same backend folder. Use accounts you control.
  node sgv-deployed-test.cjs route CUSTOMER_ID ADMIN_ID
      Start or reset at AWB assigned in Hassan, paused. Existing matching preview is replaced.
  node sgv-deployed-test.cjs pickup     Schedule simulated pickup
  node sgv-deployed-test.cjs picked     Confirm simulated collection
  node sgv-deployed-test.cjs next       Advance one scan and pause
  node sgv-deployed-test.cjs play 15    Run automatically at 15 seconds per scan
  node sgv-deployed-test.cjs pause      Freeze at the current scan
  node sgv-deployed-test.cjs stops      List PINs in travel order
  node sgv-deployed-test.cjs pin 572130 Jump forward to arrival in Kunigal, keeping all earlier scans
  node sgv-deployed-test.cjs status     Current position and next scan
  node sgv-deployed-test.cjs history    Chronological scan log in IST
  node sgv-deployed-test.cjs stop       Return both accounts to their normal live orders
  node sgv-deployed-test.cjs remove     Stop and remove the temporary route hook, then reload PM2

Open Commerce > Shop orders and Android > Profile > My orders. Refresh and open #9000009021.
Only use Refresh tracking and pull-to-refresh. All shipping writes to this preview are refused.
The two account views are read-only during the 20-minute preview. Other accounts operate normally.
The apps poll periodically and may display several new scans together. Use next then refresh to
inspect each scan. The journey uses a compressed clock. Locations are examples, not live GPS.
Automatic playback is computed on read, so the terminal can close. There is no shipping worker.
No real booking, customer shipment, stock or payment is changed. The real order is independent.
Do not send fake events for a real AWB. Do not share tokens, .env, addresses or label links.
If you need to revert the upgrade, stop the preview, restore the printed backup to the original
sgv-deployed-test.cjs path and reload PM2. Do not delete the module while its hook is installed.
Previous helper diagnostics check and webhook are separate from playback. The optional webhook
command contacts the production callback and Shiprocket with their dummy AWB. It is unnecessary
for this preview.\n`);
}

async function main(argv) {
  const [cmd,...args] = argv;
  if (!cmd || cmd==='help' || cmd==='--help') return help();
  if (Number(process.versions.node.split('.')[0]) < 20) fail('Use Node.js 20 or newer.');
  if(cmd==='upgrade') return upgrade();
  if(cmd==='stops') return showRoute();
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
  else if(['start','route','next','pickup','picked','play','pause','pin','history'].includes(cmd)) {
    if (!info.ok || !info.installed) fail('Run check, install the hook and reload the API before starting.');
    if (cmd==='route' || cmd==='start') await begin(args,cmd==='route');
    else control(cmd,args);
  } else fail('Unknown command. Run help to see the options.');
}
module.exports = {mount};
if(require.main===module) main(process.argv.slice(2)).catch(err=>{
  console.error(err.safe ? err.message : 'Could not complete the check. Verify the active backend, file access, database and network. No credentials were printed.');
  process.exitCode=1;
});
