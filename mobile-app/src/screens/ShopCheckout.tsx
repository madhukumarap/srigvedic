import React, { useRef, useState } from 'react';
import { View, Text, Alert } from 'react-native';
import { useApp } from '../context/AppContext';
import { useRootNavigation } from '../navigation/useRootNavigation';
import { Button, Chip, Field, Notice, s } from '../components/ui';
import { normalizePhone, validPhone, validEmail, errorMessage, money } from '../utils/validation';
import { placeOrder, Recipient } from '../api/shop';
import { shopEnabled, payForOrder, useShopBrowser } from '../api/payments';

export function CheckoutForm({
  busy,
  setBusy,
  priced,
}: {
  busy: boolean;
  setBusy: (v: boolean) => void;
  priced: boolean;
}) {
  const { tr, cart, clearCart, user, token } = useApp();
  const nav = useRootNavigation();
  const [online, setOnline] = useState(shopEnabled),
    [error, setError] = useState('');
  const [form, update] = useState<Recipient>({
    name: user?.name || '',
    email: user?.email || '',
    phone: normalizePhone(user?.phone || ''),
    line: '',
    city: '',
    state: '',
    pincode: '',
  });
  const locked = useRef(false);
  const amount =
    cart.reduce((sum, x) => sum + Math.round(Number(x.item.price) * 100) * x.quantity, 0) / 100;
  function field(key: keyof Recipient, label: string, maxLength: number) {
    const number = key === 'pincode' || key === 'phone';
    return (
      <Field
        label={label}
        value={form[key]}
        maxLength={maxLength}
        editable={!busy}
        keyboardType={number ? 'number-pad' : key === 'email' ? 'email-address' : 'default'}
        autoCapitalize={key === 'email' ? 'none' : 'words'}
        autoCorrect={false}
        onChangeText={(v) => {
          update((old) => ({ ...old, [key]: number ? v.replace(/\D/g, '') : v }));
          setError('');
        }}
      />
    );
  }
  async function submit() {
    if (!user || !token || locked.current) return;
    const a = { ...form };
    for (const key of Object.keys(a) as (keyof Recipient)[]) a[key] = a[key].trim();
    if (a.name.length < 2 || a.line.length < 5 || a.city.length < 2 || a.state.length < 2)
      return setError(
        tr(
          'Enter the recipient name, full address, city and state.',
          'ಹೆಸರು, ಪೂರ್ಣ ವಿಳಾಸ, ನಗರ ಮತ್ತು ರಾಜ್ಯ ನಮೂದಿಸಿ.',
        ),
      );
    if (!validPhone(a.phone) || !a.email || !validEmail(a.email) || !/^[1-9]\d{5}$/.test(a.pincode))
      return setError(
        tr(
          'Check the mobile number, email and six-digit PIN code.',
          'ಮೊಬೈಲ್ ಸಂಖ್ಯೆ, ಇಮೇಲ್ ಮತ್ತು ಆರು ಅಂಕಿಯ ಪಿನ್ ಕೋಡ್ ಪರಿಶೀಲಿಸಿ.',
        ),
      );
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      const { order, recovered } = await placeOrder(token, user, cart, a, online);
      if (recovered) {
        Alert.alert(
          tr('Previous order found', 'ಹಿಂದಿನ ಆರ್ಡರ್ ಕಂಡುಬಂದಿದೆ'),
          tr('Review order #', 'ಆರ್ಡರ್ ಪರಿಶೀಲಿಸಿ #') +
            order.id +
            tr(' before placing another order. Your cart is unchanged.', ' • ಕಾರ್ಟ್ ಹಾಗೆಯೇ ಇದೆ.'),
        );
      } else {
        clearCart();
        if (order.paymentMethod === 'RAZORPAY') {
          try {
            const result = await payForOrder(order, token, user);
            if (result === 'CAPTURED')
              Alert.alert(
                tr('Payment received', 'ಪಾವತಿ ಸ್ವೀಕರಿಸಲಾಗಿದೆ'),
                tr('Shop order #', 'ಆರ್ಡರ್ #') + order.id,
              );
          } catch (e) {
            Alert.alert(tr('Order saved', 'ಆರ್ಡರ್ ಉಳಿಸಲಾಗಿದೆ'), '#' + order.id + ' · ' + errorMessage(e));
          }
        } else
          Alert.alert(
            tr('Order placed', 'ಆರ್ಡರ್ ಮಾಡಲಾಗಿದೆ'),
            tr('Pay on delivery', 'ವಿತರಣೆ ಸಮಯದಲ್ಲಿ ಪಾವತಿಸಿ') + ' · ' + money(order.total),
          );
      }
      nav.navigate('Orders', { openId: order.id });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      locked.current = false;
    }
  }
  return (
    <View style={{ marginTop: 20 }}>
      <Text style={[s.cardTitle, { marginBottom: 14 }]}>{tr('Deliver to', 'ವಿತರಣಾ ವಿಳಾಸ')}</Text>
      {field('name', tr('Full name', 'ಪೂರ್ಣ ಹೆಸರು'), 80)}
      {field('phone', tr('Mobile number', 'ಮೊಬೈಲ್ ಸಂಖ್ಯೆ'), 10)}
      {field('email', tr('Email for delivery updates', 'ಇಮೇಲ್'), 120)}
      {field('line', tr('House, street and area', 'ಮನೆ, ರಸ್ತೆ ಮತ್ತು ಪ್ರದೇಶ'), 180)}
      <View style={[s.row, { alignItems: 'flex-start' }]}>
        <View style={{ flex: 1 }}>{field('city', tr('City', 'ನಗರ'), 60)}</View>
        <View style={{ flex: 1 }}>{field('pincode', tr('PIN code', 'ಪಿನ್ ಕೋಡ್'), 6)}</View>
      </View>
      {field('state', tr('State / UT · India', 'ರಾಜ್ಯ · ಭಾರತ'), 60)}
      <Text style={s.cardTitle}>{tr('Payment method', 'ಪಾವತಿ ವಿಧಾನ')}</Text>
      <View
        style={[s.row, { flexWrap: 'wrap', marginVertical: 12 }]}
        pointerEvents={busy ? 'none' : 'auto'}
      >
        {shopEnabled && (
          <Chip
            label={tr('Pay online · Razorpay', 'ಆನ್‌ಲೈನ್ ಪಾವತಿ')}
            active={online}
            onPress={() => setOnline(true)}
          />
        )}
        <Chip
          label={tr('Cash on delivery', 'ಕ್ಯಾಶ್ ಆನ್ ಡೆಲಿವರಿ')}
          active={!online}
          onPress={() => setOnline(false)}
        />
      </View>
      <Notice
        text={
          online
            ? useShopBrowser()
              ? tr(
                  'Razorpay opens in your browser. Return to My orders after payment.',
                  'ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಪಾವತಿಸಿ. ನಂತರ ನನ್ನ ಆರ್ಡರ್‌ಗಳಿಗೆ ಹಿಂತಿರುಗಿ.',
                )
              : tr(
                  'Pay securely through Razorpay. You can resume from My orders.',
                  'Razorpay ಮೂಲಕ ಪಾವತಿಸಿ. ನನ್ನ ಆರ್ಡರ್‌ಗಳಲ್ಲಿ ಮುಂದುವರಿಸಬಹುದು.',
                )
            : tr('Pay the courier when your parcel arrives.', 'ಪಾರ್ಸೆಲ್ ಬಂದಾಗ ಪಾವತಿಸಿ.')
        }
      />
      {!!error && <Notice danger text={error} />}
      <Button
        icon={online ? 'lock-closed-outline' : 'bag-check-outline'}
        loading={busy}
        disabled={!priced || (online && amount < 1)}
        title={(online ? tr('Pay', 'ಪಾವತಿಸಿ') : tr('Place COD order', 'ಆರ್ಡರ್ ಮಾಡಿ')) + ' · ' + money(amount)}
        onPress={() => void submit()}
      />
    </View>
  );
}
