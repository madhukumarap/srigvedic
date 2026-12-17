const router = require("express").Router();
const crypto = require("crypto");
const Razorpay = require("razorpay");
const prisma = require("../lib/prisma");
const { auth } = require("../middleware/auth");

function razorpay() {
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) throw new Error("Razorpay is not configured");
  return new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });
}
router.post("/create-order", auth, async(req,res,next)=>{
  try {
    const { amount, orderId, poojaBookingId, roomBookingId } = req.body;
    const value=Number(amount);
    if(!Number.isFinite(value)||value<=0) return res.status(400).json({message:"Valid amount is required"});
    const rp=await razorpay().orders.create({amount:Math.round(value*100),currency:"INR",receipt:`sgv_${Date.now()}`});
    const payment=await prisma.payment.create({data:{
      userId:req.user.id, amount:value, providerOrderId:rp.id,
      orderId:orderId?Number(orderId):null, poojaBookingId:poojaBookingId?Number(poojaBookingId):null,
      roomBookingId:roomBookingId?Number(roomBookingId):null
    }});
    res.json({paymentId:payment.id,razorpayOrderId:rp.id,amount:rp.amount,currency:rp.currency,keyId:process.env.RAZORPAY_KEY_ID});
  }catch(e){next(e);}
});
router.post("/verify", auth, async(req,res,next)=>{
  try{
    const {razorpay_order_id,razorpay_payment_id,razorpay_signature}=req.body;
    const expected=crypto.createHmac("sha256",process.env.RAZORPAY_KEY_SECRET).update(`${razorpay_order_id}|${razorpay_payment_id}`).digest("hex");
    if(expected!==razorpay_signature) return res.status(400).json({message:"Invalid payment signature"});
    const payment=await prisma.payment.update({where:{providerOrderId:razorpay_order_id},data:{providerPaymentId:razorpay_payment_id,status:"AUTHORIZED"}});
    if(payment.orderId) await prisma.order.update({where:{id:payment.orderId},data:{status:"PAID"}});
    if(payment.poojaBookingId) await prisma.poojaBooking.update({where:{id:payment.poojaBookingId},data:{status:"CONFIRMED"}});
    if(payment.roomBookingId) await prisma.roomBooking.update({where:{id:payment.roomBookingId},data:{status:"CONFIRMED"}});
    res.json({message:"Payment verified",status:"AUTHORIZED"});
  }catch(e){next(e);}
});
router.post("/webhook", async(req,res,next)=>{
  try{
    const signature=req.headers["x-razorpay-signature"];
    const expected=crypto.createHmac("sha256",process.env.RAZORPAY_WEBHOOK_SECRET||"").update(req.rawBody||"").digest("hex");
    if(!signature||!process.env.RAZORPAY_WEBHOOK_SECRET||signature!==expected) return res.status(400).send("Invalid webhook signature");
    const event=req.body;
    if(event.event==="payment.captured"){
      const entity=event.payload.payment.entity;
      const p=await prisma.payment.findUnique({where:{providerOrderId:entity.order_id}});
      if(p) await prisma.payment.update({where:{id:p.id},data:{status:"CAPTURED",providerPaymentId:entity.id,rawResponse:event}});
    }
    res.json({received:true});
  }catch(e){next(e);}
});
module.exports=router;
