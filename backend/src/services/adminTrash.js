// Dashboard-only filtering. Public and customer history queries never use these filters.
const fail = (httpStatus, message) => Object.assign(new Error(message), { httpStatus });
const PAGE_SIZE = 200;
function markers(db) {
  if (!db.sgvAdminTrash)
    throw fail(503, 'Install Admin Trash and regenerate the Prisma client before using the dashboard.');
  return db.sgvAdminTrash;
}

function markerKey(resource, recordId) {
  return { resource_recordId: { resource, recordId } };
}
async function assertVisible(tx, resource, id) {
  if (await markers(tx).findUnique({ where: markerKey(resource, id) }))
    throw fail(409, 'This record is in Trash. Restore it before making changes.');
}

// Filter before applying the list limit so an entire page of hidden rows never masks older records.
async function adminList(db, req, res, resource, load) {
  const { trash, before, dashboard } = req.query;
  if (trash !== undefined && trash !== '1' && trash !== '0') throw fail(400, 'Invalid list.');
  const deleted = trash === '1';
  if (deleted && req.user.role !== 'SUPER_ADMIN') throw fail(403, 'Forbidden');
  if (
    before !== undefined &&
    (typeof before !== 'string' || !/^[1-9]\d*$/.test(before) || Number(before) > 2147483647)
  )
    throw fail(400, 'Invalid page cursor.');
  const paged = dashboard === '1' || deleted;
  const entries = await markers(db).findMany({
    where: { resource, ...(before ? { recordId: { lt: Number(before) } } : {}) },
    select: { recordId: true, ...(deleted ? { removedBy: true, removedAt: true } : {}) },
    ...(deleted ? { orderBy: { recordId: 'desc' }, take: PAGE_SIZE + 1 } : {}),
  });
  const ids = entries.map((entry) => entry.recordId);
  const where = {
    id: {
      ...(before ? { lt: Number(before) } : {}),
      ...(deleted ? { in: ids } : ids.length ? { notIn: ids } : {}),
    },
  };
  const rows = await load({ where, orderBy: { id: 'desc' }, take: PAGE_SIZE + Number(paged) });
  res.set('Cache-Control', 'no-store');
  if (!paged) return res.json(rows);
  const byId = new Map(entries.map((e) => [e.recordId, e]));
  const data = rows.slice(0, PAGE_SIZE).map((row) => {
    if (deleted) return { ...row, adminTrash: byId.get(row.id) };
    const protectedAccount =
      resource === 'users' && (row.role === 'SUPER_ADMIN' || row.id === req.user.id);
    return {
      ...row,
      canTrash: req.user.role === 'SUPER_ADMIN' && !protectedAccount && row.canTrash !== false,
    };
  });
  return res.json({ data, trash: deleted, hasMore: rows.length > PAGE_SIZE });
}
async function visibleCounts(db, totals) {
  const hidden = await markers(db).groupBy({ by: ['resource'], _count: { _all: true } });
  for (const row of hidden) {
    if (Object.hasOwn(totals, row.resource))
      totals[row.resource] = Math.max(0, totals[row.resource] - row._count._all);
  }
  return totals;
}

async function moveToTrash(tx, resource, config, id, actor, disable) {
  const { model, flag } = config;
  await assertVisible(tx, resource, id);
  const row = await tx[model].findUnique({
    where: { id },
    select: { id: true, ...(flag ? { [flag]: true } : {}) },
  });
  if (!row) throw fail(404, 'Record not found.');
  if (
    ['poojaBookings', 'roomBookings'].includes(resource) &&
    !(await tx[model].findFirst({ where: { id, status: { in: ['COMPLETED', 'CANCELLED'] } } }))
  )
    throw fail(409, 'Resolve active bookings before hiding them.');
  // Orders, bookings, consultations and requests retain their status and payment history.
  const wasVisible = flag ? row[flag] : null;
  if (flag) await disable();
  await markers(tx).create({
    data: { resource, recordId: id, removedBy: actor.id, wasVisible },
  });
  return { id, action: 'trashed' };
}
async function restore(tx, resource, config, id, actor) {
  const { model, flag } = config;
  const where = markerKey(resource, id);
  const entry = await markers(tx).findUnique({ where });
  if (!entry) throw fail(404, 'Record is no longer in Trash.');
  const row = await tx[model].findUnique({
    where: { id },
    select: { id: true, ...(resource === 'users' ? { role: true } : {}) },
  });
  if (!row) throw fail(404, 'Record not found.');
  if (resource === 'users' && (id === actor.id || row.role === 'SUPER_ADMIN'))
    throw fail(403, 'Super Admin accounts are protected.');
  // Restoring a listing must never grant access or reinstate a professional approval.
  if (flag && !['users', 'astrologers'].includes(resource) && entry.wasVisible === true)
    await tx[model].update({ where: { id }, data: { [flag]: true } });
  await markers(tx).delete({ where });
  return { id, action: 'restored' };
}
module.exports = { adminList, visibleCounts, moveToTrash, restore, assertVisible };
