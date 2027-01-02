import {
  makeBookingPayment,
  PendingVerificationError,
  retryVerification,
  canUseRazorpay,
} from '../api/payments';
import { Alert } from '../components/StyledAlert';
import ConsultationBooking, { Reschedule } from './ConsultationBooking';
import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { api } from '../api/client';
import { useResource } from '../api/useResource';
import { useApp } from '../context/AppContext';
import { useRootNavigation } from '../navigation/useRootNavigation';
import { ApiRecord, Id, RootStackParamList } from '../types';
import {
  Button,
  Chip,
  Empty,
  ErrorState,
  Field,
  Heading,
  Loading,
  Notice,
  RecordCard,
  Screen,
  Section,
  Status,
  s,
} from '../components/ui';
import RequireAccount from '../components/RequireAccount';
import { bookingTime, errorMessage, formatDate, nameOf } from '../utils/validation';
type Consultation = {
  id: Id;
  astrologerId: Id;
  birthDate?: string;
  birthTime?: string;
  birthPlace?: string;
  customerName: string;
  astrologerName: string;
  topic: string;
  question: string;
  status: string;
  scheduledAt?: string;
};
type Message = { id: Id; body: string; senderRole: string; createdAt: string };
type LinkRecord = ApiRecord & { kind: string; url: string; titleKn?: string };
function useList<T>(path: string, privateList = false) {
  const { token } = useApp();
  const load = useCallback(
    (signal: AbortSignal) =>
      privateList && !token
        ? Promise.resolve([] as T[])
        : api<T[]>(path, { signal, token: privateList ? token : undefined }),
    [path, privateList, token],
  );
  return useResource(load);
}
function ListState({
  r,
  children,
  empty,
}: {
  r: { loading: boolean; error: string; data: unknown[] | null; refresh: () => Promise<void> };
  children: React.ReactNode;
  empty?: string;
}) {
  const { tr } = useApp();
  return (
    <>
      {r.error ? (
        <ErrorState error={r.error} retry={() => void r.refresh()} />
      ) : r.loading && !r.data ? (
        <Loading />
      ) : !r.data?.length ? (
        <Empty title={empty || tr('Nothing available yet', 'ಇನ್ನೂ ಲಭ್ಯವಿಲ್ಲ')} />
      ) : (
        children
      )}
    </>
  );
}
function useAction() {
  const lock = useRef(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const run = async (fn: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return { busy, error, run };
}
export function LinkList({ kind }: { kind: string }) {
  const { tr, lang } = useApp();
  const list = useList<LinkRecord>('/links?kind=' + encodeURIComponent(kind));
  return (
    <ListState r={list}>
      {list.data?.map((l) => (
        <View key={String(l.id)} style={s.card}>
          <Text style={s.cardTitle}>{(lang === 'kn' && l.titleKn) || l.title || nameOf(l)}</Text>
          {!!l.description && <Text style={s.body}>{l.description}</Text>}
          <Button
            outline
            title={tr('Open link', 'ಲಿಂಕ್ ತೆರೆಯಿರಿ')}
            icon="open-outline"
            onPress={() => {
              if (/^https:\/\//i.test(l.url))
                void Linking.openURL(l.url).catch(() =>
                  Alert.alert(tr('Cannot open link', 'ಲಿಂಕ್ ತೆರೆಯಲಾಗಲಿಲ್ಲ')),
                );
            }}
          />
        </View>
      ))}
    </ListState>
  );
}
export function AstrologyScreen() {
  const { tr, lang } = useApp();
  const nav = useRootNavigation();
  const list = useList<ApiRecord>('/astrologers');
  const [search, setSearch] = useState(''),
    [availableOnly, setAvailableOnly] = useState(false);
  useFocusEffect(
    useCallback(() => {
      void list.refresh();
    }, [list.refresh]),
  );
  const rows =
    list.data?.filter(
      (a) =>
        (!availableOnly || a.available) &&
        [nameOf(a), a.nameKn, a.specialization, a.languages]
          .join(' ')
          .toLowerCase()
          .includes(search.trim().toLowerCase()),
    ) || [];
  return (
    <Screen refresh={() => void list.refresh()} refreshing={list.loading && !!list.data}>
      <Heading
        title={tr('Find an astrologer', 'ಜ್ಯೋತಿಷಿಯನ್ನು ಹುಡುಕಿ')}
        note={tr('Choose a time or request a private chat.', 'ಸಮಯ ಆರಿಸಿ ಅಥವಾ ಖಾಸಗಿ ಚಾಟ್ ವಿನಂತಿಸಿ.')}
      />
      <Button
        outline
        title={tr('My consultations', 'ನನ್ನ ಸಮಾಲೋಚನೆಗಳು')}
        onPress={() => nav.navigate('Consultations')}
      />
      <Field
        label={tr('Name, language or specialty', 'ಹೆಸರು, ಭಾಷೆ ಅಥವಾ ವಿಶೇಷತೆ')}
        value={search}
        onChangeText={setSearch}
      />
      <View style={[s.row, { gap: 8, marginBottom: 14, flexWrap: 'wrap' }]}>
        <Chip
          label={tr('All', 'ಎಲ್ಲಾ')}
          active={!availableOnly}
          onPress={() => setAvailableOnly(false)}
        />
        <Chip
          label={tr('Accepting bookings', 'ಬುಕ್ಕಿಂಗ್ ಲಭ್ಯ')}
          active={availableOnly}
          onPress={() => setAvailableOnly(true)}
        />
      </View>
      {list.error ? (
        <ErrorState error={list.error} retry={() => void list.refresh()} />
      ) : list.loading && !list.data ? (
        <Loading />
      ) : !rows.length ? (
        <Empty title={tr('No matching astrologers', 'ಹೊಂದುವ ಜ್ಯೋತಿಷಿಗಳಿಲ್ಲ')} />
      ) : (
        rows.map((a) => (
          <RecordCard
            key={String(a.id)}
            item={lang === 'kn' && a.nameKn ? { ...a, name: String(a.nameKn) } : a}
            icon="person-circle-outline"
            subtitle={[
              a.available ? tr('Available', 'ಲಭ್ಯ') : tr('Offline', 'ಲಭ್ಯವಿಲ್ಲ'),
              a.specialization,
              a.languages,
            ]
              .filter(Boolean)
              .join(' · ')}
            onPress={() => nav.navigate('Consultation', { astrologer: a })}
          />
        ))
      )}
    </Screen>
  );
}
export function ConsultationsScreen() {
  const { tr, token } = useApp();
  const nav = useRootNavigation();
  const r = useList<Consultation>('/consultations/my', true);
  useFocusEffect(
    useCallback(() => {
      void r.refresh();
    }, [r.refresh]),
  );
  return (
    <Screen refresh={() => void r.refresh()} refreshing={r.loading && !!r.data}>
      <Heading title={tr('My consultations', 'ನನ್ನ ಸಮಾಲೋಚನೆಗಳು')} />
      {!token ? (
        <RequireAccount />
      ) : (
        <ListState r={r}>
          {r.data?.map((x) => (
            <View key={String(x.id)} style={s.card}>
              <Text style={s.cardTitle}>
                {x.astrologerName} · {x.topic}
              </Text>
              <Text style={s.body}>
                #{x.id} ·{' '}
                {x.scheduledAt ? formatDate(x.scheduledAt) + ' IST' : tr('Chat request', 'ಚಾಟ್ ವಿನಂತಿ')}
              </Text>
              <Status value={x.status} />
              <Button
                outline
                title={tr('Open consultation', 'ಸಮಾಲೋಚನೆ ತೆರೆಯಿರಿ')}
                onPress={() => nav.navigate('Consultation', { id: x.id })}
              />
            </View>
          ))}
        </ListState>
      )}
    </Screen>
  );
}
export function ConsultationScreen({
  route,
  navigation,
}: NativeStackScreenProps<RootStackParamList, 'Consultation'>) {
  const { tr, token } = useApp();
  const { astrologer, id } = route.params;
  const a = useAction();
  const [message, setMessage] = useState('');
  const load = useCallback(
    (signal: AbortSignal) =>
      id && token ? api<Consultation>('/consultations/' + id, { token, signal }) : Promise.resolve(null),
    [id, token],
  );
  const r = useResource(load);
  const loadMessages = useCallback(
    (signal: AbortSignal) =>
      id && token
        ? api<Message[]>('/consultations/' + id + '/messages', { token, signal })
        : Promise.resolve([]),
    [id, token],
  );
  const msgs = useResource(loadMessages);
  useEffect(() => {
    if (!id || !token) return;
    const timer = setInterval(() => {
      void r.refresh();
      void msgs.refresh();
    }, 10000);
    return () => clearInterval(timer);
  }, [id, token, r.refresh, msgs.refresh]);
  if (!id && astrologer)
    return (
      <ConsultationBooking
        astro={astrologer}
        booked={(newId) => navigation.replace('Consultation', { id: newId })}
      />
    );
  const c = r.data;
  return (
    <Screen
      refresh={() => {
        void r.refresh();
        void msgs.refresh();
      }}
      refreshing={r.loading && !!r.data}
    >
      <Heading title={tr('Consultation', 'ಸಮಾಲೋಚನೆ')} />
      {!token ? (
        <RequireAccount />
      ) : r.error ? (
        <ErrorState error={r.error} retry={() => void r.refresh()} />
      ) : !c ? (
        <Loading />
      ) : (
        <>
          <View style={s.card}>
            <Text style={s.cardTitle}>
              {c.astrologerName} · {c.topic}
            </Text>
            <Text style={s.small}>
              #{c.id} ·{' '}
              {c.scheduledAt ? formatDate(c.scheduledAt) + ' IST' : tr('Chat request', 'ಚಾಟ್ ವಿನಂತಿ')}
            </Text>
            <Text style={s.body}>{c.question}</Text>
            <Text style={s.small}>
              {[c.birthDate, c.birthTime, c.birthPlace].filter(Boolean).join(' · ')}
            </Text>
            <Status value={c.status} />
            {c.status === 'PENDING' && (
              <>
                <Notice
                  text={tr(
                    'Request saved. You can return here from My bookings to see the astrologer’s response.',
                    'ವಿನಂತಿ ಉಳಿಸಲಾಗಿದೆ. ನನ್ನ ಬುಕ್ಕಿಂಗ್‌ಗಳಲ್ಲಿ ಉತ್ತರ ನೋಡಿ.',
                  )}
                />
                {(!c.scheduledAt || Date.parse(c.scheduledAt) > Date.now()) && (
                  <Reschedule id={c.id} astrologerId={c.astrologerId} refresh={r.refresh} />
                )}
              </>
            )}
            {['PENDING', 'CONFIRMED'].includes(c.status) && (
              <Button
                outline
                loading={a.busy}
                title={tr('Cancel request', 'ವಿನಂತಿ ರದ್ದುಮಾಡಿ')}
                onPress={() =>
                  Alert.alert(tr('Cancel consultation?', 'ಸಮಾಲೋಚನೆ ರದ್ದುಮಾಡಬೇಕೇ?'), undefined, [
                    { text: tr('Keep', 'ಉಳಿಸಿ') },
                    {
                      text: tr('Cancel', 'ರದ್ದು'),
                      style: 'destructive',
                      onPress: () =>
                        void a.run(async () => {
                          await api('/consultations/' + id + '/status', {
                            method: 'PATCH',
                            token,
                            body: { status: 'CANCELLED' },
                          });
                          await r.refresh();
                        }),
                    },
                  ])
                }
              />
            )}
          </View>
          <Section title={tr('Messages', 'ಸಂದೇಶಗಳು')} />
          {msgs.error ? (
            <ErrorState error={msgs.error} retry={() => void msgs.refresh()} />
          ) : (
            msgs.data?.map((m) => (
              <View key={String(m.id)} style={s.card}>
                <Text style={s.small}>
                  {m.senderRole === 'CUSTOMER' ? tr('You', 'ನೀವು') : c.astrologerName} ·{' '}
                  {formatDate(m.createdAt)}
                </Text>
                <Text style={s.cardTitle}>{m.body}</Text>
              </View>
            ))
          )}
          {c.status === 'CONFIRMED' ? (
            <>
              <Field
                label={tr('Message', 'ಸಂದೇಶ')}
                value={message}
                onChangeText={setMessage}
                multiline
              />
              <Button
                disabled={!message.trim()}
                title={tr('Send message', 'ಸಂದೇಶ ಕಳುಹಿಸಿ')}
                loading={a.busy}
                onPress={() =>
                  void a.run(async () => {
                    await api('/consultations/' + id + '/messages', {
                      method: 'POST',
                      token,
                      body: { body: message },
                    });
                    setMessage('');
                    await msgs.refresh();
                  })
                }
              />
            </>
          ) : c.status !== 'PENDING' ? (
            <Notice text={tr('This conversation is closed.', 'ಈ ಸಂಭಾಷಣೆ ಮುಗಿದಿದೆ.')} />
          ) : (
            <Notice
              text={tr(
                'Messaging is available after the astrologer confirms your request.',
                'ಜ್ಯೋತಿಷಿ ದೃಢೀಕರಿಸಿದ ನಂತರ ಸಂದೇಶ ಕಳುಹಿಸಬಹುದು.',
              )}
            />
          )}
        </>
      )}
      {!!a.error && <Notice danger text={a.error} />}
    </Screen>
  );
}
export function PoojaProgramsScreen() {
  const { tr } = useApp();
  const nav = useRootNavigation();
  const r = useList<ApiRecord>('/purohits');
  return (
    <Screen>
      <Heading title={tr('Pooja programmes', 'ಪೂಜಾ ಕಾರ್ಯಕ್ರಮಗಳು')} />
      {[
        ['Gruhapravesha', 'ಗೃಹಪ್ರವೇಶ'],
        ['Marriage', 'ಮದುವೆ'],
        ['Satyanarayana pooja', 'ಸತ್ಯನಾರಾಯಣ ಪೂಜೆ'],
        ['Other pooja', 'ಇತರ ಪೂಜೆ'],
      ].map(([en, kn]) => (
        <Button
          key={en}
          outline
          title={tr(en, kn)}
          onPress={() => nav.navigate('ServiceRequest', { kind: 'POOJA', title: tr(en, kn) })}
        />
      ))}
      <Button
        title={tr('Temple pooja booking', 'ದೇವಾಲಯ ಪೂಜೆ ಬುಕ್ಕಿಂಗ್')}
        onPress={() => nav.navigate('Catalog', { module: 'poojas' })}
      />
      <Section title={tr('Purohit profiles', 'ಪುರೋಹಿತರ ವಿವರಗಳು')} />
      <ListState r={r}>
        {r.data?.map((p) => (
          <RecordCard
            key={String(p.id)}
            item={p}
            icon="person-outline"
            subtitle={String(p.specialization || '')}
            onPress={() => nav.navigate('ServiceRequest', { kind: 'POOJA', pandit: p })}
          />
        ))}
      </ListState>
    </Screen>
  );
}
export function ServiceRequestScreen({
  route,
  navigation,
}: NativeStackScreenProps<RootStackParamList, 'ServiceRequest'>) {
  const { tr, token } = useApp();
  const { kind, pandit, title: initial, courseId, templeId, batches = [] } = route.params;
  const [batch, setBatch] = useState(batches[0]?.name);
  const [title, setTitle] = useState(initial || ''),
    [place, setPlace] = useState(''),
    [details, setDetails] = useState(''),
    [when, setWhen] = useState('');
  const a = useAction();
  const [selected, setSelected] = useState<ApiRecord | null>(pandit || null);
  const purohitLoad = useCallback(
    (signal: AbortSignal) =>
      kind === 'POOJA' ? api<ApiRecord[]>('/purohits', { signal }) : Promise.resolve([]),
    [kind],
  );
  const purohits = useResource(purohitLoad);
  const [provider, setProvider] = useState<ApiRecord | null>(null);
  const specialistKind = kind === 'COMMUNITY_EVENT' ? 'EVENT' : kind;
  const specialists = useResource(
    useCallback(
      (signal: AbortSignal) =>
        ['EVENT', 'VASTU'].includes(specialistKind)
          ? api<ApiRecord[]>('/service-providers/' + specialistKind, { signal })
          : Promise.resolve([]),
      [specialistKind],
    ),
  );
  return (
    <Screen>
      <Heading
        title={
          kind === 'POOJA'
            ? tr('Pooja request', 'ಪೂಜೆ ವಿನಂತಿ')
            : kind === 'EVENT'
              ? tr('Event arrangements', 'ಈವೆಂಟ್ ವ್ಯವಸ್ಥೆ')
              : kind === 'VASTU'
                ? tr('Vastu consultation', 'ವಾಸ್ತು ಸಮಾಲೋಚನೆ')
                : kind === 'COURSE'
                  ? tr('Join a course', 'ಕೋರ್ಸ್ ಸೇರಿ')
                  : tr('Request details', 'ವಿನಂತಿ ವಿವರಗಳು')
        }
      />
      {['EVENT', 'VASTU'].includes(specialistKind) && (
        <View style={s.card}>
          <Text style={s.cardTitle}>{tr('Choose a provider', 'ಸೇವಾದಾರರನ್ನು ಆಯ್ಕೆಮಾಡಿ')}</Text>
          <Chip
            label={tr('Let the office assign', 'ತಂಡಕ್ಕೆ ನಿಯೋಜಿಸಲು ಬಿಡಿ')}
            active={!provider}
            onPress={() => setProvider(null)}
          />
          {specialists.error && (
            <ErrorState error={specialists.error} retry={() => void specialists.refresh()} />
          )}
          {specialists.data?.map((p) => (
            <Chip
              key={String(p.id)}
              label={nameOf(p) + ' · ' + String(p.city)}
              active={provider?.id === p.id}
              onPress={() => setProvider(p)}
            />
          ))}
          {provider && (
            <Text style={s.body}>
              {[
                provider.expertise,
                provider.languages,
                String(provider.experience) + ' ' + tr('years', 'ವರ್ಷಗಳು'),
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          )}
        </View>
      )}
      {kind === 'POOJA' && (
        <View style={s.card}>
          <Text style={s.cardTitle}>
            {tr('Choose a purohit (optional)', 'ಪುರೋಹಿತರನ್ನು ಆಯ್ಕೆಮಾಡಿ (ಐಚ್ಛಿಕ)')}
          </Text>
          <Chip
            label={tr('Let team assign', 'ತಂಡಕ್ಕೆ ನಿಯೋಜಿಸಲು ಬಿಡಿ')}
            active={!selected}
            onPress={() => setSelected(null)}
          />
          {purohits.error ? (
            <ErrorState error={purohits.error} retry={() => void purohits.refresh()} />
          ) : (
            purohits.data?.map((p) => (
              <Chip
                key={String(p.id)}
                label={nameOf(p)}
                active={selected?.id === p.id}
                onPress={() => setSelected(p)}
              />
            ))
          )}
          {!!selected && (
            <Text style={s.body}>{String(selected.bio || selected.specialization || '')}</Text>
          )}
        </View>
      )}
      {!token ? (
        <RequireAccount />
      ) : (
        <View style={s.card}>
          <Field
            label={tr('Service / programme', 'ಸೇವೆ / ಕಾರ್ಯಕ್ರಮ')}
            value={title}
            onChangeText={setTitle}
          />
          {batches.map((b) => (
            <Chip
              key={b.name}
              label={b.name + ' · ' + b.schedule + ' · ' + b.capacity + ' ' + tr('seats', 'ಸ್ಥಾನಗಳು')}
              active={batch === b.name}
              onPress={() => setBatch(b.name)}
            />
          ))}
          <Field label={tr('Location', 'ಸ್ಥಳ')} value={place} onChangeText={setPlace} />
          <Field
            label={tr('Preferred date/time (optional, YYYY-MM-DD HH:MM)', 'ದಿನಾಂಕ / ಸಮಯ (ಐಚ್ಛಿಕ)')}
            value={when}
            onChangeText={setWhen}
          />
          <Field
            label={tr('Requirements', 'ಅವಶ್ಯಕತೆಗಳು')}
            value={details}
            onChangeText={setDetails}
            multiline
          />
          <Notice
            text={tr(
              'The Sri G Vedic team will review your request. This is not a confirmed booking.',
              'ಶ್ರೀ ಜಿ ವೇದಿಕ್ ತಂಡ ವಿನಂತಿಯನ್ನು ಪರಿಶೀಲಿಸುತ್ತದೆ. ಇದು ದೃಢೀಕೃತ ಬುಕ್ಕಿಂಗ್ ಅಲ್ಲ.',
            )}
          />
          {!!a.error && <Notice danger text={a.error} />}
          <Button
            title={tr('Submit request', 'ವಿನಂತಿ ಸಲ್ಲಿಸಿ')}
            disabled={!title.trim() || !place.trim() || !details.trim()}
            loading={a.busy}
            onPress={() =>
              void a.run(async () => {
                const parts = when.trim().split(/\s+/);
                const scheduledAt = when.trim() ? bookingTime(parts[0], parts[1] || '') : null;
                if (when.trim() && !scheduledAt)
                  throw Error(tr('Enter a valid date and time in IST.', 'ಸರಿಯಾದ ದಿನಾಂಕ ಮತ್ತು ಸಮಯ ನಮೂದಿಸಿ.'));
                await api('/service-requests', {
                  method: 'POST',
                  token,
                  body: {
                    kind,
                    title,
                    place,
                    details,
                    courseId,
                    providerId: provider?.id,
                    templeId,
                    batch,
                    panditId: selected?.id || null,
                    scheduledAt,
                  },
                });
                navigation.replace('ServiceRequests');
              })
            }
          />
        </View>
      )}
      <Button
        outline
        title={tr('My service requests', 'ನನ್ನ ಸೇವಾ ವಿನಂತಿಗಳು')}
        onPress={() => navigation.navigate('ServiceRequests')}
      />
    </Screen>
  );
}
export function ServiceRequestsScreen() {
  const { tr, token, user } = useApp();
  const [pending, setPending] = useState<Record<string, PendingVerificationError>>({});
  const paying = useRef(false);
  const r = useList<ApiRecord>('/service-requests/my', true);
  const a = useAction();
  return (
    <Screen refresh={() => void r.refresh()} refreshing={r.loading && !!r.data}>
      <Heading title={tr('My service requests', 'ನನ್ನ ಸೇವಾ ವಿನಂತಿಗಳು')} />
      {!token ? (
        <RequireAccount />
      ) : (
        <ListState r={r}>
          {r.data?.map((x) => (
            <View key={String(x.id)} style={s.card}>
              <Text style={s.cardTitle}>{nameOf(x)}</Text>
              <Text style={s.body}>
                {String(x.kind)} · {String(x.place)}
              </Text>
              <Text style={s.body}>{String(x.details || '')}</Text>
              <Text style={s.small}>
                #{x.id} ·{' '}
                {[x.panditName, x.scheduledAt ? formatDate(x.scheduledAt) + ' IST' : '']
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
              {Boolean(x.partner) && (
                <Text style={s.body}>
                  {tr('Provider', 'ಸೇವಾದಾರರು')} · {String(x.partner)}
                </Text>
              )}
              {Boolean(x.batch) && (
                <Text style={s.body}>
                  {[x.batch, x.schedule, x.mode].filter(Boolean).map(String).join(' · ')}
                </Text>
              )}
              {Boolean(x.syllabus) && <Text style={s.small}>{String(x.syllabus)}</Text>}
              {Boolean(x.update) && <Text style={s.body}>{String(x.update)}</Text>}
              <Status
                value={String(
                  x.workState === 'AWAITING_PAYMENT'
                    ? 'AWAITING PAYMENT'
                    : x.workState === 'DECLINED'
                      ? 'OFFICE REVIEW'
                      : x.status,
                )}
              />
              {x.fee != null && (
                <Text style={s.cardTitle}>
                  {Number(x.fee) > 0 ? '₹' + String(x.fee) : tr('Free', 'ಉಚಿತ')}{' '}
                  {x.paymentStatus ? ' · ' + String(x.paymentStatus) : ''}
                </Text>
              )}
              {Boolean(x.paymentId) && (
                <Text style={s.small}>
                  {tr('Payment reference', 'ಪಾವತಿ ಉಲ್ಲೇಖ')} #{String(x.paymentId)}
                </Text>
              )}
              {x.paymentStatus === 'AUTHORIZED' && (
                <Text style={s.body}>
                  {tr(
                    'Payment is awaiting capture. Refresh to check the status. Do not pay again.',
                    'ಪಾವತಿ ದೃಢೀಕರಣ ಬಾಕಿ ಇದೆ. ಸ್ಥಿತಿ ಪರಿಶೀಲಿಸಲು ರಿಫ್ರೆಶ್ ಮಾಡಿ. ಮತ್ತೆ ಪಾವತಿಸಬೇಡಿ.',
                  )}
                </Text>
              )}
              {x.workState === 'AWAITING_PAYMENT' &&
                (!!x.canPay || !!pending[String(x.id)]) &&
                user &&
                token && (
                  <Button
                    disabled={a.busy}
                    title={
                      pending[String(x.id)]
                        ? tr('Retry verification', 'ಮತ್ತೆ ಪರಿಶೀಲಿಸಿ')
                        : tr('Pay now', 'ಈಗ ಪಾವತಿಸಿ') + ' ₹' + String(x.fee)
                    }
                    onPress={() =>
                      void a.run(async () => {
                        if (paying.current) return;
                        paying.current = true;
                        try {
                          const saved = pending[String(x.id)];
                          if (saved) await retryVerification(saved, token);
                          else {
                            if (!canUseRazorpay())
                              throw Error(
                                tr('Open the payment-enabled native app.', 'ಪಾವತಿ ಸಕ್ರಿಯಗೊಂಡ ಆ್ಯಪ್ ತೆರೆಯಿರಿ.'),
                              );
                            await makeBookingPayment(
                              { kind: 'service', id: String(x.id), amount: Number(x.fee) },
                              token,
                              user,
                            );
                          }
                          await r.refresh();
                        } catch (e) {
                          if (e instanceof PendingVerificationError)
                            setPending((prev) => ({ ...prev, [String(x.id)]: e }));
                          await r.refresh();
                          throw e;
                        } finally {
                          paying.current = false;
                        }
                      })
                    }
                  />
                )}
              {x.status === 'PENDING' && !x.paymentStatus && (
                <Button
                  outline
                  title={tr('Cancel request', 'ವಿನಂತಿ ರದ್ದುಮಾಡಿ')}
                  disabled={a.busy}
                  onPress={() =>
                    Alert.alert(tr('Cancel request?', 'ವಿನಂತಿ ರದ್ದುಮಾಡಬೇಕೇ?'), nameOf(x), [
                      { text: tr('Keep', 'ಉಳಿಸಿ') },
                      {
                        text: tr('Cancel', 'ರದ್ದು'),
                        style: 'destructive',
                        onPress: () =>
                          void a.run(async () => {
                            await api('/service-requests/' + x.id + '/cancel', {
                              token,
                              method: 'PATCH',
                            });
                            await r.refresh();
                          }),
                      },
                    ])
                  }
                />
              )}
            </View>
          ))}
        </ListState>
      )}
      {!!a.error && <Notice danger text={a.error} />}
    </Screen>
  );
}
export function LearningScreen() {
  const { tr } = useApp();
  const nav = useRootNavigation();
  return (
    <Screen>
      <Heading title={tr('Vedic education (Gurukula)', 'ವೈದಿಕ ಶಿಕ್ಷಣ (ಗುರುಕುಲ)')} />
      <Button
        outline
        title={tr('Courses', 'ಪಠ್ಯಕ್ರಮಗಳು')}
        onPress={() => nav.navigate('Catalog', { module: 'courses' })}
      />
      <Section title={tr('Astrology training', 'ಜ್ಯೋತಿಷ್ಯ ತರಬೇತಿ')} />
      <LinkList kind="ASTROLOGY_TRAINING" />
      <Section title={tr('Veda training', 'ವೇದ ತರಬೇತಿ')} />
      <LinkList kind="VEDA_TRAINING" />
      <Section title={tr('Mantra training', 'ಮಂತ್ರ ತರಬೇತಿ')} />
      <LinkList kind="MANTRA_TRAINING" />
      <Button
        outline
        title={tr('Publications', 'ಪ್ರಕಟಣೆಗಳು')}
        onPress={() => nav.navigate('Catalog', { module: 'publications' })}
      />
    </Screen>
  );
}
export function TempleServicesScreen() {
  const { tr } = useApp();
  const nav = useRootNavigation();
  return (
    <Screen>
      <Heading title={tr('Temple services', 'ದೇವಾಲಯ ಸೇವೆಗಳು')} />
      <Button
        title={tr('Explore temples', 'ದೇವಾಲಯಗಳನ್ನು ನೋಡಿ')}
        onPress={() => nav.navigate('Catalog', { module: 'temples' })}
      />
      <Button
        outline
        title={tr('Temple poojas', 'ದೇವಾಲಯ ಪೂಜೆಗಳು')}
        onPress={() => nav.navigate('Catalog', { module: 'poojas' })}
      />
      <Button
        outline
        title={tr('Temple stays', 'ದೇವಾಲಯ ವಸತಿ')}
        onPress={() => nav.navigate('RoomSearch')}
      />
      <Button
        outline
        title={tr('Seva & services', 'ಸೇವೆಗಳು')}
        onPress={() => nav.navigate('Catalog', { module: 'services' })}
      />
      <Section title={tr('Temple service links', 'ದೇವಾಲಯ ಸೇವಾ ಲಿಂಕ್‌ಗಳು')} />
      <LinkList kind="TEMPLE_SERVICE" />
    </Screen>
  );
}
export function CommunityScreen() {
  const { tr, token } = useApp();
  const nav = useRootNavigation();
  const r = useList<ApiRecord>('/communities');
  const [create, setCreate] = useState(false),
    [name, setName] = useState(''),
    [description, setDescription] = useState('');
  const a = useAction();
  return (
    <Screen refresh={() => void r.refresh()} refreshing={r.loading && !!r.data}>
      <Heading title={tr('Community', 'ಸಮುದಾಯ')} />
      <Button
        title={tr('Create your own community', 'ನಿಮ್ಮದೇ ಸಮುದಾಯ ರಚಿಸಿ')}
        onPress={() => setCreate(!create)}
      />
      {create &&
        (!token ? (
          <RequireAccount />
        ) : (
          <View style={s.card}>
            <Field label={tr('Community name', 'ಸಮುದಾಯದ ಹೆಸರು')} value={name} onChangeText={setName} />
            <Field
              label={tr('Description', 'ವಿವರಣೆ')}
              value={description}
              onChangeText={setDescription}
              multiline
            />
            {!!a.error && <Notice danger text={a.error} />}
            <Button
              title={tr('Create', 'ರಚಿಸಿ')}
              disabled={!name.trim() || !description.trim()}
              loading={a.busy}
              onPress={() =>
                void a.run(async () => {
                  const group = await api<ApiRecord>('/communities', {
                    method: 'POST',
                    token,
                    body: { name, description },
                  });
                  setCreate(false);
                  setName('');
                  setDescription('');
                  await r.refresh();
                  nav.navigate('CommunityDetail', { group });
                })
              }
            />
          </View>
        ))}
      <Section title={tr('Discover communities', 'ಸಮುದಾಯಗಳು')} />
      <ListState r={r}>
        {r.data?.map((group) => (
          <RecordCard
            key={String(group.id)}
            item={group}
            icon="people-outline"
            onPress={() => nav.navigate('CommunityDetail', { group })}
          />
        ))}
      </ListState>
      <Button
        outline
        title={tr('Community events', 'ಸಮುದಾಯ ಕಾರ್ಯಕ್ರಮಗಳು')}
        onPress={() => nav.navigate('Catalog', { module: 'events' })}
      />
    </Screen>
  );
}
export function CommunityDetailScreen({
  route,
}: NativeStackScreenProps<RootStackParamList, 'CommunityDetail'>) {
  const { group } = route.params;
  const { token, tr } = useApp();
  const path = '/communities/' + group.id;
  const posts = useList<ApiRecord>(path + '/posts');
  const load = useCallback(
    (signal: AbortSignal) =>
      token
        ? api<{ joined: boolean }>(path + '/membership', { token, signal })
        : Promise.resolve({ joined: false }),
    [path, token],
  );
  const member = useResource(load);
  const [body, setBody] = useState('');
  const a = useAction();
  return (
    <Screen
      refresh={() => {
        void posts.refresh();
        void member.refresh();
      }}
      refreshing={posts.loading && !!posts.data}
    >
      <Heading title={nameOf(group)} note={group.description || undefined} />
      {!token ? (
        <RequireAccount />
      ) : member.error ? (
        <ErrorState error={member.error} retry={() => void member.refresh()} />
      ) : member.loading && !member.data ? (
        <Loading />
      ) : member.data?.joined ? (
        <View style={s.card}>
          <Field label={tr('Write a post', 'ಪೋಸ್ಟ್ ಬರೆಯಿರಿ')} value={body} onChangeText={setBody} multiline />
          <Button
            title={tr('Publish post', 'ಪ್ರಕಟಿಸಿ')}
            disabled={!body.trim()}
            loading={a.busy}
            onPress={() =>
              void a.run(async () => {
                await api(path + '/posts', { method: 'POST', token, body: { body } });
                setBody('');
                await posts.refresh();
              })
            }
          />
        </View>
      ) : (
        <Button
          title={tr('Join community', 'ಸಮುದಾಯ ಸೇರಿ')}
          loading={a.busy}
          onPress={() =>
            void a.run(async () => {
              await api(path + '/join', { method: 'POST', token });
              await member.refresh();
            })
          }
        />
      )}
      {!!a.error && <Notice danger text={a.error} />}
      <Section title={tr('Community posts', 'ಸಮುದಾಯ ಪೋಸ್ಟ್‌ಗಳು')} />
      <ListState r={posts}>
        {posts.data?.map((p) => (
          <View key={String(p.id)} style={s.card}>
            <Text style={s.small}>
              {String(p.authorName)} · {formatDate(p.createdAt)}
            </Text>
            <Text style={s.cardTitle}>{String(p.body)}</Text>
          </View>
        ))}
      </ListState>
    </Screen>
  );
}
