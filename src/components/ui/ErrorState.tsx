import React from 'react';
import { AlertCircle } from 'lucide-react';

interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}

export function ErrorState({
  title = 'Wystąpił problem z pobraniem danych',
  message,
  onRetry,
  retryLabel = 'Spróbuj ponownie',
  className = '',
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={`bg-[#FEF2F2] border border-[#FECACA] rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${className}`}
    >
      <div className="flex items-start gap-3 min-w-0">
        <AlertCircle className="w-5 h-5 text-[#B91C1C] shrink-0 mt-0.5" aria-hidden="true" />
        <div className="min-w-0">
          <p className="font-display text-[15px] font-medium text-[#991B1B]">{title}</p>
          <p className="text-[12px] font-normal text-[#B91C1C] mt-0.5 leading-relaxed">{message}</p>
        </div>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="h-8 px-3 text-[13px] font-medium text-[#991B1B] bg-white border border-[#FECACA] hover:bg-[#FEE2E2] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {retryLabel}
        </button>
      )}
    </div>
  );
}
