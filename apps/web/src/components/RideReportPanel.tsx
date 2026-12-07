import React from 'react';
import { ArrowRight, CheckCircle2, Compass, Sparkles, TrendingUp } from 'lucide-react';
import type { RideReport } from '@velolab/shared';
import { ChartInfoButton } from './ChartInfoButton';

interface RideReportPanelProps {
  report: RideReport | null | undefined;
}

export const RideReportPanel: React.FC<RideReportPanelProps> = ({ report }) => {
  if (!report) return null;

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-orange-500/15 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-orange-600 dark:text-orange-400">
              <Sparkles className="h-3 w-3" />
              Ride Performance Report
            </span>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              #{report.rideNumber} of {report.totalRidesInLog} in log
            </span>
            <ChartInfoButton
              title="Ride Performance & Journey Report"
              whatItShows="A personalized debrief of this specific activity compared against your full workout history, PMC readiness entering the day, split pacing, cardiac drift, anaerobic W'bal tank, and heart-rate recovery."
              howToRead="Check the comparison chips for how this ride stacked up against your prior baseline, then use 'What Went Well' and 'How to Improve Next Time' to guide pacing and effort on future rides."
              target="Consistent aerobic coupling (≤ 5% drift), smooth pacing, and steady weekly Zone 2 hours build long-term fitness without burnout."
            />
          </div>
          <h2 className="mt-2 text-lg font-extrabold text-slate-900 dark:text-white">
            {report.headline}
          </h2>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
            {report.journeyContext}
          </p>
          {report.readinessSummary && (
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              {report.readinessSummary}
            </p>
          )}
        </div>
      </div>

      {/* Quick Comparison Chips */}
      {report.chips.length > 0 && (
        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          {report.chips.map((chip) => {
            const toneStyles =
              chip.tone === 'positive'
                ? 'border-emerald-500/25 bg-emerald-500/8'
                : chip.tone === 'caution'
                  ? 'border-amber-500/30 bg-amber-500/8'
                  : 'border-slate-200/80 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-950/60';
            const deltaColor =
              chip.tone === 'positive'
                ? 'text-emerald-600 dark:text-emerald-400'
                : chip.tone === 'caution'
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-slate-500 dark:text-slate-400';
            return (
              <div key={chip.label} className={`rounded-xl border px-3 py-2.5 ${toneStyles}`}>
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {chip.label}
                </div>
                <div className="mt-0.5 text-sm font-extrabold tabular-nums text-slate-900 dark:text-white">
                  {chip.value}
                </div>
                {chip.deltaText && (
                  <div className={`mt-0.5 text-[11px] font-semibold ${deltaColor}`}>
                    {chip.deltaText}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Strengths vs Improvements */}
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* What Went Well */}
        <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.04] p-4">
          <div className="mb-2.5 flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="h-4 w-4" />
            What Went Well
          </div>
          <ul className="space-y-2.5">
            {report.strengths.map((item, idx) => (
              <li key={idx} className="text-xs leading-relaxed">
                <div className="flex flex-wrap items-center gap-1.5 font-bold text-slate-900 dark:text-white">
                  <span>{item.title}</span>
                  {item.badge && (
                    <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                      {item.badge}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-slate-600 dark:text-slate-300">{item.detail}</p>
              </li>
            ))}
          </ul>
        </div>

        {/* How to Improve Next Time */}
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.04] p-4">
          <div className="mb-2.5 flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-amber-600 dark:text-amber-400">
            <TrendingUp className="h-4 w-4" />
            How to Improve Next Time
          </div>
          <ul className="space-y-2.5">
            {report.improvements.map((item, idx) => (
              <li key={idx} className="text-xs leading-relaxed">
                <div className="flex flex-wrap items-center gap-1.5 font-bold text-slate-900 dark:text-white">
                  <span>{item.title}</span>
                  {item.badge && (
                    <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                      {item.badge}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-slate-600 dark:text-slate-300">{item.detail}</p>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Next Step Callout */}
      <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-cyan-500/25 bg-cyan-500/8 px-3.5 py-3 text-xs text-slate-700 dark:text-slate-200">
        <Compass className="mt-0.5 h-4 w-4 shrink-0 text-cyan-500" />
        <div>
          <span className="font-bold text-cyan-700 dark:text-cyan-300">Next Ride Focus: </span>
          {report.nextStep}
        </div>
        <ArrowRight className="mt-0.5 ml-auto hidden h-4 w-4 shrink-0 text-cyan-500/60 sm:block" />
      </div>
    </section>
  );
};
