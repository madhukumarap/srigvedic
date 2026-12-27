'use strict';
// Local application test only. The courier adapter has no external HTTP client.
const http=require('node:http');
const {randomBytes}=require('node:crypto');
const {user,checkout}=require('./lib/sample.cjs');
const {journey}=require('./lib/journey.cjs');
const {fail}=require('./lib/shop.cjs');
const dashboard='http://127.0.0.1:5188';
async function parse(req){
  if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))throw fail(415,'Send JSON.');
  const parts=[];let size=0;
  for await(const buf of req){size+=buf.length;if(size>16384)throw fail(413,'Body too large.');parts.push(buf);}
  try{return JSON.parse(Buffer.concat(parts).toString('utf8'));}catch{throw fail(400,'Invalid JSON.');}
}
async function start({port=4022,host='0.0.0.0',interval=7000}={}){
  const storeUser={id:902101,role:'STORE_ADMIN',name:'Demo Store',isActive:true};
  const session='local-buyer-'+randomBytes(16).toString('hex');
  let demo=journey(),busy=false,timer;
  const stopTimer=()=>{clearInterval(timer);timer=undefined;};
  const state=()=>({...demo.snapshot(),running:!!timer});
  async function write(work){
    if(busy)throw fail(409,'A step is still running. Check the latest status.');
    busy=true;try{return await work();}finally{busy=false;}
  }
  async function advance(courierId){
    if(!demo.customer())throw fail(409,'First place the test order on Android.');
    await demo.step(courierId);
    if(!demo.snapshot().next)stopTimer();
  }
  async function manage(body){
    const {action,courierId}=body||{};
    if(courierId!=null&&![901,902].includes(courierId))throw fail(400,'Unknown demo courier.');
    stopTimer();
    if(action==='reset')demo=journey();
    else if(action==='sample'){
      if(demo.customer())throw fail(409,'The Android order is already present.');
      for(let i=0;i<3;i++)await demo.step();
    }else if(action==='next')await advance(courierId);
    else if(action==='play'){
      await advance(courierId);
      if(demo.snapshot().next)timer=setInterval(()=>{
        if(!busy)write(()=>advance(courierId)).catch(()=>{stopTimer();console.warn('Playback stopped. Check the order.');});
      },interval);
    }else if(action!=='pause')throw fail(400,'Unknown playback action.');
    return state();
  }
  const app=http.createServer(async(req,res)=>{
    const path=req.url.split('?')[0];
    const method=req.method;
    const origin=req.headers.origin;
    const local=req.socket.remoteAddress==='127.0.0.1'&&req.headers.host==='127.0.0.1:'+app.address().port;
    const admin=local&&origin===dashboard&&req.headers.authorization==='Bearer scoped-local-store';
    const buyer=req.headers.authorization==='Bearer '+session;
    const send=(body,status=200)=>{
      res.writeHead(status,{'content-type':'application/json; charset=utf-8'});res.end(JSON.stringify(body));
    };
    res.setHeader('cache-control','no-store');res.setHeader('x-sgv-test','apps-v1');
    res.setHeader('x-content-type-options','nosniff');
    try{
      if(origin){
        if(!local||origin!==dashboard)throw fail(403,'Use the local Vite dashboard at 127.0.0.1:5188.');
        res.setHeader('Access-Control-Allow-Origin',dashboard);
        res.setHeader('Vary','Origin');
        res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type, Accept, Cache-Control, Pragma');
        res.setHeader('Access-Control-Expose-Headers','X-SGV-Test');
        if(method==='OPTIONS'){res.writeHead(204);return res.end();}
      }
      if(method==='GET'&&path==='/api/v1/health')return send({demo:true,service:'SGV existing apps delivery test',externalShipping:false});
      if(method==='GET'&&path==='/api/v1/demo/customer')
        return send({user,token:session,product:demo.state.product,placed:!!demo.customer()});
      if(method==='GET'&&path==='/api/v1/auth/me'){
        if(admin||buyer)return send({user:admin?storeUser:user});
        throw fail(401,'This session is for the local demo only.');
      }
      if(path.startsWith('/api/v1/admin/')){
        if(!admin)throw fail(403,'Only the laptop dashboard can control the demo.');
        if(method==='GET'){
          if(path==='/api/v1/admin/demo/status')return send(state());
          if(path==='/api/v1/admin/schema')return send({});
          if(path==='/api/v1/admin/overview')return send({products:1,shopOrders:demo.customer()?1:0,users:1,orders:0,poojas:0,poojaBookings:0,roomBookings:0,serviceRequests:0});
          if(path==='/api/v1/admin/shopOrders')return send(demo.admin()?[demo.admin()]:[]);
          if(path==='/api/v1/admin/products')return send([demo.state.product]);
          if(path==='/api/v1/admin/users')return send([user]);
          if(path==='/api/v1/admin/shopOrders/9021')return send(demo.admin());
          if(path==='/api/v1/admin/shopOrders/9021/tracking')return send(await write(()=>demo.track(true)));
          if(/^\/api\/v1\/admin\/[a-zA-Z]+$/.test(path))return send([]);
        }
        if(method==='POST'&&path==='/api/v1/admin/demo/action'){
          const body=await parse(req);return send(await write(()=>manage(body)));
        }
        throw fail(404,'Only the synthetic order is available for delivery testing.');
      }
      if(method==='GET'){
        if(path==='/api/v1/home')return send({modules:[],panchanga:null,products:[demo.state.product],events:[]});
        if(path==='/api/v1/products')return send([demo.state.product]);
        if(path==='/api/v1/links')return send([]);
      }
      if(!buyer)throw fail(401,'Reload Expo to get the current test session.');
      if(method==='GET'){
        if(path==='/api/v1/users/profile')return send(user);
        if(path==='/api/v1/bookings/my')return send({poojas:[],rooms:[]});
        if(path==='/api/v1/shop/orders/my')return send(demo.customer()?[demo.customer()]:[]);
        if(path==='/api/v1/shop/orders/9021/tracking')return send(await write(()=>demo.track(false)));
      }
      if(method==='POST'&&path==='/api/v1/shop/orders'){
        const b=await parse(req);
        if(b?.paymentMethod&&b.paymentMethod!=='COD')throw fail(400,'Choose COD for this sample.');
        if(b?.items?.length!==1||Number(b.items[0]?.productId)!==18||b.items[0]?.quantity!==1)
          throw fail(400,'Use one set of the demo steel bowls. Set quantity to 1.');
        if(!b.shippingAddress?.trim?.())throw fail(400,'The sample order needs its address.');
        // The submitted client uses free text. Only the predefined fictional
        // recipient enters the in-memory shipping service, never an actual address.
        const order=await write(()=>demo.order(checkout));
        return send(order,201);
      }
      throw fail(404,'Only the shopping and delivery path is available in this test.');
    }catch(e){return send({message:e.httpStatus?e.message:'Unexpected local demo error.'},e.httpStatus||500);}
  });
  await new Promise((resolve,reject)=>{app.once('error',reject);app.listen(port,host,resolve);});
  const stop=()=>{stopTimer();return new Promise(resolve=>{app.close(resolve);app.closeAllConnections();});};
  return {port:app.address().port,stop};
}
module.exports={start,dashboard};
if(require.main===module)start().then(s=>console.log('Local delivery test API is running on port '+s.port)).catch(e=>{console.error(e.message);process.exitCode=1;});
