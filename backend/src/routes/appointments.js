const { z } = require('zod');
const serial = { isolationLevel: 'Serializable' };
module.exports = function appointments(
  r,
  db,
  { auth, customer, wrap, fail, id, str, optional, birthDay, consultation, status, canTransition },
) {
  async function provider(tx, astrologerId, uid) {
    const a = await tx.sgvAstrologer.findFirst({
      where: { id: astrologerId, approved: true, active: true, available: true },
    });
    if (!a || !(await tx.user.findFirst({ where: { id: a.userId, isActive: true, role: 'CUSTOMER' } })))
      throw fail(409, 'Astrologer is currently unavailable');
    if (a.userId === uid) throw fail(400, 'You cannot book your own profile');
    return a;
  }
  async function claim(tx, astrologerId, slotId, consultationId) {
    // A conditional write under the same transaction as the booking prevents double booking.
    const where = {
      id: slotId,
      astrologerId,
      state: 'OPEN',
      consultationId: null,
      startsAt: { gt: new Date() },
    };
    const changed = await tx.sgvAppointmentSlot.updateMany({
      where,
      data: { state: 'BOOKED', consultationId },
    });
    if (!changed.count) throw fail(409, 'This time is no longer available. Choose another time.');
    return (await tx.sgvAppointmentSlot.findUnique({ where: { id: slotId } })).startsAt;
  }
  const release = (tx, c) =>
    tx.sgvAppointmentSlot.updateMany({
      where: {
        astrologerId: c.astrologerId,
        consultationId: c.id,
        state: 'BOOKED',
        startsAt: { gt: new Date() },
      },
      data: { state: 'OPEN', consultationId: null },
    });
  r.post(
    '/consultations',
    auth,
    customer,
    wrap(async (req, res) => {
      const { slotId, ...data } = z
        .object({
          astrologerId: id,
          topic: str(100),
          question: str(3000),
          birthDate: optional(birthDay),
          birthTime: optional(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)),
          birthPlace: optional(str()),
          slotId: optional(id),
          scheduledAt: z.null().optional(),
        })
        .strict()
        .parse(req.body);
      const row = await db.$transaction(async (tx) => {
        const a = await provider(tx, data.astrologerId, req.user.id);
        if (
          !slotId &&
          (await tx.sgvConsultation.findFirst({
            where: { customerId: req.user.id, astrologerId: a.id, scheduledAt: null, status: 'PENDING' },
          }))
        )
          throw fail(409, 'You already have a pending chat request. Check My consultations.');
        const c = await tx.sgvConsultation.create({
          data: {
            ...data,
            scheduledAt: null,
            customerId: req.user.id,
            customerName: req.user.name || 'Customer',
            astrologerName: a.name,
          },
        });
        if (!slotId) return c;
        const scheduledAt = await claim(tx, a.id, slotId, c.id);
        return tx.sgvConsultation.update({ where: { id: c.id }, data: { scheduledAt } });
      }, serial);
      res.status(201).json(row);
    }),
  );
  r.patch(
    '/consultations/:id/reschedule',
    auth,
    customer,
    wrap(async (req, res) => {
      const { slotId } = z.object({ slotId: id }).strict().parse(req.body);
      const row = await db.$transaction(async (tx) => {
        const { c, role } = await consultation(req, tx);
        if (role !== 'CUSTOMER') throw fail(403, 'Only the booking customer can move this appointment.');
        if (c.status !== 'PENDING' || (c.scheduledAt && c.scheduledAt <= new Date()))
          throw fail(409, 'Only upcoming pending requests can be moved.');
        await provider(tx, c.astrologerId, req.user.id);
        await release(tx, c);
        const scheduledAt = await claim(tx, c.astrologerId, slotId, c.id);
        if (c.scheduledAt && c.scheduledAt.getTime() === scheduledAt.getTime())
          throw fail(409, 'Select a different time.');
        return tx.sgvConsultation.update({ where: { id: c.id }, data: { scheduledAt } });
      }, serial);
      res.json(row);
    }),
  );
  r.patch(
    '/consultations/:id/status',
    auth,
    customer,
    wrap(async (req, res) => {
      const {
        status: next,
        summary,
        expectedScheduledAt,
      } = z
        .object({
          status,
          summary: str(2500).optional(),
          expectedScheduledAt: z.string().datetime().nullable().optional(),
        })
        .strict()
        .parse(req.body);
      const updated = await db.$transaction(async (tx) => {
        const { c, role } = await consultation(req, tx);
        if (role === 'CUSTOMER' && next !== 'CANCELLED') throw fail(403, 'Customers may only cancel');
        if (
          expectedScheduledAt !== undefined &&
          (c.scheduledAt?.toISOString() ?? null) !== expectedScheduledAt
        )
          throw fail(409, 'The appointment time changed. Refresh and review the new time.');
        if (summary && (role !== 'ASTROLOGER' || next !== 'COMPLETED'))
          throw fail(400, 'Only the astrologer may send a closing note when completing a session.');
        if (!canTransition(c.status, next)) throw fail(409, 'Invalid status transition');
        if (next === 'CONFIRMED' && c.scheduledAt && c.scheduledAt <= new Date())
          throw fail(409, 'Appointment time has passed. Decline this request and agree a new time.');
        if (next === 'COMPLETED' && c.scheduledAt && c.scheduledAt > new Date())
          throw fail(409, 'The scheduled appointment has not started yet.');
        const result = await tx.sgvConsultation.updateMany({
          where: { id: c.id, status: c.status },
          data: { status: next },
        });
        if (!result.count) throw fail(409, 'Status changed. Refresh.');
        await require('../services/roles').log(
          tx,
          req.user.id,
          'CONSULTATION',
          'Consultation #' + c.id,
          next,
          c.customerId,
        );
        if (next === 'CANCELLED') await release(tx, c);
        if (summary)
          await tx.sgvConsultationMessage.create({
            data: { consultationId: c.id, senderId: req.user.id, senderRole: role, body: summary },
          });
        return tx.sgvConsultation.findUnique({ where: { id: c.id } });
      }, serial);
      res.json(updated);
    }),
  );
};
