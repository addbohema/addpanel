import React, { useId, useRef } from 'react';
import { X } from 'lucide-react';
import { useDialogA11y } from './useDialogA11y';

export type DetailDrawerWidth = 'md' | 'lg' | 'xl' | '2xl' | 'wide';

interface DetailDrawerProps {
  open: boolean;
  title: string;
  subtitle?: string;
  headerBadge?: React.ReactNode;
  headerMeta?: React.ReactNode;
  headerContent?: React.ReactNode;
  onClose: () => void;
  headerActions?: React.ReactNode;
  children: React.ReactNode;
  width?: DetailDrawerWidth;
  bodyClassName?: string;
  headerClassName?: string;
}

const WIDTH_CLASS: Record<DetailDrawerWidth, string> = {
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
  '2xl': 'max-w-5xl',
  wide: 'max-w-6xl xl:max-w-[1140px]',
};

export function DetailDrawer({
  open,
  title,
  subtitle,
  headerBadge,
  headerMeta,
  headerContent,
  onClose,
  headerActions,
  children,
  width = 'lg',
  bodyClassName = '',
  headerClassName = '',
}: DetailDrawerProps) {
  const drawerRef = useRef<HTMLElement>(null);
  const titleId = useId();
  const subtitleId = useId();

  useDialogA11y({
    open,
    containerRef: drawerRef,
    onClose,
  });

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex justify-end"
      onClick={onClose}
    >
      <aside
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitle ? subtitleId : undefined}
        tabIndex={-1}
        className={`w-full ${WIDTH_CLASS[width]} h-full bg-white border-l border-[var(--color-add-border)] flex flex-col overflow-hidden shadow-[var(--shadow-overlay)] outline-none`}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className={`px-5 sm:px-6 py-4 border-b border-[var(--color-add-border)] shrink-0 bg-white ${headerClassName}`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              {headerBadge && <div className="mb-1 flex flex-wrap items-center gap-2">{headerBadge}</div>}
              <h2
                id={titleId}
                className="font-display text-[18px] font-semibold text-[var(--color-add-graphite)] truncate leading-snug"
              >
                {title}
              </h2>
              {subtitle && (
                <p
                  id={subtitleId}
                  className="text-[12px] font-normal text-[var(--color-add-text-secondary)] mt-0.5 truncate"
                >
                  {subtitle}
                </p>
              )}
              {headerMeta && <div className="mt-1.5">{headerMeta}</div>}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {headerActions}
              <button
                type="button"
                onClick={onClose}
                aria-label="Zamknij panel"
                className="w-8 h-8 inline-flex items-center justify-center text-[var(--color-add-text-secondary)] hover:text-[var(--color-add-graphite)] hover:bg-[var(--color-add-canvas)] rounded-md transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {headerContent && <div className="mt-4">{headerContent}</div>}
        </div>

        <div
          className={`flex-1 overflow-y-auto text-sm text-[var(--color-add-graphite)] ${bodyClassName}`}
        >
          {children}
        </div>
      </aside>
    </div>
  );
}
