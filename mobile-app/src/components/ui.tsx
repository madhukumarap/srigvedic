import React, { ReactNode, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  View,
  ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors as c } from '../theme/colors';
import { ApiRecord } from '../types';
import { imageUri } from '../api/client';
import { money, nameOf } from '../utils/validation';
import { useApp } from '../context/AppContext';

export type IconName = React.ComponentProps<typeof Ionicons>['name'];
export function Screen({
  children,
  refresh,
  refreshing = false,
  style,
  auth = false,
}: {
  children: ReactNode;
  refresh?: () => void;
  refreshing?: boolean;
  style?: ViewStyle;
  auth?: boolean;
}) {
  return (
    <SafeAreaView
      edges={auth ? ['top', 'bottom', 'left', 'right'] : ['left', 'right']}
      style={{ flex: 1, backgroundColor: c.background }}
    >
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[s.screen, style]}
          showsVerticalScrollIndicator={false}
          refreshControl={
            refresh ? (
              <RefreshControl
                refreshing={refreshing}
                onRefresh={refresh}
                tintColor={c.primary}
                colors={[c.primary]}
              />
            ) : undefined
          }
        >
          <View style={s.content}>{children}</View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
export function Heading({ title, note, eyebrow }: { title: string; note?: string; eyebrow?: string }) {
  return (
    <View style={{ gap: 5, marginBottom: 20 }}>
      {eyebrow ? <Text style={s.eyebrow}>{eyebrow}</Text> : null}
      <Text accessibilityRole="header" style={s.heading}>
        {title}
      </Text>
      {note ? <Text style={s.body}>{note}</Text> : null}
    </View>
  );
}
export function Section({
  title,
  action,
  onPress,
}: {
  title: string;
  action?: string;
  onPress?: () => void;
}) {
  return (
    <View style={s.section}>
      <Text accessibilityRole="header" style={s.sectionTitle}>
        {title}
      </Text>
      {action && onPress ? (
        <Pressable accessibilityRole="button" onPress={onPress} hitSlop={8}>
          <Text style={s.link}>{action} ›</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
export function Button({
  title,
  onPress,
  loading,
  disabled,
  outline,
  icon,
  style,
}: {
  title: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  outline?: boolean;
  icon?: IconName;
  style?: ViewStyle;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!(disabled || loading), busy: !!loading }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        s.button,
        outline && s.outline,
        (disabled || loading) && { opacity: 0.58 },
        pressed && { opacity: 0.78 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={outline ? c.primary : c.white} />
      ) : (
        <>
          {icon && <Ionicons name={icon} size={19} color={outline ? c.primary : c.white} />}
          <Text style={[s.buttonText, outline && { color: c.primary }]}>{title}</Text>
        </>
      )}
    </Pressable>
  );
}
export function Field({ label, hint, ...props }: TextInputProps & { label: string; hint?: string }) {
  return (
    <View style={{ marginBottom: 15, gap: 6 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor="#9B8B79"
        {...props}
        style={[s.input, props.multiline && { minHeight: 100, textAlignVertical: 'top' }, props.style]}
      />
      {hint ? <Text style={s.small}>{hint}</Text> : null}
    </View>
  );
}
export function Notice({ text, danger = false }: { text: string; danger?: boolean }) {
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[s.notice, { backgroundColor: danger ? c.dangerBg : c.tealBg }]}
    >
      <Ionicons
        name={danger ? 'alert-circle-outline' : 'information-circle-outline'}
        size={22}
        color={danger ? c.danger : c.teal}
      />
      <Text style={{ flex: 1, lineHeight: 20, color: danger ? c.danger : c.teal, fontSize: 13 }}>
        {text}
      </Text>
    </View>
  );
}
export function Loading({ label }: { label?: string }) {
  const { tr } = useApp();
  return (
    <View style={s.state}>
      <ActivityIndicator color={c.primary} size="large" />
      <Text style={s.body}>{label || tr('Loading…', 'ಲೋಡ್ ಆಗುತ್ತಿದೆ…')}</Text>
    </View>
  );
}
export function ErrorState({ error, retry }: { error: string; retry: () => void }) {
  const { tr } = useApp();
  return (
    <View style={{ gap: 10, marginVertical: 12 }}>
      <Notice danger text={error} />
      <Button outline icon="refresh-outline" title={tr('Try again', 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ')} onPress={retry} />
    </View>
  );
}
export function Empty({
  title,
  note,
  icon = 'leaf-outline',
  action,
  onPress,
}: {
  title: string;
  note?: string;
  icon?: IconName;
  action?: string;
  onPress?: () => void;
}) {
  return (
    <View style={[s.card, s.state]}>
      <View style={s.iconCircle}>
        <Ionicons name={icon} size={30} color={c.primary} />
      </View>
      <Text style={[s.cardTitle, { textAlign: 'center' }]}>{title}</Text>
      {note && <Text style={[s.body, { textAlign: 'center' }]}>{note}</Text>}
      {action && onPress && <Button title={action} onPress={onPress} outline />}
    </View>
  );
}
export function Picture({
  uri,
  icon = 'flower-outline',
  height = 78,
  width = 78,
  radius = 14,
}: {
  uri?: unknown;
  icon?: IconName;
  height?: number;
  width?: number | string;
  radius?: number;
}) {
  const src = imageUri(uri);
  const [failed, setFailed] = useState(false);
  return (
    <View
      style={{
        height,
        width: width as ViewStyle['width'],
        borderRadius: radius,
        overflow: 'hidden',
        backgroundColor: c.pale,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {src && !failed ? (
        <Image
          source={{ uri: src }}
          style={{ height: '100%', width: '100%' }}
          resizeMode="cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <Ionicons name={icon} size={height > 120 ? 55 : 29} color={c.accent} />
      )}
    </View>
  );
}
export function RecordCard({
  item,
  onPress,
  icon = 'flower-outline',
  subtitle,
  price,
}: {
  item: ApiRecord;
  onPress: () => void;
  icon?: IconName;
  subtitle?: string;
  price?: unknown;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [s.card, s.record, pressed && { opacity: 0.8 }]}
    >
      <Picture key={String(item.imageUrl)} uri={item.imageUrl} icon={icon} />
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={s.cardTitle} numberOfLines={2}>
          {nameOf(item)}
        </Text>
        {subtitle || item.description || item.category ? (
          <Text numberOfLines={2} style={s.small}>
            {subtitle || item.description || item.category}
          </Text>
        ) : null}
        {price !== undefined && price !== null ? <Text style={s.price}>{money(price)}</Text> : null}
      </View>
      <Ionicons name="chevron-forward" size={18} color={c.muted} />
    </Pressable>
  );
}
export function Choice({
  title,
  subtitle,
  selected,
  onPress,
}: {
  title: string;
  subtitle?: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[s.card, s.record, selected && { borderColor: c.primary, backgroundColor: '#FFF9F2' }]}
    >
      <Ionicons
        name={selected ? 'radio-button-on' : 'radio-button-off'}
        size={23}
        color={selected ? c.primary : c.muted}
      />
      <View style={{ flex: 1 }}>
        <Text style={s.cardTitle}>{title}</Text>
        {subtitle && <Text style={s.body}>{subtitle}</Text>}
      </View>
    </Pressable>
  );
}
export function Chip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[s.chip, active && { backgroundColor: c.primary, borderColor: c.primary }]}
    >
      <Text style={{ color: active ? c.white : c.primary, fontWeight: '700', fontSize: 13 }}>
        {label}
      </Text>
    </Pressable>
  );
}
export function Status({ value }: { value: string }) {
  const { tr } = useApp();
  const normalized = value?.toUpperCase() || 'UNKNOWN';
  const positive = ['CONFIRMED', 'PAID', 'CAPTURED', 'AUTHORIZED'].includes(normalized);
  const label =
    normalized === 'PENDING'
      ? tr('Pending', 'ಬಾಕಿ')
      : normalized === 'CONFIRMED'
        ? tr('Confirmed', 'ದೃಢಪಟ್ಟಿದೆ')
        : normalized.replaceAll('_', ' ');
  return (
    <View
      style={{
        alignSelf: 'flex-start',
        paddingHorizontal: 9,
        paddingVertical: 5,
        borderRadius: 8,
        backgroundColor: positive ? c.successBg : c.pale,
      }}
    >
      <Text style={{ fontWeight: '700', fontSize: 11, color: positive ? c.success : c.primaryDark }}>
        {label}
      </Text>
    </View>
  );
}
export const s = StyleSheet.create({
  screen: { flexGrow: 1, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 32 },
  content: { width: '100%', maxWidth: 680, alignSelf: 'center' },
  heading: { fontSize: 30, fontWeight: '800', color: c.text, letterSpacing: -0.7, lineHeight: 38 },
  eyebrow: { fontSize: 12, fontWeight: '800', color: c.accent, letterSpacing: 1.4 },
  body: { fontSize: 14, color: c.muted, lineHeight: 21 },
  small: { fontSize: 12, color: c.muted, lineHeight: 17 },
  label: { fontSize: 14, fontWeight: '700', color: c.text },
  link: { color: c.primary, fontWeight: '700', fontSize: 13 },
  section: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 24,
    marginBottom: 13,
  },
  sectionTitle: { fontSize: 20, fontWeight: '800', color: c.text, flexShrink: 1 },
  card: {
    backgroundColor: c.surface,
    borderColor: c.border,
    borderWidth: 1,
    borderRadius: 18,
    padding: 15,
    marginBottom: 11,
  },
  cardTitle: { fontSize: 16, fontWeight: '700', color: c.text, lineHeight: 21 },
  record: { flexDirection: 'row', alignItems: 'center', gap: 13 },
  price: { fontSize: 17, color: c.primary, fontWeight: '800' },
  button: {
    minHeight: 50,
    backgroundColor: c.primary,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
    marginVertical: 5,
  },
  buttonText: { fontSize: 15, fontWeight: '800', color: c.white, textAlign: 'center', flexShrink: 1 },
  outline: { backgroundColor: 'transparent', borderWidth: 1, borderColor: c.primary },
  input: {
    fontSize: 16,
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 13,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 50,
    color: c.text,
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    borderRadius: 13,
    padding: 13,
    marginVertical: 9,
  },
  state: { padding: 26, alignItems: 'center', justifyContent: 'center', gap: 12, minHeight: 150 },
  iconCircle: {
    height: 60,
    width: 60,
    borderRadius: 20,
    backgroundColor: c.pale,
    justifyContent: 'center',
    alignItems: 'center',
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  divider: { height: 1, backgroundColor: c.border, marginVertical: 13 },
});
