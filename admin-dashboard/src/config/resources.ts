import type { LucideIcon } from 'lucide-react';
import {
  Users,
  ShoppingBag,
  Landmark,
  UserRound,
  Flame,
  BedDouble,
  GraduationCap,
  BookOpen,
  HeartHandshake,
  CalendarDays,
  Sun,
  ReceiptText,
  CalendarCheck,
  Bed,
} from 'lucide-react';

export type FieldType =
  | 'text'
  | 'textarea'
  | 'email'
  | 'tel'
  | 'url'
  | 'integer'
  | 'decimal'
  | 'date'
  | 'datetime-local'
  | 'select'
  | 'boolean'
  | 'json';
export type Field = {
  name: string;
  label: string;
  type: FieldType;
  required?: boolean;
  nullable?: boolean;
  options?: string[];
  defaultValue?: string;
  min?: number;
  max?: number;
  hint?: string;
  lookup?: 'temples' | 'pandits';
};
export type Column = {
  key: string;
  label: string;
  format?: 'money' | 'date' | 'datetime' | 'status' | 'number';
};
export type Config = {
  label: string;
  singular: string;
  description: string;
  icon: LucideIcon;
  titleKeys: string[];
  searchable: string[];
  fields: Field[];
  columns: Column[];
  canCreate: boolean;
  canEdit: boolean;
  statusKey?: string;
  detailKeys?: string[];
};

