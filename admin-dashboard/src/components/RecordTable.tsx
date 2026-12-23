import { useState } from 'react';
import {
  Eye,
  Pencil,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Search,
  X,
  Filter,
  FolderOpen,
  ImageOff,
} from 'lucide-react';
import type { Config } from '../config/resources';
import { recordTitle, humanize, displayValue, statusOf, type DataRow } from '../lib/format';
import { assetUrl } from '../lib/api';
export function StatusPill({ value }: { value: string }) {
  if (!value) return <span className="muted">—</span>;
  const kind = [
    'ACTIVE',
    'PUBLISHED',
    'PAID',
    'CONFIRMED',
    'COMPLETED',
    'DELIVERED',
    'CAPTURED',
  ].includes(value)
    ? 'positive'
    : ['INACTIVE', 'CANCELLED', 'FAILED', 'BLOCKED', 'REFUNDED'].includes(value)
      ? 'negative'
      : ['PENDING', 'PROCESSING', 'SHIPPED', 'DRAFT'].includes(value)
        ? 'pending'
        : 'neutral';
  return (
    <span className={'status ' + kind}>
      <i />
      {humanize(value)}
    </span>
  );
}
export function Thumbnail({
  row,
  config,
  large = false,
}: {
  row: DataRow;
  config: Config;
  large?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const src = assetUrl(row.imageUrl || row.coverImageUrl);
  const Icon = config.icon;
  return (
    <span className={'thumb ' + (large ? 'large' : '')}>
      {src && !failed ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      ) : (
        <Icon size={large ? 33 : 19} />
      )}
    </span>
  );
}
type Props = {
  config: Config;
  rows: DataRow[];
  loading: boolean;
  error: string;
  onRetry: () => void;
  permissions: { edit: boolean; create: boolean; delete: boolean };
  onView: (row: DataRow) => void;
  onEdit: (row: DataRow) => void;
  onDelete: (row: DataRow) => void;
  onAdd: () => void;
};
export default function RecordTable({
  config,
  rows,
  loading,
  error,
  onRetry,
  permissions,
  onView,
  onEdit,
  onDelete,
  onAdd,
}: Props) {
  const [search, setSearch] = useState(''),
    [status, setStatus] = useState(''),
    [page, setPage] = useState(1),
    [pageSize, setPageSize] = useState(10);
  const statuses = [...new Set(rows.map((r) => statusOf(r, config.statusKey)).filter(Boolean))].sort();
  const query = search.trim().toLowerCase(),
    filtered = rows.filter(
      (r) =>
        (!query ||
          [...config.searchable, 'id'].some((k) =>
            String(r[k] ?? '')
              .toLowerCase()
              .includes(query),
          )) &&
        (!status || statusOf(r, config.statusKey) === status),
    );
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize)),
    current = Math.min(page, pages),
    start = (current - 1) * pageSize,
    end = Math.min(current * pageSize, filtered.length);
  function clear() {
    setSearch('');
    setStatus('');
    setPage(1);
  }
  return (
    <section className="data-panel" aria-label={config.label + ' records'}>
      <div className="data-header">
        <div>
          <h2>{config.label}</h2>
          <p>
            {loading
              ? 'Loading records…'
              : rows.length.toLocaleString('en-IN') + ' loaded record' + (rows.length === 1 ? '' : 's')}
          </p>
        </div>
        <div className="data-controls">
          <div className="search-field">
            <Search size={17} />
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder={'Search ' + config.label.toLowerCase() + '…'}
              aria-label="Search records"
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
                <X size={16} />
              </button>
            )}
          </div>
          {config.statusKey && (
            <div className="filter-field">
              <Filter size={15} />
              <select
                aria-label="Filter by status"
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">All statuses</option>
                {statuses.map((s) => (
                  <option key={s} value={s}>
                    {humanize(s)}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>
      {error ? (
        <div className="empty-state" role="alert">
          <span className="section-icon">
            <FolderOpen size={26} />
          </span>
          <h3>Could not load {config.label.toLowerCase()}</h3>
          <p>{error}</p>
          <button onClick={onRetry}>Try again</button>
        </div>
      ) : loading ? (
        <div className="skeleton-table" aria-busy="true" aria-label="Loading records">
          {Array.from({ length: 6 }, (_, i) => (
            <div className="skeleton-row" key={i}>
              <span />
              <span />
              <span />
              <span />
              <span />
            </div>
          ))}
        </div>
      ) : !filtered.length ? (
        <div className="empty-state">
          <span className="section-icon">
            <FolderOpen size={26} />
          </span>
          <h3>{query || status ? 'No matching records' : 'No records yet'}</h3>
          <p>
            {query || status
              ? 'Try changing the search or status filter.'
              : 'Records will appear here once they are available from the server.'}
          </p>
          {query || status ? (
            <button onClick={clear}>Clear filters</button>
          ) : permissions.create ? (
            <button className="primary" onClick={onAdd}>
              Add {config.singular.toLowerCase()}
            </button>
          ) : null}
        </div>
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">{config.singular}</th>
                {config.columns.map((c) => (
                  <th scope="col" key={c.key}>
                    {c.label}
                  </th>
                ))}
                <th scope="col" className="actions-col">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {filtered.slice(start, end).map((row, i) => {
                const id = row.id;
                const sub = row.nameKn || row.titleKn;
                return (
                  <tr key={id == null ? `unknown-${i}` : String(id)}>
                    <td>
                      <div className="record-cell">
                        <Thumbnail
                          key={String(row.imageUrl || row.coverImageUrl || '')}
                          row={row}
                          config={config}
                        />
                        <div>
                          <strong>{recordTitle(row, config)}</strong>
                          <span>
                            {id == null ? 'No ID' : '#' + id}
                            {sub ? ' · ' + String(sub) : ''}
                          </span>
                        </div>
                      </div>
                    </td>
                    {config.columns.map((c) => (
                      <td key={c.key}>
                        {c.format === 'status' ? (
                          <StatusPill value={statusOf(row, c.key)} />
                        ) : (
                          <span title={displayValue(row[c.key], c.format)} className="cell-value">
                            {displayValue(row[c.key], c.format)}
                          </span>
                        )}
                      </td>
                    ))}
                    <td>
                      <div className="row-actions">
                        <button
                          className="icon-button"
                          onClick={() => onView(row)}
                          title="View details"
                          aria-label={'View ' + recordTitle(row, config)}
                        >
                          <Eye size={17} />
                        </button>
                        {permissions.edit && id != null && (
                          <button
                            className="icon-button"
                            title="Edit"
                            aria-label={'Edit ' + recordTitle(row, config)}
                            onClick={() => onEdit(row)}
                          >
                            <Pencil size={16} />
                          </button>
                        )}
                        {permissions.delete && id != null && (
                          <button
                            className="icon-button danger"
                            title="Delete"
                            aria-label={'Delete ' + recordTitle(row, config)}
                            onClick={() => onDelete(row)}
                          >
                            <Trash2 size={16} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <footer className="table-footer">
        <span>
          {filtered.length ? `Showing ${start + 1}–${end} of ${filtered.length}` : '0 records'}
          {rows.length >= 200 ? ' · API list may be limited' : ''}
        </span>
        <div className="pagination">
          <label>
            Rows{' '}
            <select
              aria-label="Rows per page"
              value={pageSize}
              onChange={(e) => {
                setPageSize(+e.target.value);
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
            <ChevronLeft size={19} />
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
            <ChevronRight size={19} />
          </button>
        </div>
      </footer>
    </section>
  );
}
