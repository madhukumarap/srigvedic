import { useState, useEffect, useCallback, useRef, type ReactNode } from 'react';
import {
  LayoutDashboard,
  UserCheck,
  ShoppingBag,
  GraduationCap,
  Flower2,
  Hotel,
  Landmark,
  CalendarDays,
  Compass,
  Users,
  Truck,
  CreditCard,
  ChartColumn,
  Settings,
  RefreshCw,
  Plus,
  Menu,
  X,
  LogOut,
  ChevronRight,
  Search,
  ArrowUpRight,
} from 'lucide-react';
import { request, AuthError, errorText } from '../lib/api';
import { Review } from './ProviderDesk';
import Modal from './Modal';
import ShopOrderModal from './ShopOrderModal';
import type { PageKey } from '../config/resources';
import './business.css';
type R = Record<string, any>;
type Data = Record<string, R[]>;
const names: Record<string, string> = {
  SELLER: 'Seller',
  TEACHER: 'Teacher',
  PUROHITH: 'Purohith',
  TEMPLE: 'Temple staff',
  LODGE: 'Property owner',
  EVENT: 'Event organiser',
  VASTU: 'Vastu consultant',
  ROOM: 'Room',
  COMMUNITY: 'Community',
};
const titles = [
  'Overview & analytics',
  'Providers & role approvals',
  'Teachers & courses',
  'Purohiths & poojas',
  'Sellers & products',
  'Temples & sevas',
  'Properties & rooms',
  'Events & communities',
  'Vastu consultations',
  'Customers & bookings',
  'Orders & shipping',
  'Payments & settlements',
  'Reports & analytics',
  'Settings & permissions',
];
const icons = [
  LayoutDashboard,
  UserCheck,
  GraduationCap,
  Flower2,
  ShoppingBag,
  Landmark,
  Hotel,
  CalendarDays,
  Compass,
  Users,
  Truck,
  CreditCard,
  ChartColumn,
  Settings,
];
const roles = ['', '', 'TEACHER', 'PUROHITH', 'SELLER', 'TEMPLE', 'LODGE', 'EVENT', 'VASTU'];
const registers: Partial<Record<number, PageKey[]>> = {
  2: ['courses'],
  3: ['poojas', 'poojaBookings', 'pandits'],
  4: ['products'],
  5: ['temples', 'poojaBookings'],
  6: ['rooms', 'roomBookings'],
  7: ['events', 'communities', 'communityPosts'],
  8: ['services'],
  9: ['users', 'serviceRequests', 'poojaBookings', 'roomBookings'],
  10: ['shopOrders'],
  13: ['users'],
};
const owner = (k: string) => (k === 'ROOM' ? 'LODGE' : k);
const amount = (v: any) =>
  Number(v || 0).toLocaleString('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
    minimumFractionDigits: 0,
  });
const day = (v: any) => (v ? new Date(+new Date(v) + 19800000).toISOString().slice(0, 10) : '');
const date = (v: any) =>
  v
    ? new Date(v).toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : '—';
