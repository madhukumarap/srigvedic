const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const schema = path.resolve(args.find((x) => !x.startsWith('--')) || 'prisma/schema.prisma');
const read = (name) => fs.readFileSync(path.join(__dirname, '../prisma', name), 'utf8');
const fresh = args.includes('--new');
if (fresh && fs.existsSync(schema))
  throw Error('Refusing to overwrite an existing schema. Run without --new for an upgrade.');
if (!fresh && !fs.existsSync(schema))
  throw Error('Run in your existing backend or use --new for a fresh development database.');
const original = fresh ? read('starter.txt') : fs.readFileSync(schema, 'utf8');
let updated = original;
const onlyCommerce = args.includes('--commerce-only');
if (onlyCommerce && (fresh || !/^\s*model\s+SgvShopOrder\s*\{/m.test(original)))
  throw Error('Expected an existing deployed schema with SgvShopOrder.');
const extensions = onlyCommerce
  ? ['commerce-extension.prisma']
  : ['sgv-extension.prisma', 'booking-extension.prisma', 'commerce-extension.prisma'];
for (const file of extensions) {
  const extension = read(file);
  const names = [...extension.matchAll(/^model\s+(\w+)/gm)].map((m) => m[1]);
  const found = names.filter((name) =>
    new RegExp('^\\s*model\\s+' + name + '\\s*\\{', 'm').test(original),
  );
  if (found.length === names.length) continue;
  if (found.length)
    throw Error('Partial ' + file + ' detected. Compare with your schema before continuing.');
  updated = updated.trimEnd() + '\n\n' + extension + '\n';
  console.log('Adding ' + names.join(', '));
}
if (updated === original && !fresh) console.log('All models already installed.');
else {
  if (!fresh) {
    const backup = schema + '.before-commerce-' + Date.now();
    fs.copyFileSync(schema, backup, fs.constants.COPYFILE_EXCL);
    console.log('Schema backup saved to ' + backup);
  }
  fs.writeFileSync(schema, updated, { flag: fresh ? 'wx' : 'w' });
  console.log('Schema prepared. No database operations performed.');
}
