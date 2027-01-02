import { Alert } from '../components/StyledAlert';
import React, { useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { api } from '../api/client';
import { catalogPath } from '../api/endpoints';
import { useResource } from '../api/useResource';
import { useApp } from '../context/AppContext';
import { ApiRecord, RootStackParamList } from '../types';
import {
  Button,
  Empty,
  ErrorState,
  Field,
  Heading,
  Loading,
  Picture,
  RecordCard,
  Screen,
  Section,
  s,
} from '../components/ui';
import { getModule } from '../navigation/modules';
import { formatDate, money, nameOf } from '../utils/validation';
import { colors as c } from '../theme/colors';

export function CatalogScreen({
  route,
  navigation,
}: NativeStackScreenProps<RootStackParamList, 'Catalog'>) {
  const { module, temple } = route.params;
  const { tr } = useApp();
  const config = getModule(module);
  const [query, setQuery] = useState('');
  const load = useCallback(
    (signal: AbortSignal) => api<ApiRecord[]>(catalogPath(module, temple?.id), { signal }),
    [module, temple?.id],
  );
  const r = useResource(load);
  const items = Array.isArray(r.data) ? r.data : [];
  const filtered = items
    .filter(
      (x) => !temple || module !== 'poojas' || !x.templeId || Number(x.templeId) === Number(temple.id),
    )
    .filter((x) =>
      [nameOf(x), x.description, x.category, x.address, x.location]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
    );
  return (
    <Screen refresh={() => void r.refresh()} refreshing={r.loading && !!r.data}>
      <Heading title={tr(config.en, config.kn)} note={temple ? nameOf(temple) : undefined} />
      <Field
        label={tr('Search', 'ಹುಡುಕಿ')}
        value={query}
        onChangeText={setQuery}
        placeholder={tr('Search by name…', 'ಹೆಸರಿನಿಂದ ಹುಡುಕಿ…')}
      />
      {r.loading && !r.data ? (
        <Loading />
      ) : r.error ? (
        <ErrorState error={r.error} retry={() => void r.refresh()} />
      ) : filtered.length ? (
        filtered.map((item) => (
          <RecordCard
            key={String(item.id)}
            item={item}
            icon={config.icon}
            price={item.price}
            subtitle={module === 'events' && item.startsAt ? formatDate(item.startsAt) : undefined}
            onPress={() => navigation.navigate('Details', { module, item, temple })}
          />
        ))
      ) : (
        <Empty
          icon={config.icon}
          title={
            query
              ? tr('No matching results', 'ಹೊಂದಿಕೆಯಾಗುವ ಫಲಿತಾಂಶಗಳಿಲ್ಲ')
              : tr('Nothing published yet', 'ಇನ್ನೂ ಏನೂ ಪ್ರಕಟವಾಗಿಲ್ಲ')
          }
        />
      )}
    </Screen>
  );
}
export function DetailsScreen({
  route,
  navigation,
}: NativeStackScreenProps<RootStackParamList, 'Details'>) {
  const { module, item, temple } = route.params;
  const { tr, addToCart } = useApp();
  const config = getModule(module);
  const fields: [string, unknown][] = [
    [tr('Temple', 'ದೇವಸ್ಥಾನ'), item.templeName],
    [tr('Purohith', 'ಪುರೋಹಿತರು'), item.panditName],
    [tr('Materials', 'ಸಾಮಗ್ರಿಗಳು'), item.materials],
    [tr('Instructions', 'ಸೂಚನೆಗಳು'), item.instructions],
    [tr('Timings', 'ಸಮಯ'), item.timings],
    [tr('Seva', 'ಸೇವೆ'), item.seva],
    [tr('Provider', 'ಸೇವಾದಾರರು'), item.teacher || item.panditName ? null : item.providedBy],
    [
      tr('Experience', 'ಅನುಭವ'),
      item.experienceYears == null ? null : String(item.experienceYears) + ' ' + tr('years', 'ವರ್ಷಗಳು'),
    ],
    [tr('City', 'ನಗರ'), item.providerCity],
    [tr('Languages', 'ಭಾಷೆಗಳು'), item.providerLanguages],
    [
      tr('Course fee', 'ಕೋರ್ಸ್ ಶುಲ್ಕ'),
      module === 'courses' && item.fee != null
        ? Number(item.fee) > 0
          ? '₹' + String(item.fee) + ' · ' + tr('Pay after acceptance', 'ಅನುಮೋದನೆಯ ನಂತರ ಪಾವತಿಸಿ')
          : tr('Free', 'ಉಚಿತ')
        : null,
    ],
    [tr('Teacher', 'ಶಿಕ್ಷಕರು'), item.teacher],
    [tr('Language', 'ಭಾಷೆ'), item.language],
    [tr('Class mode', 'ತರಗತಿಯ ವಿಧಾನ'), item.mode],
    [tr('Syllabus', 'ಪಠ್ಯಕ್ರಮ'), item.syllabus],
    [
      tr('Batches', 'ಬ್ಯಾಚ್‌ಗಳು'),
      Array.isArray(item.batches)
        ? item.batches
            .map((b) => b.name + ' · ' + b.schedule + ' · ' + b.capacity + ' ' + tr('seats', 'ಸ್ಥಾನಗಳು'))
            .join('\n')
        : null,
    ],
    [tr('Minutes', 'ನಿಮಿಷಗಳು'), item.durationMinutes ? String(item.durationMinutes) : null],
    [tr('Category', 'ವರ್ಗ'), item.category],
    [tr('Location', 'ಸ್ಥಳ'), item.location || item.address],
    [tr('Starts', 'ಪ್ರಾರಂಭ'), item.startsAt ? formatDate(item.startsAt) : null],
    [tr('Duration', 'ಅವಧಿ'), item.duration],
    [tr('Author', 'ಲೇಖಕ'), item.author],
    [tr('Contact', 'ಸಂಪರ್ಕ'), item.phone || item.email],
  ];
  return (
    <Screen>
      <Picture uri={item.imageUrl} icon={config.icon} height={205} width="100%" radius={23} />
      <View style={{ marginTop: 20 }}>
        <Heading eyebrow={tr(config.en, config.kn)} title={nameOf(item)} />
        {(item.price ?? item.fee) != null && (
          <Text style={{ fontSize: 25, fontWeight: '800', color: c.primary, marginBottom: 15 }}>
            {money(item.price ?? item.fee)}
          </Text>
        )}
        {typeof (item.description || item.details) === 'string' && (
          <Text style={{ fontSize: 16, lineHeight: 25, color: c.text, marginBottom: 20 }}>
            {item.description || String(item.details)}
          </Text>
        )}
      </View>
      {fields.some(([, value]) => typeof value === 'string' && value) && (
        <View style={s.card}>
          {fields
            .filter(([, value]) => typeof value === 'string' && value)
            .map(([label, value]) => (
              <View key={label} style={{ paddingVertical: 8, gap: 3 }}>
                <Text style={s.small}>{label}</Text>
                <Text style={s.cardTitle}>{String(value)}</Text>
              </View>
            ))}
        </View>
      )}
      <View style={{ marginTop: 12 }}>
        {module === 'products' && (
          <>
            <Button
              icon="bag-add-outline"
              title={tr('Add to cart', 'ಕಾರ್ಟ್‌ಗೆ ಸೇರಿಸಿ')}
              onPress={() => {
                addToCart(item);
                Alert.alert(tr('Added to your cart', 'ಕಾರ್ಟ್‌ಗೆ ಸೇರಿಸಲಾಗಿದೆ'), nameOf(item));
              }}
            />
            <Button
              outline
              title={tr('View cart', 'ಕಾರ್ಟ್ ನೋಡಿ')}
              onPress={() => navigation.navigate('Main', { screen: 'Cart' })}
            />
          </>
        )}
        {module === 'pandits' && (
          <Button
            title={tr('Request this purohit', 'ಈ ಪುರೋಹಿತರನ್ನು ವಿನಂತಿಸಿ')}
            onPress={() => navigation.navigate('ServiceRequest', { kind: 'POOJA', pandit: item })}
          />
        )}
        {['courses', 'publications', 'services', 'events'].includes(module) && (
          <Button
            icon="calendar-outline"
            title={
              module === 'courses'
                ? tr('Request enrolment', 'ನೋಂದಣಿ ವಿನಂತಿಸಿ')
                : module === 'events'
                  ? tr('Request a place', 'ಸ್ಥಳ ವಿನಂತಿಸಿ')
                  : module === 'publications'
                    ? tr('Enquire about this book', 'ಪುಸ್ತಕದ ಬಗ್ಗೆ ವಿಚಾರಿಸಿ')
                    : tr('Request this service', 'ಈ ಸೇವೆ ವಿನಂತಿಸಿ')
            }
            onPress={() =>
              navigation.navigate('ServiceRequest', {
                kind:
                  module === 'courses'
                    ? 'COURSE'
                    : module === 'publications'
                      ? 'PUBLICATION'
                      : module === 'events'
                        ? 'COMMUNITY_EVENT'
                        : 'SERVICE',
                title: nameOf(item),
                ...(module === 'courses'
                  ? { courseId: item.id, batches: Array.isArray(item.batches) ? item.batches : [] }
                  : {}),
              })
            }
          />
        )}
        {module === 'poojas' && (
          <Button
            icon="calendar-outline"
            title={tr('Book pooja', 'ಪೂಜೆ ಬುಕ್ ಮಾಡಿ')}
            onPress={() => navigation.navigate('PoojaBooking', { pooja: item, temple })}
          />
        )}
        {module === 'temples' && (
          <>
            <Button
              title={tr('Request temple seva', 'ದೇವಸ್ಥಾನ ಸೇವೆ ವಿನಂತಿಸಿ')}
              onPress={() =>
                navigation.navigate('ServiceRequest', {
                  kind: 'SERVICE',
                  templeId: item.id,
                  title: nameOf(item),
                })
              }
            />
            <Section title={tr('Plan your visit', 'ನಿಮ್ಮ ಭೇಟಿಯನ್ನು ಯೋಜಿಸಿ')} />
            <Button
              icon="flame-outline"
              title={tr('Explore poojas', 'ಪೂಜೆಗಳನ್ನು ಅನ್ವೇಷಿಸಿ')}
              onPress={() => navigation.navigate('Catalog', { module: 'poojas', temple: item })}
            />
            <Button
              icon="bed-outline"
              outline
              title={tr('Find available rooms', 'ಲಭ್ಯವಿರುವ ಕೊಠಡಿ ಹುಡುಕಿ')}
              onPress={() => navigation.navigate('RoomSearch', { temple: item })}
            />
            <Button
              icon="people-outline"
              outline
              title={tr('Temple pandits', 'ದೇವಸ್ಥಾನದ ಪಂಡಿತರು')}
              onPress={() => navigation.navigate('Catalog', { module: 'pandits', temple: item })}
            />
          </>
        )}
      </View>
    </Screen>
  );
}
