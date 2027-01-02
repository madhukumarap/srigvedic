import { useState, useEffect, useCallback, type FormEvent } from 'react';
import { request, AuthError } from '../lib/api';
import './providerDesk.css';
import { useRef, type ReactNode } from 'react';
import type { PageKey } from '../config/resources';
import {
  ArrowLeft,
  ArrowUpRight,
  Users,
  Landmark,
  Flower2,
  ShoppingBag,
  GraduationCap,
  Hotel,
  CalendarDays,
  Compass,
  Stars,
  ClipboardList,
  CreditCard,
  History,
  ClipboardCheck,
  BookOpen,
  Plus,
  Search,
  RefreshCw,
  ChevronRight,
  X,
  BedDouble,
  UserCheck,
  Menu,
} from 'lucide-react';
type Row = Record<string, any>;
type Data = Record<string, Row[]>;
type Save = (path: string, body: Row) => Promise<void>;
const roles = ['PUROHITH', 'TEACHER', 'SELLER', 'TEMPLE', 'LODGE', 'EVENT', 'VASTU'];
const date = (v: string) => new Date(v).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
const fields = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  return new FormData(e.currentTarget);
};
function values(data: Row) {
  return (
    <dl>
      {Object.entries(data).map(([k, v]) => (
        <div key={k}>
          <dt>{words(k)}</dt>
          <dd>
            {Array.isArray(v)
              ? v.map((x, i) => (
                  <div key={i}>{typeof x === 'object' ? Object.values(x).join(' · ') : String(x)}</div>
                ))
              : v && typeof v === 'object'
                ? values(v)
                : String(v ?? '—')}
          </dd>
        </div>
      ))}
    </dl>
  );
}
function Choices({ list }: { list: Row[] }) {
  return (
    <>
      {list.map((p) => (
        <option value={p.id} key={p.id}>
          #{p.id} · {p.name}
        </option>
      ))}
    </>
  );
}
export function Review({
  row: g,
  data,
  save,
  token,
  direct = false,
}: {
  row: Row;
  data: Data;
  save: Save;
  token: string;
  direct?: boolean;
}) {
  const [role, setRole] = useState<string>(g.role || 'PUROHITH'),
    [user, setUser] = useState(g.userId || ''),
    [secret, setSecret] = useState<any>(),
    [view, setView] = useState('');
  const proofRequest = useRef(0);
  const verified = new Set(data.grants.filter((k) => k.state === 'APPROVED').map((k) => k.userId));
  const sites = role === 'LODGE' ? data.facilities : data.temples;
  const who = data.partners.find((p) => p.id === g.userId);
  const read = async (key: string) => {
    setSecret(null);
    const seq = ++proofRequest.current;
    setView(key);
    try {
      const r = await request<Row>('/admin/partners/review/' + g.id + '/' + key, { token });
      if (seq === proofRequest.current) setSecret(r.data);
    } catch (e) {
      setSecret(null);
      window.alert(e instanceof Error ? e.message : 'Unable to view proof');
    }
  };
  useEffect(() => {
    if (!secret) return;
    const timer = setTimeout(() => setSecret(null), 60000);
    return () => clearTimeout(timer);
  }, [secret]);
  function send(e: FormEvent<HTMLFormElement>) {
    const f = fields(e);
    const state = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement).value;
    if (!window.confirm(state + ' · ' + role + ' · partner #' + user + '?')) return;
    void save('decision', {
      role,
      userId: Number(user),
      revision: g.revision || 0,
      state,
      note: f.get('note'),
      scopes: f.getAll('scopes').map(Number),
      panditId: Number(f.get('panditId')) || null,
      checked: f.has('checked'),
    });
  }
  return (
    <section>
      <form onSubmit={send}>
        {direct ? (
          <>
            <p>
              Reuses the partner’s approved Sri G Vedic verification. Review that application before
              assigning a new service.
            </p>
            <select
              aria-label="Verified partner"
              required
              value={user}
              onChange={(e) => setUser(e.target.value)}
            >
              <option value="">Select partner</option>
              <Choices
                list={data.partners.filter(
                  (p) =>
                    p.isActive &&
                    verified.has(p.id) &&
                    !data.grants.some((k) => k.role === role && k.userId === p.id),
                )}
              />
            </select>
            <select
              aria-label="Service role"
              value={role}
              onChange={(e) => {
                setRole(e.target.value);
                setUser('');
              }}
            >
              {roles.map((r) => (
                <option key={r} value={r}>
                  {labels[r]}
                </option>
              ))}
            </select>
          </>
        ) : (
          <>
            {values({
              ...g.profile,
              registeredName: who?.name,
              phone: who?.phone,
              previousNote: g.note,
            })}
            <div className="pd-actions">
              {['summary', 'identity', 'certificate', 'bank'].map((k) => (
                <button type="button" key={k} onClick={() => void read(k)}>
                  {k === 'bank'
                    ? 'Reveal bank and UPI'
                    : k === 'summary'
                      ? 'Masked details'
                      : 'View ' + k}
                </button>
              ))}
            </div>
            {secret && (
              <section>
                <b>Private review · access recorded</b>
                {typeof secret === 'string' ? (
                  <img alt={view} src={'data:image/jpeg;base64,' + secret} />
                ) : (
                  values(secret)
                )}
                <button type="button" onClick={() => setSecret(null)}>
                  Hide details
                </button>
              </section>
            )}
          </>
        )}
        {role === 'PUROHITH' && (
          <label>
            Verified Pandit ID
            <select name="panditId" defaultValue={g.panditId || g.profile?.panditId || ''}>
              <option value="">Create new Pandit</option>
              <Choices list={data.pandits} />
            </select>
          </label>
        )}
        {['PUROHITH', 'TEMPLE', 'LODGE'].includes(role) && (
          <fieldset key={role}>
            <legend>Assigned {role === 'LODGE' ? 'lodges or hotels' : 'temples'}</legend>
            {sites
              .filter((s) => s.active)
              .map((s) => (
                <label key={s.id}>
                  <input
                    type="checkbox"
                    name="scopes"
                    value={s.id}
                    defaultChecked={g.scopes?.includes(s.id)}
                  />{' '}
                  #{s.id} {s.name} {role === 'LODGE' ? ' · ' + s.address : ''}
                </label>
              ))}
          </fieldset>
        )}
        <textarea name="note" placeholder="Reason or message to the partner" maxLength={650} />
        <label>
          <input type="checkbox" name="checked" /> I verified the identity, qualifications, bank and UPI
          details and any requested Pandit link.
        </label>
        <div className="pd-actions">
          <button value="APPROVED">
            {direct ? 'Assign role' : g.state === 'APPROVED' ? 'Save assignment' : 'Approve'}
          </button>
          {g.state === 'PENDING' && (
            <>
              <button value="CHANGES">Request changes</button>
              <button className="danger" value="DECLINED">
                Decline
              </button>
            </>
          )}
          {g.state === 'APPROVED' && <button value="SUSPENDED">Suspend role</button>}
          {['APPROVED', 'SUSPENDED'].includes(g.state) && (
            <button className="danger" value="REVOKED">
              Revoke access
            </button>
          )}
        </div>
      </form>
    </section>
  );
}
function Sites({ data, save }: { data: Data; save: Save }) {
  return (
    <>
      {data.temples.map((t) => {
        const info = data.details.find((s) => s.templeId === t.id);
        return (
          <details key={t.id}>
            <summary>
              #{t.id} · {t.name}
            </summary>
            <form
              onSubmit={(e) => {
                const f = fields(e);
                void save('temple', { templeId: t.id, timings: f.get('timings'), seva: f.get('seva') });
              }}
            >
              <input name="timings" placeholder="Daily timings" required defaultValue={info?.timings} />
              <textarea name="seva" placeholder="Seva and services" required defaultValue={info?.seva} />
              <button>Save timings and seva</button>
            </form>
            {t.active && (
              <>
                {[...data.facilities.filter((f) => f.templeId === t.id), {} as Row].map((f) => (
                  <form
                    key={f.id || 'new'}
                    onSubmit={(e) => {
                      const a = fields(e);
                      void save('facility', {
                        templeId: t.id,
                        facilityId: f.id,
                        name: a.get('name'),
                        address: a.get('address'),
                        active: a.has('active'),
                      });
                    }}
                  >
                    <b>{f.id ? 'Lodge #' + f.id : 'New lodge'}</b>
                    <input placeholder="Lodge name" name="name" defaultValue={f.name} required />
                    <input name="address" placeholder="Address" defaultValue={f.address} required />
                    <label>
                      <input type="checkbox" name="active" defaultChecked={f.active ?? true} /> Active
                    </label>
                    <button>Save lodge</button>
                  </form>
                ))}
                {data.rooms
                  .filter((r) => r.templeId === t.id && r.active)
                  .map((r) => {
                    const l = data.links.find((l) => l.roomId === r.id);
                    return (
                      <form
                        key={r.id}
                        onSubmit={(e) => {
                          const f = fields(e);
                          void save('link-room', { roomId: r.id, facilityId: f.get('facility') });
                        }}
                      >
                        <label>
                          {r.name} · {l?.readiness || 'Unlinked'}
                          <select required defaultValue={l?.facilityId || ''} name="facility">
                            <option value="">Select lodge</option>
                            <Choices
                              list={data.facilities.filter((f) => f.templeId === t.id && f.active)}
                            />
                          </select>
                        </label>
                        <button>Link room</button>
                      </form>
                    );
                  })}
              </>
            )}
          </details>
        );
      })}
    </>
  );
}
const labels: Record<string, string> = {
  ASTROLOGER: 'Astrologer',
  PUROHITH: 'Purohith',
  TEACHER: 'Teacher',
  SELLER: 'Seller',
  TEMPLE: 'Temple staff',
  LODGE: 'Lodge / Hotel Owner',
  EVENT: 'Event organiser',
  VASTU: 'Vastu consultant',
};
const icons: Record<string, typeof Users> = {
  ASTROLOGER: Stars,
  PUROHITH: Flower2,
  TEACHER: GraduationCap,
  SELLER: ShoppingBag,
  TEMPLE: Landmark,
  LODGE: Hotel,
  EVENT: CalendarDays,
  VASTU: Compass,
};
const links: Record<string, [string, PageKey][]> = {
  ASTROLOGER: [
    ['Astrologers & identity review', 'astrologers'],
    ['Consultations', 'consultations'],
  ],
  PUROHITH: [
    ['Purohith directory', 'pandits'],
    ['Temple poojas', 'poojas'],
    ['Pooja bookings', 'poojaBookings'],
  ],
  TEACHER: [
    ['Course catalogue', 'courses'],
    ['Student requests', 'serviceRequests'],
  ],
  SELLER: [
    ['Product inventory', 'products'],
    ['Shop orders', 'shopOrders'],
  ],
  TEMPLE: [
    ['Temples', 'temples'],
    ['Pooja bookings', 'poojaBookings'],
  ],
  LODGE: [
    ['Temple rooms', 'rooms'],
    ['Room bookings', 'roomBookings'],
  ],
  EVENT: [
    ['Events', 'events'],
    ['Service requests', 'serviceRequests'],
  ],
  VASTU: [
    ['Vastu requests', 'serviceRequests'],
    ['Services', 'services'],
  ],
};
const types: Record<string, string> = { TEACHER: 'Course', PUROHITH: 'Pooja', SELLER: 'Product' };
const words = (v: string) =>
  v
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/^./, (c) => c.toUpperCase());
const rupees = (v: any) => '₹' + Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const day = (v: string) =>
  v
    ? new Date(v).toLocaleDateString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : '—';
