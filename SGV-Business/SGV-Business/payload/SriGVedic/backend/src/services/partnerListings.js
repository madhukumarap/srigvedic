const { z } = require('zod');
const { check } = require('./roles');
const select = {
  id: true,
  userId: true,
  role: true,
  state: true,
  revision: true,
  draft: true,
  published: true,
  publicId: true,
  note: true,
};
async function enrich(db, rows, role) {
  const links = await db.sgvPartnerListing.findMany({
    where: { role, publicId: { in: rows.map((i) => i.id) } },
    select,
  });
  const out = [];
  for (const row of rows) {
    const l = links.find((x) => x.publicId === row.id);
    if (!l) {
      out.push(row);
      continue;
    }
    if (['ARCHIVED', 'HIDDEN'].includes(l.state)) continue;
    const d = l.published;
    let g;
    try {
      g = await check(db, l.userId, role, role === 'PUROHITH' ? d.templeId : undefined);
    } catch (e) {
      if (e.httpStatus === 403) continue;
      throw e;
    }
    if (role === 'PUROHITH') {
      const temple = await db.temple.findFirst({ where: { id: d.templeId, active: true } });
      if (
        !temple ||
        !(await db.templePandit.findFirst({ where: { templeId: d.templeId, panditId: g.panditId } }))
      )
        continue;
      const busy = await db.poojaBooking.findMany({
        where: { panditId: g.panditId, status: { in: ['PENDING', 'CONFIRMED'] } },
        select: { poojaId: true, scheduledAt: true, pooja: { select: { durationMinutes: true } } },
      });
      Object.assign(row, {
        templeId: d.templeId,
        templeName: temple.name,
        panditId: g.panditId,
        panditName: g.profile.name,
        materials: d.materials,
        instructions: d.instructions,
        slots: d.slots.filter(
          (s) =>
            Date.parse(s) > Date.now() &&
            busy.filter((b) => b.poojaId === row.id && +b.scheduledAt === Date.parse(s)).length <
              (d.capacity || 1) &&
            !busy.some(
              (b) =>
                !(b.poojaId === row.id && +b.scheduledAt === Date.parse(s)) &&
                b.scheduledAt.getTime() < Date.parse(s) + d.duration * 60000 &&
                b.scheduledAt.getTime() + (b.pooja.durationMinutes || 30) * 60000 > Date.parse(s),
            ),
        ),
      });
    }
    Object.assign(row, {
      providedBy: g.profile.name,
      experienceYears: g.profile.experience,
      providerCity: g.profile.city,
      providerLanguages: g.profile.languages,
    });
    if (role === 'TEACHER')
      Object.assign(row, {
        teacher: g.profile.name,
        batches: d.batches.map(({ name, schedule, capacity }) => ({ name, schedule, capacity })),
        start: d.start,
        end: d.end,
        syllabus: d.syllabus,
        mode: d.mode,
        language: d.language,
      });
    if (role === 'SELLER')
      Object.assign(row, {
        available: row.stock > 0,
        images: [row.imageUrl, ...(d.gallery || []).map((i) => i.url)].filter(Boolean),
        shopName: g.profile.businessName || g.profile.name,
        shipping: d.shipping,
        categoryName: d.category,
        discount: d.discount,
      });
    if (role === 'EVENT')
      Object.assign(row, {
        eventId: row.id,
        deadline: d.deadline,
        price: d.price,
        capacity: d.capacity,
        tickets: d.tickets,
        templeId: d.templeId,
        communityId: d.communityId,
      });
    if (role === 'VASTU')
      Object.assign(row, {
        serviceId: row.id,
        method: d.method,
        duration: d.duration,
        slots: d.slots,
        instructions: d.instructions,
      });
    out.push(row);
  }
  return out;
}
module.exports = { select, enrich };
