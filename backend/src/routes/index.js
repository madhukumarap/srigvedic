const router = require('express').Router();
const { adminList, visibleCounts } = require('../services/adminTrash');
const prisma = require('../lib/prisma');
const { publicUser } = require('../lib/authTokens');
const { auth, allow } = require('../middleware/auth');
const authRoutes = require('./auth');
const paymentRoutes = require('./payments');
const adminFields = require('../lib/adminFields');
require('./provider')(router, prisma);
router.use('/auth', authRoutes);
router.use('/payments', paymentRoutes);
router.use('/partners/astro', require('./astroPartner')(prisma));
router.use(require('./sgv').createSgvRouter(prisma));

const indiaDay = () => {
  const key = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  return new Date(key + 'T00:00:00.000Z');
};
router.get('/home', async (req, res, next) => {
  try {
    const [products, events, panchanga] = await Promise.all([
      prisma.product.findMany({ where: { active: true }, take: 6 }),
      prisma.communityEvent.findMany({
        where: { active: true, startsAt: { gte: new Date() } },
        take: 4,
        orderBy: { startsAt: 'asc' },
      }),
      prisma.panchangaDaily.findFirst({ where: { date: indiaDay(), published: true } }),
    ]);
    res.json({
      modules: [
        'astrology',
        'poojas',
        'products',
        'courses',
        'temples',
        'community',
        'eventArrangement',
        'vastu',
      ],
      products: await require('../services/partnerListings').enrich(prisma, products, 'SELLER'),
      events: await require('../services/partnerListings').enrich(prisma, events, 'EVENT'),
      panchanga: panchanga ? { ...panchanga, rahuKalam: panchanga.rahukala } : null,
    });
  } catch (e) {
    next(e);
  }
});
const list =
  (model, where = {}) =>
  async (req, res, next) => {
    try {
      let rows = await model.findMany({ where, orderBy: { id: 'desc' } });
      const key =
        model === prisma.communityEvent
          ? 'EVENT'
          : model === prisma.service
            ? 'VASTU'
            : model === prisma.product
              ? 'SELLER'
              : model === prisma.course
                ? 'TEACHER'
                : model === prisma.pooja
                  ? 'PUROHITH'
                  : null;
      if (key) rows = await require('../services/partnerListings').enrich(prisma, rows, key);
      if (model === prisma.temple) {
        const times = await prisma.sgvTempleInfo.findMany();
        rows = rows.map((r) => ({ ...r, ...times.find((t) => t.templeId === r.id) }));
      }
      res.json(rows);
    } catch (e) {
      next(e);
    }
  };
router.get('/products', list(prisma.product, { active: true }));
router.get('/courses', list(prisma.course, { active: true }));
router.get('/publications', list(prisma.publication, { active: true }));
router.get('/services', list(prisma.service, { active: true }));
router.get('/temples', list(prisma.temple, { active: true }));
router.get('/poojas', list(prisma.pooja, { active: true }));
router.get('/community/events', list(prisma.communityEvent, { active: true }));
router.get('/panchanga/today', async (req, res, next) => {
  try {
    const d = indiaDay();
    const p = await prisma.panchangaDaily.findUnique({ where: { date: d } });
    res.json(p?.published ? { ...p, rahuKalam: p.rahukala } : null);
  } catch (e) {
    next(e);
  }
});
router.get('/temples/:id/pandits', async (req, res, next) => {
  try {
    const rows = await prisma.templePandit.findMany({
      where: {
        templeId: Number(req.params.id),
        temple: { active: true },
        pandit: { active: true },
      },
      include: { pandit: true },
    });
    res.json(rows.map(({ pandit: { phone, email, ...visible } }) => visible));
  } catch (e) {
    next(e);
  }
});
require('./reservations')(router, prisma);
router.get('/bookings/my', auth, async (req, res, next) => {
  try {
    const [poojas, rooms] = await Promise.all([
      prisma.poojaBooking.findMany({
        where: { userId: req.user.id },
        orderBy: { id: 'desc' },
        include: { temple: true, pooja: true, pandit: { select: { id: true, name: true } } },
      }),
      prisma.roomBooking.findMany({
        where: { userId: req.user.id },
        orderBy: { id: 'desc' },
        include: { room: { include: { temple: true } } },
      }),
    ]);
    const snapshots = await prisma.sgvDuty.findMany({
      where: { kind: 'ROOM', customerId: req.user.id, recordId: { in: rooms.map((r) => r.id) } },
      select: { recordId: true, info: true },
    });
    for (const r of rooms) {
      const info = snapshots.find((t) => t.recordId === r.id)?.info;
      if (info?.property)
        Object.assign(r.room, {
          lodge: info.property,
          lodgeAddress: info.propertyAddress,
          ownerName: info.provider,
        });
    }
    res.json({ poojas, rooms });
  } catch (e) {
    next(e);
  }
});
router.get('/users/profile', auth, (req, res) => res.json(req.user));
router.patch('/users/profile', auth, async (req, res, next) => {
  try {
    const updated = await prisma.user.update({
      where: { id: req.user.id },
      data: {
        name: req.body.name,
        place: req.body.place,
        age: req.body.age,
        email: req.body.email,
      },
    });
    res.json(publicUser(updated));
  } catch (e) {
    next(e);
  }
});

