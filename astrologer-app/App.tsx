import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import * as SecureStore from 'expo-secure-store';
import { api, ApiError, setUnauthorizedHandler } from './src/api';

type Lang = 'en' | 'kn';
type User = { phone?: string; place?: string; id: number; name: string; role: string };
type Profile = {
  identity?: { legalName: string; city: string; proofType: string; reviewNote?: string };
  id: number;
  name: string;
  nameKn?: string | null;
  specialization: string;
  languages: string;
  experience: number;
  bio?: string | null;
  imageUrl?: string | null;
  active: boolean;
  approved: boolean;
  available: boolean;
};
type Consultation = {
  id: number;
  customerName: string;
  topic: string;
  question: string;
  birthDate?: string;
  birthTime?: string;
  birthPlace?: string;
  scheduledAt?: string;
  status: string;
  createdAt: string;
};
type Message = { id: number; senderRole: 'CUSTOMER' | 'ASTROLOGER'; body: string; createdAt: string };
type T = (en: string, kn: string) => string;
const c = {
  bg: '#FFF9F0',
  ink: '#32261D',
  muted: '#756858',
  accent: '#873C29',
  border: '#E5D8C9',
  white: '#FFFFFF',
  soft: '#F3E3C8',
  green: '#23674B',
};
const TOKEN = 'sgv.team.session.v1';
const msg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
const fmt = (d: string) =>
  new Date(d).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }) + ' IST';
