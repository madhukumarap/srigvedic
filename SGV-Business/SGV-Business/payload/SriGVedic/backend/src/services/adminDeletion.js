const { fail } = require('./shop');
const linked = () =>
  fail(409, 'This record is linked to other data and cannot be deleted. No changes were made.');

// Prisma relations may be nullable or configured to cascade. Refuse either kind of
// linked delete, and also check references stored outside database foreign keys.
async function checkPermanentDelete(tx, model, id, flag) {
  const role = {
    course: 'TEACHER',
    pooja: 'PUROHITH',
    product: 'SELLER',
    temple: 'TEMPLE',
    templeRoom: 'ROOM',
    communityEvent: 'EVENT',
    service: 'VASTU',
    sgvCommunity: 'COMMUNITY',
  }[model];
  if (role && (await tx.sgvPartnerListing.findFirst({ where: { publicId: id, role } }))) throw linked();
  if (model === 'pandit' && (await tx.sgvRoleGrant.findFirst({ where: { panditId: id } })))
    throw linked();
  if (model === 'templeRoom' && (await tx.sgvRoomLink.findUnique({ where: { roomId: id } })))
    throw linked();
  if (
    model === 'temple' &&
    ((await tx.sgvFacility.findFirst({ where: { templeId: id } })) ||
      (await tx.sgvTempleInfo.findUnique({ where: { templeId: id } })))
  )
    throw linked();
  const item = await tx[model].findUnique({ where: { id }, select: { [flag]: true } });
  if (!item) throw fail(404, 'Record not found.');
  if (item[flag] !== false)
    throw fail(409, 'Archive or unpublish this record before permanent deletion.');
  const models = require('../lib/client').get().Prisma.dmmf?.datamodel?.models;
  const delegate = (name) => name[0].toLowerCase() + name.slice(1);
  const target = models?.find((m) => delegate(m.name) === model);
  if (!target) throw fail(409, 'Could not verify linked records. No changes were made.');
  for (const source of models) {
    for (const relation of source.fields.filter((f) => f.kind === 'object' && f.type === target.name)) {
      const keys = relation.relationFromFields;
      if (!keys?.length) {
        // Implicit many-to-many relations have no foreign-key scalar in either model.
        if (
          relation.isList &&
          target.fields.some((f) => f.isList && f.relationName === relation.relationName)
        )
          throw linked();
        continue;
      }
      if (keys.length !== 1 || relation.relationToFields?.[0] !== 'id') throw linked();
      if (
        await tx[delegate(source.name)].findFirst({
          where: { [keys[0]]: id },
          select: { [keys[0]]: true },
        })
      )
        throw linked();
    }
  }
  if (
    model === 'pandit' &&
    (await tx.sgvServiceRequest.findFirst({ where: { panditId: id }, select: { id: true } }))
  )
    throw linked();
  if (
    model === 'pandit' &&
    tx.sgvAstroEnrollment &&
    (await tx.sgvAstroEnrollment.findUnique({ where: { panditId: id }, select: { astroId: true } }))
  )
    throw linked();
  if (model === 'product') {
    // Shop line items are JSON snapshots. A later cancellation still needs the product for restocking.
    let after = 0;
    while (true) {
      const rows = await tx.sgvShopOrder.findMany({
        where: { id: { gt: after } },
        select: { id: true, items: true },
        orderBy: { id: 'asc' },
        take: 200,
      });
      if (
        rows.some(
          (row) =>
            !Array.isArray(row.items) ||
            row.items.some(
              (line) => !Number.isSafeInteger(Number(line?.productId)) || Number(line.productId) === id,
            ),
        )
      )
        throw linked();
      if (rows.length < 200) break;
      after = rows[rows.length - 1].id;
    }
  }
}
module.exports = { checkPermanentDelete };
