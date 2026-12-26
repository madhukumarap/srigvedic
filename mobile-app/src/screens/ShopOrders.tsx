import React, { useCallback, useRef, useState } from 'react';
import { AppState, Text, View, Pressable, Alert } from 'react-native';
import { useFocusEffect, useRoute, type RouteProp } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { api } from '../api/client';
import type { ShopOrder } from '../api/shop';
import { payForOrder, shopEnabled } from '../api/payments';
import { useApp } from '../context/AppContext';
import { useRootNavigation } from '../navigation/useRootNavigation';
import type { RootStackParamList } from '../types';
import {
  Button,
  Empty,
  ErrorState,
  Heading,
  Loading,
  Notice,
  Screen,
  Status,
  s,
} from '../components/ui';
import RequireAccount from '../components/RequireAccount';
import { money, formatDate, errorMessage } from '../utils/validation';
import { colors as c } from '../theme/colors';

const pending = (x: ShopOrder) =>
  x.paymentMethod === 'RAZORPAY' && ['PENDING', 'AUTHORIZED'].includes(x.paymentStatus);
function Timeline({ row }: { row: ShopOrder }) {
  const { tr } = useApp();
  return (
    <View style={{ gap: 8, backgroundColor: c.background, borderRadius: 14, padding: 14 }}>
      <Text style={s.eyebrow}>SHIPROCKET</Text>
      <Text style={s.cardTitle}>
        {row.shipmentStatus || tr('Waiting for courier', 'ಕೊರಿಯರ್‌ಗಾಗಿ ಕಾಯುತ್ತಿದೆ')}
      </Text>
      {!!row.courier && <Text style={s.body}>{row.courier}</Text>}
      {!!row.awb && (
        <Text selectable style={s.label}>
          AWB · {row.awb}
        </Text>
      )}
      {row.eta && !['DELIVERED', 'RETURNED', 'RETURNING', 'DELIVERY_EXCEPTION'].includes(row.status) && (
        <Text style={s.body}>
          {tr('Expected delivery', 'ನಿರೀಕ್ಷಿತ ವಿತರಣೆ')} · {row.eta.slice(0, 10)}
        </Text>
      )}
      {row.scans?.map((scan, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 12 }}>
          <View style={{ alignItems: 'center', width: 12, paddingTop: 5 }}>
            <View
              style={{
                height: 10,
                width: 10,
                borderRadius: 5,
                backgroundColor: i === 0 ? c.success : c.accent,
              }}
            />
            {i < row.scans.length - 1 && (
              <View style={{ flex: 1, width: 2, backgroundColor: c.border }} />
            )}
          </View>
          <View style={{ flex: 1, gap: 2, paddingBottom: 8 }}>
            <Text style={s.label}>{scan.activity || tr('Courier scan', 'ಕೊರಿಯರ್ ಮಾಹಿತಿ')}</Text>
            {!!scan.location && <Text style={s.body}>{scan.location}</Text>}
            <Text style={s.small}>{scan.date}</Text>
          </View>
        </View>
      ))}
      {!!row.checkedAt && (
        <Text style={s.small}>
          {tr('Last checked', 'ಕೊನೆಯ ಪರಿಶೀಲನೆ')} · {formatDate(row.checkedAt)}
        </Text>
      )}
      {!!row.trackingWarning && <Notice text={row.trackingWarning} />}
    </View>
  );
}
export function OrdersScreen() {
  const { user, token, tr } = useApp(),
    nav = useRootNavigation();
  const route = useRoute<RouteProp<RootStackParamList, 'Orders'>>();
  const [rows, setRows] = useState<ShopOrder[] | null>(null),
    [loading, setLoading] = useState(false),
    [error, setError] = useState('');
  const [open, setOpen] = useState<number | undefined>(route.params?.openId),
    [busy, setBusy] = useState<number | null>(null);
  const active = useRef(false),
    lock = useRef(false),
    selection = useRef(open),
    versions = useRef(0);
  selection.current = open;
  const refresh = useCallback(
    async (focus?: number, silent = false) => {
      if (!token || !active.current) return;
      const version = ++versions.current;
      if (!silent) setLoading(true);
      setError('');
      try {
        const list = await api<ShopOrder[]>('/shop/orders/my', { token });
        if (!active.current || version !== versions.current) return;
        setRows(list);
        const selected = list.find((x) => x.id === focus);
        if (!selected || (!selected.awb && !pending(selected))) return;
        const sync = pending(selected);
        const latest = await api<ShopOrder>(
          '/shop/orders/' + selected.id + (sync ? '/payment-sync' : '/tracking'),
          { token, method: sync ? 'POST' : 'GET' },
        );
        if (active.current && version === versions.current)
          setRows(list.map((x) => (x.id === latest.id ? latest : x)));
      } catch (e) {
        if (active.current && version === versions.current) setError(errorMessage(e));
      } finally {
        if (version === versions.current) setLoading(false);
      }
    },
    [token],
  );
  useFocusEffect(
    useCallback(() => {
      active.current = true;
      const load = () => {
        if (!lock.current && AppState.currentState === 'active') void refresh(selection.current, true);
      };
      void refresh(selection.current);
      const timer = setInterval(load, 60000);
      const sub = AppState.addEventListener('change', (next) => {
        if (next === 'active') load();
      });
      return () => {
        active.current = false;
        versions.current++;
        clearInterval(timer);
        sub.remove();
      };
    }, [refresh]),
  );
  async function pay(row: ShopOrder) {
    if (lock.current || !user || !token) return;
    lock.current = true;
    setBusy(row.id);
    setError('');
    try {
      const result = await payForOrder(row, token, user);
      if (result === 'CAPTURED')
        Alert.alert(tr('Payment received', 'ಪಾವತಿ ಸ್ವೀಕರಿಸಲಾಗಿದೆ'), money(row.total));
    } catch (e) {
      Alert.alert(tr('Check payment status', 'ಪಾವತಿ ಸ್ಥಿತಿ ಪರಿಶೀಲಿಸಿ'), errorMessage(e));
    } finally {
      lock.current = false;
      setBusy(null);
      void refresh(row.id);
    }
  }
  return (
    <Screen refresh={() => void refresh(open)} refreshing={loading && !!rows}>
      <Heading
        title={tr('My orders', 'ನನ್ನ ಆರ್ಡರ್‌ಗಳು')}
        note={tr(
          'Open an order for payment and delivery updates.',
          'ಪಾವತಿ ಮತ್ತು ವಿತರಣೆಯ ಮಾಹಿತಿಗಾಗಿ ಆರ್ಡರ್ ತೆರೆಯಿರಿ.',
        )}
      />
      {!token ? (
        <RequireAccount />
      ) : (
        <>
          {!!error && <ErrorState error={error} retry={() => void refresh(open)} />}
          {!rows && loading ? (
            <Loading />
          ) : rows?.length ? (
            rows.map((row) => {
              const expanded = open === row.id,
                isOnline = row.paymentMethod === 'RAZORPAY';
              const canPay =
                shopEnabled && row.status === 'PENDING' && row.paymentStatus === 'PENDING' && isOnline;
              return (
                <View key={row.id} style={[s.card, { gap: 10 }]}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ expanded }}
                    onPress={() => {
                      const next = expanded ? undefined : row.id;
                      setOpen(next);
                      if (next) void refresh(next, true);
                    }}
                    style={{ gap: 8 }}
                  >
                    <View style={[s.row, { justifyContent: 'space-between' }]}>
                      <Text style={s.cardTitle}>
                        {tr('Order', 'ಆರ್ಡರ್')} #{row.id}
                      </Text>
                      <View style={s.row}>
                        <Text style={s.price}>{money(row.total)}</Text>
                        <Ionicons
                          name={expanded ? 'chevron-up' : 'chevron-down'}
                          size={18}
                          color={c.primary}
                        />
                      </View>
                    </View>
                    <Text style={s.small}>{formatDate(row.createdAt)}</Text>
                    <View style={[s.row, { flexWrap: 'wrap' }]}>
                      <Status value={row.status} />
                      <Status
                        value={
                          row.paymentStatus === 'CAPTURED'
                            ? 'PAID'
                            : isOnline
                              ? 'PAYMENT ' + row.paymentStatus
                              : 'COD'
                        }
                      />
                    </View>
                    <Text style={s.body}>
                      {row.items.map((i) => i.name + ' × ' + i.quantity).join(' · ')}
                    </Text>
                    {!expanded && !!row.shipmentStatus && (
                      <Text style={s.link}>
                        {row.shipmentStatus} · {tr('Track parcel', 'ಪಾರ್ಸೆಲ್ ಟ್ರ್ಯಾಕ್ ಮಾಡಿ')}
                      </Text>
                    )}
                  </Pressable>
                  {expanded && (
                    <>
                      <View style={{ height: 1, backgroundColor: c.border }} />
                      <Text style={s.label}>{tr('Delivery address', 'ವಿತರಣಾ ವಿಳಾಸ')}</Text>
                      <Text style={s.body}>{row.shippingAddress}</Text>
                      <Text selectable style={s.small}>
                        {isOnline ? 'Razorpay' : 'COD'}
                        {row.paymentReference ? ' · ' + row.paymentReference : ''}
                      </Text>
                      {canPay && (
                        <>
                          <Notice
                            text={
                              tr('Reserved until ', 'ಕಾಯ್ದಿರಿಸಿದ ಸಮಯ ') +
                              formatDate(row.expiresAt) +
                              tr(
                                '. If debited, check status before retrying.',
                                ' • ಪಾವತಿಸಿದ್ದರೆ ಸ್ಥಿತಿ ಪರಿಶೀಲಿಸಿ.',
                              )
                            }
                          />
                          <Button
                            title={tr('Continue payment', 'ಪಾವತಿ ಮುಂದುವರಿಸಿ') + ' · ' + money(row.total)}
                            disabled={busy !== null || loading}
                            loading={busy === row.id}
                            onPress={() => void pay(row)}
                          />
                        </>
                      )}
                      {['AUTHORIZED', 'REVIEW'].includes(row.paymentStatus) && (
                        <Notice
                          text={tr(
                            'Payment under review. Do not pay again. Contact support if this persists.',
                            'ಪಾವತಿ ಪರಿಶೀಲನೆಯಲ್ಲಿದೆ. ಮತ್ತೆ ಪಾವತಿಸಬೇಡಿ.',
                          )}
                        />
                      )}
                      {row.paymentStatus === 'EXPIRED' && (
                        <Notice
                          text={tr(
                            'Reservation expired. Contact support if money was debited.',
                            'ಕಾಯ್ದಿರಿಸಿದ ಸಮಯ ಮುಗಿದಿದೆ. ಹಣ ಕಡಿತವಾದರೆ ಸಂಪರ್ಕಿಸಿ.',
                          )}
                        />
                      )}
                      {!!row.shipmentStatus && <Timeline row={row} />}
                      {(!!row.awb || pending(row)) && (
                        <Button
                          outline
                          icon="refresh-outline"
                          disabled={busy !== null || loading}
                          title={
                            row.awb
                              ? tr('Refresh tracking', 'ಟ್ರ್ಯಾಕಿಂಗ್ ನವೀಕರಿಸಿ')
                              : tr('Check payment status', 'ಪಾವತಿ ಸ್ಥಿತಿ ಪರಿಶೀಲಿಸಿ')
                          }
                          onPress={() => void refresh(row.id)}
                        />
                      )}
                    </>
                  )}
                </View>
              );
            })
          ) : rows && !error ? (
            <Empty
              title={tr('No orders yet', 'ಇನ್ನೂ ಆರ್ಡರ್‌ಗಳಿಲ್ಲ')}
              action={tr('Browse products', 'ಉತ್ಪನ್ನಗಳನ್ನು ನೋಡಿ')}
              onPress={() => nav.navigate('Catalog', { module: 'products' })}
            />
          ) : null}
        </>
      )}
    </Screen>
  );
}
