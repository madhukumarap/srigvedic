require('dotenv').config();
const db = require('../src/lib/prisma');
async function main() {
  if (process.env.NODE_ENV !== 'development' || !process.argv.includes('--confirm-dev'))
    throw Error('Local development only. Use NODE_ENV=development and pass --confirm-dev.');
  const email = 'reviewer@example.invalid';
  if (await db.user.findFirst({ where: { role: 'SUPER_ADMIN' } }))
    throw Error('An administrator already exists. Sign in with your existing account.');
  const password = require('node:crypto').randomBytes(12).toString('base64url');
  const passwordHash = await require('bcryptjs').hash(password, 12);
  await db.user.create({
    data: { phone: '0000000099', name: 'Local Reviewer', role: 'SUPER_ADMIN', email, passwordHash },
  });
  console.log('Development admin email  ' + email + '\nGenerated password  ' + password);
}
main()
  .catch((e) => {
    console.error(e.code || e.message);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