const words = (v: string) =>
  String(v || '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replaceAll('_', ' ')
    .toLowerCase()
    .replace(/^./, (x) => x.toUpperCase());
const badge = (v: string) => (
  <span
    className={
      'sgb-tag ' +
      (['APPROVED', 'CONFIRMED', 'LIVE', 'DELIVERED', 'CAPTURED', 'COMPLETED'].includes(v)
        ? 'positive'
        : ['CANCELLED', 'SUSPENDED', 'DECLINED', 'REVOKED', 'ARCHIVED'].includes(v)
          ? 'negative'
          : '')
    }
  >
    {words(v) || 'Unknown'}
  </span>
);
const info = (r: R): ReactNode => (
  <dl>
    {Object.entries(r)
      .filter(([, v]) => v != null && v !== '')
      .map(([k, v]) => (
        <div key={k}>
          <dt>{words(k)}</dt>
          <dd>{typeof v === 'object' ? info(v) : String(v)}</dd>
        </div>
      ))}
  </dl>
);
const live = (l: R) => l.publicId && !['ARCHIVED', 'HIDDEN'].includes(l.state);
function Grid({ headers, rows }: { headers: string[]; rows: ReactNode[][] }) {
  const [page, set] = useState(0);
  const n = Math.min(page, Math.max(0, Math.ceil(rows.length / 20) - 1));
  return (
    <div className="sgb-card">
      <div className="sgb-scroll">
        <table>
          <thead>
            <tr>
              {headers.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(n * 20, n * 20 + 20).map((row, i) => (
              <tr key={i}>
                {row.map((v, j) => (
                  <td key={j}>{v ?? '—'}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && <p className="sgb-empty">No records match this view.</p>}
      {rows.length > 0 && (
        <footer>
          <span>
            {n * 20 + 1}–{Math.min(n * 20 + 20, rows.length)} of {rows.length}
          </span>
          {rows.length > 20 && (
            <>
              <button disabled={!n} onClick={() => set(n - 1)}>
                Previous
              </button>
              <button disabled={(n + 1) * 20 >= rows.length} onClick={() => set(n + 1)}>
                Next
              </button>
            </>
          )}
        </footer>
      )}
    </div>
  );
}
function Form({
  d,
  item,
  kind,
  save,
}: {
  d: R;
  item: R;
  kind: string;
  save: (p: string, b: R) => Promise<void>;
}) {
  const spec = d.forms[kind],
    [values, set] = useState<R>(() => structuredClone(item.draft || {})),
    [person, choose] = useState(item.userId || '');
  const approved: R[] = d.grants.filter((g: R) => g.role === owner(kind) && g.state === 'APPROVED');
  const selected = approved.find((g) => g.userId === +person);
  const body = (fields: R[], data: R, change: (v: R) => void): ReactNode =>
    fields.map((f) => {
      const { key, label, type, optional } = f,
        v = data[key],
        edit = (x: any) => change({ ...data, [key]: x });
      const choices: R[] | undefined = (
        {
          temples: d.temples.filter((t: R) => selected?.scopes.includes(t.id)),
          directory: d.temples,
          communities: d.communities,
          properties: d.facilities.filter((t: R) => !selected || selected.scopes.includes(t.id)),
        } as R
      )[type];
      if (f.fields)
        return (
          <fieldset key={key}>
            <legend>{label}</legend>
            {(v || []).map((b: R, i: number) => (
              <section key={i}>
                {body(f.fields, b, (patch) => edit(v.map((a: R, j: number) => (i === j ? patch : a))))}
                <button type="button" onClick={() => edit(v.filter((_: R, j: number) => j !== i))}>
                  Remove
                </button>
              </section>
            ))}
            <button type="button" onClick={() => edit([...(v || []), {}])}>
              + Add {label}
            </button>
          </fieldset>
        );
      const raw = Array.isArray(v)
        ? type === 'slots'
          ? v
              .map((t) => new Date(+new Date(t) + 19800000).toISOString().slice(0, 16).replace('T', ' '))
              .join('\n')
          : v.join(', ')
        : (v ?? '');
      const attrs = { required: !optional, value: raw, onChange: (e: any) => edit(e.target.value) };
      return (
        <label key={key}>
          {label}
          {optional ? ' (optional)' : ''}
          {choices ? (
            <select {...attrs}>
              <option value="">Select</option>
              {choices
                .filter((x) => x.active)
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name} · #{x.id}
                  </option>
                ))}
            </select>
          ) : type === 'memo' || type === 'slots' ? (
            <textarea
              {...attrs}
              rows={3}
              placeholder={type === 'slots' ? 'YYYY-MM-DD HH:mm, one time per line' : ''}
            />
          ) : (
            <input
              {...attrs}
              type={
                type === 'day'
                  ? 'date'
                  : type === 'time'
                    ? 'datetime-local'
                    : ['url', 'email'].includes(type)
                      ? type
                      : ['money', 'int', 'count'].includes(type)
                        ? 'number'
                        : 'text'
              }
              step={type === 'money' ? '0.01' : undefined}
              value={
                type === 'time' && raw.includes('Z')
                  ? new Date(+new Date(raw) + 19800000).toISOString().slice(0, 16)
                  : raw
              }
              placeholder={type === 'days' ? 'YYYY-MM-DD, YYYY-MM-DD' : ''}
            />
          )}
        </label>
      );
    });
  function convert(fields: R[], data: R): R {
    const out: R = {};
    for (const f of fields) {
      let v = data[f.key];
      if (v == null || v === '') {
        if (!f.optional) throw Error('Enter ' + f.label);
        continue;
      }
      if (f.fields) v = v.map((a: R) => convert(f.fields, a));
      if (f.type === 'time' && !v.endsWith('Z')) v = new Date(v + '+05:30').toISOString();
      if (f.type === 'slots' && !Array.isArray(v))
        v = v
          .trim()
          .split('\n')
          .map((a: string) => new Date(a.trim().replace(' ', 'T') + '+05:30').toISOString());
      if (['days', 'ids'].includes(f.type) && !Array.isArray(v))
        v = v.split(',').map((a: string) => a.trim());
      out[f.key] = v;
    }
    return out;
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        try {
          const action =
            ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement)?.value || 'DRAFT';
          void save('business', {
            action,
            kind,
            role: kind === 'COMMUNITY' ? 'EVENT' : owner(kind),
            ownerId: person ? +person : undefined,
            existingId: item.existingId,
            listingId: item.id,
            revision: item.revision,
            stock: item.stock,
            form: convert(spec.fields, values),
          });
        } catch (e) {
          alert(errorText(e));
        }
      }}
    >
      {kind !== 'COMMUNITY' && (
        <label>
          Responsible {names[owner(kind)]}
          <select
            required={!['LODGE', 'ROOM', 'TEMPLE'].includes(kind)}
            disabled={!!item.id || !!item.existingId}
            value={person}
            onChange={(e) => {
              choose(e.target.value);
              set({ ...values, templeId: undefined, facilityId: undefined });
            }}
          >
            <option value="">
              {['LODGE', 'ROOM', 'TEMPLE'].includes(kind)
                ? 'Office managed'
                : 'Select an approved provider'}
            </option>
            {approved.map((g) => (
              <option key={g.id} value={g.userId}>
                {g.profile.name} · #{g.userId}
              </option>
            ))}
          </select>
        </label>
      )}
      {body(spec.fields, values, set)}
      <footer>
        <button value="DRAFT">Save draft</button>
        <button className="sgb-main" value="PUBLISH">
          Publish {spec.noun.toLowerCase()}
        </button>
      </footer>
    </form>
  );
}

