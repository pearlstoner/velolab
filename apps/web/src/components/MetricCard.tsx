import React from 'react';
import { HelpCircle } from 'lucide-react';
import {
  getMetricExplainer,
  type MetricExplainerContext,
  type MetricKey,
} from '@velolab/shared';
import { useApp } from '../context/AppContext';

interface MetricCardProps {
  metricKey: MetricKey;
  label?: string;
  value: string;
  sublabel?: string;
  badge?: { text: string; color: string };
  accentColor?: string;
  context: MetricExplainerContext;
}

export const MetricCard: React.FC<MetricCardProps> = ({
  metricKey,
  label,
  value,
  sublabel,
  badge,
  accentColor,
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
      className="group relative cursor-pointer rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs transition hover:border-orange-500/50 hover:shadow-md dark:border-slate-800/90 dark:bg-slate-900/80 dark:hover:border-orange-500/50"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          {label ?? explainer.shortLabel}
        </span>
        <span
          title={`${explainer.shortTooltip} (Click for Deep Dive)`}
          className="inline-flex items-center gap-1 rounded-full p-1 text-slate-400 transition group-hover:bg-orange-500/10 group-hover:text-orange-500"
        >
          <HelpCircle className="h-3.5 w-3.5" />
        </span>
      </div>

      <div className="mt-2 flex items-baseline gap-2">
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
