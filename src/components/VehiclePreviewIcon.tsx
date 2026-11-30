import { useId } from 'react';
import type { VehicleBodyType } from '../types/fleet';
import {
  BODY_TYPE_LABELS,
  getBrandBadgeCode,
  getColorLabel,
  HEX_COLOR_REGEX,
  resolveVehicleBodyType,
} from '../utils/fleetUtils';

interface VehiclePreviewIconProps {
  make: string;
  model: string;
  color?: string;
  bodyType?: VehicleBodyType;
  size?: 'sm' | 'md' | 'lg';
  showBrandTag?: boolean;
  className?: string;
}

function getLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function shadeHex(hex: string, factor: number): string {
  const clean = hex.replace('#', '');
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const r = clamp(parseInt(clean.slice(0, 2), 16) * factor);
  const g = clamp(parseInt(clean.slice(2, 4), 16) * factor);
  const b = clamp(parseInt(clean.slice(4, 6), 16) * factor);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

export function VehiclePreviewIcon({
  make,
  model,
  color,
  bodyType,
  size = 'sm',
  showBrandTag = false,
  className = '',
}: VehiclePreviewIconProps) {
  const gradId = useId();
  const resolvedBody = resolveVehicleBodyType(make, model, bodyType);
  const paintHex = color && HEX_COLOR_REGEX.test(color) ? color : '#5A606B';
  const lum = getLuminance(paintHex);

  const isLight = lum > 0.72;
  const isDark = lum < 0.16;

  const paintTop = isLight ? paintHex : shadeHex(paintHex, 1.15);
  const paintBottom = isLight ? shadeHex(paintHex, 0.9) : shadeHex(paintHex, 0.78);
  const strokeColor = isLight ? '#6B7280' : isDark ? '#4B5563' : shadeHex(paintHex, 0.52);
  const windowFill = '#1F242D';
  const windowHighlight = '#384152';
  const accentLine = isDark ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.42)';

  const brandCode = getBrandBadgeCode(make);
  const colorName = getColorLabel(paintHex);
  const bodyLabel = BODY_TYPE_LABELS[resolvedBody];

  const dimensions =
    size === 'lg'
      ? 'w-[148px] h-[74px]'
      : size === 'md'
        ? 'w-[86px] h-[44px]'
        : 'w-[58px] h-[30px]';

  // Wheel coordinates per silhouette (viewBox 0 0 120 60)
  const wheels =
    resolvedBody === 'van'
      ? { x1: 28, x2: 92, cy: 46, r: 9 }
      : resolvedBody === 'suv'
        ? { x1: 30, x2: 90, cy: 45.5, r: 9.8 }
        : { x1: 30, x2: 90, cy: 46.5, r: 8.8 };

  return (
    <div
      className={`inline-flex items-center gap-2 shrink-0 ${className}`}
      title={`${make || 'Pojazd'} ${model || ''} · ${bodyLabel} · ${colorName}`}
    >
      <div className="relative inline-flex items-center justify-center shrink-0">
        <svg
          viewBox="0 0 120 60"
          className={dimensions}
          role="img"
          aria-label={`Ikona pojazdu ${make} ${model} (${bodyLabel}, kolor ${colorName})`}
        >
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor={paintTop} />
              <stop offset="100%" stopColor={paintBottom} />
            </linearGradient>
          </defs>

          {/* Subtle ground contact shadow */}
          <ellipse cx="60" cy="55.5" rx="48" ry="2.6" fill="#1D1E20" fillOpacity="0.12" />

          {/* Body Silhouettes */}
          {resolvedBody === 'sedan' && (
            <g>
              <path
                d="M11 45 L11 36 C11 33.5 13 31.5 16 31 L27 29.5 L40 19 C43 16.8 47 16 52 16 L74 16 C79 16 83 17.8 87 22 L95 30 L106 32.5 C109 33.2 111 35.5 111 38.5 L111 45 C111 46.5 109.5 47.5 107.5 47.5 L14.5 47.5 C12.5 47.5 11 46.5 11 45 Z"
                fill={`url(#${gradId})`}
                stroke={strokeColor}
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
              {/* Windows */}
              <path
                d="M35 29.5 L44 20.5 C46 19 48.5 18.5 52 18.5 L62 18.5 L62 29.5 Z"
                fill={windowFill}
              />
              <path
                d="M65 18.5 L73.5 18.5 C77 18.5 80 20 83 23 L89 29.5 L65 29.5 Z"
                fill={windowFill}
              />
              <path d="M45 20.5 L53 20.5 L46 28 L39 28 Z" fill={windowHighlight} fillOpacity="0.45" />
              {/* Beltline highlight */}
              <path d="M18 33.5 L98 33.5" stroke={accentLine} strokeWidth="1.1" strokeLinecap="round" />
              {/* Headlight & Taillight */}
              <path d="M104 34 L110 35.5 L110 38.5 L104 37.5 Z" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="0.6" />
              <path d="M11.5 33.5 L16 33.5 L15.5 37 L11.5 37 Z" fill="#E22322" />
            </g>
          )}

          {resolvedBody === 'kombi' && (
            <g>
              <path
                d="M11 45 L11 33 C11 29.5 12.5 23.5 16.5 19.5 C18.5 17.5 22 16.5 26 16.5 L73 16.5 C78 16.5 82 18 86 22 L95 30 L106 32.5 C109 33.2 111 35.5 111 38.5 L111 45 C111 46.5 109.5 47.5 107.5 47.5 L14.5 47.5 C12.5 47.5 11 46.5 11 45 Z"
                fill={`url(#${gradId})`}
                stroke={strokeColor}
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
              {/* Roof rail */}
              <path d="M23 15 L74 15" stroke={strokeColor} strokeWidth="1.3" strokeLinecap="round" />
              {/* 3 Side Windows */}
              <path d="M17.5 29.5 L20.5 21 C22 19.5 24 19 26.5 19 L36 19 L36 29.5 Z" fill={windowFill} />
              <path d="M39 19 L61 19 L61 29.5 L39 29.5 Z" fill={windowFill} />
              <path d="M64 19 L73 19 C76.5 19 79.5 20.5 82.5 23.5 L88.5 29.5 L64 29.5 Z" fill={windowFill} />
              <path d="M42 20.5 L51 20.5 L45 28 L40 28 Z" fill={windowHighlight} fillOpacity="0.45" />
              <path d="M16 33.5 L99 33.5" stroke={accentLine} strokeWidth="1.1" strokeLinecap="round" />
              <path d="M104 34 L110 35.5 L110 38.5 L104 37.5 Z" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="0.6" />
              <path d="M11.5 32.5 L16 32.5 L15.5 36.5 L11.5 36.5 Z" fill="#E22322" />
            </g>
          )}

          {resolvedBody === 'suv' && (
            <g>
              <path
                d="M12 44 L12 31 C12 27 14 20.5 18 16.5 C20.5 14 24 13 28 13 L71 13 C76 13 80 15 84 19.5 L92 27.5 L104.5 29.5 C108 30.2 110.5 32.8 110.5 36.5 L110.5 44 C110.5 45.5 109 46.5 107 46.5 L15 46.5 C13 46.5 12 45.5 12 44 Z"
                fill={`url(#${gradId})`}
                stroke={strokeColor}
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
              {/* Roof rack */}
              <path d="M24 11.5 L72 11.5" stroke={strokeColor} strokeWidth="1.4" strokeLinecap="round" />
              {/* Lower cladding */}
              <path d="M13 43.5 L109 43.5" stroke="#1F242D" strokeWidth="2.4" strokeLinecap="round" />
              {/* Windows */}
              <path d="M18.5 26.5 L21.5 17.5 C23 16 25 15.5 27.5 15.5 L36.5 15.5 L36.5 26.5 Z" fill={windowFill} />
              <path d="M39.5 15.5 L60.5 15.5 L60.5 26.5 L39.5 26.5 Z" fill={windowFill} />
              <path d="M63.5 15.5 L71 15.5 C74.5 15.5 77.5 17 80.5 20.5 L86.5 26.5 L63.5 26.5 Z" fill={windowFill} />
              <path d="M42 17 L50 17 L44.5 25 L40.5 25 Z" fill={windowHighlight} fillOpacity="0.45" />
              <path d="M17 31 L98 31" stroke={accentLine} strokeWidth="1.1" strokeLinecap="round" />
              <path d="M103.5 31.5 L109.5 32.8 L109.5 36.2 L103.5 35.5 Z" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="0.6" />
              <path d="M12.5 30 L17 30 L16.5 34.5 L12.5 34.5 Z" fill="#E22322" />
            </g>
          )}

          {resolvedBody === 'hatchback' && (
            <g>
              <path
                d="M16 45 L16 34 C16 29.5 19.5 22.5 24 18.5 C27 16 31 15.5 35 15.5 L71 15.5 C76 15.5 80 17.5 84 21.5 L92 30 L103 32.5 C106.5 33.2 108.5 35.5 108.5 38.5 L108.5 45 C108.5 46.5 107 47.5 105 47.5 L19 47.5 C17 47.5 16 46.5 16 45 Z"
                fill={`url(#${gradId})`}
                stroke={strokeColor}
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
              {/* Windows */}
              <path
                d="M24 29.5 L28 20.5 C30 18.8 32.5 18 35.5 18 L58 18 L58 29.5 Z"
                fill={windowFill}
              />
              <path
                d="M61 18 L70.5 18 C74 18 77 19.5 80 22.5 L86.5 29.5 L61 29.5 Z"
                fill={windowFill}
              />
              <path d="M32 19.5 L42 19.5 L36 28 L29 28 Z" fill={windowHighlight} fillOpacity="0.45" />
              <path d="M21 33.5 L95 33.5" stroke={accentLine} strokeWidth="1.1" strokeLinecap="round" />
              <path d="M101.5 34 L107.5 35.5 L107.5 38.5 L101.5 37.5 Z" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="0.6" />
              <path d="M16.5 33 L21 33 L20.5 37 L16.5 37 Z" fill="#E22322" />
            </g>
          )}

          {resolvedBody === 'van' && (
            <g>
              <path
                d="M10 45 L10 15.5 C10 13 12 11 14.5 11 L78 11 C82 11 85.5 13 88 16.5 L97 27.5 L106.5 30.5 C109 31.2 110.5 33.5 110.5 36.5 L110.5 45 C110.5 46.5 109 47.5 107 47.5 L13.5 47.5 C11.5 47.5 10 46.5 10 45 Z"
                fill={`url(#${gradId})`}
                stroke={strokeColor}
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
              {/* Cargo panel seam */}
              <path d="M44 13 L44 45" stroke={strokeColor} strokeOpacity="0.4" strokeWidth="1" />
              <path d="M74 13 L74 45" stroke={strokeColor} strokeOpacity="0.5" strokeWidth="1" />
              {/* Sliding door track */}
              <path d="M16 31 L71 31" stroke={strokeColor} strokeOpacity="0.45" strokeWidth="1.2" strokeLinecap="round" />
              {/* Cabin front window */}
              <path
                d="M77 14.5 L81.5 14.5 C84 14.5 86 15.8 88 18.5 L94.5 27.5 L77 27.5 Z"
                fill={windowFill}
              />
              <path d="M79 16 L84 16 L88 25.5 L79 25.5 Z" fill={windowHighlight} fillOpacity="0.4" />
              {/* Headlight & Taillight */}
              <path d="M104 33 L109.5 34.5 L109.5 38.5 L104 37.5 Z" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="0.6" />
              <path d="M10.5 30 L14 30 L14 37 L10.5 37 Z" fill="#E22322" />
            </g>
          )}

          {/* Wheels with alloy rims */}
          {[wheels.x1, wheels.x2].map((cx) => (
            <g key={cx}>
              <circle cx={cx} cy={wheels.cy} r={wheels.r} fill="#1D1E20" />
              <circle cx={cx} cy={wheels.cy} r={wheels.r * 0.56} fill="#D1D5DB" />
              <circle cx={cx} cy={wheels.cy} r={wheels.r * 0.22} fill="#333333" />
            </g>
          ))}
        </svg>
      </div>

      {showBrandTag && (
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs">
            <span className="font-mono font-bold text-[#1D1E20] tracking-tight">{brandCode}</span>
            <span aria-hidden="true" className="text-[#9CA3AF]">·</span>
            <span className="text-[#4B5563] truncate">{bodyLabel}</span>
          </div>
          <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-[#6B7280]">
            <span
              className="w-2.5 h-2.5 rounded-full border border-[#9CA3AF]/60 shrink-0"
              style={{ backgroundColor: paintHex }}
              aria-hidden="true"
            />
            <span className="truncate">{colorName}</span>
          </div>
        </div>
      )}
    </div>
  );
}
