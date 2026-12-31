'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { normalizePhone } = require('../lib/phone');
const fail = (httpStatus, message) => Object.assign(new Error(message), { httpStatus });
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
function mapping(raw) {
  let links;
  try {
    links = JSON.parse(raw || '{}');
  } catch {
    links = null;
  }
  if (
    !links ||
    typeof links !== 'object' ||
    Array.isArray(links) ||
    Object.entries(links).some(
      ([k, v]) => !uuid.test(k) || !Number.isSafeInteger(v) || v < 1 || v > 2147483647,
    ) ||
    new Set(Object.values(links)).size !== Object.keys(links).length
  )
    throw fail(503, 'Invalid provider mapping.');
  return links;
}
const keyFile = () => path.join(os.homedir(), '.srigvedic', 'astro-documents.key');
function key() {
  let k;
  try {
    k = fs.readFileSync(keyFile());
  } catch {}
  if (k?.length !== 32) throw fail(503, 'Private document storage is not configured.');
  return k;
}
async function prepare(value) {
  if (!value) return null;
  const b = Buffer.from(value, 'base64');
  if (b.length > 320 * 1024 || !b.length || b.toString('base64') !== value)
    throw fail(400, 'Choose a JPG or PNG up to 320 KB.');
  if (
    !(b[0] === 255 && b[1] === 216 && b[2] === 255) &&
    !b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
  )
    throw fail(400, 'Only JPG and PNG photos are supported.');
  const sharp = require('sharp');
  try {
    const image = sharp(b, { failOn: 'error', limitInputPixels: 12000000 });
    const meta = await image.metadata();
    if (
      !['jpeg', 'png'].includes(meta.format) ||
      (meta.pages || 1) > 1 ||
      meta.width < 64 ||
      meta.height < 64
    )
      throw Error();
    return await image
      .rotate()
      .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: 'white' })
      .jpeg({ quality: 85 })
      .toBuffer();
  } catch {
    throw fail(400, 'Choose a readable JPG or PNG photo up to 12 megapixels.');
  }
}
// Only an authenticated admin can request an image. Originals and EXIF are not persisted.
function seal(data, id, kind) {
  const iv = crypto.randomBytes(12),
    c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  c.setAAD(Buffer.from('sgv-document-v1/' + id + '/' + kind));
  const body = Buffer.concat([c.update(data), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]);
}
function open(data, id, kind) {
  const bytes = Buffer.from(data);
  const c = crypto.createDecipheriv('aes-256-gcm', key(), bytes.subarray(0, 12));
  c.setAAD(Buffer.from('sgv-document-v1/' + id + '/' + kind));
  c.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([c.update(bytes.subarray(28)), c.final()]);
}
const select = {
  astroId: true,
  astrologerId: true,
  panditId: true,
  wantsPandit: true,
  hasQualification: true,
  hasExperience: true,
};
const required = () => process.env.SGV_REQUIRE_CERTIFICATE === 'true';
const cleared = {
  qualification: null,
  experienceDoc: null,
  hasQualification: false,
  hasExperience: false,
};
function ensureFree(links, subject, id) {
  if (
    Object.entries(links).some(([who, n]) =>
      who.toLowerCase() === subject.toLowerCase() ? n !== id : n === id,
    )
  )
    throw fail(409, 'Conflicting account link. Contact the Sri G Vedic administrator.');
}
async function linkedId(db, map, subject, field) {
  const legacy = map[subject];
  if (!db.sgvAstroEnrollment) return legacy;
  const found = await db.sgvAstroEnrollment.findUnique({ where: { astroId: subject }, select });
  const id = found?.[field] || legacy;
  if (!id) return null;
  if (field === 'panditId' && found?.panditId) {
    const profile = await db.sgvAstrologer.findFirst({
      where: { id: found.astrologerId, active: true, approved: true },
      select: { userId: true },
    });
    if (
      !profile ||
      !(await db.user.findFirst({
        where: { id: profile.userId, isActive: true, role: 'CUSTOMER' },
        select: { id: true },
      }))
    )
      return null;
  }
  ensureFree(map, subject, id);
  if (legacy && !found?.[field]) {
    const owner = await db.sgvAstroEnrollment.findUnique({
      where: { [field]: id },
      select: { astroId: true },
    });
    if (owner && owner.astroId !== subject)
      throw fail(409, 'Another account already uses this profile.');
  }
  return id;
}
async function decision(tx, profile, input, approved, mapping) {
  const entry = await tx.sgvAstroEnrollment.findUnique({
    where: { astrologerId: profile.id },
    select,
  });
  if (!entry) return;
  const where = { astroId: entry.astroId };
  if (!approved) {
    if (!input?.active) await tx.sgvAstroEnrollment.update({ where, data: cleared, select });
    return;
  }
  const owner = await tx.user.findUnique({ where: { id: profile.userId } });
  if (!owner?.isActive || owner.role !== 'CUSTOMER') throw fail(409, 'The account is unavailable.');
  ensureFree(mapping(process.env.SGV_ASTRO_PROFILE_LINKS), entry.astroId, profile.id);
  if (!profile.approved && !entry.hasQualification && required())
    throw fail(400, 'Request a qualification certificate before approval.');
  const data = { ...cleared };
  if (entry.wantsPandit && !entry.panditId) {
    const map = mapping(process.env.SGV_ASTRO_PANDIT_LINKS);
    let id = map[entry.astroId] || input?.panditId;
    if (id) {
      const person = await tx.pandit.findFirst({ where: { id, active: true } });
      if (!person || (person.phone && normalizePhone(person.phone) !== owner.phone))
        throw fail(409, 'Select an active pandit with the same verified phone.');
      if (!map[entry.astroId] && !input?.panditChecked)
        throw fail(400, 'Confirm ownership of this pandit profile.');
    } else {
      if (!input?.createPandit) throw fail(400, 'Select an existing pandit or create a new one.');
      if (
        await tx.pandit.findFirst({
          where: { phone: { in: [owner.phone, '+91' + owner.phone, '91' + owner.phone] } },
        })
      )
        throw fail(409, 'A pandit already has this phone. Verify and select the existing ID.');
      const { name, specialization, languages, experience, bio } = profile;
      id = (
        await tx.pandit.create({
          data: {
            name,
            specialization,
            languages,
            experience,
            bio,
            phone: owner.phone,
            active: true,
          },
        })
      ).id;
    }
    ensureFree(map, entry.astroId, id);
    data.panditId = id;
  }
  await tx.sgvAstroEnrollment.update({ where, data, select });
}
module.exports = {
  mapping,
  select,
  keyFile,
  key,
  prepare,
  seal,
  open,
  ensureFree,
  linkedId,
  decision,
  fail,
  required,
};