const text = (name: string, label: string, extra: Partial<Field> = {}): Field => ({
  name,
  label,
  type: 'text',
  nullable: !extra.required,
  ...extra,
});
const integer = (name: string, label: string, extra: Partial<Field> = {}): Field => ({
  name,
  label,
  type: 'integer',
  min: 0,
  nullable: !extra.required,
  ...extra,
});
const decimal = (name: string, label: string, extra: Partial<Field> = {}): Field => ({
  name,
  label,
  type: 'decimal',
  min: 0,
  nullable: !extra.required,
  ...extra,
});
const description = text('description', 'Description', { type: 'textarea' });
const image = text('imageUrl', 'Image URL', { type: 'url' });
const active: Field = {
  name: 'active',
  label: 'Visible in mobile app',
  type: 'boolean',
  defaultValue: 'true',
};
const nameKn = text('nameKn', 'Name (Kannada)');
const titleKn = text('titleKn', 'Title (Kannada)');
const category = text('category', 'Category');
const bookingStatus = ['PENDING', 'CONFIRMED', 'CANCELLED', 'COMPLETED'];
const orderStatus = ['PENDING', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED']; // PAID is provider-managed, not a manual option.
const select = (name: string, label: string, options: string[], extra: Partial<Field> = {}): Field => ({
  name,
  label,
  type: 'select',
  required: true,
  options,
  ...extra,
});
const col = (key: string, label: string, format?: Column['format']): Column => ({ key, label, format });
const common = (
  label: string,
  singular: string,
  description: string,
  icon: LucideIcon,
  titleKeys: string[],
  fields: Field[],
  columns: Column[],
  extra: Partial<Config> = {},
): Config => ({
  label,
  singular,
  description,
  icon,
  titleKeys,
  fields,
  columns,
  searchable: [
    ...new Set([...titleKeys, ...columns.map((c) => c.key), ...fields.map((f) => f.name), 'id']),
  ],
  canCreate: true,
  canEdit: true,
  statusKey: 'active',
  ...extra,
});

export const resources = {
  users: common(
    'Users',
    'User',
    'Review registered members and account information.',
    Users,
    ['name', 'phone'],
    [
      text('name', 'Full name', { required: true }),
      text('email', 'Email', { type: 'email' }),
      text('place', 'Place'),
      integer('age', 'Age', { min: 1, max: 120 }),
      { name: 'isActive', label: 'Account active', type: 'boolean', defaultValue: 'true' },
    ],
    [
      col('phone', 'Mobile'),
      col('email', 'Email'),
      col('role', 'Role'),
      col('place', 'Place'),
      col('isActive', 'Account', 'status'),
    ],
    {
      canCreate: false,
      canEdit: false,
      statusKey: 'isActive',
      detailKeys: ['phone', 'email', 'age', 'place', 'role', 'isActive', 'createdAt'],
    },
  ),
  products: common(
    'Products',
    'Product',
    'Manage pooja essentials, pricing, inventory and visibility.',
    ShoppingBag,
    ['name', 'nameKn'],
    [
      text('name', 'Product name', { required: true }),
      nameKn,
      description,
      integer('categoryId', 'Category ID', {
        min: 1,
        hint: 'Optional existing numeric category ID. The supplied backend does not expose category management.',
      }),
      decimal('price', 'Price (₹)', { required: true }),
      integer('stock', 'Stock quantity', { required: true, defaultValue: '0' }),
      text('sku', 'SKU'),
      image,
      active,
    ],
    [
      col('sku', 'SKU'),
      col('categoryId', 'Category ID'),
      col('price', 'Price', 'money'),
      col('stock', 'Stock', 'number'),
      col('active', 'Visibility', 'status'),
    ],
  ),
  temples: common(
    'Temples',
    'Temple',
    'Maintain temple profiles, addresses and contact details.',
    Landmark,
    ['name', 'nameKn'],
    [
      text('name', 'Temple name', { required: true }),
      nameKn,
      description,
      text('address', 'Address', { type: 'textarea' }),
      text('place', 'Place'),
      text('city', 'City'),
      text('district', 'District'),
      text('contactPhone', 'Contact phone', { type: 'tel' }),
      image,
      active,
    ],
    [
      col('city', 'City'),
      col('district', 'District'),
      col('contactPhone', 'Contact'),
      col('active', 'Visibility', 'status'),
    ],
  ),
  pandits: common(
    'Pandits',
    'Pandit',
    'Maintain pandit profiles and expertise.',
    UserRound,
    ['name'],
    [
      text('name', 'Full name', { required: true }),
      text('phone', 'Phone', { type: 'tel' }),
      text('email', 'Email', { type: 'email' }),
      text('specialization', 'Specialization'),
      integer('experience', 'Experience (years)'),
      text('languages', 'Languages'),
      text('bio', 'Biography', { type: 'textarea' }),
      active,
    ],
    [
      col('specialization', 'Specialization'),
      col('phone', 'Mobile'),
      col('experience', 'Experience', 'number'),
      col('active', 'Visibility', 'status'),
    ],
  ),
  poojas: common(
    'Poojas',
    'Pooja',
    'Manage pooja descriptions, duration and service prices.',
    Flame,
    ['name', 'nameKn'],
    [
      text('name', 'Pooja name', { required: true }),
      nameKn,
      description,
      decimal('price', 'Price (₹)', { required: true }),
      integer('durationMinutes', 'Duration (minutes)', { min: 1 }),
      image,
      active,
    ],
    [
      col('price', 'Price', 'money'),
      col('durationMinutes', 'Minutes', 'number'),
      col('active', 'Visibility', 'status'),
    ],
  ),
  rooms: common(
    'Temple rooms',
    'Room',
    'Manage temple accommodation and nightly prices.',
    BedDouble,
    ['name'],
    [
      text('name', 'Room name / number', { required: true }),
      integer('templeId', 'Temple', { required: true, min: 1, lookup: 'temples' }),
      text('type', 'Room type'),
      description,
      integer('capacity', 'Guest capacity', { required: true, min: 1, defaultValue: '1' }),
      decimal('pricePerNight', 'Price per night (₹)', { required: true }),
      active,
    ],
    [
      col('templeId', 'Temple ID'),
      col('type', 'Type'),
      col('capacity', 'Capacity', 'number'),
      col('pricePerNight', 'Per night', 'money'),
      col('active', 'Visibility', 'status'),
    ],
  ),
  courses: common(
    'Gurukula courses',
    'Course',
    'Publish learning programmes, course duration and fees.',
    GraduationCap,
    ['title', 'titleKn'],
    [
      text('title', 'Course title', { required: true }),
      titleKn,
      category,
      description,
      text('duration', 'Duration'),
      decimal('fee', 'Course fee (₹)', { required: true }),
      image,
      active,
    ],
    [
      col('category', 'Category'),
      col('duration', 'Duration'),
      col('fee', 'Fee', 'money'),
      col('active', 'Visibility', 'status'),
    ],
  ),
  publications: common(
    'Publications',
    'Publication',
    'Manage books, articles, cover images and digital documents.',
    BookOpen,
    ['title', 'titleKn'],
    [
      text('title', 'Publication title', { required: true }),
      titleKn,
      text('author', 'Author'),
      category,
      description,
      decimal('price', 'Price (₹)'),
      text('fileUrl', 'Document URL', { type: 'url' }),
      text('coverImageUrl', 'Cover image URL', { type: 'url' }),
      image,
      active,
    ],
    [
      col('author', 'Author'),
      col('category', 'Category'),
      col('price', 'Price', 'money'),
      col('active', 'Visibility', 'status'),
    ],
  ),
  services: common(
    'Seva & services',
    'Service',
    'Manage spiritual and community services.',
    HeartHandshake,
    ['name', 'nameKn'],
    [
      text('name', 'Service name', { required: true }),
      nameKn,
      category,
      description,
      decimal('price', 'Price (₹)', { required: true }),
      text('contactPhone', 'Contact phone', { type: 'tel' }),
      image,
      active,
    ],
    [
      col('category', 'Category'),
      col('price', 'Price', 'money'),
      col('contactPhone', 'Contact'),
      col('active', 'Visibility', 'status'),
    ],
  ),
  events: common(
    'Community events',
    'Event',
    'Publish events with dates, location and details.',
    CalendarDays,
    ['title', 'titleKn'],
    [
      text('title', 'Event title', { required: true }),
      titleKn,
      description,
      text('venue', 'Venue'),
      text('startsAt', 'Starts (local time)', { required: true, type: 'datetime-local' }),
      text('endsAt', 'Ends (local time)', { type: 'datetime-local' }),
      active,
    ],
    [
      col('venue', 'Venue'),
      col('startsAt', 'Starts', 'datetime'),
      col('endsAt', 'Ends', 'datetime'),
      col('active', 'Visibility', 'status'),
    ],
  ),
  panchanga: common(
    'Panchanga',
    'Panchanga entry',
    'Publish daily calendar details and timings.',
    Sun,
    ['title', 'date', 'tithi'],
    [
      text('date', 'Date', { required: true, type: 'date' }),
      text('title', 'Title'),
      text('tithi', 'Tithi'),
      text('nakshatra', 'Nakshatra'),
      text('yoga', 'Yoga'),
      text('karana', 'Karana'),
      text('sunrise', 'Sunrise'),
      text('sunset', 'Sunset'),
      text('rahukala', 'Rahu kala'),
      select('language', 'Language', ['kn', 'en'], { defaultValue: 'kn' }),
      text('details', 'Additional details (JSON)', {
        type: 'json',
        hint: 'Optional valid JSON object or array.',
      }),
      { name: 'published', label: 'Published', type: 'boolean', defaultValue: 'false' },
    ],
    [
      col('date', 'Date', 'date'),
      col('tithi', 'Tithi'),
      col('nakshatra', 'Nakshatra'),
      col('language', 'Language'),
      col('published', 'Published', 'status'),
    ],
    { statusKey: 'published' },
  ),
  orders: common(
    'Orders',
    'Order',
    'Review orders and update fulfilment. Payment verification is server-controlled.',
    ReceiptText,
    ['orderNumber', 'id'],
    [
      select('status', 'Order status', orderStatus, {
        hint: 'Paid status is set by the payment backend, not manually here.',
      }),
    ],
    [
      col('userId', 'Customer ID'),
      col('total', 'Total', 'money'),
      col('createdAt', 'Created', 'datetime'),
      col('status', 'Status', 'status'),
    ],
    {
      canCreate: false,
      statusKey: 'status',
      detailKeys: ['userId', 'total', 'shippingAddress', 'createdAt', 'status', 'items'],
    },
  ),
  poojaBookings: common(
    'Pooja bookings',
    'Pooja booking',
    'Review requests and update booking status.',
    CalendarCheck,
    ['id'],
    [
      select('status', 'Booking status', bookingStatus, {
        hint: 'Administrative booking status is not proof of payment.',
      }),
    ],
    [
      col('userId', 'Customer ID'),
      col('templeId', 'Temple ID'),
      col('poojaId', 'Pooja ID'),
      col('scheduledAt', 'Scheduled', 'datetime'),
      col('amount', 'Amount', 'money'),
      col('status', 'Status', 'status'),
    ],
    {
      canCreate: false,
      statusKey: 'status',
      detailKeys: [
        'userId',
        'templeId',
        'poojaId',
        'panditId',
        'scheduledAt',
        'devoteeDetails',
        'amount',
        'status',
        'createdAt',
      ],
    },
  ),
  astrologers: common(
    'Astrologers',
    'Astrologer',
    'Review identity in person, approve an application or request changes.',
    UserRound,
    ['name'],
    [
      { name: 'approved', label: 'Approved', type: 'boolean' },
      { name: 'active', label: 'Active', type: 'boolean' },
    ],
    [
      col('reviewStatus', 'Review', 'status'),
      col('city', 'City'),
      col('specialization', 'Specialization'),
      col('languages', 'Languages'),
      col('experience', 'Years', 'number'),
      col('approved', 'Approval', 'status'),
      col('available', 'Availability', 'status'),
      col('active', 'Active', 'status'),
    ],
    {
      canCreate: false,
      statusKey: 'reviewStatus',
      detailKeys: [
        'name',
        'nameKn',
        'bio',
        'imageUrl',
        'legalName',
        'phone',
        'proofType',
        'consentAt',
        'reviewNote',
        'reviewedAt',
        'reviewedBy',
        'createdAt',
      ],
    },
  ),
  consultations: common(
    'Astrology consultations',
    'Consultation',
    'Review request metadata. The consultation messages and birth details remain private.',
    CalendarCheck,
    ['topic'],
    [],
    [
      col('customerId', 'Customer ID'),
      col('astrologerId', 'Astrologer ID'),
      col('topic', 'Topic'),
      col('status', 'Status', 'status'),
      col('scheduledAt', 'Appointment', 'datetime'),
    ],
    { canCreate: false, canEdit: false, statusKey: 'status' },
  ),
  serviceRequests: common(
    'Service requests',
    'Service request',
    'Manage pooja, Vastu, learning, publication, event and service requests.',
    HeartHandshake,
    ['title'],
    [select('status', 'Status', bookingStatus)],
    [
      col('kind', 'Service'),
      col('userId', 'Customer ID'),
      col('panditName', 'Purohit'),
      col('contact', 'Mobile'),
      col('place', 'Place'),
      col('scheduledAt', 'Preferred time', 'datetime'),
      col('status', 'Status', 'status'),
    ],
    { canCreate: false, statusKey: 'status', detailKeys: ['details', 'createdAt'] },
  ),
  directoryLinks: common(
    'Training, temple & campaign links',
    'Link',
    'Publish WhatsApp training groups, temple service URLs and homepage campaigns.',
    BookOpen,
    ['title', 'titleKn'],
    [
      select('kind', 'Section', [
        'ASTROLOGY_TRAINING',
        'VEDA_TRAINING',
        'MANTRA_TRAINING',
        'TEMPLE_SERVICE',
        'CAMPAIGN',
      ]),
      text('title', 'Title', { required: true }),
      titleKn,
      description,
      text('url', 'HTTPS link', { required: true, type: 'url' }),
      integer('sortOrder', 'Display order', { required: true, defaultValue: '0' }),
      active,
    ],
    [
      col('kind', 'Section'),
      col('url', 'Link'),
      col('sortOrder', 'Order', 'number'),
      col('active', 'Visibility', 'status'),
    ],
  ),
  communities: common(
    'Communities',
    'Community',
    'Review and moderate member-created communities.',
    Users,
    ['name'],
    [active],
    [
      col('ownerId', 'Owner ID'),
      col('description', 'Description'),
      col('active', 'Visibility', 'status'),
    ],
    { canCreate: false },
  ),
  communityPosts: common(
    'Community posts',
    'Community post',
    'Moderate posts and hide inappropriate content.',
    BookOpen,
    ['id'],
    [active],
    [
      col('communityId', 'Community ID'),
      col('authorName', 'Author'),
      col('body', 'Post'),
      col('active', 'Visibility', 'status'),
    ],
    { canCreate: false },
  ),
  shopOrders: common(
    'Shop orders',
    'Shop order',
    'Open a shop order to verify payment, compare Shiprocket rates and manage delivery.',
    ShoppingBag,
    ['id'],
    [select('status', 'Order status', ['PENDING', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED'])],
    [
      col('userId', 'Customer ID'),
      col('total', 'Total', 'money'),
      col('contact', 'Contact'),
      col('paymentStatus', 'Payment', 'status'),
      col('awb', 'AWB'),
      col('shipmentStatus', 'Courier update'),
      col('status', 'Status', 'status'),
      col('createdAt', 'Created', 'datetime'),
    ],
    {
      canCreate: false,
      canEdit: false,
      statusKey: 'status',
      searchable: [
        'id',
        'userId',
        'contact',
        'awb',
        'courier',
        'paymentReference',
        'shippingOrderId',
        'paymentMethod',
        'paymentStatus',
        'channelOrderId',
      ],
    },
  ),
  roomBookings: common(
    'Room bookings',
    'Room booking',
    'Review accommodation reservations and administrative status.',
    Bed,
    ['id'],
    [
      select('status', 'Booking status', bookingStatus, {
        hint: 'Dates are read-only here to avoid bypassing the availability check.',
      }),
    ],
    [
      col('userId', 'Customer ID'),
      col('roomId', 'Room ID'),
      col('checkIn', 'Check-in', 'date'),
      col('checkOut', 'Check-out', 'date'),
      col('guests', 'Guests', 'number'),
      col('amount', 'Amount', 'money'),
      col('status', 'Status', 'status'),
    ],
    {
      canCreate: false,
      statusKey: 'status',
      detailKeys: ['userId', 'roomId', 'checkIn', 'checkOut', 'guests', 'amount', 'status', 'createdAt'],
    },
  ),
} satisfies Record<string, Config>;
export type ResourceKey = keyof typeof resources;
export type PageKey = 'overview' | ResourceKey;
export const roles = [
  'SUPER_ADMIN',
  'CONTENT_ADMIN',
  'TEMPLE_ADMIN',
  'STORE_ADMIN',
  'FINANCE_ADMIN',
] as const;
export type AdminRole = (typeof roles)[number];
export type AdminUser = {
  id: number | string;
  name?: string;
  email?: string;
  role: AdminRole;
  isActive?: boolean;
};
export const isAdmin = (user: unknown): user is AdminUser =>
  !!user &&
  typeof user === 'object' &&
  'id' in user &&
  'role' in user &&
  roles.includes(user.role as AdminRole) &&
  (!('isActive' in user) || user.isActive !== false);
const createRoles: AdminRole[] = ['SUPER_ADMIN', 'CONTENT_ADMIN', 'TEMPLE_ADMIN', 'STORE_ADMIN'];
export function canView(resource: ResourceKey, role: AdminRole) {
  return ['astrologers', 'consultations', 'directoryLinks', 'communities', 'communityPosts'].includes(
    resource,
  )
    ? ['SUPER_ADMIN', 'CONTENT_ADMIN'].includes(role)
    : resource === 'shopOrders'
      ? ['SUPER_ADMIN', 'STORE_ADMIN', 'FINANCE_ADMIN'].includes(role)
      : resource === 'serviceRequests'
        ? ['SUPER_ADMIN', 'CONTENT_ADMIN', 'TEMPLE_ADMIN'].includes(role)
        : roles.includes(role);
}
export function permissions(
  resource: ResourceKey,
  role: AdminRole,
  flags = { userEdit: false, delete: false },
) {
  const config = resources[resource],
    validAdmin = roles.includes(role);
  const newContent = [
    'astrologers',
    'consultations',
    'directoryLinks',
    'communities',
    'communityPosts',
  ].includes(resource);
  const scope = newContent
    ? ['SUPER_ADMIN', 'CONTENT_ADMIN'].includes(role)
    : resource === 'shopOrders'
      ? ['SUPER_ADMIN', 'STORE_ADMIN', 'FINANCE_ADMIN'].includes(role)
      : resource === 'serviceRequests'
        ? ['SUPER_ADMIN', 'CONTENT_ADMIN', 'TEMPLE_ADMIN'].includes(role)
        : validAdmin;
  const isNew = newContent || resource === 'shopOrders' || resource === 'serviceRequests';
  return {
    create: scope && validAdmin && config.canCreate && createRoles.includes(role),
    edit:
      scope &&
      validAdmin &&
      (config.canEdit || (resource === 'users' && flags.userEdit && role === 'SUPER_ADMIN')),
    delete: !isNew && validAdmin && flags.delete && role === 'SUPER_ADMIN' && config.canCreate,
  };
}
export const navGroups: { title: string; items: ResourceKey[] }[] = [
  { title: 'Administration', items: ['users'] },
  { title: 'Commerce', items: ['products', 'orders', 'shopOrders'] },
  { title: 'Astrology & services', items: ['astrologers', 'consultations', 'serviceRequests'] },
  {
    title: 'Temple management',
    items: ['temples', 'pandits', 'poojas', 'rooms', 'poojaBookings', 'roomBookings'],
  },
  { title: 'Learning & publishing', items: ['courses', 'publications'] },
  {
    title: 'Content & community',
    items: ['services', 'events', 'panchanga', 'directoryLinks', 'communities', 'communityPosts'],
  },
];
export const overviewMetrics: { key: string; resource: ResourceKey; label: string }[] = [
  { key: 'users', resource: 'users', label: 'Registered users' },
  { key: 'products', resource: 'products', label: 'Products' },
  { key: 'orders', resource: 'orders', label: 'Orders' },
  { key: 'poojaBookings', resource: 'poojaBookings', label: 'Pooja bookings' },
  { key: 'roomBookings', resource: 'roomBookings', label: 'Room bookings' },
  { key: 'astrologers', resource: 'astrologers', label: 'Astrologers' },
  { key: 'consultations', resource: 'consultations', label: 'Consultations' },
  { key: 'serviceRequests', resource: 'serviceRequests', label: 'Service requests' },
  { key: 'shopOrders', resource: 'shopOrders', label: 'Shop orders' },
];
