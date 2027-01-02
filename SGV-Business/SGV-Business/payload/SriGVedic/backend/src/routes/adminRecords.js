const enrollment = require('../services/astroEnrollment');
// The dashboard sends changed fields only, including when configured to use PUT.
const { z } = require('zod');
const { allow } = require('../middleware/auth');
const { publicUser } = require('../lib/authTokens');
const adminFields = require('../lib/adminFields');
const shop = require('../services/shop');
const trash = require('../services/adminTrash');
const { checkPermanentDelete } = require('../services/adminDeletion');

const all = ['SUPER_ADMIN', 'CONTENT_ADMIN', 'TEMPLE_ADMIN', 'STORE_ADMIN', 'FINANCE_ADMIN'];
const content = ['SUPER_ADMIN', 'CONTENT_ADMIN'];
const superOnly = ['SUPER_ADMIN'];
const catalog = (model, flag = 'active', roles = all) => ({ model, flag, roles, permanent: true });
const workflow = (model, extra = {}) => ({ model, roles: all, ...extra });
const resources = {
  users: { model: 'user', flag: 'isActive', roles: superOnly },
  products: catalog('product'),
  temples: catalog('temple'),
  pandits: catalog('pandit'),
  poojas: catalog('pooja'),
  rooms: catalog('templeRoom'),
  courses: catalog('course'),
  publications: catalog('publication'),
  services: catalog('service'),
  events: catalog('communityEvent'),
  panchanga: catalog('panchangaDaily', 'published'),
  directoryLinks: catalog('sgvDirectoryLink', 'active', content),
  communities: { model: 'sgvCommunity', flag: 'active', roles: content },
  communityPosts: { model: 'sgvCommunityPost', flag: 'active', roles: content },
  astrologers: { model: 'sgvAstrologer', flag: 'active', roles: content },
  orders: workflow('order', { payment: 'orderId' }),
  poojaBookings: workflow('poojaBooking', { payment: 'poojaBookingId' }),
  roomBookings: workflow('roomBooking', { payment: 'roomBookingId' }),
  consultations: workflow('sgvConsultation', { roles: content }),
  serviceRequests: workflow('sgvServiceRequest', { roles: [...content, 'TEMPLE_ADMIN'] }),
  shopOrders: workflow('sgvShopOrder', { roles: ['SUPER_ADMIN', 'STORE_ADMIN'] }),
};
const userEdit = z
  .object({
    name: z.string().trim().min(2).max(120),
    email: z.string().trim().email().max(191).nullable(),
    place: z.string().trim().max(191).nullable(),
    age: z.number().int().min(1).max(120).nullable(),
    isActive: z.boolean(),
  })
  .partial()
  .strict();
const reviewEdit = z
  .object({
    approved: z.boolean(),
    active: z.boolean(),
    identityChecked: z.boolean().default(false),
    panditId: z.number().int().positive().max(2147483647).optional(),
    createPandit: z.boolean().optional(),
    panditChecked: z.boolean().optional(),
    revision: z.number().int().min(0),
    reviewNote: z.string().trim().max(500).nullish(),
  })
  .strict();
