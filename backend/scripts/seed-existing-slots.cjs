// Optional upgrade for installations that already imported the earlier 310 demo rows.
require('dotenv').config();
const groups = require('../demo-data/dummy-data.json').groups;
const { resolve } = require('./seed-demo-data.cjs');
const fixtures = (name) => groups.find((g) => g.group === name).records;
const db = require('../src/lib/prisma');

async function addSlots() {
  if (process.env.NODE_ENV === 'production' || !process.argv.includes('--confirm-dev'))
    throw Error('Use an isolated development database and pass --confirm-dev.');
  const profiles = fixtures('astrologers'),
    accounts = fixtures('astrologerAccounts');
  const count = await db.$transaction(
    async (tx) => {
      const refs = new Map();
      for (const item of profiles) {
        const matching = accounts.find((a) => a.key === item.data.userId.$ref);
        const u = await tx.user.findUnique({ where: { phone: matching.data.phone } });
        if (!u || u.email !== matching.data.email || u.role !== 'CUSTOMER')
          throw Error('Expected demo account is missing. No changes applied.');
        const a = await tx.sgvAstrologer.findUnique({ where: { userId: u.id } });
        if (!a || a.name !== item.data.name) throw Error('Unexpected profile. No changes applied.');
        refs.set(item.key, a);
      }
      let created = 0;
      for (const item of fixtures('appointmentSlots')) {
        const data = resolve(item.data, refs);
        const where = { astrologerId: data.astrologerId, startsAt: data.startsAt };
        if (await tx.sgvAppointmentSlot.findFirst({ where })) continue;
        if (
          await tx.sgvConsultation.findFirst({
            where: {
              astrologerId: data.astrologerId,
              scheduledAt: data.startsAt,
              status: { in: ['PENDING', 'CONFIRMED'] },
            },
          })
        )
          continue;
        await tx.sgvAppointmentSlot.create({ data });
        created++;
      }
      return created;
    },
    { isolationLevel: 'Serializable', timeout: 30000 },
  );
  console.log('Demo appointment slots created:', count);
}
addSlots()
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
