import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ChevronRight,
  CircleCheck,
  LoaderCircle,
  Menu,
  Plus,
  RefreshCw,
  X,
  LogOut,
  Trash2,
  Pencil,
} from 'lucide-react';
import ShopOrderModal from './components/ShopOrderModal';
import Login from './components/Login';
import Sidebar from './components/Sidebar';
import Overview from './components/Overview';
import RecordTable, { StatusPill, Thumbnail } from './components/RecordTable';
import RecordModal from './components/RecordModal';
import Modal from './components/Modal';
import {
  resources,
  permissions,
  isAdmin,
  type AdminUser,
  type PageKey,
  type ResourceKey,
  type Config,
} from './config/resources';
import { request, unwrapList, AuthError, errorText, isAbort, flags, updateMethod } from './lib/api';
import { clearToken, getToken, saveToken } from './lib/session';
import { displayValue, humanize, recordTitle, statusOf, type DataRow } from './lib/format';

type Dialog = { kind: 'add' } | { kind: 'edit' | 'view' | 'delete'; row: DataRow };
function readUser(response: unknown): unknown {
  if (response && typeof response === 'object') {
    if ('user' in response) return response.user;
    if (
      'data' in response &&
      response.data &&
      typeof response.data === 'object' &&
      'user' in response.data
    )
      return response.data.user;
  }
  return response;
}
function detailsValue(key: string, value: unknown, config: Config) {
  const f = config.fields.find((x) => x.name === key),
    c = config.columns.find((x) => x.key === key);
  const format =
    c?.format ||
    (f?.type === 'date'
      ? 'date'
      : f?.type === 'datetime-local' || key.endsWith('At')
        ? 'datetime'
        : undefined);
  if (format === 'status' || key === config.statusKey)
    return <StatusPill value={statusOf({ [key]: value }, key)} />;
  return (
    <span className={typeof value === 'object' ? 'mono detail-json' : undefined}>
      {displayValue(value, format)}
    </span>
  );
}
function ViewRecord({
  row,
  config,
  onClose,
  onEdit,
}: {
  row: DataRow;
  config: Config;
  onClose: () => void;
  onEdit?: () => void;
}) {
  const keys = [
    ...new Set([
      'id',
      ...config.fields.map((f) => f.name),
      ...config.columns.map((c) => c.key),
      ...(config.detailKeys || []),
      'createdAt',
      'updatedAt',
    ]),
  ].filter((k) => row[k] !== undefined);
  return (
    <Modal title={config.singular + ' details'} onClose={onClose}>
      <div className="modal-body">
        <div className="detail-heading">
          <Thumbnail row={row} config={config} large />
          <div>
            <h3>{recordTitle(row, config)}</h3>
            <p className="muted">#{String(row.id ?? '—')}</p>
          </div>
        </div>
        <dl className="detail-grid">
          {keys.map((key) => (
            <div key={key}>
              <dt>
                {config.fields.find((f) => f.name === key)?.label ||
                  config.columns.find((c) => c.key === key)?.label ||
                  humanize(key)}
              </dt>
              <dd>{detailsValue(key, row[key], config)}</dd>
            </div>
          ))}
        </dl>
      </div>
      <footer className="modal-footer">
        <button onClick={onClose}>Close</button>
        {onEdit && (
          <button className="primary" onClick={onEdit}>
            <Pencil size={16} /> Edit record
          </button>
        )}
      </footer>
    </Modal>
  );
}

