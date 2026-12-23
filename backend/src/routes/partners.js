const { z } = require('zod');

module.exports = function partners(
  r,
  db,
  { auth, customer, contentAdmin, wrap, fail, id, profileSchema, str, meProfile, requireProvider },
) {
  const privateData = z
    .object({
      legalName: z
        .string()
        .trim()
        .min(2)
        .max(120)
        .refine((v) => !/[0-9]/.test(v), 'Enter your name only'),
      city: str(120),
      proofType: z.enum(['AADHAAR', 'PASSPORT', 'DRIVING_LICENCE', 'VOTER_ID']),
      consent: z.literal(true),
    })
    .strict();
  const application = profileSchema.extend({ identity: privateData });
  const owned = async (req) => {
    const a = await meProfile(req);
    if (!a) return null;
    const review = await db.sgvPartnerReview.findUnique({ where: { astrologerId: a.id } });
    if (!review) return a;
    const { legalName, city, proofType, reviewNote } = review;
    return { ...a, identity: { legalName, city, proofType, reviewNote } };
  };
  r.get(
    '/astrologer/profile',
    auth,
    customer,
    wrap(async (req, res) => res.set('Cache-Control', 'no-store').json(await owned(req))),
  );
  for (const method of ['post', 'patch']) {
    r[method](
      '/astrologer/profile',
      auth,
      customer,
      wrap(async (req, res) => {
        const { identity, ...data } = application.parse(req.body);
        const { consent, ...meta } = identity;
        await db.$transaction(
          async (tx) => {
            const userId = req.user.id;
            const old = await tx.sgvAstrologer.findUnique({ where: { userId } });
            if (method === 'post' && old) throw fail(409, 'You already have an application.');
            if (method === 'patch' && !old?.active) throw fail(404, 'Active profile not found');
            if (
              old?.approved &&
              (await tx.sgvConsultation.findFirst({
                where: { astrologerId: old.id, status: { in: ['PENDING', 'CONFIRMED'] } },
              }))
            )
              throw fail(409, 'Finish or decline open requests before editing a published profile.');
            const fields = { ...data, approved: false, available: false };
            const a = old
              ? await tx.sgvAstrologer.update({ where: { id: old.id }, data: fields })
              : await tx.sgvAstrologer.create({ data: { ...fields, userId } });
            const info = {
              ...meta,
              consentAt: new Date(),
              reviewedAt: null,
              reviewedBy: null,
              reviewNote: null,
            };
            await tx.sgvPartnerReview.upsert({
              where: { astrologerId: a.id },
              create: { astrologerId: a.id, ...info },
              update: { ...info, revision: { increment: 1 } },
            });
          },
          { isolationLevel: 'Serializable' },
        );
        res.status(method === 'post' ? 201 : 200).json(await owned(req));
      }),
    );
  }
  r.get(
    '/admin/astrologers',
    auth,
    contentAdmin,
    wrap(async (req, res) => {
      const rows = await db.sgvAstrologer.findMany({ orderBy: { id: 'desc' }, take: 200 });
      const reviews = await db.sgvPartnerReview.findMany({
        where: { astrologerId: { in: rows.map((x) => x.id) } },
      });
      const users = await db.user.findMany({
        where: { id: { in: rows.map((x) => x.userId) } },
        select: { id: true, phone: true },
      });
      res.set('Cache-Control', 'no-store').json(
        rows.map((x) => {
          const review = reviews.find((a) => a.astrologerId === x.id);
          return {
            ...x,
            ...review,
            revision: review?.revision ?? 0,
            phone: users.find((u) => u.id === x.userId)?.phone,
            reviewStatus: !x.active
              ? 'DISABLED'
              : x.approved
                ? 'APPROVED'
                : review?.reviewNote
                  ? 'CHANGES REQUESTED'
                  : review
                    ? 'PENDING'
                    : 'NEEDS APPLICATION',
          };
        }),
      );
    }),
  );
  r.patch(
    '/admin/astrologers/:id',
    auth,
    contentAdmin,
    wrap(async (req, res) => {
      const astrologerId = id.parse(req.params.id);
      const input = z
        .object({
          approved: z.boolean(),
          active: z.boolean(),
          identityChecked: z.boolean().default(false),
          revision: z.number().int().min(0),
          reviewNote: z.string().trim().max(500).nullish(),
        })
        .strict()
        .parse(req.body);
      const row = await db.$transaction(
        async (tx) => {
          const a = await tx.sgvAstrologer.findUnique({ where: { id: astrologerId } });
          if (!a) throw fail(404, 'Profile not found');
          const review = await tx.sgvPartnerReview.findUnique({ where: { astrologerId } });
          if ((review?.revision ?? 0) !== input.revision)
            throw fail(409, 'The application changed. Refresh and review it again.');
          const approved = input.approved && input.active;
          if (approved && !a.approved && (!review || !input.identityChecked))
            throw fail(400, 'Review the identity proof in person before approval.');
          if (review) {
            const change = await tx.sgvPartnerReview.updateMany({
              where: { astrologerId, revision: input.revision },
              data: {
                reviewedAt: new Date(),
                reviewedBy: req.user.id,
                reviewNote: approved ? null : input.reviewNote || null,
                revision: { increment: 1 },
              },
            });
            if (!change.count) throw fail(409, 'This application was updated. Refresh.');
          }
          return tx.sgvAstrologer.update({
            where: { id: astrologerId },
            data: { approved, active: input.active, ...(!approved ? { available: false } : {}) },
          });
        },
        { isolationLevel: 'Serializable' },
      );
      res.json(row);
    }),
  );
  r.get(
    '/astrologer/slots',
    auth,
    customer,
    wrap(async (req, res) => {
      const a = await requireProvider(req);
      res.json(
        await db.sgvAppointmentSlot.findMany({
          where: { astrologerId: a.id, startsAt: { gt: new Date() } },
          orderBy: { startsAt: 'asc' },
          take: 500,
        }),
      );
    }),
  );
  r.post(
    '/astrologer/slots',
    auth,
    customer,
    wrap(async (req, res) => {
      const a = await requireProvider(req);
      const { startsAt, count } = z
        .object({
          startsAt: z.string().datetime({ offset: true }),
          count: z.number().int().min(1).max(8).default(1),
        })
        .parse(req.body);
      const start = Date.parse(startsAt);
      if (
        !Number.isFinite(start) ||
        start <= Date.now() ||
        start % 1800000 !== 0 ||
        start + count * 1800000 > Date.now() + 90 * 86400000
      )
        throw fail(400, 'Use a future half-hour in the next 90 days.');
      const slots = await db.$transaction(
        async (tx) => {
          const rows = [];
          for (let n = 0; n < count; n++) {
            const when = new Date(start + n * 1800000);
            if (
              await tx.sgvConsultation.findFirst({
                where: {
                  astrologerId: a.id,
                  scheduledAt: when,
                  status: { in: ['PENDING', 'CONFIRMED'] },
                },
              })
            )
              throw fail(409, 'A consultation already uses this time.');
            rows.push(
              await tx.sgvAppointmentSlot.create({ data: { astrologerId: a.id, startsAt: when } }),
            );
          }
          return rows;
        },
        { isolationLevel: 'Serializable' },
      );
      res.status(201).json(slots);
    }),
  );
  r.patch(
    '/astrologer/slots/:id',
    auth,
    customer,
    wrap(async (req, res) => {
      const a = await requireProvider(req);
      const { state } = z.object({ state: z.enum(['OPEN', 'CLOSED']) }).parse(req.body);
      const result = await db.sgvAppointmentSlot.updateMany({
        where: {
          id: id.parse(req.params.id),
          astrologerId: a.id,
          state: state === 'OPEN' ? 'CLOSED' : 'OPEN',
          startsAt: { gt: new Date() },
          consultationId: null,
        },
        data: { state },
      });
      if (!result.count) throw fail(409, 'Slot is booked, expired or unavailable.');
      res.json({ state });
    }),
  );
  r.get(
    '/astrologers/:id/slots',
    wrap(async (req, res) => {
      const a = await db.sgvAstrologer.findFirst({
        where: { id: id.parse(req.params.id), approved: true, active: true, available: true },
      });
      if (
        !a ||
        !(await db.user.findFirst({ where: { id: a.userId, isActive: true, role: 'CUSTOMER' } }))
      )
        return res.json([]);
      res.json(
        await db.sgvAppointmentSlot.findMany({
          where: { astrologerId: a.id, state: 'OPEN', startsAt: { gt: new Date() } },
          select: { id: true, startsAt: true },
          orderBy: { startsAt: 'asc' },
          take: 500,
        }),
      );
    }),
  );
};
