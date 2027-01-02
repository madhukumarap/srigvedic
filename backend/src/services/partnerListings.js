const { z } = require('zod');
const { id, text, check, models, log, fail } = require('./roles');
const { prepare } = require('./astroEnrollment');
const common = z.object({
  name: text(120),
  description: text(2200),
  price: z.coerce.number().finite().min(0).max(9999999).multipleOf(0.01),
});
const forms = {
  PUROHITH: common
    .extend({
      templeId: id,
      duration: id.max(1440),
      slots: z
        .array(
          z
            .string()
            .datetime({ offset: true })
            .transform((v) => new Date(v).toISOString()),
        )
        .min(1)
        .max(180),
      materials: text(800),
      instructions: text(800),
    })
    .strict(),
  TEACHER: common
    .extend({
      syllabus: text(2000),
      language: text(80),
      mode: z.enum(['ONLINE', 'OFFLINE']),
      batches: z
        .array(z.object({ name: text(80), schedule: text(), capacity: id.max(10000) }))
        .min(1)
        .max(40),
    })
    .strict(),
  SELLER: common
    .extend({
      sku: text(75),
      stock: z.coerce.number().int().min(0).max(1000000),
      available: z.boolean(),
    })
    .strict(),
};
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
async function validate(db, g, input) {
  const d = forms[g.role].parse(input);
  if (g.role === 'PUROHITH') {
    if (
      !g.scopes.includes(d.templeId) ||
      !(await db.templePandit.findFirst({
        where: { panditId: g.panditId, templeId: d.templeId, temple: { active: true } },
      }))
    )
      throw fail(403, 'Choose an assigned temple.');
    d.slots.sort();
    if (
      !d.slots.some((s) => Date.parse(s) > Date.now()) ||
      d.slots.some((s, i) => i && Date.parse(s) - Date.parse(d.slots[i - 1]) < d.duration * 60000)
    )
      throw fail(400, 'Enter non-overlapping slots including a future date.');
  }
  if (d.batches && new Set(d.batches.map((b) => b.name)).size !== d.batches.length)
    throw fail(400, 'Use unique batch names.');
  return d;
}
async function save(db, actor, body, admin = false) {
  const { role, listingId, revision, draft, photo, partnerId } = z
    .object({
      role: z.enum(Object.keys(forms)),
      listingId: id.optional(),
      ...(admin ? { partnerId: id.optional() } : {}),
      revision: z.number().int().default(0),
      draft: z.record(z.unknown()),
      photo: text(437000).optional(),
    })
    .strict()
    .parse(body);
  const old = listingId
    ? await db.sgvPartnerListing.findFirst({
        where: { id: listingId, role, ...(admin ? {} : { userId: actor }) },
        select,
      })
    : null;
  if (!old && ((admin && !partnerId) || listingId)) throw fail(404, 'Listing not found.');
  if (
    old &&
    (old.revision !== revision ||
      !(admin ? ['DRAFT', 'CHANGES', 'REVIEW', 'LIVE'] : ['DRAFT', 'CHANGES', 'LIVE']).includes(
        old.state,
      ))
  )
    throw fail(409, 'Refresh the listing before editing.');
  if (old && partnerId && old.userId !== partnerId) throw fail(409, 'Cannot change a published owner.');
  const userId = old?.userId ?? (admin ? partnerId : actor);
  const g = await check(db, userId, role);
  const data = { draft: await validate(db, g, draft), state: admin ? 'REVIEW' : 'DRAFT', note: null };
  if (role === 'SELLER' && photo) data.photo = await prepare(photo);
  if (role === 'SELLER' && old?.publicId) {
    const current = await db.product.findUnique({ where: { id: old.publicId } });
    data.draft.baseStock = current.stock;
  }
  const result = old
    ? await db.sgvPartnerListing.update({
        where: { id: listingId },
        data: { ...data, revision: { increment: 1 } },
        select,
      })
    : await db.sgvPartnerListing.create({ data: { userId, role, ...data }, select });
  await log(db, actor, 'SAVE', 'Listing #' + result.id, 'Saved ' + data.draft.name, userId);
  return result;
}
async function action(db, actor, listingId, body, admin) {
  const { action, revision, note } = z
    .object({
      action: z.enum(
        admin
          ? ['APPROVE', 'RETURN', 'ARCHIVE', 'KEEP', 'DELETE']
          : ['SUBMIT', 'DELETE', 'REMOVE', 'DISCARD'],
      ),
      revision: id,
      note: z.string().trim().max(500).default(''),
    })
    .strict()
    .parse(body);
  const l = await db.sgvPartnerListing.findFirst({
    where: { id: listingId, ...(admin ? {} : { userId: actor }) },
  });
  if (!l) throw fail(404, 'Listing not found.');
  if (l.revision !== revision) throw fail(409, 'Refresh this listing.');
  const { publicId, userId, role, state } = l,
    model = db[models[role]];
  const g = !admin || action === 'APPROVE' ? await check(db, userId, role) : null;
  const data = { revision: { increment: 1 }, note },
    editable = ['CHANGES', 'DRAFT'].includes(state);
  if (action === 'DELETE' && (editable || (admin && state === 'REVIEW')) && !publicId) {
    await db.sgvPartnerListing.delete({ where: { id: listingId } });
    await log(db, actor, 'DELETE', 'Draft #' + listingId, l.draft.name);
    return { deleted: true };
  } else if (action === 'SUBMIT' && editable) data.state = 'REVIEW';
  else if (action === 'DISCARD' && editable && publicId)
    Object.assign(data, { state: 'LIVE', draft: l.published, photo: l.livePhoto });
  else if (action === 'RETURN' && state === 'REVIEW' && note) data.state = 'CHANGES';
  else if (action === 'REMOVE' && state === 'LIVE') data.state = 'REMOVAL';
  else if (action === 'KEEP' && state === 'REMOVAL') data.state = 'LIVE';
  else if (action === 'ARCHIVE' && publicId && state !== 'ARCHIVED') {
    if (
      role === 'TEACHER' &&
      (await db.sgvDuty.findFirst({
        where: { listingId, state: { in: ['AWAITING_PAYMENT', 'PENDING', 'CONFIRMED'] } },
      }))
    )
      throw fail(409, 'Resolve all open enrolments first.');
    await model.update({ where: { id: publicId }, data: { active: false } });
    data.state = 'ARCHIVED';
  } else if (action === 'APPROVE' && state === 'REVIEW') {
    const { baseStock, ...form } = l.draft;
    const d = await validate(db, g, form);
    const patch = { description: d.description, active: true };
    if (role === 'PUROHITH') {
      if (
        publicId &&
        (await db.poojaBooking.count({
          where: { poojaId: publicId, status: { in: ['PENDING', 'CONFIRMED'] } },
        })) &&
        (l.published.duration !== d.duration || l.published.templeId !== d.templeId)
      )
        throw fail(409, 'Resolve existing bookings before changing temple or duration.');
      Object.assign(patch, { name: d.name, durationMinutes: d.duration, price: d.price });
    } else if (role === 'TEACHER') {
      const rows = await db.sgvDuty.findMany({
        where: { listingId, state: { in: ['PENDING', 'CONFIRMED', 'AWAITING_PAYMENT'] } },
      });
      for (const r of rows) {
        const b = d.batches.find((b) => b.name === r.batch);
        if (
          !b ||
          rows.filter((a) => a.batch === r.batch && ['CONFIRMED', 'AWAITING_PAYMENT'].includes(a.state))
            .length > b.capacity
        )
          throw fail(409, 'Preserve existing batches and enrolments.');
        await log(db, actor, 'CLASS_UPDATE', d.name, b.name + ' • ' + b.schedule, r.customerId);
      }
      Object.assign(patch, { title: d.name, fee: d.price });
    } else {
      if (!l.photo && !l.livePhoto) throw fail(400, 'Return the product for an image.');
      if (publicId) {
        const current = await model.findUnique({ where: { id: publicId } });
        d.stock += current.stock - baseStock;
      }
      if (!Number.isInteger(d.stock) || d.stock < 0) throw fail(409, 'Check stock after recent orders.');
      data.livePhoto = l.photo || l.livePhoto;
      Object.assign(patch, {
        sku: d.sku,
        name: d.name,
        price: d.price,
        stock: d.stock,
        active: d.available,
        imageUrl: '/api/v1/provider-images/' + l.id,
      });
    }
    const live = publicId
      ? await model.update({ where: { id: publicId }, data: patch })
      : await model.create({ data: patch });
    Object.assign(data, { state: 'LIVE', published: d, draft: d, publicId: live.id });
  } else throw fail(409, 'Check the listing state. Give a reason for returned drafts.');
  await log(
    db,
    actor,
    action,
    'Listing #' + listingId,
    l.draft.name + ' • ' + data.state + ' ' + note,
    userId,
  );
  return db.sgvPartnerListing.update({ where: { id: listingId }, data, select });
}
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
    if (l.state === 'ARCHIVED') continue;
    const d = l.published;
    let g;
    try {
      g = await check(db, l.userId, role, d.templeId);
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
        select: { scheduledAt: true, pooja: { select: { durationMinutes: true } } },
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
            !busy.some(
              (b) =>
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
        batches: d.batches,
        syllabus: d.syllabus,
        mode: d.mode,
        language: d.language,
      });
    out.push(row);
  }
  return out;
}
module.exports = { save, action, select, enrich };
