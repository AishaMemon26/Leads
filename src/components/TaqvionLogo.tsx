interface TaqvionLogoProps {
  variant?: 'light' | 'dark';
  compact?: boolean;
}

export function TaqvionLogo({ variant = 'light', compact = false }: TaqvionLogoProps) {
  const textColor = variant === 'light' ? 'text-white' : 'text-[#020B2D]';
  const subColor = variant === 'light' ? 'text-[#9FB4D9]' : 'text-[#52647C]';

  return (
    <div className="flex items-center gap-2.5 shrink-0 select-none">
      <svg
        width="30"
        height="30"
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect
          width="36"
          height="36"
          rx="8"
          fill={variant === 'light' ? '#0B1C54' : '#020B2D'}
        />
        <path
          d="M9 12.5H27M18 12.5V25.5"
          stroke="#12D9FF"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <path
          d="M12.5 21.5H23.5"
          stroke="#FFFFFF"
          strokeWidth="2"
          strokeLinecap="round"
          strokeOpacity="0.85"
        />
      </svg>
      {!compact && (
        <div className="leading-tight">
          <div className={`font-display text-[15px] font-bold tracking-[0.06em] whitespace-nowrap ${textColor}`}>
            TAQVION
          </div>
          <div className={`text-[11px] font-medium tracking-[0.02em] whitespace-nowrap ${subColor}`}>
            Premium HMS
          </div>
        </div>
      )}
    </div>
  );
}
