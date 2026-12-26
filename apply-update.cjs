// Apply only changed code to an existing checkout. No database, package or service operations.
// Run with a target project directory, then add --apply after reviewing the printed paths.
const fs = require('node:fs'),
  path = require('node:path');
const arg = process.argv[2];
if (!arg || arg.startsWith('--'))
  throw Error(
    'Usage: node apply-update.cjs <existing-project> [--apply] [--only=backend|mobile-app|admin-dashboard]',
  );
const apply = process.argv.includes('--apply');
const root = fs.realpathSync(arg);
const only = process.argv.find((s) => s.startsWith('--only='))?.split('=')[1];
if (root === fs.realpathSync(__dirname))
  throw Error('Choose the existing project, separate from this extracted copy.');
const parts = {
  backend: [
    'src/server.js',
    'src/routes/payments.js',
    'src/routes/sgv.js',
    'src/routes/shop.js',
    'src/routes/hostedCheckout.js',
    'src/services/shop.js',
    'src/services/shopPayments.js',
    'src/services/shiprocket.js',
    'src/services/tracking.js',
    'scripts/install-sgv-schema.js',
    'scripts/local-sandbox.cjs',
    'scripts/local-demo.cjs',
    'prisma/commerce-extension.prisma',
    'prisma/add-commerce.sql',
    'tests/sgv-routes.test.js',
    'tests/commerce.cjs',
  ],
  'mobile-app': [
    'src/api/payments.ts',
    'src/api/shop.ts',
    'src/screens/AccountScreens.tsx',
    'src/screens/ShopCheckout.tsx',
    'src/screens/ShopOrders.tsx',
    'src/types/index.ts',
    'plugins/withRazorpayAndroid.js',
    'app.json',
  ],
  'admin-dashboard': [
    'src/App.tsx',
    'src/components/ShopOrderModal.tsx',
    'src/config/resources.ts',
    'src/styles.css',
    'scripts/smoke.mjs',
    'scripts/checkout-smoke.mjs',
  ],
};
if (only && !Object.hasOwn(parts, only)) throw Error('Invalid project name');
const files = [];
for (const [name, paths] of Object.entries(parts)) {
  if (only && only !== name) continue;
  const dir = path.join(root, name);
  if (!fs.existsSync(path.join(dir, 'src')) || !fs.existsSync(path.join(dir, 'package.json')))
    throw Error('Missing existing app in ' + dir);
  if (name === 'backend' && !fs.existsSync(path.join(dir, 'prisma/schema.prisma')))
    throw Error('Existing backend/prisma/schema.prisma required');
  for (const key of paths) {
    const dest = path.join(dir, key),
      file = path.join(name, key);
    for (let p = dest; p !== root; p = path.dirname(p))
      if (fs.existsSync(p) && fs.lstatSync(p).isSymbolicLink()) throw Error('Check linked path ' + p);
    const old = fs.existsSync(dest) ? fs.readFileSync(dest) : null;
    let content = fs.readFileSync(path.join(__dirname, file));
    if (key === 'app.json') {
      if (!old) throw Error('For a dynamic Expo config, add ./plugins/withRazorpayAndroid.js manually.');
      const json = JSON.parse(old.toString().replace(/^\uFEFF/, ''));
      if (!json.expo) throw Error('Expected an Expo configuration in app.json.');
      const plugins = (json.expo.plugins ??= []);
      const plugin = './plugins/withRazorpayAndroid.js';
      if (plugins.includes(plugin)) continue;
      plugins.push(plugin);
      content = Buffer.from(JSON.stringify(json, null, 2) + '\n');
    }
    if (old?.equals(content)) continue;
    console.log(old ? 'Update' : 'Create', file);
    files.push({ file, dest, content, old });
  }
}
if (!files.length) console.log('Already current.');
else if (!apply)
  console.log(
    'Preview only. Re-run with --apply to make these changes. Existing code will be backed up.',
  );
else {
  const backup = path.join(root, '.before-shop-' + Date.now());
  fs.mkdirSync(backup, { mode: 0o700 });
  for (const { file, old } of files)
    if (old) {
      fs.mkdirSync(path.dirname(path.join(backup, file)), { recursive: true });
      fs.writeFileSync(path.join(backup, file), old, { flag: 'wx' });
    }
  fs.writeFileSync(
    path.join(backup, 'added-files.json'),
    JSON.stringify(
      files.filter((x) => !x.old).map((x) => x.file),
      null,
      2,
    ),
  );
  for (const { dest, content } of files) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, content);
  }
  console.log('Code updated. Existing files backed up in ' + backup);
  console.log('No database or .env changes. Follow README.md before restarting the backend.');
}