function Pane({
  children,
  onRefresh,
  refreshing = false,
}: {
  children: React.ReactNode;
  onRefresh?: () => void;
  refreshing?: boolean;
}) {
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={s.scroll}
        refreshControl={
          onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} /> : undefined
        }
      >
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
function Button({
  title,
  onPress,
  outline = false,
  disabled = false,
  busy = false,
}: {
  title: string;
  onPress: () => void;
  outline?: boolean;
  disabled?: boolean;
  busy?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={[s.button, outline && s.outline, (disabled || busy) && { opacity: 0.55 }]}
    >
      {busy ? (
        <ActivityIndicator color={outline ? c.accent : c.white} />
      ) : (
        <Text style={[s.buttonText, outline && { color: c.accent }]}>{title}</Text>
      )}
    </Pressable>
  );
}
function Field({
  label,
  value,
  onChange,
  multi = false,
  numeric = false,
  secure = false,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  multi?: boolean;
  numeric?: boolean;
  secure?: boolean;
}) {
  return (
    <View style={{ gap: 6, marginBottom: 12 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChange}
        keyboardType={numeric ? 'number-pad' : 'default'}
        secureTextEntry={secure}
        multiline={multi}
        style={[s.input, multi && { minHeight: 100, textAlignVertical: 'top' }]}
        placeholderTextColor={c.muted}
      />
    </View>
  );
}
function ErrorText({ value }: { value: string }) {
  return value ? (
    <Text accessibilityRole="alert" style={s.error}>
      {value}
    </Text>
  ) : null;
}
function Status({ value }: { value: string }) {
  return (
    <View style={[s.pill, value === 'CONFIRMED' && { backgroundColor: '#D9EEE0' }]}>
      <Text style={s.pillText}>{value}</Text>
    </View>
  );
}
function useAction() {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const lock = useRef(false);
  async function run(fn: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(msg(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return { busy, error, run };
}
type Slot = {
  id: number;
  startsAt: string;
  state: 'OPEN' | 'CLOSED' | 'BOOKED';
  consultationId: number | null;
};
const indiaDate = (time: number) => new Date(time + 330 * 60000).toISOString().slice(0, 10);
function Schedule({
  t,
  token,
  onBack,
  view,
}: {
  t: T;
  token: string;
  onBack: () => void;
  view: (id: number) => void;
}) {
  const [day, setDay] = useState(indiaDate(Date.now() + 86400000)),
    [start, setStart] = useState('09:00'),
    [count, setCount] = useState('2');
  const [list, setList] = useState<Slot[]>([]),
    [feedback, setFeedback] = useState(''),
    [error, setError] = useState(''),
    a = useAction();
  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const rows = await api<Slot[]>('/astrologer/slots', { token, signal });
        if (!signal?.aborted) {
          setList(rows);
          setError('');
        }
      } catch (e) {
        if (!signal?.aborted) setError(msg(e));
      }
    },
    [token],
  );
  useEffect(() => {
    const ctrl = new AbortController();
    void load(ctrl.signal);
    return () => ctrl.abort();
  }, [load]);
  const publish = () =>
    void a.run(async () => {
      setFeedback('');
      const startsAt = day + 'T' + start + ':00+05:30',
        ms = Date.parse(startsAt);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
        !/^([01]\d|2[0-3]):(00|30)$/.test(start) ||
        !Number.isFinite(ms) ||
        indiaDate(ms) !== day ||
        ms <= Date.now() ||
        !/^[1-8]$/.test(count)
      )
        throw Error(
          t(
            'Choose a future date and a start time ending in 00 or 30. Add 1 to 8 slots.',
            'ಮುಂದಿನ ದಿನಾಂಕ ಮತ್ತು ಸರಿಯಾದ ಸಮಯ ಆಯ್ಕೆ ಮಾಡಿ. 1 ರಿಂದ 8 ಸಮಯಗಳನ್ನು ಸೇರಿಸಿ.',
          ),
        );
      await api('/astrologer/slots', {
        method: 'POST',
        token,
        body: { startsAt, count: Number(count) },
      });
      setFeedback(
        t('Slots saved. Go available to accept bookings.', 'ಸಮಯ ಉಳಿಸಲಾಗಿದೆ. ಬುಕ್ಕಿಂಗ್ ಪಡೆಯಲು ಲಭ್ಯತೆ ಆನ್ ಮಾಡಿ.'),
      );
      await load();
    });
  return (
    <Pane onRefresh={() => void load()}>
      <Button outline title={t('Back to dashboard', 'ಮುಖಪುಟಕ್ಕೆ ಹಿಂತಿರುಗಿ')} onPress={onBack} />
      <Text style={s.h1}>{t('My schedule', 'ನನ್ನ ವೇಳಾಪಟ್ಟಿ')}</Text>
      <View style={s.card}>
        <Text style={s.h2}>{t('Add 30-minute slots', '30 ನಿಮಿಷಗಳ ಸಮಯ ಸೇರಿಸಿ')}</Text>
        <Text style={s.muted}>
          {t(
            'All times are IST. Publish up to 90 days ahead.',
            'ಭಾರತೀಯ ಸಮಯ. ಮುಂದಿನ 90 ದಿನಗಳವರೆಗೆ ಸಮಯ ಸೇರಿಸಿ.',
          )}
        </Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {Array.from({ length: 7 }, (_, i) => indiaDate(Date.now() + i * 86400000)).map((d, i) => (
            <Pressable
              key={d}
              accessibilityRole="button"
              onPress={() => setDay(d)}
              style={[s.lang, day === d && { backgroundColor: c.soft }]}
            >
              <Text style={s.label}>
                {i === 0 ? t('Today', 'ಇಂದು') : i === 1 ? t('Tomorrow', 'ನಾಳೆ') : d.slice(5)}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
        <Field label={t('Date (YYYY-MM-DD)', 'ದಿನಾಂಕ (YYYY-MM-DD)')} value={day} onChange={setDay} />
        <Field
          label={t('Start time (HH:MM, 24 hour)', 'ಆರಂಭ (HH:MM)')}
          value={start}
          onChange={setStart}
        />
        <Field
          label={t('Consecutive slots (1–8)', 'ಸತತ ಸಮಯಗಳು (1–8)')}
          value={count}
          onChange={setCount}
          numeric
        />
        <ErrorText value={a.error || error} />
        {!!feedback && <Text style={s.body}>{feedback}</Text>}
        <Button title={t('Publish slots', 'ಸಮಯ ಪ್ರಕಟಿಸಿ')} onPress={publish} busy={a.busy} />
      </View>
      <Text style={s.h2}>
        {t('Upcoming slots', 'ಮುಂಬರುವ ಸಮಯಗಳು')} · {list.length}
      </Text>
      {!list.length && (
        <Text style={s.muted}>
          {t('Add slots above or pull down to refresh.', 'ಸಮಯ ಸೇರಿಸಿ ಅಥವಾ ನವೀಕರಿಸಿ.')}
        </Text>
      )}
      {list.map((slot) => (
        <View style={s.card} key={slot.id}>
          <Text style={s.h2}>{fmt(slot.startsAt)}</Text>
          <Status value={slot.state} />
          {slot.state === 'BOOKED' ? (
            <Button
              outline
              title={t('Open booking', 'ಬುಕ್ಕಿಂಗ್ ತೆರೆಯಿರಿ')}
              onPress={() => slot.consultationId && view(slot.consultationId)}
            />
          ) : (
            <Button
              outline
              disabled={a.busy}
              title={slot.state === 'OPEN' ? t('Block time', 'ಸಮಯ ಮುಚ್ಚಿ') : t('Reopen', 'ಮತ್ತೆ ತೆರೆಯಿರಿ')}
              onPress={() =>
                void a.run(async () => {
                  setFeedback('');
                  try {
                    await api('/astrologer/slots/' + slot.id, {
                      method: 'PATCH',
                      token,
                      body: { state: slot.state === 'OPEN' ? 'CLOSED' : 'OPEN' },
                    });
                  } finally {
                    await load();
                  }
                })
              }
            />
          )}
        </View>
      ))}
    </Pane>
  );
}

function Login({ t, onLogin }: { t: T; onLogin: (token: string, user: User) => Promise<void> }) {
  const [step, setStep] = useState<'phone' | 'otp' | 'register'>('phone'),
    [phone, setPhone] = useState(''),
    [otp, setOtp] = useState(''),
    [name, setName] = useState(''),
    [place, setPlace] = useState(''),
    [email, setEmail] = useState(''),
    [registration, setRegistration] = useState(''),
    [resendUntil, setResendUntil] = useState(0),
    [clock, setClock] = useState(Date.now());
  const a = useAction();
  const number = phone.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
  useEffect(() => {
    const i = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(i);
  }, []);
  const cooldown = Math.max(0, Math.ceil((resendUntil - clock) / 1000));
  const send = () =>
    void a.run(async () => {
      if (!/^[6-9]\d{9}$/.test(number))
        throw Error(t('Enter a valid Indian mobile number.', 'ಸರಿಯಾದ ಮೊಬೈಲ್ ಸಂಖ್ಯೆ ನಮೂದಿಸಿ.'));
      await api('/auth/send-otp', { method: 'POST', body: { phone: number } });
      setStep('otp');
      setOtp('');
      setResendUntil(Date.now() + 30000);
    });
  const verify = () =>
    void a.run(async () => {
      const r = await api<{
        token?: string;
        user?: User;
        registrationToken?: string;
        requiresProfile?: boolean;
      }>('/auth/verify-otp', { method: 'POST', body: { phone: number, otp } });
      if (r.registrationToken && r.requiresProfile) {
        setRegistration(r.registrationToken);
        setStep('register');
        return;
      }
      if (!r.token || !r.user) throw Error('Invalid login response');
      await onLogin(r.token, r.user);
    });
  const finish = () =>
    void a.run(async () => {
      const r = await api<{ token: string; user: User }>('/auth/profile', {
        method: 'POST',
        token: registration,
        body: { name: name.trim(), place: place.trim(), email: email.trim() || null },
      });
      await onLogin(r.token, r.user);
    });
  return (
    <Pane>
      <View style={s.logo}>
        <Text style={{ fontSize: 46, color: c.white }}>ॐ</Text>
      </View>
      <Text style={s.h1}>{t('Sri G Vedic Team', 'ಶ್ರೀ ಜಿ ವೇದಿಕ್ ತಂಡ')}</Text>
      <Text style={s.muted}>{t('Astrologer partner app', 'ಜ್ಯೋತಿಷಿ ಪಾಲುದಾರ ಆ್ಯಪ್')}</Text>
      <View style={s.card}>
        <Text style={s.h2}>
          {step === 'phone'
            ? t('Login with mobile number', 'ಮೊಬೈಲ್ ಸಂಖ್ಯೆಯೊಂದಿಗೆ ಲಾಗಿನ್ ಮಾಡಿ')
            : step === 'otp'
              ? t('Verify OTP', 'OTP ಪರಿಶೀಲಿಸಿ')
              : t('1 of 2 · Your account', '1 / 2 · ನಿಮ್ಮ ಖಾತೆ')}
        </Text>
        {step === 'phone' ? (
          <>
            <Field
              label={t('Mobile number (+91)', 'ಮೊಬೈಲ್ ಸಂಖ್ಯೆ (+91)')}
              value={phone}
              onChange={setPhone}
              numeric
            />
            <Button title={t('Send OTP', 'OTP ಕಳುಹಿಸಿ')} busy={a.busy} onPress={send} />
          </>
        ) : step === 'otp' ? (
          <>
            <Text style={s.muted}>+91 {number}</Text>
            <Field
              label={t('Six-digit OTP', 'ಆರು ಅಂಕಿಯ OTP')}
              value={otp}
              onChange={(v) => setOtp(v.replace(/\D/g, '').slice(0, 6))}
              numeric
            />
            <Button
              title={t('Verify', 'ಪರಿಶೀಲಿಸಿ')}
              disabled={otp.length !== 6}
              busy={a.busy}
              onPress={verify}
            />
            <Button
              outline
              title={
                cooldown
                  ? t('Resend in ', 'ಮತ್ತೆ ಕಳುಹಿಸಲು ') + cooldown + 's'
                  : t('Resend OTP', 'OTP ಮತ್ತೆ ಕಳುಹಿಸಿ')
              }
              disabled={!!cooldown || a.busy}
              onPress={send}
            />
          </>
        ) : (
          <>
            <Text style={s.muted}>✓ +91 {number}</Text>
            <Field label={t('Full name', 'ಪೂರ್ಣ ಹೆಸರು')} value={name} onChange={setName} />
            <Field label={t('City', 'ನಗರ')} value={place} onChange={setPlace} />
            <Field label={t('Email (optional)', 'ಇಮೇಲ್ (ಐಚ್ಛಿಕ)')} value={email} onChange={setEmail} />
            <Button
              title={t('Continue to application', 'ಅರ್ಜಿ ಮುಂದುವರಿಸಿ')}
              disabled={name.trim().length < 2 || !place.trim()}
              busy={a.busy}
              onPress={finish}
            />
          </>
        )}
        {step !== 'phone' && (
          <Button
            outline
            title={t('Change number', 'ಮೊಬೈಲ್ ಸಂಖ್ಯೆ ಬದಲಿಸಿ')}
            disabled={a.busy}
            onPress={() => {
              setStep('phone');
              setRegistration('');
            }}
          />
        )}
        <ErrorText value={a.error} />
      </View>
      <Text style={s.muted}>
        {t(
          'Your astrologer profile must be approved by the Sri G Vedic team before you can receive consultations.',
          'ಸಮಾಲೋಚನೆ ಪಡೆಯಲು ಶ್ರೀ ಜಿ ವೇದಿಕ್ ತಂಡದ ಅನುಮೋದನೆ ಅಗತ್ಯ.',
        )}
      </Text>
    </Pane>
  );
}
function Application({
  profile,
  user,
  token,
  t,
  onDone,
  onCancel,
}: {
  profile: Profile | null;
  user: User;
  token: string;
  t: T;
  onDone: () => Promise<void>;
  onCancel?: () => void;
}) {
  const [proofType, setProofType] = useState(profile?.identity?.proofType || ''),
    [consent, setConsent] = useState(false),
    [legalName, setLegalName] = useState(profile?.identity?.legalName || user.name || ''),
    [city, setCity] = useState(profile?.identity?.city || user.place || '');
  const [name, setName] = useState(profile?.name || user.name || ''),
    [nameKn, setNameKn] = useState(profile?.nameKn || ''),
    [spec, setSpec] = useState(profile?.specialization || ''),
    [languages, setLanguages] = useState(profile?.languages || ''),
    [experience, setExperience] = useState(String(profile?.experience ?? 0)),
    [bio, setBio] = useState(profile?.bio || ''),
    [imageUrl, setImageUrl] = useState(profile?.imageUrl || '');
  const a = useAction();
  return (
    <Pane>
      <Text style={s.h1}>
        {profile
          ? t('Edit profile', 'ವಿವರ ಸಂಪಾದಿಸಿ')
          : t('2 of 2 · Astrologer application', '2 / 2 · ಜ್ಯೋತಿಷಿ ಅರ್ಜಿ')}
      </Text>
      <View style={s.card}>
        <Text style={s.h2}>{t('Public profile', 'ಸಾರ್ವಜನಿಕ ವಿವರ')}</Text>
        <Field label={t('Display name', 'ಹೆಸರು')} value={name} onChange={setName} />
        <Field
          label={t('Kannada name (optional)', 'ಕನ್ನಡ ಹೆಸರು (ಐಚ್ಛಿಕ)')}
          value={nameKn}
          onChange={setNameKn}
        />
        <Field label={t('Specialization', 'ವಿಶೇಷತೆ')} value={spec} onChange={setSpec} />
        <Field label={t('Languages', 'ಭಾಷೆಗಳು')} value={languages} onChange={setLanguages} />
        <Field
          label={t('Years of experience', 'ಅನುಭವದ ವರ್ಷಗಳು')}
          value={experience}
          onChange={setExperience}
          numeric
        />
        <Field label={t('Bio', 'ಪರಿಚಯ')} value={bio} onChange={setBio} multi />
        <Field
          label={t('Profile photo HTTPS URL (optional)', 'ಫೋಟೋ ಲಿಂಕ್ (ಐಚ್ಛಿಕ)')}
          value={imageUrl}
          onChange={setImageUrl}
        />
      </View>
      <View style={s.card}>
        <Text style={s.h2}>{t('Private identity review', 'ಖಾಸಗಿ ಗುರುತು ಪರಿಶೀಲನೆ')}</Text>
        <Text style={s.muted}>
          {t(
            'Only the review team sees these details. Choose a document to present in person. Do not enter any ID numbers or upload a document.',
            'ಪರಿಶೀಲನಾ ತಂಡ ಮಾತ್ರ ಈ ವಿವರ ನೋಡುತ್ತದೆ. ಖುದ್ದಾಗಿ ತೋರಿಸುವ ಗುರುತಿನ ದಾಖಲೆ ಆಯ್ಕೆ ಮಾಡಿ. ಸಂಖ್ಯೆ ಅಥವಾ ದಾಖಲೆ ಕಳುಹಿಸಬೇಡಿ.',
          )}
        </Text>
        <Field
          label={t('Full name on ID', 'ದಾಖಲೆಯಲ್ಲಿರುವ ಪೂರ್ಣ ಹೆಸರು')}
          value={legalName}
          onChange={setLegalName}
        />
        <Field label={t('City', 'ನಗರ')} value={city} onChange={setCity} />
        {[
          ['AADHAAR', t('Aadhaar (optional)', 'ಆಧಾರ್ (ಐಚ್ಛಿಕ)')],
          ['VOTER_ID', t('Voter ID', 'ಮತದಾರರ ಗುರುತಿನ ಚೀಟಿ')],
          ['DRIVING_LICENCE', t('Driving licence', 'ಚಾಲನಾ ಪರವಾನಗಿ')],
          ['PASSPORT', t('Passport', 'ಪಾಸ್‌ಪೋರ್ಟ್')],
        ].map(([key, label]) => (
          <Pressable
            key={key}
            accessibilityRole="radio"
            accessibilityState={{ checked: proofType === key }}
            onPress={() => setProofType(key)}
            style={[
              s.input,
              { justifyContent: 'center' },
              proofType === key && { backgroundColor: c.soft, borderColor: c.accent },
            ]}
          >
            <Text style={s.label}>
              {proofType === key ? '●  ' : '○  '}
              {label}
            </Text>
          </Pressable>
        ))}
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: consent }}
          onPress={() => setConsent((v) => !v)}
          style={{ paddingVertical: 12 }}
        >
          <Text style={s.body}>
            {consent ? '☑  ' : '☐  '}
            {t(
              'I agree to share these details with the Sri G Vedic team for manual identity review.',
              'ಗುರುತು ಪರಿಶೀಲನೆಗಾಗಿ ಈ ವಿವರಗಳನ್ನು ಶ್ರೀ ಜಿ ವೇದಿಕ್ ತಂಡದೊಂದಿಗೆ ಹಂಚಿಕೊಳ್ಳಲು ಒಪ್ಪುತ್ತೇನೆ.',
            )}
          </Text>
        </Pressable>
        <Text style={s.muted}>
          {t(
            'Submitting or editing your profile requires admin approval. You will be unavailable until approved.',
            'ಅರ್ಜಿ ಅಥವಾ ಬದಲಾವಣೆಗಳಿಗೆ ನಿರ್ವಾಹಕರ ಅನುಮೋದನೆ ಅಗತ್ಯ.',
          )}
        </Text>
        <ErrorText value={a.error} />
        <Button
          title={t('Submit for approval', 'ಅನುಮೋದನೆಗೆ ಸಲ್ಲಿಸಿ')}
          busy={a.busy}
          disabled={
            !proofType ||
            !consent ||
            !city.trim() ||
            legalName.trim().length < 2 ||
            Number(experience) > 80 ||
            !name.trim() ||
            !spec.trim() ||
            !languages.trim() ||
            !/^[0-9]+$/.test(experience)
          }
          onPress={() =>
            void a.run(async () => {
              await api('/astrologer/profile', {
                method: profile ? 'PATCH' : 'POST',
                token,
                body: {
                  identity: { legalName, city, proofType, consent },
                  name,
                  nameKn: nameKn.trim() || null,
                  specialization: spec,
                  languages,
                  experience: Number(experience),
                  bio: bio.trim() || null,
                  imageUrl: imageUrl.trim() || null,
                },
              });
              await onDone();
            })
          }
        />
        {onCancel && <Button outline title={t('Back', 'ಹಿಂದೆ')} onPress={onCancel} />}
      </View>
    </Pane>
  );
}
function ConsultationDetail({
  id,
  token,
  t,
  onBack,
}: {
  id: number;
  token: string;
  t: T;
  onBack: () => void;
}) {
  const [summary, setSummary] = useState(''),
    [row, setRow] = useState<Consultation | null>(null),
    [messages, setMessages] = useState<Message[]>([]),
    [input, setInput] = useState(''),
    [error, setError] = useState('');
  const a = useAction();
  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const [r, m] = await Promise.all([
          api<Consultation>('/consultations/' + id, { token, signal }),
          api<Message[]>('/consultations/' + id + '/messages', { token, signal }),
        ]);
        if (!signal?.aborted) {
          setRow(r);
          setMessages(m);
          setError('');
        }
      } catch (e) {
        if (!signal?.aborted) setError(msg(e));
      }
    },
    [id, token],
  );
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    const timer = setInterval(() => void load(controller.signal), 10000);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [load]);
  const change = (status: string) =>
    void a.run(async () => {
      await api('/consultations/' + id + '/status', {
        method: 'PATCH',
        token,
        body: {
          status,
          expectedScheduledAt: row?.scheduledAt ?? null,
          ...(status === 'COMPLETED' && summary.trim() ? { summary: summary.trim() } : {}),
        },
      });
      await load();
    });
  return (
    <Pane onRefresh={() => void load()}>
      <Button outline title={t('Back to requests', 'ವಿನಂತಿಗಳಿಗೆ ಹಿಂದಿರುಗಿ')} onPress={onBack} />
      <ErrorText value={error || a.error} />
      {!row ? (
        <ActivityIndicator color={c.accent} />
      ) : (
        <>
          <View style={s.card}>
            <Text style={s.h1}>{row.customerName}</Text>
            <Text style={s.h2}>{row.topic}</Text>
            <Status value={row.status} />
            <Text style={s.body}>{row.question}</Text>
            {row.birthDate && (
              <Text style={s.body}>
                {t('Birth date: ', 'ಜನ್ಮ ದಿನಾಂಕ: ')}
                {row.birthDate}
              </Text>
            )}
            {row.birthTime && (
              <Text style={s.body}>
                {t('Birth time: ', 'ಜನ್ಮ ಸಮಯ: ')}
                {row.birthTime}
              </Text>
            )}
            {row.birthPlace && (
              <Text style={s.body}>
                {t('Birth place: ', 'ಜನ್ಮ ಸ್ಥಳ: ')}
                {row.birthPlace}
              </Text>
            )}
            {row.scheduledAt && (
              <Text style={s.body}>
                {t('Appointment · ', 'ಸಮಯ · ')}
                {fmt(row.scheduledAt)}
              </Text>
            )}
            {row.status === 'PENDING' && (
              <>
                <Button
                  title={t('Accept request', 'ವಿನಂತಿ ಒಪ್ಪಿಕೊಳ್ಳಿ')}
                  disabled={!!(row.scheduledAt && Date.parse(row.scheduledAt) <= Date.now())}
                  busy={a.busy}
                  onPress={() => change('CONFIRMED')}
                />
                <Button
                  outline
                  title={t('Decline', 'ತಿರಸ್ಕರಿಸಿ')}
                  disabled={a.busy}
                  onPress={() => change('CANCELLED')}
                />
              </>
            )}
            {row.status === 'CONFIRMED' && (
              <>
                <Field
                  label={t('Closing note for the customer (optional)', 'ಗ್ರಾಹಕರಿಗೆ ಕೊನೆಯ ಸಂದೇಶ (ಐಚ್ಛಿಕ)')}
                  value={summary}
                  onChange={(v) => setSummary(v.slice(0, 2500))}
                  multi
                />
                <Text style={s.muted}>
                  {t(
                    'This note is sent to the customer when you mark the consultation complete.',
                    'ಸಮಾಲೋಚನೆ ಪೂರ್ಣಗೊಳಿಸಿದಾಗ ಈ ಸಂದೇಶ ಗ್ರಾಹಕರಿಗೆ ತಲುಪುತ್ತದೆ.',
                  )}
                </Text>
                <Button
                  outline
                  title={t('Mark completed', 'ಪೂರ್ಣಗೊಂಡಿದೆ ಎಂದು ಗುರುತಿಸಿ')}
                  disabled={a.busy || !!(row.scheduledAt && Date.parse(row.scheduledAt) > Date.now())}
                  onPress={() =>
                    Alert.alert(t('Complete consultation?', 'ಸಮಾಲೋಚನೆ ಪೂರ್ಣಗೊಳಿಸಬೇಕೇ?'), undefined, [
                      { text: t('Back', 'ಹಿಂದೆ') },
                      { text: t('Complete', 'ಪೂರ್ಣಗೊಳಿಸಿ'), onPress: () => change('COMPLETED') },
                    ])
                  }
                />
                <Button
                  outline
                  title={t('Cancel consultation', 'ಸಮಾಲೋಚನೆ ರದ್ದು ಮಾಡಿ')}
                  disabled={a.busy}
                  onPress={() =>
                    Alert.alert(t('Cancel consultation?', 'ಸಮಾಲೋಚನೆ ರದ್ದುಮಾಡಬೇಕೇ?'), undefined, [
                      { text: t('Back', 'ಹಿಂದೆ') },
                      {
                        text: t('Cancel', 'ರದ್ದು ಮಾಡಿ'),
                        style: 'destructive',
                        onPress: () => change('CANCELLED'),
                      },
                    ])
                  }
                />
              </>
            )}
          </View>
          <Text style={s.h2}>{t('Messages', 'ಸಂದೇಶಗಳು')}</Text>
          {messages.map((m) => (
            <View
              key={m.id}
              style={[
                s.bubble,
                m.senderRole === 'ASTROLOGER' && { alignSelf: 'flex-end', backgroundColor: c.soft },
              ]}
            >
              <Text style={s.small}>
                {m.senderRole === 'ASTROLOGER' ? t('You', 'ನೀವು') : row.customerName} ·{' '}
                {fmt(m.createdAt)}
              </Text>
              <Text style={s.body}>{m.body}</Text>
            </View>
          ))}
          {row.status === 'CONFIRMED' ? (
            <>
              <Field label={t('Your reply', 'ನಿಮ್ಮ ಉತ್ತರ')} value={input} onChange={setInput} multi />
              <Button
                title={t('Send reply', 'ಉತ್ತರ ಕಳುಹಿಸಿ')}
                disabled={!input.trim()}
                busy={a.busy}
                onPress={() =>
                  void a.run(async () => {
                    await api('/consultations/' + id + '/messages', {
                      method: 'POST',
                      token,
                      body: { body: input },
                    });
                    setInput('');
                    await load();
                  })
                }
              />
            </>
          ) : (
            <Text style={s.muted}>
              {t('Chat is available for confirmed requests only.', 'ದೃಢೀಕೃತ ವಿನಂತಿಗಳಿಗೆ ಮಾತ್ರ ಚಾಟ್ ಲಭ್ಯ.')}
            </Text>
          )}
        </>
      )}
    </Pane>
  );
}
function Workspace({
  token,
  user,
  t,
  onLogout,
}: {
  token: string;
  user: User;
  t: T;
  onLogout: () => void;
}) {
  const [calendar, setCalendar] = useState(false),
    [query, setQuery] = useState('');
  const [profile, setProfile] = useState<Profile | null>(null),
    [loaded, setLoaded] = useState(false),
    [error, setError] = useState(''),
    [rows, setRows] = useState<Consultation[]>([]),
    [edit, setEdit] = useState(false),
    [selected, setSelected] = useState<number | null>(null),
    [filter, setFilter] = useState('ALL');
  const a = useAction();
  const refresh = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const p = await api<Profile | null>('/astrologer/profile', { token, signal });
        const list =
          p?.approved && p.active
            ? await api<Consultation[]>('/astrologer/consultations', { token, signal })
            : [];
        if (!signal?.aborted) {
          setProfile(p);
          setRows(list);
          setError('');
          setLoaded(true);
        }
      } catch (e) {
        if (!signal?.aborted) {
          setError(msg(e));
          setLoaded(true);
        }
      }
    },
    [token],
  );
  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    const timer = setInterval(() => {
      if (!edit && !calendar && selected === null) void refresh(controller.signal);
    }, 30000);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [refresh, edit, calendar, selected]);
  if (!loaded)
    return (
      <Pane>
        <ActivityIndicator color={c.accent} />
      </Pane>
    );
  if (error)
    return (
      <Pane>
        <ErrorText value={error} />
        <Button title={t('Try again', 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ')} onPress={() => void refresh()} />
        <Button outline title={t('Sign out', 'ಲಾಗ್ ಔಟ್')} onPress={onLogout} />
      </Pane>
    );
  if (!profile || edit)
    return (
      <>
        <Application
          profile={profile}
          user={user}
          token={token}
          t={t}
          onDone={async () => {
            setEdit(false);
            await refresh();
          }}
          onCancel={profile ? () => setEdit(false) : undefined}
        />
        <View style={{ paddingHorizontal: 20 }}>
          <Button outline title={t('Sign out', 'ಲಾಗ್ ಔಟ್')} onPress={onLogout} />
        </View>
      </>
    );
  if (calendar && profile.active && profile.approved)
    return (
      <Schedule
        t={t}
        token={token}
        onBack={() => {
          setCalendar(false);
          void refresh();
        }}
        view={(id) => {
          setCalendar(false);
          setSelected(id);
        }}
      />
    );
  const visible = rows
    .filter(
      (r) =>
        (filter === 'ALL' || r.status === filter) &&
        [r.customerName, r.topic, r.id].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
    )
    .sort(
      (a, b) =>
        (a.scheduledAt ? Date.parse(a.scheduledAt) : Infinity) -
        (b.scheduledAt ? Date.parse(b.scheduledAt) : Infinity),
    );
  if (selected !== null)
    return (
      <ConsultationDetail
        id={selected}
        token={token}
        t={t}
        onBack={() => {
          setSelected(null);
          void refresh();
        }}
      />
    );
  return (
    <Pane onRefresh={() => void refresh()}>
      <Text style={s.h1}>
        {t('Namaskara', 'ನಮಸ್ಕಾರ')}, {profile.name}
      </Text>
      <View style={s.card}>
        <Text style={s.h2}>{profile.specialization}</Text>
        <Text style={s.muted}>
          {profile.languages} · {profile.experience} {t('years experience', 'ವರ್ಷಗಳ ಅನುಭವ')}
        </Text>
        <Status
          value={
            !profile.active
              ? 'INACTIVE'
              : profile.approved
                ? 'APPROVED'
                : profile.identity?.reviewNote
                  ? 'CHANGES REQUESTED'
                  : 'PENDING APPROVAL'
          }
        />
        {!profile.active ? (
          <Text style={s.body}>
            {t(
              'Contact the admin team to reactivate your profile.',
              'ನಿಮ್ಮ ಪ್ರೊಫೈಲ್ ಸಕ್ರಿಯಗೊಳಿಸಲು ನಿರ್ವಾಹಕರನ್ನು ಸಂಪರ್ಕಿಸಿ.',
            )}
          </Text>
        ) : profile.approved ? (
          <Button
            title={
              profile.available
                ? t('Available — go offline', 'ಲಭ್ಯ — ಆಫ್‌ಲೈನ್ ಮಾಡಿ')
                : t('Offline — go available', 'ಆಫ್‌ಲೈನ್ — ಲಭ್ಯವಿರಿ')
            }
            busy={a.busy}
            onPress={() =>
              void a.run(async () => {
                await api('/astrologer/availability', {
                  method: 'PATCH',
                  token,
                  body: { available: !profile.available },
                });
                await refresh();
              })
            }
          />
        ) : (
          <Text style={s.body}>
            {profile.identity?.reviewNote ||
              t('Your application is under review. Refresh after approval.', 'ನಿಮ್ಮ ಅರ್ಜಿ ಪರಿಶೀಲನೆಯಲ್ಲಿದೆ.')}
          </Text>
        )}
        <ErrorText value={a.error} />
        {profile.active && (
          <Button outline title={t('Edit profile', 'ವಿವರ ಸಂಪಾದಿಸಿ')} onPress={() => setEdit(true)} />
        )}
        <Button outline title={t('Refresh', 'ನವೀಕರಿಸಿ')} onPress={() => void refresh()} />
      </View>
      {profile.approved && profile.active && (
        <>
          <Button title={t('Manage appointment slots', 'ಸಮಯ ನಿರ್ವಹಿಸಿ')} onPress={() => setCalendar(true)} />
          <View style={s.metrics}>
            {[
              ['PENDING', t('Pending', 'ಬಾಕಿ')],
              ['CONFIRMED', t('Confirmed', 'ದೃಢೀಕೃತ')],
              ['COMPLETED', t('Completed', 'ಪೂರ್ಣಗೊಂಡಿದೆ')],
            ].map(([key, label]) => (
              <Pressable
                accessibilityRole="button"
                key={key}
                onPress={() => setFilter(key)}
                style={[s.metric, filter === key && { borderColor: c.accent }]}
              >
                <Text style={s.metricValue}>{rows.filter((r) => r.status === key).length}</Text>
                <Text style={s.small}>{label}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={s.h2}>{t('Consultation requests', 'ಸಮಾಲೋಚನೆ ವಿನಂತಿಗಳು')}</Text>
          <Field
            label={t('Find by name, topic or booking ID', 'ಹೆಸರು, ವಿಷಯ ಅಥವಾ ಬುಕ್ಕಿಂಗ್ ಸಂಖ್ಯೆ')}
            value={query}
            onChange={setQuery}
          />
          <Button outline title={t('Show all', 'ಎಲ್ಲಾ ನೋಡಿ')} onPress={() => setFilter('ALL')} />
          {visible.length === 0 ? (
            <Text style={s.muted}>{t('No requests in this view.', 'ವಿನಂತಿಗಳಿಲ್ಲ.')}</Text>
          ) : (
            visible.map((r) => (
              <Pressable
                accessibilityRole="button"
                key={r.id}
                onPress={() => setSelected(r.id)}
                style={s.card}
              >
                <Text style={s.h2}>{r.customerName}</Text>
                <Text style={s.body}>{r.topic}</Text>
                <Status value={r.status} />
                <Text style={s.label}>
                  #{r.id} · {r.scheduledAt ? fmt(r.scheduledAt) : t('Chat request', 'ಚಾಟ್ ವಿನಂತಿ')}
                </Text>
              </Pressable>
            ))
          )}
        </>
      )}
      <Button outline title={t('Sign out', 'ಲಾಗ್ ಔಟ್')} onPress={onLogout} />
    </Pane>
  );
}
function Root() {
  const [lang, setLang] = useState<Lang>('kn'),
    [token, setToken] = useState(''),
    [user, setUser] = useState<User | null>(null),
    [ready, setReady] = useState(false),
    [error, setError] = useState('');
  const ref = useRef('');
  const t: T = (en, kn) => (lang === 'kn' ? kn : en);
  const logout = useCallback(async () => {
    ref.current = '';
    setToken('');
    setUser(null);
    setError('');
    await SecureStore.deleteItemAsync(TOKEN).catch(() => {});
  }, []);
  const login = useCallback(async (next: string, u: User) => {
    if (u.role !== 'CUSTOMER')
      throw Error('Use a customer/astrologer account, not an administrator account.');
    await SecureStore.setItemAsync(TOKEN, next);
    ref.current = next;
    setToken(next);
    setUser(u);
  }, []);
  const restore = useCallback(async () => {
    setReady(false);
    setError('');
    try {
      const saved = await SecureStore.getItemAsync(TOKEN);
      if (saved) {
        const result = await api<{ user: User }>('/auth/me', { token: saved });
        await login(saved, result.user);
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) await logout();
      else setError(msg(e));
    } finally {
      setReady(true);
    }
  }, [login, logout]);
  useEffect(() => {
    setUnauthorizedHandler((failed) => {
      if (ref.current === failed) void logout();
    });
    void restore();
    return () => setUnauthorizedHandler();
  }, [restore, logout]);
  return (
    <SafeAreaView style={s.safe}>
      <View style={s.bar}>
        <Text style={s.barTitle}>{t('Sri G Vedic Team', 'ಶ್ರೀ ಜಿ ವೇದಿಕ್ ತಂಡ')}</Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => setLang(lang === 'kn' ? 'en' : 'kn')}
          style={s.lang}
        >
          <Text style={s.label}>{lang === 'kn' ? 'English' : 'ಕನ್ನಡ'}</Text>
        </Pressable>
      </View>
      {!ready ? (
        <ActivityIndicator style={{ margin: 40 }} color={c.accent} />
      ) : error ? (
        <Pane>
          <ErrorText value={error} />
          <Button title={t('Retry', 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ')} onPress={() => void restore()} />
          <Button outline title={t('Sign out', 'ಲಾಗ್ ಔಟ್')} onPress={() => void logout()} />
        </Pane>
      ) : token && user ? (
        <Workspace key={token} token={token} user={user} t={t} onLogout={() => void logout()} />
      ) : (
        <Login t={t} onLogin={login} />
      )}
    </SafeAreaView>
  );
}
export default function App() {
  return (
    <SafeAreaProvider>
      <Root />
    </SafeAreaProvider>
  );
}
const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: c.bg },
  scroll: { padding: 20, gap: 13, paddingBottom: 40 },
  bar: {
    paddingHorizontal: 20,
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: c.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  barTitle: { fontSize: 17, fontWeight: '800', color: c.ink, flexShrink: 1 },
  lang: {
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 20,
    paddingVertical: 7,
    paddingHorizontal: 13,
  },
  logo: {
    height: 82,
    width: 82,
    borderRadius: 26,
    backgroundColor: c.accent,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  h1: { fontSize: 28, fontWeight: '800', color: c.ink },
  h2: { fontSize: 19, fontWeight: '700', color: c.ink, marginBottom: 8 },
  body: { fontSize: 15, color: c.ink, lineHeight: 22 },
  muted: { fontSize: 14, color: c.muted, lineHeight: 21 },
  small: { fontSize: 12, color: c.muted, lineHeight: 17 },
  label: { fontSize: 14, fontWeight: '700', color: c.ink },
  card: {
    borderColor: c.border,
    borderWidth: 1,
    borderRadius: 18,
    padding: 16,
    backgroundColor: c.white,
    gap: 9,
  },
  input: {
    backgroundColor: c.white,
    color: c.ink,
    borderColor: c.border,
    borderWidth: 1,
    borderRadius: 11,
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
  },
  button: {
    backgroundColor: c.accent,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    borderRadius: 12,
    padding: 12,
    marginVertical: 3,
  },
  outline: { backgroundColor: 'transparent', borderColor: c.accent, borderWidth: 1 },
  buttonText: { color: c.white, fontSize: 15, fontWeight: '800', textAlign: 'center' },
  error: { backgroundColor: '#FBE1DC', color: '#922E20', padding: 12, borderRadius: 10, lineHeight: 20 },
  pill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
    backgroundColor: c.soft,
  },
  pillText: { fontWeight: '700', fontSize: 12, color: c.ink },
  metrics: { flexDirection: 'row', gap: 8 },
  metric: {
    flex: 1,
    minHeight: 82,
    padding: 10,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 13,
    backgroundColor: c.white,
  },
  metricValue: { fontWeight: '800', fontSize: 26, color: c.accent },
  bubble: {
    alignSelf: 'flex-start',
    maxWidth: '90%',
    borderRadius: 15,
    backgroundColor: c.white,
    padding: 13,
    borderWidth: 1,
    borderColor: c.border,
    gap: 4,
  },
});
