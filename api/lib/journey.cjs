'use strict';
const {randomBytes}=require('node:crypto');
const {user,id,scans,pack,checkout,india}=require('./sample.cjs');
const {createMemory}=require('./memory.cjs');
const {present,fail,checkout:place}=require('./shop.cjs');
const ship=require('./shipping.cjs');
const tracking=require('./tracking.cjs');
const common=['checkout','quotes','create','reconcile','assign','label','pickup',42,18,17];
const planFor=mode=>[...common,...(mode==='return'?[21,9,46,10]:[7])];
const names={checkout:'Place COD order',quotes:'Compare courier rates',create:'Create shipment',
  reconcile:'Check shipment',assign:'Assign demo AWB',label:'Generate sample label',pickup:'Schedule demo pickup'};
const name=action=>names[action] || (scans[action]?'Send scan · '+scans[action][0]:null);
const SCOPE='sgv-delivery-lab-v2';
function journey(mode='delivery'){
  const {db,state,carrier}=createMemory();
  const plan=planFor(mode);
  const access='lab-'+randomBytes(16).toString('hex');
  let quotes=[], checked=false, last='';
  const customer=()=>state.row?present(state.row,state.c):null;
  const admin=()=>state.row?present(state.row,state.c,true):null;
  const next=()=>{
    if(!state.row)return 'checkout';
    if(!quotes.length)return 'quotes';
    if(!state.c.shipmentId)return 'create';
    if(!state.c.awb)return checked?'assign':'reconcile';
    if(!carrier.label&&!state.c.pickupAt)return 'label';
    if(!state.c.pickupAt)return 'pickup';
    if(state.c.shipmentCode===3)return 42;
    const n=plan.indexOf(state.c.shipmentCode);
    return n>=0?plan[n+1]:undefined;
  };
  function snapshot(){
    const action=next();
    return {demo:SCOPE,mode,order:admin(),stock:state.product.stock,quotes,label:carrier.label,
      checked,shipmentCode:state.c?.shipmentCode??null,step:action?plan.indexOf(action):plan.length,
      count:plan.length,next:name(action),action:action??null,last,route:carrier.calls.at(-1)??null};
  }
  const requireOrder=()=>{if(!state.row)throw fail(409,'Place the sample COD order first.');};
  async function order(input=checkout){
    const row=await place(db,user,input);
    last='COD order accepted. Only in-memory stock changed.';
    return row;
  }
  const offsets={1:15,3:30,42:45,18:60,17:75,7:90,21:90,9:105,46:120,10:135};
  function eventFor(code){
    const c=state.c;
    if(!c?.awb||!scans[code])throw fail(409,'No matching demo AWB or scan.');
    const [label,activity,location]=scans[code];
    const when=india(+state.row.createdAt+offsets[code]*60000);
    return {awb:c.awb,order_id:c.channelOrderId,sr_order_id:c.shippingOrderId,shipment_id:c.shipmentId,
      shipment_status:label,shipment_status_id:code,courier_name:c.courier,
      current_timestamp:when,etd:india(Date.now()).slice(0,10),
      ...(code===3?{pickup_scheduled_date:carrier.pickup}:{}),
      scans:[{date:when,activity,location,'sr-status':code,'sr-status-label':label}]};
  }
  async function accept(key,body,internal=false){
    if(!key || key!==db.webhookToken)throw fail(401,'Invalid demo webhook key.');
    requireOrder();
    const c=state.c,code=Number(body?.shipment_status_id);
    if(body?.awb==='123456'||!c.awb||body?.awb!==c.awb||
      (body.order_id&&body.order_id!==c.channelOrderId)||
      (body.sr_order_id&&String(body.sr_order_id)!==c.shippingOrderId)||
      (body.shipment_id&&String(body.shipment_id)!==c.shipmentId))
      return {received:true,applied:false};
    if(!internal && code!==next() && !carrier.history.some(e=>e.shipment_status_id===code))
      throw fail(409,'Use the next scan shown in the laptop controls.');
    const before=c.shipmentCode;
    const reference=eventFor(code);
    // Only send the local event published by this instance. This prevents arbitrary
    // receiver data or inconsistent timestamps becoming part of the public preview.
    if(body.shipment_status!==reference.shipment_status || body.current_timestamp!==reference.current_timestamp ||
       body.scans?.[0]?.activity!==reference.scans[0].activity ||
       body.scans[0].location!==reference.scans[0].location)
      throw fail(400,'Use the fixture for this run and this status.');
    await tracking.webhook(db,key,reference);
    const applied=c.shipmentCode===code && before!==code;
    if(applied){
      carrier.history.unshift(reference);
      last='Webhook accepted · '+code+' · '+c.shipmentStatus;
    }
    return {received:true,applied};
  }
  async function shipping(action,body={}){
    requireOrder();
    if(action==='quotes'){
      const result=await ship.quotes(state.row,state.c,body,db.courier);
      quotes=result.rates;
      last='Two simulated courier options. Rates are illustrative.';
      return result;
    }
    if(action==='assign' && !quotes.some(r=>r.id===body.courierId))throw fail(400,'Choose a quoted carrier ID.');
    const r=await ship.run(db,id,action,body);
    if(action==='reconcile'){
      checked=true;
      last=state.c.awb?'Existing tracking number confirmed.':'Checked the shipment. There is no AWB to recover. Assign one in the demo.';
    }
    if(action==='create')last='Same stage as order 21. Shipment created, AWB still empty.';
    if(action==='label'){last='Preview ready. This label cannot be used for shipping.';return r;}
    if(action==='assign')await accept(db.webhookToken,eventFor(1),true);
    if(action==='pickup')await accept(db.webhookToken,eventFor(3),true);
    return admin();
  }
  async function step(courierId){
    const action=next();
    if(!action)return;
    if(action==='checkout')return order();
    if(typeof action==='number')return accept(db.webhookToken,eventFor(action));
    const body=action==='assign'?{courierId:courierId||quotes[0].id}:['create','quotes'].includes(action)?pack:{};
    return shipping(action,body);
  }
  function fixtures(){
    if(!state.c?.awb)throw fail(409,'Assign the demo AWB before requesting scan fixtures.');
    return Object.fromEntries(plan.filter(Number.isInteger).map(code=>[code,eventFor(code)]));
  }
  return {snapshot,customer,admin,step,order,shipping,accept,fixtures,access,db,state,carrier,
    track:async asAdmin=>tracking.track(db,id,asAdmin?undefined:user.id)};
}
module.exports={journey,SCOPE};
