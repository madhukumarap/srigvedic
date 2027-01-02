'use strict';
const { z } = require('zod');
const { id, text, fail, profile, log, decide } = require('./roles');
const { assertVisible } = require('./adminTrash');
const active = { in: ['PENDING', 'CONFIRMED'] };
const person = { id: true, name: true, phone: true, email: true, place: true, isActive: true };
const index = (rows) => new Map(rows.map((r) => [r.id, r]));
async function owner(db, location) {
  const gs = (await db.sgvRoleGrant.findMany({ where: { role: 'LODGE', state: 'APPROVED' } })).filter(
    (g) => g.scopes.includes(location),
  );
  return gs.length === 1 &&
    (await db.user.findFirst({
      where: { id: gs[0].userId, isActive: true, role: 'CUSTOMER' },
      select: { id: true },
    }))
    ? gs[0]
    : null;
}
async function addOffice(db, result, admin) {
  if (admin.role === 'SUPER_ADMIN') {
    const hidden = await db.sgvAdminTrash.findMany({
      where: { resource: 'astrologers' },
      select: { recordId: true },
    });
    const reviews = await db.sgvPartnerReview.findMany();
    const astro = await db.sgvAstrologer.findMany({
      where: { id: { notIn: hidden.map((x) => x.recordId) } },
    });
    result.astrologers = astro.map((a) => ({
      ...a,
      review: reviews.find((r) => r.astrologerId === a.id),
    }));
    result.consultations = await db.sgvConsultation.findMany({
      select: {
        id: true,
        customerId: true,
        customerName: true,
        astrologerId: true,
        topic: true,
        status: true,
        scheduledAt: true,
      },
    });
    result.partners = await db.user.findMany({
      where: { id: { in: [...new Set([...result.grants, ...astro].map((g) => g.userId))] } },
      select: person,
    });
    const tasks = await db.sgvDuty.findMany({ orderBy: { updatedAt: 'desc' } });
    const users = index(
      await db.user.findMany({
        where: { id: { in: [...new Set(tasks.map((t) => t.customerId))] } },
        select: person,
      }),
    );
    const records = (kind) => ({
      id: { in: tasks.filter((t) => t.kind === kind).map((t) => t.recordId) },
    });
    const joined = {
      SERVICE: index(
        await db.sgvServiceRequest.findMany({
          where: records('SERVICE'),
          select: { id: true, status: true, scheduledAt: true, place: true, kind: true, contact: true },
        }),
      ),
      POOJA: index(
        await db.poojaBooking.findMany({
          where: records('POOJA'),
          select: { id: true, status: true, scheduledAt: true, amount: true, templeId: true },
        }),
      ),
      ROOM: index(
        await db.roomBooking.findMany({
          where: records('ROOM'),
          select: { id: true, status: true, amount: true, checkIn: true, checkOut: true },
        }),
      ),
      ORDER: index(
        await db.sgvShopOrder.findMany({ where: records('ORDER'), select: { id: true, status: true } }),
      ),
    };
    const payments = await db.payment.findMany({
      where: { serviceRequestId: { not: null } },
      select: { serviceRequestId: true, id: true, status: true, amount: true },
    });
    const pay = new Map(payments.map((p) => [p.serviceRequestId, p]));
    result.tasks = tasks.map((t) => ({
      ...t,
      customer: users.get(t.customerId),
      booking: joined[t.kind]?.get(t.recordId),
      payment: t.kind === 'SERVICE' ? pay.get(t.recordId) : undefined,
    }));
  }
  if (['SUPER_ADMIN', 'TEMPLE_ADMIN'].includes(admin.role)) {
    const owners = await db.sgvRoleGrant.findMany({ where: { role: 'LODGE', state: 'APPROVED' } });
    const contacts = index(
      await db.user.findMany({
        where: { id: { in: owners.map((g) => g.userId) }, role: 'CUSTOMER' },
        select: person,
      }),
    );
    result.owners = owners
      .filter((g) => contacts.has(g.userId))
      .map((g) => ({ ...contacts.get(g.userId), name: g.profile.name, scopes: g.scopes }));
  }
}
async function stays(db, actor, query) {
  const { page, roomId, facilityId, status, search } = z
    .object({
      page: id.max(99999).default(1),
      roomId: id.optional(),
      facilityId: id.optional(),
      status: z.enum(['PENDING', 'CONFIRMED', 'CANCELLED', 'COMPLETED']).optional(),
      search: z.string().trim().max(100).default(''),
    })
    .strict()
    .parse(query);
  const links = await db.sgvRoomLink.findMany();
  const where = { roomId, status };
  if (facilityId)
    where.AND = [
      { roomId: { in: links.filter((l) => l.facilityId === facilityId).map((l) => l.roomId) } },
    ];
  if (search) {
    const contains = { contains: search };
    const users = await db.user.findMany({
      where: { OR: [{ phone: contains }, { name: contains }, { email: contains }] },
      select: { id: true },
    });
    const sites = await db.sgvFacility.findMany({ where: { name: contains }, select: { id: true } });
    where.OR = [
      { userId: { in: users.map((u) => u.id) } },
      { room: { name: contains } },
      {
        roomId: {
          in: links.filter((l) => sites.some((p) => p.id === l.facilityId)).map((l) => l.roomId),
        },
      },
    ];
    if (/^#?\d{1,9}$/.test(search)) where.OR.push({ id: Number(search.replace('#', '')) });
  }
  const total = await db.roomBooking.count({ where });
  const bookings = await db.roomBooking.findMany({
    where,
    orderBy: { id: 'desc' },
    take: 25,
    skip: (page - 1) * 25,
    include: { room: { include: { temple: { select: { id: true, name: true } } } } },
  });
  const users = index(
    await db.user.findMany({ where: { id: { in: bookings.map((b) => b.userId) } }, select: person }),
  );
  const ids = bookings.map((b) => b.id);
  const tasks = await db.sgvDuty.findMany({ where: { kind: 'ROOM', recordId: { in: ids } } });
  const payments =
    actor.role === 'SUPER_ADMIN'
      ? await db.payment.findMany({
          where: { roomBookingId: { in: ids } },
          orderBy: { id: 'desc' },
          select: {
            roomBookingId: true,
            status: true,
            amount: true,
            providerPaymentId: true,
            createdAt: true,
            id: true,
          },
        })
      : null;
  return {
    total,
    page,
    rows: bookings.map((b) => {
      const t = tasks.find((t) => t.recordId === b.id);
      return {
        ...b,
        customer: users.get(b.userId),
        operation: t?.state,
        atBooking: t?.info?.property
          ? { property: t.info.property, address: t.info.propertyAddress, provider: t.info.provider }
          : null,
        payments: payments?.filter((p) => p.roomBookingId === b.id),
      };
    }),
  };
}
async function ensureFree(db, roomIds) {
  if (!roomIds.length) return;
  if (
    (await db.roomBooking.findFirst({
      where: { roomId: { in: roomIds }, status: active },
      select: { id: true },
    })) ||
    (await db.sgvRoomLink.findFirst({ where: { roomId: { in: roomIds }, readiness: 'OCCUPIED' } }))
  )
    throw fail(409, 'Resolve open reservations before closing or moving this room.');
}
async function room(db, actor, body) {
  const { roomId, facilityId, ...data } = z
    .object({
      roomId: id.optional(),
      facilityId: id,
      name: text(160),
      type: text(100),
      description: z.string().trim().max(2000).default(''),
      capacity: id.max(99),
      pricePerNight: z.number().positive().max(9999999).multipleOf(0.01),
      active: z.boolean(),
    })
    .strict()
    .parse(body);
  const f = await db.sgvFacility.findUnique({ where: { id: facilityId } });
  if (
    !f ||
    (data.active &&
      (!f.active || !(await db.temple.findFirst({ where: { id: f.templeId, active: true } }))))
  )
    throw fail(409, 'Choose an open property and temple.');
  if (roomId) {
    await assertVisible(db, 'rooms', roomId);
    const old = await db.templeRoom.findFirst({ where: { id: roomId, templeId: f.templeId } });
    if (!old) throw fail(409, 'Choose a property at the same temple.');
    const link = await db.sgvRoomLink.findUnique({ where: { roomId } });
    if (!data.active || (link && link.facilityId !== facilityId)) await ensureFree(db, [roomId]);
    if (
      data.capacity < old.capacity &&
      (await db.roomBooking.findFirst({
        where: { roomId, status: active, guests: { gt: data.capacity } },
      }))
    )
      throw fail(409, 'Capacity is below an existing guest count.');
  }
  const r = roomId
    ? await db.templeRoom.update({ where: { id: roomId }, data })
    : await db.templeRoom.create({ data: { ...data, templeId: f.templeId } });
  const old = await db.sgvRoomLink.findUnique({ where: { roomId: r.id } });
  if (old?.facilityId !== facilityId) {
    await db.sgvRoomLink.upsert({
      where: { roomId: r.id },
      create: { roomId: r.id, facilityId },
      update: { facilityId },
    });
    const g = await owner(db, facilityId);
    await db.sgvDuty.updateMany({
      where: { kind: 'ROOM', itemId: r.id, state: 'PENDING' },
      data: { scopeId: facilityId, userId: g?.userId || null },
    });
  }
  await log(db, actor, !data.active ? 'ARCHIVE' : roomId ? 'UPDATE' : 'CREATE', 'Room #' + r.id, r.name);
  return r;
}
async function manage(db, actor, body) {
  const input = z
    .object({
      grantId: id,
      revision: id,
      profile: profile.omit({ panditId: true }).optional(),
      reason: text(500).optional(),
    })
    .strict()
    .parse(body);
  const g = await db.sgvRoleGrant.findUnique({ where: { id: input.grantId } });
  if (!g || g.revision !== input.revision || g.state === 'ARCHIVED')
    throw fail(409, 'Refresh the partner directory.');
  let data;
  if (input.reason) {
    if (g.state === 'APPROVED')
      await decide(db, actor, {
        userId: g.userId,
        role: g.role,
        revision: g.revision,
        state: 'REVOKED',
        note: input.reason,
      });
    data = { state: 'ARCHIVED', scopes: [], note: input.reason };
  } else {
    if (!input.profile) throw fail(400, 'Enter a profile.');
    if (g.role !== 'LODGE' && input.profile.propertyName)
      throw fail(400, 'Only owners can submit a property.');
    data = { profile: { ...g.profile, ...input.profile } };
  }
  const saved = await db.sgvRoleGrant.update({
    where: { id: g.id },
    data: { ...data, revision: { increment: 1 } },
  });
  await log(
    db,
    actor,
    input.reason ? 'ARCHIVE_ROLE' : 'PROFILE_EDIT',
    g.role + ' #' + g.id,
    input.reason || 'Professional details updated.',
    g.userId,
  );
  return saved;
}
async function astro(db, actor, body) {
  const { astrologerId, userId, revision, legalName, proofType, city, consent, ...fields } = z
    .object({
      astrologerId: id.optional(),
      userId: id,
      revision: z.number().int().nonnegative(),
      name: text(120),
      specialization: text(),
      experience: z.coerce.number().int().min(0).max(80),
      languages: text(),
      bio: z.string().trim().max(3000),
      city: text(120),
      legalName: text(120)
        .min(2)
        .refine((s) => !/[0-9]/.test(s)),
      proofType: z.enum(['AADHAAR', 'PASSPORT', 'DRIVING_LICENCE', 'VOTER_ID']),
      consent: z.literal(true),
    })
    .strict()
    .parse(body);
  if (
    !(await db.user.findFirst({
      where: { id: userId, isActive: true, role: 'CUSTOMER' },
      select: { id: true },
    }))
  )
    throw fail(409, 'Select an active SGV account.');
  let a = await db.sgvAstrologer.findUnique({ where: { userId } });
  if ((a?.id ?? null) !== (astrologerId ?? null))
    throw fail(409, 'Check the existing profile for this account.');
  if (!a && !(await db.sgvRoleGrant.findFirst({ where: { userId, state: 'APPROVED' } })))
    throw fail(409, 'Choose a verified partner or use the regular Astro application.');
  if (a) {
    await assertVisible(db, 'astrologers', a.id);
    if (await db.sgvConsultation.findFirst({ where: { astrologerId: a.id, status: active } }))
      throw fail(409, 'Resolve open consultations before changing a published profile.');
  }
  const prior = a && (await db.sgvPartnerReview.findUnique({ where: { astrologerId: a.id } }));
  if ((prior?.revision ?? 0) !== revision) throw fail(409, 'Refresh the profile.');
  const data = { ...fields, approved: false, available: false };
  a = a
    ? await db.sgvAstrologer.update({ where: { id: a.id }, data })
    : await db.sgvAstrologer.create({ data: { ...data, userId } });
  const review = {
    legalName,
    proofType,
    city,
    consentAt: new Date(),
    reviewedAt: null,
    reviewedBy: null,
    reviewNote: null,
  };
  await db.sgvPartnerReview.upsert({
    where: { astrologerId: a.id },
    create: { astrologerId: a.id, ...review },
    update: { ...review, revision: { increment: 1 } },
  });
  await log(
    db,
    actor,
    'ASTRO_REVIEW',
    'Astrologer #' + a.id,
    'SGV profile submitted for review.',
    userId,
  );
  return a;
}
module.exports = { owner, addOffice, stays, ensureFree, room, manage, astro };
