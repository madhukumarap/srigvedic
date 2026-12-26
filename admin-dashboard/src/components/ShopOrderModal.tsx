import { useEffect, useRef, useState } from 'react';
import { Package, RefreshCw, Truck } from 'lucide-react';
import Modal from './Modal';
import { StatusPill } from './RecordTable';
import { request, AuthError, errorText } from '../lib/api';
import { displayValue, type DataRow } from '../lib/format';

type Rate = { id: number; name: string; rate: number; days: string };
type Order = {
  id: number;
  total: string | number;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  paymentReference?: string;
  providerOrderId?: string;
  shippingAddress: string;
  contact: string;
  recipient?: { email: string };
  hasDeliveryDetails: boolean;
  items: { name: string; quantity: number; unitPrice: number }[];
  channelOrderId?: string;
  shippingOrderId?: string;
  shipmentId?: string;
  courier?: string;
  awb?: string;
  shipmentStatus?: string;
  pickupAt?: string;
  pickupReference?: string;
  eta?: string;
  dimensions?: Record<string, number>;
  shippingAction?: string;
  trackingWarning?: string;
  scans?: { activity: string; location: string; date: string }[];
};
type Props = {
  initial: DataRow;
  token: string;
  canShip: boolean;
  onAuthError: (e: AuthError) => void;
  onClose: () => void;
  onChange: () => void;
};
const money = (n: unknown) => displayValue(n, 'money');
const dimensions = [
  ['length', 'Length · cm'],
  ['breadth', 'Breadth · cm'],
  ['height', 'Height · cm'],
  ['weight', 'Weight · kg'],
];
export default function ShopOrderModal({
  initial,
  token,
  canShip,
  onAuthError,
  onClose,
  onChange,
}: Props) {
  const [order, setOrder] = useState(initial as Order),
    [busy, setBusy] = useState(''),
    [error, setError] = useState(''),
    [message, setMessage] = useState('');
  const [pack, setPack] = useState<Record<string, string>>({}),
    [rates, setRates] = useState<Rate[]>([]),
    [selected, setSelected] = useState(''),
    [bill, setBill] = useState(''),
    [label, setLabel] = useState('');
  const locked = useRef(false);
  const path = '/admin/shopOrders/' + order.id;
  const cod = order.paymentMethod === 'COD',
    ready =
      (cod || order.paymentStatus === 'CAPTURED') && ['PENDING', 'PROCESSING'].includes(order.status);
  const managed = !!order.shipmentId;
  const rate = rates.find((r) => String(r.id) === selected);
  const requiresBill = Number(order.total) >= 50000;
  useEffect(() => {
    let mounted = true;
    async function read() {
      if (locked.current || document.hidden) return;
      try {
        const data = await request<Order>(path + (order.awb ? '/tracking' : ''), { token });
        if (mounted && !locked.current) setOrder(data);
      } catch (e) {
        if (mounted) {
          if (e instanceof AuthError) onAuthError(e);
          else setError(errorText(e));
        }
      }
    }
    const timer = setInterval(read, 30000);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, [path, token, onAuthError, order.awb]);
  async function act(action: string, body: unknown = {}, confirmation?: string) {
    if (locked.current || (confirmation && !window.confirm(confirmation))) return;
    locked.current = true;
    setBusy(action);
    setMessage('');
    setError('');
    try {
      const suffix =
        action === 'manual'
          ? ''
          : action === 'tracking' || action === 'payment-sync'
            ? '/' + action
            : '/shipping/' + action;
      const data = await request<Order & { rates: Rate[]; labelUrl: string }>(path + suffix, {
        token,
        method: action === 'manual' ? 'PATCH' : action === 'tracking' ? 'GET' : 'POST',
        body: action === 'tracking' ? undefined : body,
      });
      if (action === 'quotes') {
        setRates(data.rates);
        setSelected('');
        setMessage('Choose a courier from the list. Rates may change before AWB assignment.');
      } else if (action === 'label') {
        const url = new URL(data.labelUrl);
        if (url.protocol !== 'https:') throw Error('Unexpected label URL');
        setLabel(url.href);
        setMessage('Your shipping label is ready.');
      } else {
        setOrder(data);
        onChange();
        if (data.trackingWarning) setError(data.trackingWarning);
        else
          setMessage(
            action === 'reconcile'
              ? 'Shipment checked. Confirm any pending charges in Shiprocket before retrying.'
              : 'Order updated.',
          );
        if (action === 'assign') {
          setSelected('');
          setRates([]);
        }
      }
    } catch (e) {
      if (e instanceof AuthError) return onAuthError(e);
      setError(errorText(e));
      try {
        setOrder(await request<Order>(path, { token }));
      } catch {
        /* Keep the previous view until a refresh. */
      }
    } finally {
      locked.current = false;
      setBusy('');
    }
  }
  return (
    <Modal
      title={'Shop order #' + order.id}
      description={'Order total · ' + money(order.total)}
      busy={!!busy}
      onClose={onClose}
    >
      <div className="modal-body ship-view">
        <div className="ship-head">
          <div className="actions">
            <StatusPill value={order.status} />
            <StatusPill value={order.paymentStatus} />
          </div>
          {!cod && (
            <button disabled={!!busy} onClick={() => void act('payment-sync')}>
              <RefreshCw size={14} /> Check Razorpay
            </button>
          )}
        </div>
        <div className="ship-summary">
          <div>
            <h3>Deliver to</h3>
            <p>{order.shippingAddress}</p>
            <p>{order.contact}</p>
            <p>{order.recipient?.email}</p>
          </div>
          <div>
            <h3>{cod ? 'Cash on delivery' : 'Razorpay'}</h3>
            {!cod && (
              <p>
                {order.providerOrderId || (order.paymentStatus === 'PENDING' ? 'Checkout pending' : '')}
                <br />
                {order.paymentReference}
              </p>
            )}
            {order.items?.map((item, i) => (
              <p key={i}>
                {item.quantity} × {item.name} · {money(item.quantity * item.unitPrice)}
              </p>
            ))}
          </div>
        </div>
        {order.paymentStatus === 'REVIEW' && (
          <div className="notice">
            Check the payment in Razorpay. Refund or resolve the discrepancy before fulfilment.
          </div>
        )}
        {!cod && order.status === 'PENDING' && (
          <div className="notice">Shipping unlocks after Razorpay confirms capture.</div>
        )}
        {order.hasDeliveryDetails && (
          <section className="ship-panel">
            <h3>
              <Truck size={18} /> Shiprocket
            </h3>
            <p className="muted">Merchant reference · {order.channelOrderId}</p>
            {managed && (
              <p>
                Order {order.shippingOrderId} · Shipment {order.shipmentId}
              </p>
            )}
            {order.dimensions && (
              <p>
                Parcel · {order.dimensions.length} × {order.dimensions.breadth} ×{' '}
                {order.dimensions.height} cm · {order.dimensions.weight} kg
              </p>
            )}
            {order.shippingAction && (
              <div className="notice">
                Unconfirmed action · {order.shippingAction}. Check Shiprocket before continuing.{' '}
                {managed
                  ? 'Use Check shipment to recover an existing assignment.'
                  : 'Retry creation with the same merchant reference.'}
              </div>
            )}
            {order.awb && (
              <div className="ship-awb">
                <b>
                  {order.courier || 'Courier'} · AWB {order.awb}
                </b>
                <p>{order.shipmentStatus}</p>
                {order.pickupAt && (
                  <p>
                    Pickup · {order.pickupAt} {order.pickupReference && ' · ' + order.pickupReference}
                  </p>
                )}
                {order.eta && <p>Estimated delivery · {order.eta}</p>}
              </div>
            )}
            {ready && canShip && !order.awb && (
              <>
                {!order.dimensions && (
                  <div className="ship-dims">
                    {dimensions.map(([key, title]) => (
                      <label className="field" key={key}>
                        {title}
                        <input
                          type="number"
                          min={key === 'weight' ? 0.01 : 1}
                          step="0.01"
                          placeholder={key === 'weight' ? 'kg' : 'cm'}
                          disabled={!!busy}
                          value={pack[key] || ''}
                          onChange={(e) => {
                            setPack({ ...pack, [key]: e.target.value });
                            setRates([]);
                            setSelected('');
                          }}
                        />
                      </label>
                    ))}
                  </div>
                )}
                <div className="actions">
                  <button
                    disabled={
                      !!busy ||
                      (!order.dimensions && !dimensions.every(([key]) => Number(pack[key]) > 0))
                    }
                    onClick={() => void act('quotes', pack)}
                  >
                    Compare rates
                  </button>
                  {rates.length > 0 && (
                    <select
                      aria-label="Courier"
                      value={selected}
                      onChange={(e) => setSelected(e.target.value)}
                    >
                      <option value="">Select courier</option>
                      {rates.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name} · {money(r.rate)} {r.days ? ' · ' + r.days + ' days' : ''}
                        </option>
                      ))}
                    </select>
                  )}
                  {!managed && (
                    <button
                      className="primary"
                      disabled={!!busy || (!rate && !order.shippingAction)}
                      onClick={() =>
                        void act('create', pack, 'Send this order and delivery address to Shiprocket?')
                      }
                    >
                      <Package size={16} /> {order.shippingAction ? 'Retry creation' : 'Create shipment'}
                    </button>
                  )}
                  {managed && !order.shippingAction && (
                    <button
                      className="primary"
                      disabled={!!busy || !rate}
                      onClick={() =>
                        void act(
                          'assign',
                          { courierId: rate?.id },
                          'Assign ' +
                            rate?.name +
                            '? The estimated rate is ' +
                            money(rate?.rate) +
                            '. This charges your Shiprocket wallet. The final charge may change.',
                        )
                      }
                    >
                      Assign AWB
                    </button>
                  )}
                </div>
              </>
            )}
            {canShip && ready && order.awb && !order.pickupAt && !order.shippingAction && (
              <div className="actions">
                {requiresBill && (
                  <label className="field">
                    E-way bill number
                    <input inputMode="numeric" value={bill} onChange={(e) => setBill(e.target.value)} />
                  </label>
                )}
                <button
                  className="primary"
                  disabled={!!busy || (requiresBill && !/^\d{12}(\d{2})?$/.test(bill))}
                  onClick={() =>
                    void act(
                      'pickup',
                      { ewayBill: bill || undefined },
                      'Request a real courier pickup for this parcel?',
                    )
                  }
                >
                  Request pickup
                </button>
              </div>
            )}
            <div className="actions">
              {canShip && managed && (
                <button disabled={!!busy} onClick={() => void act('reconcile')}>
                  Check shipment
                </button>
              )}
              {canShip && !!order.awb && (
                <button disabled={!!busy} onClick={() => void act('label')}>
                  Generate label
                </button>
              )}
              {!!label && (
                <a href={label} target="_blank" rel="noopener noreferrer">
                  Open shipping label
                </a>
              )}
              {order.awb && (
                <button disabled={!!busy} onClick={() => void act('tracking')}>
                  Refresh tracking
                </button>
              )}
            </div>
            {!!order.scans?.length && (
              <ol className="ship-scans">
                {order.scans.map((s, i) => (
                  <li key={i}>
                    <b>{s.activity}</b> {s.location}
                    <p className="muted">{s.date}</p>
                  </li>
                ))}
              </ol>
            )}
          </section>
        )}
        {canShip &&
          !managed &&
          !order.shippingAction &&
          !order.dimensions &&
          (ready || order.status === 'SHIPPED') && (
            <details>
              <summary>Manual fulfilment{!order.hasDeliveryDetails ? ' · older order' : ''}</summary>
              <div className="actions">
                {order.status === 'PENDING' && (
                  <button disabled={!!busy} onClick={() => void act('manual', { status: 'PROCESSING' })}>
                    Start processing
                  </button>
                )}
                {order.status === 'PROCESSING' && (
                  <button
                    disabled={!!busy}
                    onClick={() =>
                      void act('manual', { status: 'SHIPPED' }, 'Mark as shipped outside Shiprocket?')
                    }
                  >
                    Mark shipped
                  </button>
                )}
                {order.status === 'SHIPPED' && (
                  <button
                    disabled={!!busy}
                    onClick={() => void act('manual', { status: 'DELIVERED' }, 'Confirm delivery?')}
                  >
                    Mark delivered
                  </button>
                )}
                {cod && ready && (
                  <button
                    className="danger"
                    disabled={!!busy}
                    onClick={() =>
                      void act(
                        'manual',
                        { status: 'CANCELLED' },
                        'Cancel this COD order and restore stock?',
                      )
                    }
                  >
                    Cancel order
                  </button>
                )}
              </div>
            </details>
          )}
        {busy && <p role="status">Updating…</p>}
        {!!message && (
          <p className="alert success" role="status">
            {message}
          </p>
        )}
        {!!error && (
          <p className="alert error" role="alert">
            {error}
          </p>
        )}
      </div>
      <footer className="modal-footer">
        <button disabled={!!busy} onClick={onClose}>
          Close
        </button>
      </footer>
    </Modal>
  );
}
