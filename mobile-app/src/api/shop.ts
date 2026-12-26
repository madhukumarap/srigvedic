import AsyncStorage from '@react-native-async-storage/async-storage';
import { api, ApiError } from './client';
import type { CartItem, User } from '../types';
export type Recipient = {
  name: string;
  phone: string;
  email: string;
  line: string;
  city: string;
  state: string;
  pincode: string;
};
export type ShopOrder = {
  id: number;
  total: number | string;
  status: string;
  createdAt: string;
  shippingAddress: string;
  items: { name: string; quantity: number; unitPrice: number }[];
  paymentMethod: 'COD' | 'RAZORPAY';
  paymentStatus: string;
  expiresAt?: string;
  paymentReference?: string;
  awb?: string;
  shipmentStatus?: string;
  courier?: string;
  eta?: string;
  checkedAt?: string;
  trackingWarning?: string;
  scans: { activity: string; location: string; date: string }[];
};
export async function placeOrder(
  token: string,
  user: User,
  cart: CartItem[],
  recipient: Recipient,
  online: boolean,
) {
  // Only the retry identifier is persisted. The address and payment details stay out of AsyncStorage.
  const storage = 'sgv.checkout.' + user.id;
  const previous = await AsyncStorage.getItem(storage);
  const checkoutId =
    previous ||
    [
      Date.now().toString(36),
      Math.random().toString(36).slice(2),
      Math.random().toString(36).slice(2),
    ].join('-');
  if (previous) {
    const saved = await api<ShopOrder | null>('/shop/checkout-lookup', {
      token,
      method: 'POST',
      body: { checkoutId },
    });
    if (saved) {
      await AsyncStorage.removeItem(storage);
      return { order: saved, recovered: true };
    }
  }
  await AsyncStorage.setItem(storage, checkoutId);
  try {
    const order = await api<ShopOrder>('/shop/orders', {
      token,
      method: 'POST',
      body: {
        checkoutId,
        paymentMethod: online ? 'RAZORPAY' : 'COD',
        recipient,
        expectedPaise: cart.reduce(
          (sum, x) => sum + Math.round(Number(x.item.price) * 100) * x.quantity,
          0,
        ),
        items: cart.map((x) => ({ productId: Number(x.item.id), quantity: x.quantity })),
      },
    });
    await AsyncStorage.removeItem(storage);
    return { order, recovered: false };
  } catch (e) {
    if (e instanceof ApiError && [400, 404, 422, 503].includes(e.status))
      await AsyncStorage.removeItem(storage);
    throw e;
  }
}
