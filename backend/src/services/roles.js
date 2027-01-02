const { z } = require('zod');
const docs = require('./astroEnrollment');
const { fail } = docs;
const role = z.enum(['PUROHITH', 'TEACHER', 'SELLER', 'TEMPLE', 'LODGE', 'EVENT', 'VASTU']);
const id = z.coerce.number().int().positive().max(2147483647);
const text = (max = 180) => z.string().trim().min(1).max(max);
const tx = (db, fn) => db.$transaction(fn, { isolationLevel: 'Serializable', timeout: 15000 });
const log = (db, actorId, action, reference, message, userId = null) =>
  db.sgvActivity.create({ data: { actorId, userId, action, reference, message } });
const grant = (db, userId, role) =>
  db.sgvRoleGrant.findUnique({ where: { userId_role: { userId, role } } });
const models = {
  EVENT: 'communityEvent',
  VASTU: 'service',
  PUROHITH: 'pooja',
  SELLER: 'product',
  TEACHER: 'course',
};
async function check(db, userId, key, scope) {
  const g = await grant(db, userId, role.parse(key));
  if (
    g?.state !== 'APPROVED' ||
    (scope != null && !g.scopes.includes(scope)) ||
    !(await db.user.findFirst({ where: { id: userId, isActive: true, role: 'CUSTOMER' } }))
  )
    throw fail(403, 'No active permission for this role or location.');
  if (key === 'PUROHITH' && !(await db.pandit.findFirst({ where: { id: g.panditId, active: true } })))
    throw fail(403, 'Inactive Purohith profile.');
  return g;
}
const profile = z
  .object({
    name: text(120),
    city: text(),
    expertise: text(),
    languages: text(),
    experience: z.coerce.number().int().min(0).max(80),
    qualifications: text(750),
    panditId: id.optional(),
    propertyName: text(160).optional(),
    propertyAddress: text(500).optional(),
    propertyRooms: id.max(10000).optional(),
  })
  .strict();
const payout = z
  .object({
    holder: text(120),
    bank: text(120),
    account: z
      .string()
      .trim()
      .regex(/^\d{6,22}$/),
    ifsc: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/),
    upi: z
      .string()
      .trim()
      .max(120)
      .regex(/^[a-z0-9._-]{2,}@[a-z0-9.-]{2,}$/i),
    type: z.enum(['VOTER_ID', 'DRIVING_LICENCE', 'PASSPORT', 'MASKED_AADHAAR']),
  })
  .strict();
