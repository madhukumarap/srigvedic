import { useState } from 'react';
import { Archive, Ban, LoaderCircle, Trash2 } from 'lucide-react';
import { consequence, type Removal } from '../config/recordActions';
import type { Config, ResourceKey } from '../config/resources';
import { recordTitle, type DataRow } from '../lib/format';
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
  const Icon = permanent ? Trash2 : action === 'Cancel' || action === 'Deactivate' ? Ban : Archive;
  const title = permanent ? 'Permanently delete' : action;
  const id = String(row.id);
  return (
    <Modal title={title + ' ' + config.singular.toLowerCase() + '?'} onClose={onClose} small busy={busy}>
      <div className={'modal-body removal-body' + (permanent ? ' permanent-removal' : '')}>
        <div className="removal-record">
          <span className="section-icon">
            <Icon size={22} />
          </span>
          <div>
            <strong>{recordTitle(row, config)}</strong>
            <p className="muted">Record #{id}</p>
          </div>
        </div>
        <p>{consequence(resource, action)}</p>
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
        <button disabled={busy} onClick={onClose}>
          Go back
        </button>
        <button
          className="danger-button"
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
