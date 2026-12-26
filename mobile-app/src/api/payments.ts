import { NativeModules, Platform, Linking } from 'react-native';
import { api, API_BASE } from './client';
import { endpoints } from './endpoints';
import { BookingPayment, User } from '../types';
type NativeResult = {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
};
type PaymentOrder = {
  paymentId: number | string;
  razorpayOrderId: string;
  amount: number;
  currency: string;
  keyId: string;
};
type Checkout = { open: (options: Record<string, unknown>) => Promise<NativeResult> };
export const bookingPaymentsEnabled = () => process.env.EXPO_PUBLIC_ENABLE_BOOKING_PAYMENTS === 'true';
// Android emits through DeviceEventManagerModule. Only iOS exports RazorpayEventEmitter.
export const nativeCheckout = () =>
  !!NativeModules.RNRazorpayCheckout?.open &&
  (Platform.OS === 'android' || (Platform.OS === 'ios' && !!NativeModules.RazorpayEventEmitter));
export const canUseRazorpay = () => bookingPaymentsEnabled() && nativeCheckout();
export const shopEnabled = process.env.EXPO_PUBLIC_ENABLE_SHOP_PAYMENTS !== 'false';
export const useShopBrowser = () =>
  !nativeCheckout() || process.env.EXPO_PUBLIC_SHOP_BROWSER_CHECKOUT === 'true';
export class PendingVerificationError extends Error {
  constructor(readonly details: NativeResult) {
    super(
      'Payment was returned by Razorpay, but server verification is incomplete. Do not pay again. Retry verification or contact support with the payment reference.',
    );
    this.name = 'PendingVerificationError';
  }
}
export async function retryVerification(error: PendingVerificationError, token: string) {
  const result = await api<{ status: string }>(endpoints.verifyPayment, {
    method: 'POST',
    token,
    body: error.details,
  });
  if (result.status !== 'CAPTURED') throw error;
}
export async function makeBookingPayment(payment: BookingPayment, token: string, user: User) {
  if (!canUseRazorpay())
    throw new Error('Booking payments are disabled or the native Razorpay module is not available.');
  if (!Number.isFinite(Number(payment.amount)) || Number(payment.amount) <= 0)
    throw new Error('Invalid booking amount.');
  const order = await api<PaymentOrder>(endpoints.createPayment, {
    method: 'POST',
    token,
    body: {
      amount: Number(payment.amount),
      ...(payment.kind === 'pooja'
        ? { poojaBookingId: Number(payment.id) }
        : { roomBookingId: Number(payment.id) }),
    },
  });
  if (
    !order.keyId ||
    !order.razorpayOrderId ||
    order.currency !== 'INR' ||
    order.amount !== Math.round(Number(payment.amount) * 100)
  )
    throw new Error('The server returned an invalid payment order.');
  await launch(order, token, user, 'Temple booking');
}
export async function payForOrder(
  row: { id: number; total: string | number },
  token: string,
  user: User,
) {
  if (!shopEnabled) throw new Error('Online checkout is disabled in this build.');
  const order = await api<PaymentOrder & { ticket: string }>(endpoints.createPayment, {
    method: 'POST',
    token,
    body: { shopOrderId: row.id },
  });
  if (
    !order.keyId ||
    !order.razorpayOrderId ||
    order.currency !== 'INR' ||
    order.amount !== Math.round(Number(row.total) * 100) ||
    order.amount < 100
  )
    throw new Error('Payment total changed. Check My orders.');
  if (useShopBrowser()) {
    if (!order.ticket || (!__DEV__ && !API_BASE.startsWith('https://')))
      throw new Error('Secure checkout requires an HTTPS API URL.');
    await Linking.openURL(API_BASE + '/payments/checkout#' + encodeURIComponent(order.ticket));
    return 'BROWSER';
  }
  await launch(order, token, user, 'Shop order #' + row.id);
  return 'CAPTURED';
}
async function launch(order: PaymentOrder, token: string, user: User, description: string) {
  // Only load the native SDK in a build that actually contains it, so Expo Go can browse and book.
  const Razorpay = (require('react-native-razorpay') as { default: Checkout }).default;
  let details: NativeResult;
  try {
    details = await Razorpay.open({
      key: order.keyId,
      order_id: order.razorpayOrderId,
      currency: order.currency,
      amount: order.amount,
      name: 'Sri G Vedic',
      description,
      prefill: { name: user.name || '', contact: user.phone || '', email: user.email || '' },
      theme: { color: '#873C29' },
    });
  } catch {
    throw new Error(
      'Checkout was not completed. Check your order or booking and bank app before attempting payment again.',
    );
  }
  if (details.razorpay_order_id && details.razorpay_order_id !== order.razorpayOrderId)
    throw new Error('Unexpected payment order. Contact support.');
  if (!details.razorpay_payment_id || !details.razorpay_signature)
    throw new Error('Payment result was incomplete. Contact support before retrying.');
  // The expected provider order comes from the authenticated payment order creation.
  const verified = { ...details, razorpay_order_id: order.razorpayOrderId };
  try {
    await retryVerification(new PendingVerificationError(verified), token);
  } catch {
    throw new PendingVerificationError(verified);
  }
}
