import React, { useId, useRef } from 'react';
import { X } from 'lucide-react';
import { useDialogA11y } from './useDialogA11y';

export type ModalDialogSize = 'sm' | 'md' | 'lg' | 'xl';

interface ModalDialogProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  size?: ModalDialogSize;
  role?: 'dialog' | 'alertdialog';
  closeOnBackdrop?: boolean;
  closeDisabled?: boolean;
  headerIcon?: React.ReactNode;
  headerActions?: React.ReactNode;
  footer?: React.ReactNode;
  bodyClassName?: string;
  className?: string;
  children: React.ReactNode;
}

const SIZE_CLASS: Record<ModalDialogSize, string> = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
};

export function ModalDialog({
  open,
  title,
  subtitle,
  onClose,
  size = 'md',
  role = 'dialog',
  closeOnBackdrop = true,
  closeDisabled = false,
  headerIcon,
  headerActions,
  footer,
  bodyClassName = 'p-5',
  className = '',
  children,
}: ModalDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const subtitleId = useId();

  useDialogA11y({
    open,
    containerRef: dialogRef,
    onClose,
    closeDisabled,
  });

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
      onClick={() => {
        if (closeOnBackdrop && !closeDisabled) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role={role}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitle ? subtitleId : undefined}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className={`w-full ${SIZE_CLASS[size]} max-h-[90vh] bg-white border border-[var(--color-add-border)] rounded-lg shadow-[var(--shadow-overlay)] flex flex-col overflow-hidden outline-none ${className}`}
      >
        <div className="px-5 py-4 border-b border-[var(--color-add-border)] flex items-start justify-between gap-3 shrink-0 bg-white">
          <div className="flex items-start gap-2.5 min-w-0">
            {headerIcon && <div className="shrink-0 mt-0.5">{headerIcon}</div>}
            <div className="min-w-0">
              <h2
                id={titleId}
                className="font-display text-[18px] font-semibold text-[var(--color-add-graphite)] leading-snug"
              >
                {title}
              </h2>
              {subtitle && (
                <p
                  id={subtitleId}
                  className="text-[12px] font-normal text-[var(--color-add-text-secondary)] mt-0.5 leading-snug"
                >
                  {subtitle}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {headerActions}
            <button
              type="button"
              disabled={closeDisabled}
              onClick={onClose}
              aria-label="Zamknij okno"
              className="w-8 h-8 inline-flex items-center justify-center text-[var(--color-add-text-secondary)] hover:text-[var(--color-add-graphite)] hover:bg-[var(--color-add-canvas)] rounded-md transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className={`flex-1 overflow-y-auto text-sm text-[var(--color-add-graphite)] ${bodyClassName}`}>
          {children}
        </div>

        {footer && (
          <div className="px-5 py-3.5 bg-[var(--color-add-canvas)] border-t border-[var(--color-add-border)] flex flex-wrap items-center justify-end gap-2 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
