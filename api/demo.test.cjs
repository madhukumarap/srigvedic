'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {setTimeout:delay}=require('node:timers/promises');
const {start,dashboard}=require('./server.cjs');
const checkout={shippingAddress:'1 Demo Lane, Bengaluru 560016',items:[{productId:18,quantity:1}]};
async function connect(t,interval=40){
  const api=await start({host:'127.0.0.1',port:0,interval});
  t.after(()=>api.stop());
  const base='http://127.0.0.1:'+api.port+'/api/v1';
  const store={origin:dashboard,authorization:'Bearer scoped-local-store'};
  async function call(path,headers={},body,status=200){
    const response=await fetch(base+path,{method:body?'POST':'GET',
      headers:{...headers,...(body?{'content-type':'application/json'}:{})},
      body:body?JSON.stringify(body):undefined});
    assert.equal(response.headers.get('x-sgv-test'),'apps-v1');
    const value=await response.json();
    assert.equal(response.status,status,path+' '+JSON.stringify(value));
    return value;
  }
  const {token}=await call('/demo/customer');
  const buyer={authorization:'Bearer '+token};
  const run=(action,courierId,status=200)=>call('/admin/demo/action',store,{action,courierId},status);
  return {base,buyer,store,call,run,
    orders:()=>call('/shop/orders/my',buyer),state:()=>call('/admin/demo/status',store),
    order:(data=checkout,status=201)=>call('/shop/orders',buyer,data,status)};
}
test('Android checkout and every dashboard step agree on order, AWB, shipment and six scans',async t=>{
  const {call,store,orders,state,order,run}=await connect(t);
  assert.equal((await call('/auth/me',store)).user.role,'STORE_ADMIN');
  assert.deepEqual(await orders(),[]);
  await run('next',undefined,409);
  const placed=await order();
  assert.equal(placed.id,9021);assert.equal(Number(placed.total),225);
  assert.equal(placed.paymentMethod,'COD');assert.equal((await order()).id,9021);
  assert.equal((await state()).stock,9);
  assert.equal((await call('/admin/shopOrders',store)).length,1);
  assert.equal((await run('next')).quotes.length,2);
  const created=await run('next');
  assert.equal(created.order.shipmentStatus,'Order created');assert.ok(created.order.shipmentId);
  assert.equal(created.order.awb,null);assert.equal(created.order.status,'PROCESSING');
  const checked=await run('next');
  assert.equal(checked.order.awb,null);assert.equal(checked.action,'assign');
  const assigned=await run('next',902);
  assert.equal(assigned.order.courier,'Demo Economy');assert.match(assigned.order.awb,/^DEMO-/);
  assert.ok((await run('next')).label);
  for(const label of ['Pickup scheduled','Picked up','In transit','Out for delivery','Delivered']){
    const admin=await run('next');
    const [mobile]=await orders();
    assert.equal(mobile.shipmentStatus,label);assert.equal(mobile.awb,assigned.order.awb);
    assert.equal(mobile.status,admin.order.status);assert.deepEqual(mobile.scans,admin.order.scans);
    assert.equal(mobile.shipmentId,undefined);
  }
  const [done]=await orders();
  assert.equal(done.status,'DELIVERED');assert.equal(done.scans.length,6);
  assert.equal((await state()).next,null);
  await run('reset');assert.deepEqual(await orders(),[]);assert.equal((await state()).stock,10);
});
test('Replay from Order created, pause, resume, stop at delivery and reset',async t=>{
  const {run,state,orders}=await connect(t);
  assert.equal((await run('sample')).order.shipmentStatus,'Order created');
  await run('sample',undefined,409);
  assert.equal((await run('play')).running,true);
  const paused=await run('pause');
  await delay(95);
  assert.equal((await state()).step,paused.step);
  await run('play');
  for(let i=0;i<100&&(await state()).running;i++)await delay(30);
  assert.equal((await state()).running,false);
  assert.equal((await orders())[0].status,'DELIVERED');
  await run('reset');await run('sample');await run('play');await run('reset');await delay(120);
  assert.deepEqual(await orders(),[]);
});
test('Only laptop dashboard can control synthetic data, real order paths and payments refused',async t=>{
  const {base,call,store,buyer,orders,order}=await connect(t);
  const preflight=await fetch(base+'/admin/demo/action',{method:'OPTIONS',headers:{origin:dashboard,'access-control-request-method':'POST','access-control-request-headers':'authorization,content-type'}});
  assert.equal(preflight.status,204);assert.equal(preflight.headers.get('access-control-allow-origin'),dashboard);
  assert.equal(preflight.headers.get('access-control-expose-headers'),'X-SGV-Test');
  await call('/admin/demo/action',buyer,{action:'play'},403);
  await call('/admin/demo/status',{...store,origin:'https://example.invalid'},null,403);
  await call('/admin/shopOrders/21/shipping/reconcile',store,{},404);
  await call('/shop/orders/my',{},null,401);
  await order({...checkout,paymentMethod:'ONLINE'},400);
  await order({...checkout,items:[{productId:18,quantity:2}]},400);
  assert.deepEqual(await orders(),[]);
});
