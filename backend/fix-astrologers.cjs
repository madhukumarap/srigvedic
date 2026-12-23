#!/usr/bin/env node
/**
 * Sri G Vedic v3, Prisma 6 + MySQL. Run in the backend directory.
 * node fix-astrologers.cjs             Read-only schema, generated client and query checks
 * node fix-astrologers.cjs --apply     Local development repair. Stop Node first on Windows.
 *
 * The repair only appends absent Prisma definitions, regenerates the default client
 * and creates missing SGV partner tables. It never resets, reloads, or updates user data.
 * Use your migration workflow for a managed deployment.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { spawnSync } = require('node:child_process');
const root = process.cwd();
const project = createRequire(path.resolve(root, 'package.json'));
const schema = path.resolve(root, 'prisma/schema.prisma');
const definitions = {
  SgvAstrologer: {
    model: `model SgvAstrologer {
  id Int @id @default(autoincrement())
  userId Int @unique
  name String
  nameKn String?
  specialization String
  languages String
  experience Int @default(0)
  bio String? @db.Text
  imageUrl String? @db.Text
  approved Boolean @default(false)
  available Boolean @default(false)
  active Boolean @default(true)
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  @@index([approved, active, available])
}`,
    create: (db) => db.$executeRaw`CREATE TABLE IF NOT EXISTS \`SgvAstrologer\` (
    \`id\` INTEGER NOT NULL AUTO_INCREMENT,
    \`userId\` INTEGER NOT NULL,
    \`name\` VARCHAR(191) NOT NULL,
    \`nameKn\` VARCHAR(191) NULL,
    \`specialization\` VARCHAR(191) NOT NULL,
    \`languages\` VARCHAR(191) NOT NULL,
    \`experience\` INTEGER NOT NULL DEFAULT 0,
    \`bio\` TEXT NULL,
    \`imageUrl\` TEXT NULL,
    \`approved\` BOOLEAN NOT NULL DEFAULT false,
    \`available\` BOOLEAN NOT NULL DEFAULT false,
    \`active\` BOOLEAN NOT NULL DEFAULT true,
    \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    \`updatedAt\` DATETIME(3) NOT NULL,

    UNIQUE INDEX \`SgvAstrologer_userId_key\`(\`userId\`),
    INDEX \`SgvAstrologer_approved_active_available_idx\`(\`approved\`, \`active\`, \`available\`),
    PRIMARY KEY (\`id\`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`,
  },
  SgvPartnerReview: {
    model: `model SgvPartnerReview {
  astrologerId Int @id
  legalName String
  city String
  proofType String
  consentAt DateTime
  reviewedAt DateTime?
  reviewedBy Int?
  reviewNote String? @db.Text
  revision Int @default(1)
}`,
    create: (db) => db.$executeRaw`CREATE TABLE IF NOT EXISTS \`SgvPartnerReview\` (
    \`astrologerId\` INTEGER NOT NULL,
    \`legalName\` VARCHAR(191) NOT NULL,
    \`city\` VARCHAR(191) NOT NULL,
    \`proofType\` VARCHAR(191) NOT NULL,
    \`consentAt\` DATETIME(3) NOT NULL,
    \`reviewedAt\` DATETIME(3) NULL,
    \`reviewedBy\` INTEGER NULL,
    \`reviewNote\` TEXT NULL,
    \`revision\` INTEGER NOT NULL DEFAULT 1,

    PRIMARY KEY (\`astrologerId\`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`,
  },
  SgvAppointmentSlot: {
    model: `model SgvAppointmentSlot {
  id Int @id @default(autoincrement())
  astrologerId Int
  startsAt DateTime
  state String @default("OPEN")
  consultationId Int? @unique
  @@unique([astrologerId, startsAt])
  @@index([astrologerId, state, startsAt])
}`,
    create: (db) => db.$executeRaw`CREATE TABLE IF NOT EXISTS \`SgvAppointmentSlot\` (
    \`id\` INTEGER NOT NULL AUTO_INCREMENT,
    \`astrologerId\` INTEGER NOT NULL,
    \`startsAt\` DATETIME(3) NOT NULL,
    \`state\` VARCHAR(191) NOT NULL DEFAULT 'OPEN',
    \`consultationId\` INTEGER NULL,

    UNIQUE INDEX \`SgvAppointmentSlot_consultationId_key\`(\`consultationId\`),
    INDEX \`SgvAppointmentSlot_astrologerId_state_startsAt_idx\`(\`astrologerId\`, \`state\`, \`startsAt\`),
    UNIQUE INDEX \`SgvAppointmentSlot_astrologerId_startsAt_key\`(\`astrologerId\`, \`startsAt\`),
    PRIMARY KEY (\`id\`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`,
  },
};
const names = Object.keys(definitions);
const delegate = (name) => name[0].toLowerCase() + name.slice(1);
function stop(message) {
  const e = new Error();
  e.safe = message;
  throw e;
}
function hasModel(text, name) {
  return new RegExp('^\\s*model\\s+' + name + '\\s*\\{', 'm').test(text);
}
function prisma(...args) {
  const r = spawnSync(
    process.execPath,
    [project.resolve('prisma/build/index.js'), ...args, '--schema', schema],
    { cwd: root, stdio: 'inherit', env: { ...process.env, PRISMA_HIDE_UPDATE_MESSAGE: '1' } },
  );
  if (r.status !== 0)
    stop(
      'Prisma ' +
        args[0] +
        ' failed. See the CLI output above. Stop the running API before regeneration.',
    );
}
function install(text, missing) {
  const code = text.replace(/\/\/[^\n]*/g, '');
  const source = code.match(/\bdatasource\s+\w+\s*\{([^}]*)\}/)?.[1] || '';
  const generator = code.match(/\bgenerator\s+client\s*\{([^}]*)\}/)?.[1] || '';
  if (process.env.NODE_ENV === 'production')
    stop('Repair is for local development. Use reviewed migrations in production.');
  if (
    !/provider\s*=\s*"mysql"/.test(source) ||
    !/\burl\s*=\s*env\(\s*"DATABASE_URL"\s*\)/.test(source) ||
    !/^(mysql):\/\//.test(process.env.DATABASE_URL || '')
  )
    stop('Expected the existing MySQL schema and DATABASE_URL in backend/.env.');
  if (
    !hasModel(code, 'User') ||
    !/provider\s*=\s*"prisma-client-js"/.test(generator) ||
    /\boutput\s*=/.test(generator)
  )
    stop(
      'Expected User and the standard Prisma 6 client generator. Review your custom client configuration.',
    );
  if (
    !project('prisma/package.json').version.startsWith('6.') ||
    !project('@prisma/client/package.json').version.startsWith('6.')
  )
    stop('This repair targets Prisma 6 and @prisma/client 6.');
  if (missing.length) {
    const backup = schema + '.before-astrologers-' + Date.now();
    fs.copyFileSync(schema, backup, fs.constants.COPYFILE_EXCL);
    console.log('Schema backup:', backup);
    const additions = missing.map((n) => definitions[n].model).join('\n\n');
    const updated = text.trimEnd() + '\n\n' + additions + '\n';
    fs.writeFileSync(schema, updated);
    try {
      prisma('validate');
    } catch (err) {
      if (fs.readFileSync(schema, 'utf8') === updated) fs.copyFileSync(backup, schema);
      throw err;
    }
  } else prisma('validate');
  prisma('generate', '--generator', 'client');
}
async function check(name, probe, db, apply, models) {
  const key = delegate(name);
  if (typeof db[key]?.findMany !== 'function') {
    console.error('MISSING CLIENT METHOD  db.' + key + '.findMany()');
    return false;
  }
  try {
    await probe();
  } catch (e) {
    if (e.code === 'P2022') {
      console.error(
        'COLUMN MISMATCH  ' +
          name +
          ' (P2022). Compare existing columns to your schema. No columns are changed.',
      );
      return false;
    }
    if (e.code !== 'P2021') throw e;
    console.error('MISSING TABLE  ' + name + ' (P2021)');
    if (!apply || !definitions[name]) return false;
    const model = models.find((m) => m.name === name);
    if (!model || model.dbName || model.fields.some((f) => f.dbName))
      stop('Custom mapping detected on ' + name + '. Review the existing database mapping manually.');
    const similar =
      await db.$queryRaw`SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND LOWER(TABLE_NAME) = LOWER(${name})`;
    if (similar.length)
      stop(
        'A similarly named ' +
          name +
          ' table already exists. Check name casing and @@map before proceeding.',
      );
    // Each create function contains one fixed CREATE TABLE IF NOT EXISTS statement.
    await definitions[name].create(db);
    await probe();
  }
  console.log('OK  db.' + key + '.findMany()');
  return true;
}
async function main() {
  if (process.argv.slice(2).some((arg) => arg !== '--apply'))
    stop('Usage: node fix-astrologers.cjs [--apply]');
  const apply = process.argv.includes('--apply');
  if (!fs.existsSync(schema) || !fs.existsSync(path.join(root, 'src/lib/prisma.js')))
    stop(
      'Run inside the existing SriGVedic backend containing prisma/schema.prisma and src/lib/prisma.js.',
    );
  project('dotenv').config({ path: path.resolve(root, '.env'), quiet: true });
  const text = fs.readFileSync(schema, 'utf8');
  const missing = names.filter((n) => !hasModel(text, n));
  console.log(apply ? 'DEVELOPMENT REPAIR' : 'READ-ONLY CHECK');
  console.log('Schema:', schema);
  console.log('Missing models:', missing.join(', ') || 'none');
  if (apply) install(text, missing);
  let db;
  try {
    db = project('./src/lib/prisma.js');
  } catch (e) {
    if (e.code === 'MODULE_NOT_FOUND') throw e;
    stop(
      'The backend Prisma client could not start. Check installed packages and run prisma generate with the backend schema.',
    );
  }
  try {
    const models = project('@prisma/client').Prisma?.dmmf?.datamodel?.models || [];
    const usersOK = await check(
      'User',
      () => db.user.findMany({ take: 1, select: { id: true, phone: true } }),
      db,
      false,
      models,
    );
    if (!usersOK) stop('Check that DATABASE_URL points to the existing Sri G Vedic database.');
    let rows = [],
      reviews = [];
    const astroOK = await check(
      'SgvAstrologer',
      async () => {
        rows = await db.sgvAstrologer.findMany({ orderBy: { id: 'desc' }, take: 200 });
      },
      db,
      apply,
      models,
    );
    const reviewOK = await check(
      'SgvPartnerReview',
      async () => {
        reviews = await db.sgvPartnerReview.findMany({
          where: { astrologerId: { in: rows.length ? rows.map((x) => x.id) : [-1] } },
        });
      },
      db,
      apply && astroOK,
      models,
    );
    if (astroOK && reviewOK) {
      const users = await db.user.findMany({
        where: { id: { in: rows.map((x) => x.userId) } },
        select: { id: true, phone: true },
      });
      // Check for a second possible TypeError (BigInt serialization), without printing records.
      try {
        JSON.stringify([rows, reviews, users]);
      } catch {
        stop(
          'Database reads succeeded, but JSON serialization failed. Inspect BigInt fields in these models.',
        );
      }
      console.log('PASS  Admin astrologer queries and JSON serialization. Rows:', rows.length);
    }
    const slotOK = await check(
      'SgvAppointmentSlot',
      () => db.sgvAppointmentSlot.findMany({ take: 1 }),
      db,
      apply && astroOK && reviewOK,
      models,
    );
    if (!astroOK || !reviewOK || !slotOK || (!apply && missing.length)) {
      process.exitCode = 1;
      console.error(
        apply
          ? 'Check the reported mismatches. Existing columns and data were left intact.'
          : 'Check the reported items. For local MySQL, stop the API, verify DATABASE_URL and run with --apply.',
      );
    } else console.log('Restart the API and refresh the Astrologers page.');
  } finally {
    await db.$disconnect();
  }
}
if (require.main === module)
  main().catch((e) => {
    const code = e.code || e.errorCode || e.name;
    const hints = {
      P1000: 'Check the MySQL login.',
      P1001: 'Check MySQL host and port.',
      P1003: 'Check the database name.',
      P1010: 'Check database permissions.',
      P2010: 'Check CREATE rights and the MySQL table definitions.',
      MODULE_NOT_FOUND: 'Install the project dependencies and verify src/lib/prisma.js.',
    };
    console.error(
      e.safe ||
        'Check failed (' +
          code +
          '). ' +
          (hints[code] || 'Check the generated client, fields and database configuration.'),
    );
    process.exitCode = 1;
  });
