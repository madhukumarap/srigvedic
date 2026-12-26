// Build a separate SQLite client without changing prisma/schema.prisma or the MySQL client.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.join(__dirname, '..');
module.exports = function sandbox(directory) {
  const run = (...args) => execFileSync(process.execPath, args, { cwd: root, stdio: 'pipe' });
  const source = [
    'starter.txt',
    'sgv-extension.prisma',
    'booking-extension.prisma',
    'commerce-extension.prisma',
  ]
    .map((f) => fs.readFileSync(path.join(root, 'prisma', f), 'utf8'))
    .join('\n');
  const schema = path.join(directory, 'sandbox.prisma');
  const isolated = source
    .replace(/provider\s*=\s*"mysql"/, 'provider = "sqlite"')
    .replace('env("DATABASE_URL")', '"file:./local.db"')
    .replace(/ @db\.(Text|Decimal\(12,2\))/g, '')
    .replace('generator client {', 'generator client {\n output = "./client"');
  if (
    !isolated.includes('provider = "sqlite"') ||
    isolated.includes('env(') ||
    !isolated.includes('output = "./client"')
  )
    throw Error('Could not create an isolated schema.');
  fs.writeFileSync(schema, isolated);
  run(require.resolve('prisma/build/index.js'), 'db', 'push', '--schema', schema);
  require('../src/lib/client').useIsolatedClient(require(path.join(directory, 'client')));
};
