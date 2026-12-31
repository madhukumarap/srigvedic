'use strict';
const { z } = require('zod');
const jwt = require('jsonwebtoken');
const { normalizePhone } = require('../lib/phone');
const otp = require('../services/otp');
const storage = require('../services/astroEnrollment');
const { select, fail, mapping } = storage;
const publicFields = z.string().trim().min(2).max(120);
const photo = z.string().min(1).max(436908).optional();
const form = z
  .object({
    ticket: z.string().min(1).max(1200),
    name: publicFields,
    legalName: publicFields.regex(/^[\p{L}\p{M} .’'-]+$/u),
    city: publicFields,
    specialization: z.string().trim().min(2).max(180),
    languages: z.string().trim().min(2).max(180),
    experience: z.number().int().min(0).max(80),
    bio: z.string().trim().max(1500).default(''),
    proofType: z.enum(['AADHAAR', 'PASSPORT', 'DRIVING_LICENCE', 'VOTER_ID']),
    consent: z.literal(true),
    wantsPandit: z.boolean(),
    qualification: photo,
    experienceDoc: photo,
  })
  .strict();
const options = { isolationLevel: 'Serializable' };
const unavailable = () =>
  fail(403, 'Please contact the Sri G Vedic administrator about this account.');
const checkAccount = (u) => {
  if (u && (!u.isActive || u.role !== 'CUSTOMER')) throw unavailable();
};
const basic = {
  id: true,
  name: true,
  userId: true,
  specialization: true,
  languages: true,
  bio: true,
  experience: true,
  active: true,
  approved: true,
};
const expired = () =>
  fail(409, 'Verification expired or the application changed. Open registration again.');
const statusOf = (a, r) =>
  !a?.active
    ? 'DISABLED'
    : a.approved
      ? 'APPROVED'
      : !r
        ? 'INCOMPLETE'
        : r.reviewNote
          ? 'CHANGES'
          : 'PENDING';
async function state(db, sub, legacy) {
  const entry = await db.sgvAstroEnrollment.findUnique({ where: { astroId: sub }, select });
  if (!entry) return { status: legacy ? 'LINKED' : 'NEW' };
  const profile = await db.sgvAstrologer.findUnique({
    where: { id: entry.astrologerId },
    select: basic,
  });
  if (!profile?.active) return { status: 'DISABLED' };
  const owner = await db.user.findUnique({
    where: { id: profile.userId },
    select: { isActive: true, role: true },
  });
  if (!owner?.isActive || owner.role !== 'CUSTOMER') return { status: 'DISABLED' };
  const review = await db.sgvPartnerReview.findUnique({ where: { astrologerId: profile.id } });
  return { status: statusOf(profile, review), note: review?.reviewNote || undefined };
}
async function lookup(tx, phone, sub, links) {
  const owner = await tx.user.findUnique({
    where: { phone },
    select: { id: true, isActive: true, role: true },
  });
  checkAccount(owner);
  const profile =
    owner && (await tx.sgvAstrologer.findUnique({ where: { userId: owner.id }, select: basic }));
  const owned = await tx.sgvAstroEnrollment.findUnique({ where: { astroId: sub }, select });
  if (owned && owned.astrologerId !== profile?.id) throw unavailable();
  if (!profile) return { owner };
  storage.ensureFree(links, sub, profile.id);
  const other = await tx.sgvAstroEnrollment.findUnique({
    where: { astrologerId: profile.id },
    select,
  });
  if (!profile.active || (other && other.astroId !== sub)) throw unavailable();
  const review = await tx.sgvPartnerReview.findUnique({ where: { astrologerId: profile.id } });
  return { owner, profile, review, owned };
}
function version({ owner, profile, review }) {
  return [owner?.id || 0, profile?.id || 0, review?.revision || 0].join('/');
}
module.exports = function register(router, db, env, verify) {
  const actions = {
    status: z.object({}).strict(),
    send: z.object({ consent: z.literal(true) }).strict(),
    verify: z.object({ otp: z.string().regex(/^[0-9]{6}$/), consent: z.literal(true) }).strict(),
    apply: form,
  };
  for (const [action, schema] of Object.entries(actions)) {
    const read = action === 'status';
    router[read ? 'get' : 'post'](
      '/registration' + (read ? '' : '/' + action),
      async (req, res, next) => {
        res.set('Cache-Control', 'private, no-store');
        try {
          const { sub, phone: raw } = verify(req, env, 'registration:' + action);
          const phone = read && /^[0-9]{4}$/.test(raw) ? raw : normalizePhone(raw);
          if (Object.keys(req.query).length) throw fail(400, 'Unexpected parameters.');
          const data = schema.parse(read ? {} : req.body);
          const links = mapping(env.SGV_ASTRO_PROFILE_LINKS);
          const pandits = mapping(env.SGV_ASTRO_PANDIT_LINKS);
          const current = await state(db, sub, links[sub]);
          const respond = (x) =>
            res.json({
              ...x,
              phoneEnd: phone.slice(-4),
              certificateRequired: storage.required(),
              hasPandit: !!pandits[sub],
            });
          if (read)
            return respond(!phone && current.status === 'NEW' ? { status: 'NO_PHONE' } : current);
          if (!phone) throw fail(400, 'Update your Astro Pandit mobile number first.');
          if (links[sub] || !['NEW', 'INCOMPLETE', 'CHANGES'].includes(current.status))
            throw fail(409, 'Refresh your application status.');
          if (action === 'send') {
            await otp.sendOtp(phone);
            return respond({ status: 'OTP_SENT' });
          }
          if (action === 'verify') {
            if (!(await otp.verifyOtp(phone, data.otp)))
              throw fail(400, 'Invalid or expired code. Try again.');
            const result = await db.$transaction(async (tx) => {
              const info = await lookup(tx, phone, sub, links);
              const { profile: a, review: r, owned } = info;
              if (a && !owned)
                await tx.sgvAstroEnrollment.create({
                  data: { astroId: sub, astrologerId: a.id },
                  select,
                });
              if (a && ['APPROVED', 'PENDING'].includes(statusOf(a, r)))
                return { status: statusOf(a, r) };
              const fields = a
                ? {
                    name: a.name,
                    legalName: r?.legalName || a.name,
                    city: r?.city || '',
                    proofType: r?.proofType || '',
                    specialization: a.specialization,
                    languages: a.languages,
                    experience: a.experience,
                    bio: a.bio || '',
                    wantsPandit: !!owned?.wantsPandit,
                    hasQualification: !!owned?.hasQualification,
                    hasExperience: !!owned?.hasExperience,
                  }
                : undefined;
              const ticket = jwt.sign(
                { sub, phone, purpose: 'sgv_apply', v: version(info) },
                env.SGV_BRIDGE_SECRET,
                {
                  algorithm: 'HS256',
                  expiresIn: '15m',
                  audience: 'sgv-registration',
                  issuer: 'sgv-api',
                },
              );
              return { status: 'FORM', ticket, fields, note: r?.reviewNote || undefined };
            }, options);
            return respond(result);
          }
          let claim;
          try {
            claim = jwt.verify(data.ticket, env.SGV_BRIDGE_SECRET, {
              algorithms: ['HS256'],
              issuer: 'sgv-api',
              audience: 'sgv-registration',
              maxAge: '15m',
            });
          } catch {
            throw expired();
          }
          if (claim.sub !== sub || claim.phone !== phone || claim.purpose !== 'sgv_apply')
            throw expired();
          const qualification = await storage.prepare(data.qualification);
          const experienceDoc = await storage.prepare(data.experienceDoc);
          await db.$transaction(async (tx) => {
            const info = await lookup(tx, phone, sub, links);
            const { profile, review, owned } = info;
            if (
              claim.v !== version(info) ||
              (profile && !['CHANGES', 'INCOMPLETE'].includes(statusOf(profile, review)))
            )
              throw expired();
            if (storage.required() && !qualification && !owned?.hasQualification)
              throw fail(400, 'Attach your qualification certificate.');
            const user =
              info.owner ||
              (await tx.user.create({
                data: { phone, name: data.legalName, role: 'CUSTOMER', place: data.city },
              }));
            const { name, specialization, languages, experience, bio, legalName, city, proofType } =
              data;
            const details = {
              name,
              specialization,
              languages,
              experience,
              bio: bio || null,
              approved: false,
              available: false,
            };
            const a = profile
              ? await tx.sgvAstrologer.update({ where: { id: profile.id }, data: details })
              : await tx.sgvAstrologer.create({ data: { ...details, userId: user.id } });
            storage.ensureFree(links, sub, a.id);
            const identity = {
              legalName,
              city,
              proofType,
              consentAt: new Date(),
              reviewNote: null,
              reviewedAt: null,
              reviewedBy: null,
            };
            if (review) {
              const updated = await tx.sgvPartnerReview.updateMany({
                where: { astrologerId: a.id, revision: review.revision },
                data: { ...identity, revision: { increment: 1 } },
              });
              if (!updated.count) throw expired();
            } else await tx.sgvPartnerReview.create({ data: { ...identity, astrologerId: a.id } });
            const updated = {
              wantsPandit: !!owned?.panditId || (!pandits[sub] && data.wantsPandit),
            };
            if (qualification)
              Object.assign(updated, {
                qualification: storage.seal(qualification, a.id, 'qualification'),
                hasQualification: true,
              });
            if (experienceDoc)
              Object.assign(updated, {
                experienceDoc: storage.seal(experienceDoc, a.id, 'experienceDoc'),
                hasExperience: true,
              });
            if (owned)
              await tx.sgvAstroEnrollment.update({
                where: { astroId: sub },
                data: updated,
                select,
              });
            else
              await tx.sgvAstroEnrollment.create({
                data: { ...updated, astroId: sub, astrologerId: a.id },
                select,
              });
          }, options);
          return respond({ status: 'PENDING' });
        } catch (e) {
          if (e instanceof z.ZodError)
            return res
              .status(400)
              .json({ message: 'Check ' + e.issues[0].path.join('.') + ' and try again.' });
          if (e instanceof otp.OtpError) return res.status(e.status).json({ message: e.message });
          if (e.httpStatus) return res.status(e.httpStatus).json({ message: e.message });
          if (['P2002', 'P2034'].includes(e.code))
            return res
              .status(409)
              .json({ message: 'This registration changed. Refresh and try again.' });
          next(e);
        }
      },
    );
  }
};
