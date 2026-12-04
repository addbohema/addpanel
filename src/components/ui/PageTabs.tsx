import React from 'react';
import type { LucideIcon } from 'lucide-react';
import { formatNumberPl } from '../../utils/fleetUtils';

export interface PageTabItem<T extends string = string> {
  id: T;
  label: string;
  count?: number;
  urgent?: boolean;
  icon?: LucideIcon;
}

interface PageTabsProps<T extends string = string> {
  tabs: ReadonlyArray<PageTabItem<T>>;
  activeId: T;
  onChange: (id: T) => void;
  ariaLabel: string;
  variant?: 'segmented' | 'underline';
  className?: string;
}

export function PageTabs<T extends string = string>({
  tabs,
  activeId,
  onChange,
  ariaLabel,
  variant = 'segmented',
  className = '',
}: PageTabsProps<T>) {
  if (variant === 'underline') {
    return (
      <div
        role="tablist"
        aria-label={ariaLabel}
        className={`flex flex-wrap items-center gap-1.5 border-b border-[var(--color-add-border)] ${className}`}
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = tab.id === activeId;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(tab.id)}
              className={`px-3.5 py-2.5 -mb-px text-[13px] sm:text-sm inline-flex items-center gap-2 rounded-t-md border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-add-graphite)]/30 ${
                active
                  ? 'bg-white border-[var(--color-add-red)] text-[var(--color-add-graphite)] font-semibold'
                  : 'border-transparent text-[var(--color-add-text-secondary)] font-medium hover:text-[var(--color-add-graphite)] hover:bg-[var(--color-add-canvas)]'
              }`}
            >
              {Icon && (
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active
                      ? 'text-[var(--color-add-red)]'
                      : 'text-[var(--color-add-text-secondary)]'
                  }`}
                  aria-hidden="true"
                />
              )}
              <span>{tab.label}</span>
              {tab.count !== undefined && (
                <span
                  className={`inline-flex items-center justify-center min-w-[20px] px-1.5 py-0.5 rounded tabular-nums text-[11px] font-medium leading-none ${
                    tab.urgent
                      ? 'bg-[#FEF2F2] text-[var(--color-add-danger)] border border-[#FECACA]'
                      : active
                        ? 'bg-[var(--color-add-canvas)] text-[var(--color-add-graphite)] border border-[var(--color-add-border-input)]'
                        : 'bg-[var(--color-add-canvas)] text-[var(--color-add-text-muted)] border border-[var(--color-add-border)]'
                  }`}
                >
                  {formatNumberPl(tab.count)}
                </span>
              )}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`inline-flex flex-wrap items-center gap-1 p-1 bg-[var(--color-add-canvas)] border border-[var(--color-add-border)] rounded-md ${className}`}
    >
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const active = tab.id === activeId;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.id)}
            className={`px-3 py-1.5 rounded text-[13px] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-add-graphite)]/30 ${
              active
                ? 'bg-white text-[var(--color-add-graphite)] border border-[var(--color-add-border)] shadow-[var(--shadow-subtle)] font-medium'
                : 'border border-transparent text-[var(--color-add-text-secondary)] font-normal hover:text-[var(--color-add-graphite)]'
            }`}
          >
            {Icon && (
              <Icon
                className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[var(--color-add-red)]' : ''}`}
                aria-hidden="true"
              />
            )}
            <span className={tab.urgent && !active ? 'text-[var(--color-add-danger)] font-medium' : ''}>
              {tab.label}
            </span>
            {tab.count !== undefined && (
              <span
                className={`inline-flex items-center justify-center min-w-[18px] px-1.5 py-0.5 rounded tabular-nums text-[11px] font-medium leading-none ${
                  tab.urgent
                    ? 'bg-[#FEF2F2] text-[var(--color-add-danger)]'
                    : active
                      ? 'bg-[var(--color-add-canvas)] text-[var(--color-add-graphite)]'
                      : 'bg-[var(--color-add-border)] text-[var(--color-add-text-muted)]'
                }`}
              >
                {formatNumberPl(tab.count)}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