// Admin content management endpoints. Explicit allowlist prevents arbitrary model access.
const admin = ['SUPER_ADMIN', 'CONTENT_ADMIN', 'TEMPLE_ADMIN', 'STORE_ADMIN', 'FINANCE_ADMIN'];
router.get('/admin/overview', auth, allow(...admin), async (req, res, next) => {
  try {
    const [
      users,
      products,
      orders,
      poojas,
      rooms,
      astrologers,
      consultations,
      serviceRequests,
      shopOrders,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.product.count(),
      prisma.order.count(),
      prisma.poojaBooking.count(),
      prisma.roomBooking.count(),
      prisma.sgvAstrologer.count(),
      prisma.sgvConsultation.count(),
      prisma.sgvServiceRequest.count(),
      prisma.sgvShopOrder.count(),
    ]);
    res.json(
      await visibleCounts(prisma, {
        users,
        products,
        orders,
        poojaBookings: poojas,
        roomBookings: rooms,
        astrologers,
        consultations,
        serviceRequests,
        shopOrders,
      }),
    );
  } catch (e) {
    next(e);
  }
});
router.get('/admin/schema', auth, allow(...admin), (req, res) => res.json(adminFields.schema()));
router.get('/admin/:resource', auth, allow(...admin), async (req, res, next) => {
  try {
    const map = {
      users: prisma.user,
      products: prisma.product,
      temples: prisma.temple,
      pandits: prisma.pandit,
      poojas: prisma.pooja,
      rooms: prisma.templeRoom,
      courses: prisma.course,
      publications: prisma.publication,
      services: prisma.service,
      events: prisma.communityEvent,
      panchanga: prisma.panchangaDaily,
      orders: prisma.order,
      poojaBookings: prisma.poojaBooking,
      roomBookings: prisma.roomBooking,
    };
    const model = Object.hasOwn(map, req.params.resource) ? map[req.params.resource] : null;
    if (!model) return res.status(404).json({ message: 'Unknown resource' });
    const key = req.params.resource;
    await adminList(prisma, req, res, key, async (query) => {
      if (['poojaBookings', 'roomBookings'].includes(key)) {
        const field = key === 'poojaBookings' ? 'poojaBookingId' : 'roomBookingId';
        const rows = await model.findMany({
          ...query,
          include:
            field === 'roomBookingId'
              ? { room: { include: { temple: true } } }
              : { pooja: true, temple: true, pandit: { select: { name: true, id: true } } },
        });
        const payments = await prisma.payment.findMany({
          where: { [field]: { in: rows.map((x) => x.id) } },
          orderBy: { id: 'desc' },
        });
        const users = await prisma.user.findMany({
          where: { id: { in: rows.map((x) => x.userId) } },
          select: { id: true, name: true, phone: true },
        });
        return rows.map((row) => {
          const history = payments.filter((p) => p[field] === row.id);
          return {
            ...row,
            user: users.find((u) => u.id === row.userId),
            paymentStatus: history[0]?.status || 'UNPAID',
            payments: ['FINANCE_ADMIN', 'SUPER_ADMIN'].includes(req.user.role) ? history : undefined,
            canTrash: ['COMPLETED', 'CANCELLED'].includes(row.status),
          };
        });
      }
      const rows = await model.findMany(query);
      return key === 'users' ? rows.map(publicUser) : rows;
    });
  } catch (e) {
    next(e);
  }
});
router.post(
  '/admin/:resource',
  auth,
  allow('SUPER_ADMIN', 'CONTENT_ADMIN', 'TEMPLE_ADMIN', 'STORE_ADMIN'),
  async (req, res, next) => {
    try {
      const map = {
        products: prisma.product,
        temples: prisma.temple,
        pandits: prisma.pandit,
        poojas: prisma.pooja,
        rooms: prisma.templeRoom,
        courses: prisma.course,
        publications: prisma.publication,
        services: prisma.service,
        events: prisma.communityEvent,
        panchanga: prisma.panchangaDaily,
      };
      const model = Object.hasOwn(map, req.params.resource) ? map[req.params.resource] : null;
      if (!model) return res.status(404).json({ message: 'Resource not editable' });
      const created = await model.create({
        data: adminFields.normalize(req.params.resource, req.body),
      });
      res.status(201).json(created);
    } catch (e) {
      next(e);
    }
  },
);
module.exports = router;