async function apply(db, user, body) {
  const input = z
    .object({
      role,
      profile,
      payout,
      consent: z.literal(true),
      identity: text(437000),
      certificate: text(437000).optional(),
    })
    .strict()
    .parse(body);
  const { role: key, profile: p } = input;
  if (['TEMPLE', 'LODGE'].includes(key) && !input.certificate)
    throw fail(400, 'Attach proof of representation or property ownership.');
  if (key !== 'LODGE' && (p.propertyName || p.propertyAddress || p.propertyRooms))
    throw fail(400, 'Only owners can submit property details.');
  if (key !== 'PUROHITH' && p.panditId) throw fail(400, 'Only a Purohith can link a Pandit ID.');
  const userId = user.id;
  const existing = await grant(db, userId, key);
  if (existing && !['CHANGES', 'DECLINED'].includes(existing.state))
    throw fail(409, 'This role is already registered. Contact the office.');
  const [image, cert] = await Promise.all([
    docs.prepare(input.identity),
    docs.prepare(input.certificate),
  ]);
  return tx(db, async (t) => {
    const old = await grant(t, userId, key);
    if (old?.revision !== existing?.revision) throw fail(409, 'Refresh your roles.');
    const record = await t.sgvPartnerVerification.create({
      data: {
        userId,
        identity: docs.seal(image, userId, 'partner-id'),
        certificate: cert ? docs.seal(cert, userId, 'partner-cert') : null,
        payout: docs.seal(Buffer.from(JSON.stringify(input.payout)), userId, 'partner-bank'),
      },
    });
    const data = {
      state: 'PENDING',
      scopes: [],
      profile: p,
      verificationId: record.id,
      note: null,
      verifiedBy: null,
    };
    const result = await t.sgvRoleGrant.upsert({
      where: { userId_role: { userId, role: key } },
      create: { userId, role: key, ...data },
      update: { ...data, revision: { increment: 1 } },
    });
    if (old)
      await t.sgvPartnerVerification.deleteMany({
        where: {
          id: old.verificationId,
          userId,
          NOT: {
            id: {
              in: (
                await t.sgvRoleGrant.findMany({ where: { userId }, select: { verificationId: true } })
              ).map((g) => g.verificationId),
            },
          },
        },
      });
    await log(t, userId, 'APPLIED', key, 'Application submitted for review.', userId);
    return result;
  });
}
async function proof(db, actor, grantId, view) {
  const g = await db.sgvRoleGrant.findUnique({ where: { id: grantId } });
  if (!g) throw fail(404, 'Application not found.');
  const row = await db.sgvPartnerVerification.findFirst({
    where: { id: g.verificationId, userId: g.userId },
  });
  if (!row) throw fail(404, 'No documents found.');
  const p = JSON.parse(docs.open(row.payout, g.userId, 'partner-bank').toString());
  await log(db, actor, 'PRIVATE_REVIEW', 'Application #' + grantId, view);
  if (view === 'bank') return p;
  if (view === 'summary')
    return {
      type: p.type,
      holder: p.holder,
      bank: p.bank,
      account: '••••' + p.account.slice(-4),
      upi: '•••@' + p.upi.split('@')[1],
      hasCertificate: !!row.certificate,
    };
  const isId = view === 'identity';
  if (!isId && !row.certificate) throw fail(404, 'Certificate not provided.');
  return docs
    .open(isId ? row.identity : row.certificate, g.userId, isId ? 'partner-id' : 'partner-cert')
    .toString('base64');
}
async function decide(db, actor, body) {
  const {
    userId,
    role: key,
    state,
    revision,
    scopes,
    note,
    checked,
    panditId,
  } = z
    .object({
      userId: id,
      role,
      state: z.enum(['APPROVED', 'DECLINED', 'CHANGES', 'REVOKED', 'SUSPENDED']),
      revision: z.number().int().nonnegative(),
      scopes: z.array(id).max(100).default([]),
      note: z.string().trim().max(650).default(''),
      checked: z.boolean().default(false),
      panditId: id.nullish(),
    })
    .strict()
    .parse(body);
  const old = await grant(db, userId, key);
  if ((old?.revision ?? 0) !== revision) throw fail(409, 'Refresh this application first.');
  const source = old || (await db.sgvRoleGrant.findFirst({ where: { userId, state: 'APPROVED' } }));
  const owner = await db.user.findFirst({ where: { id: userId, role: 'CUSTOMER', isActive: true } });
  if (!source || !owner) throw fail(409, 'Direct assignment requires a verified Sri G Vedic partner.');
  const ok = state === 'APPROVED',
    p = { ...source.profile };
  if (!old) {
    delete p.panditId;
    delete p.propertyName;
    delete p.propertyAddress;
    delete p.propertyRooms;
  }
  if (ok && !checked) throw fail(400, 'Confirm identity, bank details and qualifications first.');
  if (
    !ok &&
    (!note ||
      !old ||
      !(
        (state === 'REVOKED' && ['APPROVED', 'SUSPENDED'].includes(old.state)) ||
        (state === 'SUSPENDED' && old.state === 'APPROVED') ||
        (['CHANGES', 'DECLINED'].includes(state) && old.state === 'PENDING')
      ))
  )
    throw fail(409, 'Check the current state and enter a reason.');
  const scoped = ['TEMPLE', 'LODGE', 'PUROHITH'].includes(key);
  if (
    ok &&
    scoped &&
    (await db[key === 'LODGE' ? 'sgvFacility' : 'temple'].count({
      where: { id: { in: scopes }, active: true },
    })) !== scopes.length
  )
    throw fail(400, 'Choose active locations.');
  if (key === 'LODGE' && ok) {
    const others = await db.sgvRoleGrant.findMany({
      where: { role: 'LODGE', state: 'APPROVED', userId: { not: userId } },
      select: { scopes: true },
    });
    if (others.some((g) => g.scopes.some((i) => scopes.includes(i))))
      throw fail(409, 'Remove the previous property assignment before transferring ownership.');
  }
  let link = old?.panditId ?? null;
  if (ok && key === 'PUROHITH') {
    if ((link && panditId && link !== panditId) || (p.panditId && p.panditId !== (link || panditId)))
      throw fail(400, 'Verify the existing Pandit ID or return for changes.');
    link = link || panditId;
    if (link) {
      if (!(await db.pandit.findFirst({ where: { id: link, active: true } })))
        throw fail(400, 'Unknown or inactive Pandit.');
      const mapping = await db.sgvAstroEnrollment.findFirst({ where: { panditId: link } });
      if (
        mapping &&
        !(await db.sgvAstrologer.findFirst({ where: { id: mapping.astrologerId, userId } }))
      )
        throw fail(409, 'This Pandit ID is linked to a different profile.');
      if (!mapping && Object.values(docs.mapping(process.env.SGV_ASTRO_PANDIT_LINKS)).includes(link))
        throw fail(409, 'Resolve the legacy Pandit link first.');
    } else
      link = (
        await db.pandit.create({
          data: {
            name: p.name,
            phone: owner.phone,
            experience: p.experience,
            specialization: p.expertise,
            languages: p.languages,
          },
        })
      ).id;
    for (const templeId of scopes)
      await db.templePandit.upsert({
        where: { templeId_panditId: { templeId, panditId: link } },
        create: { templeId, panditId: link },
        update: {},
      });
    if (old)
      await db.templePandit.deleteMany({
        where: { panditId: link, templeId: { in: old.scopes.filter((i) => !scopes.includes(i)) } },
      });
  }
  if (old?.state === 'APPROVED' && models[key]) {
    const ids = (
      await db.sgvPartnerListing.findMany({
        where: { userId, role: key, publicId: { not: null } },
        select: { publicId: true, published: true },
      })
    )
      .filter((l) => !ok || (key === 'PUROHITH' && !scopes.includes(l.published.templeId)))
      .map((l) => l.publicId);
    if (ids.length) {
      await db[models[key]].updateMany({ where: { id: { in: ids } }, data: { active: false } });
      await db.sgvPartnerListing.updateMany({
        where: { userId, role: key, publicId: { in: ids }, state: { notIn: ['ARCHIVED', 'HIDDEN'] } },
        data: { state: 'HIDDEN', revision: { increment: 1 } },
      });
    }
  }
  const data = {
    state,
    scopes: scoped && ok ? scopes : state === 'SUSPENDED' ? old.scopes : [],
    verifiedBy: actor,
    note,
    panditId: link,
  };
  const result = await db.sgvRoleGrant.upsert({
    where: { userId_role: { userId, role: key } },
    create: { userId, role: key, profile: p, verificationId: source.verificationId, ...data },
    update: { ...data, revision: { increment: 1 } },
  });
  if (key === 'LODGE') {
    const lost = (old?.scopes || []).filter((i) => !data.scopes.includes(i));
    const open = { kind: 'ROOM', state: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] } };
    if (lost.length)
      await db.sgvDuty.updateMany({
        where: { ...open, userId, scopeId: { in: lost } },
        data: { userId: null },
      });
    if (ok)
      await db.sgvDuty.updateMany({
        where: { ...open, userId: null, scopeId: { in: scopes } },
        data: { userId },
      });
  }
  if (ok && key === 'PUROHITH') {
    const ids = (
      await db.poojaBooking.findMany({
        where: { panditId: link, templeId: { in: scopes } },
        select: { id: true },
      })
    ).map((x) => x.id);
    await db.sgvDuty.updateMany({
      where: { kind: 'POOJA', recordId: { in: ids }, state: 'PENDING', userId: null },
      data: { userId },
    });
  }
  await log(db, actor, state, key, 'Role ' + state.toLowerCase() + '. ' + note, userId);
  return result;
}
module.exports = { profile, role, id, text, fail, tx, log, grant, check, apply, decide, proof, models };
