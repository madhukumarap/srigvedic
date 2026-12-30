import { RotateCcw, Trash2 } from 'lucide-react';
import type { actionsFor, DeleteCommand } from '../config/recordActions';

type Props = {
  actions: ReturnType<typeof actionsFor>;
  label: string;
  compact?: boolean;
  onAction: (kind: DeleteCommand) => void;
};

// Both entry points open the same confirmation dialog. No request is sent here.
export default function DeletionActions({ actions, label, compact, onAction }: Props) {
  const button = (kind: DeleteCommand, text: string) => {
    const restoring = kind === 'restore';
    const Icon = restoring ? RotateCcw : Trash2;
    return (
      <button
        type="button"
        className={restoring ? 'record-restore' : 'record-delete danger'}
        title={text}
        aria-label={text + ' ' + label}
        onClick={() => onAction(kind)}
      >
        <Icon size={17} aria-hidden="true" />
        {!compact && text}
      </button>
    );
  };
  return (
    <>
      {actions.canTrash && button('delete', 'Delete')}
      {actions.canRestore && button('restore', 'Restore')}
      {actions.canDeletePermanently && button('purge', 'Delete permanently')}
    </>
  );
}
