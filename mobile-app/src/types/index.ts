export type Language = 'en' | 'kn';
export type Id = number | string;
export type User = {
  id: Id;
  name?: string | null;
  phone?: string | null;
  email?: string | null;
  place?: string | null;
  age?: number | null;
  role?: string;
  isActive?: boolean;
};
export type ApiRecord = {
  id: Id;
  name?: string | null;
  title?: string | null;
  description?: string | null;
  details?: string | null;
  price?: number | string | null;
  pricePerNight?: number | string | null;
  imageUrl?: string | null;
  category?: string | null;
  address?: string | null;
  location?: string | null;
  startsAt?: string | null;
  [key: string]: unknown;
};
export type Panchanga = {
  date?: string;
  tithi?: string;
  nakshatra?: string;
  sunrise?: string;
  sunset?: string;
  yoga?: string;
  karana?: string;
  paksha?: string;
  rahuKalam?: string;
  published?: boolean;
  [key: string]: unknown;
};
export type HomeData = {
  modules: string[];
  products: ApiRecord[];
  events: ApiRecord[];
  panchanga: Panchanga | null;
};
export type CatalogKey =
  'products' | 'courses' | 'publications' | 'services' | 'temples' | 'poojas' | 'events' | 'pandits';
export type CartItem = { item: ApiRecord; quantity: number };
export type PoojaBooking = {
  devoteeDetails?: string;
  id: Id;
  amount: number | string;
  status: string;
  scheduledAt: string;
  temple?: ApiRecord | null;
  pooja?: ApiRecord | null;
  pandit?: ApiRecord | null;
};
export type RoomBooking = {
  id: Id;
  amount: number | string;
  status: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  room?: (ApiRecord & { temple?: ApiRecord }) | null;
};
export type BookingsData = { poojas: PoojaBooking[]; rooms: RoomBooking[] };
export type RootStackParamList = {
  Welcome: { phone?: string; mode?: 'login' | 'register' } | undefined;
  Otp: { phone: string };
  CompleteProfile: { phone: string; registrationToken: string };
  Consultation: { astrologer?: ApiRecord; id?: Id };
  Consultations: undefined;
  PoojaPrograms: undefined;
  ServiceRequest: {
    courseId?: Id;
    templeId?: Id;
    batches?: { name: string; schedule: string; capacity: number }[];
    kind: 'POOJA' | 'EVENT' | 'VASTU' | 'PUBLICATION' | 'SERVICE' | 'COMMUNITY_EVENT' | 'COURSE';
    title?: string;
    pandit?: ApiRecord;
  };
  ServiceRequests: undefined;
  Learning: undefined;
  TempleServices: undefined;
  Community: undefined;
  CommunityDetail: { group: ApiRecord };
  Main: { screen?: 'Home' | 'Explore' | 'Cart' | 'Bookings' | 'Profile' } | undefined;
  Catalog: { module: CatalogKey; temple?: ApiRecord };
  Details: { module: CatalogKey; item: ApiRecord; temple?: ApiRecord };
  Panchanga: undefined;
  Astrology: undefined;
  PoojaBooking: { pooja: ApiRecord; temple?: ApiRecord };
  RoomSearch: { temple?: ApiRecord } | undefined;
  ProfileEdit: undefined;
  Orders: { openId?: number } | undefined;
  Activity: undefined;
};
export type TabParamList = {
  Home: undefined;
  Explore: undefined;
  Cart: undefined;
  Bookings: undefined;
  Profile: undefined;
};
export type PaymentKind = 'pooja' | 'room';
export type BookingPayment = { kind: PaymentKind; id: Id; amount: number | string };
