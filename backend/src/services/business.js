'use strict';
const { z } = require('zod');
const { id, text, role, fail, check, log } = require('./roles');
const { contract, parse } = require('./businessForms');
const { select } = require('./partnerListings');
const office = require('./office');
const model = {
  SELLER: 'product',
  TEACHER: 'course',
  PUROHITH: 'pooja',
  TEMPLE: 'temple',
  LODGE: 'sgvFacility',
  ROOM: 'templeRoom',
  EVENT: 'communityEvent',
  VASTU: 'service',
  COMMUNITY: 'sgvCommunity',
};
const active = { in: ['PENDING', 'CONFIRMED'] };
const denied = () => {
  throw fail(403, 'This record is outside your approved business.');
};
const ensure = (v, s) => {
  if (!v) throw fail(409, s);
};
const listed = (l) => l?.publicId && !['ARCHIVED', 'HIDDEN'].includes(l.state);
const stamp = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);
const ownerKey = (k) => (k === 'ROOM' ? 'LODGE' : k);
const refs = (t) => t.kind + ' #' + t.recordId;
const activeGrant = async (db, actor, k) => check(db, actor, ownerKey(k));
async function addScope(db, g, n) {
  if (!g.scopes.includes(n))
    await db.sgvRoleGrant.update({
      where: { id: g.id },
      data: { scopes: [...g.scopes, n], revision: { increment: 1 } },
    });
}
async function link(db, actor, body) {
  const { templeId, userId, remove } = z
    .object({ templeId: id, userId: id, remove: z.boolean().default(false) })
    .strict()
    .parse(body);
  await check(db, actor, 'TEMPLE', templeId);
  const g = await check(db, userId, 'PUROHITH');
  ensure(await db.temple.findFirst({ where: { id: templeId, active: true } }), 'Inactive temple.');
  const pair = { templeId, panditId: g.panditId };
  if (remove) {
    ensure(
      !(await db.poojaBooking.count({ where: { ...pair, status: active } })),
      'Resolve open bookings before removing a priest.',
    );
    await db.templePandit.deleteMany({ where: pair });
    await db.sgvRoleGrant.update({
      where: { id: g.id },
      data: { scopes: g.scopes.filter((i) => i !== templeId), revision: { increment: 1 } },
    });
  } else {
    await db.templePandit.upsert({ where: { templeId_panditId: pair }, create: pair, update: {} });
    await addScope(db, g, templeId);
  }
  await log(db, actor, remove ? 'UNLINK' : 'LINK', 'Temple #' + templeId, g.profile.name, userId);
  return { ok: true };
}
async function hide(db, k, n) {
  if (k === 'TEMPLE') {
    ensure(
      !(await db.poojaBooking.count({ where: { templeId: n, status: active } })) &&
        !(await db.templeRoom.count({ where: { templeId: n, active: true } })) &&
        !(await db.sgvFacility.count({ where: { templeId: n, active: true } })),
      'Resolve linked bookings and accommodation first.',
    );
  }
  if (k === 'LODGE') {
    const links = await db.sgvRoomLink.findMany({ where: { facilityId: n } });
    await office.ensureFree(
      db,
      links.map((l) => l.roomId),
    );
  }
  if (k === 'ROOM') await office.ensureFree(db, [n]);
  await db[model[k]].update({ where: { id: n }, data: { active: false } });
}
async function sync(db, k, l, d, g, actor, photo) {
  const n = l.publicId,
    base = { description: d.description, active: true, imageUrl: d.imageUrl || null };
  const up = (patch) =>
    n ? db[model[k]].update({ where: { id: n }, data: patch }) : db[model[k]].create({ data: patch });
  let record;
  if (k === 'SELLER') {
    ensure(photo || d.imageUrl, 'Add a product photo or a secure image URL.');
    if (n) {
      const current = await db.product.findUnique({ where: { id: n } });
      ensure(
        current.stock === l.draft.baseStock,
        'Stock changed since editing. Refresh inventory before publishing.',
      );
    }
    const category =
      (await db.productCategory.findFirst({ where: { name: d.category } })) ||
      (await db.productCategory.create({ data: { name: d.category } }));
    record = await up({
      ...base,
      categoryId: category.id,
      sku: d.sku,
      name: d.name,
      price: Math.round((d.price - (d.discount || 0)) * 100) / 100,
      stock: d.stock,
      imageUrl: d.imageUrl || '/api/v1/provider-images/' + l.id,
    });
  } else if (k === 'TEACHER') {
    for (const member of d.team || []) await check(db, member, 'TEACHER');
    const current = await db.sgvDuty.findMany({
      where: { listingId: l.id, state: { in: ['PENDING', 'CONFIRMED', 'AWAITING_PAYMENT'] } },
    });
    for (const b of new Set(current.map((t) => t.batch))) {
      const batch = d.batches.find((t) => t.name === b);
      ensure(
        batch && batch.capacity >= current.filter((t) => t.batch === b && t.state !== 'PENDING').length,
        'Keep batches with current students and preserve reserved seats.',
      );
    }
    record = await up({
      ...base,
      title: d.name,
      category: d.category,
      duration: d.duration,
      fee: d.price,
    });
  } else if (k === 'PUROHITH') {
    ensure(
      g.scopes.includes(d.templeId) &&
        (await db.templePandit.findFirst({
          where: { templeId: d.templeId, panditId: g.panditId, temple: { active: true } },
        })),
      'Select a temple where this Purohith is authorised.',
    );
    if (n) {
      const rows = await db.poojaBooking.findMany({ where: { poojaId: n, status: active } });
      ensure(
        !rows.length ||
          (l.published.templeId === d.templeId &&
            l.published.duration === d.duration &&
            rows.every(
              (x) =>
                d.slots.includes(x.scheduledAt.toISOString()) &&
                rows.filter((b) => +b.scheduledAt === +x.scheduledAt).length <= (d.capacity || 1),
            )),
        'Keep booked slots, duration and temple while bookings are open.',
      );
    }
    record = await up({ ...base, name: d.name, durationMinutes: d.duration, price: d.price });
  } else if (k === 'TEMPLE') {
    record = await up({
      ...base,
      name: d.name,
      address: d.address,
      place: d.place,
      city: d.city,
      contactPhone: d.contactPhone,
    });
    const info = { templeId: record.id, timings: d.timings, seva: d.seva };
    await db.sgvTempleInfo.upsert({ where: { templeId: record.id }, create: info, update: info });
    if (g && !n) await addScope(db, g, record.id);
  } else if (k === 'LODGE') {
    ensure(
      !n || l.published.templeId === d.templeId,
      'A property with history cannot move to another temple.',
    );
    ensure(
      await db.temple.findFirst({ where: { id: d.templeId, active: true } }),
      'Select an active temple.',
    );
    record = await up({ name: d.name, templeId: d.templeId, address: d.address, active: true });
    if (g && !n) await addScope(db, g, record.id);
  } else if (k === 'ROOM') {
    ensure(!n || l.published.facilityId === d.facilityId, 'Room cannot be moved.');
    ensure(d.units === undefined || d.units === 1, 'Save one physical room at a time when editing.');
    if (n && d.blocks?.length) {
      const stays = await db.roomBooking.findMany({ where: { roomId: n, status: active } });
      ensure(
        !stays.some((s) =>
          d.blocks.some((day) => new Date(day) >= s.checkIn && new Date(day) < s.checkOut),
        ),
        'Blocked night overlaps a reservation.',
      );
    }
    ensure(!d.rates?.some((r) => r.price <= 0), 'Enter positive nightly rates.');
    record = await office.room(db, actor, {
      roomId: n || undefined,
      facilityId: d.facilityId,
      name: d.name,
      type: d.type,
      capacity: d.capacity,
      description: d.description,
      pricePerNight: d.price,
      active: true,
    });
  } else if (k === 'EVENT') {
    if (d.templeId)
      ensure(await db.temple.findFirst({ where: { id: d.templeId, active: true } }), 'Unknown temple.');
    if (d.communityId)
      ensure(
        await db.sgvCommunity.findFirst({ where: { id: d.communityId, active: true } }),
        'Unknown community.',
      );
    const seats = await db.sgvDuty.count({
      where: { listingId: l.id, state: { notIn: ['DECLINED', 'CANCELLED'] } },
    });
    ensure(
      d.capacity >= seats && (!seats || l.published.startsAt === d.startsAt),
      'Preserve reserved seats and event time.',
    );
    record = await up({ ...base, title: d.name, venue: d.venue, startsAt: new Date(d.startsAt) });
  } else if (k === 'VASTU') {
    const booked = await db.sgvDuty.findMany({
      where: { listingId: l.id, state: { in: ['PENDING', 'AWAITING_PAYMENT', 'CONFIRMED'] } },
    });
    ensure(
      !booked.length ||
        (l.published.duration === d.duration && booked.every((t) => d.slots.includes(t.info.when))),
      'Preserve booked appointments.',
    );
    record = await up({ ...base, name: d.name, price: d.price, category: 'VASTU' });
  } else
    record = await up({
      name: d.name,
      description: d.description,
      active: true,
      ...(!n ? { ownerId: actor } : {}),
    });
  return record.id;
}
// Present assigned pre-marketplace rows without changing the database on a GET.
// The first edit links the original public ID inside the same serializable transaction.
async function existing(db, k, r) {
  const name = r.name;
  if (k === 'TEMPLE') {
    const info = await db.sgvTempleInfo.findUnique({ where: { templeId: r.id } });
    return {
      name,
      description: r.description || '',
      address: r.address || '',
      city: r.city || '',
      place: r.place || '',
      contactPhone: r.contactPhone || '',
      timings: info?.timings || '',
      seva: info?.seva || '',
      ...(r.imageUrl ? { imageUrl: r.imageUrl } : {}),
    };
  }
  if (k === 'LODGE') return { name, address: r.address, templeId: r.templeId };
  if (k === 'ROOM') {
    const link = await db.sgvRoomLink.findUnique({ where: { roomId: r.id } });
    ensure(link, 'Link the room to a property first.');
    return {
      name,
      description: r.description || '',
      facilityId: link.facilityId,
      type: r.type || '',
      price: Number(r.pricePerNight),
      capacity: r.capacity,
    };
  }
  throw fail(400, 'Unsupported legacy resource.');
}
async function save(db, actor, body, admin = false) {
  const {
    kind: k,
    role: as,
    ownerId,
    listingId,
    existingId,
    revision,
    action,
    form,
    photo,
    stock,
  } = z
    .object({
      kind: z.enum(Object.keys(model)),
      role,
      ownerId: id.optional(),
      listingId: id.optional(),
      existingId: id.optional(),
      revision: id.optional(),
      action: z.enum(['PUBLISH', 'DRAFT', 'HIDE', 'DELETE', 'RESTORE']),
      form: z.record(z.unknown()).optional(),
      photo: text(437000).optional(),
      stock: z.number().int().nonnegative().optional(),
    })
    .strict()
    .parse(body);
  let l = listingId
    ? await db.sgvPartnerListing.findUnique({
        where: { id: listingId },
        select: { ...select, photo: true, livePhoto: true },
      })
    : null;
  if (listingId)
    ensure(l && l.role === k && revision === l.revision, 'Refresh this listing before editing.');
  if (!admin && as !== ownerKey(k) && !(as === 'TEMPLE' && k === 'PUROHITH')) denied();
  const mine = admin ? null : await check(db, actor, as);
  if (existingId) {
    ensure(!listingId && ['TEMPLE', 'LODGE', 'ROOM'].includes(k), 'Select a valid existing site.');
    const site = await db[model[k]].findFirst({ where: { id: existingId, active: true } });
    if (!site) denied();
    const draft = await existing(db, k, site);
    const scope = k === 'ROOM' ? draft.facilityId : site.id;
    if (!admin && !mine.scopes.includes(scope)) denied();
    if (admin && ownerId) await check(db, ownerId, ownerKey(k), scope);
    l = await db.sgvPartnerListing.create({
      data: {
        userId: admin ? ownerId || actor : actor,
        role: k,
        state: 'LIVE',
        publicId: site.id,
        draft,
        published: draft,
      },
    });
  }
  const staff = as === 'TEMPLE' && k === 'PUROHITH' && !admin;
  const userId =
    l?.userId ??
    (admin || staff ? ownerId : actor) ??
    (admin && ['COMMUNITY', 'TEMPLE', 'LODGE', 'ROOM'].includes(k) ? actor : null);
  if (!userId) throw fail(400, 'Select an approved provider.');
  const site = k === 'ROOM' ? l?.published?.facilityId : l?.publicId;
  const shared =
    !admin && l && (k === 'TEMPLE' || k === 'ROOM' || k === 'LODGE') && mine.scopes.includes(site);
  const helper =
    !admin && k === 'TEACHER' && l?.userId !== actor && listed(l) && l?.published?.team?.includes(actor);
  if (
    helper &&
    (!['PUBLISH', 'DRAFT'].includes(action) ||
      !form ||
      JSON.stringify((form.team || []).map(Number)) !== JSON.stringify(l.published.team || []))
  )
    denied();
  if (!admin && userId !== actor && !staff && !shared && !helper) denied();
  if (!admin && site && ['ROOM', 'TEMPLE', 'LODGE'].includes(k) && !shared) denied();
  if (!admin && k === 'PUROHITH' && l?.publicId && !mine.scopes.includes(l.published.templeId)) denied();
  if (
    staff &&
    l &&
    (!mine.scopes.includes(l.draft.templeId) ||
      (l.publicId && !mine.scopes.includes(l.published.templeId)))
  )
    denied();
  if (
    l?.publicId &&
    ['TEMPLE', 'LODGE', 'ROOM'].includes(k) &&
    !admin &&
    l.state === 'ARCHIVED' &&
    !mine.scopes.includes(site)
  )
    denied();
  if (l && action === 'DELETE' && !l.publicId) {
    await db.sgvPartnerListing.delete({ where: { id: l.id } });
    await log(db, actor, 'DELETE', k + ' #' + l.id, 'Draft removed');
    return { deleted: true };
  }
  if (l && ['HIDE', 'DELETE'].includes(action)) {
    ensure(l.publicId, 'Publish first or delete the draft.');
    await hide(db, k, l.publicId);
    await log(db, actor, action, k + ' #' + l.id, l.draft.name);
    return db.sgvPartnerListing.update({
      where: { id: l.id },
      data: { state: action === 'HIDE' ? 'HIDDEN' : 'ARCHIVED', revision: { increment: 1 } },
      select,
    });
  }
  ensure(
    ['PUBLISH', 'DRAFT', 'RESTORE'].includes(action) &&
      (!l || l.state !== 'ARCHIVED' || action === 'RESTORE'),
    'Refresh the offering.',
  );
  const officeOwned =
    admin &&
    ['TEMPLE', 'LODGE', 'ROOM', 'COMMUNITY'].includes(k) &&
    !!(await db.user.findFirst({ where: { id: userId, role: 'SUPER_ADMIN' } }));
  const g = shared ? mine : officeOwned ? null : await activeGrant(db, userId, k);
  const raw = form ?? l?.draft;
  if (!raw) throw fail(400, 'Enter listing details.');
  const { mode, baseStock, available, ...values } = raw;
  const d = parse(k, values);
  if (
    k === 'PUROHITH' &&
    (!g.scopes.includes(d.templeId) || (staff && !mine.scopes.includes(d.templeId)))
  )
    denied();
  if (k === 'ROOM' && g && !g.scopes.includes(d.facilityId)) denied();
  if (k === 'ROOM' && l?.publicId && l.published.facilityId !== d.facilityId)
    throw fail(409, 'Room cannot move between properties.');
  if (staff && l?.publicId && l.published.templeId !== d.templeId) denied();
  if (k === 'LODGE' && g && l?.publicId && !g.scopes.includes(l.publicId) && !admin) denied();
  if (k === 'ROOM' && (d.units || 1) > 1) {
    ensure(!l && d.units <= 30 && action === 'PUBLISH', 'Publish 1–30 new physical rooms at a time.');
    const created = [];
    for (let i = 1; i <= d.units; i++)
      created.push(
        await save(db, actor, { ...body, form: { ...d, units: 1, name: d.name + ' ' + i } }, admin),
      );
    return { count: created.length };
  }
  if (k === 'SELLER' && l?.publicId) {
    const current = await db.product.findUnique({ where: { id: l.publicId } });
    ensure(
      current.stock === (form ? stock : (baseStock ?? l.published.stock)),
      'Stock changed. Refresh and re-enter the new quantity.',
    );
    d.baseStock = current.stock;
  }
  const image =
    photo && k === 'SELLER'
      ? await require('./astroEnrollment').prepare(photo)
      : l?.photo || l?.livePhoto;
  const wasLive = listed(l);
  const data = {
    draft: d,
    photo: image,
    state: wasLive ? 'DRAFT' : l?.publicId ? 'HIDDEN' : 'DRAFT',
    note: null,
  };
  l = l
    ? await db.sgvPartnerListing.update({
        where: { id: l.id },
        data: { ...data, revision: { increment: 1 } },
        select,
      })
    : await db.sgvPartnerListing.create({ data: { ...data, userId, role: k }, select });
  if (action !== 'DRAFT') {
    const publicId = await sync(db, k, l, d, g, actor, image);
    delete d.baseStock;
    l = await db.sgvPartnerListing.update({
      where: { id: l.id },
      data: { publicId, published: d, draft: d, state: 'LIVE', livePhoto: image },
      select,
    });
  }
  if (!listingId && !existingId)
    await log(db, actor, 'LISTING_CREATED', k + ' #' + l.id, d.name, userId);
  await log(db, actor, action, k + ' #' + l.id, d.name, userId);
  return l;
}

