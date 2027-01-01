// Make open work available in the admin queue without changing source rows or sending historical alerts.
const work = require('../src/services/duties');
module.exports = async function link(db) {
  for (const [kind, model, include] of [
    ['POOJA', 'poojaBooking', { pooja: true }],
    ['ROOM', 'roomBooking', { room: true }],
    ['SERVICE', 'sgvServiceRequest', undefined],
  ]) {
    let cursor = 0,
      count = 0;
    while (true) {
      const rows = await db[model].findMany({
        where: { id: { gt: cursor }, status: { in: ['PENDING', 'CONFIRMED'] } },
        orderBy: { id: 'asc' },
        take: 100,
        include,
      });
      if (!rows.length) break;
      for (const r of rows) {
        cursor = r.id;
        if (kind === 'SERVICE' && !work.byKind[r.kind]) continue;
        const linked = await db.$transaction(
          async (t) => {
            if (await t.sgvDuty.findFirst({ where: { kind, recordId: r.id } })) return false;
            if (kind === 'ROOM') await work.room(t, r, r.room, true);
            else if (kind === 'POOJA') await work.pooja(t, r, r.pooja, true);
            else await work.service(t, r, {}, true);
            return true;
          },
          { isolationLevel: 'Serializable' },
        );
        if (linked) count++;
      }
    }
    console.log(kind + ' active records linked', count);
  }
};
