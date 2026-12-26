// Development only. Keep this server on a trusted network. Use synthetic information.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
require('dotenv').config();
if (process.env.NODE_ENV === 'production') throw Error('Local demo disabled in production.');
const directory = path.join(__dirname, '../.local-demo');
const secret = () => crypto.randomBytes(32).toString('hex');
Object.assign(process.env, {
  NODE_ENV: 'development',
  DATABASE_URL: 'file:./local.db',
  JWT_SECRET: secret(),
  OTP_HASH_SECRET: secret(),
  OTP_DEV_MODE: 'true',
  AUTH_REGISTRATION_FLOW: 'otp-first',
  SHIPROCKET_ENABLED: 'false',
  RAZORPAY_KEY_ID: '',
  RAZORPAY_KEY_SECRET: '',
  RAZORPAY_WEBHOOK_SECRET: '',
  CORS_ORIGIN: 'http://localhost:5173,http://127.0.0.1:5173',
});
async function main() {
  fs.mkdirSync(directory, { recursive: true });
  console.log('Preparing a separate local demo database. MySQL is not used.');
  require('./local-sandbox.cjs')(directory);
  const db = require('../src/lib/prisma');
  if (!(await db.user.count())) {
    await require('./seed-demo-data.cjs').main({ apply: true, confirm: true });
  }
  const email = 'reviewer@example.invalid',
    password = crypto.randomBytes(12).toString('base64url');
  const passwordHash = await require('bcryptjs').hash(password, 10);
  await db.user.upsert({
    where: { email },
    create: { name: 'Local Reviewer', phone: '0000000099', role: 'SUPER_ADMIN', email, passwordHash },
    update: { passwordHash },
  });
  const port = Number(process.env.PORT || 4000);
  const server = require('../src/server').listen(port, '0.0.0.0', () => {
    console.log('Demo API  http://localhost:' + port + '/api/v1/health');
    console.log('Dashboard email  ' + email + '\nTemporary password  ' + password);
    console.log(
      'Use two different fictional Indian-format numbers for the apps. Development OTPs appear here. No SMS or payments.',
    );
  });
  server.on('error', (err) => {
    console.error(err.message);
    process.exitCode = 1;
    void db.$disconnect();
  });
}
main().catch((e) => {
  console.error(e.stderr?.toString() || e.message);
  process.exitCode = 1;
});
