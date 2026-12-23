import React, { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRootNavigation } from '../navigation/useRootNavigation';
import { Module, modules, homeModules } from '../navigation/modules';
import { useApp } from '../context/AppContext';
import { api } from '../api/client';
import { endpoints } from '../api/endpoints';
import { useResource } from '../api/useResource';
import { HomeData, Panchanga } from '../types';
import {
  Button,
  Empty,
  ErrorState,
  Field,
  Heading,
  Loading,
  Notice,
  RecordCard,
  Screen,
  Section,
  s,
} from '../components/ui';
import { colors as c } from '../theme/colors';
import { formatDate } from '../utils/validation';
import { LinkList } from './VedicScreens';

function useOpenModule() {
  const nav = useRootNavigation();
  return (key: Module['key']) => {
    if (key === 'panchanga') nav.navigate('Panchanga');
    else if (key === 'astrology') nav.navigate('Astrology');
    else if (key === 'rooms') nav.navigate('RoomSearch');
    else if (key === 'poojaPrograms') nav.navigate('PoojaPrograms');
    else if (key === 'learning') nav.navigate('Learning');
    else if (key === 'templeServices') nav.navigate('TempleServices');
    else if (key === 'community') nav.navigate('Community');
    else if (key === 'eventArrangement' || key === 'vastu')
      nav.navigate('ServiceRequest', { kind: key === 'vastu' ? 'VASTU' : 'EVENT' });
    else nav.navigate('Catalog', { module: key });
  };
}
function ModuleGrid({ items = modules }: { items?: Module[] }) {
  const { tr } = useApp();
  const open = useOpenModule();
  return (
    <View style={styles.grid}>
      {items.map((m) => (
        <Pressable
          key={m.key}
          accessibilityRole="button"
          onPress={() => open(m.key)}
          style={({ pressed }) => [styles.tile, pressed && { opacity: 0.7 }]}
        >
          <View style={[styles.tileIcon, { backgroundColor: m.bg }]}>
            <Ionicons name={m.icon} size={25} color={m.fg} />
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={styles.tileTitle}>{tr(m.en, m.kn)}</Text>
          </View>
          <Ionicons name="chevron-forward" size={15} color={c.muted} />
        </Pressable>
      ))}
    </View>
  );
}
function PanchangaCard({ data, onPress }: { data: Panchanga | null | undefined; onPress: () => void }) {
  const { tr } = useApp();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.hero}>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: '#E7BC7D', fontWeight: '800', fontSize: 12, letterSpacing: 1.2 }}>
            {tr('TODAY’S PANCHANGA', 'ಇಂದಿನ ಪಂಚಾಂಗ')}
          </Text>
          <Text style={styles.heroTitle}>
            {data?.tithi || tr('Daily Vedic calendar', 'ದೈನಂದಿನ ವೇದಿಕ ಪಂಚಾಂಗ')}
          </Text>
          <Text style={{ color: '#EADACB', fontSize: 14, lineHeight: 21 }}>
            {data?.nakshatra || tr('View the daily Vedic calendar', 'ದೈನಂದಿನ ವೇದಿಕ ಪಂಚಾಂಗ ನೋಡಿ')}
          </Text>
        </View>
        <View style={styles.sun}>
          <Ionicons name="sunny-outline" size={45} color="#F1CC83" />
        </View>
      </View>
      <View style={{ height: 1, backgroundColor: '#986759', marginVertical: 15 }} />
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Text style={{ color: '#F4E4D3', fontSize: 13 }}>
          {data?.sunrise
            ? tr('Sunrise: ', 'ಸೂರ್ಯೋದಯ: ') + data.sunrise
            : tr('Daily almanac', 'ದೈನಂದಿನ ಪಂಚಾಂಗ')}
        </Text>
        <Ionicons name="arrow-forward" size={20} color="#F1CC83" />
      </View>
    </Pressable>
  );
}
export function HomeScreen() {
  const { user, tr, lang, setLang } = useApp();
  const nav = useRootNavigation();
  const load = useCallback((signal: AbortSignal) => api<HomeData>(endpoints.home, { signal }), []);
  const r = useResource(load);
  return (
    <Screen refresh={() => void r.refresh()} refreshing={r.loading && !!r.data}>
      <View style={[s.row, { justifyContent: 'space-between', marginBottom: 17 }]}>
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={s.body}>
            {tr('Namaskara', 'ನಮಸ್ಕಾರ')}
            {user?.name ? ', ' + user.name.split(' ')[0] : ''}
          </Text>
          <Text style={styles.brand}>{tr('Sri G Vedic', 'ಶ್ರೀ ಜಿ ವೇದಿಕ್')}</Text>
        </View>
        <Pressable
          accessibilityLabel={tr('Change language', 'ಭಾಷೆ ಬದಲಿಸಿ')}
          accessibilityRole="button"
          onPress={() => setLang(lang === 'en' ? 'kn' : 'en')}
          style={styles.language}
        >
          <Text style={{ color: c.primary, fontWeight: '800' }}>{lang === 'en' ? 'ಕನ್ನಡ' : 'EN'}</Text>
        </Pressable>
      </View>
      {r.error && <ErrorState error={r.error} retry={() => void r.refresh()} />}
      {r.loading && !r.data ? (
        <Loading />
      ) : (
        <PanchangaCard data={r.data?.panchanga} onPress={() => nav.navigate('Panchanga')} />
      )}
      <Section title={tr('Explore your tradition', 'ನಿಮ್ಮ ಸಂಪ್ರದಾಯ ಅನ್ವೇಷಿಸಿ')} />
      <ModuleGrid items={homeModules} />
      <Section title={tr('Campaigns', 'ಅಭಿಯಾನಗಳು')} />
      <LinkList kind="CAMPAIGN" />
    </Screen>
  );
}
export function ExploreScreen() {
  const { tr } = useApp();
  const [query, setQuery] = useState('');
  const filtered = [
    ...homeModules,
    ...modules.filter((m) => !homeModules.some((h) => h.key === m.key)),
  ].filter((m) => (m.en + ' ' + m.kn).toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <Screen>
      <Heading
        title={tr('Explore', 'ಅನ್ವೇಷಿಸಿ')}
        note={tr(
          'Discover Vedic knowledge, temples and services.',
          'ವೇದಿಕ ಜ್ಞಾನ, ದೇವಸ್ಥಾನ ಮತ್ತು ಸೇವೆಗಳನ್ನು ಅನ್ವೇಷಿಸಿ.',
        )}
      />
      <Field
        label={tr('Search services', 'ಸೇವೆಗಳನ್ನು ಹುಡುಕಿ')}
        placeholder={tr('Pooja, temples, books…', 'ಪೂಜೆ, ದೇವಸ್ಥಾನ, ಪುಸ್ತಕಗಳು…')}
        value={query}
        onChangeText={setQuery}
      />
      {filtered.length ? (
        <ModuleGrid items={filtered} />
      ) : (
        <Empty title={tr('No matching services', 'ಹೊಂದಿಕೆಯಾಗುವ ಸೇವೆಗಳಿಲ್ಲ')} />
      )}
    </Screen>
  );
}
export function PanchangaScreen() {
  const { tr } = useApp();
  const load = useCallback(
    (signal: AbortSignal) => api<Panchanga | null>(endpoints.panchanga, { signal }),
    [],
  );
  const r = useResource(load);
  const p = r.data && r.data.published !== false ? r.data : null;
  const fields: [string, string, string][] = [
    ['tithi', 'Tithi', 'ತಿಥಿ'],
    ['nakshatra', 'Nakshatra', 'ನಕ್ಷತ್ರ'],
    ['paksha', 'Paksha', 'ಪಕ್ಷ'],
    ['yoga', 'Yoga', 'ಯೋಗ'],
    ['karana', 'Karana', 'ಕರಣ'],
    ['sunrise', 'Sunrise', 'ಸೂರ್ಯೋದಯ'],
    ['sunset', 'Sunset', 'ಸೂರ್ಯಾಸ್ತ'],
    ['rahuKalam', 'Rahu Kalam', 'ರಾಹುಕಾಲ'],
  ];
  return (
    <Screen refresh={() => void r.refresh()} refreshing={r.loading && !!r.data}>
      <Heading
        title={tr('Today’s Panchanga', 'ಇಂದಿನ ಪಂಚಾಂಗ')}
        note={p?.date ? formatDate(p.date, true) : undefined}
      />
      {r.loading && !r.data ? (
        <Loading />
      ) : r.error ? (
        <ErrorState error={r.error} retry={() => void r.refresh()} />
      ) : p ? (
        <>
          <PanchangaCard data={p} onPress={() => void r.refresh()} />
          <View style={s.card}>
            {fields
              .filter(([k]) => typeof p[k] === 'string' && p[k])
              .map(([k, en, kn]) => (
                <View
                  key={k}
                  style={{
                    paddingVertical: 11,
                    borderBottomWidth: 1,
                    borderBottomColor: c.border,
                    gap: 5,
                  }}
                >
                  <Text style={s.small}>{tr(en, kn)}</Text>
                  <Text style={s.cardTitle}>{String(p[k])}</Text>
                </View>
              ))}
          </View>
        </>
      ) : (
        <Empty
          icon="sunny-outline"
          title={tr('Panchanga not published yet', 'ಪಂಚಾಂಗ ಇನ್ನೂ ಪ್ರಕಟವಾಗಿಲ್ಲ')}
          note={tr('Please check again later.', 'ದಯವಿಟ್ಟು ನಂತರ ಮತ್ತೆ ನೋಡಿ.')}
        />
      )}
    </Screen>
  );
}
const styles = StyleSheet.create({
  brand: { fontSize: 29, fontWeight: '800', color: c.primaryDark, letterSpacing: -0.6 },
  language: {
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  hero: { backgroundColor: c.primaryDark, borderRadius: 23, padding: 20, overflow: 'hidden' },
  heroTitle: { color: c.white, fontSize: 25, fontWeight: '800', marginVertical: 8, lineHeight: 31 },
  sun: {
    height: 79,
    width: 79,
    borderRadius: 40,
    borderWidth: 1,
    borderColor: '#B38456',
    backgroundColor: '#754536',
    alignItems: 'center',
    justifyContent: 'center',
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10 },
  tile: {
    width: '48%',
    minHeight: 110,
    borderRadius: 17,
    padding: 12,
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.border,
    gap: 8,
    flexDirection: 'column',
  },
  tileIcon: { width: 43, height: 43, borderRadius: 13, justifyContent: 'center', alignItems: 'center' },
  tileTitle: { fontWeight: '800', fontSize: 14, color: c.text, lineHeight: 19 },
});
