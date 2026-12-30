import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  CalendarCheck,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CreditCard,
  Eye,
  Landmark,
  LoaderCircle,
  Pencil,
  RotateCcw,
  Search,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import type { AdminUser, PageKey } from '../config/resources';
import { actionsFor } from '../config/recordActions';
import { request, unwrapList, errorText, isAbort, AuthError } from '../lib/api';
import { displayValue, humanize, type DataRow } from '../lib/format';
import { bookingInfo, when, type Booking, type BookingKey } from '../lib/booking';
import { StatusPill } from './RecordTable';
import Modal from './Modal';
import './bookings.css';

export const isBookingPage = (key: PageKey): key is BookingKey =>
  key === 'poojaBookings' || key === 'roomBookings';

type Props = {
  resource: BookingKey;
  actor: AdminUser;
  token: string;
  permissions: { edit: boolean; delete: boolean };
  refreshSerial: number;
  onRefresh: () => void;
  onLoading: (busy: boolean) => void;
  onNotice: (message: string) => void;
  onAuthError: (error: AuthError) => void;
  onEdit: (row: DataRow) => void;
  onCancel: (row: DataRow) => void;
};
type Action = 'delete' | 'restore';
type Dialog = { kind: 'view' | Action; row: Booking };
const paymentTitle = (status: string) =>
  status === 'NO_RECORD' ? 'No record' : status === 'REVIEW' ? 'Needs review' : humanize(status);