const statusEdit = z.object({ status: z.string().min(1).max(32) }).strict();
const visibility = z.object({ active: z.boolean() }).strict();
const open = { in: ['PENDING', 'CONFIRMED'] };
const orderSteps = {
  PENDING: ['PROCESSING', 'CANCELLED'],
  PAID: ['PROCESSING'],
  PROCESSING: ['SHIPPED', 'CANCELLED'],
  SHIPPED: ['DELIVERED'],
};
const consultationFields = {
  id: true,
  customerId: true,
  astrologerId: true,
  topic: true,
  status: true,
  scheduledAt: true,
  createdAt: true,
};
const fail = shop.fail;
function validId(value) {
  if (!/^[1-9]\d*$/.test(value) || Number(value) > 2147483647)
    throw fail(400, 'Use a valid positive record ID.');
  return Number(value);
}
async function checkAppointments(tx, where) {
  if (await tx.sgvConsultation.findFirst({ where: { ...where, status: open }, select: { id: true } }))
    throw fail(409, 'Complete or cancel the open consultations before deactivating this account.');
}
async function changeUser(tx, id, actor, data) {
  const target = await tx.user.findUnique({ where: { id }, select: { role: true } });
  if (!target) throw fail(404, 'Account not found.');
  if (id === actor.id || target.role === 'SUPER_ADMIN')
    throw fail(403, 'Your own account and other Super Admin accounts are protected.');
  if (data.isActive === false) {
    await checkAppointments(tx, { customerId: id });
    const provider = await tx.sgvAstrologer.findUnique({
      where: { userId: id },
      select: { id: true },
    });
    if (provider) {
      await checkAppointments(tx, { astrologerId: provider.id });
      await tx.sgvAstrologer.update({ where: { id: provider.id }, data: { available: false } });
    }
  }
  return publicUser(await tx.user.update({ where: { id }, data }));
}
async function changeAstrologer(tx, id, actor, input) {
  const a = await tx.sgvAstrologer.findUnique({ where: { id } });
  if (!a) throw fail(404, 'Profile not found.');
  const review = await tx.sgvPartnerReview.findUnique({ where: { astrologerId: id } });
  // DELETE disables the current application. PATCH/PUT must match the reviewed revision.
  if (input && (review?.revision ?? 0) !== input.revision)
    throw fail(409, 'The application changed. Refresh and review it again.');
  const active = input?.active ?? false;
  const approved = active && input?.approved === true;
  if (!approved) await checkAppointments(tx, { astrologerId: id });
  if (approved && !a.approved && (!review || !input.identityChecked))
    throw fail(400, 'Review the identity proof in person before approval.');
  if (review) {
    const change = await tx.sgvPartnerReview.updateMany({
      where: { astrologerId: id, revision: review.revision },
      data: {
        reviewedAt: new Date(),
        reviewedBy: actor.id,
        revision: { increment: 1 },
        ...(input ? { reviewNote: approved ? null : input.reviewNote || null } : {}),
      },
    });
    if (!change.count) throw fail(409, 'Application changed. Refresh and try again.');
  }
  if (
    input &&
    active &&
    !approved &&
    !input.reviewNote &&
    (await tx.sgvAstroEnrollment.findUnique({
      where: { astrologerId: id },
      select: { astroId: true },
    }))
  )
    throw fail(400, 'Provide a correction note for the applicant.');
  await enrollment.decision(tx, a, input, approved, enrollment.mapping);
  return tx.sgvAstrologer.update({
    where: { id },
    data: { approved, active, ...(!approved ? { available: false } : {}) },
  });
}
async function changeStatus(tx, key, id, status, canTransition, actor) {
  const { model, payment } = resources[key];
  const select = key === 'consultations' ? consultationFields : { id: true, status: true };
  const current = await tx[model].findUnique({ where: { id }, select });
  if (!current) throw fail(404, 'Record not found.');
  const valid =
    key === 'orders'
      ? orderSteps[current.status]?.includes(status)
      : canTransition(current.status, status);
  if (!valid)
    throw fail(409, 'This status change is unavailable. Refresh and check the current status.');
  if (
    payment &&
    status === 'CANCELLED' &&
    (await tx.payment.findFirst({
      where: { [payment]: id, status: { in: ['CREATED', 'AUTHORIZED', 'CAPTURED'] } },
      select: { id: true },
    }))
  )
    throw fail(409, 'Review the payment and any refund before cancelling.');
  if (['poojaBookings', 'roomBookings'].includes(key) && ['CONFIRMED', 'COMPLETED'].includes(status)) {
    const row = await tx[model].findUnique({ where: { id } });
    if (
      Number(row.amount) > 0 &&
      !(await tx.payment.findFirst({
        where: { [payment]: id, userId: row.userId, status: 'CAPTURED', amount: row.amount },
      }))
    )
      throw fail(409, 'Verify this booking payment before confirmation or completion.');
  }
  if (key === 'consultations' && current.scheduledAt) {
    if (status === 'CONFIRMED' && current.scheduledAt <= new Date())
      throw fail(409, 'The appointment has already passed.');
    if (status === 'COMPLETED' && current.scheduledAt > new Date())
      throw fail(409, 'The appointment has not started yet.');
  }
  if (
    key === 'roomBookings' &&
    (await tx.sgvDuty.findFirst({ where: { kind: 'ROOM', recordId: id, state: 'CHECKED_IN' } }))
  )
    throw fail(409, 'Check out the guest first.');
  if (key === 'serviceRequests') await require('../services/enrolments').protect(tx, id, status);
  const result = await tx[model].updateMany({
    where: { id, status: current.status },
    data: { status },
  });
  if (!result.count) throw fail(409, 'The record changed. Refresh and try again.');
  if (['poojaBookings', 'roomBookings', 'serviceRequests'].includes(key)) {
    const row = await tx[model].findUnique({ where: { id } });
    const kind = { poojaBookings: 'POOJA', roomBookings: 'ROOM', serviceRequests: 'SERVICE' }[key];
    await require('../services/roles').log(tx, actor, status, kind + ' #' + id, status, row.userId);
    if (['CANCELLED', 'COMPLETED'].includes(status))
      await tx.sgvDuty.updateMany({ where: { recordId: id, kind }, data: { state: status } });
  }
  if (key === 'consultations' && status === 'CANCELLED') {
    await tx.sgvAppointmentSlot.updateMany({
      where: {
        astrologerId: current.astrologerId,
        consultationId: id,
        state: 'BOOKED',
        startsAt: { gt: new Date() },
      },
      data: { state: 'OPEN', consultationId: null },
    });
  }
  return tx[model].findUnique({ where: { id }, ...(key === 'consultations' ? { select } : {}) });
}

