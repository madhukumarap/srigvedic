const express = require('express');
const { z } = require('zod');

const { createAuthMiddleware, allow } = require('../middleware/auth');
const customer = allow('CUSTOMER');
const contentAdmin = allow('SUPER_ADMIN', 'CONTENT_ADMIN');
const id = z.coerce.number().int().positive();
const str = (max = 191) => z.string().trim().min(1).max(max);
const optional = (schema) => schema.nullish().transform((x) => x ?? null);
const birthDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => {
    const d = new Date(v + 'T00:00:00Z');
    return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v && d <= new Date();
  }, 'Invalid birth date');
const date = z.coerce
  .date()
  .refine((d) => Number.isFinite(d.getTime()) && d.getTime() > Date.now(), 'Choose a future date/time');
const url = z
  .string()
  .url()
  .max(2000)
  .refine((v) => /^https:\/\//i.test(v), 'Use an HTTPS link');
const status = z.enum(['PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED']);
const linkKinds = z.enum([
  'ASTROLOGY_TRAINING',
  'VEDA_TRAINING',
  'MANTRA_TRAINING',
  'TEMPLE_SERVICE',
  'CAMPAIGN',
]);
const profileSchema = z.object({
  name: str(120),
  nameKn: optional(str(120)),
  specialization: str(),
  languages: str(),
  experience: z.coerce.number().int().min(0).max(80),
  bio: optional(str(3000)),
  imageUrl: optional(url),
});
const publicProfile = {
  id: true,
  name: true,
  nameKn: true,
  specialization: true,
  languages: true,
  experience: true,
  bio: true,
  imageUrl: true,
  available: true,
};
const linkSchema = z.object({
  kind: linkKinds,
  title: str(),
  titleKn: optional(str()),
  description: optional(str(3000)),
  url,
  active: z.boolean().default(true),
  sortOrder: z.coerce.number().int().min(0).max(10000).default(0),
});
const fail = (status, message) => Object.assign(new Error(message), { httpStatus: status });
const wrap = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (e) {
    if (e instanceof z.ZodError)
      return res.status(400).json({ message: e.issues.map((i) => i.message).join('; ') });
    if (e.httpStatus) return res.status(e.httpStatus).json({ message: e.message });
    if (e.code === 'P2025') return res.status(404).json({ message: 'Record not found' });
    if (e.code === 'P2002' || e.code === 'P2034')
      return res.status(409).json({ message: 'Conflicting update. Refresh and try again.' });
    next(e);
  }
};
const transitions = {
  PENDING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};
