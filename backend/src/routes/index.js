const router = require("express").Router();
const prisma = require("../lib/prisma");
const { publicUser } = require("../lib/authTokens");
const { auth, allow } = require("../middleware/auth");
const authRoutes = require("./auth");
const paymentRoutes = require("./payments");
router.use("/auth", authRoutes);
router.use("/payments", paymentRoutes);

router.get("/home", async (req, res, next) => {
  try {
  const [products, events, panchanga] = await Promise.all([
    prisma.product.findMany({ where: { active: true }, take: 6 }),
    prisma.communityEvent.findMany({ where: { active: true, startsAt: { gte: new Date() } }, take: 4, orderBy: { startsAt: "asc" } }),
    prisma.panchangaDaily.findFirst({ where: { date: { gte: new Date(new Date().setHours(0,0,0,0)), lt: new Date(new Date().setHours(23,59,59,999)) }, published: true } })
  ]);
  res.json({ modules: ["astrology","panchanga","products","gurukula","publishing","seva","temples","rooms","community"], products, events, panchanga });
  } catch (e) { next(e); }
});
const list = (model, where = {}) => async (req, res, next) => {
  try { res.json(await model.findMany({ where, orderBy: { id: "desc" } })); } catch(e) { next(e); }
};
router.get("/products", list(prisma.product, { active: true }));
router.get("/courses", list(prisma.course, { active: true }));
router.get("/publications", list(prisma.publication, { active: true }));
router.get("/services", list(prisma.service, { active: true }));
router.get("/temples", list(prisma.temple, { active: true }));
router.get("/poojas", list(prisma.pooja, { active: true }));
router.get("/community/events", list(prisma.communityEvent, { active: true }));
router.get("/panchanga/today", async (req,res,next) => {
  try { const d = new Date(); d.setHours(0,0,0,0); const p = await prisma.panchangaDaily.findUnique({ where: { date: d } }); res.json(p || null); } catch(e){next(e);}
});
router.get("/temples/:id/pandits", async (req,res,next) => {
  try { const rows = await prisma.templePandit.findMany({ where: { templeId: Number(req.params.id), pandit: { active: true } }, include: { pandit: true } }); res.json(rows.map(x=>x.pandit)); } catch(e){next(e);}
});
router.get("/temple-rooms/availability", async (req,res,next) => {
  try {
    const { templeId, checkIn, checkOut } = req.query;
    if (!templeId || !checkIn || !checkOut) return res.status(400).json({message:"templeId, checkIn and checkOut are required"});
    const rooms = await prisma.templeRoom.findMany({ where: { templeId: Number(templeId), active: true } });
    const bookings = await prisma.roomBooking.findMany({ where: { roomId: { in: rooms.map(r=>r.id) }, status: { in: ["PENDING","CONFIRMED"] }, checkIn: { lt: new Date(checkOut) }, checkOut: { gt: new Date(checkIn) } } });
    const busy = new Set(bookings.map(b=>b.roomId));
    res.json(rooms.filter(r=>!busy.has(r.id)));
  } catch(e){next(e);}
});
router.post("/pooja-bookings", auth, async (req,res,next) => {
  try {
    const { templeId, panditId, poojaId, scheduledAt, devoteeDetails } = req.body;
    const pooja = await prisma.pooja.findUnique({where:{id:Number(poojaId)}});
    if (!pooja || !pooja.active) return res.status(404).json({message:"Pooja not found"});
    const booking = await prisma.poojaBooking.create({data:{
      userId:req.user.id, templeId:Number(templeId), panditId:panditId?Number(panditId):null,
      poojaId:Number(poojaId), scheduledAt:new Date(scheduledAt), devoteeDetails,
      amount:pooja.price
    }});
    res.status(201).json(booking);
  } catch(e){next(e);}
});
router.post("/room-bookings", auth, async (req,res,next) => {
  try {
    const { roomId, checkIn, checkOut, guests=1 } = req.body;
    const start=new Date(checkIn), end=new Date(checkOut);
    if (!(end>start)) return res.status(400).json({message:"Invalid dates"});
    const room=await prisma.templeRoom.findUnique({where:{id:Number(roomId)}});
    if(!room || !room.active) return res.status(404).json({message:"Room not found"});
    const overlap=await prisma.roomBooking.findFirst({where:{roomId:room.id,status:{in:["PENDING","CONFIRMED"]},checkIn:{lt:end},checkOut:{gt:start}}});
    if(overlap) return res.status(409).json({message:"Room is no longer available"});
    const nights=Math.ceil((end-start)/86400000);
    const booking=await prisma.roomBooking.create({data:{userId:req.user.id,roomId:room.id,checkIn:start,checkOut:end,guests:Number(guests),amount:Number(room.pricePerNight)*nights}});
    res.status(201).json(booking);
  }catch(e){next(e);}
});
router.get("/bookings/my", auth, async(req,res,next)=>{
  try{
    const [poojas,rooms]=await Promise.all([
      prisma.poojaBooking.findMany({where:{userId:req.user.id},include:{temple:true,pooja:true,pandit:true}}),
      prisma.roomBooking.findMany({where:{userId:req.user.id},include:{room:{include:{temple:true}}}})
    ]);
    res.json({poojas,rooms});
  }catch(e){next(e);}
});
router.get("/users/profile", auth, (req,res)=>res.json(req.user));
router.patch("/users/profile", auth, async(req,res,next)=>{
  try { const updated=await prisma.user.update({where:{id:req.user.id},data:{name:req.body.name,place:req.body.place,age:req.body.age,email:req.body.email}}); res.json(publicUser(updated)); }catch(e){next(e);}
});

