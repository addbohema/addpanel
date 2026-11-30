import React, { useEffect } from 'react';
import { AlertTriangle, X } from 'lucide-react';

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
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, busy, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      aria-describedby="confirm-dialog-desc"
      onClick={() => !busy && onCancel()}
    >
      <div
        className="bg-white border border-[var(--color-add-border)] rounded-lg w-full max-w-md overflow-hidden shadow-xl"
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
              id="confirm-dialog-title"
              className="font-display text-sm sm:text-base font-bold text-[var(--color-add-graphite)]"
            >
              {title}
            </h3>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label="Zamknij okno"
            className="p-1 text-[#6B7280] hover:text-[#1D1E20] rounded cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5">
          <p id="confirm-dialog-desc" className="text-xs sm:text-sm text-[#374151] leading-relaxed">
            {description}
          </p>
        </div>

        <div className="px-5 py-3.5 bg-[var(--color-add-surface-subtle)] border-t border-[var(--color-add-border)] flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="h-9 px-3.5 text-xs font-medium add-btn-secondary rounded-md cursor-pointer disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`h-9 px-4 text-xs font-semibold rounded-md cursor-pointer disabled:opacity-50 transition-colors ${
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
