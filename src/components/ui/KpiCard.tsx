import React from 'react';
import { ArrowRight } from 'lucide-react';
import { StatusBadge, type StatusTone } from './StatusBadge';

export type KpiTone = 'default' | 'danger' | 'warning' | 'success';

interface KpiCardProps {
  label: string;
  value: string;
  helper?: string;
  tone?: KpiTone;
  badge?: { label: string; tone?: StatusTone; dot?: boolean };
  compactValue?: boolean;
  active?: boolean;
  onClick?: () => void;
  className?: string;
}

const VALUE_TONE_CLASS: Record<KpiTone, string> = {
  default: 'text-[var(--color-add-graphite)]',
  danger: 'text-[var(--color-add-danger)]',
  warning: 'text-[var(--color-add-warning)]',
  success: 'text-[var(--color-add-success)]',
};

export function KpiCard({
  label,
  value,
  helper,
  tone = 'default',
  badge,
  compactValue = false,
  active = false,
  onClick,
  className = '',
}: KpiCardProps) {
  const inner = (
    <>
      <div className="flex items-start justify-between gap-2">
        <p className="text-[13px] font-semibold text-[var(--color-add-text-muted)] leading-snug">
          {label}
        </p>
        {badge ? (
          <StatusBadge label={badge.label} tone={badge.tone} dot={badge.dot} />
        ) : onClick ? (
          <ArrowRight
            className="w-4 h-4 text-[var(--color-add-text-secondary)] group-hover:text-[var(--color-add-graphite)] group-hover:translate-x-0.5 transition-all shrink-0 mt-0.5"
            aria-hidden="true"
          />
        ) : null}
      </div>
      <p
        className={`font-display font-bold font-mono tabular-nums mt-2.5 leading-none whitespace-nowrap ${
          compactValue ? 'text-2xl sm:text-[26px]' : 'text-[26px] sm:text-[28px]'
        } ${VALUE_TONE_CLASS[tone]}`}
      >
        {value}
      </p>
      {helper && (
        <p className="text-xs font-medium text-[var(--color-add-text-secondary)] mt-2 leading-snug">
          {helper}
        </p>
      )}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`group text-left bg-white border rounded-lg p-4 sm:p-5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-add-graphite)]/25 ${
          active
            ? 'border-[var(--color-add-graphite)] bg-[var(--color-add-surface-subtle)]'
            : 'border-[var(--color-add-border)] hover:border-[#B9BDC4]'
        } ${className}`}
      >
        {inner}
      </button>
    );
  }

  return (
    <article
      className={`bg-white border border-[var(--color-add-border)] rounded-lg p-4 sm:p-5 ${className}`}
    >
      {inner}
    </article>
  );
}