export default function App() {
  const [token, setToken] = useState(getToken),
    tokenRef = useRef(token);
  const [user, setUser] = useState<AdminUser | null>(null),
    [sessionChecking, setSessionChecking] = useState(!!token),
    [sessionError, setSessionError] = useState(''),
    [loginMessage, setLoginMessage] = useState('');
  const [page, setPage] = useState<PageKey>('overview'),
    [drawer, setDrawer] = useState(false),
    [refreshSerial, setRefreshSerial] = useState(0),
    [sessionSerial, setSessionSerial] = useState(0);
  const [rows, setRows] = useState<DataRow[]>([]),
    [rowLoading, setRowLoading] = useState(true),
    [rowError, setRowError] = useState('');
  const [schema, setSchema] = useState<Record<string, string[]> | null>(null);
  const [overview, setOverview] = useState<DataRow | null>(null),
    [overviewLoading, setOverviewLoading] = useState(true),
    [overviewError, setOverviewError] = useState('');
  const [notice, setNotice] = useState(''),
    [dialog, setDialog] = useState<Dialog | null>(null),
    [deleting, setDeleting] = useState(false),
    [actionError, setActionError] = useState('');
  const logout = useCallback((message = '') => {
    tokenRef.current = '';
    clearToken();
    setToken('');
    setUser(null);
    setSessionChecking(false);
    setSessionError('');
    setLoginMessage(message);
    setPage('overview');
    setRows([]);
    setOverview(null);
    setDialog(null);
    setNotice('');
    setActionError('');
    setDrawer(false);
  }, []);
  const onAuthError = useCallback((error: AuthError) => logout(error.message), [logout]);
  const performLogin = useCallback((next: string, _user: AdminUser) => {
    tokenRef.current = next;
    saveToken(next);
    setLoginMessage('');
    setSessionChecking(true);
    setToken(next);
  }, []);
  // Validate the server-side identity and role on every restored or new session.
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    setSessionChecking(true);
    setSessionError('');
    request('/auth/me', { token, signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        const current = readUser(data);
        if (!isAdmin(current)) {
          logout('This account does not have administrator access.');
          return;
        }
        setUser(current);
      })
      .catch((e) => {
        if (isAbort(e)) return;
        if (e instanceof AuthError) {
          onAuthError(e);
          return;
        }
        setSessionError(errorText(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) setSessionChecking(false);
      });
    return () => controller.abort();
  }, [token, sessionSerial, logout, onAuthError]);
  useEffect(() => {
    if (!token || !user) return;
    const controller = new AbortController();
    setOverviewLoading(true);
    setOverviewError('');
    request('/admin/overview', { token, signal: controller.signal })
      .then((value) => {
        if (controller.signal.aborted) return;
        const data = value && typeof value === 'object' && 'data' in value ? value.data : value;
        if (!data || typeof data !== 'object' || Array.isArray(data))
          throw new Error('Unexpected overview response.');
        setOverview(data as DataRow);
      })
      .catch((e) => {
        if (isAbort(e)) return;
        if (e instanceof AuthError) {
          onAuthError(e);
          return;
        }
        setOverviewError(errorText(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) setOverviewLoading(false);
      });
    return () => controller.abort();
  }, [token, user, onAuthError, refreshSerial]);
  useEffect(() => {
    if (!user || !token || page === 'overview') return;
    const controller = new AbortController();
    setRowLoading(true);
    setRowError('');
    request(`/admin/${page}`, { token, signal: controller.signal })
      .then((value) => {
        if (!controller.signal.aborted) setRows(unwrapList(value));
      })
      .catch((e) => {
        if (isAbort(e)) return;
        if (e instanceof AuthError) {
          onAuthError(e);
          return;
        }
        setRowError(errorText(e));
        setRows([]);
      })
      .finally(() => {
        if (!controller.signal.aborted) setRowLoading(false);
      });
    return () => controller.abort();
  }, [token, user, page, onAuthError, refreshSerial]);
  useEffect(() => {
    if (!token || !user) return;
    const controller = new AbortController();
    setSchema(null);
    request<Record<string, string[]>>('/admin/schema', { token, signal: controller.signal })
      .then((x) => {
        if (!controller.signal.aborted) setSchema(x);
      })
      .catch((e) => {
        if (e instanceof AuthError) onAuthError(e);
      });
    return () => controller.abort();
  }, [token, user, onAuthError]);
  const refresh = () => setRefreshSerial((i) => i + 1);
  function select(next: PageKey) {
    setDrawer(false);
    if (next === page) return;
    setPage(next);
    setRows([]);
    setRowLoading(true);
    setRowError('');
    setNotice('');
    setActionError('');
    setDialog(null);
  }
  function closeDialog() {
    if (!deleting) {
      setDialog(null);
      setActionError('');
    }
  }
  const config =
    page === 'overview'
      ? null
      : (() => {
          const base: Config = resources[page];
          const allowed = schema?.[page];
          if (!allowed) return base;
          const aliases: Record<string, string> = {
            title: 'name',
            name: 'title',
            titleKn: 'nameKn',
            nameKn: 'titleKn',
            categoryId: 'productCategoryId',
            rahukala: 'rahuKalam',
          };
          const fields = base.fields.flatMap((f) =>
            allowed.includes(f.name)
              ? [f]
              : allowed.includes(aliases[f.name] || '')
                ? [{ ...f, name: aliases[f.name] }]
                : [],
          );
          return {
            ...base,
            fields,
            columns: base.columns.map((c) =>
              allowed.includes(aliases[c.key] || '') && !allowed.includes(c.key)
                ? { ...c, key: aliases[c.key] }
                : c,
            ),
          };
        })();
  const perms =
    page === 'overview' || !user
      ? { create: false, edit: false, delete: false }
      : permissions(page, user.role, flags);
  async function save(body: DataRow) {
    if (!config || page === 'overview' || !dialog || !user) throw new Error('No record selected.');
    const row = dialog.kind === 'edit' ? dialog.row : null;
    if (row ? !perms.edit : !perms.create)
      throw new Error('This action is not supported for your role or configured backend.');
    if (row && row.id == null) throw new Error('This record does not have an ID.');
    if (row && !Object.keys(body).length) {
      setDialog(null);
      setNotice('No changes to save.');
      return;
    }
    try {
      const resource = page;
      await request(`/admin/${resource}` + (row ? `/${encodeURIComponent(String(row.id))}` : ''), {
        token,
        method: row ? updateMethod : 'POST',
        body,
      });
      if (tokenRef.current !== token) return;
      setDialog(null);
      setNotice(`${config.singular} ${row ? 'updated' : 'created'} successfully.`);
      refresh();
    } catch (e) {
      if (e instanceof AuthError) {
        onAuthError(e);
        return;
      }
      throw e;
    }
  }
  async function remove() {
    if (
      !config ||
      page === 'overview' ||
      dialog?.kind !== 'delete' ||
      !perms.delete ||
      dialog.row.id == null ||
      deleting
    )
      return;
    setDeleting(true);
    setActionError('');
    try {
      await request(`/admin/${page}/${encodeURIComponent(String(dialog.row.id))}`, {
        token,
        method: 'DELETE',
      });
      if (tokenRef.current !== token) return;
      setDialog(null);
      setNotice(config.singular + ' deleted.');
      refresh();
    } catch (e) {
      if (e instanceof AuthError) onAuthError(e);
      else setActionError(errorText(e));
    } finally {
      setDeleting(false);
    }
  }
  if (!token) return <Login message={loginMessage} onLogin={performLogin} />;
  if (sessionChecking || !user)
    return (
      <div className="session-screen">
        <img src={import.meta.env.BASE_URL + 'icon.png'} alt="Sri G Vedic" />
        {sessionChecking ? (
          <>
            <LoaderCircle className="spin" size={27} />
            <h2>Checking your session…</h2>
          </>
        ) : (
          <>
            <AlertCircle size={28} />
            <h2>Unable to verify your session</h2>
            <p>{sessionError || 'The server did not return your account details.'}</p>
            <div className="actions">
              <button className="primary" onClick={() => setSessionSerial((s) => s + 1)}>
                <RefreshCw size={17} /> Try again
              </button>
              <button onClick={() => logout()}>
                <LogOut size={17} /> Sign out
              </button>
            </div>
          </>
        )}
      </div>
    );
  const busy = page === 'overview' ? overviewLoading : rowLoading;
  const title = config?.label || 'Overview';
  return (
    <div className="shell">
      <Sidebar
        active={page}
        onSelect={select}
        user={user}
        onLogout={() => logout()}
        open={drawer}
        onClose={() => setDrawer(false)}
      />
      <div className="workspace">
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="icon-button mobile-menu"
              onClick={() => setDrawer(true)}
              aria-label="Open navigation"
            >
              <Menu size={22} />
            </button>
            <button className="breadcrumb-home" onClick={() => select('overview')}>
              Administration
            </button>
            <ChevronRight size={15} />
            <span>{title}</span>
          </div>
          <div className="top-account">
            <div className="account-dot" />
            <span>{humanize(user.role)}</span>
            <span className="avatar top-avatar">
              {(user.name || user.email || 'A')[0].toUpperCase()}
            </span>
          </div>
        </header>
        <main className="main-content">
          <header className="page-header">
            <div>
              <h1>{title}</h1>
              <p>{config?.description || 'Your administration workspace at a glance.'}</p>
            </div>
            <div className="actions">
              <button onClick={refresh} disabled={busy} title="Refresh data">
                <RefreshCw size={17} className={busy ? 'spin' : ''} /> Refresh
              </button>
              {config && perms.create && (
                <button className="primary" onClick={() => setDialog({ kind: 'add' })}>
                  <Plus size={19} /> Add {config.singular.toLowerCase()}
                </button>
              )}
            </div>
          </header>
          {notice && (
            <div className="alert success" role="status">
              <CircleCheck size={19} />
              <span>{notice}</span>
              <button
                className="icon-button"
                aria-label="Dismiss notification"
                onClick={() => setNotice('')}
              >
                <X size={17} />
              </button>
            </div>
          )}
          {config ? (
            <>
              {page === 'users' && !perms.edit && (
                <div className="notice">
                  <AlertCircle size={18} /> User accounts are read-only with the supplied admin API.
                </div>
              )}
              <RecordTable
                key={page}
                config={config}
                rows={rows}
                loading={rowLoading}
                error={rowError}
                onRetry={refresh}
                permissions={perms}
                onView={(row) => setDialog({ kind: 'view', row })}
                onEdit={(row) => setDialog({ kind: 'edit', row })}
                onDelete={(row) => setDialog({ kind: 'delete', row })}
                onAdd={() => setDialog({ kind: 'add' })}
              />
            </>
          ) : (
            <Overview
              data={overview}
              loading={overviewLoading}
              error={overviewError}
              user={user}
              onSelect={select}
              refresh={refresh}
            />
          )}
        </main>
      </div>
      {dialog && config && (dialog.kind === 'add' || dialog.kind === 'edit') && (
        <RecordModal
          key={dialog.kind === 'edit' ? String(dialog.row.id) : 'add'}
          config={config}
          row={dialog.kind === 'edit' ? dialog.row : null}
          token={token}
          onSave={save}
          onClose={closeDialog}
          onAuthError={onAuthError}
        />
      )}
      {dialog?.kind === 'view' && page === 'shopOrders' && (
        <ShopOrderModal
          initial={dialog.row}
          token={token}
          canShip={['SUPER_ADMIN', 'STORE_ADMIN'].includes(user.role)}
          onAuthError={onAuthError}
          onClose={closeDialog}
          onChange={refresh}
        />
      )}
      {dialog?.kind === 'view' && page !== 'shopOrders' && config && (
        <ViewRecord
          row={dialog.row}
          config={config}
          onClose={closeDialog}
          onEdit={
            perms.edit && dialog.row.id != null
              ? () => setDialog({ kind: 'edit', row: dialog.row })
              : undefined
          }
        />
      )}
      {dialog?.kind === 'delete' && config && (
        <Modal
          title={'Delete ' + config.singular.toLowerCase() + '?'}
          onClose={closeDialog}
          small
          busy={deleting}
        >
          <div className="modal-body">
            <p>
              <strong>{recordTitle(dialog.row, config)}</strong> will be permanently removed if the
              backend accepts this request. This action cannot be undone.
            </p>
            {actionError && (
              <div className="alert error" role="alert">
                {actionError}
              </div>
            )}
          </div>
          <footer className="modal-footer">
            <button disabled={deleting} onClick={closeDialog}>
              Cancel
            </button>
            <button className="danger-button" disabled={deleting} onClick={remove}>
              {deleting ? <LoaderCircle className="spin" size={17} /> : <Trash2 size={17} />} Delete
            </button>
          </footer>
        </Modal>
      )}
    </div>
  );
}
