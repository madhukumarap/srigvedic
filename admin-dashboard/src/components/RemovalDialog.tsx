import { useState } from 'react';
import { Archive, Ban, LoaderCircle, RotateCcw, Trash2 } from 'lucide-react';
import { consequence, type Removal } from '../config/recordActions';
import type { Config, ResourceKey } from '../config/resources';
import { displayValue, humanize, recordTitle, type DataRow } from '../lib/format';
import Modal from './Modal';

type Props = {
  resource: ResourceKey;
  config: Config;
  row: DataRow;
  action: Removal;
  busy: boolean;
  error: string;
  onClose: () => void;
  onConfirm: (confirmation: string) => void;
};
export default function RemovalDialog({
  resource,
  config,
  row,
  action,
  busy,
  error,
  onClose,
  onConfirm,
}: Props) {
  const [confirmation, setConfirmation] = useState('');
  const permanent = action === 'Delete permanently';
  const moving = action === 'Move to Trash';
  const restoring = action === 'Restore';
  const Icon = restoring
    ? RotateCcw
    : permanent || moving
      ? Trash2
      : action === 'Cancel' || action === 'Deactivate'
        ? Ban
        : Archive;
  const title = permanent ? 'Permanently delete' : moving ? 'Delete' : action;
  const id = String(row.id);
  const name = recordTitle(row, config);
  const amount = row.total ?? row.amount;
  const details = [
    name === config.singular + ' #' + id ? '' : 'Record #' + id,
    row.status ? humanize(String(row.status)) : '',
    amount != null ? displayValue(amount, 'money') : '',
    resource === 'communityPosts' && row.authorName ? String(row.authorName) : '',
    row.scheduledAt ? displayValue(row.scheduledAt, 'datetime') : '',
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <Modal
      title={title + ' ' + config.singular.toLowerCase() + '?'}
      onClose={onClose}
      small
      busy={busy}
    >
      <div className={'modal-body removal-body' + (permanent ? ' permanent-removal' : '')}>
        <div className="removal-record">
          <span className={restoring ? 'section-icon restore-icon' : 'section-icon'}>
            <Icon size={22} />
          </span>
          <div>
            <strong>{name}</strong>
            {details && <p className="muted">{details}</p>}
          </div>
        </div>
        <p>{consequence(resource, action)}</p>
        {moving && <p className="trash-hint">A Super Admin can restore this record from Trash.</p>}
        {permanent && (
          <label className="field">
            Type {id} to confirm permanent deletion
            <input
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
              autoComplete="off"
              placeholder="Record ID"
              inputMode="numeric"
              disabled={busy}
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
        <button type="button" disabled={busy} onClick={onClose}>
          {action === 'Cancel' ? 'Go back' : 'Cancel'}
        </button>
        <button
          type="button"
          className={restoring ? 'primary' : 'danger-button'}
          disabled={busy || (permanent && confirmation.trim() !== id)}
          onClick={() => onConfirm(confirmation.trim())}
        >
          {busy ? <LoaderCircle className="spin" size={17} /> : <Icon size={17} />}
          {action === 'Cancel' ? 'Confirm cancellation' : action}
        </button>
      </footer>
    </Modal>
  );
}
