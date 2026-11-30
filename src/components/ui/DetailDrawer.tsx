import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface DetailDrawerProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  headerActions?: React.ReactNode;
  children: React.ReactNode;
  width?: 'md' | 'lg' | 'xl';
}

const WIDTH_CLASS: Record<'md' | 'lg' | 'xl', string> = {
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
};

export function DetailDrawer({
  open,
  title,
  subtitle,
  onClose,
  headerActions,
  children,
  width = 'lg',
}: DetailDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <aside
        className={`w-full ${WIDTH_CLASS[width]} h-full bg-white border-l border-[var(--color-add-border)] flex flex-col overflow-hidden shadow-2xl`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 sm:px-6 py-4 border-b border-[var(--color-add-border)] flex items-start justify-between gap-3 shrink-0 bg-white">
          <div className="min-w-0">
            <h2 className="font-display text-base sm:text-lg font-bold text-[var(--color-add-graphite)] truncate">
              {title}
            </h2>
            {subtitle && (
              <p className="text-xs text-[var(--color-add-text-secondary)] mt-0.5 truncate">
                {subtitle}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {headerActions}
            <button
              type="button"
              onClick={onClose}
              aria-label="Zamknij panel"
              className="w-8 h-8 inline-flex items-center justify-center text-[var(--color-add-text-secondary)] hover:text-[var(--color-add-graphite)] hover:bg-[var(--color-add-canvas)] rounded-md cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">{children}</div>
      </aside>
    </div>
  );
}
