'use strict';
const { fail, check, log } = require('./roles');
const reserved = ['CONFIRMED', 'AWAITING_PAYMENT'];
const task = (db, id) => db.sgvDuty.findFirst({ where: { kind: 'SERVICE', recordId: id } });
async function quote(db, row) {
  const t = await task(db, row.id);
  if (
    !t ||
    t.state !== 'AWAITING_PAYMENT' ||
    row.status !== 'PENDING' ||
    row.userId !== t.customerId ||
    !t.userId
  )
    throw fail(409, 'Wait for acceptance before paying.');
  await check(db, t.userId, t.role, t.scopeId);
  if (
    t.listingId &&
    !(await db.sgvPartnerListing.findFirst({
      where: { id: t.listingId, userId: t.userId, state: { not: 'ARCHIVED' } },
      select: { id: true },
    }))
  )
    throw fail(409, 'Contact the office about this course.');
  const fee = Number(t.info.fee);
  if (!Number.isFinite(fee) || fee <= 0) throw fail(409, 'No service fee due.');
  return fee;
}
async function capture(db, p) {
  const t = await task(db, p.serviceRequestId);
  const row = await db.sgvServiceRequest.findUnique({ where: { id: p.serviceRequestId } });
  if (
    !row ||
    !t ||
    row.userId !== p.userId ||
    t.customerId !== p.userId ||
    row.status !== 'PENDING' ||
    t.state !== 'AWAITING_PAYMENT' ||
    Number(t.info.fee) !== Number(p.amount)
  ) {
    await log(
      db,
      p.userId,
      'PAYMENT_REVIEW',
      'Payment #' + p.id,
      'Payment received. Contact the office to reconcile this request.',
      p.userId,
    );
    return;
  }
  await db.sgvDuty.update({ where: { id: t.id }, data: { state: 'CONFIRMED' } });
  await db.sgvServiceRequest.update({ where: { id: row.id }, data: { status: 'CONFIRMED' } });
  await log(
    db,
    p.userId,
    'CONFIRMED',
    row.title,
    'Payment verified. Your place is confirmed.',
    p.userId,
  );
}
async function protect(db, id, status) {
  const t = await task(db, id);
  if (!t) return;
  if (status === 'CANCELLED') {
    if (
      await db.payment.findFirst({
        where: { serviceRequestId: id, status: { in: ['CREATED', 'AUTHORIZED', 'CAPTURED'] } },
      })
    )
      throw fail(409, 'Resolve checkout or refund with the office before cancellation.');
    return;
  }
  if (status === 'CONFIRMED' && (t.listingId || Number(t.info.fee) > 0))
    throw fail(409, 'Accept through the assignment to enforce the seat limit and fee.');
  if (
    status === 'COMPLETED' &&
    Number(t.info.fee) > 0 &&
    !(await db.payment.findFirst({ where: { serviceRequestId: id, status: 'CAPTURED' } }))
  )
    throw fail(409, 'Payment has not been verified.');
}
async function enrich(db, rows) {
  const duties = await db.sgvDuty.findMany({
    where: { kind: 'SERVICE', recordId: { in: rows.map((r) => r.id) } },
  });
  const [providers, payments, listings] = await Promise.all([
    db.sgvRoleGrant.findMany({
      where: { userId: { in: duties.map((t) => t.userId).filter(Boolean) }, state: 'APPROVED' },
      select: { userId: true, profile: true, role: true },
    }),
    db.payment.findMany({
      where: { serviceRequestId: { in: rows.map((r) => r.id) } },
      select: { id: true, amount: true, status: true, serviceRequestId: true, userId: true },
    }),
    db.sgvPartnerListing.findMany({
      where: { id: { in: duties.map((t) => t.listingId).filter(Boolean) } },
      select: { id: true, published: true },
    }),
  ]);
  return rows.map((r) => {
    const t = duties.find((x) => x.recordId === r.id && x.customerId === r.userId);
    if (!t) return r;
    const g = providers.find((x) => x.role === t.role && x.userId === t.userId);
    const pay = payments.find((x) => x.serviceRequestId === r.id && x.userId === r.userId);
    const course = listings.find((x) => x.id === t.listingId)?.published;
    const joined =
      g &&
      t.state === 'CONFIRMED' &&
      r.status === 'CONFIRMED' &&
      (!Number(t.info.fee) || pay?.status === 'CAPTURED');
    const batch = course?.batches?.find((b) => b.name === t.batch);
    return {
      ...r,
      ...(joined
        ? {
            meetingUrl: batch?.meetingUrl || course?.meetingUrl,
            joiningInstructions: batch?.instructions,
            contactEmail: course?.contactEmail,
            announcement: course?.announcement,
          }
        : {}),
      partner: g?.profile.name,
      providerRole: t.role,
      batch: t.batch,
      schedule: course?.batches?.find((b) => b.name === t.batch)?.schedule || t.info.schedule,
      mode: course?.mode,
      syllabus: course?.syllabus,
      workState: t.state,
      update: t.state === 'DECLINED' ? undefined : t.info.update,
      fee: t.info.fee,
      paymentStatus: pay?.status,
      paymentId: pay?.id,
      canPay:
        !!g &&
        t.state === 'AWAITING_PAYMENT' &&
        (!pay || pay.status === 'CREATED') &&
        r.status === 'PENDING',
    };
  });
}
module.exports = { reserved, quote, capture, protect, enrich };
