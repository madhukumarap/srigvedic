import { api } from './client';
import { endpoints } from './endpoints';
import { BookingPayment, User } from '../types';
import { NativeModules, Platform } from 'react-native';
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
export const canUseRazorpay = () => {
  const enabled = bookingPaymentsEnabled();

  const checkout = typeof NativeModules.RNRazorpayCheckout?.open === 'function';

  const supported =
    Platform.OS === 'android' || (Platform.OS === 'ios' && !!NativeModules.RazorpayEventEmitter);

  if (__DEV__) {
    console.log('[SGV Razorpay]', {
      platform: Platform.OS,
      enabled,
      checkout,
      supported,
    });
  }

  return enabled && checkout && supported;
};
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
export async function makeBookingPayment(
  payment: BookingPayment | { kind: 'service'; id: string | number; amount: number | string },
  token: string,
  user: User,
) {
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
        : payment.kind === 'service'
          ? { serviceRequestId: Number(payment.id) }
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
      description: payment.kind === 'service' ? 'Sri G Vedic service' : 'Temple booking',
      prefill: { name: user.name || '', contact: user.phone || '', email: user.email || '' },
      theme: { color: '#873C29' },
    });
  } catch {
    throw new Error(
      'Checkout was not completed. Check your booking and bank/payment app before attempting payment again.',
    );
  }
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

export const shopEnabled = process.env.EXPO_PUBLIC_ENABLE_SHOP_PAYMENTS === 'true';
export const useShopBrowser = () => false;
export async function payForOrder(row: import('./shop').ShopOrder, token: string, user: User) {
  if (
    !shopEnabled ||
    typeof NativeModules.RNRazorpayCheckout?.open !== 'function' ||
    !(Platform.OS === 'android' || (Platform.OS === 'ios' && NativeModules.RazorpayEventEmitter))
  )
    throw Error('Shop payments need a native Sri G Vedic app with checkout enabled.');
  const path = '/payments/shop/' + row.id;
  const order = await api<PaymentOrder>(path + '/create', { method: 'POST', token, body: {} });
  if (
    !order.keyId ||
    !order.razorpayOrderId ||
    order.currency !== 'INR' ||
    order.amount <= 0 ||
    order.amount !== Math.round(Number(row.total) * 100)
  )
    throw Error('Invalid order amount. Review My orders.');
  const sdk = (require('react-native-razorpay') as { default: Checkout }).default;
  let result: NativeResult;
  try {
    result = await sdk.open({
      key: order.keyId,
      order_id: order.razorpayOrderId,
      amount: order.amount,
      currency: order.currency,
      name: 'Sri G Vedic',
      description: 'Shop order #' + row.id,
      prefill: { email: user.email || '', name: user.name || '', contact: user.phone || '' },
      theme: { color: '#873C29' },
    });
  } catch {
    throw Error('Checkout interrupted. Check My orders and your payment app before retrying.');
  }
  try {
    if (
      !result.razorpay_payment_id ||
      !result.razorpay_signature ||
      result.razorpay_order_id !== order.razorpayOrderId
    )
      throw Error();
    const verified = await api<{ status: string }>(path + '/verify', {
      method: 'POST',
      token,
      body: result,
    });
    if (verified.status !== 'CAPTURED') throw Error();
    return verified.status;
  } catch {
    throw Error(
      'Payment verification is pending. Do not pay again. Refresh payment status in My orders.',
    );
  }
}
