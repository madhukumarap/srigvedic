import Business from './components/Business';
import ProviderDesk from './components/ProviderDesk';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ChevronRight,
  CircleCheck,
  LoaderCircle,
  Menu,
  Plus,
  RefreshCw,
  X,
  LogOut,
  Pencil,
  Trash2,
  ArrowLeft,
} from 'lucide-react';
import Login from './components/Login';
import Sidebar from './components/Sidebar';
import Overview from './components/Overview';
import RecordTable, { StatusPill, Thumbnail } from './components/RecordTable';
import RecordModal from './components/RecordModal';
import Modal from './components/Modal';
import RemovalDialog from './components/RemovalDialog';
import DeletionActions from './components/DeletionActions';
import { actionsFor, type DeleteCommand } from './config/recordActions';
import {
  resources,
  permissions,
  isAdmin,
  type AdminUser,
  type PageKey,
  type Config,
} from './config/resources';
import { request, unwrapList, AuthError, errorText, isAbort, flags, updateMethod } from './lib/api';
import { clearToken, getToken, saveToken } from './lib/session';
import { displayValue, humanize, recordTitle, statusOf, type DataRow } from './lib/format';

type Dialog = { kind: 'add' } | { kind: 'edit' | 'view' | 'remove' | DeleteCommand; row: DataRow };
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
  actions,
  onDelete,
}: {
  row: DataRow;
  config: Config;
  onClose: () => void;
  onEdit?: () => void;
  actions: ReturnType<typeof actionsFor>;
  onDelete: (kind: DeleteCommand) => void;
}) {
  const mark = row.adminTrash as { removedAt: string; removedBy: number } | undefined;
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
            {mark && (
              <p className="muted">
                Moved to Trash by admin #{mark.removedBy} on {displayValue(mark.removedAt, 'datetime')}
              </p>
            )}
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
      <footer className="modal-footer detail-actions">
        <DeletionActions
          actions={actions}
          label={recordTitle(row, config) + ' (ID ' + row.id + ')'}
          onAction={onDelete}
        />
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
  const [desk, setDesk] = useState(false);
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
  const [trash, setTrash] = useState(false);
  const [before, setBefore] = useState<number | null>(null);
  const [hasMore, setHasMore] = useState(false);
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
    setDesk(false);
    clearToken();
    setToken('');
    setUser(null);
    setSessionChecking(false);
    setSessionError('');
    setLoginMessage(message);
    setPage('overview');
    setTrash(false);
    setBefore(null);
    setHasMore(false);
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
    if (!token || !user || user.role === 'SUPER_ADMIN') return;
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
    const query = '?dashboard=1&trash=' + Number(trash) + (before ? '&before=' + before : '');
    request(`/admin/${page}${query}`, { token, signal: controller.signal })
      .then((value) => {
        if (controller.signal.aborted) return;
        const paged = value && typeof value === 'object' && 'trash' in value && 'hasMore' in value;
        if (paged ? value.trash !== trash : trash || before)
          throw new Error('Update the dashboard API before using Trash.');
        const list = unwrapList(value);
        if (list.some((row) => (row.adminTrash != null) !== trash))
          throw new Error('The server returned records from the wrong list. Refresh and try again.');
        setRows((previous) => (before ? [...previous, ...list] : list));
        setHasMore(!!paged && value.hasMore === true);
      })
      .catch((e) => {
        if (isAbort(e)) return;
        if (e instanceof AuthError) {
          onAuthError(e);
          return;
        }
        setHasMore(false);
        setRowError(errorText(e));
        setRows([]);
      })
      .finally(() => {
        if (!controller.signal.aborted) setRowLoading(false);
      });
    return () => controller.abort();
  }, [token, user, page, trash, before, onAuthError, refreshSerial]);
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
  const refresh = () => {
    setBefore(null);
    setRefreshSerial((i) => i + 1);
  };
  function select(next: PageKey, showTrash = false) {
    setDrawer(false);
    if (deleting || (next === page && showTrash === trash)) return;
    setPage(next);
    setTrash(showTrash);
    setBefore(null);
    setHasMore(false);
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
  const resourceKey = page === 'overview' ? null : page;
  const selected =
    resourceKey && user && dialog && dialog.kind !== 'add'
      ? actionsFor(resourceKey, dialog.row, user, perms)
      : null;
  const removalAction =
    dialog?.kind === 'delete' && selected?.canTrash
      ? 'Move to Trash'
      : dialog?.kind === 'restore' && selected?.canRestore
        ? 'Restore'
        : dialog?.kind === 'purge' && selected?.canDeletePermanently
          ? 'Delete permanently'
          : dialog?.kind === 'remove'
            ? selected?.removal
            : undefined;
  const removing = useRef(false);
  async function save(body: DataRow) {
    if (!config || page === 'overview' || !dialog || !user) throw new Error('No record selected.');
    const row = dialog.kind === 'edit' ? dialog.row : null;
    if (row ? !selected?.editable : !perms.create)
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
  async function remove(confirmation: string) {
    if (
      !config ||
      page === 'overview' ||
      !dialog ||
      dialog.kind === 'add' ||
      !removalAction ||
      (dialog.kind === 'purge' && confirmation !== String(dialog.row.id)) ||
      removing.current ||
      dialog.row.id == null ||
      deleting
    )
      return;
    removing.current = true;
    setDeleting(true);
    setActionError('');
    try {
      const id = encodeURIComponent(String(dialog.row.id));
      const suffix =
        dialog.kind === 'delete'
          ? '/dashboard?confirmId=' + id
          : dialog.kind === 'restore'
            ? '/restore?confirmId=' + id
            : dialog.kind === 'purge'
              ? '?permanent=true&confirmId=' + id
              : '';
      const result = await request<{ id: number; action: string }>(`/admin/${page}/${id}${suffix}`, {
        token,
        method: dialog.kind === 'restore' ? 'POST' : 'DELETE',
      });
      if (tokenRef.current !== token) return;
      const expected = {
        'Move to Trash': 'trashed',
        Restore: 'restored',
        'Delete permanently': 'deleted',
        Archive: 'archived',
        Unpublish: 'unpublished',
        Deactivate: 'deactivated',
        Cancel: 'cancelled',
      }[removalAction];
      if (String(result?.id) !== String(dialog.row.id) || result.action !== expected)
        throw new Error('The server did not confirm this action. Refresh and check the record.');
      setDialog(null);
      const message =
        expected === 'trashed'
          ? 'moved to Trash'
          : expected === 'deleted'
            ? 'permanently deleted'
            : expected;
      setNotice(config.singular + ' #' + dialog.row.id + ' ' + message + '.');
      refresh();
    } catch (e) {
      if (e instanceof AuthError) onAuthError(e);
      else setActionError(errorText(e));
    } finally {
      removing.current = false;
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
  const partnerAccess = ['SUPER_ADMIN', 'FINANCE_ADMIN', 'TEMPLE_ADMIN'].includes(user.role);
  if (user.role === 'SUPER_ADMIN' && (page === 'overview' || desk))
    return (
      <Business
        token={token}
        expired={onAuthError}
        logout={() => logout()}
        navigate={(k) => {
          setDesk(false);
          select(k);
          refresh();
        }}
      />
    );
  if (desk && partnerAccess)
    return (
      <ProviderDesk
        token={token}
        role={user.role}
        expired={onAuthError}
        navigate={(page) => {
          setDesk(false);
          select(page);
          refresh();
        }}
        close={() => {
          setDesk(false);
          refresh();
        }}
      />
    );
  const title = config?.label || 'Overview';
  return (
    <div className="shell">
      <Sidebar
        partners={
          partnerAccess
            ? () => {
                setDrawer(false);
                setDesk(true);
              }
            : undefined
        }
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
          {partnerAccess && (
            <button className="pd-entry" onClick={() => setDesk(true)}>
              Business dashboard · Roles, services and bookings →
            </button>
          )}
          <header className="page-header">
            <div>
              <h1>{title}</h1>
              <p>{config?.description || 'Your administration workspace at a glance.'}</p>
            </div>
            <div className="actions">
              <button onClick={refresh} disabled={busy} title="Refresh data">
                <RefreshCw size={17} className={busy ? 'spin' : ''} /> Refresh
              </button>
              {config && perms.delete && (
                <button type="button" onClick={() => select(page, !trash)} disabled={deleting}>
                  {trash ? <ArrowLeft size={17} /> : <Trash2 size={17} />}
                  {trash ? 'Back to records' : 'Trash'}
                </button>
              )}
              {config && !trash && perms.create && (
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
          {config && resourceKey ? (
            <>
              {page === 'users' && !perms.edit && !perms.delete && (
                <div className="notice">
                  <AlertCircle size={18} /> Your current dashboard settings allow viewing user accounts
                  only.
                </div>
              )}
              {page === 'shopOrders' && rows.some((row) => !row.paymentStatus) && (
                <div className="notice">
                  <AlertCircle size={18} /> Payment information is unavailable. Check the commerce
                  database setup before managing these orders.
                </div>
              )}
              <RecordTable
                resource={resourceKey}
                actor={user}
                key={page + (trash ? '-trash' : '')}
                trash={trash}
                hasMore={hasMore}
                onLoadMore={() => setBefore(Number(rows[rows.length - 1]?.id))}
                config={config}
                rows={rows}
                loading={rowLoading}
                error={rowError}
                onRetry={refresh}
                permissions={perms}
                onView={(row) => setDialog({ kind: 'view', row })}
                onEdit={(row) => setDialog({ kind: 'edit', row })}
                onRemove={(row) => setDialog({ kind: 'remove', row })}
                onDelete={(kind, row) => setDialog({ kind, row })}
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
      {dialog && config && resourceKey && (dialog.kind === 'add' || dialog.kind === 'edit') && (
        <RecordModal
          resource={resourceKey}
          key={dialog.kind === 'edit' ? String(dialog.row.id) : 'add'}
          config={config}
          row={dialog.kind === 'edit' ? dialog.row : null}
          token={token}
          onSave={save}
          onClose={closeDialog}
          onAuthError={onAuthError}
        />
      )}
      {dialog?.kind === 'view' && config && selected && (
        <ViewRecord
          row={dialog.row}
          config={config}
          onClose={closeDialog}
          onEdit={selected?.editable ? () => setDialog({ kind: 'edit', row: dialog.row }) : undefined}
          actions={selected}
          onDelete={(kind) => setDialog({ kind, row: dialog.row })}
        />
      )}
      {dialog && dialog.kind !== 'add' && config && resourceKey && removalAction && (
        <RemovalDialog
          key={String(dialog.row.id)}
          resource={resourceKey}
          config={config}
          row={dialog.row}
          action={removalAction}
          busy={deleting}
          error={actionError}
          onClose={closeDialog}
          onConfirm={remove}
        />
      )}
    </div>
  );
}
