'use strict';
// A single editor contract for Flutter and the administration console.
const { z } = require('zod');
const { id, text, fail } = require('./roles');
const forms = {
  SELLER: [
    'Product',
    'name|Product name',
    'category|Category',
    'description|Description|memo',
    'sku|SKU',
    'price|List price (₹)|money',
    'discount|Discount (₹)|money?',
    'stock|Units in stock|count',
    'shipping|Weight, dimensions and shipping terms|memo?',
    'imageUrl|Cover image URL or upload a photo|url?',
    'gallery|Additional images|gallery?',
  ],
  TEACHER: [
    'Course',
    'name|Course title',
    'category|Category',
    'description|Description|memo',
    'syllabus|Syllabus|memo',
    'language|Language',
    'duration|Duration',
    'start|Start date|day',
    'end|End date|day',
    'price|Fee (₹)|money',
    'batches|Online batches|batches',
    'contactEmail|Teacher email|email?',
    'announcement|Notice for enrolled students|memo?',
    'team|Assistant teacher user IDs, comma separated|ids?',
    'imageUrl|Course image URL|url?',
  ],
  PUROHITH: [
    'Pooja',
    'name|Pooja or seva name',
    'templeId|Authorised temple|temples',
    'description|Description|memo',
    'duration|Minutes|int',
    'price|Fee (₹)|money',
    'materials|Materials|memo',
    'instructions|Instructions|memo',
    'slots|Start times in IST|slots',
    'capacity|Maximum bookings per slot|int?',
    'imageUrl|Image URL|url?',
  ],
  TEMPLE: [
    'Temple',
    'name|Temple name',
    'address|Address|memo',
    'city|City',
    'place|Locality or map location',
    'contactPhone|Contact number',
    'description|Description|memo',
    'timings|Opening hours',
    'facilities|Facilities|memo?',
    'seva|Sevas and daily services|memo',
    'imageUrl|Image URL|url?',
  ],
  LODGE: [
    'Property',
    'name|Property name',
    'type|Hotel, guesthouse or lodge',
    'templeId|Nearby temple|directory',
    'address|Address|memo',
    'location|Map location',
    'description|Property details|memo',
    'phone|Contact number',
    'facilities|Facilities|memo',
    'arrival|Check-in time',
    'departure|Check-out time',
    'policies|Guest policies|memo',
    'imageUrl|Image URL|url?',
  ],
  ROOM: [
    'Room',
    'name|Room name or number',
    'facilityId|Property|properties',
    'type|Room category',
    'units|Physical rooms to create|int?',
    'capacity|Maximum guests per room|int',
    'price|Nightly rate (₹)|money',
    'description|Amenities|memo',
    'blocks|Blocked nights|days?',
    'rates|Future rates by night|rates?',
    'imageUrl|Room image URL|url?',
  ],
  EVENT: [
    'Event',
    'name|Event title',
    'venue|Venue',
    'description|Description|memo',
    'startsAt|Event time (IST)|time',
    'deadline|Registration deadline (IST)|time',
    'price|Standard ticket (₹)|money',
    'capacity|Total capacity|int',
    'tickets|Additional ticket types|tickets?',
    'templeId|Associated temple|directory?',
    'communityId|Community|communities?',
    'announcement|Participant notice and instructions|memo?',
    'imageUrl|Event image URL|url?',
  ],
  VASTU: [
    'Service',
    'name|Service name',
    'description|Description|memo',
    'method|Online or site visit',
    'duration|Minutes|int',
    'price|Fee (₹)|money',
    'slots|Appointment times in IST|slots',
    'instructions|Information required|memo',
    'meetingUrl|Private meeting URL|url?',
    'imageUrl|Image URL|url?',
  ],
  COMMUNITY: ['Community', 'name|Community name', 'description|About this group|memo'],
};
const nested = {
  gallery: ['url|Image URL|url'],
  batches: [
    'name|Batch name',
    'schedule|Timetable',
    'capacity|Maximum students|int',
    'meetingUrl|Private classroom link|url?',
    'instructions|Joining instructions|memo?',
  ],
  tickets: ['name|Ticket name', 'price|Fee (₹)|money'],
  rates: ['night|Night|day', 'price|Nightly rate (₹)|money'],
};
const fields = (arr) =>
  arr.map((line) => {
    const [key, label, raw = 'text'] = line.split('|'),
      type = raw.replace('?', '');
    return {
      key,
      label,
      type,
      optional: raw.endsWith('?'),
      ...(nested[type] ? { fields: fields(nested[type]) } : {}),
    };
  });
const contract = Object.fromEntries(
  Object.entries(forms).map(([role, [noun, ...list]]) => [role, { noun, fields: fields(list) }]),
);
const time = z
  .string()
  .datetime({ offset: true })
  .transform((t) => new Date(t).toISOString());
const day = z.string().date();
const types = {
  text: text(180),
  memo: text(2200),
  url: z
    .string()
    .max(1600)
    .url()
    .regex(/^https:\/\//i),
  email: z.string().email().max(150),
  time,
  day,
  money: z.coerce.number().min(0).max(9999999).multipleOf(0.01),
  count: z.coerce.number().int().min(0).max(1000000),
  int: id.max(10000),
  slots: z.array(time).min(1).max(200),
  days: z.array(day).max(730),
  ids: z.array(id).max(12),
  directory: id,
  temples: id,
  properties: id,
  communities: id,
};
function schema(list) {
  return z
    .object(
      Object.fromEntries(
        list.map((f) => {
          const t = f.fields
            ? z
                .array(schema(f.fields))
                .min(f.optional ? 0 : 1)
                .max(f.type === 'rates' ? 730 : 40)
            : types[f.type];
          return [f.key, f.optional ? t.optional() : t];
        }),
      ),
    )
    .strict();
}
const schemas = Object.fromEntries(Object.entries(contract).map(([k, c]) => [k, schema(c.fields)]));
function parse(role, input) {
  const d = schemas[role].parse(input);
  if (d.end && d.end < d.start) throw fail(400, 'End date precedes the start date.');
  if (d.slots) {
    d.slots.sort();
    if (d.slots.some((s, i) => i && Date.parse(s) - Date.parse(d.slots[i - 1]) < d.duration * 60000))
      throw fail(400, 'Slots overlap.');
  }
  if (d.deadline && d.deadline > d.startsAt)
    throw fail(400, 'Registration closes after the event starts.');
  for (const list of [d.batches, d.tickets, d.rates])
    if (list && new Set(list.map((b) => b.name || b.night)).size !== list.length)
      throw fail(400, 'Use unique names and dates.');
  if (d.tickets?.some((t) => t.name === 'Standard')) throw fail(400, 'Standard is the default ticket.');
  if (role === 'SELLER' && d.price <= (d.discount || 0))
    throw fail(400, 'Enter a positive selling price.');
  if (role === 'TEACHER') d.mode = 'ONLINE';
  return d;
}
module.exports = { contract, parse };
