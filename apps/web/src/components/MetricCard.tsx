import React from 'react';
import { Check, HelpCircle } from 'lucide-react';
import {
  getMetricExplainer,
  type MetricExplainerContext,
  type MetricKey,
} from '@velolab/shared';
import { useApp } from '../context/AppContext';

interface SparklineConfig {
  /** Up to 28 daily numeric points (null gaps allowed) */
  values: (number | null)[];
  color?: string;
  /** Optional horizontal baseline reference (e.g. 30d HRV avg or 0 TSB) */
  baseline?: number | null;
  /** Optional label like '28d' */
  label?: string;
}

interface MetricCardProps {
  metricKey: MetricKey;
  label?: string;
  value: string;
  sublabel?: string;
  badge?: { text: string; color: string };
  accentColor?: string;
  sparkline?: SparklineConfig;
  /** Optional multi-select toggle for the Custom Metric Chart */
  chartSelected?: boolean;
  onToggleChartSelect?: () => void;
  context: MetricExplainerContext;
}

const InlineSparkline: React.FC<{ config: SparklineConfig }> = ({ config }) => {
  const valid = config.values.filter((v): v is number => v != null && Number.isFinite(v));
  if (valid.length < 2) return null;

  const w = 88;
  const h = 24;
  const padY = 3;
  const allVals = config.baseline != null ? [...valid, config.baseline] : valid;
  const min = Math.min(...allVals);
  const max = Math.max(...allVals);
  const span = max - min || 1;
  const n = config.values.length;

  const toX = (i: number) => (n > 1 ? (i / (n - 1)) * w : w / 2);
  const toY = (v: number) => h - padY - ((v - min) / span) * (h - padY * 2);

  let d = '';
  let lastValid = false;
  let lastPt: { x: number; y: number } | null = null;
  for (let i = 0; i < n; i++) {
    const v = config.values[i];
    if (v == null || !Number.isFinite(v)) {
      lastValid = false;
      continue;
    }
    const x = toX(i);
    const y = toY(v);
    d += `${lastValid ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`;
    lastValid = true;
    lastPt = { x, y };
  }

  const stroke = config.color ?? '#64748b';
  const baseY = config.baseline != null ? toY(config.baseline) : null;

  return (
    <div className="flex flex-col items-end shrink-0" title={`${config.label ?? '28d'} trend`}>
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="overflow-visible">
        {baseY != null && (
          <line
            x1={0}
            y1={baseY}
            x2={w}
            y2={baseY}
            stroke={stroke}
            strokeOpacity={0.28}
            strokeDasharray="2 2"
            strokeWidth={1}
          />
        )}
        <path
          d={d}
          fill="none"
          stroke={stroke}
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {lastPt && <circle cx={lastPt.x} cy={lastPt.y} r={2.2} fill={stroke} />}
      </svg>
      {config.label && (
        <span className="mt-0.5 text-[9px] font-semibold uppercase tracking-wider text-slate-400">
          {config.label}
        </span>
      )}
    </div>
  );
};

export const MetricCard: React.FC<MetricCardProps> = ({
  metricKey,
  label,
  value,
  sublabel,
  badge,
  accentColor,
  sparkline,
  chartSelected,
  onToggleChartSelect,
  context,
}) => {
  const { openExplainer } = useApp();
  const explainer = getMetricExplainer(metricKey);

  return (
    <div
      onClick={() => openExplainer(metricKey, value, context)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openExplainer(metricKey, value, context);
        }
      }}
      className={`group relative cursor-pointer rounded-2xl border bg-white p-4 shadow-xs transition hover:border-orange-500/50 hover:shadow-md dark:bg-slate-900/80 dark:hover:border-orange-500/50 ${
        chartSelected
          ? 'border-cyan-500/70 ring-2 ring-cyan-500/20 dark:border-cyan-400/70'
          : 'border-slate-200/80 dark:border-slate-800/90'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          {label ?? explainer.shortLabel}
        </span>
        <div className="flex items-center gap-1">
          {onToggleChartSelect && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleChartSelect();
              }}
              aria-pressed={Boolean(chartSelected)}
              title={chartSelected ? 'Remove from Custom Chart selection' : 'Select for Custom Chart'}
              className={`flex h-5 w-5 items-center justify-center rounded-md border transition ${
                chartSelected
                  ? 'border-cyan-500 bg-cyan-500 text-white'
                  : 'border-slate-300 bg-slate-50 text-transparent hover:border-cyan-400 dark:border-slate-700 dark:bg-slate-950'
              }`}
            >
              <Check className="h-3 w-3 stroke-[3]" />
            </button>
          )}
          <span
            title={`${explainer.shortTooltip} (Click for Deep Dive)`}
            className="inline-flex items-center gap-1 rounded-full p-1 text-slate-400 transition group-hover:bg-orange-500/10 group-hover:text-orange-500"
          >
            <HelpCircle className="h-3.5 w-3.5" />
          </span>
        </div>
      </div>

      <div className="mt-2 flex items-end justify-between gap-2">
        <div className="min-w-0 flex flex-wrap items-baseline gap-2">
          <span
            className="text-2xl font-extrabold tracking-tight tabular-nums text-slate-900 dark:text-white"
            style={accentColor ? { color: accentColor } : undefined}
          >
            {value}
          </span>
          {badge && (
            <span
              className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
              style={{ backgroundColor: `${badge.color}20`, color: badge.color }}
            >
              {badge.text}
            </span>
          )}
        </div>
        {sparkline && <InlineSparkline config={sparkline} />}
      </div>

      {sublabel && (
        <div className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">{sublabel}</div>
      )}

      {/* Subtle hover tooltip hint */}
      <div className="pointer-events-none absolute -top-2 right-3 hidden -translate-y-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] text-slate-200 shadow-lg group-hover:block dark:border-slate-700">
        <div className="max-w-[230px] leading-snug">{explainer.shortTooltip}</div>
        <div className="mt-0.5 text-[10px] font-semibold text-orange-400">
          Click for live formula & coaching →
        </div>
      </div>
    </div>
  );
};