function canTransition(from, to) {
  return transitions[from]?.includes(to) || false;
}
function createSgvRouter(db = require('../lib/prisma')) {
  const auth = createAuthMiddleware({ prisma: db });
  const r = express.Router();
  const meProfile = async (req) => db.sgvAstrologer.findUnique({ where: { userId: req.user.id } });
  const requireProvider = async (req) => {
    const a = await meProfile(req);
    if (!a?.approved || !a.active) throw fail(403, 'An approved astrologer profile is required');
    return a;
  };
  async function consultation(req, client = db) {
    const c = await client.sgvConsultation.findUnique({ where: { id: id.parse(req.params.id) } });
    if (!c) throw fail(404, 'Consultation not found');
    if (c.customerId === req.user.id) return { c, role: 'CUSTOMER' };
    const a = await client.sgvAstrologer.findUnique({ where: { userId: req.user.id } });
    if (a?.active && a.approved && a.id === c.astrologerId) return { c, role: 'ASTROLOGER' };
    throw fail(404, 'Consultation not found');
  }
  r.get(
    '/astrologers',
    wrap(async (req, res) => {
      const rows = await db.sgvAstrologer.findMany({
        where: { approved: true, active: true },
        select: { ...publicProfile, userId: true },
        orderBy: [{ available: 'desc' }, { name: 'asc' }],
        take: 200,
      });
      const active = await db.user.findMany({
        where: { id: { in: rows.map((x) => x.userId) }, isActive: true, role: 'CUSTOMER' },
        select: { id: true },
      });
      const allowed = new Set(active.map((x) => x.id));
      res.json(rows.filter((x) => allowed.has(x.userId)).map(({ userId, ...publicData }) => publicData));
    }),
  );
  require('./partners')(r, db, {
    auth,
    customer,
    contentAdmin,
    wrap,
    fail,
    id,
    profileSchema,
    str,
    meProfile,
    requireProvider,
  });
  require('./appointments')(r, db, {
    auth,
    customer,
    wrap,
    fail,
    id,
    str,
    optional,
    birthDay,
    consultation,
    status,
    canTransition,
  });
  r.patch(
    '/astrologer/availability',
    auth,
    customer,
    wrap(async (req, res) => {
      const a = await requireProvider(req);
      const { available } = z.object({ available: z.boolean() }).parse(req.body);
      const changed = await db.sgvAstrologer.updateMany({
        where: { id: a.id, approved: true, active: true },
        data: { available },
      });
      if (!changed.count) throw fail(409, 'Approval changed; refresh');
      res.json(await meProfile(req));
    }),
  );
  r.get(
    '/consultations/my',
    auth,
    customer,
    wrap(async (req, res) =>
      res.json(
        await db.sgvConsultation.findMany({
          where: { customerId: req.user.id },
          orderBy: { id: 'desc' },
          take: 200,
        }),
      ),
    ),
  );
  r.get(
    '/astrologer/consultations',
    auth,
    customer,
    wrap(async (req, res) => {
      const a = await requireProvider(req);
      res.json(
        await db.sgvConsultation.findMany({
          where: { astrologerId: a.id },
          orderBy: { id: 'desc' },
          take: 200,
        }),
      );
    }),
  );
  r.get(
    '/consultations/:id',
    auth,
    customer,
    wrap(async (req, res) => res.json((await consultation(req)).c)),
  );
  r.get(
    '/consultations/:id/messages',
    auth,
    customer,
    wrap(async (req, res) => {
      const { c } = await consultation(req);
      const after =
        req.query.after === undefined
          ? null
          : z.coerce.number().int().nonnegative().parse(req.query.after);
      const messages = await db.sgvConsultationMessage.findMany({
        where: { consultationId: c.id, ...(after === null ? {} : { id: { gt: after } }) },
        orderBy: { id: after === null ? 'desc' : 'asc' },
        take: 200,
      });
      res.json(after === null ? messages.reverse() : messages);
    }),
  );
  r.post(
    '/consultations/:id/messages',
    auth,
    customer,
    wrap(async (req, res) => {
      const { body } = z.object({ body: str(3000) }).parse(req.body);
      const result = await db.$transaction(
        async (tx) => {
          const { c, role } = await consultation(req, tx);
          if (c.status !== 'CONFIRMED') throw fail(409, 'Chat opens after the request is accepted');
          return tx.sgvConsultationMessage.create({
            data: { consultationId: c.id, senderId: req.user.id, senderRole: role, body },
          });
        },
        { isolationLevel: 'Serializable' },
      );
      res.status(201).json(result);
    }),
  );
  r.get(
    '/purohits',
    wrap(async (req, res) => {
      const rows = await db.pandit.findMany({
        where: { active: true },
        take: 200,
        orderBy: { id: 'desc' },
      });
      res.json(
        rows.map(({ id, name, nameKn, specialization, bio, experience, languages, imageUrl }) => ({
          id,
          name,
          nameKn,
          specialization,
          bio,
          experience,
          languages,
          imageUrl,
        })),
      );
    }),
  );
  r.post(
    '/service-requests',
    auth,
    customer,
    wrap(async (req, res) => {
      const data = z
        .object({
          kind: z.enum([
            'POOJA',
            'EVENT',
            'VASTU',
            'COURSE',
            'SERVICE',
            'PUBLICATION',
            'COMMUNITY_EVENT',
          ]),
          title: str(),
          panditId: optional(id),
          place: str(),
          scheduledAt: optional(date),
          details: str(3000),
        })
        .parse(req.body);
      const p = data.panditId
        ? await db.pandit.findFirst({ where: { id: data.panditId, active: true } })
        : null;
      if (data.panditId && !p) throw fail(404, 'Purohit not available');
      res
        .status(201)
        .json(
          await db.sgvServiceRequest.create({
            data: { ...data, panditName: p?.name ?? null, userId: req.user.id, contact: req.user.phone },
          }),
        );
    }),
  );
  r.get(
    '/service-requests/my',
    auth,
    customer,
    wrap(async (req, res) =>
      res.json(
        await db.sgvServiceRequest.findMany({
          where: { userId: req.user.id },
          orderBy: { id: 'desc' },
          take: 200,
        }),
      ),
    ),
  );
  r.patch(
    '/service-requests/:id/cancel',
    auth,
    customer,
    wrap(async (req, res) => {
      const changed = await db.sgvServiceRequest.updateMany({
        where: { id: id.parse(req.params.id), userId: req.user.id, status: 'PENDING' },
        data: { status: 'CANCELLED' },
      });
      if (!changed.count) throw fail(409, 'Only your own pending requests may be cancelled.');
      res.json({ status: 'CANCELLED' });
    }),
  );
  r.get(
    '/links',
    wrap(async (req, res) =>
      res.json(
        await db.sgvDirectoryLink.findMany({
          where: { active: true, ...(req.query.kind ? { kind: linkKinds.parse(req.query.kind) } : {}) },
          orderBy: [{ sortOrder: 'asc' }, { id: 'desc' }],
          take: 200,
        }),
      ),
    ),
  );
  r.get(
    '/communities',
    wrap(async (req, res) =>
      res.json(
        await db.sgvCommunity.findMany({ where: { active: true }, orderBy: { id: 'desc' }, take: 200 }),
      ),
    ),
  );
  r.post(
    '/communities',
    auth,
    customer,
    wrap(async (req, res) => {
      const data = z.object({ name: str(120), description: str(2000) }).parse(req.body);
      res.status(201).json(
        await db.$transaction(async (tx) => {
          const g = await tx.sgvCommunity.create({ data: { ...data, ownerId: req.user.id } });
          await tx.sgvCommunityMember.create({ data: { communityId: g.id, userId: req.user.id } });
          return g;
        }),
      );
    }),
  );
  const getCommunity = async (req, client = db) => {
    const g = await client.sgvCommunity.findFirst({
      where: { id: id.parse(req.params.id), active: true },
    });
    if (!g) throw fail(404, 'Community not found');
    return g;
  };
  r.post(
    '/communities/:id/join',
    auth,
    customer,
    wrap(async (req, res) => {
      const g = await getCommunity(req);
      await db.sgvCommunityMember.upsert({
        where: { communityId_userId: { communityId: g.id, userId: req.user.id } },
        create: { communityId: g.id, userId: req.user.id },
        update: {},
      });
      res.json({ joined: true });
    }),
  );
  r.get(
    '/communities/:id/membership',
    auth,
    customer,
    wrap(async (req, res) => {
      const g = await getCommunity(req);
      res.json({
        joined: !!(await db.sgvCommunityMember.findUnique({
          where: { communityId_userId: { communityId: g.id, userId: req.user.id } },
        })),
      });
    }),
  );
  r.get(
    '/communities/:id/posts',
    wrap(async (req, res) => {
      const g = await getCommunity(req);
      res.json(
        await db.sgvCommunityPost.findMany({
          where: { communityId: g.id, active: true },
          orderBy: { id: 'desc' },
          take: 100,
          select: { id: true, body: true, authorName: true, createdAt: true },
        }),
      );
    }),
  );
  r.post(
    '/communities/:id/posts',
    auth,
    customer,
    wrap(async (req, res) => {
      const g = await getCommunity(req);
      const member = await db.sgvCommunityMember.findUnique({
        where: { communityId_userId: { communityId: g.id, userId: req.user.id } },
      });
      if (!member) throw fail(403, 'Join the community first');
      const { body } = z.object({ body: str(1500) }).parse(req.body);
      res
        .status(201)
        .json(
          await db.sgvCommunityPost.create({
            data: {
              communityId: g.id,
              authorId: req.user.id,
              authorName: req.user.name || 'Member',
              body,
            },
          }),
        );
    }),
  );
  // Checkout uses server-side catalog price and atomic stock reservation. COD only.
  r.post(
    '/shop/orders',
    auth,
    customer,
    wrap(async (req, res) => {
      const data = z
        .object({
          items: z
            .array(z.object({ productId: id, quantity: z.coerce.number().int().min(1).max(99) }))
            .min(1)
            .max(30),
          shippingAddress: str(1000),
        })
        .parse(req.body);
      if (new Set(data.items.map((i) => i.productId)).size !== data.items.length)
        throw fail(400, 'Duplicate products');
      const order = await db.$transaction(
        async (tx) => {
          const items = [];
          let paise = 0;
          for (const line of data.items.sort((a, b) => a.productId - b.productId)) {
            const p = await tx.product.findFirst({ where: { id: line.productId, active: true } });
            if (!p) throw fail(404, 'Product unavailable');
            const unit = Math.round(Number(p.price) * 100);
            if (!Number.isSafeInteger(unit) || unit < 0) throw fail(400, 'Invalid product price');
            const move = await tx.product.updateMany({
              where: { id: p.id, active: true, stock: { gte: line.quantity } },
              data: { stock: { decrement: line.quantity } },
            });
            if (!move.count) throw fail(409, p.name + ' is out of stock');
            paise += unit * line.quantity;
            items.push({
              productId: p.id,
              name: p.name,
              quantity: line.quantity,
              unitPrice: unit / 100,
            });
          }
          if (!Number.isSafeInteger(paise) || paise > 999999999999)
            throw fail(400, 'Order total exceeds limit');
          return tx.sgvShopOrder.create({
            data: {
              userId: req.user.id,
              items,
              total: (paise / 100).toFixed(2),
              shippingAddress: data.shippingAddress,
              contact: req.user.phone,
            },
          });
        },
        { isolationLevel: 'Serializable' },
      );
      res.status(201).json(order);
    }),
  );
  r.get(
    '/shop/orders/my',
    auth,
    customer,
    wrap(async (req, res) =>
      res.json(
        await db.sgvShopOrder.findMany({
          where: { userId: req.user.id },
          orderBy: { id: 'desc' },
          take: 200,
        }),
      ),
    ),
  );
  // New admin resources are explicit, scoped and never expose private consultation chat.
  const map = {
    consultations: 'sgvConsultation',
    serviceRequests: 'sgvServiceRequest',
    directoryLinks: 'sgvDirectoryLink',
    communities: 'sgvCommunity',
    communityPosts: 'sgvCommunityPost',
    shopOrders: 'sgvShopOrder',
  };
  for (const [key, model] of Object.entries(map)) {
    const roles =
      key === 'shopOrders'
        ? allow('SUPER_ADMIN', 'STORE_ADMIN', 'FINANCE_ADMIN')
        : key === 'serviceRequests'
          ? allow('SUPER_ADMIN', 'CONTENT_ADMIN', 'TEMPLE_ADMIN')
          : contentAdmin;
    r.get(
      '/admin/' + key,
      auth,
      roles,
      wrap(async (req, res) =>
        res.json(
          await db[model].findMany({
            orderBy: { id: 'desc' },
            take: 200,
            ...(key === 'consultations'
              ? {
                  select: {
                    id: true,
                    customerId: true,
                    astrologerId: true,
                    topic: true,
                    status: true,
                    scheduledAt: true,
                    createdAt: true,
                  },
                }
              : {}),
          }),
        ),
      ),
    );
    if (key === 'directoryLinks')
      r.post(
        '/admin/' + key,
        auth,
        contentAdmin,
        wrap(async (req, res) =>
          res.status(201).json(await db[model].create({ data: linkSchema.parse(req.body) })),
        ),
      );
    if (key === 'consultations') continue;
    r.patch(
      '/admin/' + key + '/:id',
      auth,
      roles,
      wrap(async (req, res) => {
        const recordId = id.parse(req.params.id);
        let data;
        if (key === 'directoryLinks') data = linkSchema.partial().parse(req.body);
        else if (key === 'communities' || key === 'communityPosts')
          data = z.object({ active: z.boolean() }).strict().parse(req.body);
        else {
          const { status: next } = z
            .object({
              status:
                key === 'shopOrders'
                  ? z.enum(['PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED'])
                  : status,
            })
            .parse(req.body);
          const result = await db.$transaction(
            async (tx) => {
              const row = await tx[model].findUnique({ where: { id: recordId } });
              if (!row) throw fail(404, 'Record not found');
              const orderTransitions = {
                PENDING: ['PROCESSING', 'CANCELLED'],
                PROCESSING: ['SHIPPED', 'CANCELLED'],
                SHIPPED: ['DELIVERED'],
                DELIVERED: [],
                CANCELLED: [],
              };
              if (
                !(key === 'shopOrders'
                  ? orderTransitions[row.status]?.includes(next)
                  : canTransition(row.status, next))
              )
                throw fail(409, 'Invalid status transition');
              const changed = await tx[model].updateMany({
                where: { id: recordId, status: row.status },
                data: { status: next },
              });
              if (!changed.count) throw fail(409, 'Status changed; refresh');
              if (key === 'shopOrders' && next === 'CANCELLED')
                for (const line of row.items)
                  await tx.product.update({
                    where: { id: line.productId },
                    data: { stock: { increment: line.quantity } },
                  });
              return tx[model].findUnique({ where: { id: recordId } });
            },
            { isolationLevel: 'Serializable' },
          );
          return res.json(result);
        }
        res.json(await db[model].update({ where: { id: recordId }, data }));
      }),
    );
  }
  return r;
}
module.exports = { createSgvRouter, canTransition };
