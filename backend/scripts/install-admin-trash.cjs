// Add only the dashboard trash model to the installed schema. Never replace the schema or run db push.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const schema = path.join(root, 'prisma', 'schema.prisma');
const fragment = fs.readFileSync(path.join(root, 'prisma', 'admin-trash.prisma'), 'utf8');
const original = fs.readFileSync(schema, 'utf8');
const cli = path.resolve(
  path.dirname(require.resolve('prisma/package.json')),
  require('prisma/package.json').bin.prisma,
);
const run = (...args) =>
  execFileSync(process.execPath, [cli, ...args, '--schema', schema], {
    cwd: root,
    stdio: 'inherit',
  });
if (!/provider\s*=\s*"mysql"/.test(original))
  throw new Error('The supplied SQL requires the MySQL Prisma datasource.');
const existing = original.match(/^\s*model\s+SgvAdminTrash\s*{[^}]*}/m);
const compact = (str) => str.replace(/\/\/[^\n]*/g, '').replace(/\s/g, '');
if (existing && compact(existing[0]) !== compact(fragment))
  throw new Error(
    'An incompatible SgvAdminTrash model already exists. Check the schema before upgrading.',
  );
if (!existing) {
  fs.copyFileSync(schema, schema + '.before-admin-trash-' + Date.now(), fs.constants.COPYFILE_EXCL);
  fs.appendFileSync(schema, '\n' + fragment);
}
run('validate');
run('db', 'execute', '--file', path.join(root, 'prisma', 'add-admin-trash.sql'));
run('generate');
console.log('Admin Trash installed. Restart the API to load the generated client.');
