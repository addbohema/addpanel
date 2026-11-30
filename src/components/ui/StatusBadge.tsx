import React from 'react';

export type StatusTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

interface StatusBadgeProps {
  label: string;
  tone?: StatusTone;
  dot?: boolean;
  icon?: React.ReactNode;
  title?: string;
  className?: string;
}

const TONE_CLASS: Record<StatusTone, string> = {
  danger: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]',
  warning: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]',
  success: 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]',
  info: 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]',
  neutral: 'bg-[#F3F4F6] text-[#374151] border-[#E5E7EB]',
};

const DOT_CLASS: Record<StatusTone, string> = {
  danger: 'bg-[#DC2626]',
  warning: 'bg-[#D97706]',
  success: 'bg-[#059669]',
  info: 'bg-[#2563EB]',
  neutral: 'bg-[#6B7280]',
};

export function StatusBadge({
  label,
  tone = 'neutral',
  dot = false,
  icon,
  title,
  className = '',
}: StatusBadgeProps) {
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] font-semibold leading-4 whitespace-nowrap shrink-0 ${TONE_CLASS[tone]} ${className}`}
    >
      {dot && (
        <span
          className={`w-1.5 h-1.5 rounded-full shrink-0 ${DOT_CLASS[tone]}`}
          aria-hidden="true"
        />
      )}
      {icon && <span className="shrink-0 inline-flex">{icon}</span>}
      <span>{label}</span>
    </span>
  );
}
