// Scoped partner API. Do not mount the customer JWT or admin middleware here.
const express = require('express');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const { stay, overlap } = require('./reservations');

const issuer = 'astro-pandith-api';
const audience = 'sgv-astro-read';
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const PAGE = 20;
const fail = (httpStatus, message) => Object.assign(new Error(message), { httpStatus });
const dayIST = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
const field = (value, n = 180) => (value == null ? '' : String(value).trim().slice(0, n));
const pretty = (value) =>
  field(value)
    .toLowerCase()
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (s) => s.toUpperCase());
const fact = (label, value, suffix = '') =>
  field(value) ? { label, value: field(value, 400) + suffix } : null;
const facts = (...items) => items.filter(Boolean);
function publicUrl(value, env) {
  if (!value || typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url =
      value.startsWith('/') && !value.startsWith('//')
        ? new URL(value, env.SGV_PUBLIC_ORIGIN)
        : new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || !url.hostname) return null;
    if (value.startsWith('/') && url.origin !== new URL(env.SGV_PUBLIC_ORIGIN).origin) return null;
    return url.href;
  } catch {
    return null;
  }
}
const { mapping, linkedId } = require('../services/astroEnrollment');
function verify(req, env, required) {
  const key = env.SGV_BRIDGE_SECRET;
  if (!/^[0-9a-f]{64}$/i.test(key || '') || key === env.JWT_SECRET)
    throw fail(503, 'Partner integration is not configured.');
  const match = /^Bearer ([^\s]+)$/i.exec(req.get('authorization') || '');
  let claims;
  try {
    claims = jwt.verify(match?.[1], key, {
      algorithms: ['HS256'],
      issuer,
      audience,
      maxAge: '60s',
    });
  } catch {
    throw fail(401, 'Invalid partner token.');
  }
  if (
    !uuid.test(claims.sub) ||
    typeof claims.sub !== 'string' ||
    claims.aud !== audience ||
    claims.purpose !== 'sgv_partner' ||
    !Number.isInteger(claims.exp) ||
    !Number.isInteger(claims.iat) ||
    claims.iat > Date.now() / 1000 + 5 ||
    claims.exp <= claims.iat ||
    claims.exp - claims.iat > 60
  )
    throw fail(401, 'Invalid partner token.');
  if (claims.scope !== required) throw fail(403, 'Partner scope denied.');
  return required.startsWith('registration:') ? claims : claims.sub;
}
async function linkedPandit(db, env, subject) {
  const id = await linkedId(db, mapping(env.SGV_ASTRO_PANDIT_LINKS), subject, 'panditId');
  if (!id) return null;
  const g = await db.sgvRoleGrant.findUnique({ where: { panditId: id } });
  if (g?.state !== 'APPROVED') return null;
  const mapped = await linkedAstrologer(db, env, subject);
  if (!mapped || mapped.userId !== g.userId) return null;
  return db.pandit.findFirst({ where: { id, active: true }, select: { id: true, name: true } });
}
async function linkedAstrologer(db, env, subject) {
  const id = await linkedId(db, mapping(env.SGV_ASTRO_PROFILE_LINKS), subject, 'astrologerId');
  if (!id) return null;
  const profile = await db.sgvAstrologer.findFirst({
    where: { id, approved: true, active: true },
    select: { id: true, name: true, userId: true },
  });
  if (!profile) return null;
  const owner = await db.user.findFirst({
    where: { id: profile.userId, isActive: true, role: 'CUSTOMER' },
    select: { id: true },
  });
  return owner ? profile : null;
}
function daily(row, day) {
  return {
    id: row.id,
    title: field(row.title || row.tithi || 'Panchanga'),
    subtitle: day,
    facts: facts(
      fact('Tithi', row.tithi),
      fact('Nakshatra', row.nakshatra),
      fact('Paksha', row.paksha),
      fact('Yoga', row.yoga),
      fact('Karana', row.karana),
      fact('Sunrise', row.sunrise),
      fact('Sunset', row.sunset),
      fact('Rahu kala', row.rahukala || row.rahuKalam),
    ),
  };
}

