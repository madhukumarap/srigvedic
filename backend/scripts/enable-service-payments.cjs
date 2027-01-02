'use strict';
// Additive upgrade for the existing MySQL Payment table. Existing rows keep NULL.
const fs = require('node:fs'),
  path = require('node:path'),
  { execFileSync } = require('node:child_process');
process.chdir(path.join(__dirname, '..'));
require('dotenv').config();
const schema = 'prisma/schema.prisma',
  source = fs.readFileSync(schema, 'utf8');
const block = source.match(/^model Payment\s*\{[^}]+\}/m)?.[0];
if (!block || !/^model SgvDuty\s*\{/m.test(source) || !/^model SgvAstroEnrollment\s*\{/m.test(source))
  throw Error('Install the SGV partner and enrollment extensions first.');
const field = 'serviceRequestId Int? @unique';
const exists = /^\s*serviceRequestId\s+/m.test(block);
if (exists && !/^\s*serviceRequestId\s+Int\?\s+@unique\s*$/m.test(block))
  throw Error('Compare existing Payment.serviceRequestId before upgrading.');
const next = exists ? source : source.replace(block, block.slice(0, -1) + ' ' + field + '\n}');
const target = process.env.DATABASE_URL || '';
if (!target.startsWith('mysql://')) throw Error('Set the SGV MySQL connection in backend/.env.');
const db = new (require('@prisma/client').PrismaClient)();
const cli = path.join(path.dirname(require.resolve('prisma/package.json')), 'build', 'index.js');
const run = (cmd) =>
  execFileSync(process.execPath, [cli, cmd, '--schema', schema], { stdio: 'inherit' });
(async () => {
  const [meta] = await db.$queryRawUnsafe('SELECT DATABASE() dbname');
  const expected = process.env.SGV_EXPECTED_DATABASE || 'sri_g_vedic';
  if (meta.dbname !== expected)
    throw Error('Wrong database. Verify SGV_EXPECTED_DATABASE and DATABASE_URL.');
  const prereqs = await db.$queryRawUnsafe(
    "SELECT TABLE_NAME t FROM information_schema.tables WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('SgvDuty','SgvAstroEnrollment','SgvRoleGrant','SgvServiceRequest','SgvPartnerListing','SgvFacility','SgvRoomLink','SgvAdminTrash')",
  );
  if (prereqs.length !== 8)
    throw Error(
      'Missing SGV tables. Check partner roles, enrolment and trash upgrades before continuing.',
    );
  const columns = await db.$queryRawUnsafe(
    "SELECT COLUMN_NAME col,IS_NULLABLE n,DATA_TYPE t FROM information_schema.columns WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='Payment'",
  );
  if (
    !['roomBookingId', 'poojaBookingId', 'providerOrderId'].every((key) =>
      columns.some((c) => c.col === key),
    )
  )
    throw Error('Missing or incompatible Payment table.');
  const column = columns.find((c) => c.col === 'serviceRequestId');
  if (column) {
    const unique = await db.$queryRawUnsafe(
      "SELECT INDEX_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='Payment' AND NON_UNIQUE=0 GROUP BY INDEX_NAME HAVING COUNT(*)=1 AND MAX(COLUMN_NAME)='serviceRequestId'",
    );
    if (column.n !== 'YES' || column.t !== 'int' || !unique.length)
      throw Error('Unexpected existing serviceRequestId. Review before applying.');
  }
  console.log(
    'Database',
    meta.dbname,
    '| Prisma field',
    exists ? 'present' : 'needed',
    '| Payment column',
    column ? 'present' : 'needed',
  );
  if (!process.argv.includes('--apply')) {
    console.log('Preview only. Back up the database before --apply.');
    return;
  }
  if (!exists) {
    fs.copyFileSync(schema, schema + '.before-service-fees-' + Date.now(), fs.constants.COPYFILE_EXCL);
    fs.writeFileSync(schema, next);
  }
  try {
    run('validate');
  } catch (e) {
    if (!exists) fs.writeFileSync(schema, source);
    throw e;
  }
  if (!column)
    await db.$executeRawUnsafe(
      'ALTER TABLE `Payment` ADD COLUMN `serviceRequestId` INT NULL, ADD UNIQUE INDEX `Payment_serviceRequestId_key` (`serviceRequestId`)',
    );
  await db.$disconnect();
  run('generate');
  console.log('Service payments ready. Restart the SGV API.');
})()
  .catch((e) => {
    console.error(e.code || e.message.split('\n')[0]);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
