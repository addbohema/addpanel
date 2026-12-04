import React from 'react';

interface PageHeaderProps {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  className?: string;
}

export function PageHeader({
  title,
  description,
  actions,
  className = '',
}: PageHeaderProps) {
  return (
    <header
      className={`flex flex-col sm:flex-row sm:items-end justify-between gap-3 ${className}`}
    >
      <div className="min-w-0">
        <h1 className="font-display text-[22px] sm:text-[26px] font-semibold text-[var(--color-add-graphite)] tracking-tight leading-tight">
          {title}
        </h1>
        {description && (
          <p className="text-[13px] sm:text-[14px] font-normal text-[var(--color-add-text-secondary)] mt-1 leading-relaxed max-w-3xl">
            {description}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>
      )}
    </header>
  );
}
