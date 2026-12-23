/* Sri G Vedic demo fixtures. No live OTPs or payments. Default: dry run.
 * Requires the original schema AND the Sgv extension models. Copy this file
 * and ../demo-data/dummy-data.json into the existing backend.
 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const dataset = JSON.parse(
  fs.readFileSync(path.join(__dirname, '../demo-data/dummy-data.json'), 'utf8'),
);
const groups = dataset.groups;
const indiaDay = new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
const base = Date.parse(indiaDay + 'T00:00:00.000Z');
const total = groups.reduce((n, g) => n + g.records.length, 0);

function resolve(value, records) {
  if (Array.isArray(value)) return value.map((x) => resolve(x, records));
  if (value && typeof value === 'object') {
    if ('$ref' in value) {
      const row = records.get(value.$ref);
      if (!row) throw Error('Unresolved reference: ' + value.$ref);
      const f = value.$field || 'id';
      if (row[f] === undefined) throw Error('Reference ' + value.$ref + ' has no ' + f);
      return row[f];
    }
    if ('$days' in value)
      return new Date(base + (Number(value.$days) * 24 + Number(value.hour || 0)) * 3600000);
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolve(v, records)]));
  }
  return value;
}
function validateFixture() {
  const seen = new Map();
  for (const g of groups) {
    assert.ok(g.records.length >= 10, g.group + ' must contain 10+ records');
    for (const r of g.records) {
      assert.ok(!seen.has(r.key), 'Duplicate fixture key ' + r.key);
      const data = resolve(r.data, seen);
      seen.set(r.key, { id: seen.size + 1, ...data });
    }
  }
  assert.equal(seen.size, total);
  return seen;
}
const aliases = {
  name: ['name', 'title'],
  title: ['title', 'name'],
  nameKn: ['nameKn', 'titleKn'],
  titleKn: ['titleKn', 'nameKn'],
  categoryId: ['categoryId', 'productCategoryId'],
  productCategoryId: ['productCategoryId', 'categoryId'],
  rahukala: ['rahukala', 'rahuKalam'],
  rahuKalam: ['rahuKalam', 'rahukala'],
  fee: ['fee', 'price'],
  price: ['price', 'fee'],
  venue: ['venue', 'place', 'address'],
  place: ['place', 'city', 'venue'],
  startsAt: ['startsAt', 'startDate'],
  endsAt: ['endsAt', 'endDate'],
};
const delegate = (name) => name[0].toLowerCase() + name.slice(1);
function adapter(datamodel) {
  const models = new Map(datamodel.models.map((m) => [m.name, m]));
  const enums = new Map(
    datamodel.enums.map((e) => [e.name, e.values.map((v) => (typeof v === 'string' ? v : v.name))]),
  );
  const omitted = new Set();
  function adapt(model, input) {
    const m = models.get(model);
    if (!m)
      throw Error(
        'Missing Prisma model ' + model + '. Install your existing schema and extension first.',
      );
    const fields = new Map(m.fields.filter((f) => f.kind !== 'object').map((f) => [f.name, f]));
    const data = {};
    for (const [key, value] of Object.entries(input)) {
      // Preserve directly supported field names, otherwise use an explicit alias.
      const target = (fields.has(key) ? [key] : aliases[key] || []).find((k) => fields.has(k));
      if (!target) {
        omitted.add(model + '.' + key);
        continue;
      }
      if (target !== key && Object.prototype.hasOwnProperty.call(input, target)) continue;
      const f = fields.get(target);
      let v = value;
      if (v === null) {
        if (f.isRequired) throw Error(model + '.' + target + ' cannot be null');
        data[target] = null;
        continue;
      }
      if (f.kind === 'enum') {
        const members = enums.get(f.type) || [];
        if (!members.includes(v)) {
          if (!f.isRequired || f.hasDefaultValue) {
            omitted.add(model + '.' + target + ' (unsupported optional enum value)');
            continue;
          }
          throw Error(model + '.' + target + ' requires a valid ' + f.type + ' value; got ' + v);
        }
      } else if (f.type === 'Int' || f.type === 'BigInt' || f.type === 'Float' || f.type === 'Decimal') {
        const n = Number(v);
        if (
          !Number.isFinite(n) ||
          (f.type === 'Int' && !Number.isSafeInteger(n)) ||
          (f.type === 'BigInt' && !Number.isSafeInteger(n))
        ) {
          if (!f.isRequired || f.hasDefaultValue) {
            omitted.add(model + '.' + target + ' (incompatible optional type)');
            continue;
          }
          throw Error(model + '.' + target + ' requires numeric data');
        }
        v = f.type === 'BigInt' ? BigInt(n) : f.type === 'Decimal' ? String(n) : n;
      } else if (f.type === 'DateTime') {
        v = v instanceof Date ? v : new Date(v);
        if (!Number.isFinite(v.getTime())) throw Error('Invalid date ' + model + '.' + target);
      } else if (f.type === 'String') {
        if (typeof v === 'object' && !(v instanceof Date)) v = JSON.stringify(v);
        else v = String(v);
      } else if (f.type === 'Boolean' && typeof v !== 'boolean')
        throw Error(model + '.' + target + ' needs a boolean');
      if (f.isList && !Array.isArray(v)) throw Error(model + '.' + target + ' requires a list');
      data[target] = v;
    }
    const required = m.fields.filter(
      (f) => f.kind !== 'object' && !f.isList && f.isRequired && !f.hasDefaultValue && !f.isUpdatedAt,
    );
    for (const f of required)
      if (data[f.name] === undefined)
        throw Error(
          'Required field ' +
            model +
            '.' +
            f.name +
            ' not in sample data. Add it to dummy-data.json for your schema.',
        );
    return data;
  }
  return { adapt, omitted };
}
async function main({
  apply = process.argv.includes('--apply'),
  confirm = process.argv.includes('--confirm-dev'),
} = {}) {
  const synthetic = validateFixture();
  console.log(
    'Fixture validation passed:',
    groups.length,
    'groups,',
    total,
    'records. All symbolic relationships resolve.',
  );
  if (process.argv.includes('--validate-json')) return;
  require('dotenv').config();
  if (apply && (!confirm || process.env.NODE_ENV === 'production')) {
    throw Error(
      'Refusing writes. Use a TEST/DEV database only and explicitly pass --apply --confirm-dev. NODE_ENV=production is blocked.',
    );
  }
  const { Prisma, PrismaClient } = require('../src/lib/client').get();
  if (!Prisma.dmmf?.datamodel)
    throw Error('Run npx prisma generate using your actual installed schema.');
  const { adapt, omitted } = adapter(Prisma.dmmf.datamodel);
  // Preflight every row against actual generated Prisma model metadata. No DB writes.
  for (const g of groups) for (const r of g.records) adapt(g.model, resolve(r.data, synthetic));
  console.log('Schema preflight passed.');
  if (omitted.size) console.log('Unsupported optional/source fields omitted:', [...omitted].join(', '));
  if (!apply) {
    console.log(
      'DRY RUN ONLY. No database connection or writes. To seed an isolated development DB: node scripts/seed-demo-data.cjs --apply --confirm-dev',
    );
    return;
  }
  const db = new PrismaClient();
  const inserted = new Map();
  try {
    const counts = await db.$transaction(
      async (tx) => {
        // Demo phone numbers cannot pass this project's Indian mobile validation. Do not use real phone numbers here.
        const phones = groups
          .filter((g) => g.model === 'User')
          .flatMap((g) => g.records.map((r) => r.data.phone));
        const collision = await tx.user.findFirst({
          where: { phone: { in: phones } },
          select: { id: true },
        });
        if (collision)
          throw Error(
            'Demo users already exist or numbers collide; refusing duplicate seed. Use a fresh isolated DB.',
          );
        let created = 0,
          skipped = 0;
        for (const g of groups) {
          const model = tx[delegate(g.model)];
          if (!model) throw Error('Missing Prisma delegate ' + delegate(g.model));
          for (const r of g.records) {
            const input = adapt(g.model, resolve(r.data, inserted));
            if (g.model === 'PanchangaDaily') {
              // Never overwrite existing daily Panchanga entries.
              const existing = await model.findFirst({ where: { date: input.date } });
              if (existing) {
                inserted.set(r.key, existing);
                skipped++;
                continue;
              }
            }
            const row = await model.create({ data: input });
            inserted.set(r.key, row);
            created++;
            if (g.model === 'SgvShopOrder' && row.status !== 'CANCELLED') {
              // The normal checkout reserves stock. Mirror it for these demo orders.
              for (const item of input.items) {
                const updated = await tx.product.updateMany({
                  where: { id: item.productId, stock: { gte: item.quantity } },
                  data: { stock: { decrement: item.quantity } },
                });
                if (updated.count !== 1) throw Error('Insufficient demo stock for ' + item.name);
              }
            }
          }
          console.log('Prepared ' + g.group + ': ' + g.records.length + ' fixtures');
        }
        return { created, skipped };
      },
      { timeout: 120000, maxWait: 10000, isolationLevel: 'Serializable' },
    );
    console.log(
      'Seed committed:',
      counts.created,
      'created;',
      counts.skipped,
      'existing Panchanga dates skipped (never overwritten).',
    );
  } finally {
    await db.$disconnect();
  }
}
if (require.main === module)
  main().catch((e) => {
    console.error('DEMO SEED FAILED:', e.message);
    process.exitCode = 1;
  });
module.exports = { main, validateFixture, resolve, adapter };
