// Additive upgrade. Never push or reset the existing database.
const path = require('node:path'),
  fs = require('node:fs'),
  crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
process.chdir(root);
require('dotenv').config();
const base = 'prisma/schema.prisma',
  ext = 'prisma/partner-roles.prisma',
  ddl = 'prisma/partner-roles.sql';
const read = (p) => fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const [existing, models, sql] = [base, ext, ddl].map(read);
const names = Array.from(models.matchAll(/^model (\w+) /gm), (m) => m[1]);
const has = (name) => new RegExp('^model\\s+' + name + '\\s*\\{', 'm').test(existing);
const missing = [
  'User',
  'SgvCommerce',
  'SgvAstroEnrollment',
  'SgvAdminTrash',
  'SgvAppointmentSlot',
  'SgvServiceRequest',
  'TempleRoom',
  'PoojaBooking',
  'SgvShopOrder',
].filter((n) => !has(n));
if (missing.length)
  throw Error('Install your existing SGV schema extensions first. Missing ' + missing.join(', '));
if (!/provider\s*=\s*"mysql"/.test(existing)) throw Error('Requires the SGV MySQL schema.');
const present = names.filter(has);
if (present.length && !names.every(has))
  throw Error('Partial extension. Compare partner-roles.prisma before updating.');
if (present.length) {
  const block = (source, name) =>
    source.match(new RegExp('model\\s+' + name + '\\s*\\{[^}]+\\}'))?.[0].replace(/\s/g, '');
  for (const n of names)
    if (block(existing, n) !== block(models, n))
      throw Error('Local model differs. Merge manually before applying ' + n);
}
if (
  (sql.match(/CREATE TABLE IF NOT EXISTS/g) || []).length !== names.length ||
  /\b(DROP|ALTER|DELETE|TRUNCATE)\b/i.test(sql)
)
  throw Error('Unexpected SQL');
const cli = path.join(path.dirname(require.resolve('prisma/package.json')), 'build', 'index.js');
const prisma = (...args) =>
  execFileSync(process.execPath, [cli, ...args, '--schema', base], { stdio: 'inherit' });
const key = require('../src/services/astroEnrollment').keyFile();
if (fs.existsSync(key) && fs.statSync(key).size !== 32)
  throw Error('Restore your existing 32-byte SGV document key. No changes made.');
console.log(
  names.length +
    ' additional partner tables. Schema extension ' +
    (present.length ? 'present' : 'needed') +
    '.',
);
if (!process.argv.includes('--apply')) {
  console.log('Preview only. Use --apply with a backed-up development database first.');
  process.exit(0);
}
if (!process.env.DATABASE_URL?.startsWith('mysql://'))
  throw Error('Set DATABASE_URL for the intended SGV database.');
if (!fs.existsSync(key)) {
  if (!process.argv.includes('--new-key'))
    throw Error(
      'Document key missing at ' +
        key +
        '. Restore it, or add --new-key only for a first-time installation without existing encrypted files.',
    );
  fs.mkdirSync(path.dirname(key), { recursive: true, mode: 0o700 });
  fs.writeFileSync(key, crypto.randomBytes(32), { flag: 'wx', mode: 0o600 });
  console.log('Back up this private key separately. ' + key);
}
if (!present.length) {
  const copy = base + '.before-partners-' + Date.now();
  fs.copyFileSync(base, copy, fs.constants.COPYFILE_EXCL);
  fs.appendFileSync(base, '\n' + models + '\n');
  try {
    prisma('validate');
  } catch (e) {
    fs.copyFileSync(copy, base);
    throw e;
  }
} else prisma('validate');
prisma('generate');
prisma('db', 'execute', '--file', ddl);
const db = new (require('@prisma/client').PrismaClient)();
(async () => {
  for (const model of names) await db[model.charAt(0).toLowerCase() + model.slice(1)].findFirst();
  await require('./link-existing-work.cjs')(db);
  console.log('Partner tables checked. Restart the SGV API.');
})()
  .catch((e) => {
    console.error('Check database prerequisites before restarting.', e.code || e.name);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
