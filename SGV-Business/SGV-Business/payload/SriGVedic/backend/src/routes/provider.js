const { z } = require('zod');
const { auth, allow } = require('../middleware/auth');
const {
  role,
  id,
  text,
  check,
  log,
  fail,
  tx,
  apply,
  decide,
  proof,
  models,
} = require('../services/roles');
const listings = require('../services/partnerListings');
const duties = require('../services/duties');
const office = require('../services/office');
const only = allow('SUPER_ADMIN'),
  customer = allow('CUSTOMER'),
  sites = allow('SUPER_ADMIN', 'TEMPLE_ADMIN'),
  finance = allow('SUPER_ADMIN', 'FINANCE_ADMIN');
const run = (fn) => async (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  try {
    const data = await fn(req, res);
    if (!res.headersSent) res.json(data);
  } catch (e) {
    if (e instanceof z.ZodError)
      return res
        .status(400)
        .json({ message: 'Check ' + (e.issues[0].path.join('.') || 'the form') + '.' });
    if (e.httpStatus) return res.status(e.httpStatus).json({ message: e.message });
    if (['P2002', 'P2034'].includes(e.code))
      return res.status(409).json({ message: 'Duplicate or conflicting update. Refresh and retry.' });
    next(e);
  }
};
async function workspace(db, userId, key) {
  const g = await check(db, userId, key);
  const data = { grant: g, tasks: await duties.tasks(db, g) };
  if (models[key]) {
    data.listings = await db.sgvPartnerListing.findMany({
      where: { role: key, userId, state: { not: 'ARCHIVED' } },
      select: listings.select,
      orderBy: { id: 'desc' },
    });
    if (key === 'SELLER')
      for (const l of data.listings)
        if (l.publicId)
          l.inventory = (await db.product.findUnique({ where: { id: l.publicId } }))?.stock;
  }
  if (['PUROHITH', 'TEMPLE'].includes(key))
    data.temples = await db.temple.findMany({
      where: { id: { in: g.scopes }, active: true },
      select: { name: true, id: true },
    });
  if (key === 'LODGE') {
    const facilities = await db.sgvFacility.findMany({ where: { id: { in: g.scopes }, active: true } });
    data.facilities = facilities;
    const links = await db.sgvRoomLink.findMany({
      where: { facilityId: { in: facilities.map((f) => f.id) } },
    });
    const rooms = await db.templeRoom.findMany({
      where: { id: { in: links.map((l) => l.roomId) }, active: true },
      select: {
        name: true,
        capacity: true,
        id: true,
        templeId: true,
        type: true,
        pricePerNight: true,
        description: true,
      },
    });
    data.rooms = rooms.flatMap((r) => {
      const l = links.find((x) => x.roomId === r.id),
        f = facilities.find((p) => p.id === l.facilityId && p.templeId === r.templeId);
      return f ? [{ ...r, ...l, facility: f.name }] : [];
    });
  }
  return data;
}
async function overview(db, user) {
  const result = {};
  if (user.role === 'SUPER_ADMIN') {
    result.grants = await db.sgvRoleGrant.findMany({ orderBy: { updatedAt: 'desc' } });
    result.listings = await db.sgvPartnerListing.findMany({
      where: { state: { not: 'ARCHIVED' } },
      select: listings.select,
      orderBy: { updatedAt: 'desc' },
    });

    result.activity = await db.sgvActivity.findMany({ orderBy: { id: 'desc' }, take: 200 });
    result.pandits = await db.pandit.findMany({
      where: { active: true },
      select: { id: true, name: true },
    });
  }
  if (['SUPER_ADMIN', 'TEMPLE_ADMIN'].includes(user.role)) {
    result.temples = await db.temple.findMany({ select: { id: true, name: true, active: true } });
    result.details = await db.sgvTempleInfo.findMany();
    result.rooms = await db.templeRoom.findMany({
      select: {
        id: true,
        name: true,
        templeId: true,
        active: true,
        pricePerNight: true,
        capacity: true,
        type: true,
        description: true,
      },
    });
    result.links = await db.sgvRoomLink.findMany();
    result.facilities = await db.sgvFacility.findMany();
  }
  if (['SUPER_ADMIN', 'FINANCE_ADMIN'].includes(user.role)) {
    result.payments = await db.payment.findMany({ orderBy: { id: 'desc' }, take: 300 });
    result.refunds = await db.sgvRefundCase.findMany({ orderBy: { id: 'desc' }, take: 200 });
  }
  await office.addOffice(db, result, user);
  return result;
}
module.exports = (r, db) => {
  const post = (path, fn) =>
    r.post(
      '/provider/' + path,
      auth,
      customer,
      run((q) => tx(db, (t) => fn(t, q))),
    );
  const admin = (path, access, fn) =>
    r.post(
      '/admin/partners/' + path,
      auth,
      access,
      run((q) => tx(db, (t) => fn(t, q))),
    );
  r.get(
    '/service-providers/:role',
    run(async (q) => {
      const k = z.enum(['EVENT', 'VASTU']).parse(q.params.role);
      const grants = await db.sgvRoleGrant.findMany({
        where: { role: k, state: 'APPROVED' },
        select: { id: true, userId: true, profile: true },
        orderBy: { id: 'asc' },
      });
      const active = new Set(
        (
          await db.user.findMany({
            where: { role: 'CUSTOMER', isActive: true, id: { in: grants.map((g) => g.userId) } },
            select: { id: true },
          })
        ).map((u) => u.id),
      );
      return grants
        .filter((g) => active.has(g.userId))
        .map(({ id, profile: p }) => ({
          id,
          name: p.name,
          city: p.city,
          expertise: p.expertise,
          experience: p.experience,
          languages: p.languages,
        }));
    }),
  );
  r.get(
    '/provider/me',
    auth,
    customer,
    run(async (q) => ({
      id: q.user.id,
      name: q.user.name,
      roles: await db.sgvRoleGrant.findMany({ where: { userId: q.user.id } }),
    })),
  );
  r.post(
    '/provider/apply',
    auth,
    customer,
    require('express-rate-limit')({
      windowMs: 60000,
      limit: 15,
      keyGenerator: (q) => String(q.user.id),
    }),
    run((q) => apply(db, q.user, q.body)),
  );
  r.get(
    '/provider/workspace/:role',
    auth,
    customer,
    run((q) => tx(db, (t) => workspace(t, q.user.id, role.parse(q.params.role)))),
  );
  const business = require('../services/business');
  r.get(
    '/provider/business/:role',
    auth,
    customer,
    run((q) => business.view(db, q.user.id, role.parse(q.params.role))),
  );
  r.get(
    '/admin/partners/business',
    auth,
    only,
    run((q) => business.view(db, q.user.id)),
  );
  post('business', (t, q) => business.save(t, q.user.id, q.body));
  admin('business', only, (t, q) => business.save(t, q.user.id, q.body, true));
  post('temple-access', (t, q) => business.link(t, q.user.id, q.body));
  post('progress', (t, q) => business.perform(t, q.user.id, q.body));
  admin('progress', only, (t, q) => business.perform(t, q.user.id, q.body, true));
  post('business-profile', async (t, q) => {
    const {
      role: k,
      name,
      description,
    } = z.object({ role, name: text(120), description: text(500) }).parse(q.body);
    const g = await check(t, q.user.id, k);
    await log(t, q.user.id, 'PROFILE', k, 'Updated business information.');
    return t.sgvRoleGrant.update({
      where: { id: g.id },
      data: { profile: { ...g.profile, businessName: name, description }, revision: { increment: 1 } },
    });
  });
  const upgrade = () => {
    throw fail(409, 'Update the app to use the new business editor.');
  };
  post('listings', upgrade);
  post('listings/:id', upgrade);
  post('tasks/:id', (t, q) => business.perform(t, q.user.id, { ...q.body, taskId: q.params.id }));
  post('room/:id', async (t, q) => {
    const roomId = id.parse(q.params.id);
    const l = await t.sgvRoomLink.findUnique({ where: { roomId } });
    if (!l) throw fail(404, 'Room unavailable.');
    await check(t, q.user.id, 'LODGE', l.facilityId);
    const readiness = z.enum(['READY', 'CLEANING', 'BLOCKED']).parse(q.body.readiness);
    const f = await t.sgvFacility.findFirst({ where: { id: l.facilityId, active: true } });
    if (
      l.readiness === 'OCCUPIED' ||
      !f ||
      !(await t.templeRoom.findFirst({ where: { id: roomId, active: true, templeId: f.templeId } }))
    )
      throw fail(409, 'Room occupied or closed.');
    await log(t, q.user.id, 'ROOM', 'Room #' + roomId, readiness);
    return t.sgvRoomLink.update({ where: { roomId }, data: { readiness } });
  });
  r.get(
    '/provider-images/:id',
    run(async (q, res) => {
      const l = await db.sgvPartnerListing.findFirst({
        where: { id: id.parse(q.params.id), role: 'SELLER', state: { not: 'ARCHIVED' } },
        select: { publicId: true, livePhoto: true },
      });
      if (!l?.livePhoto || !(await db.product.findFirst({ where: { id: l.publicId, active: true } })))
        throw fail(404, 'Image unavailable.');
      res.type('image/jpeg').send(Buffer.from(l.livePhoto));
    }),
  );
  r.get(
    '/admin/partners',
    auth,
    allow('SUPER_ADMIN', 'FINANCE_ADMIN', 'TEMPLE_ADMIN'),
    run((q) => overview(db, q.user)),
  );
  r.get(
    '/admin/partners/review/:id/:view',
    auth,
    only,
    run(async (q) => {
      const view = z
        .enum(['summary', 'bank', 'identity', 'certificate', 'product'])
        .parse(q.params.view);
      const key = id.parse(q.params.id);
      if (view === 'product') {
        const l = await db.sgvPartnerListing.findUnique({ where: { id: key }, select: { photo: true } });
        if (!l?.photo) throw fail(404, 'No product image.');
        return { data: Buffer.from(l.photo).toString('base64') };
      }
      return { data: await proof(db, q.user.id, key, view) };
    }),
  );
  admin('decision', only, (t, q) => decide(t, q.user.id, q.body));
  admin('listing/:id', only, upgrade);
  admin('edit', only, upgrade);
  admin('assign/:id', only, (t, q) => duties.assign(t, q.user.id, id.parse(q.params.id), q.body));
  admin('temple', sites, async (t, q) => {
    const data = z.object({ templeId: id, timings: text(), seva: text(1800) }).parse(q.body);
    if (!(await t.temple.findUnique({ where: { id: data.templeId } })))
      throw fail(404, 'Unknown temple.');
    await log(t, q.user.id, 'UPDATE', 'Temple #' + data.templeId, 'Timings and seva');
    return t.sgvTempleInfo.upsert({ where: { templeId: data.templeId }, create: data, update: data });
  });
  r.get(
    '/admin/partners/stays',
    auth,
    sites,
    run((q) => office.stays(db, q.user, q.query)),
  );
  admin('room', sites, (t, q) => office.room(t, q.user.id, q.body));
  admin('manage', only, (t, q) => office.manage(t, q.user.id, q.body));
  admin('astrologer', only, (t, q) => office.astro(t, q.user.id, q.body));
  admin('quote/:id', only, async (t, q) => {
    const { fee } = z
      .object({ fee: z.number().min(0).max(9999999).multipleOf(0.01) })
      .strict()
      .parse(q.body);
    const task = await t.sgvDuty.findUnique({ where: { id: id.parse(q.params.id) } });
    if (
      !task ||
      task.kind !== 'SERVICE' ||
      task.state !== 'PENDING' ||
      task.listingId ||
      !(await t.sgvServiceRequest.findFirst({ where: { id: task.recordId, status: 'PENDING' } }))
    )
      throw fail(409, 'Only open custom requests may be quoted.');
    await log(t, q.user.id, 'QUOTE', task.info.title, 'Proposed fee ₹' + fee, task.customerId);
    return t.sgvDuty.update({ where: { id: task.id }, data: { info: { ...task.info, fee } } });
  });
  admin('facility', sites, async (t, q) => {
    const { facilityId, ...data } = z
      .object({
        facilityId: id.optional(),
        templeId: id,
        name: text(),
        address: text(500),
        active: z.boolean(),
      })
      .parse(q.body);
    if (!(await t.temple.findFirst({ where: { id: data.templeId, active: true } })))
      throw fail(400, 'Select an active temple.');
    if (
      facilityId &&
      !(await t.sgvFacility.findFirst({ where: { id: facilityId, templeId: data.templeId } }))
    )
      throw fail(409, 'Lodges cannot be moved between temples.');
    if (facilityId && !data.active)
      await office.ensureFree(
        t,
        (await t.sgvRoomLink.findMany({ where: { facilityId } })).map((l) => l.roomId),
      );
    await log(t, q.user.id, 'LODGE', data.name, 'Updated lodge');
    return facilityId
      ? t.sgvFacility.update({ where: { id: facilityId }, data })
      : t.sgvFacility.create({ data });
  });
  admin('link-room', sites, async (t, q) => {
    const data = z.object({ roomId: id, facilityId: id }).parse(q.body);
    const f = await t.sgvFacility.findFirst({ where: { id: data.facilityId, active: true } });
    if (
      !f ||
      !(await t.templeRoom.findFirst({ where: { id: data.roomId, templeId: f.templeId, active: true } }))
    )
      throw fail(400, 'Select an active room at this temple.');
    if ((await t.sgvRoomLink.findUnique({ where: { roomId: data.roomId } }))?.readiness === 'OCCUPIED')
      throw fail(409, 'Check out first.');
    const prev = await t.sgvRoomLink.findUnique({ where: { roomId: data.roomId } });
    if (prev?.facilityId === f.id) return prev;
    if (prev) await office.ensureFree(t, [data.roomId]);
    const owner = await office.owner(t, f.id);
    const l = await t.sgvRoomLink.upsert({ where: { roomId: data.roomId }, create: data, update: data });
    await t.sgvDuty.updateMany({
      where: { kind: 'ROOM', itemId: data.roomId, state: 'PENDING' },
      data: { scopeId: f.id, userId: owner?.userId || null },
    });
    await log(t, q.user.id, 'LINK', f.name, 'Room #' + data.roomId);
    return l;
  });
  r.get(
    '/activity/my',
    auth,
    customer,
    run(async (q) => {
      const userId = q.user.id;
      return {
        updates: await db.sgvActivity.findMany({
          where: { userId },
          select: { id: true, action: true, reference: true, message: true, createdAt: true },
          orderBy: { id: 'desc' },
          take: 150,
        }),
        payments: await db.payment.findMany({
          where: { userId },
          select: {
            id: true,
            poojaBookingId: true,
            roomBookingId: true,
            serviceRequestId: true,
            amount: true,
            status: true,
            providerPaymentId: true,
            createdAt: true,
          },
          orderBy: { id: 'desc' },
          take: 100,
        }),
      };
    }),
  );
  r.post(
    '/admin/partners/refund',
    auth,
    finance,
    run(async (q) => {
      const { paymentId, reference } = z
        .object({ paymentId: id, reference: z.string().regex(/^rfnd_[a-zA-Z0-9]{5,75}$/) })
        .parse(q.body);
      const p = await db.payment.findFirst({ where: { id: paymentId, status: 'CAPTURED' } });
      if (!p?.providerPaymentId) throw fail(409, 'Select a captured payment.');
      const Razorpay = require('razorpay');
      const rp = new Razorpay({
        key_id: process.env.RAZORPAY_KEY_ID,
        key_secret: process.env.RAZORPAY_KEY_SECRET,
      });
      const refund = await rp.refunds.fetch(reference);
      if (
        refund.id !== reference ||
        refund.payment_id !== p.providerPaymentId ||
        refund.status !== 'processed' ||
        Number(refund.amount) !== Math.round(Number(p.amount) * 100)
      )
        throw fail(409, 'No matching processed full refund.');
      return tx(db, async (t) => {
        const changed = await t.payment.updateMany({
          where: { id: p.id, status: 'CAPTURED', providerPaymentId: p.providerPaymentId },
          data: { status: 'REFUNDED' },
        });
        if (!changed.count) throw fail(409, 'Refresh payment status.');
        if (p.serviceRequestId) {
          await t.sgvServiceRequest.updateMany({
            where: { id: p.serviceRequestId, status: { in: ['PENDING', 'CONFIRMED'] } },
            data: { status: 'CANCELLED' },
          });
          await t.sgvDuty.updateMany({
            where: {
              recordId: p.serviceRequestId,
              kind: 'SERVICE',
              state: { in: ['CONFIRMED', 'AWAITING_PAYMENT'] },
            },
            data: { state: 'CANCELLED' },
          });
        }
        await log(t, q.user.id, 'REFUND', 'Payment #' + p.id, 'Refund confirmed by Razorpay.', p.userId);
        return t.sgvRefundCase.create({
          data: { target: 'Payment #' + p.id, actorId: q.user.id, reference, amount: p.amount },
        });
      });
    }),
  );
};
