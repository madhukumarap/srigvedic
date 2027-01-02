'use strict';
// Always resolve the target application's installed Prisma Client, not a global CLI.
const fs = require('node:fs');
const path = require('node:path');
const root = process.cwd();
if (!fs.existsSync(path.join(root, 'prisma/schema.prisma')))
  throw Error('Start from SriGVedic/backend.');
const local = require('node:module').createRequire(path.join(root, 'package.json'));
local('dotenv').config({ quiet: true });
const { PrismaClient, Prisma } = local('@prisma/client');
const db = new PrismaClient();
async function run() {
  const tables = await db.$queryRawUnsafe('SHOW FULL TABLES');
  const actual = new Set(tables.map((row) => String(Object.values(row)[0])));
  const target = Prisma.dmmf.datamodel.models.map((m) => m.dbName || m.name);
  const expected = new Set([
    ...target,
    'SgvRoleGrant',
    'SgvPartnerListing',
    'SgvPartnerVerification',
    'SgvActivity',
    'SgvDuty',
    'SgvRoomLink',
    'SgvTempleInfo',
    'SgvFacility',
    'SgvRefundCase',
    'SgvCommerce',
    'SgvAstroEnrollment',
    'SgvAdminTrash',
    'SgvShopOrder',
    'Payment',
  ]);
  const missing = [...expected].filter((t) => !actual.has(t));
  const wrongCase = missing
    .map((t) => [t, [...actual].filter((n) => n.toLowerCase() === t.toLowerCase())])
    .filter(([, s]) => s.length);
  console.log('Database', Object.values((await db.$queryRawUnsafe('SELECT DATABASE()'))[0])[0]);
  console.log('Prisma models', target.length, '| database tables', actual.size);
  console.log('Missing exact table names', missing.length, missing.join(', '));
  if (wrongCase.length) console.log('Check identifier case before any migration', wrongCase);
  const key = path.join(require('node:os').homedir(), '.srigvedic', 'astro-documents.key');
  let ok = false;
  try {
    fs.accessSync(key, fs.constants.R_OK);
    ok = fs.statSync(key).size === 32;
  } catch {}
  console.log('Document key readable, expected length', ok);
  if (!ok || missing.length || expected.size !== target.length) {
    process.exitCode = 1;
    console.log('Stop. Check the current API account, database, key and previous upgrades.');
    return;
  }
  await db.payment.findFirst({ select: { serviceRequestId: true } });
  await db.sgvRoleGrant.findFirst({ select: { id: true, revision: true, scopes: true } });
  await db.sgvPartnerListing.findFirst({ select: { publicId: true, revision: true } });
  await db.sgvDuty.findFirst({ select: { id: true, listingId: true } });
  console.log('PASS. Basic schema and key file checks succeeded. No records changed.');
}
run()
  .catch((e) => {
    process.exitCode = 1;
    console.error(
      'Check failed',
      e.code || e.name,
      'Verify the SGV database, permissions and generated client.',
    );
  })
  .finally(() => db.$disconnect());
