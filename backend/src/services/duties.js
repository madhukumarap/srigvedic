const { z } = require('zod');
const { id, fail, tx, log, check } = require('./roles');
const source = {
  ROOM: 'roomBooking',
  POOJA: 'poojaBooking',
  ORDER: 'sgvShopOrder',
  SERVICE: 'sgvServiceRequest',
};
const byKind = {
  COURSE: 'TEACHER',
  EVENT: 'EVENT',
  COMMUNITY_EVENT: 'EVENT',
  VASTU: 'VASTU',
  POOJA: 'PUROHITH',
  SERVICE: 'TEMPLE',
};
const closed = ['CANCELLED', 'COMPLETED', 'DISPATCHED', 'CHECKED_OUT', 'DELIVERED'];
const lookup = (db, role, publicId) =>
  db.sgvPartnerListing.findUnique({
    where: { role_publicId: { role, publicId } },
    select: { id: true, publicId: true, state: true, userId: true, published: true },
  });
async function duty(db, kind, row, role, info, extra = {}, silent = false) {
  const d = await db.sgvDuty.create({
    data: { kind, role, recordId: row.id, customerId: row.userId, info, ...extra },
  });
  if (!silent)
    await log(db, row.userId, 'RECEIVED', kind + ' #' + row.id, 'Request received.', row.userId);
  return d;
}
async function validatePooja(db, f) {
  const l = await lookup(db, 'PUROHITH', f.poojaId);
  if (l) {
    const g = await check(db, l.userId, 'PUROHITH', f.templeId);
    if (
      ['ARCHIVED', 'HIDDEN'].includes(l.state) ||
      l.published.templeId !== f.templeId ||
      !l.published.slots.includes(f.scheduledAt.toISOString()) ||
      (f.panditId && f.panditId !== g.panditId)
    )
      throw fail(409, 'Select a published temple, priest and time.');
    f.panditId = g.panditId;
    return l.published.capacity || 1;
  } else if (f.panditId) {
    const g = await db.sgvRoleGrant.findUnique({ where: { panditId: f.panditId } });
    if (g) await check(db, g.userId, 'PUROHITH', f.templeId);
  }
}
async function pooja(db, row, p, silent = false) {
  const g = row.panditId && (await db.sgvRoleGrant.findUnique({ where: { panditId: row.panditId } }));
  await duty(
    db,
    'POOJA',
    row,
    'PUROHITH',
    { title: p.name, when: row.scheduledAt.toISOString(), details: row.devoteeDetails },
    {
      userId: g?.state === 'APPROVED' && g.scopes.includes(row.templeId) ? g.userId : null,
      scopeId: row.templeId,
    },
    silent,
  );
  return row;
}
async function rooms(db, rows, dates) {
  if (dates && +dates.checkOut - +dates.checkIn > 366 * 86400000)
    throw fail(400, 'Maximum stay is one year.');
  const meta = await db.sgvPartnerListing.findMany({
    where: { role: 'ROOM', publicId: { in: rows.map((r) => r.id) } },
    select: { publicId: true, published: true },
  });
  const owners = await db.sgvRoleGrant.findMany({
    where: { role: 'LODGE' },
    select: { scopes: true, state: true },
  });

  const links = await db.sgvRoomLink.findMany({ where: { roomId: { in: rows.map((r) => r.id) } } });
  const places = await db.sgvFacility.findMany({ where: { active: true } });
  return rows.flatMap((r) => {
    const link = links.find((l) => l.roomId === r.id);
    if (!link) return [r];
    const f = places.find((p) => p.id === link.facilityId && p.templeId === r.templeId);
    if (
      !f ||
      (owners.some((g) => g.scopes.includes(f.id)) &&
        !owners.some((g) => g.state === 'APPROVED' && g.scopes.includes(f.id)))
    )
      return [];
    const info = meta.find((l) => l.publicId === r.id)?.published;
    if (info) {
      r.imageUrl = info.imageUrl;
      if (dates) {
        let total = 0;
        for (let i = +dates.checkIn; i < +dates.checkOut; i += 86400000) {
          const day = new Date(i).toISOString().slice(0, 10);
          if (info.blocks?.includes(day)) return [];
          total += Math.round(
            Number(info.rates?.find((x) => x.night === day)?.price ?? r.pricePerNight) * 100,
          );
        }
        r.stayTotal = total / 100;
      }
    }
    return f && link.readiness !== 'BLOCKED' ? [{ ...r, lodge: f.name, lodgeAddress: f.address }] : [];
  });
}
async function room(db, row, r, silent = false) {
  if (!silent && !(await rooms(db, [r])).length) throw fail(409, 'Room unavailable.');
  const l = await db.sgvRoomLink.findUnique({ where: { roomId: r.id } });
  const property = l && (await db.sgvFacility.findUnique({ where: { id: l.facilityId } }));
  const owner = property && !silent ? await require('./office').owner(db, property.id) : null;
  const name =
    (await db.user.findUnique({ where: { id: row.userId }, select: { name: true } }))?.name || '';
  await duty(
    db,
    'ROOM',
    row,
    'LODGE',
    {
      title: r.name,
      ...(!silent && property
        ? {
            property: property.name,
            propertyAddress: property.address,
            provider: owner?.profile.name || null,
          }
        : {}),
      customer: name,
      when: row.checkIn.toISOString().slice(0, 10) + ' to ' + row.checkOut.toISOString().slice(0, 10),
      guests: row.guests,
    },
    { scopeId: l?.facilityId, itemId: r.id, userId: owner?.userId || null },
    silent,
  );
  return row;
}
async function service(db, data, input, existing = false) {
  const role = byKind[data.kind];
  let courseInfo = {};
  let listing,
    batch,
    userId = null,
    scopeId = null;
  if (!existing && data.panditId && role !== 'PUROHITH') throw fail(400, 'Unknown service assignment.');
  if (role === 'TEACHER' && input.courseId) {
    const publicId = id.parse(input.courseId);
    const course = await db.course.findFirst({ where: { id: publicId, active: true } });
    if (!course) throw fail(404, 'Course unavailable.');
    data.title = course.title;
    courseInfo = { courseId: publicId, fee: Number(course.fee || 0) };
    listing = await lookup(db, role, publicId);
    if (listing) {
      if (['ARCHIVED', 'HIDDEN'].includes(listing.state)) throw fail(409, 'Course closed.');
      await check(db, listing.userId, role);
      const b = listing.published.batches.find((b) => b.name === input.batch);
      if (!b) throw fail(400, 'Select a valid batch.');
      batch = b.name;
      courseInfo.schedule = b.schedule;
      courseInfo.fee = Number(listing.published.price);
      userId = listing.userId;
      const where = { listingId: listing.id, batch };
      if (
        (await db.sgvDuty.count({
          where: { ...where, state: { in: ['CONFIRMED', 'AWAITING_PAYMENT'] } },
        })) >= b.capacity
      )
        throw fail(409, 'This batch is full.');
      if (
        await db.sgvDuty.findFirst({
          where: { ...where, customerId: data.userId, state: { notIn: ['CANCELLED', 'DECLINED'] } },
        })
      )
        throw fail(409, 'Already requested this batch.');
    }
  }
  const offer = role === 'EVENT' ? input.eventId : role === 'VASTU' ? input.serviceId : null;
  if (!existing && offer != null) {
    listing = await lookup(db, role, id.parse(offer));
    if (
      !listing ||
      !require('./business').listed(listing) ||
      !(await db[role === 'EVENT' ? 'communityEvent' : 'service'].findFirst({
        where: { id: id.parse(offer), active: true },
      }))
    )
      throw fail(409, 'Offering closed.');
    const provider = await check(db, listing.userId, role);
    if (input.providerId != null && id.parse(input.providerId) !== provider.id)
      throw fail(409, 'Select the published provider.');
    userId = listing.userId;
    const d = listing.published;
    data.title = d.name;
    const where = { listingId: listing.id, state: { notIn: ['DECLINED', 'CANCELLED'] } };
    courseInfo.fee = d.price;
    if (role === 'EVENT') {
      if (Date.parse(d.deadline) < Date.now() || (await db.sgvDuty.count({ where })) >= d.capacity)
        throw fail(409, 'Registration closed or event full.');
      if (await db.sgvDuty.findFirst({ where: { ...where, customerId: data.userId } }))
        throw fail(409, 'Already registered.');
      data.scheduledAt = new Date(d.startsAt);
      data.place = d.venue;
      batch = input.ticket || 'Standard';
      if (batch !== 'Standard') {
        const choice = d.tickets?.find((x) => x.name === batch);
        if (!choice) throw fail(400, 'Invalid ticket.');
        courseInfo.fee = choice.price;
      }
    } else {
      if (
        !data.scheduledAt ||
        data.scheduledAt <= new Date() ||
        !d.slots.includes(data.scheduledAt.toISOString())
      )
        throw fail(409, 'Select a future published slot.');
      const open = await db.sgvDuty.findMany({
        where: { role, userId, state: { in: ['PENDING', 'AWAITING_PAYMENT', 'CONFIRMED'] } },
      });
      if (
        open.some(
          (t) =>
            Date.parse(t.info.when) < +data.scheduledAt + d.duration * 60000 &&
            Date.parse(t.info.when) + (t.info.duration || 30) * 60000 > +data.scheduledAt,
        )
      )
        throw fail(409, 'Consultant is already booked.');
      courseInfo.duration = d.duration;
    }
  }
  if (role === 'PUROHITH' && data.panditId) {
    const g = await db.sgvRoleGrant.findUnique({ where: { panditId: data.panditId } });
    if (g && g.state === 'APPROVED') userId = g.userId;
    else if (g && !existing) throw fail(409, 'Purohith unavailable.');
  }
  if (role === 'TEMPLE' && input.templeId) {
    scopeId = id.parse(input.templeId);
    if (!(await db.temple.findFirst({ where: { id: scopeId, active: true } })))
      throw fail(400, 'Unknown temple.');
  }
  if (!existing && !listing && input.providerId != null) {
    if (!['VASTU', 'EVENT'].includes(role))
      throw fail(400, 'Choose a provider for an event or Vastu request.');
    const chosen = await db.sgvRoleGrant.findFirst({
      where: { id: id.parse(input.providerId), role, state: 'APPROVED' },
    });
    if (!chosen) throw fail(409, 'The selected provider is no longer available.');
    await check(db, chosen.userId, role);
    userId = chosen.userId;
  }
  if (!existing && !userId && (['VASTU', 'EVENT'].includes(role) || (role === 'TEMPLE' && scopeId))) {
    const approved = await db.sgvRoleGrant.findMany({
      where: { role, state: 'APPROVED' },
      select: { userId: true, scopes: true },
    });
    const candidates = approved.filter((g) => !scopeId || g.scopes.includes(scopeId));
    if (
      candidates.length === 1 &&
      (await db.user.findFirst({
        where: { id: candidates[0].userId, isActive: true, role: 'CUSTOMER' },
      }))
    )
      userId = candidates[0].userId;
  }
  const row = existing ? data : await db.sgvServiceRequest.create({ data });
  if (role)
    await duty(
      db,
      'SERVICE',
      row,
      role,
      {
        title: data.title,
        ...courseInfo,
        when: row.scheduledAt?.toISOString() || '',
        location: row.place,
        details: row.details,
        customer:
          (await db.user.findUnique({ where: { id: data.userId }, select: { name: true } }))?.name || '',
      },
      { userId, scopeId, listingId: listing?.id, batch },
      existing,
    );
  return row;
}
async function order(db, row) {
  for (const i of row.items) {
    const l = await lookup(db, 'SELLER', i.productId);
    if (!l) continue;
    await check(db, l.userId, 'SELLER');
    if (['ARCHIVED', 'HIDDEN'].includes(l.state)) throw fail(409, 'Product unavailable.');
    await duty(
      db,
      'ORDER',
      row,
      'SELLER',
      { title: i.name, quantity: i.quantity, sku: i.sku },
      { itemId: i.productId, listingId: l.id, userId: l.userId },
    );
  }
}
async function current(db, t) {
  return db[source[t.kind]].findUnique({
    where: { id: t.recordId },
    select: { status: true, ...(t.kind === 'ORDER' ? { paymentMethod: true } : {}) },
  });
}
async function accessible(db, t, g) {
  if (t.role !== g.role || (t.userId !== g.userId && !(t.role === 'LODGE' && t.userId == null)))
    return false;
  if (['TEMPLE', 'LODGE'].includes(t.role) || t.kind === 'POOJA') {
    if (!g.scopes.includes(t.scopeId)) return false;
    if (t.kind === 'ROOM') {
      const l = await db.sgvRoomLink.findUnique({ where: { roomId: t.itemId } });
      if (
        !l ||
        l.facilityId !== t.scopeId ||
        !(await db.sgvFacility.findFirst({ where: { id: t.scopeId, active: true } }))
      )
        return false;
    } else if (!(await db.temple.findFirst({ where: { id: t.scopeId, active: true } }))) return false;
    if (
      t.kind === 'POOJA' &&
      !(await db.templePandit.findFirst({ where: { templeId: t.scopeId, panditId: g.panditId } }))
    )
      return false;
  }
  if (
    t.listingId &&
    !(await db.sgvPartnerListing.findFirst({
      where: { id: t.listingId, userId: g.userId, role: t.role },
      select: { id: true },
    }))
  )
    return false;
  const row = await current(db, t);
  if (!row) return false;
  if (
    t.role === 'LODGE' &&
    t.userId == null &&
    (closed.includes(row.status) || closed.includes(t.state))
  )
    return false;
  if (
    row.paymentMethod === 'RAZORPAY' &&
    !(await db.sgvCommerce.findFirst({ where: { orderId: t.recordId, paymentStatus: 'CAPTURED' } }))
  )
    return false;
  return row.status;
}
async function tasks(db, g) {
  const rows = await db.sgvDuty.findMany({
    where: {
      role: g.role,
      OR: [
        { userId: g.userId },
        ...(g.role === 'LODGE' ? [{ userId: null, scopeId: { in: g.scopes } }] : []),
      ],
    },
    orderBy: { id: 'desc' },
    take: 250,
  });
  const result = [];
  for (const t of rows) {
    const bookingStatus = await accessible(db, t, g);
    if (!bookingStatus) continue;
    if (closed.includes(bookingStatus)) t.state = bookingStatus;
    const { customerId, userId, ...safe } = t;
    const payment =
      t.kind === 'SERVICE' && Number(t.info.fee) > 0
        ? await db.payment.findUnique({
            where: { serviceRequestId: t.recordId },
            select: { status: true },
          })
        : null;
    result.push({ ...safe, bookingStatus, paymentStatus: payment?.status });
  }
  return result;
}
async function assign(db, actor, taskId, body) {
  const t = await db.sgvDuty.findUnique({ where: { id: taskId } });
  if (!t || !['PENDING', 'DECLINED'].includes(t.state) || t.listingId || t.kind === 'ORDER')
    throw fail(409, 'This item cannot be reassigned.');
  const userId = id.parse(body.userId);
  const scopeId = t.role === 'TEMPLE' && !t.scopeId ? id.parse(body.scopeId) : t.scopeId;
  const g = await check(db, userId, t.role, scopeId);
  const state = await accessible(db, { ...t, userId, scopeId }, g);
  if (!state || closed.includes(state)) throw fail(409, 'Check the booking and location assignment.');
  if (t.kind === 'POOJA') {
    const row = await db.poojaBooking.findUnique({
      where: { id: t.recordId },
      include: { pooja: true },
    });
    const listing = await lookup(db, t.role, row.poojaId);
    if (listing && listing.userId !== userId)
      throw fail(409, 'The customer booked a specific priest. Contact them before rebooking.');
    const others = await db.poojaBooking.findMany({
      where: { id: { not: row.id }, panditId: g.panditId, status: { in: ['PENDING', 'CONFIRMED'] } },
      include: { pooja: true },
    });
    if (
      others.some(
        (r) =>
          r.scheduledAt.getTime() <
            row.scheduledAt.getTime() + (row.pooja.durationMinutes || 30) * 60000 &&
          r.scheduledAt.getTime() + (r.pooja.durationMinutes || 30) * 60000 > row.scheduledAt.getTime(),
      )
    )
      throw fail(409, 'Time slot occupied.');
    await db.poojaBooking.update({ where: { id: row.id }, data: { panditId: g.panditId } });
  }
  if (t.kind === 'SERVICE' && g.role === 'PUROHITH')
    await db.sgvServiceRequest.update({
      where: { id: t.recordId },
      data: { panditId: g.panditId, panditName: g.profile.name },
    });
  await log(
    db,
    actor,
    'ASSIGN',
    t.kind + ' #' + t.recordId,
    'Assigned to ' + g.profile.name,
    t.customerId,
  );
  return db.sgvDuty.update({ where: { id: t.id }, data: { userId, scopeId, state: 'PENDING' } });
}
async function update(db, actor, taskId, body) {
  const { action, message } = z
    .object({
      action: z.enum([
        'ACCEPT',
        'DECLINE',
        'COMPLETE',
        'MESSAGE',
        'ISSUE',
        'PACK',
        'DISPATCH',
        'CHECK_IN',
        'CHECK_OUT',
      ]),
      message: z.string().trim().max(900).default(''),
    })
    .strict()
    .parse(body);
  const t = await db.sgvDuty.findUnique({ where: { id: taskId } });
  if (!t) throw fail(404, 'Unknown assignment.');
  const status = await accessible(db, t, await check(db, actor, t.role));
  if (!status) throw fail(403, 'No access to this assignment.');
  if (t.kind === 'SERVICE' && action === 'COMPLETE')
    await require('./enrolments').protect(db, t.recordId, 'COMPLETED');
  if (closed.includes(status) || closed.includes(t.state)) throw fail(409, 'Assignment closed.');
  const ref = t.kind + ' #' + t.recordId;
  if (['MESSAGE', 'ISSUE'].includes(action)) {
    if (!message) throw fail(400, 'Enter a message.');
    await log(db, actor, action, ref, message, action === 'ISSUE' ? null : t.customerId);
    return { sent: true };
  }
  let state;
  if (t.kind === 'ORDER') {
    if (action === 'PACK' && t.state === 'PENDING') state = 'PACKED';
    if (action === 'DISPATCH' && t.state === 'PACKED' && message) state = 'DISPATCHED';
  } else if (t.kind === 'ROOM') {
    if (status !== 'CONFIRMED') throw fail(409, 'The office must confirm the reservation.');
    if (action === 'CHECK_IN' && t.state === 'PENDING') {
      const row = await db.roomBooking.findUnique({ where: { id: t.recordId } });
      const today = new Date(Date.now() + 19800000).toISOString().slice(0, 10);
      if (
        today < row.checkIn.toISOString().slice(0, 10) ||
        today >= row.checkOut.toISOString().slice(0, 10)
      )
        throw fail(409, 'Check-in is outside the stay.');
      const ready = await db.sgvRoomLink.updateMany({
        where: { roomId: t.itemId, readiness: 'READY' },
        data: { readiness: 'OCCUPIED' },
      });
      if (!ready.count) throw fail(409, 'Room is not ready.');
      state = 'CHECKED_IN';
    }
    if (action === 'CHECK_OUT' && t.state === 'CHECKED_IN') {
      state = 'CHECKED_OUT';
      await db.sgvRoomLink.update({ where: { roomId: t.itemId }, data: { readiness: 'CLEANING' } });
      await db.roomBooking.update({ where: { id: t.recordId }, data: { status: 'COMPLETED' } });
    }
  } else {
    if (action === 'DECLINE' && t.state === 'PENDING') {
      if (
        t.kind === 'POOJA' &&
        (await db.payment.findFirst({
          where: { poojaBookingId: t.recordId, status: { in: ['CREATED', 'AUTHORIZED', 'CAPTURED'] } },
        }))
      )
        throw fail(409, 'Contact the office about this payment first.');
      state = 'DECLINED';
    }
    if (action === 'ACCEPT' && t.state === 'PENDING') {
      if (['VASTU', 'EVENT'].includes(t.role) && !message) throw fail(400, 'Confirm date and location.');
      if (t.role === 'TEACHER' && t.listingId) {
        const l = await db.sgvPartnerListing.findUnique({
          where: { id: t.listingId },
          select: { published: true },
        });
        if (!l?.published) throw fail(409, 'Course unavailable.');
        const b = l.published.batches.find((b) => b.name === t.batch);
        if (
          !b ||
          (await db.sgvDuty.count({
            where: {
              listingId: t.listingId,
              batch: t.batch,
              state: { in: ['CONFIRMED', 'AWAITING_PAYMENT'] },
            },
          })) >= b.capacity
        )
          throw fail(409, 'Class full.');
      }
      state = t.kind === 'SERVICE' && Number(t.info.fee) > 0 ? 'AWAITING_PAYMENT' : 'CONFIRMED';
    }
    if (action === 'COMPLETE' && status === 'CONFIRMED' && t.state === 'CONFIRMED') state = 'COMPLETED';
    if (
      state &&
      state !== 'AWAITING_PAYMENT' &&
      state !== 'DECLINED' &&
      (t.kind === 'SERVICE' ||
        state === 'COMPLETED' ||
        (t.kind === 'POOJA' &&
          state === 'CONFIRMED' &&
          Number((await db.poojaBooking.findUnique({ where: { id: t.recordId } })).amount) === 0))
    )
      await db[source[t.kind]].update({ where: { id: t.recordId }, data: { status: state } });
  }
  if (!state) throw fail(409, 'Invalid transition or missing details.');
  await db.sgvDuty.update({
    where: { id: t.id },
    data: {
      state,
      info: { ...t.info, ...(message ? { update: message } : {}) },
      ...(state === 'DECLINED' ? { userId: null } : {}),
    },
  });
  await log(
    db,
    actor,
    state,
    ref,
    (state === 'DECLINED' ? 'Awaiting office review' : state.replaceAll('_', ' ')) +
      (message && state !== 'DECLINED' ? ' • ' + message : ''),
    t.customerId,
  );
  return { state };
}
module.exports = { pooja, validatePooja, room, rooms, service, order, tasks, assign, update, byKind };
