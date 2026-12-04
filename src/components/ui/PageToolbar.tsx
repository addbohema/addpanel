import React from 'react';

interface PageToolbarProps {
  left: React.ReactNode;
  right?: React.ReactNode;
  bottom?: React.ReactNode;
  className?: string;
}

export function PageToolbar({
  left,
  right,
  bottom,
  className = '',
}: PageToolbarProps) {
  return (
    <div className={`px-4 sm:px-5 py-3.5 border-b border-[var(--color-add-border)] space-y-3 bg-white ${className}`}>
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-0">{left}</div>
        {right && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">{right}</div>
        )}
      </div>
      {bottom && (
        <div className="pt-2.5 border-t border-[var(--color-add-border)] flex flex-wrap items-center gap-2">
          {bottom}
        </div>
      )}
    </div>
  );
}
