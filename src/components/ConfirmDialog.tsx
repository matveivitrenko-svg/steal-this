import { useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Loader2, X } from 'lucide-react';
import { useDialog } from '../hooks/useDialog';
import { cx } from '../lib/format';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  loading?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Подтвердить',
  cancelLabel = 'Отмена',
  danger = false,
  loading = false,
  error = null,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialog(dialogRef, open, () => {
    if (!loading) onCancel();
  });

  if (!open) return null;

  return createPortal(
    <div
      className="modal-backdrop modal-backdrop--center"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !loading) onCancel();
      }}
    >
      <div
        ref={dialogRef}
        className="confirm"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby={description ? 'confirm-description' : undefined}
        tabIndex={-1}
      >
        <button
          type="button"
          className="confirm__close"
          aria-label="Закрыть окно"
          onClick={onCancel}
          disabled={loading}
        >
          <X size={18} aria-hidden="true" />
        </button>
        <div className={cx('confirm__icon', danger && 'confirm__icon--danger')}>
          <AlertTriangle size={24} aria-hidden="true" />
        </div>
        <h2 id="confirm-title" className="confirm__title">
          {title}
        </h2>
        {description && (
          <div id="confirm-description" className="confirm__text">
            {description}
          </div>
        )}
        {error && (
          <div className="alert alert--error confirm__error" role="alert">
            {error}
          </div>
        )}
        <div className="confirm__actions">
          <button
            type="button"
            className="btn btn--ghost"
            onClick={onCancel}
            disabled={loading}
            data-autofocus
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={cx('btn', danger ? 'btn--danger' : 'btn--dark')}
            onClick={onConfirm}
            disabled={loading}
          >
            {loading && <Loader2 size={16} className="spin" aria-hidden="true" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
