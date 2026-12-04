import React from 'react';
import { Search, X } from 'lucide-react';

interface SearchInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
}

export function SearchInput({
  value,
  onChange,
  placeholder = 'Szukaj...',
  ariaLabel = 'Szukaj',
  className = '',
}: SearchInputProps) {
  return (
    <div className={`relative ${className}`}>
      <Search
        className="w-4 h-4 text-[var(--color-add-text-secondary)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
        aria-hidden="true"
      />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className="w-full h-9 pl-9 pr-8 text-[13px] sm:text-sm font-normal bg-white border border-[var(--color-add-border-input)] rounded-md text-[var(--color-add-graphite)] placeholder:text-[var(--color-add-text-secondary)] focus:outline-none focus:border-[var(--color-add-graphite)] focus:ring-2 focus:ring-[var(--color-add-graphite)]/10 transition-colors"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Wyczyść wyszukiwanie"
          className="w-6 h-6 inline-flex items-center justify-center rounded text-[var(--color-add-text-secondary)] hover:text-[var(--color-add-graphite)] hover:bg-[var(--color-add-canvas)] absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