function PaymentLabel({ status }: { status: string }) {
  const tone =
    status === 'CAPTURED'
      ? 'received'
      : ['REVIEW', 'FAILED'].includes(status)
        ? 'problem'
        : ['CREATED', 'AUTHORIZED'].includes(status)
          ? 'waiting'
          : '';
  return <span className={'bk-pay ' + tone}>{paymentTitle(status)}</span>;
}
function Details({
  row,
  resource,
  managing,
}: {
  row: Booking;
  resource: BookingKey;
  managing: boolean;
}) {
  const info = bookingInfo(row, resource);
  const isPooja = resource === 'poojaBookings';
  return (
    <div className="modal-body bk-detail">
      <section className="bk-summary">
        <div>
          <h3>{info.name}</h3>
          <p>{info.temple}</p>
        </div>
        <div>
          <strong>{info.amount}</strong>
          <StatusPill value={row.status} />
        </div>
      </section>
      <section>
        <h3>
          <UserRound size={16} />
          Customer
        </h3>
        <dl>
          <div>
            <dt>Booked by</dt>
            <dd>
              {info.customer}
              {row.customer?.name ? ' · #' + row.userId : ''}
            </dd>
          </div>
          {row.customer?.phone && (
            <div>
              <dt>Phone</dt>
              <dd>{row.customer.phone}</dd>
            </div>
          )}
          {row.customer?.email && (
            <div className="wide">
              <dt>Email</dt>
              <dd>{row.customer.email}</dd>
            </div>
          )}
          {isPooja && (
            <div className="wide">
              <dt>Devotee details</dt>
              <dd className="bk-notes">{info.devotee}</dd>
            </div>
          )}
        </dl>
      </section>
      <section>
        <h3>
          <CreditCard size={16} />
          Razorpay <PaymentLabel status={info.status} />
        </h3>
        {info.status === 'NO_RECORD' && (
          <p className="muted">No online payment is linked to this booking.</p>
        )}
        {info.status === 'UNAVAILABLE' && (
          <p className="muted">Payment details are unavailable from this API.</p>
        )}
        {info.status === 'REVIEW' && (
          <p className="muted">
            The payment records need review. Check with Finance before taking action.
          </p>
        )}
        {row.payments?.map((p) => (
          <dl className="bk-attempt" key={p.id}>
            <div>
              <dt>Payment #{p.id}</dt>
              <dd>
                {displayValue(p.amount, 'money')} · {humanize(p.status)}
              </dd>
            </div>
            <div>
              <dt>Order created</dt>
              <dd>{when(p.createdAt)}</dd>
            </div>
            {p.providerOrderId && (
              <>
                <div>
                  <dt>Razorpay order ID</dt>
                  <dd className="bk-reference">{p.providerOrderId}</dd>
                </div>
                <div>
                  <dt>Razorpay payment ID</dt>
                  <dd className="bk-reference">{p.providerPaymentId || '—'}</dd>
                </div>
              </>
            )}
          </dl>
        ))}
      </section>
      <section>
        <h3>
          <Landmark size={16} />
          {isPooja ? 'Pooja details' : 'Stay details'}
        </h3>
        <dl>
          <div>
            <dt>{isPooja ? 'Scheduled' : 'Check-in and check-out'}</dt>
            <dd>
              {info.schedule} · {info.time}
            </dd>
          </div>
          {isPooja ? (
            <div>
              <dt>Pandit</dt>
              <dd>
                {info.pandit}
                {row.pandit?.id ? ' · #' + row.pandit.id : ''}
              </dd>
            </div>
          ) : (
            <div>
              <dt>Guests</dt>
              <dd>
                {displayValue(row.guests)}
                {row.room?.capacity ? ' of ' + row.room.capacity : ''}
              </dd>
            </div>
          )}
          <div>
            <dt>{isPooja ? 'Pooja ID' : 'Room ID'} / Temple ID</dt>
            <dd>
              #{String(isPooja ? row.poojaId : row.roomId)} / {info.templeId ? '#' + info.templeId : '—'}
            </dd>
          </div>
          <div>
            <dt>Booked on</dt>
            <dd>{when(row.createdAt)}</dd>
          </div>
          {row.pooja?.durationMinutes ? (
            <div>
              <dt>Duration</dt>
              <dd>{row.pooja.durationMinutes} minutes</dd>
            </div>
          ) : null}
          {info.description && (
            <div className="wide">
              <dt>About this {isPooja ? 'pooja' : 'room'}</dt>
              <dd className="bk-notes">{info.description}</dd>
            </div>
          )}
        </dl>
      </section>
      {managing && !row.canTrash && !row.adminTrash && (
        <p className="muted">
          {['PENDING', 'CONFIRMED'].includes(row.status)
            ? 'Only completed or cancelled bookings can move to Trash.'
            : 'Review the linked payment before moving this booking to Trash.'}
        </p>
      )}
      {row.adminTrash && (
        <p className="muted">
          Moved to Trash by admin #{row.adminTrash.removedBy} on {when(row.adminTrash.removedAt)}.
        </p>
      )}
    </div>
  );
}
function Confirm({
  row,
  resource,
  action,
  onClose,
  onSubmit,
}: {
  row: Booking;
  resource: BookingKey;
  action: Action;
  onClose: () => void;
  onSubmit: () => Promise<void>;
}) {
  const [id, setId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const remove = action === 'delete';
  const info = bookingInfo(row, resource);
  const valid = !remove || id.trim() === String(row.id);
  async function save() {
    if (lock.current || !valid) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await onSubmit();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  return (
    <Modal
      title={remove ? 'Delete from dashboard?' : 'Restore booking?'}
      small
      busy={busy}
      onClose={onClose}
    >
      <div className="modal-body removal-body">
        <div className="bk-confirm">
          <strong>
            {info.title} · {info.amount}
          </strong>
          <p>
            {info.name} · {info.customer}
          </p>
          <p className="muted">
            {info.schedule} · {info.time}
          </p>
        </div>
        <p>
          {remove
            ? 'This moves the booking to Trash for all admins. Customer history and payments stay unchanged. A Super Admin can restore it later.'
            : 'The booking will reappear in the dashboard with its original status and payment history.'}
        </p>
        {remove && (
          <label className="field">
            Type {row.id} to confirm deletion
            <input
              value={id}
              placeholder="Booking ID"
              inputMode="numeric"
              autoComplete="off"
              disabled={busy}
              onChange={(e) => setId(e.target.value)}
            />
          </label>
        )}
        {error && (
          <div className="alert error" role="alert">
            {error}
          </div>
        )}
      </div>
      <footer className="modal-footer">
        <button disabled={busy} onClick={onClose}>
          Go back
        </button>
        <button
          className={remove ? 'danger-button' : 'primary'}
          disabled={busy || !valid}
          onClick={save}
        >
          {busy ? (
            <LoaderCircle size={16} className="spin" />
          ) : remove ? (
            <Trash2 size={16} />
          ) : (
            <RotateCcw size={16} />
          )}
          {remove ? 'Move to Trash' : 'Restore booking'}
        </button>
      </footer>
    </Modal>
  );
}
export default function BookingPanel({
  resource,
  actor,
  token,
  permissions,
  refreshSerial,
  onRefresh,
  onLoading,
  onNotice,
  onAuthError,
  onCancel,
  onEdit,
}: Props) {
  const [rows, setRows] = useState<Booking[]>([]);
  const [trash, setTrash] = useState(false);
  const [legacy, setLegacy] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [before, setBefore] = useState<number>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [search, setSearch] = useState(''),
    [status, setStatus] = useState(''),
    [payment, setPayment] = useState('');
  const [page, setPage] = useState(1),
    [size, setSize] = useState(10);
  const superUser = actor.role === 'SUPER_ADMIN';
  const isPooja = resource === 'poojaBookings';
  const base = '/admin/' + resource;
  const lastRefresh = useRef(refreshSerial);
  useEffect(() => {
    if (lastRefresh.current !== refreshSerial) {
      lastRefresh.current = refreshSerial;
      if (before !== undefined) {
        setBefore(undefined);
        return;
      }
    }
    const ac = new AbortController();
    onLoading(true);
    setLoading(true);
    setError('');
    const path =
      base + '?dashboard=1&trash=' + (trash ? '1' : '0') + (before ? '&before=' + before : '');
    request<unknown>(path, { token, signal: ac.signal })
      .then((data) => {
        if (ac.signal.aborted) return;
        const updated = !!data && typeof data === 'object' && 'trash' in data && 'hasMore' in data;
        if (updated ? data.trash !== trash : trash || before)
          throw new Error('Update the booking API and refresh.');
        const list = unwrapList(data) as Booking[];
        setLegacy(!updated);
        setHasMore(updated && data.hasMore === true);
        setRows((current) => (before ? [...current, ...list] : list));
      })
      .catch((e) => {
        if (ac.signal.aborted || isAbort(e)) return;
        if (e instanceof AuthError) onAuthError(e);
        else {
          setError(errorText(e));
          setRows([]);
          setHasMore(false);
        }
      })
      .finally(() => {
        if (!ac.signal.aborted) {
          setLoading(false);
          onLoading(false);
        }
      });
    return () => ac.abort();
  }, [base, token, refreshSerial, trash, before, onLoading, onAuthError]);
  function clear() {
    setSearch('');
    setStatus('');
    setPayment('');
    setPage(1);
  }
  function switchList() {
    clear();
    onNotice('');
    setRows([]);
    setHasMore(false);
    setBefore(undefined);
    setTrash(!trash);
    setLoading(true);
    setError('');
  }
  const records = useMemo(
    () => rows.map((row) => ({ row, ...bookingInfo(row, resource) })),
    [rows, resource],
  );
  const terms = search.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const filtered = records.filter(
    (item) =>
      (!status || item.row.status === status) &&
      (!payment || item.status === payment) &&
      terms.every((t) => item.search.includes(t)),
  );
  const pages = Math.max(1, Math.ceil(filtered.length / size));
  const current = Math.min(pages, page),
    start = (current - 1) * size;
  const paymentStatuses = [
    ...new Set([...records.map((i) => i.status), ...(payment ? [payment] : [])]),
  ].sort();
  const close = () => setDialog(null);
  async function change(row: Booking, action: Action) {
    const remove = action === 'delete';
    const path = base + '/' + row.id + (remove ? '/dashboard?confirmId=' + row.id : '/restore');
    try {
      const result = await request<{ id: number; action: string }>(path, {
        token,
        method: remove ? 'DELETE' : 'POST',
      });
      if (result?.id !== row.id || result?.action !== (remove ? 'trashed' : 'restored'))
        throw new Error('The API did not confirm the action. Refresh and check the booking.');
      close();
      onNotice('Booking #' + row.id + (remove ? ' moved to Trash.' : ' restored.'));
      onRefresh();
    } catch (e) {
      if (e instanceof AuthError) onAuthError(e);
      else throw e;
    }
  }
  function actions(row: Booking, detail = false) {
    const { editable, removal } = actionsFor(resource, row, actor, permissions);
    const suffix = ' booking #' + row.id;
    return (
      <div className="bk-actions">
        {!detail && (
          <button
            className="icon-button"
            title="View details"
            aria-label={'View' + suffix}
            onClick={() => setDialog({ kind: 'view', row })}
          >
            <Eye size={17} />
          </button>
        )}
        {!trash && editable && (
          <button
            className={detail ? 'primary' : 'icon-button'}
            title="Edit"
            aria-label={'Edit' + suffix}
            onClick={() => {
              close();
              onEdit(row);
            }}
          >
            <Pencil size={16} />
            {detail && 'Update status'}
          </button>
        )}
        {!trash && removal === 'Cancel' && (
          <button
            className={detail ? 'danger' : 'icon-button danger'}
            title="Cancel booking"
            aria-label={'Cancel' + suffix}
            onClick={() => {
              close();
              onCancel(row);
            }}
          >
            <Ban size={16} />
            {detail && 'Cancel booking'}
          </button>
        )}
        {superUser && permissions.delete && !legacy && !trash && row.canTrash === true && (
          <button
            className="record-delete danger"
            aria-label={'Delete' + suffix}
            onClick={() => setDialog({ kind: 'delete', row })}
          >
            <Trash2 size={15} />
            Delete
          </button>
        )}
        {superUser && trash && row.adminTrash && (
          <button
            className="bk-restore"
            aria-label={'Restore' + suffix}
            onClick={() => setDialog({ kind: 'restore', row })}
          >
            <RotateCcw size={15} />
            Restore
          </button>
        )}
      </div>
    );
  }
  return (
    <section className="data-panel bk-panel" aria-label={trash ? 'Booking trash' : 'Bookings'}>
      <header className="data-header">
        <div className="bk-head">
          <h2>
            {trash ? 'Trash' : 'Bookings'}{' '}
            <span>{loading ? '…' : rows.length + (hasMore ? '+' : '')}</span>
          </h2>
          {superUser && !legacy && (
            <button disabled={loading} onClick={switchList}>
              {trash ? (
                <>
                  <ArrowLeft size={15} />
                  Back to bookings
                </>
              ) : (
                <>
                  <Trash2 size={15} />
                  Trash
                </>
              )}
            </button>
          )}
        </div>
        <div className="data-controls">
          <div className="search-field">
            <Search size={16} />
            <input
              aria-label="Search bookings"
              placeholder="Name, temple, ID or phone"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
            {search && (
              <button
                className="icon-button"
                aria-label="Clear search"
                onClick={() => {
                  setSearch('');
                  setPage(1);
                }}
              >
                <X size={14} />
              </button>
            )}
          </div>
          <select
            aria-label="Booking status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            {['PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED'].map((s) => (
              <option key={s} value={s}>
                {humanize(s)}
              </option>
            ))}
          </select>
          <select
            aria-label="Payment status"
            value={payment}
            onChange={(e) => {
              setPayment(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All payments</option>
            {paymentStatuses.map((s) => (
              <option key={s} value={s}>
                {paymentTitle(s)}
              </option>
            ))}
          </select>
        </div>
      </header>
      {legacy && (
        <p className="notice">
          <CircleAlert size={16} />
          Install the booking API update for names, payment details and Trash.
        </p>
      )}
      {trash && (
        <p className="bk-explain">
          These bookings are hidden from the dashboard. Customer history and payments are unchanged.
        </p>
      )}
      {loading ? (
        <div className="empty-state" aria-busy="true">
          <LoaderCircle size={24} className="spin" />
          Loading bookings…
        </div>
      ) : error ? (
        <div className="empty-state" role="alert">
          <p>{error}</p>
          <button onClick={onRefresh}>Try again</button>
        </div>
      ) : !filtered.length ? (
        <div className="empty-state">
          <CalendarCheck size={28} />
          <h3>{rows.length ? 'No matching bookings' : trash ? 'Trash is empty' : 'No bookings yet'}</h3>
          {rows.length > 0 && <button onClick={clear}>Clear filters</button>}
        </div>
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Customer</th>
                <th>{isPooja ? 'Pooja & temple' : 'Room & temple'}</th>
                <th>{isPooja ? 'Scheduled' : 'Stay'}</th>
                <th>Payment</th>
                <th>Booking status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.slice(start, start + size).map((item) => {
                const { row } = item;
                return (
                  <tr key={row.id}>
                    <td>
                      <button
                        className="bk-customer"
                        title={item.customer}
                        onClick={() => setDialog({ kind: 'view', row })}
                      >
                        {item.customer}
                      </button>
                      <small>
                        #{row.id}
                        {row.customer?.phone ? ' · ' + row.customer.phone : ''}
                      </small>
                    </td>
                    <td>
                      <strong>{item.name}</strong>
                      <small>{item.temple}</small>
                      <small>
                        {isPooja
                          ? 'Pandit · ' + item.pandit
                          : displayValue(row.guests) + (row.guests === 1 ? ' guest' : ' guests')}
                      </small>
                    </td>
                    <td>
                      <strong>{item.schedule}</strong>
                      <small>{item.time}</small>
                    </td>
                    <td>
                      <strong>{item.amount}</strong>
                      <PaymentLabel status={item.status} />
                    </td>
                    <td>
                      <StatusPill value={row.status} />
                      {row.adminTrash && <small>Deleted {when(row.adminTrash.removedAt, 'day')}</small>}
                    </td>
                    <td>{actions(row)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {!loading && !error && (
        <footer className="table-footer">
          <span>
            {filtered.length
              ? `Showing ${start + 1}–${Math.min(start + size, filtered.length)} of ${filtered.length}`
              : '0 records'}
            {hasMore && ' · Filters apply to loaded bookings'}
          </span>
          {hasMore && rows.length > 0 && (
            <button onClick={() => setBefore(rows[rows.length - 1].id)}>Load older bookings</button>
          )}
          <div className="pagination">
            <label>
              Rows{' '}
              <select
                aria-label="Rows per page"
                value={size}
                onChange={(e) => {
                  setSize(+e.target.value);
                  setPage(1);
                }}
              >
                <option>10</option>
                <option>25</option>
                <option>50</option>
              </select>
            </label>
            <button
              className="icon-button"
              disabled={current <= 1}
              aria-label="Previous page"
              onClick={() => setPage(current - 1)}
            >
              <ChevronLeft size={18} />
            </button>
            <span>
              {current} / {pages}
            </span>
            <button
              className="icon-button"
              disabled={current >= pages}
              aria-label="Next page"
              onClick={() => setPage(current + 1)}
            >
              <ChevronRight size={18} />
            </button>
          </div>
        </footer>
      )}
      {dialog?.kind === 'view' ? (
        <Modal title={bookingInfo(dialog.row, resource).title} onClose={close}>
          <Details
            row={dialog.row}
            resource={resource}
            managing={superUser && permissions.delete && !legacy}
          />
          <footer className="modal-footer bk-footer">
            <button onClick={close}>Close</button>
            {actions(dialog.row, true)}
          </footer>
        </Modal>
      ) : (
        dialog && (
          <Confirm
            row={dialog.row}
            resource={resource}
            action={dialog.kind}
            onClose={close}
            onSubmit={() => change(dialog.row, dialog.kind as Action)}
          />
        )
      )}
    </section>
  );
}