const orderSteps = ['PENDING', 'ACCEPTED', 'PACKED', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED'];
const moneyKey = { ROOM: 'roomBookingId', POOJA: 'poojaBookingId', SERVICE: 'serviceRequestId' };
const index = (rows) => new Map(rows.map((r) => [r.id, r]));
const contact = { id: true, name: true, phone: true, email: true, createdAt: true, isActive: true };
const fromIds = (ids) => ({ id: { in: [...new Set(ids)] } });
async function view(db, actor, key) {
  const admin = !key,
    g = admin ? null : await check(db, actor, key);
  const where = admin
    ? {}
    : key === 'TEMPLE'
      ? {
          OR: [
            { kind: 'POOJA', scopeId: { in: g.scopes } },
            { role: key, scopeId: { in: g.scopes } },
          ],
        }
      : { role: key, userId: actor };
  const tasks = await db.sgvDuty.findMany({ where, orderBy: { updatedAt: 'desc' } });
  const refIds = (k) => tasks.filter((t) => t.kind === k).map((t) => t.recordId);
  const get = (k, m) =>
    db[m].findMany({ where: admin ? {} : fromIds(refIds(k)), orderBy: { id: 'desc' } });
  const [poojas, services, rooms, orders, commerce, payments, users, grants] = await Promise.all([
    get('POOJA', 'poojaBooking'),
    get('SERVICE', 'sgvServiceRequest'),
    get('ROOM', 'roomBooking'),
    get('ORDER', 'sgvShopOrder'),
    db.sgvCommerce.findMany({ where: admin ? {} : { orderId: { in: refIds('ORDER') } } }),
    db.payment.findMany({
      where: admin ? {} : { OR: Object.entries(moneyKey).map(([k, f]) => ({ [f]: { in: refIds(k) } })) },
      orderBy: { id: 'desc' },
    }),
    db.user.findMany({
      where: { role: 'CUSTOMER', ...(admin ? {} : fromIds(tasks.map((t) => t.customerId))) },
      select: contact,
    }),
    db.sgvRoleGrant.findMany({
      where: admin
        ? {}
        : { state: 'APPROVED', role: { in: [key, ...(key === 'TEMPLE' ? ['PUROHITH'] : [])] } },
      orderBy: { id: 'desc' },
    }),
  ]);
  const customers = index(users),
    ships = new Map(commerce.map((s) => [s.orderId, s])),
    publicRows = {
      POOJA: index(poojas),
      SERVICE: index(services),
      ROOM: index(rooms),
      ORDER: index(orders),
    };
  const records = [];
  const payIndex = new Map();
  for (const p of payments) {
    for (const [k, f] of Object.entries(moneyKey)) {
      if (!p[f]) continue;
      const key = k + '-' + p[f] + '-' + p.userId;
      if (!payIndex.has(key) || p.status === 'CAPTURED') payIndex.set(key, p);
    }
  }
  for (const t of tasks) {
    const row = publicRows[t.kind]?.get(t.recordId);
    if (!row) continue;
    if (
      !admin &&
      ((key === 'PUROHITH' && t.kind === 'POOJA') || key === 'LODGE') &&
      !g.scopes.includes(t.scopeId)
    )
      continue;
    const order = t.kind === 'ORDER',
      shipping = order ? ships.get(t.recordId) : null;
    const line = order && row.items.find((i) => i.productId === t.itemId);
    if (
      order &&
      (!line ||
        (!admin &&
          row.paymentMethod === 'RAZORPAY' &&
          shipping?.paymentStatus !== 'CAPTURED' &&
          row.status !== 'CANCELLED'))
    )
      continue;
    const payment = order ? null : payIndex.get(t.kind + '-' + t.recordId + '-' + row.userId);
    const amount = order
      ? Number(line.unitPrice ?? line.price ?? 0) * line.quantity
      : Number(row.amount ?? t.info.fee ?? 0);
    const paymentStatus = order
      ? shipping?.paymentStatus || row.paymentMethod
      : payment?.status || (amount ? 'UNPAID' : 'FREE');
    const state = ['CANCELLED', 'COMPLETED', 'DELIVERED'].includes(row.status) ? row.status : t.state;
    const client = customers.get(t.customerId);
    const provider = grants.find((v) => v.userId === t.userId && v.role === t.role);
    records.push({
      id: t.id,
      kind: t.kind,
      role: t.role,
      recordId: t.recordId,
      itemId: t.itemId,
      listingId: t.listingId,
      scopeId: t.scopeId,
      userId: t.userId,
      provider: provider?.profile.name,
      customerId: t.customerId,
      customer: client?.name || t.info.customer,
      phone: client?.phone,
      createdAt: row.createdAt,
      when: t.info.when,
      batch: t.batch,
      info: t.info,
      state,
      status: row.status,
      amount: Math.round(amount * 100) / 100,
      paymentStatus,
      paymentId: payment?.id,
      details: order
        ? {
            ...line,
            address: row.shippingAddress,
            contact: row.contact,
            shipment: t.info.shipment || shipping?.awb,
            courier: t.info.courier || shipping?.courier,
            tracking: shipping?.shipmentStatus,
          }
        : row,
      integrated: !!(shipping?.shipmentId || shipping?.action || shipping?.shippingOrderId),
      settlement: t.info.settlement || (paymentStatus === 'CAPTURED' ? 'PENDING' : null),
    });
  }
  const kinds = admin
    ? Object.keys(model)
    : key === 'LODGE'
      ? ['LODGE', 'ROOM']
      : key === 'TEMPLE'
        ? ['TEMPLE', 'PUROHITH']
        : [key];
  const listings = await db.sgvPartnerListing.findMany({
    where: {
      role: { in: kinds },
      ...(!admin && !['TEACHER', 'TEMPLE', 'LODGE'].includes(key) ? { userId: actor } : {}),
    },
    select: { ...select, updatedAt: true },
    orderBy: { id: 'desc' },
  });
  const inventory = index(
    await db.product.findMany({
      where: fromIds(listings.filter((l) => l.role === 'SELLER' && l.publicId).map((l) => l.publicId)),
    }),
  );
  const shown = listings
    .filter((l) => {
      if (admin) return true;
      if (key === 'PUROHITH' && l.publicId && !g.scopes.includes(l.published.templeId)) return false;
      if (key === 'TEMPLE' && l.role === 'PUROHITH')
        return (
          g.scopes.includes(l.draft.templeId) && (!l.publicId || g.scopes.includes(l.published.templeId))
        );
      if (['TEMPLE', 'LODGE'].includes(key) && l.publicId)
        return g.scopes.includes(l.role === 'ROOM' ? l.published.facilityId : l.publicId);
      return (
        l.userId === actor || (key === 'TEACHER' && listed(l) && l.published?.team?.includes(actor))
      );
    })
    .map((l) => {
      const stock = inventory.get(l.publicId)?.stock;
      const responsible = grants.find((v) => v.userId === l.userId && v.role === l.role);
      if (
        listed(l) &&
        ['SELLER', 'PUROHITH', 'TEACHER', 'EVENT', 'VASTU'].includes(l.role) &&
        (!responsible ||
          responsible.state !== 'APPROVED' ||
          (l.role === 'PUROHITH' && !responsible.scopes.includes(l.published.templeId)))
      )
        l.state = 'HIDDEN';
      return {
        ...l,
        owner: grants.find((v) => v.role === ownerKey(l.role) && v.userId === l.userId)?.profile.name,
        ...(l.role === 'SELLER' && l.publicId
          ? { stock, draft: { ...l.draft, stock: l.state === 'DRAFT' ? l.draft.stock : stock } }
          : {}),
      };
    });
  const temples = await db.temple.findMany({
    where: admin ? {} : { active: true },
    select: { name: true, id: true, active: true },
  });
  const facilities =
    admin || key === 'LODGE'
      ? await db.sgvFacility.findMany({ where: admin ? {} : fromIds(g.scopes) })
      : [];
  const communities =
    admin || key === 'EVENT'
      ? await db.sgvCommunity.findMany({
          where: admin ? {} : { active: true },
          select: { name: true, id: true, active: true },
        })
      : [];
  const links =
    admin || key === 'LODGE'
      ? await db.sgvRoomLink.findMany({ where: admin ? {} : { facilityId: { in: g.scopes } } })
      : [];
  const roomData = await db.templeRoom.findMany({ where: fromIds(links.map((l) => l.roomId)) });
  const today = stamp();
  const roomList = roomData.map((r) => ({
    ...r,
    ...links.find((l) => l.roomId === r.id),
    available:
      r.active &&
      links.find((l) => l.roomId === r.id)?.readiness === 'READY' &&
      facilities.some((f) => f.active && f.id === links.find((l) => l.roomId === r.id)?.facilityId) &&
      !shown.find((l) => l.role === 'ROOM' && l.publicId === r.id)?.published?.blocks?.includes(today) &&
      !rooms.some(
        (b) =>
          b.roomId === r.id &&
          active.in.includes(b.status) &&
          b.checkIn.toISOString().slice(0, 10) <= today &&
          b.checkOut.toISOString().slice(0, 10) > today,
      ),
  }));
  for (const k of ['TEMPLE', 'LODGE', 'ROOM']) {
    if (!kinds.includes(k)) continue;
    const sites =
      k === 'TEMPLE'
        ? await db.temple.findMany({ where: { active: true, ...(!admin ? fromIds(g.scopes) : {}) } })
        : k === 'ROOM'
          ? roomData
          : facilities;
    for (const site of sites) {
      if (!site.active || listings.some((l) => l.role === k && l.publicId === site.id)) continue;
      const draft = await existing(db, k, site);
      const scope = k === 'ROOM' ? draft.facilityId : site.id;
      const primary = grants.find(
        (a) => a.role === ownerKey(k) && a.state === 'APPROVED' && a.scopes.includes(scope),
      );
      shown.push({
        role: k,
        existingId: site.id,
        publicId: site.id,
        draft,
        published: draft,
        owner: primary?.profile.name,
        userId: primary?.userId,
        state: 'LIVE',
      });
    }
  }
  const output = {
    forms: Object.fromEntries(kinds.map((k) => [k, contract[k]])),
    listings: shown,
    records,
    facilities,
    rooms: roomList,
    communities,
    temples:
      admin || !['TEMPLE', 'PUROHITH'].includes(key)
        ? temples
        : temples.filter((t) => g.scopes.includes(t.id)),
    priests: grants
      .filter((r) => r.role === 'PUROHITH' && r.state === 'APPROVED')
      .map((r) => ({
        id: r.userId,
        name: r.profile.name,
        scopes: admin ? r.scopes : r.scopes.filter((i) => g.scopes.includes(i)),
      })),
  };
  if (!admin) return { ...output, grant: g };
  // Creator, publisher and fulfiller can be three different accounts.
  const trail = await db.sgvActivity.findMany({
    where: { action: { in: ['LISTING_CREATED', 'PUBLISH', 'RESTORE'] } },
    orderBy: { id: 'asc' },
    select: { actorId: true, action: true, reference: true, createdAt: true },
  });
  const actors = index(
    await db.user.findMany({
      where: fromIds(trail.map((e) => e.actorId)),
      select: { id: true, name: true },
    }),
  );
  const provenance = new Map();
  for (const e of trail) {
    const user = (actors.get(e.actorId)?.name || 'Account') + ' #' + e.actorId;
    const entry = provenance.get(e.reference) || {};
    if (e.action === 'LISTING_CREATED') entry.createdBy = user;
    else Object.assign(entry, { publishedBy: user, publishedAt: e.createdAt });
    provenance.set(e.reference, entry);
  }
  for (const item of shown) Object.assign(item, provenance.get(item.role + ' #' + item.id) || {});
  const indexByRef = new Map(
    shown.filter((l) => !!l.publicId).map((l) => [l.role + '#' + l.publicId, l]),
  );
  for (const rec of records) {
    const item =
      rec.kind === 'POOJA'
        ? indexByRef.get('PUROHITH#' + rec.details.poojaId)
        : rec.kind === 'ROOM'
          ? indexByRef.get('ROOM#' + rec.itemId)
          : null;
    if (item) rec.publishedBy = item.publishedBy;
    if (rec.kind === 'POOJA') {
      rec.temple = temples.find((t) => t.id === rec.scopeId)?.name;
      rec.templeCreator = indexByRef.get('TEMPLE#' + rec.scopeId)?.createdBy;
    }
  }
  return {
    ...output,
    grants,
    customers: users,
    partners: users.filter((u) => grants.some((r) => r.userId === u.id)),
    pandits: await db.pandit.findMany({ where: { active: true }, select: { id: true, name: true } }),
    payments,
    orders: orders.map((o) => require('./shop').present(o, ships.get(o.id), true)),
    activity: await db.sgvActivity.findMany({ orderBy: { id: 'desc' }, take: 150 }),
    refunds: await db.sgvRefundCase.findMany(),
  };
}
async function perform(db, actor, body, admin = false) {
  const { taskId, action, message, courier } = z
    .object({
      taskId: id,
      action: text(35),
      message: z.string().trim().max(800).default(''),
      courier: z.string().trim().max(100).default(''),
    })
    .strict()
    .parse(body);
  const t = await db.sgvDuty.findUnique({ where: { id: taskId } });
  if (!t || (!admin && t.userId !== actor)) denied();
  if (!admin) await check(db, actor, t.role, t.scopeId ?? undefined);
  if (
    action === 'QUOTE' &&
    t.kind === 'SERVICE' &&
    t.state === 'PENDING' &&
    !t.listingId &&
    ['PUROHITH', 'EVENT', 'VASTU', 'TEMPLE'].includes(t.role)
  ) {
    const fee = z.coerce
      .number()
      .nonnegative()
      .max(9999999)
      .multipleOf(0.01)
      .parse(text(14).parse(message));
    ensure(
      await db.sgvServiceRequest.findFirst({ where: { id: t.recordId, status: 'PENDING' } }),
      'This request is closed.',
    );
    await db.sgvDuty.update({ where: { id: t.id }, data: { info: { ...t.info, fee } } });
    await log(db, actor, 'QUOTE', refs(t), 'Proposed fee ₹' + fee, t.customerId);
    return { fee };
  }
  if (action === 'SETTLE' && admin) {
    if (!['ORDER', 'ROOM', 'POOJA', 'SERVICE'].includes(t.kind)) denied();
    ensure(
      t.userId && message && message !== 'PENDING' && !t.info.settlement,
      'Enter the external payout reference for an unsettled item.',
    );
    const received =
      t.kind === 'ORDER'
        ? await db.sgvCommerce.findFirst({ where: { orderId: t.recordId, paymentStatus: 'CAPTURED' } })
        : await db.payment.findFirst({
            where: { [moneyKey[t.kind]]: t.recordId, status: 'CAPTURED', userId: t.customerId },
          });
    const delivered =
      t.kind === 'ORDER' &&
      (await db.sgvShopOrder.findFirst({ where: { id: t.recordId, status: 'DELIVERED' } }));
    ensure(
      received && (delivered || ['DELIVERED', 'COMPLETED', 'CHECKED_OUT'].includes(t.state)),
      'Settle only verified and fulfilled transactions.',
    );
    await db.sgvDuty.update({
      where: { id: t.id },
      data: { info: { ...t.info, settlement: message, settledAt: new Date().toISOString() } },
    });
    await log(db, actor, action, refs(t), 'Payout reconciliation • ' + message, t.userId);
    return { ok: true };
  }
  if (t.kind === 'ORDER') {
    const { row, c } = await require('./shop').read(db, t.recordId);
    ensure(
      require('./shop').funded(row, c) &&
        !['CANCELLED', 'DELIVERED'].includes(row.status) &&
        !c?.action &&
        !c?.shipmentId &&
        !c?.shippingOrderId &&
        !c?.awb,
      'Use the integrated shipment or check order payment.',
    );
    ensure(
      row.status !== 'SHIPPED' || ['OUT_FOR_DELIVERY', 'DELIVERED'].includes(action),
      'Shipment is already on the way.',
    );
    const lines = await db.sgvDuty.findMany({ where: { kind: 'ORDER', recordId: t.recordId } });
    const own = lines.filter((x) => x.userId === t.userId);
    ensure(
      own.every(
        (x) =>
          orderSteps.indexOf(x.state) >= 0 && orderSteps[orderSteps.indexOf(x.state) + 1] === action,
      ),
      'Refresh this shipment and follow the status order.',
    );
    if (action === 'SHIPPED') ensure(message && courier, 'Add tracking reference and courier.');
    for (const item of own) {
      const info = {
        ...item.info,
        parcel: row.id + '-' + t.userId,
        ...(action === 'SHIPPED' ? { shipment: message, courier } : {}),
      };
      await db.sgvDuty.update({ where: { id: item.id }, data: { info, state: action } });
      item.state = action;
    }
    const progress = Math.min(...lines.map((x) => orderSteps.indexOf(x.state)));
    const status =
      lines.length === row.items.length && progress >= 3
        ? progress === 5
          ? 'DELIVERED'
          : 'SHIPPED'
        : 'PROCESSING';
    await db.sgvShopOrder.update({ where: { id: row.id }, data: { status } });
    await log(
      db,
      actor,
      action,
      refs(t),
      'Parcel ' + row.id + '-' + t.userId + ' • ' + action,
      t.customerId,
    );
    return { status };
  }
  if (action === 'ATTEND' && t.role === 'EVENT' && t.state === 'CONFIRMED') {
    await db.sgvDuty.update({ where: { id: t.id }, data: { info: { ...t.info, attended: true } } });
    await log(db, actor, 'ATTENDED', refs(t), 'Attendance recorded.', t.customerId);
    return { ok: true };
  }
  if (action === 'CANCEL' && admin && t.kind === 'SERVICE') {
    await require('./enrolments').protect(db, t.recordId, 'CANCELLED');
    ensure(
      ['PENDING', 'CONFIRMED', 'AWAITING_PAYMENT', 'DECLINED'].includes(t.state),
      'Already closed.',
    );
    await db.sgvServiceRequest.update({ where: { id: t.recordId }, data: { status: 'CANCELLED' } });
    await db.sgvDuty.update({ where: { id: t.id }, data: { state: 'CANCELLED' } });
    await log(db, actor, 'CANCELLED', refs(t), message || 'Office cancellation', t.customerId);
    return { ok: true };
  }
  if (!t.userId) throw fail(409, 'Assign an approved partner first.');
  const outcome = await require('./duties').update(db, t.userId, t.id, { action, message });
  if (admin) await log(db, actor, 'OFFICE', refs(t), action, t.userId);
  return outcome;
}
module.exports = { save, link, view, perform, listed };
