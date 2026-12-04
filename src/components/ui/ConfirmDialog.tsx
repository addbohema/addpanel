import React, { useId, useRef } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { useDialogA11y } from './useDialogA11y';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'default';
  busy?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Potwierdź',
  cancelLabel = 'Anuluj',
  variant = 'danger',
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descId = useId();

  useDialogA11y({
    open,
    containerRef: dialogRef,
    onClose: onCancel,
    closeDisabled: busy,
  });

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/45 flex items-center justify-center p-4"
      onClick={() => !busy && onCancel()}
    >
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        tabIndex={-1}
        className="bg-white border border-[var(--color-add-border)] rounded-lg w-full max-w-md overflow-hidden shadow-[var(--shadow-overlay)] outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[var(--color-add-border)] flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {variant === 'danger' && (
              <div className="w-8 h-8 rounded-md bg-[#FEF2F2] border border-[#FECACA] flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4 h-4 text-[var(--color-add-danger)]" aria-hidden="true" />
              </div>
            )}
            <h3
              id={titleId}
              className="font-display text-[17px] sm:text-[18px] font-bold text-[var(--color-add-graphite)] leading-snug"
            >
              {title}
            </h3>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label="Zamknij okno"
            className="w-8 h-8 inline-flex items-center justify-center text-[var(--color-add-text-secondary)] hover:text-[var(--color-add-graphite)] hover:bg-[var(--color-add-canvas)] rounded-md transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5">
          <p id={descId} className="text-sm text-[var(--color-add-text-muted)] leading-relaxed">
            {description}
          </p>
        </div>

        <div className="px-5 py-3.5 bg-[var(--color-add-canvas)] border-t border-[var(--color-add-border)] flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="h-9 px-3.5 text-[13px] font-medium add-btn-secondary rounded-md cursor-pointer disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`h-9 px-4 text-[13px] font-semibold rounded-md cursor-pointer disabled:opacity-50 transition-colors ${
              variant === 'danger' ? 'add-btn-destructive' : 'add-btn-primary'
            }`}
          >
            {busy ? 'Wykonywanie...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
