import { Alert } from '../components/StyledAlert';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { api, ApiError } from '../api/client';
import { endpoints } from '../api/endpoints';
import { useResource } from '../api/useResource';
import { useApp } from '../context/AppContext';
import {
  ApiRecord,
  BookingPayment,
  BookingsData,
  Id,
  PoojaBooking,
  RoomBooking,
  RootStackParamList,
} from '../types';
import { useRootNavigation } from '../navigation/useRootNavigation';
import {
  Button,
  Chip,
  Choice,
  Empty,
  ErrorState,
  Field,
  Heading,
  Loading,
  Notice,
  Picture,
  Screen,
  Section,
  Status,
  s,
} from '../components/ui';
import RequireAccount from '../components/RequireAccount';
import ActionDialog from '../components/ActionDialog';
import { CalendarField, TimeField } from '../components/DateTimeFields';
import {
  bookingTime,
  dayIso,
  errorMessage,
  formatDate,
  money,
  nameOf,
  stayNights,
  todayIndia,
} from '../utils/validation';
import { colors as c } from '../theme/colors';
import {
  bookingPaymentsEnabled,
  canUseRazorpay,
  makeBookingPayment,
  PendingVerificationError,
  retryVerification,
} from '../api/payments';

function useTemples() {
  const load = useCallback((signal: AbortSignal) => api<ApiRecord[]>(endpoints.temples, { signal }), []);
  return useResource(load);
}
function TemplePicker({
  selected,
  onSelect,
}: {
  selected?: ApiRecord;
  onSelect: (temple: ApiRecord) => void;
}) {
  const { tr } = useApp();
  const r = useTemples();
  const [search, setSearch] = useState('');
  const items = Array.isArray(r.data)
    ? r.data.filter((x) => nameOf(x).toLowerCase().includes(search.trim().toLowerCase()))
    : [];
  return (
    <View>
      <Section title={tr('Select a temple', 'ದೇವಸ್ಥಾನ ಆಯ್ಕೆಮಾಡಿ')} />
      {selected ? (
        <View style={s.card}>
          <Text style={s.cardTitle}>{nameOf(selected)}</Text>
          <Text style={s.small}>{selected.address || selected.location || ''}</Text>
        </View>
      ) : null}
      <Field
        label={tr('Find temple', 'ದೇವಸ್ಥಾನ ಹುಡುಕಿ')}
        value={search}
        onChangeText={setSearch}
        placeholder={tr('Temple name', 'ದೇವಸ್ಥಾನದ ಹೆಸರು')}
      />
      {r.loading && !r.data ? (
        <Loading />
      ) : r.error ? (
        <ErrorState error={r.error} retry={() => void r.refresh()} />
      ) : items.length ? (
        items.map((item) => (
          <Choice
            key={String(item.id)}
            title={nameOf(item)}
            subtitle={item.location || item.address || undefined}
            selected={String(selected?.id) === String(item.id)}
            onPress={() => onSelect(item)}
          />
        ))
      ) : (
        <Empty title={tr('No temples found', 'ದೇವಸ್ಥಾನಗಳು ಸಿಗಲಿಲ್ಲ')} />
      )}
    </View>
  );
}
function PanditPicker({
  templeId,
  pandit,
  onSelect,
}: {
  templeId: Id;
  pandit?: ApiRecord;
  onSelect: (p?: ApiRecord) => void;
}) {
  const { tr } = useApp();
  const load = useCallback(
    (signal: AbortSignal) => api<ApiRecord[]>(endpoints.pandits(templeId), { signal }),
    [templeId],
  );
  const r = useResource(load);
  return (
    <View>
      <Section title={tr('Choose a pandit (optional)', 'ಪಂಡಿತರನ್ನು ಆಯ್ಕೆಮಾಡಿ (ಐಚ್ಛಿಕ)')} />
      <Choice
        title={tr('Temple to assign', 'ದೇವಸ್ಥಾನ ನಿಗದಿಪಡಿಸಲಿ')}
        selected={!pandit}
        onPress={() => onSelect(undefined)}
      />
      {r.loading && !r.data ? (
        <Loading />
      ) : r.error ? (
        <ErrorState error={r.error} retry={() => void r.refresh()} />
      ) : (
        r.data?.map((p) => (
          <Choice
            key={String(p.id)}
            title={nameOf(p)}
            selected={String(pandit?.id) === String(p.id)}
            onPress={() => onSelect(p)}
          />
        ))
      )}
    </View>
  );
}
export function PoojaBookingScreen({
  route,
  navigation,
}: NativeStackScreenProps<RootStackParamList, 'PoojaBooking'>) {
  const { pooja } = route.params;
  const mapped = !!pooja.templeId && !!pooja.panditId && Array.isArray(pooja.slots);
  const slots = Array.isArray(pooja.slots)
    ? pooja.slots.filter((x): x is string => typeof x === 'string' && Date.parse(x) > Date.now())
    : [];
  const [slot, setSlot] = useState('');
  const { tr, token, user } = useApp();
  const [temple, setTemple] = useState<ApiRecord | undefined>(route.params.temple),
    [pandit, setPandit] = useState<ApiRecord>();
  const [date, setDate] = useState(todayIndia()),
    [time, setTime] = useState('09:00'),
    [devotee, setDevotee] = useState(user?.name || ''),
    [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const lock = useRef(false);
  async function submit() {
    if (lock.current) return;
    setError('');
    const scheduledAt = mapped ? slot : bookingTime(date, time);
    if (
      (!mapped && !temple) ||
      !scheduledAt ||
      Date.parse(scheduledAt) <= Date.now() ||
      !devotee.trim()
    ) {
      setError(
        tr(
          'Select a temple, enter a future date/time (IST), and enter devotee details.',
          'ದೇವಸ್ಥಾನ, ಮುಂದಿನ ದಿನಾಂಕ/ಸಮಯ (IST) ಮತ್ತು ಭಕ್ತರ ವಿವರಗಳನ್ನು ನಮೂದಿಸಿ.',
        ),
      );
      return;
    }
    if (!token) return;
    lock.current = true;
    setBusy(true);
    try {
      await api<PoojaBooking>(endpoints.poojaBookings, {
        method: 'POST',
        token,
        body: {
          templeId: Number(mapped ? pooja.templeId : temple?.id),
          poojaId: Number(pooja.id),
          ...(mapped
            ? { panditId: Number(pooja.panditId) }
            : pandit
              ? { panditId: Number(pandit.id) }
              : {}),
          scheduledAt,
          devoteeDetails: [devotee.trim(), notes.trim()].filter(Boolean).join('\n'),
        },
      });
      Alert.alert(
        tr('Booking request saved', 'ಬುಕ್ಕಿಂಗ್ ವಿನಂತಿ ಉಳಿಸಲಾಗಿದೆ'),
        tr('Check My bookings for its status.', 'ಸ್ಥಿತಿಗಾಗಿ ನನ್ನ ಬುಕ್ಕಿಂಗ್‌ಗಳನ್ನು ನೋಡಿ.'),
      );
      navigation.reset({ index: 0, routes: [{ name: 'Main', params: { screen: 'Bookings' } }] });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <Screen>
      <Heading title={tr('Book a pooja', 'ಪೂಜೆ ಬುಕ್ ಮಾಡಿ')} />
      <View style={[s.card, s.record]}>
        <Picture uri={pooja.imageUrl} icon="flame-outline" />
        <View style={{ flex: 1, gap: 6 }}>
          <Text style={s.cardTitle}>{nameOf(pooja)}</Text>
          <Text style={s.price}>{money(pooja.price)}</Text>
        </View>
      </View>
      {!token ? (
        <RequireAccount />
      ) : (
        <>
          {mapped ? (
            <Notice
              text={[pooja.templeName, pooja.panditName, pooja.materials, pooja.instructions]
                .filter(Boolean)
                .join(' · ')}
            />
          ) : (
            <>
              <TemplePicker
                selected={temple}
                onSelect={(t) => {
                  if (!busy) {
                    setTemple(t);
                    setPandit(undefined);
                  }
                }}
              />
              {temple && (
                <PanditPicker
                  key={String(temple.id)}
                  templeId={temple.id}
                  pandit={pandit}
                  onSelect={(p) => {
                    if (!busy) setPandit(p);
                  }}
                />
              )}
            </>
          )}
          <Section title={tr('Pooja details', 'ಪೂಜೆ ವಿವರಗಳು')} />
          <View style={s.card}>
            {mapped ? (
              <>
                {slots.length ? (
                  slots.map((v) => (
                    <Chip key={v} active={v === slot} onPress={() => setSlot(v)} label={formatDate(v)} />
                  ))
                ) : (
                  <Notice text={tr('No open slots', 'ಲಭ್ಯವಿರುವ ಸಮಯಗಳಿಲ್ಲ')} />
                )}
              </>
            ) : (
              <>
                <CalendarField
                  minimumDate={todayIndia()}
                  label={tr('Date (YYYY-MM-DD)', 'ದಿನಾಂಕ (YYYY-MM-DD)')}
                  value={date}
                  onChangeText={setDate}
                  editable={!busy}
                />
                <TimeField
                  label={tr('Time (24h, IST)', 'ಸಮಯ (24 ಗಂಟೆ, IST)')}
                  value={time}
                  onChangeText={setTime}
                  editable={!busy}
                />
              </>
            )}
            <Field
              label={tr('Devotee name / details', 'ಭಕ್ತರ ಹೆಸರು / ವಿವರಗಳು')}
              value={devotee}
              onChangeText={setDevotee}
              editable={!busy}
            />
            <Field
              label={tr('Additional details (optional)', 'ಹೆಚ್ಚುವರಿ ವಿವರಗಳು (ಐಚ್ಛಿಕ)')}
              value={notes}
              onChangeText={setNotes}
              multiline
              editable={!busy}
            />
          </View>
          {!!error && <Notice danger text={error} />}
          <Button
            title={tr('Submit booking request', 'ಬುಕ್ಕಿಂಗ್ ವಿನಂತಿ ಸಲ್ಲಿಸಿ')}
            onPress={submit}
            loading={busy}
          />
          <Notice
            text={tr(
              'This creates a booking request. It is not a confirmed or paid booking until the server updates its status.',
              'ಇದು ಬುಕ್ಕಿಂಗ್ ವಿನಂತಿಯನ್ನು ರಚಿಸುತ್ತದೆ. ಸರ್ವರ್ ಸ್ಥಿತಿ ನವೀಕರಿಸುವವರೆಗೆ ಇದು ದೃಢಪಟ್ಟ ಅಥವಾ ಪಾವತಿಸಿದ ಬುಕ್ಕಿಂಗ್ ಅಲ್ಲ.',
            )}
          />
        </>
      )}
    </Screen>
  );
}
export function RoomSearchScreen({
  route,
  navigation,
}: NativeStackScreenProps<RootStackParamList, 'RoomSearch'>) {
  const { tr, token } = useApp();
  const [temple, setTemple] = useState<ApiRecord | undefined>(route.params?.temple);
  const [checkIn, setCheckIn] = useState(todayIndia()),
    [checkOut, setCheckOut] = useState(''),
    [guests, setGuests] = useState('1');
  const [results, setResults] = useState<{
      rows: ApiRecord[];
      templeId: Id;
      checkIn: string;
      checkOut: string;
      guests: number;
    } | null>(null),
    [room, setRoom] = useState<ApiRecord>();
  const [searching, setSearching] = useState(false),
    [booking, setBooking] = useState(false),
    [error, setError] = useState('');
  const lock = useRef(false);
  const invalidate = () => {
    setResults(null);
    setRoom(undefined);
    setError('');
  };
  const nights = stayNights(checkIn, checkOut);
  async function search() {
    if (lock.current) return;
    setError('');
    const start = dayIso(checkIn),
      end = dayIso(checkOut),
      count = Number(guests);
    if (
      !temple ||
      !start ||
      !end ||
      checkIn < todayIndia() ||
      nights < 1 ||
      !/^\d+$/.test(guests) ||
      count < 1 ||
      count > 99
    ) {
      setError(
        tr(
          'Select a temple, valid check-in and later check-out dates, and 1–99 guests.',
          'ದೇವಸ್ಥಾನ, ಸರಿಯಾದ ಆಗಮನ ಮತ್ತು ನಂತರದ ನಿರ್ಗಮನ ದಿನಾಂಕ, ಹಾಗೂ 1–99 ಅತಿಥಿಗಳನ್ನು ನಮೂದಿಸಿ.',
        ),
      );
      return;
    }
    lock.current = true;
    setSearching(true);
    setResults(null);
    setRoom(undefined);
    try {
      const rows = await api<ApiRecord[]>(endpoints.availability(temple.id, start, end));
      setResults({ rows, templeId: temple.id, checkIn: start, checkOut: end, guests: count });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      lock.current = false;
      setSearching(false);
    }
  }
  async function submit() {
    if (lock.current || !results || !room || !token) return;
    lock.current = true;
    setBooking(true);
    setError('');
    try {
      await api<RoomBooking>(endpoints.roomBookings, {
        method: 'POST',
        token,
        body: {
          roomId: Number(room.id),
          checkIn: results.checkIn,
          checkOut: results.checkOut,
          guests: results.guests,
        },
      });
      Alert.alert(
        tr('Reservation request saved', 'ವಸತಿ ವಿನಂತಿ ಉಳಿಸಲಾಗಿದೆ'),
        tr('Check My bookings for its status.', 'ಸ್ಥಿತಿಗಾಗಿ ನನ್ನ ಬುಕ್ಕಿಂಗ್‌ಗಳನ್ನು ನೋಡಿ.'),
      );
      navigation.reset({ index: 0, routes: [{ name: 'Main', params: { screen: 'Bookings' } }] });
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        setResults(null);
        setRoom(undefined);
      }
      setError(errorMessage(e));
    } finally {
      lock.current = false;
      setBooking(false);
    }
  }
  const busy = searching || booking;
  return (
    <Screen>
      <Heading
        title={tr('Temple stays', 'ದೇವಸ್ಥಾನ ವಸತಿ')}
        note={tr('Find a room for your upcoming visit.', 'ನಿಮ್ಮ ಮುಂದಿನ ಭೇಟಿಗೆ ಕೊಠಡಿ ಹುಡುಕಿ.')}
      />
      <TemplePicker
        selected={temple}
        onSelect={(t) => {
          if (!busy) {
            setTemple(t);
            invalidate();
          }
        }}
      />
      <Section title={tr('Your stay', 'ನಿಮ್ಮ ವಸತಿ')} />
      <View style={s.card}>
        <CalendarField
          minimumDate={todayIndia()}
          label={tr('Check-in (YYYY-MM-DD)', 'ಆಗಮನ (YYYY-MM-DD)')}
          value={checkIn}
          onChangeText={(v) => {
            setCheckIn(v);
            invalidate();
          }}
          editable={!busy}
        />
        <CalendarField
          minimumDate={checkIn}
          label={tr('Check-out (YYYY-MM-DD)', 'ನಿರ್ಗಮನ (YYYY-MM-DD)')}
          value={checkOut}
          onChangeText={(v) => {
            setCheckOut(v);
            invalidate();
          }}
          editable={!busy}
        />
        <Field
          label={tr('Guests', 'ಅತಿಥಿಗಳು')}
          value={guests}
          onChangeText={(v) => {
            setGuests(v);
            invalidate();
          }}
          keyboardType="number-pad"
          maxLength={2}
          editable={!busy}
        />
        <Button
          icon="search-outline"
          title={tr('Search available rooms', 'ಲಭ್ಯ ಕೊಠಡಿ ಹುಡುಕಿ')}
          onPress={search}
          loading={searching}
          disabled={booking}
        />
      </View>
      {!!error && <Notice danger text={error} />}
      {results && (
        <>
          <Section title={tr('Available rooms', 'ಲಭ್ಯವಿರುವ ಕೊಠಡಿಗಳು')} />
          {results.rows.length ? (
            results.rows.map((r) => (
              <Choice
                key={String(r.id)}
                title={nameOf(r)}
                subtitle={[
                  r.lodge,
                  r.lodgeAddress,
                  money(r.pricePerNight) + ' / ' + tr('night', 'ರಾತ್ರಿ'),
                  r.description,
                ]
                  .filter(Boolean)
                  .join(' · ')}
                selected={String(room?.id) === String(r.id)}
                onPress={() => {
                  if (!busy) setRoom(r);
                }}
              />
            ))
          ) : (
            <Empty
              icon="bed-outline"
              title={tr('No rooms available', 'ಕೊಠಡಿಗಳು ಲಭ್ಯವಿಲ್ಲ')}
              note={tr('Try different dates or another temple.', 'ಬೇರೆ ದಿನಾಂಕ ಅಥವಾ ದೇವಸ್ಥಾನ ಪ್ರಯತ್ನಿಸಿ.')}
            />
          )}
        </>
      )}
      {room && results && (
        <View style={s.card}>
          <Text style={s.cardTitle}>{nameOf(room)}</Text>
          <Text style={[s.body, { marginTop: 6 }]}>
            {nights} {tr('night(s)', 'ರಾತ್ರಿ')} · {results.guests} {tr('guest(s)', 'ಅತಿಥಿ')}
          </Text>
          <Text style={[s.price, { marginVertical: 12 }]}>
            {tr('Estimated total', 'ಅಂದಾಜು ಒಟ್ಟು')}: {money(Number(room.pricePerNight) * nights)}
          </Text>
          {token ? (
            <Button title={tr('Request reservation', 'ವಸತಿ ವಿನಂತಿಸಿ')} onPress={submit} loading={booking} />
          ) : (
            <RequireAccount />
          )}
          <Text style={s.small}>
            {tr(
              'Availability and final price are confirmed by the server when you submit.',
              'ಸಲ್ಲಿಸಿದಾಗ ಲಭ್ಯತೆ ಮತ್ತು ಅಂತಿಮ ದರವನ್ನು ಸರ್ವರ್ ದೃಢಪಡಿಸುತ್ತದೆ.',
            )}
          </Text>
        </View>
      )}
    </Screen>
  );
}
function BookingCard({
  kind,
  row,
  onPay,
  busy,
  onCancel,
}: {
  onCancel: () => void;
  kind: 'pooja' | 'room';
  row: PoojaBooking | RoomBooking;
  onPay: (payment: BookingPayment) => void;
  busy: boolean;
}) {
  const { tr } = useApp();
  const p = kind === 'pooja' ? (row as PoojaBooking) : null,
    r = kind === 'room' ? (row as RoomBooking) : null;
  return (
    <View style={s.card}>
      <View style={[s.row, { justifyContent: 'space-between', alignItems: 'flex-start' }]}>
        <View style={{ flex: 1, gap: 5 }}>
          <Text style={s.cardTitle}>
            {p ? nameOf(p.pooja, tr('Pooja', 'ಪೂಜೆ')) : nameOf(r?.room, tr('Room', 'ಕೊಠಡಿ'))}
          </Text>
          <Text style={s.small}>{p ? nameOf(p.temple, '') : nameOf(r?.room?.temple, '')}</Text>
          {Boolean(r?.room?.lodge) && (
            <Text style={s.body}>
              {[r?.room?.lodge, r?.room?.lodgeAddress, r?.room?.ownerName].filter(Boolean).join(' · ')}
            </Text>
          )}
          <Text style={s.small}>#{row.id}</Text>
        </View>
        <Status value={row.status} />
      </View>
      <View style={s.divider} />
      <Text style={s.body}>
        {p
          ? formatDate(p.scheduledAt)
          : formatDate(r?.checkIn, true) + ' – ' + formatDate(r?.checkOut, true)}
      </Text>
      {p?.pandit && <Text style={s.body}>{tr('Pandit: ', 'ಪಂಡಿತರು: ') + nameOf(p.pandit)}</Text>}
      {r && (
        <Text style={s.body}>
          {r.guests} {tr('guest(s)', 'ಅತಿಥಿ')}
        </Text>
      )}
      <Text style={[s.price, { marginTop: 10 }]}>{money(row.amount)}</Text>
      {!!p?.devoteeDetails && <Text style={s.body}>{String(p.devoteeDetails)}</Text>}
      {row.status === 'PENDING' && (
        <Button
          outline
          disabled={busy}
          title={tr('Cancel booking', 'ಬುಕ್ಕಿಂಗ್ ರದ್ದು ಮಾಡಿ')}
          onPress={onCancel}
        />
      )}
      {row.status === 'PENDING' && bookingPaymentsEnabled() && Number(row.amount) > 0 && (
        <Button
          disabled={busy}
          title={tr('Pay for booking', 'ಬುಕ್ಕಿಂಗ್‌ಗೆ ಪಾವತಿಸಿ')}
          onPress={() => onPay({ kind, id: row.id, amount: row.amount })}
          icon="card-outline"
        />
      )}
    </View>
  );
}
export function BookingsScreen() {
  const nav = useRootNavigation();
  const { tr, token, user } = useApp();
  const [filter, setFilter] = useState<'all' | 'pooja' | 'room'>('all');
  const [paymentBusy, setPaymentBusy] = useState(false),
    [payError, setPayError] = useState(''),
    [pending, setPending] = useState<PendingVerificationError | null>(null);
  const payLock = useRef(false);
  const [cancelTarget, setCancelTarget] = useState<{ kind: 'pooja' | 'room'; id: Id } | null>(null);
  const [successMessage, setSuccessMessage] = useState('');
  const load = useCallback(
    (signal: AbortSignal) =>
      token
        ? api<BookingsData>(endpoints.myBookings, { token, signal })
        : Promise.resolve({ poojas: [], rooms: [] }),
    [token],
  );
  const r = useResource(load);
  const refresh = r.refresh;
  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );
  useEffect(() => {
    setPending(null);
    setPayError('');
  }, [token]);
  function cancel(kind: 'pooja' | 'room', id: Id) {
    setCancelTarget({ kind, id });
  }
  async function confirmCancel() {
    if (!cancelTarget || payLock.current || !token) return;
    payLock.current = true;
    setPaymentBusy(true);
    setPayError('');
    try {
      await api('/bookings/' + cancelTarget.kind + '/' + cancelTarget.id + '/cancel', {
        method: 'PATCH',
        token,
      });
      setCancelTarget(null);
      setSuccessMessage(tr('Booking cancelled successfully.', 'ಬುಕ್ಕಿಂಗ್ ರದ್ದಾಗಿದೆ.'));
      await refresh();
    } catch (e) {
      setCancelTarget(null);
      setPayError(errorMessage(e));
    } finally {
      payLock.current = false;
      setPaymentBusy(false);
    }
  }
  async function pay(payment: BookingPayment) {
    if (payLock.current || !token || !user) return;
    payLock.current = true;
    setPaymentBusy(true);
    setPayError('');
    try {
      if (!canUseRazorpay())
        throw new Error(
          tr(
            'Online payment requires a native app build, not Expo Go.',
            'ಆನ್‌ಲೈನ್ ಪಾವತಿಗೆ ನೇಟಿವ್ ಆ್ಯಪ್ ಬಿಲ್ಡ್ ಅಗತ್ಯವಿದೆ.',
          ),
        );
      await makeBookingPayment(payment, token, user);
      setSuccessMessage(
        tr('Payment verified and booking confirmed.', 'ಪಾವತಿ ಪರಿಶೀಲಿಸಲಾಗಿದೆ ಮತ್ತು ಬುಕ್ಕಿಂಗ್ ದೃಢಪಟ್ಟಿದೆ.'),
      );
      await refresh();
    } catch (e) {
      if (e instanceof PendingVerificationError) setPending(e);
      setPayError(errorMessage(e));
      await refresh();
    } finally {
      payLock.current = false;
      setPaymentBusy(false);
    }
  }
  async function verify() {
    if (!pending || payLock.current || !token) return;
    payLock.current = true;
    setPaymentBusy(true);
    setPayError('');
    try {
      await retryVerification(pending, token);
      setPending(null);
      setSuccessMessage(tr('Payment verified successfully.', 'ಪಾವತಿ ಯಶಸ್ವಿಯಾಗಿ ಪರಿಶೀಲಿಸಲಾಗಿದೆ.'));
      await refresh();
    } catch (e) {
      setPayError(errorMessage(e));
    } finally {
      payLock.current = false;
      setPaymentBusy(false);
    }
  }
  const rows = [
    ...(filter === 'room' ? [] : (r.data?.poojas || []).map((row) => ({ kind: 'pooja' as const, row }))),
    ...(filter === 'pooja' ? [] : (r.data?.rooms || []).map((row) => ({ kind: 'room' as const, row }))),
  ];
  return (
    <Screen
      refresh={token ? () => void refresh() : undefined}
      refreshing={r.loading && !!r.data && !!token}
    >
      <ActionDialog
        visible={!!cancelTarget}
        title={tr('Cancel this booking?', 'ಬುಕ್ಕಿಂಗ್ ರದ್ದು ಮಾಡಬೇಕೇ?')}
        message={
          cancelTarget
            ? `#${cancelTarget.id} — ${tr('This action cannot be undone.', 'ಈ ಕ್ರಿಯೆಯನ್ನು ಹಿಂತಿರುಗಿಸಲಾಗುವುದಿಲ್ಲ.')}`
            : ''
        }
        confirmText={tr('Cancel booking', 'ಬುಕ್ಕಿಂಗ್ ರದ್ದು ಮಾಡಿ')}
        cancelText={tr('Keep booking', 'ಬುಕ್ಕಿಂಗ್ ಉಳಿಸಿ')}
        destructive
        busy={paymentBusy}
        onClose={() => setCancelTarget(null)}
        onConfirm={() => void confirmCancel()}
      />
      <ActionDialog
        visible={!!successMessage}
        title={tr('Success', 'ಯಶಸ್ವಿಯಾಗಿದೆ')}
        message={successMessage}
        confirmText={tr('Done', 'ಮುಗಿದಿದೆ')}
        cancelText={tr('Close', 'ಮುಚ್ಚಿ')}
        onClose={() => setSuccessMessage('')}
        onConfirm={() => setSuccessMessage('')}
      />
      <Heading
        title={tr('My bookings', 'ನನ್ನ ಬುಕ್ಕಿಂಗ್‌ಗಳು')}
        note={tr('Track your appointments, bookings and orders.', 'ನಿಮ್ಮ ಪೂಜೆ ಮತ್ತು ವಸತಿ ವಿನಂತಿಗಳನ್ನು ನಿರ್ವಹಿಸಿ.')}
      />
      {!token ? (
        <RequireAccount />
      ) : (
        <>
          <Button
            icon="chatbubbles-outline"
            title={tr('My consultations', 'ನನ್ನ ಸಮಾಲೋಚನೆಗಳು')}
            onPress={() => nav.navigate('Consultations')}
          />
          <Button
            outline
            title={tr('My service requests', 'ನನ್ನ ಸೇವಾ ವಿನಂತಿಗಳು')}
            onPress={() => nav.navigate('ServiceRequests')}
          />
          <Button
            outline
            title={tr('My orders', 'ನನ್ನ ಆರ್ಡರ್‌ಗಳು')}
            onPress={() => nav.navigate('Orders')}
          />
          <Section title={tr('Poojas and rooms', 'ಪೂಜೆ ಮತ್ತು ಕೊಠಡಿ')} />
          <View style={[s.row, { flexWrap: 'wrap', marginBottom: 15 }]}>
            {(['all', 'pooja', 'room'] as const).map((key) => (
              <Chip
                key={key}
                label={
                  key === 'all'
                    ? tr('All', 'ಎಲ್ಲ')
                    : key === 'pooja'
                      ? tr('Poojas', 'ಪೂಜೆಗಳು')
                      : tr('Stays', 'ವಸತಿ')
                }
                active={filter === key}
                onPress={() => setFilter(key)}
              />
            ))}
          </View>
          {!bookingPaymentsEnabled() && (
            <Notice
              text={tr(
                'Online payment is not enabled in this build. Check the server status of your booking below.',
                'ಈ ಬಿಲ್ಡ್‌ನಲ್ಲಿ ಆನ್‌ಲೈನ್ ಪಾವತಿ ಸಕ್ರಿಯವಾಗಿಲ್ಲ. ಕೆಳಗೆ ಬುಕ್ಕಿಂಗ್ ಸ್ಥಿತಿ ನೋಡಿ.',
              )}
            />
          )}
          {!!payError && <Notice danger text={payError} />}
          {pending && (
            <Button
              title={tr(
                'Retry payment verification (do not pay again)',
                'ಪಾವತಿ ಪರಿಶೀಲನೆ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ (ಮತ್ತೆ ಪಾವತಿಸಬೇಡಿ)',
              )}
              outline
              loading={paymentBusy}
              onPress={verify}
            />
          )}
          {r.loading && !r.data ? (
            <Loading />
          ) : r.error ? (
            <ErrorState error={r.error} retry={() => void refresh()} />
          ) : rows.length ? (
            rows.map(({ kind, row }) => (
              <BookingCard
                key={kind + '-' + row.id}
                kind={kind}
                row={row}
                onCancel={() => cancel(kind, row.id)}
                onPay={pay}
                busy={paymentBusy || !!pending}
              />
            ))
          ) : (
            <Empty icon="calendar-outline" title={tr('No bookings yet', 'ಇನ್ನೂ ಬುಕ್ಕಿಂಗ್‌ಗಳಿಲ್ಲ')} />
          )}
        </>
      )}
    </Screen>
  );
}
