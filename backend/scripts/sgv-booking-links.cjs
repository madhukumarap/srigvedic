// Run interactively on the Sri G Vedic host as the backend owner.
// The application's authenticated Astro ID must be independently verified by the operator.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const readline = require('node:readline/promises');
const dotenv = require('dotenv');
const { PrismaClient } = require('@prisma/client');
const file = path.resolve(__dirname, '..', '.env');
const keys = ['SGV_ASTRO_PANDIT_LINKS', 'SGV_ASTRO_PROFILE_LINKS'];
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const deny = (info) => {
  throw Object.assign(new Error(info), { display: info });
};
const plain = (name) => name.replace(/[\p{C}]/gu, '').slice(0, 100);
function parseMap(value, key) {
  let links;
  try {
    links = JSON.parse(value || '{}');
  } catch {
    deny('Invalid JSON in ' + key);
  }
  if (
    !links ||
    typeof links !== 'object' ||
    Array.isArray(links) ||
    Object.entries(links).some(
      ([id, n]) => !uuid.test(id) || !Number.isSafeInteger(n) || n < 1 || n > 2147483647,
    ) ||
    (value || '').split(':').length !== Object.keys(links).length + 1 ||
    new Set(Object.keys(links).map((x) => x.toLowerCase())).size !== Object.keys(links).length ||
    new Set(Object.values(links)).size !== Object.keys(links).length
  )
    deny('Check invalid or duplicate entries in ' + key);
  return links;
}
function assign(map, subject, input, list) {
  if (!input) return;
  if (!/^[1-9][0-9]*$/.test(input) || !list.some((row) => row.id === Number(input)))
    deny('Choose an eligible ID from the list.');
  const id = Number(input);
  if (map[subject] === id) return;
  if (
    Object.keys(map).some((k) => k.toLowerCase() === subject.toLowerCase()) ||
    Object.values(map).includes(id)
  )
    deny(
      'This link conflicts with an existing account. Review the mapping with the administrator.',
    );
  map[subject] = id;
}
function update(raw, env, maps) {
  let output = raw;
  const newline = raw.includes('\r\n') ? '\r\n' : '\n';
  const expected = { ...env };
  for (const [index, key] of keys.entries()) {
    const value = JSON.stringify(maps[index]);
    if (value === JSON.stringify(parseMap(env[key], key))) continue;
    const pattern = new RegExp('^[ \\t]*(?:export[ \\t]+)?' + key + '[ \\t]*=[^\\r\\n]*', 'gm');
    const occurrences = raw.match(pattern) || [];
    if (
      occurrences.length !== Number(Object.hasOwn(env, key)) ||
      (occurrences.length && dotenv.parse(occurrences[0])[key] !== env[key])
    )
      deny('Use one line for ' + key);
    const comment = occurrences[0]?.match(/[ \t]*#.*$/)?.[0] || '';
    const line = key + "='" + value + "'" + comment;
    output = occurrences.length
      ? output.replace(pattern, () => line)
      : output + (output.endsWith('\n') ? '' : newline) + line + newline;
    expected[key] = value;
  }
  const check = dotenv.parse(output);
  if (
    Object.keys(check).length !== Object.keys(expected).length ||
    Object.keys(expected).some((k) => check[k] !== expected[k])
  )
    deny('Could not safely edit the environment file.');
  return output;
}
function write(raw, next) {
  const info = fs.lstatSync(file);
  if (!info.isFile() || (process.getuid && info.uid !== process.getuid()))
    deny('Run as the owner of a regular .env file.');
  const backup = fs.mkdtempSync(path.join(os.homedir(), 'sgv-links-backup-'));
  fs.writeFileSync(path.join(backup, '.env'), raw, { mode: 0o600, flag: 'wx' });
  const tmp = fs.mkdtempSync(path.join(path.dirname(file), '.sgv-links-'));
  const dest = path.join(tmp, '.env');
  try {
    fs.writeFileSync(dest, next, { mode: 0o600, flag: 'wx' });
    if (fs.readFileSync(file, 'utf8') !== raw) deny('The environment file changed. Run again.');
    fs.renameSync(dest, file);
  } finally {
    fs.rmSync(tmp, { force: true, recursive: true });
  }
  console.log('Saved. Private backup in', backup);
  console.log('Restart with pm2 restart srigvedic-backend --update-env and refresh Sri G Vedic.');
}
async function run() {
  const raw = fs.readFileSync(file, 'utf8');
  const env = dotenv.parse(raw);
  if (
    !env.DATABASE_URL ||
    (process.env.DATABASE_URL && process.env.DATABASE_URL !== env.DATABASE_URL)
  )
    deny('Check the database configuration for this backend.');
  const maps = keys.map((k) => {
    if (process.env[k] !== undefined && process.env[k] !== env[k])
      deny('A shell override conflicts with ' + k);
    return parseMap(env[k], k);
  });
  process.env.DATABASE_URL = env.DATABASE_URL;
  const db = new PrismaClient();
  let pandits, profiles;
  try {
    pandits = await db.pandit.findMany({
      where: { active: true },
      select: { id: true, name: true },
      orderBy: { id: 'asc' },
    });
    const approved = await db.sgvAstrologer.findMany({
      where: { approved: true, active: true },
      select: { id: true, name: true, userId: true },
      orderBy: { id: 'asc' },
    });
    const owners = await db.user.findMany({
      where: { id: { in: approved.map((a) => a.userId) }, isActive: true, role: 'CUSTOMER' },
      select: { id: true },
    });
    const ids = new Set(owners.map((o) => o.id));
    profiles = approved.filter((a) => ids.has(a.userId));
  } finally {
    await db.$disconnect();
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const ask = async (text) => (await rl.question(text)).trim();
    console.log(
      'Verify the Astro account and each Sri G Vedic profile independently before linking. A name alone cannot verify identity.',
    );
    const subject = await ask('Verified Astro ID from the Sri G Vedic tab > ');
    if (!uuid.test(subject)) deny('Expected the full Astro ID copied from the app.');
    const choices = [pandits, profiles];
    const labels = ['Pandit (poojas and services)', 'Astrologer profile (consultations and slots)'];
    for (const [i, list] of choices.entries()) {
      console.log('\n' + labels[i]);
      for (const row of list) console.log('  ' + row.id + '  ' + plain(row.name));
      if (!list.length) console.log('No eligible profiles');
      const current = maps[i][subject];
      if (current) console.log('Already linked to ID', current);
      else if (list.length)
        assign(maps[i], subject, await ask('Numeric ID or Enter to skip > '), list);
    }
    const next = update(raw, env, maps);
    if (next === raw) return console.log('No changes needed.');
    console.log('\nAstro ID', subject);
    for (const [i, list] of choices.entries()) {
      const id = maps[i][subject];
      if (id)
        console.log(labels[i], id, plain(list.find((r) => r.id === id)?.name || '(inactive)'));
    }
    if ((await ask('Type LINK to confirm this person owns the selected profiles > ')) !== 'LINK')
      return console.log('Cancelled. No changes.');
    write(raw, next);
  } finally {
    rl.close();
  }
}
if (require.main === module)
  run().catch((e) => {
    console.error(
      e.display || 'Check backend/.env, database connectivity, Prisma client and file permissions.',
    );
    process.exitCode = 1;
  });