const find = (rows: Row[], id: number) => rows?.find((p) => p.id === id);
const person = (d: Data, id: number, k?: string) =>
  d.grants?.find((g) => g.role === k && g.userId === id)?.profile.name ||
  find(d.partners, id)?.name ||
  (id ? 'Partner #' + id : 'Office queue');
const num = (f: FormData, key: string) => Number(f.get(key));
type Open = (kind: string, title: string, row?: Row) => void;
function Tag({ v }: { v: string }) {
  return <span className={'sg-tag ' + v}>{words(v || 'Unknown')}</span>;
}
function Field({
  k,
  label,
  v,
  kind = 'text',
  optional = false,
  max = 180,
  min = 0,
}: {
  k: string;
  label?: string;
  v?: any;
  kind?: string;
  optional?: boolean;
  max?: number;
  min?: number;
}) {
  const props = { name: k, defaultValue: v ?? '', required: !optional };
  return (
    <label>
      {label || words(k)}
      {kind === 'area' ? (
        <textarea {...props} maxLength={max} />
      ) : (
        <input
          {...props}
          type={kind === 'money' ? 'number' : kind}
          min={min}
          max={kind === 'number' ? max : undefined}
          step={kind === 'money' ? '0.01' : undefined}
          maxLength={max}
        />
      )}
    </label>
  );
}
function Editor({ kind, r, d, save }: { kind: string; r: Row; d: Data; save: Save }) {
  const site = kind === 'site',
    room = kind === 'room',
    astro = kind === 'astro',
    p = r.profile || r;
  return (
    <form
      onSubmit={(e) => {
        const f = fields(e),
          data = Object.fromEntries(f.entries());
        if (site)
          void save('facility', {
            ...data,
            facilityId: r.id,
            templeId: r.templeId || num(f, 'templeId'),
            active: f.has('active'),
          });
        else if (room)
          void save('room', {
            ...data,
            roomId: r.id,
            active: f.has('active'),
            pricePerNight: num(f, 'pricePerNight'),
          });
        else if (astro)
          void save('astrologer', {
            ...data,
            astrologerId: r.id,
            userId: r.userId || num(f, 'userId'),
            consent: f.has('consent'),
            revision: r.review?.revision || 0,
          });
        else void save('manage', { grantId: r.id, revision: r.revision, profile: data });
      }}
    >
      {site && (
        <label>
          Temple
          <select required name="templeId" disabled={!!r.id} defaultValue={r.templeId || ''}>
            <option value="">Choose temple</option>
            <Choices list={d.temples.filter((t) => t.active || t.id === r.templeId)} />
          </select>
        </label>
      )}
      {room && (
        <label>
          Property
          <select required name="facilityId" defaultValue={r.facilityId || ''}>
            <option value="">Choose property</option>
            <Choices
              list={d.facilities.filter((t) => t.active && (!r.templeId || r.templeId === t.templeId))}
            />
          </select>
        </label>
      )}
      {astro && !r.id && (
        <label>
          Verified SGV account
          <select name="userId" required defaultValue="">
            <option value="">Choose partner</option>
            <Choices
              list={d.partners.filter(
                (u) =>
                  u.isActive &&
                  d.grants.some((g) => g.userId === u.id && g.state === 'APPROVED') &&
                  !d.astrologers.some((x) => x.userId === u.id),
              )}
            />
          </select>
        </label>
      )}
      <Field
        k="name"
        label={site ? 'Lodge or hotel name' : room ? 'Room name or number' : 'Display name'}
        v={p.name}
        max={120}
      />
      {site && <Field k="address" kind="area" v={p.address} max={500} />}
      {room && (
        <>
          <Field k="type" label="Room type" v={p.type} max={100} />
          <div className="sg-grid">
            <Field k="capacity" kind="number" min={1} max={99} v={p.capacity} />
            <Field
              k="pricePerNight"
              label="Price per night (₹)"
              kind="money"
              min={0.01}
              v={p.pricePerNight}
            />
          </div>
          <Field k="description" kind="area" optional max={2000} v={p.description} />
        </>
      )}
      {room || site ? (
        <label>
          <input type="checkbox" name="active" defaultChecked={p.active ?? true} /> Open for bookings
        </label>
      ) : (
        <>
          <div className="sg-grid">
            <Field k="city" v={p.city || p.review?.city} />
            <Field k="experience" label="Years of experience" kind="number" max={80} v={p.experience} />
          </div>
          <Field k={astro ? 'specialization' : 'expertise'} v={p.expertise || p.specialization} />
          <Field k="languages" v={p.languages} />
          {astro ? (
            <>
              <Field k="bio" kind="area" v={p.bio} max={3000} optional />
              <Field k="legalName" v={r.review?.legalName} max={120} />
              <label>
                Proof type
                <select name="proofType" defaultValue={r.review?.proofType}>
                  {['AADHAAR', 'PASSPORT', 'VOTER_ID', 'DRIVING_LICENCE'].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <label>
                <input type="checkbox" name="consent" required /> I have consent to submit this SGV
                profile for review. Saving pauses its availability until approval.
              </label>
            </>
          ) : (
            <Field k="qualifications" v={p.qualifications} kind="area" max={750} />
          )}
          {r.role === 'LODGE' && (
            <>
              <Field k="propertyName" label="Declared property" v={p.propertyName} max={160} />
              <Field k="propertyAddress" v={p.propertyAddress} max={500} />
              <Field k="propertyRooms" v={p.propertyRooms} kind="number" max={10000} min={1} />
            </>
          )}
        </>
      )}
      <button className="sg-main">{astro ? 'Send for approval' : 'Save changes'}</button>
    </form>
  );
}
function Listing({ r, d, save, token }: { r: Row; d: Data; save: Save; token: string }) {
  const k = r.role,
    p = r.draft || {};
  const [id, setId] = useState(r.userId || ''),
    [pic, setPic] = useState<string>(),
    [preview, show] = useState(''),
    [reading, read] = useState(false);
  const [batches, setB] = useState<Row[]>(p.batches || [{}]),
    [slots, setS] = useState<string[]>(
      (p.slots || []).map((s: string) => new Date(Date.parse(s) + 19800000).toISOString().slice(0, 16)),
    );
  const options = d.grants.filter((g) => g.role === k && g.state === 'APPROVED');
  const scopes = options.find((g) => g.userId === Number(id))?.scopes || [];
  const send = (e: FormEvent<HTMLFormElement>) => {
    const f = fields(e),
      draft: Row = { name: f.get('name'), description: f.get('description'), price: num(f, 'price') };
    if (k === 'TEACHER')
      Object.assign(draft, {
        mode: f.get('mode'),
        language: f.get('language'),
        syllabus: f.get('syllabus'),
        batches: batches.map((_, i) => ({
          name: f.get('batch' + i),
          capacity: num(f, 'capacity' + i),
          schedule: f.get('schedule' + i),
        })),
      });
    if (k === 'PUROHITH')
      Object.assign(draft, {
        templeId: num(f, 'templeId'),
        duration: num(f, 'duration'),
        materials: f.get('materials'),
        instructions: f.get('instructions'),
        slots: slots.map((s) => new Date(s + ':00+05:30').toISOString()),
      });
    if (k === 'SELLER')
      Object.assign(draft, { available: f.has('available'), sku: f.get('sku'), stock: num(f, 'stock') });
    void save('edit', {
      role: k,
      partnerId: Number(id),
      listingId: r.id,
      revision: r.revision || 0,
      draft,
      photo: pic,
    });
  };
  const act = (action: string) => {
    const note = action === 'RETURN' ? prompt('What needs correcting?') : '';
    if (action === 'RETURN' && !note?.trim()) return;
    if (action !== 'RETURN' && !confirm(words(action) + ' the saved version of ' + p.name + '?')) return;
    void save('listing/' + r.id, { action, note, revision: r.revision });
  };
  return (
    <>
      {r.id && (
        <div className="pd-actions">
          <Tag v={r.state} />
          {r.state === 'REVIEW' && (
            <>
              <button className="sg-main" onClick={() => act('APPROVE')}>
                Publish saved version
              </button>
              <button onClick={() => act('RETURN')}>Request changes</button>
            </>
          )}
          {r.state === 'REMOVAL' && <button onClick={() => act('KEEP')}>Keep published</button>}
          <button className="danger" onClick={() => act(r.publicId ? 'ARCHIVE' : 'DELETE')}>
            {r.publicId ? 'Archive' : 'Delete draft'}
          </button>
        </div>
      )}
      {r.note && <p>{r.note}</p>}
      <form onSubmit={send}>
        <label>
          {labels[k]}
          <select required value={id} disabled={!!r.id} onChange={(e) => setId(e.target.value)}>
            <option value="">Select approved {labels[k]}</option>
            {options.map((g) => (
              <option key={g.id} value={g.userId}>
                #{g.userId} · {g.profile.name}
              </option>
            ))}
          </select>
        </label>
        <div className="sg-grid">
          <Field k="name" label={types[k] + ' name'} v={p.name} max={120} />
          <Field
            k="price"
            label={k === 'TEACHER' ? 'Course fee (₹)' : 'Price (₹)'}
            kind="money"
            v={p.price}
          />
        </div>
        <Field k="description" kind="area" v={p.description} max={2200} />
        {k === 'TEACHER' && (
          <>
            <p>Zero fee means free enrolment. Paid places are confirmed after verified payment.</p>
            <div className="sg-grid">
              <label>
                Mode
                <select name="mode" defaultValue={p.mode}>
                  <option>ONLINE</option>
                  <option>OFFLINE</option>
                </select>
              </label>
              <Field k="language" v={p.language} max={80} />
            </div>
            <Field k="syllabus" kind="area" v={p.syllabus} max={2000} />
            {batches.map((b, i) => (
              <fieldset key={b.key || i}>
                <legend>Batch {i + 1}</legend>
                <Field k={'batch' + i} label="Batch name" v={b.name} max={80} />
                <Field k={'schedule' + i} label="Schedule" v={b.schedule} />
                <Field
                  k={'capacity' + i}
                  label="Student capacity"
                  kind="number"
                  min={1}
                  max={10000}
                  v={b.capacity}
                />
                {batches.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      const f = new FormData(e.currentTarget.form!);
                      setB(
                        batches
                          .map((_, j) => ({
                            key: Date.now() + '-' + j,
                            name: f.get('batch' + j),
                            schedule: f.get('schedule' + j),
                            capacity: f.get('capacity' + j),
                          }))
                          .filter((_, j) => j !== i),
                      );
                    }}
                  >
                    Remove batch
                  </button>
                )}
              </fieldset>
            ))}
            <button type="button" onClick={() => setB([...batches, {}])}>
              Add batch
            </button>
          </>
        )}
        {k === 'PUROHITH' && (
          <>
            <label>
              Temple
              <select name="templeId" required defaultValue={p.templeId || ''}>
                <option value="">Select assigned temple</option>
                <Choices list={d.temples.filter((t) => scopes.includes(t.id) && t.active)} />
              </select>
            </label>
            <Field
              k="duration"
              label="Duration in minutes"
              kind="number"
              max={1440}
              min={1}
              v={p.duration}
            />
            <Field k="materials" max={800} v={p.materials} />
            <Field k="instructions" max={800} v={p.instructions} />
            {slots.map((s, i) => (
              <div key={i} className="pd-actions">
                <input
                  type="datetime-local"
                  required
                  aria-label="Slot in IST"
                  value={s}
                  onChange={(e) => setS(slots.map((v, j) => (i === j ? e.target.value : v)))}
                />
                <button type="button" onClick={() => setS(slots.filter((_, j) => i !== j))}>
                  Remove slot
                </button>
              </div>
            ))}
            <button type="button" onClick={() => setS([...slots, ''])}>
              Add time slot · IST
            </button>
          </>
        )}
        {k === 'SELLER' && (
          <>
            <Field k="sku" label="SKU" v={p.sku} max={75} />
            <Field k="stock" kind="number" v={p.stock} max={1000000} />
            <label>
              <input type="checkbox" name="available" defaultChecked={p.available ?? true} /> Available
            </label>
            {r.id && (
              <button
                type="button"
                onClick={() =>
                  void request<Row>('/admin/partners/review/' + r.id + '/product', { token })
                    .then((v) => show(v.data))
                    .catch((e) => alert(e.message))
                }
              >
                View image
              </button>
            )}
            <label>
              Image · JPG or PNG up to 320 KB
              <input
                type="file"
                required={!r.id}
                accept="image/jpeg,image/png"
                onChange={(e) => {
                  setPic(undefined);
                  const f = e.target.files?.[0];
                  if (!f) return;
                  if (f.size > 327680) {
                    e.target.value = '';
                    return alert('Use an image below 320 KB.');
                  }
                  const x = new FileReader();
                  read(true);
                  x.onload = () => {
                    const b = String(x.result).split(',')[1];
                    setPic(b);
                    show(b);
                  };
                  x.onloadend = () => read(false);
                  x.readAsDataURL(f);
                }}
              />
            </label>
            {preview && <img src={'data:image/jpeg;base64,' + preview} alt="Product" />}
          </>
        )}
        {r.state !== 'REMOVAL' && (
          <button className="sg-main" disabled={reading || (k === 'PUROHITH' && !slots.length)}>
            Save for review
          </button>
        )}
      </form>
    </>
  );
}
function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  const [i, set] = useState(0);
  const max = Math.max(0, Math.ceil(rows.length / 25) - 1),
    p = Math.min(max, i);
  return !rows.length ? (
    <div className="sg-empty">
      <ClipboardList size={28} />
      <p>No matching records</p>
    </div>
  ) : (
    <>
      <div className="sg-scroll">
        <table>
          <thead>
            <tr>
              {head.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(p * 25, p * 25 + 25).map((r, i) => (
              <tr key={i}>
                {r.map((c, j) => (
                  <td key={j} data-label={head[j]}>
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {max > 0 && (
        <div className="pd-actions">
          <button disabled={!p} onClick={() => set(p - 1)}>
            Previous
          </button>
          Page {p + 1} of {max + 1}
          <button disabled={p >= max} onClick={() => set(p + 1)}>
            Next
          </button>
        </div>
      )}
    </>
  );
}
function Dialog({
  children,
  close,
  title,
  error,
  busy,
}: {
  children: ReactNode;
  close: () => void;
  title: string;
  error: string;
  busy: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button disabled={busy} onClick={close} aria-label="Close">
          <X size={18} />
        </button>
      </header>
      {error && <p role="alert">{error}</p>}
      <fieldset className="sg-content" disabled={busy}>
        {children}
      </fieldset>
    </dialog>
  );
}
const who = (name: string, sub?: string) => (
  <span className="sg-person">
    <i>
      {name
        ?.trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((x) => x[0])
        .join('')}
    </i>
    <span>
      <b>{name}</b>
      <small>{sub}</small>
    </span>
  </span>
);
const property = (d: Data, roomId: number) =>
  find(d.facilities, d.links.find((l) => l.roomId === roomId)?.facilityId);
const owners = (d: Data, id: number) => d.owners.filter((o) => o.scopes.includes(id));
function Stays({
  d,
  token,
  open,
  initial,
  version,
  expired,
}: {
  d: Data;
  token: string;
  open: Open;
  initial: Row;
  version: number;
  expired: (e: AuthError) => void;
}) {
  const [q, setQ] = useState(''),
    [page, setPage] = useState(1),
    [site, setSite] = useState(String(initial.facilityId || '')),
    [room, setRoom] = useState(String(initial.roomId || '')),
    [status, setStatus] = useState(''),
    [data, set] = useState<Row>(),
    [error, fail] = useState('');
  useEffect(() => {
    const c = new AbortController();
    set(undefined);
    fail('');
    const params = new URLSearchParams({ search: q, page: String(page) });
    if (site) params.set('facilityId', site);
    if (room) params.set('roomId', room);
    if (status) params.set('status', status);
    const handler = setTimeout(() => {
      void request<Row>('/admin/partners/stays?' + params, { token, signal: c.signal })
        .then((res) => {
          if (!c.signal.aborted) set(res);
        })
        .catch((e) => {
          if (!c.signal.aborted) {
            if (e instanceof AuthError) expired(e);
            else fail(e.message);
          }
        });
    }, 180);
    return () => {
      c.abort();
      clearTimeout(handler);
    };
  }, [site, room, q, status, page, version, token, expired]);
  return (
    <>
      <div className="sg-controls">
        <input
          type="search"
          placeholder="Guest, phone, hotel or ID"
          maxLength={100}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
        />
        <select
          aria-label="Property"
          value={site}
          onChange={(e) => {
            setSite(e.target.value);
            setRoom('');
            setPage(1);
          }}
        >
          <option value="">All properties</option>
          <Choices list={d.facilities} />
        </select>
        <select
          aria-label="Rooms"
          value={room}
          onChange={(e) => {
            setRoom(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All rooms</option>
          <Choices list={d.rooms.filter((r) => !site || property(d, r.id)?.id === Number(site))} />
        </select>
        <select
          aria-label="Status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All statuses</option>
          {['PENDING', 'CONFIRMED', 'CANCELLED', 'COMPLETED'].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : !data ? (
        <p>Loading bookings…</p>
      ) : (
        <>
          <Table
            head={['Guest', 'Lodge & room', 'Arrival • departure', 'Amount', 'Status', 'Booking']}
            rows={data.rows.map((r: Row) => [
              who(r.customer?.name || 'User #' + r.userId, r.customer?.phone),
              <>
                {r.atBooking?.property || property(d, r.roomId)?.name || 'Unlinked'}
                <small>{r.room.name}</small>
              </>,
              <>
                {day(r.checkIn)}
                <small>
                  {day(r.checkOut)} · {r.guests} guests
                </small>
              </>,
              <>
                {rupees(r.amount)}
                <small>{r.payments?.[0]?.status}</small>
              </>,
              <Tag v={r.status} />,
              <button onClick={() => open('stay', 'Reservation #' + r.id, r)}>View #{r.id}</button>,
            ])}
          />
          <div className="pd-actions">
            {data.total} records{' '}
            {data.total > 25 && (
              <>
                <button disabled={page === 1} onClick={() => setPage(page - 1)}>
                  Previous
                </button>
                <button disabled={page * 25 >= data.total} onClick={() => setPage(page + 1)}>
                  Next
                </button>
              </>
            )}
          </div>
        </>
      )}
    </>
  );
}
function Work({ t, d, save }: { t: Row; d: Data; save: Save }) {
  return (
    <>
      <h3>{t.info.title}</h3>
      {values({
        ...t.info,
        role: labels[t.role],
        partner: person(d, t.userId, t.role),
        batch: t.batch,
        workState: t.state,
        booking: t.booking,
        payment: t.payment,
      })}
      <h3>Requested by</h3>
      {values(t.customer || { id: t.customerId })}
      {t.kind === 'SERVICE' && !t.listingId && t.state === 'PENDING' && (
        <form
          onSubmit={(e) => {
            const f = fields(e);
            void save('quote/' + t.id, { fee: num(f, 'fee') });
          }}
        >
          <Field
            k="fee"
            label="Proposed fee (₹) · zero for free service"
            kind="money"
            v={t.info.fee || 0}
          />
          <button>Set fee before acceptance</button>
        </form>
      )}
      {!t.listingId && t.kind !== 'ORDER' && ['PENDING', 'DECLINED'].includes(t.state) && (
        <form
          onSubmit={(e) => {
            const f = fields(e);
            void save('assign/' + t.id, { userId: num(f, 'userId'), scopeId: f.get('scope') });
          }}
        >
          {t.role === 'TEMPLE' && !t.scopeId && (
            <label>
              Temple
              <select name="scope" required>
                <option value="">Select temple</option>
                <Choices list={d.temples.filter((t) => t.active)} />
              </select>
            </label>
          )}
          <label>
            Assign approved partner
            <select name="userId" required>
              <option value="">Select partner</option>
              {d.grants
                .filter(
                  (g) =>
                    g.role === t.role &&
                    g.state === 'APPROVED' &&
                    (!t.scopeId || g.scopes.includes(t.scopeId)),
                )
                .map((g) => (
                  <option key={g.id} value={g.userId}>
                    {g.profile.name}
                  </option>
                ))}
            </select>
          </label>
          <button className="sg-main">Assign work</button>
        </form>
      )}
    </>
  );
}
export default function ProviderDesk({
  token,
  role,
  close,
  expired,
  navigate,
}: {
  token: string;
  role: string;
  close: () => void;
  expired: (e: AuthError) => void;
  navigate: (page: PageKey) => void;
}) {
  const admin = role === 'SUPER_ADMIN',
    finance = role === 'FINANCE_ADMIN',
    sites = admin || role === 'TEMPLE_ADMIN';
  const [tab, select] = useState(admin ? 'Partners' : finance ? 'Payments' : 'Properties'),
    [key, choose] = useState(''),
    [q, query] = useState(''),
    [status, filter] = useState(''),
    [initial, init] = useState<Row>({}),
    [modal, show] = useState<Row>(),
    [drawer, toggle] = useState(false);
  const [data, set] = useState<Data>(),
    [error, fail] = useState(''),
    [msg, say] = useState(''),
    [busy, working] = useState(false),
    [version, bump] = useState(0);
  const lock = useRef(false);
  const go = (t: string, k = '', s = '', args: Row = {}) => {
    select(t);
    choose(k);
    filter(s);
    query('');
    init(args);
    show(undefined);
    fail('');
    say('');
    toggle(false);
    window.scrollTo(0, 0);
  };
  const open: Open = (kind, title, row = {}) => {
    show({ kind, title, row });
    fail('');
    say('');
  };
  const load = useCallback(
    async (path?: string, body?: Row) => {
      if (lock.current) return;
      lock.current = true;
      working(true);
      fail('');
      say('');
      try {
        if (path) {
          const other = /^[@!]/.test(path);
          await request(other ? '/admin/' + path.slice(1) : '/admin/partners/' + path, {
            token,
            method: path[0] === '!' ? 'DELETE' : other ? 'PATCH' : 'POST',
            body: path[0] === '!' ? undefined : body,
          });
          show(undefined);
          say('Saved successfully.');
        }
        const updated = await request<Data>('/admin/partners', { token });
        if ((admin && !updated.astrologers) || (sites && !updated.owners))
          throw Error('Update the SGV backend before opening the new dashboard.');
        set(updated);
        bump((v) => v + 1);
      } catch (e) {
        if (e instanceof AuthError) expired(e);
        else fail(e instanceof Error ? e.message : 'Could not load data.');
      } finally {
        lock.current = false;
        working(false);
      }
    },
    [admin, sites, token, expired],
  );
  useEffect(() => {
    void load();
  }, [load]);
  const d = data || {};
  const all: Row[] = [
    ...(d.grants || []),
    ...(d.astrologers || []).map((a) => ({
      ...a,
      role: 'ASTROLOGER',
      profile: a,
      state: !a.active ? 'INACTIVE' : a.approved ? 'APPROVED' : 'PENDING',
      scopes: [],
    })),
  ];
  const matches = (...items: any[]) =>
    !q.trim() || JSON.stringify(items).toLowerCase().includes(q.trim().toLowerCase());
  const jobs = d.tasks || [],
    list = d.listings || [],
    g = modal?.row || {},
    kind = modal?.kind;
  const pending = all.filter((x) => x.state === 'PENDING').length,
    reviews = list.filter((l) => ['REVIEW', 'REMOVAL'].includes(l.state)).length,
    waiting = jobs.filter((t) => !t.userId && ['PENDING', 'DECLINED'].includes(t.state)).length;
  const sitesOf = (g: Row) =>
    g.scopes
      .map((i: number) => find(g.role === 'LODGE' ? d.facilities : d.temples, i)?.name)
      .filter(Boolean)
      .join(', ');
  const visible = all.filter(
    (a) =>
      (!key || a.role === key) &&
      (status ? a.state === status : a.state !== 'ARCHIVED') &&
      matches(a.profile, labels[a.role], a.userId, find(d.partners, a.userId), sitesOf(a)),
  );
  const nav = (name: string, Icon: typeof Users, n = 0) => (
    <button className={tab === name ? 'current' : ''} onClick={() => go(name)}>
      <Icon size={18} />
      {name}
      {n > 0 && <em>{n}</em>}
    </button>
  );
  const metric = (name: string, n: number, Icon: typeof Users, t: string, s = '') => (
    <button onClick={() => go(t, '', s)}>
      <i>
        <Icon size={20} />
      </i>
      <span>
        <small>{name}</small>
        <strong>{n}</strong>
      </span>
      <ArrowUpRight size={16} />
    </button>
  );
  const listing = (k: string) => open('listing', 'Create ' + types[k].toLowerCase(), { role: k });
  const pageTitle =
    key && tab === 'Partners'
      ? labels[key] + ' management'
      : tab === 'Partners'
        ? 'Service partners'
        : tab === 'Properties'
          ? 'Lodges & hotels'
          : tab;
  const states: Record<string, string[]> = {
    Partners: ['PENDING', 'APPROVED', 'CHANGES', 'DECLINED', 'REVOKED', 'INACTIVE', 'ARCHIVED'],
    Listings: ['REVIEW', 'LIVE', 'DRAFT', 'CHANGES', 'REMOVAL'],
    Assignments: [...new Set(jobs.map((t) => t.state))],
    Rooms: ['READY', 'BLOCKED', 'CLEANING', 'OCCUPIED', 'UNLINKED'],
  };
  const work = (t: Row) => open('work', 'Assignment #' + t.id, t);
  const view = (a: Row) => open('partner', labels[a.role] + ' · ' + a.profile.name, a);
  const stays = (args: Row) => go('Room bookings', '', '', args);
  return (
    <div className={'providerDesk sg-shell' + (drawer ? ' sg-open' : '')}>
      {drawer && (
        <button className="sg-shade" onClick={() => toggle(false)} aria-label="Close navigation" />
      )}
      <aside>
        <div className="sg-brand">
          <Flower2 size={34} />
          <b>
            Sri G Vedic<small>Partner management</small>
          </b>
        </div>
        <nav>
          {admin && (
            <>
              <h4>Operations</h4>
              {nav('Partners', Users, pending)}
              {nav('Listings', BookOpen, reviews)}
              {nav('Assignments', ClipboardList, waiting)}
            </>
          )}
          {sites && (
            <>
              <h4>Accommodation</h4>
              {nav('Properties', Hotel)}
              {nav('Rooms', BedDouble)}
              {nav('Room bookings', CalendarDays)}
              {nav('Temples & seva', Landmark)}
            </>
          )}
          {(admin || finance) && (
            <>
              <h4>Office</h4>
              {nav('Payments', CreditCard)}
              {admin && nav('Activity', History)}
            </>
          )}
        </nav>
        <button onClick={close}>
          <ArrowLeft size={17} />
          Main dashboard
        </button>
      </aside>
      <main>
        <div className="sg-top">
          <button onClick={() => toggle(true)} className="sg-menu" aria-label="Show navigation">
            <Menu size={16} />
          </button>
          <button onClick={close}>Dashboard</button>
          <ChevronRight size={14} />
          {tab}
          <span />
          <button disabled={busy} aria-label="Refresh" onClick={() => void load()}>
            <RefreshCw size={16} />
          </button>
          <b>{words(role)}</b>
        </div>
        <div className="sg-page">
          <div className="sg-heading">
            <div>
              <h1>{pageTitle}</h1>
              <p>
                {
                  (
                    {
                      Partners: 'Review applications, manage access and inspect each partner’s work.',
                      Properties: 'Manage properties, owners and linked rooms.',
                      Rooms: 'Update inventory, pricing and guest capacity.',
                      Listings: 'Create services for approved partners and review drafts.',
                      Assignments: 'Track requests, customer details, payments and delivery.',
                      'Room bookings': 'Find a guest, reservation, property or room.',
                    } as Row
                  )[tab]
                }
              </p>
            </div>
            <div className="pd-actions">
              {tab === 'Partners' && (
                <>
                  {types[key] && (
                    <button onClick={() => listing(key)}>
                      <Plus size={16} />
                      Create {types[key].toLowerCase()}
                    </button>
                  )}
                  {key === 'ASTROLOGER' ? (
                    <button className="sg-main" onClick={() => open('astro', 'New SGV astrologer')}>
                      Add astrologer
                    </button>
                  ) : (
                    <button
                      className="sg-main"
                      onClick={() => open('assign', 'Assign service role', { role: key || 'PUROHITH' })}
                    >
                      <Plus size={16} />
                      Assign role
                    </button>
                  )}
                </>
              )}
              {tab === 'Properties' && (
                <button className="sg-main" onClick={() => open('site', 'New lodge or hotel')}>
                  Add property
                </button>
              )}
              {tab === 'Rooms' && (
                <button className="sg-main" onClick={() => open('room', 'New room')}>
                  Add room
                </button>
              )}
              {tab === 'Listings' &&
                Object.entries(types).map(([k, v]) => (
                  <button key={k} onClick={() => listing(k)}>
                    <Plus size={15} />
                    {v}
                  </button>
                ))}
              {tab === 'Temples & seva' && (
                <button onClick={() => navigate('temples')}>Manage temples</button>
              )}
            </div>
          </div>
          {msg && <p role="status">{msg}</p>}
          {error && !modal && <p role="alert">{error}</p>}
          {busy && <progress />}
          {data && (
            <>
              {tab === 'Partners' && (
                <>
                  <div className="sg-metrics">
                    {metric(
                      'Approved partners',
                      new Set(all.filter((g) => g.state === 'APPROVED').map((g) => g.userId)).size,
                      UserCheck,
                      'Partners',
                      'APPROVED',
                    )}
                    {metric('Awaiting review', pending, ClipboardCheck, 'Partners', 'PENDING')}
                    {metric('Listing reviews', reviews, BookOpen, 'Listings', 'FOR_REVIEW')}
                    {metric('Unassigned work', waiting, ClipboardList, 'Assignments', 'UNASSIGNED')}
                  </div>
                  <div className="sg-roles">
                    {Object.entries(labels).map(([k, label]) => {
                      const I = icons[k];
                      return (
                        <button
                          key={k}
                          aria-pressed={key === k}
                          onClick={() => go('Partners', k === key ? '' : k)}
                        >
                          <I size={17} />
                          {label}
                          <em>{all.filter((g) => g.role === k && g.state !== 'ARCHIVED').length}</em>
                        </button>
                      );
                    })}
                  </div>
                  {key && (
                    <div className="pd-actions sg-short">
                      <button onClick={() => go('Partners')}>All roles</button>
                      {links[key].map(([label, p]) => (
                        <button key={p} onClick={() => navigate(p)}>
                          {label}
                          <ArrowUpRight size={13} />
                        </button>
                      ))}
                      {key === 'LODGE' && (
                        <button onClick={() => go('Properties')}>Properties & owners</button>
                      )}
                      {types[key] && (
                        <button onClick={() => go('Listings', key)}>{types[key]} listings</button>
                      )}
                      {key !== 'ASTROLOGER' && (
                        <button onClick={() => go('Assignments', key)}>
                          {key === 'TEACHER' ? 'Student enrolments' : 'Assignments'}
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}
              <div className="sg-card">
                {tab === 'Room bookings' ? (
                  <Stays
                    d={d}
                    token={token}
                    open={open}
                    initial={initial}
                    version={version}
                    expired={expired}
                  />
                ) : (
                  <>
                    <div className="sg-controls">
                      <h3>
                        {tab === 'Partners' ? 'Partner directory' : tab}{' '}
                        {tab === 'Partners' && <em>{visible.length}</em>}
                      </h3>
                      <label className="sg-search">
                        <Search size={16} />
                        <input
                          type="search"
                          aria-label="Search records"
                          value={q}
                          onChange={(e) => query(e.target.value)}
                          placeholder="Search name, phone or ID"
                        />
                      </label>
                      {['Listings', 'Assignments'].includes(tab) && (
                        <select
                          aria-label="Role filter"
                          value={key}
                          onChange={(e) => choose(e.target.value)}
                        >
                          <option value="">All roles</option>
                          {(tab === 'Listings' ? Object.keys(types) : roles).map((k) => (
                            <option key={k} value={k}>
                              {labels[k]}
                            </option>
                          ))}
                        </select>
                      )}
                      {states[tab] && (
                        <select
                          aria-label="Status filter"
                          value={status}
                          onChange={(e) => filter(e.target.value)}
                        >
                          <option value="">All statuses</option>
                          {states[tab].map((k) => (
                            <option key={k} value={k}>
                              {words(k)}
                            </option>
                          ))}
                          {tab === 'Listings' && <option value="FOR_REVIEW">For review</option>}
                          {tab === 'Assignments' && <option value="UNASSIGNED">Unassigned</option>}
                        </select>
                      )}
                    </div>
                    {tab === 'Partners' && (
                      <Table
                        key={key + status + q}
                        head={['Partner', 'Service role', 'Location', 'Status', 'Updated', 'Action']}
                        rows={visible.map((a) => {
                          const u = find(d.partners, a.userId);
                          return [
                            who(a.profile.name, '#' + a.userId + ' · ' + (u?.phone || '—')),
                            labels[a.role],
                            <>
                              {a.profile.city || a.review?.city || u?.place || '—'}
                              <small>{sitesOf(a)}</small>
                            </>,
                            <>
                              <Tag v={a.state} />
                              {u && !u.isActive && <small>Account inactive</small>}
                            </>,
                            day(a.updatedAt),
                            <button onClick={() => view(a)}>
                              Manage <ChevronRight size={14} />
                            </button>,
                          ];
                        })}
                      />
                    )}
                    {tab === 'Listings' && (
                      <Table
                        head={['Listing', 'Provider', 'Fee / price', 'Status', 'Action']}
                        rows={list
                          .filter(
                            (l) =>
                              (!key || l.role === key) &&
                              (!status ||
                                (status === 'FOR_REVIEW'
                                  ? ['REVIEW', 'REMOVAL'].includes(l.state)
                                  : l.state === status)) &&
                              matches(l, person(d, l.userId, l.role)),
                          )
                          .map((l) => [
                            <>
                              <b>{l.draft.name}</b>
                              <small>{types[l.role]}</small>
                            </>,
                            person(d, l.userId, l.role),
                            rupees(l.draft.price),
                            <Tag v={l.state} />,
                            <button onClick={() => open('listing', l.draft.name, l)}>
                              Review & edit
                            </button>,
                          ])}
                      />
                    )}
                    {tab === 'Assignments' && (
                      <Table
                        head={['Service', 'Customer', 'Partner', 'Fee & payment', 'Progress', 'Action']}
                        rows={jobs
                          .filter(
                            (t) =>
                              (!key || t.role === key) &&
                              (!status ||
                                (status === 'UNASSIGNED'
                                  ? !t.userId && ['PENDING', 'DECLINED'].includes(t.state)
                                  : t.state === status)) &&
                              matches(t, person(d, t.userId, t.role)),
                          )
                          .map((t) => [
                            <>
                              <b>{t.info.title}</b>
                              <small>
                                #{t.recordId} · {t.batch || labels[t.role]}
                              </small>
                            </>,
                            who(t.customer?.name || 'User #' + t.customerId, t.customer?.phone),
                            person(d, t.userId, t.role),
                            <>
                              {t.info.fee != null
                                ? rupees(t.info.fee)
                                : t.booking?.amount
                                  ? rupees(t.booking.amount)
                                  : '—'}
                              <small>{t.payment?.status}</small>
                            </>,
                            <Tag v={t.state} />,
                            <button onClick={() => work(t)}>Details</button>,
                          ])}
                      />
                    )}
                    {tab === 'Properties' && (
                      <Table
                        head={['Lodge / hotel', 'Owner', 'Temple', 'Rooms', 'Status', 'Action']}
                        rows={d.facilities
                          .filter((p) => matches(p, owners(d, p.id), find(d.temples, p.templeId)))
                          .map((p) => [
                            <>
                              <b>{p.name}</b>
                              <small>{p.address}</small>
                            </>,
                            owners(d, p.id).length
                              ? owners(d, p.id).map((o) => <div key={o.id}>{who(o.name, o.phone)}</div>)
                              : 'Owner unassigned',
                            find(d.temples, p.templeId)?.name,
                            d.links.filter((l) => l.facilityId === p.id).length,
                            <Tag v={p.active ? 'ACTIVE' : 'ARCHIVED'} />,
                            <button onClick={() => open('property', p.name, p)}>Manage</button>,
                          ])}
                      />
                    )}
                    {tab === 'Rooms' && (
                      <Table
                        head={[
                          'Room',
                          'Property & owner',
                          'Guests',
                          'Per night',
                          'Readiness',
                          'Actions',
                        ]}
                        rows={d.rooms
                          .filter(
                            (r) =>
                              (!status ||
                                (d.links.find((l) => l.roomId === r.id)?.readiness || 'UNLINKED') ===
                                  status) &&
                              matches(r, property(d, r.id)),
                          )
                          .map((r) => {
                            const p = property(d, r.id);
                            return [
                              <>
                                {r.name}
                                <small>{r.type}</small>
                              </>,
                              <>
                                {p?.name || 'Unlinked'}
                                <small>
                                  {owners(d, p?.id)
                                    .map((o) => o.name)
                                    .join(', ')}
                                </small>
                              </>,
                              r.capacity,
                              rupees(r.pricePerNight),
                              <Tag
                                v={
                                  r.active
                                    ? d.links.find((l) => l.roomId === r.id)?.readiness || 'UNLINKED'
                                    : 'ARCHIVED'
                                }
                              />,
                              <div className="pd-actions">
                                <button
                                  onClick={() => open('room', 'Edit room', { ...r, facilityId: p?.id })}
                                >
                                  Edit
                                </button>
                                <button onClick={() => stays({ roomId: r.id })}>Bookings</button>
                              </div>,
                            ];
                          })}
                      />
                    )}
                    {tab === 'Temples & seva' && (
                      <Sites data={{ ...d, temples: d.temples.filter((t) => matches(t)) }} save={load} />
                    )}
                    {tab === 'Payments' && (
                      <>
                        <Table
                          head={['Payment', 'Reference', 'Amount', 'Status', 'Action']}
                          rows={d.payments
                            .filter((p) => matches(p))
                            .map((p) => [
                              '#' + p.id,
                              p.serviceRequestId
                                ? 'Request #' + p.serviceRequestId
                                : p.roomBookingId
                                  ? 'Room #' + p.roomBookingId
                                  : p.poojaBookingId
                                    ? 'Pooja #' + p.poojaBookingId
                                    : 'Order #' + p.orderId,
                              rupees(p.amount),
                              <Tag v={p.status} />,
                              <button onClick={() => open('payment', 'Payment #' + p.id, p)}>
                                Details
                              </button>,
                            ])}
                        />
                        {d.refunds
                          .filter((r) => matches(r))
                          .map((r) => (
                            <p key={r.id}>
                              {r.target} · {r.reference} · {date(r.createdAt)}
                            </p>
                          ))}
                      </>
                    )}
                    {tab === 'Activity' && (
                      <Table
                        head={['Activity', 'Record', 'Message', 'Actor', 'Time (IST)']}
                        rows={d.activity
                          .filter((a) => matches(a))
                          .map((a) => [
                            words(a.action),
                            a.reference,
                            a.message,
                            '#' + a.actorId,
                            date(a.createdAt),
                          ])}
                      />
                    )}
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </main>
      {data && modal && (
        <Dialog
          key={kind + g.id}
          close={() => {
            show(undefined);
            fail('');
          }}
          title={modal.title}
          error={error}
          busy={busy}
        >
          {kind === 'assign' && <Review row={g} direct data={d} token={token} save={load} />}
          {kind === 'partner' && (
            <>
              <div className="pd-actions">
                <Tag v={g.state} />
                {g.state !== 'ARCHIVED' && (
                  <button
                    onClick={() =>
                      open(g.role === 'ASTROLOGER' ? 'astro' : 'profile', 'Edit profile', g)
                    }
                  >
                    Edit profile
                  </button>
                )}
                {g.role === 'ASTROLOGER' ? (
                  <>
                    <button onClick={() => navigate('astrologers')}>Identity review & approval</button>
                    <button
                      className="danger"
                      onClick={() => {
                        if (confirm('Deactivate this SGV profile?'))
                          void load('!astrologers/' + g.id, {});
                      }}
                    >
                      Deactivate
                    </button>
                  </>
                ) : (
                  g.state !== 'ARCHIVED' && (
                    <button className="danger" onClick={() => open('archive', 'Remove partner role', g)}>
                      Remove role
                    </button>
                  )
                )}
              </div>
              {g.role === 'ASTROLOGER' ? (
                <>
                  {values({
                    name: g.name,
                    phone: find(d.partners, g.userId)?.phone,
                    specialization: g.specialization,
                    languages: g.languages,
                    experience: g.experience,
                    available: g.available,
                    identity: g.review,
                  })}
                  <h3>Consultations</h3>
                  {d.consultations
                    .filter((c) => c.astrologerId === g.id)
                    .map((c) => (
                      <p key={c.id}>
                        #{c.id} · {c.customerName} · {c.topic} · {c.status} · {day(c.scheduledAt)}
                      </p>
                    ))}
                </>
              ) : (
                <>
                  <Review row={g} data={d} token={token} save={load} />
                  {g.role === 'LODGE' && (
                    <>
                      <h3>Properties</h3>
                      <div className="pd-actions">
                        {d.facilities
                          .filter((f) => g.scopes.includes(f.id))
                          .map((f) => (
                            <button key={f.id} onClick={() => open('property', f.name, f)}>
                              {f.name}
                            </button>
                          ))}
                        <button
                          onClick={() =>
                            open('site', 'Add property', {
                              name: g.profile.propertyName,
                              address: g.profile.propertyAddress,
                            })
                          }
                        >
                          Add property
                        </button>
                      </div>
                    </>
                  )}
                  {types[g.role] && (
                    <>
                      <h3>Listings</h3>
                      <div className="pd-actions">
                        {list
                          .filter((l) => l.role === g.role && l.userId === g.userId)
                          .map((l) => (
                            <button key={l.id} onClick={() => open('listing', l.draft.name, l)}>
                              {l.draft.name} · {words(l.state)}
                            </button>
                          ))}
                        {g.state === 'APPROVED' && (
                          <button
                            onClick={() =>
                              open('listing', 'Create ' + types[g.role], {
                                role: g.role,
                                userId: g.userId,
                              })
                            }
                          >
                            Create {types[g.role].toLowerCase()}
                          </button>
                        )}
                      </div>
                    </>
                  )}
                  <h3>Assignments</h3>
                  <div className="pd-actions">
                    {jobs
                      .filter((t) => t.role === g.role && t.userId === g.userId)
                      .map((t) => (
                        <button key={t.id} onClick={() => work(t)}>
                          {t.info.title} · {t.customer?.name} · {words(t.state)}
                        </button>
                      ))}
                  </div>
                </>
              )}
            </>
          )}
          {['profile', 'astro', 'site', 'room'].includes(kind) && (
            <Editor kind={kind} r={g} d={d} save={load} />
          )}
          {kind === 'archive' && (
            <form
              onSubmit={(e) => {
                const f = fields(e);
                void load('manage', { grantId: g.id, revision: g.revision, reason: f.get('reason') });
              }}
            >
              <p>
                Remove {labels[g.role]} access for {g.profile.name}? Existing records and other roles
                will remain available.
              </p>
              <Field k="reason" kind="area" max={500} />
              <button className="danger">Confirm removal</button>
            </form>
          )}
          {kind === 'work' && <Work t={g} d={d} save={load} />}
          {kind === 'listing' && (
            <>
              <Listing r={g} d={d} token={token} save={load} />
              {g.id && (
                <>
                  <h3>{g.role === 'TEACHER' ? 'Enrolments' : 'Related work'}</h3>
                  {jobs
                    .filter((t) => t.listingId === g.id)
                    .map((t) => (
                      <p key={t.id}>
                        <button onClick={() => work(t)}>
                          {t.customer?.name} · {t.batch} · {words(t.state)} {t.payment?.status}
                        </button>
                      </p>
                    ))}
                </>
              )}
            </>
          )}
          {kind === 'property' && (
            <>
              <p>
                {g.address} · {find(d.temples, g.templeId)?.name}
              </p>
              <h3>Current owner</h3>
              {owners(d, g.id).map((o) => (
                <div key={o.id}>
                  {values({ name: o.name, phone: o.phone, email: o.email, city: o.place })}
                  {admin && (
                    <button
                      onClick={() =>
                        view(d.grants.find((a) => a.userId === o.id && a.role === 'LODGE')!)
                      }
                    >
                      Manage owner
                    </button>
                  )}
                </div>
              ))}
              {!owners(d, g.id).length && (
                <p>Assign this property to a verified owner under Lodge / Hotel Owner.</p>
              )}
              <div className="pd-actions">
                {admin && <button onClick={() => go('Partners', 'LODGE')}>Owners</button>}
                <button onClick={() => open('site', 'Edit property', g)}>Edit property</button>
                <button className="sg-main" onClick={() => stays({ facilityId: g.id })}>
                  Guest bookings
                </button>
                {g.active && (
                  <button
                    className="danger"
                    onClick={() => {
                      if (confirm('Archive this property?'))
                        void load('facility', {
                          facilityId: g.id,
                          templeId: g.templeId,
                          name: g.name,
                          address: g.address,
                          active: false,
                        });
                    }}
                  >
                    Archive property
                  </button>
                )}
              </div>
              <h3>Rooms</h3>
              {g.active && (
                <button
                  onClick={() => open('room', 'Add room', { facilityId: g.id, templeId: g.templeId })}
                >
                  Add room
                </button>
              )}
              {d.rooms
                .filter((r) => property(d, r.id)?.id === g.id)
                .map((r) => (
                  <section key={r.id}>
                    <b>
                      {r.name} · {r.type}
                    </b>
                    <p>
                      {rupees(r.pricePerNight)} / night · Capacity {r.capacity} ·{' '}
                      {r.active ? 'Active' : 'Archived'}
                    </p>
                    <div className="pd-actions">
                      <button onClick={() => stays({ roomId: r.id })}>Bookings</button>
                      <button onClick={() => open('room', 'Edit room', { ...r, facilityId: g.id })}>
                        Edit room
                      </button>
                      {r.active && (
                        <button
                          className="danger"
                          onClick={() => {
                            if (confirm('Archive ' + r.name + '?'))
                              void load('room', {
                                roomId: r.id,
                                facilityId: g.id,
                                name: r.name,
                                type: r.type || 'Standard',
                                description: r.description || '',
                                capacity: r.capacity,
                                pricePerNight: Number(r.pricePerNight),
                                active: false,
                              });
                          }}
                        >
                          Archive room
                        </button>
                      )}
                    </div>
                  </section>
                ))}
            </>
          )}
          {kind === 'stay' && (
            <>
              <Tag v={g.status} />
              <h3>Booked by</h3>
              {values({
                ...g.customer,
                created: date(g.createdAt),
                total: rupees(g.amount),
                arrival: day(g.checkIn),
                departure: day(g.checkOut),
                guests: g.guests,
                room: g.room.name,
                type: g.room.type,
                temple: g.room.temple.name,
                operation: g.operation,
              })}
              <h3>Property at booking</h3>
              {g.atBooking ? values(g.atBooking) : <p>No historical owner recorded.</p>}
              <h3>Current property & owner</h3>
              {values({
                property: property(d, g.roomId)?.name,
                address: property(d, g.roomId)?.address,
              })}
              {owners(d, property(d, g.roomId)?.id).map((o) => (
                <div key={o.id}>{values({ owner: o.name, phone: o.phone, email: o.email })}</div>
              ))}
              {g.payments && (
                <>
                  <h3>Payment history</h3>
                  {g.payments.length ? (
                    g.payments.map((p: Row) => (
                      <div key={p.id}>
                        {values({
                          amount: rupees(p.amount),
                          status: p.status,
                          reference: p.providerPaymentId || p.id,
                          date: date(p.createdAt),
                        })}
                      </div>
                    ))
                  ) : (
                    <p>No recorded payment.</p>
                  )}
                </>
              )}
              {['PENDING', 'CONFIRMED'].includes(g.status) && (
                <div className="pd-actions">
                  {[g.status === 'PENDING' ? 'CONFIRMED' : 'COMPLETED', 'CANCELLED'].map((state) => (
                    <button
                      key={state}
                      className={state === 'CANCELLED' ? 'danger' : 'sg-main'}
                      onClick={() => {
                        if (confirm('Change booking #' + g.id + ' to ' + words(state) + '?'))
                          void load('@roomBookings/' + g.id, { status: state });
                      }}
                    >
                      {state === 'CONFIRMED'
                        ? 'Confirm booking'
                        : state === 'CANCELLED'
                          ? 'Cancel booking'
                          : 'Complete stay'}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
          {kind === 'payment' && (
            <>
              {values(g)}
              {g.status === 'CAPTURED' && (
                <form
                  onSubmit={(e) => {
                    const f = fields(e);
                    void load('refund', { paymentId: g.id, reference: f.get('reference') });
                  }}
                >
                  <Field k="reference" label="Processed Razorpay full refund ID" />
                  <button>Verify completed refund</button>
                </form>
              )}
            </>
          )}
        </Dialog>
      )}
    </div>
  );
}
