require("dotenv").config();
const bcrypt=require("bcryptjs");
const {PrismaClient}=require("@prisma/client");
const prisma=new PrismaClient();
(async()=>{
 const email=process.env.SEED_ADMIN_EMAIL||"admin@srigvedic.com";
 const password=process.env.SEED_ADMIN_PASSWORD;
 if(!password || password.length<12) throw new Error("Set SEED_ADMIN_PASSWORD to a value of at least 12 characters");
 const passwordHash=await bcrypt.hash(password,12);
 await prisma.user.upsert({where:{email},update:{passwordHash,role:"SUPER_ADMIN"},create:{name:"Sri G Vedic Admin",phone:"9999999999",email,passwordHash,role:"SUPER_ADMIN"}});
 console.log(`Seeded admin ${email}`);
 await prisma.$disconnect();
})().catch(async e=>{console.error(e);await prisma.$disconnect();process.exit(1);});
