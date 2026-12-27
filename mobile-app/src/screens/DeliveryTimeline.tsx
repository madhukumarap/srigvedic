import React, { useCallback, useRef, useState } from 'react';
import { Text, View, AppState } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { api } from '../api/client';
import { s } from '../components/ui';
import { colors as c } from '../theme/colors';
import { useApp } from '../context/AppContext';
import { errorMessage } from '../utils/validation';

type Scan = { activity: string; location: string; date: string };
type Order = {
  id: number;
  status: string;
  total: number | string;
  paymentMethod: string;
  shippingAddress: string;
  items: { name: string; quantity: number }[];
  awb?: string | null;
  courier?: string | null;
  shipmentStatus?: string | null;
  eta?: string | null;
  scans?: Scan[];
};

export function useDeliveryOrders(token: string) {
  const [data, setData] = useState<Order[] | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const trigger = useRef<() => void>(() => {});
  useFocusEffect(useCallback(() => {
    if (!token) { setData(null); setLoading(false); return; }
    let disposed = false;
    let current: AbortController | null = null;
    async function read(manual = false) {
      if (disposed || current || AppState.currentState === 'background') return;
      const ctrl = new AbortController();
      current = ctrl;
      if (manual) setLoading(true);
      try {
        const list = await api<Order[]>('/shop/orders/my', {token, signal:ctrl.signal});
        if (!disposed) {
          if (!Array.isArray(list)) throw new Error('Expected the sample order list.');
          setData(list);
          setError('');
        }
      } catch (e) {
        if (!disposed) setError(errorMessage(e));
      } finally {
        current = null;
        if (!disposed) setLoading(false);
      }
    }
    trigger.current = () => void read(true);
    void read();
    const timer = setInterval(() => void read(), 2000);
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') void read();
    });
    return () => {
      disposed = true;
      current?.abort();
      clearInterval(timer);
      listener.remove();
    };
  }, [token]));
  return {data, error, loading, refresh: () => trigger.current()};
}

export function DeliveryTimeline({order}: {order: Order}) {
  const {tr} = useApp();
  const scans = order.scans || [];
  const done = ['RETURNED','RETURNING','DELIVERED','DELIVERY_EXCEPTION'].includes(order.status);
  return (
    <View style={{backgroundColor:c.background,borderRadius:14,padding:14,gap:8,marginVertical:8}}>
      <Text style={s.eyebrow}>{tr('DELIVERY UPDATES','ವಿತರಣಾ ಮಾಹಿತಿ')}</Text>
      <Text accessibilityLiveRegion="polite" style={s.cardTitle}>
        {order.shipmentStatus || tr('Order placed','ಆರ್ಡರ್ ಮಾಡಲಾಗಿದೆ')}
      </Text>
      {order.awb ? (
        <Text selectable style={s.body}>{order.courier} · {order.awb}</Text>
      ) : <Text style={s.body}>{tr('Waiting for courier assignment','ಕೊರಿಯರ್ ನಿಯೋಜನೆಗೆ ಕಾಯುತ್ತಿದೆ')}</Text>}
      {!done && !!order.eta && <Text style={s.small}>{tr('Expected','ನಿರೀಕ್ಷಿತ')} · {order.eta.slice(0,10)}</Text>}
      {scans.map((scan,i) => (
        <View style={{flexDirection:'row',gap:12}} key={scan.date+scan.activity}>
          <View style={{width:12,alignItems:'center',paddingTop:5}}>
            <View style={{height:10,width:10,borderRadius:5,backgroundColor:i===0?c.success:c.accent}}/>
            {i+1<scans.length && <View style={{flex:1,width:2,backgroundColor:c.border}}/>}
          </View>
          <View style={{flex:1,gap:3,paddingBottom:7}}>
            <Text style={s.label}>{scan.activity}</Text>
            <Text style={s.body}>{scan.location}</Text>
            <Text style={s.small}>{scan.date} IST</Text>
          </View>
        </View>
      ))}
    </View>
  );
}
