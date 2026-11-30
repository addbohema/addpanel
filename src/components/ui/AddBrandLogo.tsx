export type AddBrandLogoVariant = 'lockup' | 'compact' | 'plate' | 'standalone';

interface AddBrandLogoProps {
  variant?: AddBrandLogoVariant;
  label?: string;
  sizeClassName?: string;
  className?: string;
}

export const ADD_LOGO_SRC = '/assets/aistudio/logo_add_79e45cd0.svg';

/**
 * Renders the original ADD corporate vector logo preserving its exact colors
 * (#333333 + #E22322) and native 391.23:156.02 (~2.51:1) aspect ratio.
 * Because the mark uses #333333 letterforms, `plate` wraps it on #FFFFFF when
 * placed over dark/graphite surfaces to preserve strict legibility.
 */
export function AddBrandLogo({
  variant = 'lockup',
  label = 'Panel',
  sizeClassName,
  className = '',
}: AddBrandLogoProps) {
  if (variant === 'compact') {
    return (
      <img
        src={ADD_LOGO_SRC}
        alt="Logo ADD"
        draggable={false}
        className={`w-10 h-auto aspect-[391.23/156.02] object-contain shrink-0 select-none ${className}`}
      />
    );
  }

  if (variant === 'plate') {
    return (
      <span
        className={`inline-flex items-center bg-white border border-white/20 rounded-md px-3 py-1.5 shrink-0 ${className}`}
      >
        <img
          src={ADD_LOGO_SRC}
          alt="ADD"
          draggable={false}
          className={`${sizeClassName || 'h-6'} w-auto aspect-[391.23/156.02] object-contain shrink-0 select-none`}
        />
      </span>
    );
  }

  if (variant === 'standalone') {
    return (
      <img
        src={ADD_LOGO_SRC}
        alt="Logo ADD"
        draggable={false}
        className={`${sizeClassName || 'h-7'} w-auto aspect-[391.23/156.02] object-contain shrink-0 select-none ${className}`}
      />
    );
  }

  return (
    <span className={`inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 ${className}`}>
      <img
        src={ADD_LOGO_SRC}
        alt="Logo ADD"
        draggable={false}
        className={`${sizeClassName || 'h-5'} w-auto aspect-[391.23/156.02] object-contain shrink-0 select-none`}
      />
      <span
        className="h-4 w-px bg-[var(--color-add-border-input)] shrink-0"
        aria-hidden="true"
      />
      <span className="font-display text-[15px] font-bold tracking-tight text-[var(--color-add-graphite)]">
        {label}
      </span>
    </span>
  );
}
