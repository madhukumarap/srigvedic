// Development only. Generate a new SQLite client from the project's model declarations.
// This process never imports the application's MySQL client or uses DATABASE_URL.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');

async function start() {
  if (process.env.NODE_ENV === 'production') throw new Error('Run in a development checkout.');
  const dir = fs.mkdtempSync(path.join(root, '.admin-test-'));
  const remove = () => fs.rmSync(dir, { recursive: true, force: true });
  try {
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');
    process.env.DATABASE_URL = 'file:./test.db';
    process.env.DOTENV_CONFIG_QUIET = 'true';
    const source = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8');
    const start = source.search(/^(model|enum)\s/m);
    const models = source.slice(start).replace(/\s+@db\.\w+(?:\([^)]*\))?/g, '');
    if (start < 0 || /\b(generator|datasource)\s+\w+\s*\{/.test(models))
      throw new Error('Unexpected schema. Only model definitions can be used for this fixture.');
    fs.writeFileSync(
      path.join(dir, 'schema.prisma'),
      `
generator client {
  provider = "prisma-client-js"
  output = "./isolated"
}
datasource db {
  provider = "sqlite"
  url = "file:./test.db"
}
${models}`,
    );
    fs.writeFileSync(path.join(dir, 'test.db'), '', { flag: 'wx' });
    execFileSync(
      process.execPath,
      [
        path.join(path.dirname(require.resolve('prisma/package.json')), 'build/index.js'),
        'db',
        'push',
        '--schema',
        'schema.prisma',
      ],
      {
        cwd: dir,
        stdio: 'pipe',
        env: { ...process.env, PRISMA_GENERATE_SKIP_AUTOINSTALL: 'true' },
      },
    );
    const isolated = require(path.join(dir, 'isolated'));
    require('../src/lib/client').useIsolatedClient(isolated);
    const db = require('../src/lib/prisma');
    const app = require('../src/server');
    const { signAccess } = require('../src/lib/authTokens');
    const accounts = {};
    for (const [i, role] of [
      'SUPER_ADMIN',
      'CUSTOMER',
      'CONTENT_ADMIN',
      'STORE_ADMIN',
      'TEMPLE_ADMIN',
      'FINANCE_ADMIN',
    ].entries()) {
      const account = await db.user.create({
        data: { name: 'Test ' + role, role, phone: '900000000' + i },
      });
      accounts[role] = { ...account, token: signAccess(account) };
    }
    let n = 0;
    async function seed() {
      const seq = ++n;
      const create = (model, data) => db[model].create({ data });
      const user = await create('user', {
        name: 'Anita',
        phone: String(9100000000 + seq),
        passwordHash: 'test-only',
      });
      const provider = await create('user', { name: 'Mira', phone: String(9200000000 + seq) });
      const other = await create('user', { name: 'Ravi', phone: String(9300000000 + seq) });
      const test = {};
      const userId = accounts.CUSTOMER.id;
      const scheduledAt = new Date(Date.now() + 86400000 * (1 + seq));
      const product = (test.products = await create('product', {
        name: 'Incense',
        price: 125,
        stock: 8,
      }));
      const temple = (test.temples = await create('temple', { name: 'Temple' }));
      const pandit = (test.pandits = await create('pandit', { name: 'Sharma' }));
      const pooja = (test.poojas = await create('pooja', { name: 'Pooja', price: 500 }));
      const room = (test.rooms = await create('templeRoom', {
        name: 'Suite',
        templeId: temple.id,
        capacity: 2,
        pricePerNight: 600,
      }));
      test.users = user;
      test.courses = await create('course', { title: 'Mantra', fee: 500 });
      test.publications = await create('publication', { title: 'Book' });
      test.services = await create('service', { name: 'Seva', price: 45 });
      test.events = await create('communityEvent', { title: 'Festival', startsAt: scheduledAt });
      test.panchanga = await create('panchangaDaily', {
        date: scheduledAt,
        title: 'Day',
        published: true,
      });
      test.directoryLinks = await create('sgvDirectoryLink', {
        kind: 'CAMPAIGN',
        title: 'Training',
        url: 'https://example.org/',
      });
      test.communities = await create('sgvCommunity', {
        ownerId: userId,
        name: 'Local',
        description: 'Group',
        active: false,
      });
      test.communityPosts = await create('sgvCommunityPost', {
        communityId: test.communities.id,
        authorId: userId,
        authorName: 'Bob',
        body: 'Hello',
        active: false,
      });
      test.astrologers = await create('sgvAstrologer', {
        userId: other.id,
        name: 'Ravi',
        languages: 'en',
        specialization: 'General',
      });
      await create('sgvPartnerReview', {
        astrologerId: test.astrologers.id,
        legalName: 'Ravi',
        city: 'Bengaluru',
        proofType: 'PASSPORT',
        consentAt: new Date(),
      });
      const another = await create('sgvAstrologer', {
        userId: provider.id,
        name: 'Mira',
        languages: 'en',
        specialization: 'General',
        approved: true,
        available: true,
      });
      test.consultations = await create('sgvConsultation', {
        customerId: userId,
        astrologerId: another.id,
        customerName: 'Test',
        astrologerName: 'Mira',
        topic: 'Work',
        question: 'Private',
        birthPlace: 'Private',
        scheduledAt,
      });
      await create('sgvAppointmentSlot', {
        astrologerId: another.id,
        startsAt: scheduledAt,
        consultationId: test.consultations.id,
        state: 'BOOKED',
      });
      test.orders = await create('order', { userId, total: 400 });
      test.poojaBookings = await create('poojaBooking', {
        userId,
        templeId: temple.id,
        panditId: pandit.id,
        poojaId: pooja.id,
        amount: 500,
        scheduledAt,
        devoteeDetails: 'Test',
      });
      test.roomBookings = await create('roomBooking', {
        userId,
        roomId: room.id,
        checkIn: scheduledAt,
        checkOut: new Date(+scheduledAt + 86400000),
        guests: 1,
        amount: 600,
      });
      test.serviceRequests = await create('sgvServiceRequest', {
        userId,
        kind: 'POOJA',
        title: 'Request',
        place: 'Test',
        contact: '9000000001',
        details: 'Details',
        panditId: pandit.id,
      });
      test.shopOrders = await create('sgvShopOrder', {
        userId,
        total: 250,
        items: [{ productId: product.id, quantity: 2 }],
        contact: '9000000001',
        shippingAddress: 'Address',
      });
      return test;
    }
    return {
      app,
      db,
      accounts,
      seed,
      close: async () => {
        await db.$disconnect();
        remove();
      },
    };
  } catch (err) {
    remove();
    throw err;
  }
}
module.exports = { start };
