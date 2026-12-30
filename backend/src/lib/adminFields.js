// Only fields from the existing dashboard contract are accepted. Prisma metadata
// filters fields unavailable in the installed schema (which varies across deployments).
const fields = {
  products: [
    'name',
    'nameKn',
    'description',
    'categoryId',
    'productCategoryId',
    'price',
    'stock',
    'sku',
    'imageUrl',
    'active',
  ],
  temples: [
    'name',
    'nameKn',
    'description',
    'address',
    'place',
    'city',
    'district',
    'contactPhone',
    'imageUrl',
    'active',
  ],
  pandits: [
    'name',
    'nameKn',
    'phone',
    'email',
    'specialization',
    'experience',
    'languages',
    'bio',
    'imageUrl',
    'active',
  ],
  poojas: [
    'name',
    'nameKn',
    'description',
    'price',
    'durationMinutes',
    'imageUrl',
    'category',
    'active',
  ],
  rooms: ['name', 'templeId', 'type', 'description', 'capacity', 'pricePerNight', 'active'],
  courses: [
    'title',
    'titleKn',
    'name',
    'nameKn',
    'category',
    'description',
    'duration',
    'fee',
    'imageUrl',
    'active',
  ],
  publications: [
    'title',
    'titleKn',
    'name',
    'nameKn',
    'author',
    'category',
    'description',
    'price',
    'fileUrl',
    'coverImageUrl',
    'imageUrl',
    'active',
  ],
  services: ['name', 'nameKn', 'category', 'description', 'price', 'contactPhone', 'imageUrl', 'active'],
  events: [
    'title',
    'titleKn',
    'name',
    'nameKn',
    'description',
    'venue',
    'place',
    'address',
    'imageUrl',
    'startsAt',
    'endsAt',
    'active',
  ],
  panchanga: [
    'date',
    'title',
    'tithi',
    'nakshatra',
    'yoga',
    'karana',
    'paksha',
    'sunrise',
    'sunset',
    'rahukala',
    'rahuKalam',
    'language',
    'details',
    'published',
  ],
  orders: ['status'],
  poojaBookings: ['status'],
  roomBookings: ['status'],
};
const names = {
  products: 'Product',
  temples: 'Temple',
  pandits: 'Pandit',
  poojas: 'Pooja',
  rooms: 'TempleRoom',
  courses: 'Course',
  publications: 'Publication',
  services: 'Service',
  events: 'CommunityEvent',
  panchanga: 'PanchangaDaily',
  orders: 'Order',
  poojaBookings: 'PoojaBooking',
  roomBookings: 'RoomBooking',
};
function metadata(resource) {
  const { Prisma } = require('./client').get();
  const model = Prisma.dmmf?.datamodel.models.find((m) => m.name === names[resource]);
  return model?.fields.filter((f) => f.kind !== 'object' && fields[resource]?.includes(f.name)) || [];
}
function schema() {
  return Object.fromEntries(
    Object.keys(fields).map((resource) => [resource, metadata(resource).map((f) => f.name)]),
  );
}
function normalize(resource, body) {
  if (!body || typeof body !== 'object' || Array.isArray(body))
    throw Object.assign(new Error('Invalid request body'), { httpStatus: 400 });
  const map = new Map(metadata(resource).map((f) => [f.name, f]));
  const input = { ...body };
  // Account for existing naming differences without silently dropping fields.
  for (const [a, b] of [
    ['name', 'title'],
    ['nameKn', 'titleKn'],
    ['categoryId', 'productCategoryId'],
    ['rahukala', 'rahuKalam'],
  ]) {
    if (a in input && !map.has(a) && map.has(b) && !(b in input)) {
      input[b] = input[a];
      delete input[a];
    } else if (b in input && !map.has(b) && map.has(a) && !(a in input)) {
      input[a] = input[b];
      delete input[b];
    }
  }
  for (const [key, value] of Object.entries(input)) {
    const f = map.get(key);
    if (!f)
      throw Object.assign(new Error('Field "' + key + '" is not supported by the installed schema'), {
        httpStatus: 400,
      });
    if (value === null && f.isRequired)
      throw Object.assign(new Error(key + ' cannot be empty'), { httpStatus: 400 });
    if (value !== null && f.type !== 'Json' && typeof value === 'object')
      throw Object.assign(new Error('Invalid ' + key), { httpStatus: 400 });
    if (
      value !== null &&
      (f.type === 'String' || f.kind === 'enum') &&
      (typeof value !== 'string' || (f.isRequired && !value.trim()))
    )
      throw Object.assign(new Error('Invalid ' + key), { httpStatus: 400 });
    if (value !== null && f.type === 'DateTime') {
      if (typeof value !== 'string')
        throw Object.assign(new Error('Invalid ' + key), { httpStatus: 400 });
      const d = new Date(value);
      if (!Number.isFinite(d.getTime()))
        throw Object.assign(new Error('Invalid ' + key), { httpStatus: 400 });
      input[key] = d;
    }
    if (value !== null && (f.type === 'Int' || f.type === 'Decimal' || f.type === 'Float')) {
      if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim()))
        throw Object.assign(new Error('Invalid ' + key), { httpStatus: 400 });
      const n = Number(value);
      if (!Number.isFinite(n) || (f.type === 'Int' && !Number.isSafeInteger(n)) || n < 0)
        throw Object.assign(new Error('Invalid ' + key), { httpStatus: 400 });
      input[key] = n;
    }
    if (f.type === 'Boolean' && typeof value !== 'boolean')
      throw Object.assign(new Error('Invalid ' + key), { httpStatus: 400 });
  }
  if (['orders', 'poojaBookings', 'roomBookings'].includes(resource)) {
    const accepted =
      resource === 'orders'
        ? ['PENDING', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED']
        : ['PENDING', 'CONFIRMED', 'CANCELLED', 'COMPLETED'];
    if (!accepted.includes(input.status))
      throw Object.assign(new Error('Invalid administrative status'), { httpStatus: 400 });
  }
  return input;
}
module.exports = { schema, normalize };
