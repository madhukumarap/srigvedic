const { PrismaClient } = require('./client').get();
const prisma = new PrismaClient();
module.exports = prisma;
