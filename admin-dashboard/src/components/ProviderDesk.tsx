import { useState, useEffect, useCallback, type FormEvent } from 'react';
import { request, AuthError } from '../lib/api';
import './providerDesk.css';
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
          <dt>{k}</dt>
          <dd>
            {Array.isArray(v)
              ? v.map((x, i) => (
                  <div key={i}>{typeof x === 'object' ? Object.values(x).join(' · ') : String(x)}</div>
                ))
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
function Review({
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
  const verified = new Set(data.grants.filter((k) => k.state === 'APPROVED').map((k) => k.userId));
  const sites = role === 'LODGE' ? data.facilities : data.temples;
  const who = data.partners.find((p) => p.id === g.userId);
  const read = async (key: string) => {
    setSecret(null);
    setView(key);
    try {
      const r = await request<Row>('/admin/partners/review/' + g.id + '/' + key, { token });
      setSecret(r.data);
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
    <details
      onToggle={(e) => {
        if (!e.currentTarget.open) setSecret(null);
      }}
    >
      <summary>
        {direct
          ? 'Assign another role to a verified partner'
          : g.state + ' · ' + role + ' · ' + g.profile.name + '  #' + g.userId}
      </summary>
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
              <Choices list={data.partners.filter((p) => verified.has(p.id))} />
            </select>
            <select aria-label="Service role" value={role} onChange={(e) => setRole(e.target.value)}>
              {roles.map((r) => (
                <option key={r}>{r}</option>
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
            <legend>Assigned {role === 'LODGE' ? 'lodges' : 'temples'}</legend>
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
                  #{s.id} {s.name}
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
          {g.state === 'APPROVED' && (
            <button className="danger" value="REVOKED">
              Revoke access
            </button>
          )}
        </div>
      </form>
    </details>
  );
}
function Listing({ row: l, save, token }: { row: Row; save: Save; token: string }) {
  const [photo, setPhoto] = useState('');
  const { baseStock, ...draft } = l.draft;
  function send(e: FormEvent<HTMLFormElement>) {
    const f = fields(e),
      action = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement).value;
    if (action === 'edit') {
      try {
        void save('edit', {
          listingId: l.id,
          revision: l.revision,
          role: l.role,
          draft: JSON.parse(String(f.get('draft'))),
        });
      } catch {
        window.alert('Check the JSON.');
      }
    } else if (window.confirm(action + ' · ' + draft.name + '?'))
      void save('listing/' + l.id, { revision: l.revision, action, note: f.get('note') });
  }
  return (
    <details>
      <summary>
        {l.state} · {l.role} · {draft.name} · partner #{l.userId}
      </summary>
      {values(draft)}
      {l.role === 'SELLER' && (
        <>
          <button
            onClick={() =>
              request<Row>('/admin/partners/review/' + l.id + '/product', { token })
                .then((r) => setPhoto(r.data))
                .catch((e) => window.alert(e.message))
            }
          >
            View image
          </button>
          {photo && <img src={'data:image/jpeg;base64,' + photo} alt={draft.name} />}
        </>
      )}
      <form onSubmit={send}>
        {l.state !== 'REMOVAL' && (
          <details>
            <summary>Edit listing before publishing</summary>
            <textarea name="draft" rows={10} defaultValue={JSON.stringify(draft, null, 2)} />
            <button value="edit">Save for review</button>
          </details>
        )}
        <input name="note" placeholder="Note to partner" />
        <div className="pd-actions">
          {l.state === 'REVIEW' && (
            <>
              <button value="APPROVE">Publish</button>
              <button value="RETURN">Request changes</button>
            </>
          )}
          {l.state === 'REMOVAL' && <button value="KEEP">Keep published</button>}
          {l.publicId && (
            <button value="ARCHIVE" className="danger">
              Remove from catalogue
            </button>
          )}
        </div>
      </form>
    </details>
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
export default function ProviderDesk({
  token,
  role,
  close,
  expired,
}: {
  token: string;
  role: string;
  close: () => void;
  expired: (e: AuthError) => void;
}) {
  const tabs =
    role === 'SUPER_ADMIN'
      ? ['Partners', 'Listings', 'Assignments', 'Locations', 'Payments', 'Activity']
      : role === 'FINANCE_ADMIN'
        ? ['Payments']
        : ['Locations'];
  const [tab, setTab] = useState(tabs[0]),
    [data, setData] = useState<Data>(),
    [msg, setMsg] = useState(''),
    [busy, setBusy] = useState(false),
    [query, setQuery] = useState(''),
    [revision, setRevision] = useState(0);
  const load = useCallback(
    async (path?: string, body?: Row) => {
      setBusy(true);
      setMsg('');
      try {
        if (path) await request('/admin/partners/' + path, { token, method: 'POST', body });
        const d = await request<Data>('/admin/partners', { token });
        setData(d);
        setRevision((v) => v + 1);
        if (path) setMsg('Saved');
      } catch (e) {
        if (e instanceof AuthError) expired(e);
        else setMsg(e instanceof Error ? e.message : 'Unable to load partners.');
      } finally {
        setBusy(false);
      }
    },
    [token, expired],
  );
  useEffect(() => {
    void load();
  }, [load]);
  const matches = (r: Row) => JSON.stringify(r).toLowerCase().includes(query.trim().toLowerCase());
  const d = data;
  return (
    <div className="providerDesk">
      <div className="pd-actions">
        <button onClick={close}>← Dashboard</button>
        <button disabled={busy} onClick={() => void load()}>
          Refresh
        </button>
      </div>
      <h1>Service partners</h1>
      <p>Review registrations, publish partner listings and assign work.</p>
      {d?.grants && (
        <div className="pd-summary">
          {[
            [d.grants.filter((g) => g.state === 'PENDING').length, 'Awaiting review'],
            [
              new Set(d.grants.filter((g) => g.state === 'APPROVED').map((g) => g.userId)).size,
              'Approved partners',
            ],
            [
              d.listings.filter((l) => ['REVIEW', 'REMOVAL'].includes(l.state)).length,
              'Listing decisions',
            ],
            [d.tasks.filter((t) => t.state === 'DECLINED').length, 'Declined assignments'],
          ].map(([n, label]) => (
            <div key={label}>
              <strong>{n}</strong>
              {label}
            </div>
          ))}
        </div>
      )}
      <div className="pd-tabs">
        {tabs.map((t) => (
          <button
            key={t}
            aria-pressed={tab === t}
            onClick={() => {
              setTab(t);
              setQuery('');
              setMsg('');
            }}
          >
            {t}
          </button>
        ))}
      </div>
      <input
        type="search"
        aria-label="Filter records"
        placeholder="Filter by name, status or ID"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {busy && <progress />}
      {msg && <p role="status">{msg}</p>}
      {d && (
        <fieldset className="pd-body" key={revision} disabled={busy}>
          {tab === 'Partners' && (
            <>
              <Review row={{}} direct data={d} save={load} token={token} />
              {d.grants.filter(matches).map((g) => (
                <Review key={g.id} row={g} data={d} save={load} token={token} />
              ))}
              {!d.grants.length && <p>Waiting for the first application.</p>}
            </>
          )}
          {tab === 'Listings' &&
            d.listings
              .filter(matches)
              .map((l) => <Listing key={l.id} row={l} token={token} save={load} />)}
          {tab === 'Locations' && (
            <Sites data={{ ...d, temples: d.temples.filter(matches) }} save={load} />
          )}
          {tab === 'Assignments' &&
            d.tasks.filter(matches).map((t) => (
              <details key={t.id}>
                <summary>
                  {t.kind} #{t.recordId} · {t.info.title} · {t.state} ·{' '}
                  {t.userId ? 'Partner #' + t.userId : 'Office queue'}
                </summary>
                {values({ ...t.info, role: t.role, locationId: t.scopeId, batch: t.batch })}
                {!t.listingId && ['PENDING', 'DECLINED'].includes(t.state) && (
                  <form
                    onSubmit={(e) => {
                      const f = fields(e);
                      void load('assign/' + t.id, { userId: f.get('partner'), scopeId: f.get('scope') });
                    }}
                  >
                    {t.role === 'TEMPLE' && !t.scopeId && (
                      <select name="scope" required>
                        <option value="">Temple</option>
                        <Choices list={d.temples.filter((t) => t.active)} />
                      </select>
                    )}
                    <select name="partner" required>
                      <option value="">Approved partner</option>
                      {d.grants
                        .filter(
                          (g) =>
                            g.role === t.role &&
                            g.state === 'APPROVED' &&
                            (!t.scopeId || g.scopes.includes(t.scopeId)),
                        )
                        .map((g) => (
                          <option key={g.id} value={g.userId}>
                            #{g.userId} {g.profile.name}
                          </option>
                        ))}
                    </select>
                    <button>Assign</button>
                  </form>
                )}
              </details>
            ))}
          {tab === 'Payments' && (
            <>
              <p>
                Use the processed Razorpay reference to verify a full booking refund. Shop payments use
                the order screen.
              </p>
              {d.payments.filter(matches).map((p) => (
                <details key={p.id}>
                  <summary>
                    Payment #{p.id} · ₹{p.amount} · {p.status}
                  </summary>
                  {values(p)}
                  {p.status === 'CAPTURED' && (
                    <form
                      onSubmit={(e) => {
                        const f = fields(e);
                        void load('refund', { paymentId: p.id, reference: f.get('reference') });
                      }}
                    >
                      <input name="reference" required placeholder="rfnd_…" />
                      <button>Verify completed refund</button>
                    </form>
                  )}
                </details>
              ))}
              {d.refunds.filter(matches).map((r) => (
                <p key={r.id}>
                  {r.target} · {r.reference} · {date(r.createdAt)}
                </p>
              ))}
            </>
          )}
          {tab === 'Activity' &&
            d.activity.filter(matches).map((a) => (
              <article key={a.id}>
                <b>
                  {a.action} · {a.reference}
                </b>
                <p>{a.message}</p>
                <small>
                  {date(a.createdAt)} IST · Actor #{a.actorId}
                </small>
              </article>
            ))}
        </fieldset>
      )}
    </div>
  );
}
