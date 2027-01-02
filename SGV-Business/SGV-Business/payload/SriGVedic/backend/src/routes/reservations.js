const { z } = require('zod');
const { auth, allow } = require('../middleware/auth');
const customer = allow('CUSTOMER');
const positive = z.coerce.number().int().positive();
const fail = (httpStatus, message) => Object.assign(Error(message), { httpStatus });
const txOptions = { isolationLevel: 'Serializable' };
function dateOnly(value) {
  if (!/^\d{4}-\d{2}-\d{2}(T00:00:00([.]000)?Z)?$/.test(value))
    throw fail(400, 'Use calendar dates for arrival and departure.');
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value.slice(0, 10))
    throw fail(400, 'Invalid date');
  return date;
}
function stay(input) {
  const checkIn = dateOnly(input.checkIn),
    checkOut = dateOnly(input.checkOut);
  const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  if (checkOut <= checkIn || checkIn.toISOString().slice(0, 10) < today)
    throw fail(400, 'Choose today or later and a later check-out date.');
  return { checkIn, checkOut };
}
const overlap = ({ checkIn, checkOut }) => ({
  status: { in: ['PENDING', 'CONFIRMED'] },
  checkIn: { lt: checkOut },
  checkOut: { gt: checkIn },
});
const handler = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (e) {
    next(e);
  }
};
module.exports = function reservations(router, db) {
  router.get(
    '/temple-rooms/availability',
    handler(async (req, res) => {
      const templeId = positive.parse(req.query.templeId);
      const dates = stay(req.query);
      if (!(await db.temple.findFirst({ where: { id: templeId, active: true } })))
        throw fail(404, 'Temple not found');
      const rooms = await db.templeRoom.findMany({ where: { templeId, active: true } });
      const bookings = await db.roomBooking.findMany({
        where: { roomId: { in: rooms.map((r) => r.id) }, ...overlap(dates) },
        select: { roomId: true },
      });
      const busy = new Set(bookings.map((b) => b.roomId));
      res.json(
        await require('../services/duties').rooms(
          db,
          rooms.filter((r) => !busy.has(r.id)),
          dates,
        ),
      );
    }),
  );
  router.post(
    '/room-bookings',
    auth,
    customer,
    handler(async (req, res) => {
      const { roomId, guests } = z
        .object({ roomId: positive, guests: positive.max(99).default(1) })
        .parse(req.body);
      const dates = stay(req.body);
      const booking = await db.$transaction(async (tx) => {
        const room = await tx.templeRoom.findFirst({ where: { id: roomId, active: true } });
        if (!room || !(await tx.temple.findFirst({ where: { id: room.templeId, active: true } })))
          throw fail(404, 'Room not found');
        if (guests > room.capacity) throw fail(400, 'Guest count exceeds room capacity');
        if (await tx.roomBooking.findFirst({ where: { roomId, ...overlap(dates) } }))
          throw fail(409, 'Room is no longer available');
        const nights = (dates.checkOut - dates.checkIn) / 86400000;
        const [quote] = await require('../services/duties').rooms(tx, [room], dates);
        if (!quote) throw fail(409, 'This room is unavailable on the requested dates.');
        const row = await tx.roomBooking.create({
          data: {
            userId: req.user.id,
            roomId,
            ...dates,
            guests,
            amount: quote.stayTotal ?? (Math.round(Number(room.pricePerNight) * 100) * nights) / 100,
          },
        });
        return require('../services/duties').room(tx, row, room);
      }, txOptions);
      res.status(201).json(booking);
    }),
  );
  router.post(
    '/pooja-bookings',
    auth,
    customer,
    handler(async (req, res) => {
      const fields = z
        .object({
          templeId: positive,
          poojaId: positive,
          panditId: positive.nullish(),
          scheduledAt: z.coerce.date(),
          devoteeDetails: z.string().trim().min(1).max(2000),
        })
        .parse(req.body);
      const { templeId, poojaId, scheduledAt } = fields;
      if (scheduledAt <= new Date()) throw fail(400, 'Choose a future date and time');
      const booking = await db.$transaction(async (tx) => {
        if (!(await tx.temple.findFirst({ where: { id: templeId, active: true } })))
          throw fail(404, 'Temple not found');
        const pooja = await tx.pooja.findFirst({ where: { id: poojaId, active: true } });
        if (!pooja) throw fail(404, 'Pooja not found');
        const capacity = (await require('../services/duties').validatePooja(tx, fields)) || 1;
        const { panditId } = fields;
        const live = { in: ['PENDING', 'CONFIRMED'] };
        if (
          await tx.poojaBooking.findFirst({
            where: { userId: req.user.id, templeId, poojaId, scheduledAt, status: live },
          })
        )
          throw fail(409, 'This pooja is already in My bookings.');
        if (panditId) {
          if (
            !(await tx.templePandit.findFirst({
              where: { templeId, panditId, pandit: { active: true } },
            }))
          )
            throw fail(400, 'Selected pandit is not available at this temple');
          const endsAt = new Date(scheduledAt.getTime() + (pooja.durationMinutes || 30) * 60000);
          const busy = await tx.poojaBooking.findMany({
            where: { panditId, status: live, scheduledAt: { lt: endsAt } },
            select: { poojaId: true, scheduledAt: true, pooja: { select: { durationMinutes: true } } },
          });
          if (
            busy.filter((x) => x.poojaId === poojaId && +x.scheduledAt === +scheduledAt).length >=
              capacity ||
            busy.some(
              (x) =>
                !(x.poojaId === poojaId && +x.scheduledAt === +scheduledAt) &&
                x.scheduledAt.getTime() + (x.pooja.durationMinutes || 30) * 60000 >
                  scheduledAt.getTime(),
            )
          )
            throw fail(409, 'This pandit is booked during that time. Select another time or pandit.');
        }
        const row = await tx.poojaBooking.create({
          data: { ...fields, userId: req.user.id, amount: pooja.price },
        });
        return require('../services/duties').pooja(tx, row, pooja);
      }, txOptions);
      res.status(201).json(booking);
    }),
  );
  router.patch(
    '/bookings/:kind/:id/cancel',
    auth,
    customer,
    handler(async (req, res) => {
      const id = positive.parse(req.params.id),
        kind = z.enum(['pooja', 'room']).parse(req.params.kind);
      await db.$transaction(async (tx) => {
        const where = { id, userId: req.user.id, status: 'PENDING' };
        if (!(await tx[kind + 'Booking'].findFirst({ where })))
          throw fail(409, 'Only your own pending bookings may be cancelled.');
        if (
          await tx.payment.findFirst({
            where: { [kind + 'BookingId']: id, status: { in: ['CREATED', 'AUTHORIZED', 'CAPTURED'] } },
          })
        )
          throw fail(409, 'Checkout has started. Contact the team before cancelling.');
        const result = await tx[kind + 'Booking'].updateMany({ where, data: { status: 'CANCELLED' } });
        if (!result.count) throw fail(409, 'Booking changed. Refresh and try again.');
        await tx.sgvDuty.updateMany({
          where: { kind: kind.toUpperCase(), recordId: id },
          data: { state: 'CANCELLED' },
        });
        await require('../services/roles').log(
          tx,
          req.user.id,
          'CANCELLED',
          kind + ' #' + id,
          'Booking cancelled.',
          req.user.id,
        );
      }, txOptions);
      res.json({ status: 'CANCELLED' });
    }),
  );
};

// Share the existing stay and occupancy rules with the partner read API.
module.exports.stay = stay;
module.exports.overlap = overlap;
