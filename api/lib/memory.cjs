'use strict';
// One order per run. This adapter implements only the store operations used
// by the SGV services in this demonstration.
const {randomBytes,randomInt}=require('node:crypto');
const {id,product,rates,india}=require('./sample.cjs');
const {fail}=require('./shop.cjs');
const copy=structuredClone;
function matches(row,where){
  return row && Object.entries(where).every(([key,value])=>
    value instanceof Date ? +row[key]===+value : row[key]===value);
}
function createMemory(){
  const initial=Date.now()-180*60000;
  const state={product:copy(product),row:null,c:null};
  const token=randomBytes(24).toString('hex');
  const carrier={order_id:randomInt(800000,900000),shipment_id:randomInt(900000,1000000),created:false,
    awb:null,courier:null,pickup:null,label:false,history:[],calls:[]};
  const db={webhookToken:token};
  const dates=()=>({createdAt:new Date(initial),updatedAt:new Date()});
  for(const [name,slot] of [['sgvShopOrder','row'],['sgvCommerce','c']]){
    const find=async({where})=>matches(state[slot],where)?copy(state[slot]):null;
    const update=async({where,data})=>{
      if(!matches(state[slot],where))throw fail(409,'Demo order changed. Check the current state.');
      Object.assign(state[slot],copy(data),{updatedAt:new Date()});return copy(state[slot]);
    };
    db[name]={
      findFirst:find,findUnique:find,update,
      updateMany:async args=>{
        if(!matches(state[slot],args.where))return {count:0};
        await update(args);return {count:1};
      },
      create:async({data})=>{
        if(state[slot])throw fail(409,'One sample order per run. Reset the local demo first.');
        const base=slot==='row'?{id,status:'PENDING',...dates()}:{
          action:null,actionUntil:null,awb:null,courier:null,shipmentStatus:null,shippingOrderId:null,
          shipmentId:null,shipmentCode:null,checkedAt:null,eventAt:null,eta:null,pickupAt:null,
          pickupReference:null,paidAt:null,dimensions:null,scans:[],providerOrderId:null,providerPaymentId:null,
        };
        state[slot]={...base,...copy(data)};
        return copy(state[slot]);
      }
    };
  }
  db.product={
    findFirst:async({where})=>matches(state.product,where)?copy(state.product):null,
    updateMany:async({where,data})=>{
      if(where.id!==product.id||!state.product.active||state.product.stock<where.stock.gte)return {count:0};
      state.product.stock-=data.stock.decrement;
      return {count:1};
    }
  };
  db.$transaction=async work=>{
    const snapshot=copy(state);
    try{return await work(db);}catch(e){Object.assign(state,snapshot);throw e;}
  };
  // Hard-coded in-memory interface. Unknown operations fail closed.
  db.courier=async(path,body={})=>{
    const p=path.split('?')[0];
    carrier.calls.push(p);
    if(carrier.calls.length>60)carrier.calls.shift();
    const reject=message=>{throw Object.assign(fail(422,message),{rejected:true});};
    if(p==='/courier/serviceability/')return {data:{available_courier_companies:copy(rates)}};
    if(p==='/orders/create/adhoc'){
      if(carrier.created || body.order_id!==state.c.channelOrderId || body.payment_method!=='COD'
         || body.sub_total!==225 || body.order_items[0]?.sku!==product.sku)reject('Unexpected demo checkout.');
      carrier.created=true;
      return {order_id:carrier.order_id,shipment_id:carrier.shipment_id,status_code:1};
    }
    if(!carrier.created)reject('Create the demo shipment first.');
    if(p==='/shipments/'+carrier.shipment_id)return {data:{
      id:carrier.shipment_id,order_id:carrier.order_id,awb:carrier.awb,courier_name:carrier.courier,
      pickup_scheduled_date:carrier.pickup
    }};
    if(p==='/courier/assign/awb'){
      const rate=rates.find(r=>r.courier_company_id===body.courier_id);
      if(carrier.awb||!rate || body.shipment_id!==carrier.shipment_id)reject('Select an available simulated courier.');
      carrier.awb='DEMO-BLR-'+id+'-'+randomBytes(3).toString('hex').toUpperCase();
      carrier.courier=rate.courier_name;
      return {awb_assign_status:1,response:{data:{awb_code:carrier.awb,courier_name:carrier.courier}}};
    }
    if(!carrier.awb)reject('Assign a demo AWB before pickup or tracking.');
    if(p==='/courier/generate/label' && body.shipment_id?.[0]===carrier.shipment_id){
      carrier.label=true;return {label_created:1,label_url:'/label'};
    }
    if(p==='/courier/generate/pickup' && body.shipment_id===carrier.shipment_id){
      if(carrier.pickup)reject('Pickup is already scheduled.');
      carrier.pickup=india(initial+30*60000);
      return {pickup_status:1,response:{pickup_scheduled_date:carrier.pickup,pickup_token_number:'SIM-PU-'+id}};
    }
    if(p==='/courier/track/awb/'+carrier.awb) {
      const e=carrier.history[0];
      return {tracking_data:{
        track_status:e?1:0,shipment_status:e?.shipment_status_id,etd:e?.etd,
        shipment_track:[{awb_code:carrier.awb,courier_name:carrier.courier,order_id:carrier.order_id,
          shipment_id:carrier.shipment_id,current_status:e?.shipment_status}],
        shipment_track_activities:carrier.history.flatMap(v=>v.scans),
      }};
    }
    reject('Only local demo operations are available.');
  };
  return {state,db,carrier};
}
module.exports={createMemory};
