import type { CatalogKey, Id } from '../types';
export const endpoints = {
  register: '/auth/register',
  sendOtp: '/auth/send-otp',
  verifyOtp: '/auth/verify-otp',
  me: '/auth/me',
  profile: '/users/profile',
  home: '/home',
  panchanga: '/panchanga/today',
  products: '/products',
  courses: '/courses',
  publications: '/publications',
  services: '/services',
  temples: '/temples',
  poojas: '/poojas',
  events: '/community/events',
  pandits: (templeId: Id) => '/temples/' + encodeURIComponent(String(templeId)) + '/pandits',
  availability: (templeId: Id, checkIn: string, checkOut: string) =>
    '/temple-rooms/availability?' +
    new URLSearchParams({ templeId: String(templeId), checkIn, checkOut }).toString(),
  poojaBookings: '/pooja-bookings',
  roomBookings: '/room-bookings',
  myBookings: '/bookings/my',
  createPayment: '/payments/create-order',
  verifyPayment: '/payments/verify',
} as const;
export function catalogPath(module: CatalogKey, templeId?: Id): string {
  if (module === 'pandits') {
    if (templeId === undefined) throw new Error('Select a temple first.');
    return endpoints.pandits(templeId);
  }
  return endpoints[module];
}