// Only explicitly listed display fields leave this service, irrespective of Prisma schema extensions.
// Booking cards use the existing FastAPI Item + Fact contract. Only these fields
// leave Node. Customer contact, questions, devotee notes and payments stay here.
const bookingResource = {
  'my-poojas': 'poojaBookings',
  'my-requests': 'serviceRequests',
  'my-consultations': 'consultations',
};
function publicLabel(value, fallback) {
  const text = field(value, 150).replace(/\s+/gu, ' ').trim();
  if (!text || /@|https?:|www\.|(?:\d[\s()+.-]*){6}/iu.test(text)) return fallback;
  return text;
}
function firstName(name) {
  const first = field(name, 90).split(/\s+/u)[0];
  return /^[\p{L}\p{M}][\p{L}\p{M}'’.-]{0,38}$/u.test(first) ? first : '';
}
async function bookingCards(db, section, rows) {
  const ownerField = section === 'my-consultations' ? 'customerId' : 'userId';
  const ids = [...new Set(rows.map((row) => row[ownerField]))];
  const accounts = ids.length
    ? await db.user.findMany({
        where: { id: { in: ids }, role: 'CUSTOMER', isActive: true },
        select: { id: true, name: true },
      })
    : [];
  const names = new Map(accounts.map((a) => [a.id, firstName(a.name)]));
  return rows.map((row) => {
    const person = names.get(row[ownerField]);
    const when = row.scheduledAt;
    const record = {
      id: row.id,
      status: field(row.status),
      when,
      facts: facts(
        fact('Booking ID', '#' + row.id),
        fact('Booked by', person),
        fact('Received', row.createdAt.toISOString()),
        !when && fact('Schedule', 'Time not set'),
      ),
    };
    if (section === 'my-poojas') {
      return {
        ...record,
        title: field(row.pooja?.name) || 'Pooja',
        subtitle: field(row.temple?.name),
        facts: [...record.facts, ...facts(fact('Duration', row.pooja?.durationMinutes, ' min'))],
      };
    }
    if (section === 'my-requests') {
      const kind = pretty(row.kind) || 'Service request';
      return { ...record, title: publicLabel(row.title, kind), subtitle: kind };
    }
    return {
      ...record,
      title: publicLabel(row.topic, 'Astrology consultation'),
      subtitle: when ? 'Scheduled consultation' : 'Chat request',
    };
  });
}

function card(section, r, env) {
  const item = {
    id: r.id,
    title: field(r.title || r.name || r.titleKn || r.nameKn || 'Details'),
    subtitle: field(r.category),
    description: field(r.description, 3500),
    image: publicUrl(r.coverImageUrl || r.imageUrl, env),
    facts: facts(fact('ಕನ್ನಡ', r.nameKn || r.titleKn)),
  };
  const add = (...entries) => item.facts.push(...facts(...entries));
  const price = r.price ?? r.fee ?? r.pricePerNight;
  if (price != null && Number.isFinite(Number(price))) item.price = String(price);
  if (section === 'temples' || section === 'services') {
    const tel = field(r.contactPhone, 40).replace(/[\s()-]/g, '');
    if (/^\+?\d{6,15}$/.test(tel)) item.phone = tel;
  }
  switch (section) {
    case 'temples':
      item.subtitle = [r.place, r.city, r.district].filter(Boolean).join(' · ').slice(0, 300);
      add(fact('Address', r.address));
      break;
    case 'poojas':
      add(fact('Duration', r.durationMinutes, ' min'));
      break;
    case 'rooms':
      item.subtitle = field(r.type || 'Temple room');
      add(fact('Capacity', r.capacity, ' guests'));
      break;
    case 'pandits':
      item.subtitle = field(r.specialization);
      item.description = field(r.bio, 3500);
      add(fact('Languages', r.languages), fact('Experience', r.experience, ' years'));
      break;
    case 'events':
      item.subtitle = field(r.venue || r.place);
      item.when = r.startsAt;
      add(fact('Address', r.address));
      break;
    case 'courses':
      add(fact('Duration', r.duration));
      break;
    case 'publications':
      add(fact('Author', r.author));
      if (r.price != null && Number(r.price) === 0) item.url = publicUrl(r.fileUrl, env);
      break;
    case 'products':
      add(fact('Availability', r.stock > 0 ? 'In stock' : 'Out of stock'));
      break;
    case 'temple-services':
    case 'training':
    case 'campaigns':
      item.subtitle = pretty(r.kind);
      item.url = publicUrl(r.url, env);
      break;
    case 'posts':
      return {
        id: r.id,
        title: field(r.authorName || 'Member'),
        description: field(r.body, 1800),
        when: r.createdAt,
        facts: [],
      };
    case 'my-slots':
      return {
        id: r.id,
        title: 'Appointment slot',
        status: field(r.state),
        when: r.startsAt,
        facts: [],
      };
  }
  return item;
}
const catalog = {
  temples: 'temple',
  poojas: 'pooja',
  services: 'service',
  pandits: 'pandit',
  courses: 'course',
  publications: 'publication',
  products: 'product',
  events: 'communityEvent',
  'temple-services': 'sgvDirectoryLink',
  training: 'sgvDirectoryLink',
  campaigns: 'sgvDirectoryLink',
  communities: 'sgvCommunity',
  posts: 'sgvCommunityPost',
  rooms: 'templeRoom',
  'my-consultations': 'sgvConsultation',
  'my-slots': 'sgvAppointmentSlot',
  'my-poojas': 'poojaBooking',
  'my-requests': 'sgvServiceRequest',
};
const id = z
  .string()
  .regex(/^[1-9]\d*$/)
  .transform(Number)
  .pipe(z.number().int().max(2147483647));
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
function parameters(section, input) {
  const extra =
    section === 'rooms'
      ? { templeId: id, checkIn: date, checkOut: date }
      : section === 'pandits'
        ? { templeId: id.optional() }
        : section === 'posts'
          ? { communityId: id }
          : {};
  return z
    .object({
      page: z
        .string()
        .regex(/^[1-9]\d{0,4}$/)
        .default('1')
        .transform(Number),
      ...extra,
    })
    .strict()
    .parse(input);
}
async function query(db, section, args, env, subject) {
  const spec = {
    where: { active: true },
    orderBy: { id: 'desc' },
    skip: (args.page - 1) * PAGE,
    take: PAGE + 1,
  };
  if (section === 'my-consultations' || section === 'my-slots') {
    const profile = await linkedAstrologer(db, env, subject);
    if (!profile) throw fail(403, 'No approved astrologer link.');
    spec.where = { astrologerId: profile.id };
    if (section === 'my-slots') {
      spec.where.startsAt = { gt: new Date() };
      spec.orderBy = [{ startsAt: 'asc' }, { id: 'asc' }];
      spec.select = { id: true, state: true, startsAt: true };
    } else {
      spec.select = {
        id: true,
        customerId: true,
        topic: true,
        createdAt: true,
        status: true,
        scheduledAt: true,
      };
    }
  } else if (section.startsWith('my-')) {
    const person = await linkedPandit(db, env, subject);
    if (!person) throw fail(403, 'No active pandit link.');
    const g = await db.sgvRoleGrant.findUnique({ where: { panditId: person.id } });
    if (g?.state !== 'APPROVED') throw fail(403, 'Access changed.');
    const templeIds = (
      await db.templePandit.findMany({
        where: { panditId: person.id, templeId: { in: g.scopes }, temple: { active: true } },
        select: { templeId: true },
      })
    ).map((t) => t.templeId);
    const tasks = await db.sgvDuty.findMany({
      where: { userId: g.userId, role: 'PUROHITH', kind: section === 'my-poojas' ? 'POOJA' : 'SERVICE' },
      select: { recordId: true },
    });
    spec.where = {
      panditId: person.id,
      AND: [{ id: { in: tasks.map((t) => t.recordId) } }],
      ...(section === 'my-poojas' ? { templeId: { in: templeIds } } : { kind: 'POOJA' }),
    };

    spec.select =
      section === 'my-poojas'
        ? {
            id: true,
            status: true,
            scheduledAt: true,
            userId: true,
            createdAt: true,
            temple: { select: { name: true } },
            pooja: { select: { name: true, durationMinutes: true } },
          }
        : {
            id: true,
            userId: true,
            title: true,
            status: true,
            scheduledAt: true,
            kind: true,
            createdAt: true,
          };
  } else if (section === 'posts') {
    const parent = await db.sgvCommunity.findFirst({
      where: { id: args.communityId, active: true },
      select: { id: true },
    });
    if (!parent) throw fail(404, 'Community unavailable.');
    spec.where.communityId = args.communityId;
    spec.select = { id: true, authorName: true, body: true, createdAt: true };
  } else if (catalog[section] === 'sgvDirectoryLink') {
    spec.where.kind = {
      'temple-services': 'TEMPLE_SERVICE',
      campaigns: 'CAMPAIGN',
      training: { in: ['VEDA_TRAINING', 'ASTROLOGY_TRAINING', 'MANTRA_TRAINING'] },
    }[section];
    spec.orderBy = [{ sortOrder: 'asc' }, { id: 'desc' }];
  } else if (section === 'events') {
    spec.where.OR = [{ startsAt: { gte: new Date() } }, { endsAt: { gte: new Date() } }];
    spec.orderBy = [{ startsAt: 'asc' }, { id: 'asc' }];
  } else if (args.templeId) {
    const parent = await db.temple.findFirst({
      where: { id: args.templeId, active: true },
      select: { id: true },
    });
    if (!parent) throw fail(404, 'Temple unavailable.');
    if (section === 'rooms') {
      const dates = stay(args);
      spec.where.templeId = args.templeId;
      spec.where.bookings = { none: overlap(dates) };
    } else {
      const links = await db.templePandit.findMany({
        where: { templeId: args.templeId },
        select: { panditId: true },
      });
      spec.where.id = { in: links.map((x) => x.panditId) };
    }
  }
  if (section === 'pandits')
    spec.select = {
      id: true,
      name: true,
      specialization: true,
      experience: true,
      languages: true,
      bio: true,
    };
  if (Object.hasOwn(bookingResource, section)) {
    // Use the verified provider filter from above for every page. Unassigned records
    // never match. Hide trashed records before pagination in installations with Trash.
    if (db.sgvAdminTrash) {
      const hidden = await db.sgvAdminTrash.findMany({
        where: { resource: bookingResource[section] },
        select: { recordId: true },
      });
      if (hidden.length) spec.where.id = { notIn: hidden.map((h) => h.recordId) };
    }
    spec.orderBy = [{ createdAt: 'desc' }, { id: 'desc' }];
    const rows = await db[catalog[section]].findMany(spec);
    return {
      items: await bookingCards(db, section, rows.slice(0, PAGE)),
      hasMore: rows.length > PAGE,
    };
  }
  const rows = await db[catalog[section]].findMany(spec);
  return {
    items: rows.slice(0, PAGE).map((r) => card(section, r, env)),
    hasMore: rows.length > PAGE,
  };
}
module.exports = function astroPartner(db, env = process.env) {
  const router = express.Router();
  require('./astroRegistration')(router, db, env, verify);
  const serve = (fn) => async (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      const scope = req.params.section?.startsWith('my-') ? 'assignments:read' : 'catalog:read';
      const subject = verify(req, env, scope);
      const result = await fn(req, subject);
      return res.json(result);
    } catch (err) {
      if (err instanceof z.ZodError) return res.status(400).json({ message: 'Invalid filters.' });
      if (err.httpStatus) return res.status(err.httpStatus).json({ message: err.message });
      return next(err);
    }
  };
  router.get(
    '/overview',
    serve(async (req, subject) => {
      z.object({}).strict().parse(req.query);
      const today = dayIST();
      const [entry, person, profile] = await Promise.all([
        db.panchangaDaily.findFirst({
          where: { published: true, date: new Date(today + 'T00:00:00.000Z') },
        }),
        linkedPandit(db, env, subject),
        linkedAstrologer(db, env, subject),
      ]);
      return {
        today,
        panchanga: entry ? daily(entry, today) : null,
        profile: profile ? field(profile.name) : null,
        linked: !!person,
        provider: person ? field(person.name) : null,
      };
    }),
  );
  router.get(
    '/catalog/:section',
    serve(async (req, subject) => {
      const section = req.params.section;
      if (!Object.hasOwn(catalog, section)) throw fail(404, 'Unknown section.');
      return query(db, section, parameters(section, req.query), env, subject);
    }),
  );
  return router;
};