export default function Business({
  token,
  logout,
  navigate,
  expired,
}: {
  token: string;
  logout: () => void;
  navigate: (p: PageKey) => void;
  expired: (e: AuthError) => void;
}) {
  const [d, set] = useState<Data>(),
    [page, move] = useState(0),
    [tab, choose] = useState(''),
    [drawer, show] = useState(false),
    [error, fail] = useState(''),
    [busy, spin] = useState(false),
    [dialog, open] = useState<R>(),
    [filter, filterBy] = useState<R>({}),
    [search, find] = useState(''),
    [note, notify] = useState('');
  const guard = useRef(false);
  const load = useCallback(
    async (path?: string, body?: R) => {
      if (guard.current) return;
      guard.current = true;
      spin(true);
      fail('');
      notify('');
      try {
        if (path) {
          await request(path.startsWith('@') ? '/admin/' + path.slice(1) : '/admin/partners/' + path, {
            method: path.startsWith('@') ? 'PATCH' : 'POST',
            body,
            token,
          });
          open(undefined);
          notify('Changes saved.');
        }
        set(await request<Data>('/admin/partners/business', { token }));
      } catch (e) {
        if (e instanceof AuthError) expired(e);
        else fail(errorText(e));
      } finally {
        spin(false);
        guard.current = false;
      }
    },
    [token, expired],
  );
  useEffect(() => {
    void load();
  }, [load]);
  const go = (n: number, next = '', f: R = {}) => {
    move(n);
    choose(next);
    filterBy(f);
    show(false);
    find('');
    notify('');
    fail('');
    open(undefined);
    window.scrollTo(0, 0);
  };
  const role = roles[page],
    secondary = ({ 5: 'PUROHITH', 6: 'ROOM', 7: 'COMMUNITY' } as Record<number, string>)[page];
  const panel = (type: string, title: string, row: R = {}, kind?: string) =>
    open({ type, title, row, kind });
  const review = (g: R) => panel('review', g.profile.name + ' · ' + names[g.role], g);
  const create = (k: string, l: R = {}) =>
    panel(
      'form',
      (l.id || l.existingId ? 'Edit ' : 'Add ') + (d as R).forms[k].noun.toLowerCase(),
      l,
      k,
    );
  const btn = (title: string, fn: () => void) => (
    <button disabled={busy} onClick={fn}>
      {title}
    </button>
  );
  const submit = (title: string, path: string, body: R) =>
    btn(title, () => {
      if (confirm(title + '?')) void load(path, body);
    });
  const title = (a: any, b: any) => (
    <>
      <strong>{a}</strong>
      <small>{b}</small>
    </>
  );
  const frame = (children: ReactNode) => (
    <div className="sgb">
      {drawer && <button className="sgb-scrim" aria-label="Close menu" onClick={() => show(false)} />}
      <aside className={drawer ? 'open' : ''}>
        <header>
          <Flower2 size={34} />
          <div>
            Sri G Vedic<small>ADMINISTRATION</small>
          </div>
          <button className="sgb-mobile" onClick={() => show(false)}>
            <X />
          </button>
        </header>
        <nav>
          {titles.map((title, i) => {
            const Icon = icons[i];
            return (
              <div key={title}>
                {[0, 2, 9, 12].includes(i) && (
                  <small>
                    {
                      ({ 0: 'Workspace', 2: 'Businesses', 9: 'Operations', 12: 'Administration' } as R)[
                        i
                      ]
                    }
                  </small>
                )}
                <button aria-current={page === i ? 'page' : undefined} onClick={() => go(i)}>
                  <Icon size={17} />
                  {title}
                  {i === 1 && !!d?.grants.filter((g) => g.state === 'PENDING').length && (
                    <b>{d.grants.filter((g) => g.state === 'PENDING').length}</b>
                  )}
                </button>
              </div>
            );
          })}
        </nav>
        <button onClick={logout}>
          <LogOut size={17} />
          Sign out
        </button>
      </aside>
      <main>
        <div className="sgb-top">
          <button aria-label="Open menu" className="sgb-mobile" onClick={() => show(true)}>
            <Menu size={20} />
          </button>
          <span>Administration</span>
          <ChevronRight size={15} />
          <b>{titles[page]}</b>
          <button disabled={busy} onClick={() => load()}>
            <RefreshCw size={15} /> {busy ? 'Loading' : 'Refresh'}
          </button>
        </div>
        <article>
          <div className="sgb-heading">
            <div>
              <small>
                SRI G VEDIC /{' '}
                {page === 0 ? 'BUSINESS OVERVIEW' : role ? 'BUSINESS MANAGEMENT' : 'OPERATIONS'}
              </small>
              <h1>{titles[page]}</h1>
            </div>
            {page === 1 && btn('Assign a role', () => panel('direct', 'Assign a verified partner'))}
            {!!role && (
              <button className="sgb-main" onClick={() => create(tab === secondary ? secondary : role)}>
                <Plus size={16} />
                Add{' '}
                {d ? (d as R).forms[tab === secondary ? secondary : role].noun.toLowerCase() : 'listing'}
              </button>
            )}
          </div>
          {error && !dialog && <p role="alert">{error}</p>}
          {note && <p className="sgb-success">{note}</p>}
          {children}
        </article>
      </main>
    </div>
  );
  if (!d)
    return frame(<p>{busy ? 'Loading business data…' : 'Check the API connection and refresh.'}</p>);
  const { records, grants, listings, orders, customers, activity } = d;
  const approved = grants.filter((g) => g.state === 'APPROVED');
  const pending = grants.filter((g) => g.state === 'PENDING');
  const revenue = (rs: R[]) =>
    rs.reduce((a, r) => a + (r.paymentStatus === 'CAPTURED' ? Number(r.amount) : 0), 0);
  const count = (rs: R[], key: string) => new Set(rs.map((r) => r[key])).size;
  const match = (r: R) => !search || JSON.stringify(r).toLowerCase().includes(search.toLowerCase());
  const joined = (rs: R[]) => rs.filter((t) => ['CONFIRMED', 'COMPLETED'].includes(t.state));
  const metrics = (pairs: [string, any, () => void][]) => (
    <div className="sgb-metrics">
      {pairs.map(([name, value, fn]) => (
        <button key={name} onClick={fn}>
          <span>
            {name}
            <ArrowUpRight size={15} />
          </span>
          <strong>{value}</strong>
        </button>
      ))}
    </div>
  );
  const searchBox = (
    <label className="sgb-search">
      <Search size={17} />
      <input
        type="search"
        aria-label="Search records"
        placeholder="Search records"
        value={search}
        onChange={(e) => find(e.target.value)}
      />
    </label>
  );
  const filters = (key: string, label: string, options: [any, any][]) => (
    <select
      aria-label={label}
      value={filter[key] || ''}
      onChange={(e) => filterBy({ ...filter, [key]: e.target.value })}
    >
      <option value="">{label}</option>
      {options.map(([k, v]) => (
        <option key={k} value={k}>
          {v}
        </option>
      ))}
    </select>
  );
  const matched = records.filter(
    (r) =>
      (!filter.from || day(r.createdAt) >= filter.from) &&
      (!filter.to || day(r.createdAt) <= filter.to) &&
      (!filter.role || filter.role === r.role) &&
      (!filter.status || filter.status === r.state) &&
      (!filter.payment || filter.payment === r.paymentStatus) &&
      (!filter.provider || +filter.provider === r.userId) &&
      (!filter.listing || filter.listing === r.listingId) &&
      (!filter.customer || filter.customer === r.customerId) &&
      (!filter.order || (filter.order === r.recordId && r.kind === 'ORDER')) &&
      match(r),
  );
  const transactions = (rs: R[]) => (
    <Grid
      headers={[
        'Customer',
        'Service / provider',
        'Date (IST)',
        'Amount',
        'Payment',
        'Progress',
        'Details',
      ]}
      rows={rs.map((r) => [
        title(r.customer, r.phone),
        title(
          r.info.title,
          (r.provider || 'Unassigned') + ' · ' + (r.batch || r.kind + ' #' + r.recordId),
        ),
        date(r.createdAt),
        amount(r.amount),
        badge(r.paymentStatus),
        badge(r.state),
        btn('Open', () => panel('task', r.info.title + ' · #' + r.recordId, r)),
      ])}
    />
  );
  const approvedRows = (rs: R[]) => (
    <Grid
      headers={['Provider', 'Role', 'Location', 'Access', 'Updated', 'Application']}
      rows={rs
        .filter(match)
        .map((g) => [
          title(g.profile.name, 'User #' + g.userId),
          names[g.role],
          g.profile.city,
          badge(g.state),
          date(g.updatedAt),
          btn('Review', () => review(g)),
        ])}
    />
  );
  const display = (k: string) => (
    <Grid
      headers={['Offering', 'Managed by', 'Price / details', 'Status', 'Activity', 'Actions']}
      rows={listings
        .filter((l) => l.role === k && match(l))
        .map((l) => {
          const rows = records.filter((t) =>
            k === 'TEMPLE'
              ? t.scopeId === l.publicId && t.kind === 'POOJA'
              : k === 'LODGE'
                ? t.scopeId === l.publicId && t.kind === 'ROOM'
                : k === 'ROOM'
                  ? t.itemId === l.publicId && t.kind === 'ROOM'
                  : k === 'PUROHITH'
                    ? t.details?.poojaId === l.publicId && t.kind === 'POOJA'
                    : !!l.id && t.listingId === l.id,
          );
          const op = (label: string, action: string) =>
            submit(label, 'business', {
              kind: k,
              role: k === 'COMMUNITY' ? 'EVENT' : owner(k),
              existingId: l.existingId,
              listingId: l.id,
              revision: l.revision,
              action,
            });
          const v = l.published || l.draft;
          return [
            title(
              l.draft.name,
              '#' +
                (l.id || l.existingId) +
                (k === 'SELLER'
                  ? ' · ' + v.sku
                  : v.templeId
                    ? ' · ' + d.temples.find((t) => t.id === v.templeId)?.name
                    : ''),
            ),
            title(
              l.owner || 'Office',
              l.publishedBy ? 'Published by ' + l.publishedBy : l.userId ? 'User #' + l.userId : '',
            ),
            title(
              v.price == null ? v.city || v.type || '—' : amount(v.price - (v.discount || 0)),
              k === 'TEACHER'
                ? v.batches.length + ' batches'
                : k === 'SELLER'
                  ? (l.stock ?? v.stock) + ' in stock'
                  : v.venue || v.method || v.timings,
            ),
            badge(l.state),
            btn(
              (k === 'TEACHER' ? joined(rows).length + ' enrolled' : rows.length + ' records') +
                ' · ' +
                amount(revenue(rows)),
              () => panel('roster', l.draft.name, { rows, listing: l }),
            ),
            <div className="sgb-wrap">
              {l.state === 'ARCHIVED' ? (
                op('Restore', 'RESTORE')
              ) : (
                <>
                  {btn('Edit', () => create(k, l))}
                  {live(l) && op('Unpublish', 'HIDE')}
                  {op(l.publicId ? 'Archive' : 'Delete', 'DELETE')}
                </>
              )}
            </div>,
          ];
        })}
    />
  );
  const rp = role
    ? records.filter((t) =>
        role === 'TEMPLE' ? t.role === 'TEMPLE' || t.kind === 'POOJA' : t.role === role,
      )
    : [];
  const items = listings.filter((l) => l.role === role && live(l));
  const tabs = (opts: string[][]) => (
    <div className="sgb-tabs">
      {opts.map(([k, v]) => (
        <button
          aria-pressed={tab === k}
          key={k}
          onClick={() => {
            choose(k);
            find('');
          }}
        >
          {v}
        </button>
      ))}
      {searchBox}
    </div>
  );
  const modal = dialog?.row || {};
  const progress = (r: R) => {
    const command = (title: string, action: string, ask?: string) =>
      btn(title, () => {
        const message = ask ? prompt(ask) : '';
        if (message === null) return;
        const courier = action === 'SHIPPED' ? prompt('Courier name') : '';
        if (courier !== null && confirm(title + '?'))
          void load('progress', { taskId: r.id, action, message, courier });
      });
    const next = (
      {
        PENDING: 'ACCEPTED',
        ACCEPTED: 'PACKED',
        PACKED: 'SHIPPED',
        SHIPPED: 'OUT_FOR_DELIVERY',
        OUT_FOR_DELIVERY: 'DELIVERED',
      } as R
    )[r.state];
    return (
      <>
        <div className="sgb-wrap">
          {r.kind === 'ORDER' &&
            next &&
            !r.integrated &&
            command(
              'Mark parcel ' + words(next),
              'SHIPPED' === next ? 'SHIPPED' : next,
              next === 'SHIPPED' ? 'Tracking reference' : undefined,
            )}
          {['SERVICE', 'POOJA'].includes(r.kind) &&
            r.state === 'PENDING' &&
            r.userId &&
            command('Accept', 'ACCEPT', 'Confirmation message')}
          {r.kind === 'SERVICE' &&
            !r.listingId &&
            r.state === 'PENDING' &&
            btn('Set fee', () => {
              const value = prompt('Fee in rupees');
              if (value?.trim()) void load('quote/' + r.id, { fee: Number(value) });
            })}
          {r.kind === 'SERVICE' &&
            ['PENDING', 'AWAITING_PAYMENT', 'CONFIRMED', 'DECLINED'].includes(r.state) &&
            command('Cancel request', 'CANCEL', 'Reason')}
          {r.state === 'CONFIRMED' && r.status === 'CONFIRMED' && command('Complete', 'COMPLETE')}
          {r.kind === 'ROOM' &&
            r.state === 'PENDING' &&
            r.status === 'CONFIRMED' &&
            command('Check in', 'CHECK_IN')}
          {r.kind === 'ROOM' && r.state === 'CHECKED_IN' && command('Check out', 'CHECK_OUT')}
          {r.role === 'EVENT' && r.state === 'CONFIRMED' && command('Attendance', 'ATTEND')}
          {r.paymentStatus === 'CAPTURED' &&
            !r.info.settlement &&
            ['DELIVERED', 'CHECKED_OUT', 'COMPLETED'].includes(r.state) &&
            command(
              'Record external settlement',
              'SETTLE',
              'Verified external transfer reference. Records only. No funds are moved.',
            )}
          {r.paymentStatus === 'CAPTURED' &&
            r.paymentId &&
            btn('Verify Razorpay refund', () => {
              const reference = prompt('Full refund reference from Razorpay');
              if (reference) void load('refund', { paymentId: r.paymentId, reference });
            })}
        </div>
        {!r.listingId && r.kind !== 'ORDER' && ['PENDING', 'DECLINED'].includes(r.state) && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              void load('assign/' + r.id, {
                userId: Number(f.get('uid')),
                scopeId: Number(f.get('site')) || undefined,
              });
            }}
          >
            <label>
              Assign to
              <select required name="uid">
                <option value="">Select provider</option>
                {approved
                  .filter((g) => g.role === r.role && (!r.scopeId || g.scopes.includes(r.scopeId)))
                  .map((g) => (
                    <option key={g.id} value={g.userId}>
                      {g.profile.name}
                    </option>
                  ))}
              </select>
            </label>
            {r.role === 'TEMPLE' && !r.scopeId && (
              <select name="site" required>
                {d.temples.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            )}
            <button>Assign</button>
          </form>
        )}
        {info({
          customer: r.customer,
          phone: r.phone,
          provider: r.provider,
          publishedBy: r.publishedBy,
          temple: r.temple,
          templeCreator: r.templeCreator,
          amount: amount(r.amount),
          payment: r.paymentStatus,
          status: r.state,
          settlement: r.settlement,
          details: r.details,
          service: r.info,
        })}
      </>
    );
  };

  const published = listings.filter(live);
  const uniqueOrders = new Set(orders.map((r) => r.id));
  const verifiedTotal =
    d.payments.filter((p) => p.status === 'CAPTURED').reduce((s, p) => s + Number(p.amount), 0) +
    orders.filter((r) => r.paymentStatus === 'CAPTURED').reduce((s, r) => s + Number(r.total), 0);
  const today = Date.now();
  const dates = Array.from({ length: 14 }, (_, i) => day(today - (13 - i) * 86400000));
  const series = dates.map((date) => {
    const on = records.filter((r) => day(r.createdAt) === date);
    return { date, count: on.length, total: revenue(on) };
  });
  const max = Math.max(...series.map((s) => s.count), 1);
  const tiles = roles.slice(2).map((k, i) => {
    const n = published.filter((l) => l.role === k).length;
    return (
      <button key={k} onClick={() => go(i + 2)}>
        <span>{names[k]}</span>
        <i>
          <em style={{ width: (100 * n) / Math.max(1, published.length) + '%' }} />
        </i>
        <b>{n}</b>
      </button>
    );
  });
  const options = (field: string): [string, string][] =>
    Array.from(new Set<string>(records.map((t) => t[field]).filter(Boolean))).map((k) => [k, words(k)]);
  const reports = (
    <>
      <div className="sgb-filters">
        {['from', 'to'].map((k) => (
          <label key={k}>
            {words(k)}{' '}
            <input
              type="date"
              value={filter[k] || ''}
              onChange={(e) => filterBy({ ...filter, [k]: e.target.value })}
            />
          </label>
        ))}
        {filters(
          'role',
          'All services',
          roles.slice(2).map((k) => [k, names[k]]),
        )}
        {filters(
          'provider',
          'All providers',
          Array.from(new Map(grants.map((g) => [g.userId, g.profile.name + ' · #' + g.userId]))),
        )}
        {filters('status', 'All statuses', options('state'))}
        {filters('payment', 'All payments', options('paymentStatus'))}
        {btn('Clear filters', () => {
          filterBy({});
          find('');
        })}
      </div>
      {metrics([
        ['Records', matched.length, () => {}],
        ['Customers', count(matched, 'customerId'), () => go(9, 'customers')],
        ['Captured', amount(revenue(matched)), () => filterBy({ ...filter, payment: 'CAPTURED' })],
        [
          'Awaiting settlement',
          amount(
            revenue(
              matched.filter(
                (t) => !t.info.settlement && ['DELIVERED', 'COMPLETED', 'CHECKED_OUT'].includes(t.state),
              ),
            ),
          ),
          () => go(11),
        ],
      ])}
      <p className="sgb-hint">
        Each row represents one booking, request or seller order item. Dates use IST.
      </p>
      {transactions(matched)}
    </>
  );
  return frame(
    <>
      {page === 0 && (
        <>
          {metrics([
            ['Registered customers', customers.length, () => go(9, 'customers')],
            ['Approved providers', count(approved, 'userId'), () => go(1, 'approved')],
            ['Pending applications', pending.length, () => go(1, 'pending')],
            ['Published listings', published.length, () => go(12, 'list')],
            ['Bookings & requests', records.filter((t) => t.kind !== 'ORDER').length, () => go(9)],
            ['Shop orders', uniqueOrders.size, () => go(10)],
            [
              'Course enrolments',
              joined(records.filter((r) => r.role === 'TEACHER')).length,
              () => go(2, 'work'),
            ],
            ['Gross captured', amount(verifiedTotal), () => go(11)],
          ])}
          <div className="sgb-charts">
            <section className="sgb-card">
              <h2>Business activity</h2>
              <p>Bookings and order items · 14 days</p>
              <div className="sgb-chart">
                {series.map((s) => (
                  <button
                    key={s.date}
                    title={s.date + ' · ' + s.count + ' records · ' + amount(s.total)}
                    onClick={() => go(12, '', { from: s.date, to: s.date })}
                  >
                    <b>{s.count || ''}</b>
                    <i style={{ height: Math.max(2, (135 * s.count) / max) + 'px' }} />
                    <small>{s.date.slice(-2)}</small>
                  </button>
                ))}
              </div>
            </section>
            <section className="sgb-card sgb-rank">
              <h2>Published by service</h2>
              {tiles}
            </section>
          </div>
          <div className="sgb-charts">
            <section className="sgb-card">
              <h2>Recent activity</h2>
              {activity.slice(0, 6).map((r) => (
                <div className="sgb-log" key={r.id}>
                  <div>{title(r.reference, r.message)}</div>
                  <small>{date(r.createdAt)}</small>
                </div>
              ))}
              {!activity.length && <p>No activity recorded yet.</p>}
            </section>
            <section className="sgb-card">
              <h2>Needs attention</h2>
              {(
                [
                  ['KYC applications', pending.length, () => go(1, 'pending')],
                  [
                    'Unassigned requests',
                    records.filter((r) => !r.userId && ['PENDING', 'DECLINED'].includes(r.state)).length,
                    () => go(9, 'unassigned'),
                  ],
                  [
                    'Pending settlements',
                    records.filter(
                      (r) =>
                        r.settlement === 'PENDING' &&
                        ['DELIVERED', 'COMPLETED', 'CHECKED_OUT'].includes(r.state),
                    ).length,
                    () => go(11, 'due'),
                  ],
                  [
                    'Sold out products',
                    published.filter((l) => l.role === 'SELLER' && l.stock === 0).length,
                    () => go(4),
                  ],
                ] as [string, number, () => void][]
              ).map(([label, n, fn]) => (
                <button className="sgb-line" key={label} onClick={fn}>
                  {label}
                  <b>{n}</b>
                  <ChevronRight size={15} />
                </button>
              ))}
            </section>
          </div>
        </>
      )}
      {page === 1 && (
        <>
          {tabs([
            ['', 'All roles'],
            ['pending', 'Pending'],
            ['approved', 'Approved'],
            ['other', 'Other decisions'],
          ])}
          {approvedRows(
            tab === 'pending'
              ? pending
              : tab === 'approved'
                ? approved
                : tab === 'other'
                  ? grants.filter((g) => !['APPROVED', 'PENDING'].includes(g.state))
                  : grants,
          )}
        </>
      )}
      {!!role && (
        <>
          {metrics([
            [
              'Approved ' + names[role].toLowerCase() + 's',
              approved.filter((g) => g.role === role).length,
              () => choose('providers'),
            ],
            ['Published', items.length, () => choose('')],
            [
              role === 'TEACHER'
                ? 'Enrolled students'
                : role === 'EVENT'
                  ? 'Participants'
                  : 'Transactions',
              ['TEACHER', 'EVENT'].includes(role) ? joined(rp).length : rp.length,
              () => choose('work'),
            ],
            ['Gross captured', amount(revenue(rp)), () => choose('work')],
          ])}
          {role === 'TEACHER' && (
            <p className="sgb-hint">
              {items
                .filter((l) => !l.published.end || l.published.end >= day(Date.now()))
                .reduce((s, l) => s + l.published.batches.length, 0)}{' '}
              active or upcoming batches. Open an enrolment count for the student roster and fees.
            </p>
          )}
          {tabs([
            [
              '',
              (
                {
                  2: 'Courses',
                  3: 'Poojas',
                  4: 'Inventory',
                  5: 'Temples',
                  6: 'Properties',
                  7: 'Events',
                  8: 'Services',
                } as R
              )[page],
            ],
            ...(secondary
              ? [[secondary, ({ 5: 'Poojas & sevas', 6: 'Rooms', 7: 'Communities' } as R)[page]]]
              : []),
            [
              'work',
              (
                {
                  2: 'Students & fees',
                  3: 'Bookings',
                  4: 'Order items',
                  5: 'Bookings',
                  6: 'Reservations',
                  7: 'Participants',
                  8: 'Appointments',
                } as R
              )[page],
            ],
            ['providers', 'Providers'],
            ...(page === 6 ? [['inventory', 'Occupancy']] : []),
          ])}
          {tab === 'providers' ? (
            approvedRows(grants.filter((g) => g.role === role))
          ) : tab === 'work' ? (
            transactions(rp.filter(match))
          ) : tab === 'inventory' ? (
            <Grid
              headers={['Room', 'Property', 'Nightly rate', 'Readiness', 'Today']}
              rows={d.rooms
                .filter(match)
                .map((r) => [
                  r.name,
                  d.facilities.find((f) => f.id === r.facilityId)?.name,
                  amount(r.pricePerNight),
                  badge(r.readiness),
                  r.available ? 'Available' : 'Unavailable',
                ])}
            />
          ) : (
            display(tab || role)
          )}
        </>
      )}
      {page === 9 && (
        <>
          {tabs([
            ['', 'All transactions'],
            ['customers', 'Customers'],
            ['unassigned', 'Unassigned'],
          ])}
          {tab === 'customers' ? (
            <Grid
              headers={['Customer', 'Phone', 'Joined', 'Access', 'History']}
              rows={customers
                .filter(match)
                .map((c) => [
                  title(c.name, c.email),
                  c.phone,
                  date(c.createdAt),
                  badge(c.isActive ? 'ACTIVE' : 'DISABLED'),
                  btn('History', () => go(9, '', { customer: c.id })),
                ])}
            />
          ) : tab === 'unassigned' ? (
            transactions(matched.filter((t) => !t.userId && ['PENDING', 'DECLINED'].includes(t.state)))
          ) : (
            reports
          )}
        </>
      )}
      {page === 10 && (
        <>
          {tabs([
            ['', 'All orders'],
            ['lines', 'Seller shipments'],
          ])}
          {tab === 'lines' ? (
            transactions(records.filter((t) => t.kind === 'ORDER' && match(t)))
          ) : (
            <Grid
              headers={[
                'Order',
                'Customer & delivery',
                'Items',
                'Amount',
                'Payment',
                'Status',
                'Manage',
              ]}
              rows={orders.filter(match).map((o) => [
                title('#' + o.id, date(o.createdAt)),
                title(
                  o.recipient?.name || customers.find((u) => u.id === o.userId)?.name,
                  o.shippingAddress,
                ),
                o.items.map((i: R) => i.quantity + ' × ' + i.name).join(', '),
                amount(o.total),
                badge(o.paymentStatus),
                badge(o.status),
                <div className="sgb-wrap">
                  {btn('Shipping', () => panel('order', 'Order', o))}
                  {btn('Sellers', () => go(9, '', { order: o.id }))}
                </div>,
              ])}
            />
          )}
        </>
      )}
      {page === 11 && (
        <>
          {tabs([
            ['', 'Payments'],
            ['due', 'Pending settlements'],
            ['settled', 'Reconciled'],
            ['refunds', 'Refunds'],
            ['ledger', 'Payment references'],
          ])}
          {tab === 'refunds' ? (
            <Grid
              headers={['Payment', 'Refund ID', 'Amount', 'Verified']}
              rows={d.refunds
                .filter(match)
                .map((r) => [r.target, r.reference, amount(r.amount), date(r.createdAt)])}
            />
          ) : tab === 'ledger' ? (
            <Grid
              headers={['Reference', 'Customer', 'Amount', 'Status', 'Action']}
              rows={d.payments.filter(match).map((r) => [
                title('#' + r.id, r.providerPaymentId || r.providerOrderId),
                customers.find((u) => u.id === r.userId)?.name,
                amount(r.amount),
                badge(r.status),
                r.status === 'CAPTURED'
                  ? btn('Verify refund', () => {
                      const reference = prompt('Processed Razorpay refund reference');
                      if (reference) void load('refund', { paymentId: r.id, reference });
                    })
                  : '—',
              ])}
            />
          ) : (
            transactions(
              matched.filter((t) =>
                tab === 'due'
                  ? t.settlement === 'PENDING' &&
                    ['DELIVERED', 'CHECKED_OUT', 'COMPLETED'].includes(t.state)
                  : tab === 'settled'
                    ? !!t.info.settlement
                    : true,
              ),
            )
          )}
        </>
      )}
      {page === 12 && (
        <>
          {tabs([
            ['', 'Transactions'],
            ['list', 'Published listings'],
          ])}
          {tab === 'list' ? (
            <Grid
              headers={['Business', 'Offering', 'Provider', 'Updated']}
              rows={published
                .filter(match)
                .map((l) => [names[l.role], l.published.name, l.owner || 'Office', date(l.updatedAt)])}
            />
          ) : (
            reports
          )}
        </>
      )}
      {page === 13 && (
        <>
          <div className="sgb-card sgb-settings">
            <h2>Access and permissions</h2>
            <p>
              Each approval grants access to one business. Temple and accommodation access follows each
              provider’s assignments. Review a role to suspend or revoke access.
            </p>
            {btn('Manage provider access', () => go(1))}
            {btn('Assign a role', () => panel('direct', 'Assign a role'))}
          </div>
          {approvedRows(approved)}
        </>
      )}
      {!!registers[page] && (
        <div className="sgb-links">
          <span>All records including older entries</span>
          {registers[page]!.map((k) => (
            <button key={k} onClick={() => navigate(k)}>
              {words(k)} <ArrowUpRight size={14} />
            </button>
          ))}
        </div>
      )}
      {dialog &&
        (dialog.type === 'order' ? (
          <ShopOrderModal
            initial={modal}
            token={token}
            canShip
            onAuthError={expired}
            onClose={() => open(undefined)}
            onChange={() => load()}
          />
        ) : (
          <Modal
            title={dialog.title}
            busy={busy}
            onClose={() => {
              open(undefined);
              fail('');
            }}
          >
            <div className="modal-body sgb-panel">
              {error && <p role="alert">{error}</p>}
              {['review', 'direct'].includes(dialog.type) && (
                <Review
                  row={modal}
                  direct={dialog.type === 'direct'}
                  data={d}
                  save={load}
                  token={token}
                />
              )}
              {dialog.type === 'form' && <Form d={d} item={modal} kind={dialog.kind} save={load} />}
              {dialog.type === 'task' && progress(modal)}
              {dialog.type === 'review' && (
                <details>
                  <summary>Update professional details</summary>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const f = new FormData(e.currentTarget);
                      void load('manage', {
                        grantId: modal.id,
                        revision: modal.revision,
                        profile: Object.fromEntries(f),
                      });
                    }}
                  >
                    {['name', 'city', 'languages', 'qualifications', 'experience', 'expertise'].map(
                      (k) => (
                        <label key={k}>
                          {words(k)}
                          <input
                            required
                            name={k}
                            type={k === 'experience' ? 'number' : 'text'}
                            defaultValue={modal.profile[k]}
                          />
                        </label>
                      ),
                    )}
                    <button>Update profile</button>
                  </form>
                </details>
              )}
              {dialog.type === 'roster' && (
                <>
                  <h3>
                    {joined(modal.rows).length} confirmed or completed · {amount(revenue(modal.rows))}{' '}
                    captured
                  </h3>
                  {transactions(modal.rows)}
                  {info({
                    createdBy: modal.listing.createdBy,
                    publishedBy: modal.listing.publishedBy,
                    publishedAt: modal.listing.publishedAt ? date(modal.listing.publishedAt) : undefined,
                    responsible: modal.listing.owner || 'Office',
                    ...(modal.listing.published || modal.listing.draft),
                  })}
                </>
              )}
            </div>
          </Modal>
        ))}
    </>,
  );
}
