import React from 'react';
import type { LucideIcon } from 'lucide-react';

interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  description?: string;
  actions?: React.ReactNode;
  className?: string;
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  actions,
  className = '',
}: EmptyStateProps) {
  return (
    <div className={`px-6 py-12 text-center max-w-lg mx-auto ${className}`}>
      {Icon && (
        <div className="w-11 h-11 mx-auto rounded-lg bg-[var(--color-add-canvas)] border border-[var(--color-add-border)] flex items-center justify-center mb-4">
          <Icon className="w-5 h-5 text-[var(--color-add-text-secondary)]" aria-hidden="true" />
        </div>
      )}
      <p className="font-display text-base font-semibold text-[var(--color-add-graphite)]">
        {title}
      </p>
      {description && (
        <p className="text-xs sm:text-sm text-[var(--color-add-text-secondary)] mt-2 leading-relaxed">
          {description}
        </p>
      )}
      {actions && (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          {actions}
        </div>
      )}
    </div>
  );
}