// Admin content management endpoints. Explicit allowlist prevents arbitrary model access.
const admin = [ "SUPER_ADMIN", "CONTENT_ADMIN", "TEMPLE_ADMIN", "STORE_ADMIN", "FINANCE_ADMIN" ];
router.get("/admin/overview", auth, allow(...admin), async(req,res,next)=>{
  try{
    const [users,products,orders,poojas,rooms]=await Promise.all([
      prisma.user.count(),prisma.product.count(),prisma.order.count(),prisma.poojaBooking.count(),prisma.roomBooking.count()
    ]);
    res.json({users,products,orders,poojaBookings:poojas,roomBookings:rooms});
  }catch(e){next(e);}
});
router.get("/admin/:resource", auth, allow(...admin), async(req,res,next)=>{
  try {
    const map={users:prisma.user,products:prisma.product,temples:prisma.temple,pandits:prisma.pandit,poojas:prisma.pooja,rooms:prisma.templeRoom,courses:prisma.course,publications:prisma.publication,services:prisma.service,events:prisma.communityEvent,panchanga:prisma.panchangaDaily,orders:prisma.order,poojaBookings:prisma.poojaBooking,roomBookings:prisma.roomBooking};
    const model=map[req.params.resource]; if(!model) return res.status(404).json({message:"Unknown resource"});
    const rows = await model.findMany({take:200,orderBy:{id:"desc"}});
    res.json(req.params.resource === "users" ? rows.map(publicUser) : rows);
  }catch(e){next(e);}
});
router.post("/admin/:resource", auth, allow("SUPER_ADMIN","CONTENT_ADMIN","TEMPLE_ADMIN","STORE_ADMIN"), async(req,res,next)=>{
  try {
    const map={products:prisma.product,temples:prisma.temple,pandits:prisma.pandit,poojas:prisma.pooja,rooms:prisma.templeRoom,courses:prisma.course,publications:prisma.publication,services:prisma.service,events:prisma.communityEvent,panchanga:prisma.panchangaDaily};
    const model=map[req.params.resource]; if(!model) return res.status(404).json({message:"Resource not editable"});
    const created=await model.create({data:req.body}); res.status(201).json(created);
  }catch(e){next(e);}
});
router.patch("/admin/:resource/:id", auth, allow(...admin), async(req,res,next)=>{
  try {
    const map={products:prisma.product,temples:prisma.temple,pandits:prisma.pandit,poojas:prisma.pooja,rooms:prisma.templeRoom,courses:prisma.course,publications:prisma.publication,services:prisma.service,events:prisma.communityEvent,panchanga:prisma.panchangaDaily,orders:prisma.order,poojaBookings:prisma.poojaBooking,roomBookings:prisma.roomBooking};
    const model=map[req.params.resource]; if(!model) return res.status(404).json({message:"Resource not editable"});
    const updated=await model.update({where:{id:Number(req.params.id)},data:req.body}); res.json(updated);
  }catch(e){next(e);}
});
module.exports=router;
