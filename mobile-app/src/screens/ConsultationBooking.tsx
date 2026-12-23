import React, { useState, useCallback, useRef } from 'react';
import { Text, View, ScrollView } from 'react-native';
import { api } from '../api/client';
import { useApp } from '../context/AppContext';
import { useResource } from '../api/useResource';
import { ApiRecord, Id } from '../types';
import {
  Button,
  Chip,
  ErrorState,
  Field,
  Heading,
  Loading,
  Notice,
  Picture,
  Screen,
  Section,
  s,
} from '../components/ui';
import RequireAccount from '../components/RequireAccount';
import { dayIso, todayIndia, errorMessage, nameOf, formatDate } from '../utils/validation';

type Slot = { id: number; startsAt: string };
function useSlots(id: Id) {
  return useResource(
    useCallback((signal: AbortSignal) => api<Slot[]>('/astrologers/' + id + '/slots', { signal }), [id]),
  );
}
function SlotPicker({
  slots,
  value,
  choose,
}: {
  slots: ReturnType<typeof useSlots>;
  value: Slot | null;
  choose: (v: Slot | null) => void;
}) {
  const { tr } = useApp();
  const [day, setDay] = useState('');
  const rows = slots.data || [],
    days = Array.from(new Set(rows.map((r) => todayIndia(new Date(r.startsAt)))));
  const current = days.includes(day) ? day : days[0];
  return (
    <View style={{ gap: 12 }}>
      <Section
        title={tr('30 minutes · IST', '30 ನಿಮಿಷ · IST')}
        action={tr('Refresh', 'ನವೀಕರಿಸಿ')}
        onPress={() => void slots.refresh()}
      />
      {slots.error ? (
        <ErrorState error={slots.error} retry={() => void slots.refresh()} />
      ) : slots.loading ? (
        <Loading />
      ) : days.length ? (
        <>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8 }}
          >
            {days.map((d) => (
              <Chip
                label={formatDate(d, true)}
                active={d === current}
                key={d}
                onPress={() => {
                  setDay(d);
                  choose(null);
                }}
              />
            ))}
          </ScrollView>
          <View style={[s.row, { flexWrap: 'wrap', gap: 8 }]}>
            {rows
              .filter((slot) => todayIndia(new Date(slot.startsAt)) === current)
              .map((slot) => (
                <Chip
                  key={slot.id}
                  label={new Date(slot.startsAt).toLocaleTimeString('en-IN', {
                    hour: 'numeric',
                    minute: '2-digit',
                    timeZone: 'Asia/Kolkata',
                  })}
                  active={value?.id === slot.id}
                  onPress={() => choose(slot)}
                />
              ))}
          </View>
        </>
      ) : (
        <Notice
          text={tr(
            'No open slots. Try another day or request chat without a fixed time.',
            'ಸಮಯ ಲಭ್ಯವಿಲ್ಲ. ನಂತರ ಪ್ರಯತ್ನಿಸಿ ಅಥವಾ ಚಾಟ್ ವಿನಂತಿಸಿ.',
          )}
        />
      )}
    </View>
  );
}
export function Reschedule({
  id,
  astrologerId,
  refresh,
}: {
  id: Id;
  astrologerId: Id;
  refresh: () => Promise<void>;
}) {
  const { tr, token } = useApp(),
    slots = useSlots(astrologerId);
  const [slot, setSlot] = useState<Slot | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [open, setOpen] = useState(false);
  const lock = useRef(false);
  const save = async () => {
    if (!slot || lock.current) return;
    setBusy(true);
    lock.current = true;
    setError('');
    try {
      await api('/consultations/' + id + '/reschedule', {
        method: 'PATCH',
        token,
        body: { slotId: slot.id },
      });
      setOpen(false);
      setSlot(null);
      await refresh();
    } catch (e) {
      setError(errorMessage(e));
      setSlot(null);
      await slots.refresh();
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return (
    <>
      <Button
        outline
        icon="calendar-outline"
        disabled={busy}
        title={open ? tr('Keep current time', 'ಈಗಿನ ಸಮಯ ಉಳಿಸಿ') : tr('Change time', 'ಸಮಯ ಬದಲಿಸಿ')}
        onPress={() => {
          setOpen(!open);
          setError('');
          setSlot(null);
          if (!open) void slots.refresh();
        }}
      />
      {open && (
        <>
          <SlotPicker slots={slots} value={slot} choose={setSlot} />
          {!!error && <Notice danger text={error} />}
          <Button
            disabled={!slot || slots.loading || !slots.data?.some((s) => s.id === slot.id)}
            loading={busy}
            title={
              slot
                ? tr('Move to ', 'ಬದಲಿಸಿ · ') + formatDate(slot.startsAt) + ' IST'
                : tr('Choose a new time', 'ಹೊಸ ಸಮಯ ಆರಿಸಿ')
            }
            onPress={() => void save()}
          />
        </>
      )}
    </>
  );
}

export default function ConsultationBooking({
  astro,
  booked,
}: {
  astro: ApiRecord;
  booked: (id: Id) => void;
}) {
  const { tr, token, user } = useApp(),
    slots = useSlots(astro.id);
  const [topic, setTopic] = useState(''),
    [question, setQuestion] = useState(''),
    [birthDate, setDate] = useState(''),
    [birthTime, setTime] = useState(''),
    [birthPlace, setPlace] = useState('');
  const [slot, setSlot] = useState<Slot | null>(null),
    [chat, setChat] = useState(false),
    [review, setReview] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const lock = useRef(false);
  const when = chat
    ? tr('Chat · no fixed time', 'ಚಾಟ್ · ನಿಗದಿತ ಸಮಯ ಇಲ್ಲ')
    : slot
      ? formatDate(slot.startsAt) + ' IST'
      : '';
  async function submit() {
    if (lock.current) return;
    setError('');
    if (
      !chat &&
      (!slot || !slots.data?.some((x) => x.id === slot.id) || Date.parse(slot.startsAt) <= Date.now())
    ) {
      setReview(false);
      setError(tr('Choose an available time.', 'ಲಭ್ಯ ಸಮಯ ಆರಿಸಿ.'));
      return;
    }
    if (!topic.trim() || !question.trim()) {
      setError(tr('Add a topic and a question.', 'ವಿಷಯ ಮತ್ತು ಪ್ರಶ್ನೆ ನಮೂದಿಸಿ.'));
      return;
    }
    if (
      (birthDate && (!dayIso(birthDate) || birthDate > todayIndia())) ||
      (birthTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(birthTime))
    ) {
      setError(tr('Check your birth date and 24-hour time.', 'ಜನ್ಮ ದಿನಾಂಕ ಮತ್ತು ಸಮಯ ಪರಿಶೀಲಿಸಿ.'));
      return;
    }
    if (!review) {
      setReview(true);
      return;
    }
    lock.current = true;
    setBusy(true);
    try {
      const row = await api<{ id: Id }>('/consultations', {
        method: 'POST',
        token,
        body: {
          astrologerId: astro.id,
          slotId: chat ? null : slot!.id,
          topic: topic.trim(),
          question: question.trim(),
          birthDate: birthDate || null,
          birthTime: birthTime || null,
          birthPlace: birthPlace.trim() || null,
        },
      });
      booked(row.id);
    } catch (e) {
      setReview(false);
      setError(errorMessage(e));
      await slots.refresh();
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <Screen key={review ? 'review' : 'details'}>
      <Heading
        eyebrow={
          review
            ? tr('2 of 2 · Review', '2 / 2 · ಪರಿಶೀಲಿಸಿ')
            : tr('1 of 2 · Consultation', '1 / 2 · ಸಮಾಲೋಚನೆ')
        }
        title={nameOf(astro)}
        note={String(astro.specialization || '')}
      />
      <View style={[s.card, s.row]}>
        <Picture uri={astro.imageUrl} icon="person-circle-outline" />
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={s.cardTitle}>{String(astro.languages || '')}</Text>
          <Text style={s.small}>
            {String(astro.experience || 0)} {tr('years of experience', 'ವರ್ಷಗಳ ಅನುಭವ')}
          </Text>
        </View>
      </View>
      {!review && !!astro.bio && <Text style={s.body}>{String(astro.bio)}</Text>}
      {!token ? (
        <RequireAccount />
      ) : !astro.available ? (
        <Notice
          text={tr(
            'This astrologer is offline. Choose another astrologer or check back later.',
            'ಜ್ಯೋತಿಷಿ ಈಗ ಲಭ್ಯವಿಲ್ಲ. ನಂತರ ಪ್ರಯತ್ನಿಸಿ.',
          )}
        />
      ) : (
        <>
          {review ? (
            <View style={s.card}>
              <Text style={s.cardTitle}>{when}</Text>
              <Text style={s.small}>
                {user?.name} · {topic}
              </Text>
              <Text style={s.body}>{question}</Text>
              {Boolean(birthDate || birthTime || birthPlace) && (
                <Text style={s.body}>
                  {[birthDate, birthTime, birthPlace].filter(Boolean).join(' · ')}
                </Text>
              )}
              <Notice
                text={tr(
                  'Your astrologer will see your question and any birth details. Chat opens after acceptance. No payment is collected here.',
                  'ಪ್ರಶ್ನೆ ಮತ್ತು ಜನ್ಮ ವಿವರಗಳನ್ನು ಜ್ಯೋತಿಷಿ ನೋಡುತ್ತಾರೆ. ಅನುಮೋದನೆ ಬಳಿಕ ಚಾಟ್ ತೆರೆಯುತ್ತದೆ. ಇಲ್ಲಿ ಪಾವತಿ ಇಲ್ಲ.',
                )}
              />
              <Button
                outline
                title={tr('Edit details', 'ವಿವರ ಬದಲಿಸಿ')}
                disabled={busy}
                onPress={() => setReview(false)}
              />
            </View>
          ) : (
            <>
              <Section title={tr('Choose a consultation', 'ಸಮಾಲೋಚನೆ ಆಯ್ಕೆ ಮಾಡಿ')} />
              <View style={s.card}>
                <View style={[s.row, { flexWrap: 'wrap', gap: 8 }]}>
                  <Chip
                    label={tr('Book a slot', 'ಸಮಯ ಆರಿಸಿ')}
                    active={!chat}
                    onPress={() => setChat(false)}
                  />
                  <Chip
                    label={tr('Request chat', 'ಚಾಟ್ ವಿನಂತಿ')}
                    active={chat}
                    onPress={() => setChat(true)}
                  />
                </View>
                {chat ? (
                  <Notice
                    text={tr(
                      'Send your question now. The astrologer can accept when available.',
                      'ಪ್ರಶ್ನೆ ಕಳುಹಿಸಿ. ಲಭ್ಯವಿದ್ದಾಗ ಜ್ಯೋತಿಷಿ ಸ್ವೀಕರಿಸುತ್ತಾರೆ.',
                    )}
                  />
                ) : (
                  <SlotPicker slots={slots} value={slot} choose={setSlot} />
                )}
              </View>
              <View style={s.card}>
                <View style={[s.row, { flexWrap: 'wrap', gap: 6 }]}>
                  {[
                    tr('Career', 'ಉದ್ಯೋಗ'),
                    tr('Marriage', 'ವಿವಾಹ'),
                    tr('Education', 'ಶಿಕ್ಷಣ'),
                    tr('Family', 'ಕುಟುಂಬ'),
                  ].map((x) => (
                    <Chip key={x} label={x} active={topic === x} onPress={() => setTopic(x)} />
                  ))}
                </View>
                <Field
                  label={tr('Topic', 'ವಿಷಯ')}
                  value={topic}
                  maxLength={100}
                  onChangeText={setTopic}
                />
                <Field
                  label={tr('Your question', 'ನಿಮ್ಮ ಪ್ರಶ್ನೆ')}
                  multiline
                  maxLength={3000}
                  value={question}
                  onChangeText={setQuestion}
                />
                <Text style={s.cardTitle}>{tr('Birth details (optional)', 'ಜನ್ಮ ವಿವರ (ಐಚ್ಛಿಕ)')}</Text>
                <Field
                  label={tr('Birth date', 'ಜನ್ಮ ದಿನಾಂಕ')}
                  placeholder="YYYY-MM-DD"
                  maxLength={10}
                  value={birthDate}
                  onChangeText={setDate}
                />
                <Field
                  label={tr('Birth time (24h)', 'ಜನ್ಮ ಸಮಯ')}
                  placeholder="HH:MM"
                  maxLength={5}
                  value={birthTime}
                  onChangeText={setTime}
                />
                <Field
                  label={tr('Birthplace', 'ಜನ್ಮ ಸ್ಥಳ')}
                  value={birthPlace}
                  maxLength={191}
                  onChangeText={setPlace}
                />
              </View>
            </>
          )}
          {!!error && <Notice danger text={error} />}
          <Button
            title={
              review
                ? tr('Submit booking request', 'ಬುಕ್ಕಿಂಗ್ ವಿನಂತಿ ಸಲ್ಲಿಸಿ')
                : tr('Review booking', 'ಬುಕ್ಕಿಂಗ್ ಪರಿಶೀಲಿಸಿ')
            }
            loading={busy}
            onPress={() => void submit()}
          />
        </>
      )}
    </Screen>
  );
}
