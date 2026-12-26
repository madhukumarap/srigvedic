const { randomBytes } = require('node:crypto');
const shop = require('../services/shopPayments');
module.exports = (router, db, run) => {
  router.get('/checkout', (req, res) => {
    const nonce = randomBytes(18).toString('base64');
    res.set({
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
      'Content-Security-Policy':
        "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; style-src 'unsafe-inline'; script-src 'nonce-" +
        nonce +
        "' https://checkout.razorpay.com; frame-src https://*.razorpay.com; connect-src 'self' https://*.razorpay.com; img-src data: https://*.razorpay.com; form-action 'self' https://*.razorpay.com",
    });
    res.type('html').send(`<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Shop checkout · Sri G Vedic</title>
<style>body{margin:0;background:#fbf6ed;color:#392722;font:17px/1.6 system-ui;display:grid;min-height:100dvh;place-items:center}
main{background:white;margin:20px;padding:28px;border-radius:22px;max-width:410px;border:1px solid #e5d3c1}
strong{color:#873c29;letter-spacing:2px}h1{font-size:27px;margin:16px 0 4px}
button{width:100%;padding:15px;color:white;background:#873c29;font:inherit;font-weight:600;border-radius:12px;border:0;cursor:pointer}
button:disabled{opacity:.5}small{display:block;margin-top:16px;color:#755f51}</style>
<main><strong>SRI G VEDIC</strong><h1 id="title">Secure checkout</h1>
<p id="message" role="status">Checking your order…</p><button id="pay" hidden>Pay with Razorpay</button>
<small>Return to My orders in the app to check your payment and delivery.</small></main>
<script nonce="${nonce}">
const ticket=location.hash.slice(1);
history.replaceState(null,'',location.pathname);
const message=document.getElementById('message'), pay=document.getElementById('pay');
async function submit(path,fields={}){
  const res=await fetch('./checkout/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...fields,ticket})});
  if(!res.ok)throw new Error();
  return await res.json();
}
</script>
<script src="https://checkout.razorpay.com/v1/checkout.js"></script>
<script nonce="${nonce}">
submit('details').then(order=>{
  if(!window.Razorpay) throw new Error();
  document.getElementById('title').textContent='Shop order #'+order.paymentId;
  message.textContent='Total due · ₹'+(order.amount/100).toFixed(2);
  pay.hidden=false;
  pay.onclick=()=>{
    pay.disabled=true;
    const checkout=new Razorpay({key:order.keyId,order_id:order.razorpayOrderId,amount:order.amount,currency:'INR',
      name:'Sri G Vedic',description:'Shop order #'+order.paymentId,theme:{color:'#873C29'},
      modal:{ondismiss:()=>{pay.hidden=true;message.textContent='Checkout closed. Check My orders before trying again.'}},
      handler:async result=>{
        pay.hidden=true;message.textContent='Checking payment…';
        let confirmed=false;
        try{confirmed=(await submit('verify',result)).status==='CAPTURED'}catch{}
        message.textContent=confirmed?'Payment received. You can return to the app.':'Confirmation pending. Do not pay again. Check My orders.';
      }});
    checkout.open();
  };
}).catch(()=>{message.textContent='This checkout is unavailable. Return to My orders to check the latest status.'});
</script></html>`);
  });
  router.post(
    '/checkout/details',
    run(async (req, res) => {
      const { row, c } = await shop.fromTicket(db, req.body?.ticket);
      res.set('Cache-Control', 'no-store').json(shop.options(row, c));
    }),
  );
  router.post(
    '/checkout/verify',
    run(async (req, res) => {
      const { c } = await shop.fromTicket(db, req.body?.ticket, true);
      res.json(await shop.verify(db, c, req.body));
    }),
  );
};