function register(r, db, { auth, wrap, linkSchema, canTransition }) {
  async function changeTrash(req, res) {
    const { resource: key } = req.params;
    if (!Object.hasOwn(resources, key)) throw fail(404, 'Unknown admin resource.');
    const config = resources[key];
    const id = validId(req.params.id);
    const removing = req.method === 'DELETE';
    if (
      Object.keys(req.query).some((name) => name !== 'confirmId') ||
      ((removing || req.query.confirmId !== undefined) && req.query.confirmId !== String(id))
    )
      throw fail(400, 'Confirm the selected record ID.');
    const result = await db.$transaction(async (tx) => {
      const partnerKey = {
        poojas: 'PUROHITH',
        courses: 'TEACHER',
        products: 'SELLER',
        temples: 'TEMPLE',
        rooms: 'ROOM',
        events: 'EVENT',
        services: 'VASTU',
        communities: 'COMMUNITY',
      }[key];
      if (
        partnerKey &&
        (await tx.sgvPartnerListing.findFirst({ where: { role: partnerKey, publicId: id } }))
      )
        throw fail(409, 'Use the business dashboard for this item.');
      if (!removing) return trash.restore(tx, key, config, id, req.user);
      return trash.moveToTrash(tx, key, config, id, req.user, async () => {
        if (key === 'users') return changeUser(tx, id, req.user, { isActive: false });
        if (key === 'astrologers') return changeAstrologer(tx, id, req.user, null);
        return tx[config.model].update({
          where: { id },
          data: { [config.flag]: false },
        });
      });
    }, shop.serial);
    return res.json(result);
  }
  r.delete('/admin/:resource/:id/dashboard', auth, allow(...superOnly), wrap(changeTrash));
  r.post('/admin/:resource/:id/restore', auth, allow(...superOnly), wrap(changeTrash));

  async function write(req, res) {
    const { resource: key } = req.params;
    if (!Object.hasOwn(resources, key)) throw fail(404, 'Unknown admin resource.');
    const { model, roles, flag, permanent } = resources[key];
    const remove = req.method === 'DELETE';
    if (!(remove ? superOnly : roles).includes(req.user.role)) throw fail(403, 'Forbidden');
    const id = validId(req.params.id);
    const purge = req.query.permanent === 'true';
    if (
      Object.keys(req.query).some((k) => k !== 'permanent' && k !== 'confirmId') ||
      (req.query.confirmId !== undefined && (!purge || req.query.confirmId !== String(id))) ||
      (req.query.permanent !== undefined &&
        (!remove || !['true', 'false'].includes(req.query.permanent)))
    )
      throw fail(400, 'Invalid action parameter.');
    if (purge && req.query.confirmId !== String(id)) throw fail(400, 'Confirm the selected record ID.');
    if (purge && !permanent) throw fail(409, 'This type of record must be retained.');
    const body = req.body;
    if (
      !remove &&
      (!body || typeof body !== 'object' || Array.isArray(body) || !Object.keys(body).length)
    )
      throw fail(400, 'Provide at least one field to update.');
    const status = !flag ? (remove ? 'CANCELLED' : statusEdit.parse(body).status) : null;
    if (key === 'shopOrders' && !db.sgvCommerce)
      throw fail(
        503,
        'Shop payment and shipping checks require the commerce database model. Update the Prisma client.',
      );
    const result =
      key === 'shopOrders'
        ? await shop.change(db, id, status)
        : await db.$transaction(async (tx) => {
            if (purge) {
              // A stale Trash tab must never delete a record that someone has restored.
              const marker = await tx.sgvAdminTrash.deleteMany({
                where: { resource: key, recordId: id },
              });
              if (!marker.count) throw fail(409, 'Move this record to Trash before permanent deletion.');
              // Any failed dependency check rolls the marker deletion back too.
              await checkPermanentDelete(tx, model, id, flag);
              await tx[model].delete({ where: { id } });
              return { id, action: 'deleted' };
            }
            await trash.assertVisible(tx, key, id);
            if (
              [
                'poojas',
                'courses',
                'products',
                'temples',
                'rooms',
                'events',
                'services',
                'communities',
              ].includes(key) &&
              (await tx.sgvPartnerListing.findFirst({
                where: {
                  role: {
                    poojas: 'PUROHITH',
                    courses: 'TEACHER',
                    products: 'SELLER',
                    temples: 'TEMPLE',
                    rooms: 'ROOM',
                    events: 'EVENT',
                    services: 'VASTU',
                    communities: 'COMMUNITY',
                  }[key],
                  publicId: id,
                },
              }))
            )
              throw fail(409, 'Use the business dashboard for partner-managed items.');
            if (!flag) return changeStatus(tx, key, id, status, canTransition, req.user.id);
            if (key === 'users')
              return changeUser(tx, id, req.user, remove ? { isActive: false } : userEdit.parse(body));
            if (key === 'astrologers')
              return changeAstrologer(tx, id, req.user, remove ? null : reviewEdit.parse(body));
            let data;
            if (remove) data = { [flag]: false };
            else if (key === 'directoryLinks') data = linkSchema.partial().strict().parse(body);
            else if (key === 'communities' || key === 'communityPosts') data = visibility.parse(body);
            else data = adminFields.normalize(key, body);
            if (key === 'events' && (data.startsAt || data.endsAt)) {
              const row = await tx.communityEvent.findUnique({ where: { id } });
              if (!row) throw fail(404, 'Event not found.');
              const next = { ...row, ...data };
              if (next.endsAt && next.endsAt <= next.startsAt)
                throw fail(400, 'End time must be later than the start time.');
            }
            return tx[model].update({ where: { id }, data });
          }, shop.serial);
    if (!remove) return res.json(result);
    const action = purge
      ? 'deleted'
      : !flag
        ? 'cancelled'
        : flag === 'published'
          ? 'unpublished'
          : ['users', 'astrologers'].includes(key)
            ? 'deactivated'
            : 'archived';
    return res.json({
      id,
      action,
      ...(purge ? {} : flag ? { [flag]: false } : { status: 'CANCELLED' }),
    });
  }
  r.route('/admin/:resource/:id')
    .patch(auth, allow(...all), wrap(write))
    .put(auth, allow(...all), wrap(write))
    .delete(auth, allow(...superOnly), wrap(write));
}
module.exports = { register, consultationFields };
