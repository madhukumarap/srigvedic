'use strict';
// Run from the parent of SriGVedic and AstroPandithAstrologer.
// With --server-only run from the root of the SriGVedic repository instead.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const args = new Set(process.argv.slice(2));
for (const a of args)
  if (!['--apply', '--server-only', '--restore'].includes(a)) throw Error('Unexpected argument ' + a);
const root = process.cwd();
const serverOnly = args.has('--server-only');
if (
  (!serverOnly &&
    !['SriGVedic/backend/src', 'SriGVedic/admin-dashboard/src', 'AstroPandithAstrologer/lib'].every(
      (dir) => fs.existsSync(path.join(root, dir)),
    )) ||
  (serverOnly &&
    !['backend/src', 'admin-dashboard/src'].every((dir) => fs.existsSync(path.join(root, dir))))
)
  throw Error(
    serverOnly
      ? 'Run --server-only from the SriGVedic repository root containing backend and admin-dashboard.'
      : 'Start from the folder containing BOTH SriGVedic and AstroPandithAstrologer. In PowerShell use Set-Location D:\\astro. No files changed.',
  );
const reverting = args.has('--restore');
const write = args.has('--apply');
const folder = path.join(__dirname, reverting ? 'originals' : 'payload');
const digest = (file) =>
  createHash('sha256').update(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n')).digest('hex');
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'manifest.json'), 'utf8'));
if (Boolean(manifest.backup) !== reverting)
  throw Error(
    manifest.backup
      ? 'Run this copy with --restore from the original target directory.'
      : 'Use the copy of install.cjs in your backup for --restore.',
  );
if (reverting && (manifest.root !== root || manifest.serverOnly !== serverOnly))
  throw Error(
    'Run from ' +
      manifest.root +
      ' with ' +
      (manifest.serverOnly ? '--server-only and ' : '') +
      '--restore.',
  );
const safe = (base, rel) => {
  if (
    !rel ||
    rel.includes('\\') ||
    rel.includes(':') ||
    rel.split('/').some((x) => !x || x === '.' || x === '..')
  )
    throw Error('Unexpected path ' + rel);
  let current = base;
  for (const component of rel.split('/')) {
    current = path.join(current, component);
    if (fs.existsSync(current) && fs.lstatSync(current).isSymbolicLink())
      throw Error('Symbolic link. Check ' + current);
  }
  return current;
};
const operations = [];
let conflicts = 0;
for (const file of manifest.files) {
  if (serverOnly && !/^SriGVedic\/(backend|admin-dashboard)\//.test(file.path)) continue;
  const rel = serverOnly ? file.path.slice('SriGVedic/'.length) : file.path;
  const target = safe(root, rel),
    source = safe(folder, file.path);
  const from = reverting ? file.after : file.before,
    to = reverting ? file.before : file.after;
  if (to !== null && (!fs.existsSync(source) || digest(source) !== to))
    throw Error('Source is missing or damaged. Extract the zip again. ' + rel);
  const actual = fs.existsSync(target) ? digest(target) : null;
  if (actual === to) continue;
  if (from !== actual) {
    console.error(
      'CONFLICT',
      rel,
      actual === null ? 'is missing' : 'differs from the uploaded version. Merge it manually.',
    );
    conflicts++;
    continue;
  }
  console.log(to === null ? 'Remove added file' : from === null ? 'Add' : 'Update', rel);
  operations.push({ file, source, target, from, to });
}
if (conflicts)
  throw Error(
    conflicts + ' conflict(s). No files written. Check your current folder and local changes.',
  );
console.log(operations.length, 'source file changes.');
if (!operations.length) process.exit(0);
if (!write) {
  console.log('Preview only. Add --apply to write.');
  process.exit(0);
}
const backup = path.resolve(root, serverOnly ? '..' : '.', 'SGV-backup-' + Date.now());
fs.mkdirSync(backup, { mode: 0o700 });
const copy = (src, out) => {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.copyFileSync(src, out, fs.constants.COPYFILE_EXCL);
};
const log = [];
for (const op of operations) {
  const { target, file, from, to } = op;
  op.old = safe(path.join(backup, 'originals'), file.path);
  if (from !== null) {
    copy(target, op.old);
    if (digest(op.old) !== from) throw Error('Changed during backup. ' + target);
  }
  log.push({ path: file.path, before: from, after: to });
}
copy(__filename, path.join(backup, 'install.cjs'));
fs.writeFileSync(
  path.join(backup, 'manifest.json'),
  JSON.stringify({ backup: true, root, serverOnly, files: log }, null, 2),
);
console.log('Source backup', backup);
const done = [];
const replace = (src, dest) => {
  if (src === null) return fs.unlinkSync(dest);
  const tmp = dest + '.sgv-tmp-' + process.pid;
  copy(src, tmp);
  try {
    fs.renameSync(tmp, dest);
  } finally {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
  }
};
try {
  for (const op of operations) {
    const { target, from, to, source } = op;
    if ((fs.existsSync(target) ? digest(target) : null) !== from)
      throw Error('File changed during installation. ' + target);
    replace(to === null ? null : source, target);
    done.push(op);
    if ((fs.existsSync(target) ? digest(target) : null) !== to)
      throw Error('Verification failed ' + target);
  }
} catch (e) {
  for (const op of done.reverse()) {
    try {
      replace(op.from === null ? null : op.old, op.target);
    } catch (err) {
      console.error('Restore manually from backup', op.target, err.message);
    }
  }
  throw e;
}
console.log(
  'Verified source files. Database unchanged. Follow README.md for schema, build and rollback instructions.',
);
