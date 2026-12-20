import React from 'react';

interface RadialGaugeProps {
  /** 0-100 fill percentage */
  pct: number;
  /** Stroke color following Round 4 4-colour grammar (emerald/cyan/amber/red) */
  color: string;
  /** Outer diameter in px */
  size?: number;
  /** Ring stroke thickness in px */
  strokeWidth?: number;
  /** Primary text inside the circle */
  centerLabel?: string;
  /** Optional tiny sub-label inside the circle (e.g. "/100") */
  centerSublabel?: string;
  /** Accessible aria-label */
  ariaLabel?: string;
}

/**
 * Clean, restrained radial progress ring for bounded 0-100% metrics
 * (e.g. Morning Resources, Sleep % of need, Z2 compliance, W'bal remaining).
 */
export const RadialGauge: React.FC<RadialGaugeProps> = ({
  pct,
  color,
  size = 82,
  strokeWidth = 7,
  centerLabel,
  centerSublabel,
  ariaLabel,
}) => {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 0));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - clamped / 100);

  return (
    <div
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
      role="img"
      aria-label={ariaLabel ?? `${Math.round(clamped)}%`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        {/* Track */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          className="text-slate-200/80 dark:text-slate-800"
        />
        {/* Active Arc */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          strokeLinecap="round"
          className="transition-all duration-500 ease-out"
        />
      </svg>
      {(centerLabel || centerSublabel) && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center leading-none tabular-nums">
          {centerLabel && (
            <span
              className={
                size >= 76
                  ? 'text-2xl font-black tracking-tight text-slate-900 dark:text-white'
                  : 'text-xs font-extrabold text-slate-900 dark:text-white'
              }
            >
              {centerLabel}
            </span>
          )}
          {centerSublabel && (
            <span className="mt-0.5 text-[10px] font-semibold text-slate-400">
              {centerSublabel}
            </span>
          )}
        </div>
      )}
    </div>
  );
};
