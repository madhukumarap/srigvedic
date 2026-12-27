const router = require('express').Router();
const prisma = require('../lib/prisma');
const { publicUser } = require('../lib/authTokens');
const { auth, allow } = require('../middleware/auth');
const authRoutes = require('./auth');
const paymentRoutes = require('./payments');
const adminFields = require('../lib/adminFields');
router.use('/auth', authRoutes);
router.use('/payments', paymentRoutes);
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
      products,
      events,
      panchanga,
    });
  } catch (e) {
    next(e);
  }
});
const list =
  (model, where = {}) =>
  async (req, res, next) => {
    try {
      res.json(await model.findMany({ where, orderBy: { id: 'desc' } }));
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
    res.json(p?.published ? p : null);
  } catch (e) {
    next(e);
  }
});
router.get('/temples/:id/pandits', async (req, res, next) => {
  try {
    const rows = await prisma.templePandit.findMany({
      where: { templeId: Number(req.params.id), pandit: { active: true } },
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
      data: { name: req.body.name, place: req.body.place, age: req.body.age, email: req.body.email },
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
    res.json({
      users,
      products,
      orders,
      poojaBookings: poojas,
      roomBookings: rooms,
      astrologers,
      consultations,
      serviceRequests,
      shopOrders,
    });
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
      // orders: prisma.order,
      orders: prisma.sgvShopOrder,
      poojaBookings: prisma.poojaBooking,
      roomBookings: prisma.roomBooking,
    };
    const model = map[req.params.resource];
    if (!model) return res.status(404).json({ message: 'Unknown resource' });
    const rows = await model.findMany({ take: 200, orderBy: { id: 'desc' } });
    res.json(req.params.resource === 'users' ? rows.map(publicUser) : rows);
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
      const model = map[req.params.resource];
      if (!model) return res.status(404).json({ message: 'Resource not editable' });
      const created = await model.create({ data: adminFields.normalize(req.params.resource, req.body) });
      res.status(201).json(created);
    } catch (e) {
      next(e);
    }
  },
);
router.patch('/admin/:resource/:id', auth, allow(...admin), async (req, res, next) => {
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
      // orders: prisma.order,
      orders: prisma.sgvShopOrder,
      poojaBookings: prisma.poojaBooking,
      roomBookings: prisma.roomBooking,
    };
    const model = map[req.params.resource];
    if (!model) return res.status(404).json({ message: 'Resource not editable' });
    if (['poojaBookings', 'roomBookings'].includes(req.params.resource)) {
      const { status } = adminFields.normalize(req.params.resource, req.body);
      const id = Number(req.params.id);
      const current = await model.findUnique({ where: { id } });
      if (!current) return res.status(404).json({ message: 'Booking not found' });
      if (!require('./sgv').canTransition(current.status, status))
        return res.status(409).json({ message: 'This booking cannot move to the selected status.' });
      if (
        status === 'CANCELLED' &&
        (await prisma.payment.findFirst({
          where: {
            [req.params.resource === 'poojaBookings' ? 'poojaBookingId' : 'roomBookingId']: id,
            status: { in: ['CREATED', 'AUTHORIZED', 'CAPTURED'] },
          },
        }))
      )
        return res.status(409).json({ message: 'Review payment and refunds before cancelling.' });
      const result = await model.updateMany({ where: { id, status: current.status }, data: { status } });
      if (!result.count)
        return res.status(409).json({ message: 'Booking changed. Refresh and try again.' });
      return res.json(await model.findUnique({ where: { id } }));
    }
    const updated = await model.update({
      where: { id: Number(req.params.id) },
      data: adminFields.normalize(req.params.resource, req.body),
    });
    res.json(updated);
  } catch (e) {
    next(e);
  }
});
module.exports = router;
