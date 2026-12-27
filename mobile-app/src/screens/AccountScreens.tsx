import React, { useCallback, useState, useRef } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { api } from '../api/client';
import { useDeliveryOrders, DeliveryTimeline } from './DeliveryTimeline';
import { endpoints } from '../api/endpoints';
import { useApp } from '../context/AppContext';
import { useRootNavigation } from '../navigation/useRootNavigation';
import { RootStackParamList, User } from '../types';
import RequireAccount from '../components/RequireAccount';
import {
  Button,
  Chip,
  Empty,
  Field,
  Heading,
  Notice,
  Picture,
  Screen,
  Section,
  Status,
  ErrorState,
  Loading,
  s,
} from '../components/ui';
import { errorMessage, money, nameOf, validAge, validEmail } from '../utils/validation';
import { colors as c } from '../theme/colors';

export function CartScreen() {
  const { cart, setQuantity, clearCart, tr, token } = useApp();
  const nav = useRootNavigation();
  const [address, setAddress] = useState('1 Demo Lane, Bengaluru, Karnataka 560016'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const lock = useRef(false);
  async function checkout() {
    if (lock.current || !token || !address.trim()) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await api('/shop/orders', {
        method: 'POST',
        token,
        body: {
          shippingAddress: address,
          items: cart.map((x) => ({ productId: x.item.id, quantity: x.quantity })),
        },
      });
      clearCart();
      setAddress('1 Demo Lane, Bengaluru, Karnataka 560016');
      Alert.alert(
        tr('Order placed', 'ಆರ್ಡರ್ ಮಾಡಲಾಗಿದೆ'),
        tr('Open Shop orders (COD) on the dashboard to start the delivery test.', 'ಕ್ಯಾಶ್ ಆನ್ ಡೆಲಿವರಿ. ತಂಡವು ಆರ್ಡರ್ ಪರಿಶೀಲಿಸುತ್ತದೆ.'),
      );
      nav.navigate('Orders');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const count = cart.reduce((sum, x) => sum + x.quantity, 0),
    priced = cart.every((x) => x.item.price != null && Number.isFinite(Number(x.item.price))),
    total = cart.reduce((sum, x) => sum + Number(x.item.price || 0) * x.quantity, 0);
  return (
    <Screen>
      <Heading
        eyebrow="LOCAL DELIVERY TEST"
        title={tr('Your cart', 'ನಿಮ್ಮ ಕಾರ್ಟ್')}
        note={count ? count + ' ' + tr('item(s) saved', 'ವಸ್ತುಗಳು ಉಳಿಸಲಾಗಿದೆ') : undefined}
      />
      {cart.length ? (
        <>
          {cart.map(({ item, quantity }) => (
            <View key={String(item.id)} style={s.card}>
              <View style={[s.row, { alignItems: 'flex-start' }]}>
                <Picture uri={item.imageUrl} icon="basket-outline" />
                <View style={{ flex: 1, gap: 5 }}>
                  <Text style={s.cardTitle}>{nameOf(item)}</Text>
                  <Text style={s.body}>{money(item.price)}</Text>
                  <Text style={s.price}>
                    {money(item.price != null ? Number(item.price) * quantity : null)}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={tr('Remove item', 'ವಸ್ತು ತೆಗೆದುಹಾಕಿ')}
                  onPress={() => setQuantity(item.id, 0)}
                  hitSlop={9}
                >
                  <Ionicons name="trash-outline" size={22} color={c.danger} />
                </Pressable>
              </View>
              <View style={[s.row, { justifyContent: 'flex-end', marginTop: 10 }]}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={tr('Decrease quantity', 'ಪ್ರಮಾಣ ಕಡಿಮೆ ಮಾಡಿ')}
                  onPress={() => setQuantity(item.id, quantity - 1)}
                  style={s.chip}
                >
                  <Ionicons name="remove" size={19} color={c.primary} />
                </Pressable>
                <Text style={s.cardTitle}>{quantity}</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={tr('Increase quantity', 'ಪ್ರಮಾಣ ಹೆಚ್ಚಿಸಿ')}
                  onPress={() => setQuantity(item.id, quantity + 1)}
                  style={s.chip}
                >
                  <Ionicons name="add" size={19} color={c.primary} />
                </Pressable>
              </View>
            </View>
          ))}
          <View style={[s.card, { backgroundColor: c.pale }]}>
            <View style={[s.row, { justifyContent: 'space-between' }]}>
              <Text style={s.cardTitle}>{tr('Subtotal', 'ಉಪಮೊತ್ತ')}</Text>
              <Text style={{ fontSize: 23, fontWeight: '800', color: c.primary }}>
                {priced ? money(total) : '—'}
              </Text>
            </View>
            {token ? (
              <>
                <Field
                  label={tr('Shipping address', 'ವಿತರಣಾ ವಿಳಾಸ')}
                  value={address}
                  editable={false}
                  multiline
                />
                <Notice
                  text={tr(
                    'Practice order only. No courier or payment will be booked.',
                    'ಕ್ಯಾಶ್ ಆನ್ ಡೆಲಿವರಿ · ಬೆಲೆ ಮತ್ತು ಲಭ್ಯತೆಯನ್ನು ಸರ್ವರ್ ಪರಿಶೀಲಿಸುತ್ತದೆ.',
                  )}
                />
                {!!error && <Notice danger text={error} />}
                <Button
                  title={tr('Place order', 'ಆರ್ಡರ್ ಮಾಡಿ')}
                  loading={busy}
                  disabled={!address.trim() || !priced}
                  onPress={() => void checkout()}
                />
              </>
            ) : (
              <RequireAccount />
            )}
            <Button
              outline
              title={tr('Continue browsing', 'ಅನ್ವೇಷಣೆ ಮುಂದುವರಿಸಿ')}
              onPress={() => nav.navigate('Catalog', { module: 'products' })}
            />
            <Button
              outline
              title={tr('Clear cart', 'ಕಾರ್ಟ್ ತೆರವುಗೊಳಿಸಿ')}
              onPress={() =>
                Alert.alert(tr('Clear cart?', 'ಕಾರ್ಟ್ ತೆರವುಗೊಳಿಸಬೇಕೇ?'), undefined, [
                  { text: tr('Cancel', 'ರದ್ದು'), style: 'cancel' },
                  { text: tr('Clear', 'ತೆರವುಗೊಳಿಸಿ'), style: 'destructive', onPress: clearCart },
                ])
              }
            />
          </View>
        </>
      ) : (
        <View>
          {token && <Button title={tr('My orders', 'ನನ್ನ ಆರ್ಡರ್‌ಗಳು')} onPress={() => nav.navigate('Orders')} />}
          <Empty
          icon="bag-handle-outline"
          title={tr('Your cart is empty', 'ನಿಮ್ಮ ಕಾರ್ಟ್ ಖಾಲಿಯಾಗಿದೆ')}
          note={tr(
            'Discover pooja essentials and save the items you need.',
            'ಪೂಜಾ ಸಾಮಗ್ರಿಗಳನ್ನು ಹುಡುಕಿ ಮತ್ತು ಅಗತ್ಯ ವಸ್ತುಗಳನ್ನು ಉಳಿಸಿ.',
          )}
          action={tr('Browse products', 'ಉತ್ಪನ್ನಗಳನ್ನು ನೋಡಿ')}
          onPress={() => nav.navigate('Catalog', { module: 'products' })}
        />
        </View>
      )}
    </Screen>
  );
}
export function ProfileScreen() {
  const { user, token, setUser, tr, lang, setLang, signOut } = useApp();
  const nav = useRootNavigation();
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  useFocusEffect(
    useCallback(() => {
      if (!token) return;
      const controller = new AbortController();
      setError('');
      api<User>(endpoints.profile, { token, signal: controller.signal })
        .then((profile) => {
          if (!controller.signal.aborted) setUser(profile);
        })
        .catch((e) => {
          if (!controller.signal.aborted) setError(errorMessage(e));
        });
      return () => controller.abort();
    }, [token, setUser]),
  );
  async function logout() {
    setBusy(true);
    try {
      await signOut();
      nav.reset({ index: 0, routes: [{ name: 'Welcome' }] });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Screen>
      <Heading title={tr('My profile', 'ನನ್ನ ವಿವರ')} />
      {!!error && <Notice danger text={error} />}
      {token ? (
        <>
          <View style={[s.card, { gap: 14 }]}>
            <View style={s.row}>
              <View style={[s.iconCircle, { backgroundColor: c.primaryDark }]}>
                <Text style={{ color: c.white, fontWeight: '800', fontSize: 28 }}>
                  {(user?.name || 'S').charAt(0).toUpperCase()}
                </Text>
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={s.cardTitle}>{user?.name || tr('Member', 'ಸದಸ್ಯ')}</Text>
                <Text style={s.body}>{user?.phone ? '+91 ' + user.phone : ''}</Text>
              </View>
            </View>
            <View style={s.divider} />
            {[
              [tr('Email', 'ಇಮೇಲ್'), user?.email],
              [tr('Place', 'ಸ್ಥಳ'), user?.place],
              [tr('Age', 'ವಯಸ್ಸು'), user?.age],
            ].map(([label, value]) => (
              <View key={String(label)} style={{ gap: 3 }}>
                <Text style={s.small}>{label}</Text>
                <Text style={s.cardTitle}>{value != null && value !== '' ? String(value) : '—'}</Text>
              </View>
            ))}
            <Button
              outline
              icon="create-outline"
              title={tr('Edit profile', 'ವಿವರಗಳನ್ನು ಸಂಪಾದಿಸಿ')}
              onPress={() => nav.navigate('ProfileEdit')}
            />
          </View>
          <Button
            outline
            icon="calendar-outline"
            title={tr('My bookings', 'ನನ್ನ ಬುಕ್ಕಿಂಗ್‌ಗಳು')}
            onPress={() => nav.navigate('Main', { screen: 'Bookings' })}
          />
          <Button
            outline
            icon="chatbubbles-outline"
            title={tr('My consultations', 'ನನ್ನ ಸಮಾಲೋಚನೆಗಳು')}
            onPress={() => nav.navigate('Consultations')}
          />
          <Button
            outline
            icon="list-outline"
            title={tr('My service requests', 'ನನ್ನ ಸೇವಾ ವಿನಂತಿಗಳು')}
            onPress={() => nav.navigate('ServiceRequests')}
          />
          <Button
            outline
            icon="receipt-outline"
            title={tr('My orders', 'ನನ್ನ ಆರ್ಡರ್‌ಗಳು')}
            onPress={() => nav.navigate('Orders')}
          />
        </>
      ) : (
        <RequireAccount />
      )}
      <Section title={tr('Language', 'ಭಾಷೆ')} />
      <View style={[s.card, s.row]}>
        <Chip label="ಕನ್ನಡ" active={lang === 'kn'} onPress={() => setLang('kn')} />
        <Chip label="English" active={lang === 'en'} onPress={() => setLang('en')} />
      </View>
      {token && (
        <Button
          title={tr('Sign out', 'ಲಾಗ್ ಔಟ್')}
          icon="log-out-outline"
          loading={busy}
          onPress={() =>
            Alert.alert(
              tr('Sign out?', 'ಲಾಗ್ ಔಟ್ ಮಾಡಬೇಕೇ?'),
              tr(
                'Your local cart will be cleared on this device.',
                'ಈ ಸಾಧನದಲ್ಲಿನ ಸ್ಥಳೀಯ ಕಾರ್ಟ್ ತೆರವುಗೊಳ್ಳುತ್ತದೆ.',
              ),
              [
                { text: tr('Cancel', 'ರದ್ದು'), style: 'cancel' },
                { text: tr('Sign out', 'ಲಾಗ್ ಔಟ್'), style: 'destructive', onPress: logout },
              ],
            )
          }
        />
      )}
    </Screen>
  );
}
export function ProfileEditScreen({
  navigation,
}: NativeStackScreenProps<RootStackParamList, 'ProfileEdit'>) {
  const { token, user, setUser, tr } = useApp();
  const [name, setName] = useState(user?.name || ''),
    [place, setPlace] = useState(user?.place || ''),
    [email, setEmail] = useState(user?.email || ''),
    [age, setAge] = useState(user?.age != null ? String(user.age) : '');
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const lock = useRef(false);
  async function save() {
    if (lock.current || !token) return;
    setError('');
    if (name.trim().length < 2 || !validAge(age) || !validEmail(email)) {
      setError(
        tr('Check your name, email and age (1–120).', 'ನಿಮ್ಮ ಹೆಸರು, ಇಮೇಲ್ ಮತ್ತು ವಯಸ್ಸು (1–120) ಪರಿಶೀಲಿಸಿ.'),
      );
      return;
    }
    lock.current = true;
    setBusy(true);
    try {
      // Registration explicitly allows a null email. Age nullability is unknown without the Prisma schema.
      const updated = await api<User>(endpoints.profile, {
        method: 'PATCH',
        token,
        body: {
          name: name.trim(),
          place: place.trim(),
          email: email.trim() || null,
          ...(age.trim() ? { age: Number(age) } : {}),
        },
      });
      setUser(updated);
      Alert.alert(tr('Profile updated', 'ವಿವರಗಳನ್ನು ನವೀಕರಿಸಲಾಗಿದೆ'));
      navigation.goBack();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  return (
    <Screen>
      <Heading title={tr('Edit profile', 'ವಿವರಗಳನ್ನು ಸಂಪಾದಿಸಿ')} />
      {!token ? (
        <RequireAccount />
      ) : (
        <View style={s.card}>
          <Field
            label={tr('Full name', 'ಪೂರ್ಣ ಹೆಸರು')}
            value={name}
            onChangeText={setName}
            editable={!busy}
          />
          <Field label={tr('Mobile number', 'ಮೊಬೈಲ್ ಸಂಖ್ಯೆ')} value={user?.phone || ''} editable={false} />
          <Field label={tr('Place', 'ಸ್ಥಳ')} value={place} onChangeText={setPlace} editable={!busy} />
          <Field
            label={tr('Email address', 'ಇಮೇಲ್ ವಿಳಾಸ')}
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            editable={!busy}
          />
          <Field
            label={tr('Age', 'ವಯಸ್ಸು')}
            value={age}
            onChangeText={setAge}
            keyboardType="number-pad"
            maxLength={3}
            editable={!busy}
          />
          <Text style={s.small}>
            {tr(
              'Leaving an existing age blank keeps its previous value.',
              'ಹಿಂದಿನ ವಯಸ್ಸು ಖಾಲಿ ಬಿಟ್ಟರೆ ಹಳೆಯ ಮೌಲ್ಯ ಉಳಿಯುತ್ತದೆ.',
            )}
          </Text>
          {!!error && <Notice danger text={error} />}
          <Button title={tr('Save changes', 'ಬದಲಾವಣೆಗಳನ್ನು ಉಳಿಸಿ')} loading={busy} onPress={save} />
        </View>
      )}
    </Screen>
  );
}
export function OrdersScreen() {
  const { tr, token } = useApp();
  const nav = useRootNavigation();
  const r = useDeliveryOrders(token);
  return (
    <Screen refresh={() => void r.refresh()} refreshing={r.loading && !!r.data}>
      <Heading eyebrow="LOCAL DELIVERY TEST" title={tr('My orders', 'ನನ್ನ ಆರ್ಡರ್‌ಗಳು')}
        note={tr('Simulated courier scans · Refreshes every 2 seconds', 'ಮಾದರಿ ಮಾಹಿತಿ · ಪ್ರತಿ 2 ಸೆಕೆಂಡಿಗೆ ನವೀಕರಣ')} />
      {!token ? (
        <RequireAccount />
      ) : r.error && !r.data?.length ? (
        <ErrorState error={r.error} retry={() => void r.refresh()} />
      ) : r.loading && !r.data ? (
        <Loading />
      ) : r.data?.length ? (
        r.data.map((x) => (
          <View key={String(x.id)} style={s.card}>
            <Text style={s.cardTitle}>
              {tr('Order', 'ಆರ್ಡರ್')} #{String(x.id)}
            </Text>
            <Status value={String(x.status)} />
            <Text style={s.price}>{money(x.total)}</Text>
            {!!r.error && <Notice danger text={r.error} />}
            <DeliveryTimeline order={x} />
            <Text style={s.body}>
              {String(x.paymentMethod || 'COD')} · {String(x.shippingAddress || '')}
            </Text>
            {Array.isArray(x.items) &&
              x.items.map((line, i) => (
                <Text key={i} style={s.body}>
                  {String(line.name)} × {String(line.quantity)}
                </Text>
              ))}
          </View>
        ))
      ) : (
        <Empty
          title={tr('No orders yet', 'ಇನ್ನೂ ಆರ್ಡರ್‌ಗಳಿಲ್ಲ')}
          action={tr('Browse products', 'ಉತ್ಪನ್ನಗಳನ್ನು ನೋಡಿ')}
          onPress={() => nav.navigate('Catalog', { module: 'products' })}
        />
      )}
    </Screen>
  );
}
