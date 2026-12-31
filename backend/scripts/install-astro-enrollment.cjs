'use strict';
// Run from the backend folder as the account running the API.
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const storage = require('../src/services/astroEnrollment');
process.chdir(path.join(__dirname, '..'));
require('dotenv').config({ quiet: true });
const prisma = require.resolve('prisma/build/index.js');
const cli = (...args) =>
  execFileSync(process.execPath, [prisma, ...args, '--schema', 'prisma/schema.prisma'], {
    stdio: 'inherit',
  });
async function install() {
  if (!process.env.DATABASE_URL?.startsWith('mysql://'))
    throw Error('Check the backend MySQL DATABASE_URL.');
  require('sharp');
  cli('validate');
  cli('db', 'execute', '--file', 'prisma/add-astro-enrollment.sql');
  cli('generate');
  const db = new (require('@prisma/client').PrismaClient)();
  try {
    await db.sgvPartnerReview.count();
    const docs = await db.sgvAstroEnrollment.count({
      where: { OR: [{ hasQualification: true }, { hasExperience: true }] },
    });
    const file = storage.keyFile();
    if (!fs.existsSync(file)) {
      if (docs)
        throw Error('Restore the original document key for this API user before continuing.');
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      fs.writeFileSync(file, crypto.randomBytes(32), { mode: 0o600, flag: 'wx' });
    }
    storage.key();
    console.log('Ready. Back up this private key separately and keep it out of Git.', file);
  } finally {
    await db.$disconnect();
  }
}
install().catch((e) => {
  console.error(e.code || e.message);
  process.exitCode = 1;
});
