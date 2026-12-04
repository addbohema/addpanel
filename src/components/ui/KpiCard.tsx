import React from 'react';
import { ArrowRight } from 'lucide-react';
import { StatusBadge, type StatusTone } from './StatusBadge';

export type KpiTone = 'default' | 'danger' | 'warning' | 'success';

interface KpiCardProps {
  label: string;
  value: string;
  unit?: string;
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
  unit,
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
        <p className="text-[13px] font-medium text-[var(--color-add-text-secondary)] leading-snug">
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
        className={`font-display font-semibold tabular-nums tracking-normal mt-3 mb-1 leading-none whitespace-nowrap text-[28px] sm:text-[32px] ${VALUE_TONE_CLASS[tone]}`}
      >
        <span>{value}</span>
        {unit && (
          <span className="text-[16px] sm:text-[18px] font-medium text-[var(--color-add-text-secondary)] ml-1.5">
            {unit}
          </span>
        )}
      </p>
      {helper && (
        <div className="text-[12px] font-normal text-[var(--color-add-text-secondary)] mt-2.5 pt-2 border-t border-[var(--color-add-border-subtle)] leading-snug flex items-center justify-between">
          <span>{helper}</span>
        </div>
      )}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`group text-left bg-white border rounded-lg p-5 sm:p-6 shadow-[var(--shadow-card)] transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-add-graphite)]/25 ${
          active
            ? 'border-[var(--color-add-graphite)] bg-[var(--color-add-surface-subtle)]'
            : 'border-[var(--color-add-border)] hover:border-[#CBD5E1] hover:shadow-[0_4px_16px_rgba(0,0,0,0.04)]'
        } ${className}`}
      >
        {inner}
      </button>
    );
  }

  return (
    <article
      className={`bg-white border border-[var(--color-add-border)] rounded-lg p-5 sm:p-6 shadow-[var(--shadow-card)] ${className}`}
    >
      {inner}
    </article>
  );
}
