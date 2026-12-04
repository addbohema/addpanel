import React from 'react';

interface LoadingStateProps {
  variant?: 'table' | 'kpi-table' | 'cards';
  rows?: number;
  className?: string;
}

export function LoadingState({
  variant = 'table',
  rows = 5,
  className = '',
}: LoadingStateProps) {
  if (variant === 'cards') {
    return (
      <div
        className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 ${className}`}
        aria-busy="true"
        aria-label="Ładowanie danych"
      >
        {Array.from({ length: rows }).map((_, idx) => (
          <div
            key={idx}
            className="h-32 bg-white border border-[var(--color-add-border)] rounded-lg p-5 animate-pulse space-y-3"
          >
            <div className="h-3.5 w-32 bg-[#EAECEF] rounded" />
            <div className="h-7 w-24 bg-[#F0F1F3] rounded" />
            <div className="h-3 w-44 bg-[#F3F4F6] rounded" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className={`space-y-6 ${className}`} aria-busy="true" aria-label="Ładowanie danych">
      {variant === 'kpi-table' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 bg-white border border-[var(--color-add-border)] rounded-lg p-5 animate-pulse space-y-3"
            >
              <div className="h-3.5 w-28 bg-[#EAECEF] rounded" />
              <div className="h-7 w-20 bg-[#F0F1F3] rounded" />
              <div className="h-3 w-36 bg-[#F3F4F6] rounded" />
            </div>
          ))}
        </div>
      )}

      <div className="bg-white border border-[var(--color-add-border)] rounded-lg overflow-hidden divide-y divide-[var(--color-add-border)]">
        {Array.from({ length: rows }).map((_, i) => (
          <div
            key={i}
            className="px-5 py-4 flex items-center justify-between gap-4 animate-pulse"
          >
            <div className="space-y-2 flex-1">
              <div className="h-4 w-52 max-w-full bg-[#EAECEF] rounded" />
              <div className="h-3 w-36 max-w-full bg-[#F3F4F6] rounded" />
            </div>
            <div className="h-4 w-24 bg-[#F0F1F3] rounded hidden sm:block" />
            <div className="h-4 w-28 bg-[#EAECEF] rounded hidden md:block" />
            <div className="h-7 w-20 bg-[#F3F4F6] rounded" />
          </div>
        ))}
      </div>
    </div>
  );
}
