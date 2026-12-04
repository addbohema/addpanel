import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { formatNumberPl } from '../../utils/fleetUtils';

interface PaginationProps {
  totalItems: number;
  page: number;
  pageSize: number;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange?: (nextSize: number) => void;
  pageSizeOptions?: number[];
  itemLabel?: string;
  className?: string;
}

export function Pagination({
  totalItems,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [25, 50, 100],
  itemLabel = 'pozycji',
  className = '',
}: PaginationProps) {
  if (totalItems === 0) return null;

  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const startIdx = (safePage - 1) * pageSize + 1;
  const endIdx = Math.min(totalItems, safePage * pageSize);

  // Only render pagination bar when there are more rows than the smallest pageSize
  if (totalItems <= pageSizeOptions[0] && totalPages <= 1) {
    return null;
  }

  return (
    <div
      className={`px-4 sm:px-5 py-3 bg-[var(--color-add-surface-subtle)] border-t border-[var(--color-add-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs ${className}`}
    >
      <div className="flex flex-wrap items-center gap-3 text-[var(--color-add-text-secondary)]">
        <span className="tabular-nums">
          Wyświetlono{' '}
          <strong className="font-medium text-[var(--color-add-graphite)]">
            {formatNumberPl(startIdx)}–{formatNumberPl(endIdx)}
          </strong>{' '}
          z{' '}
          <strong className="font-medium text-[var(--color-add-graphite)]">
            {formatNumberPl(totalItems)}
          </strong>{' '}
          {itemLabel}
        </span>

        {onPageSizeChange && (
          <label className="inline-flex items-center gap-1.5 text-[var(--color-add-text-secondary)]">
            <span>Na stronę:</span>
            <select
              value={pageSize}
              onChange={(e) => {
                onPageSizeChange(Number(e.target.value));
                onPageChange(1);
              }}
              aria-label="Liczba rekordów na stronę"
              className="h-7 px-2 text-xs tabular-nums bg-white border border-[var(--color-add-border-input)] rounded text-[var(--color-add-graphite)] focus:outline-none focus:border-[var(--color-add-graphite)]"
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center gap-1.5 self-end sm:self-auto">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => onPageChange(safePage - 1)}
            aria-label="Poprzednia strona"
            className="h-7 px-2.5 inline-flex items-center gap-1 add-btn-secondary disabled:opacity-40 rounded text-xs font-medium cursor-pointer disabled:cursor-not-allowed"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Poprzednia</span>
          </button>

          <span className="px-2 tabular-nums text-xs font-medium text-[var(--color-add-graphite)]">
            {safePage} / {totalPages}
          </span>

          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => onPageChange(safePage + 1)}
            aria-label="Następna strona"
            className="h-7 px-2.5 inline-flex items-center gap-1 add-btn-secondary disabled:opacity-40 rounded text-xs font-medium cursor-pointer disabled:cursor-not-allowed"
          >
            <span className="hidden sm:inline">Następna</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
