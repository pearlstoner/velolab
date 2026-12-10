import React from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  CheckCircle2,
  Sparkles,
} from 'lucide-react';
import type { CoachingInsight, CoachingReport } from '@velolab/shared';

interface CoachingInsightsPanelProps {
  report: CoachingReport | null | undefined;
}

const ColumnCard: React.FC<{
  title: string;
  emptyText: string;
  accentClass: string;
  icon: React.ReactNode;
  items: CoachingInsight[];
}> = ({ title, emptyText, accentClass, icon, items }) => {
  return (
    <div className="flex flex-col rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
      <div className={`flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider ${accentClass}`}>
        {icon}
        {title}
      </div>

      {items.length === 0 ? (
        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">{emptyText}</p>
      ) : (
        <div className="mt-3 space-y-3">
          {items.map((item) => (
            <div
              key={item.id}
              className="rounded-xl border border-slate-200/80 bg-white p-3 shadow-2xs dark:border-slate-800 dark:bg-slate-900/90"
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <h3 className="text-xs font-bold text-slate-900 dark:text-white">{item.title}</h3>
                {item.metricBadge && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                      item.tone === 'positive'
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                        : item.tone === 'caution'
                          ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                          : 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-300'
                    }`}
                  >
                    {item.metricBadge}
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {item.summary}
              </p>
              <p className="mt-1.5 text-[11px] font-semibold leading-relaxed text-slate-800 dark:text-slate-200">
                → {item.action}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const CoachingInsightsPanel: React.FC<CoachingInsightsPanelProps> = ({ report }) => {
  if (!report || report.insights.length === 0) return null;

  const doingWell = report.insights.filter((i) => i.category === 'how_youre_doing');
  const doMore = report.insights.filter((i) => i.category === 'do_more');
  const doLess = report.insights.filter((i) => i.category === 'do_less');

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-orange-500/12 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-orange-600 dark:text-orange-400">
              <Sparkles className="h-3 w-3" />
              Trend Coach
            </span>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {report.ageBracketLabel}
            </span>
          </div>
          <h2 className="mt-1.5 text-base font-bold text-slate-900 dark:text-white">
            {report.headline}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">{report.subheadline}</p>
        </div>
      </div>

      {report.weeklySummary && (
        <div className="mb-4 rounded-xl border border-slate-200/80 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Weekly Check-In · {report.weeklySummary.windowLabel}
            </span>
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold tabular-nums">
              <span className="rounded-lg bg-white px-2 py-0.5 text-slate-800 shadow-2xs dark:bg-slate-900 dark:text-slate-200">
                {report.weeklySummary.tss7d} TSS ({report.weeklySummary.rideCount7d} rides)
              </span>
              <span className="rounded-lg bg-blue-500/12 px-2 py-0.5 text-blue-700 dark:text-blue-300">
                {report.weeklySummary.z2Hours7d.toFixed(1)}h Z2 (power)
              </span>
              <span className="rounded-lg bg-pink-500/12 px-2 py-0.5 text-pink-700 dark:text-pink-300">
                {report.weeklySummary.strengthCount7d} gym
              </span>
              {report.weeklySummary.sleepAvg7d != null && (
                <span className="rounded-lg bg-indigo-500/12 px-2 py-0.5 text-indigo-700 dark:text-indigo-300">
                  {report.weeklySummary.sleepAvg7d.toFixed(1)}h sleep · HRV{' '}
                  {report.weeklySummary.hrvStatus === 'above'
                    ? 'above'
                    : report.weeklySummary.hrvStatus === 'normal'
                      ? 'in baseline'
                      : report.weeklySummary.hrvStatus === 'below'
                        ? 'below'
                        : '—'}
                </span>
              )}
            </div>
          </div>
          {report.weeklySummary.narrative ? (
            <p className="mt-2 text-xs leading-relaxed text-slate-700 dark:text-slate-200">
              {report.weeklySummary.narrative}
            </p>
          ) : (
            <p className="mt-2 text-xs leading-relaxed text-slate-700 dark:text-slate-200">
              <strong className="font-bold text-orange-600 dark:text-orange-400">
                One Priority:
              </strong>{' '}
              {report.weeklySummary.priority}
            </p>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <ColumnCard
          title="How You're Doing"
          emptyText="Keep importing rides to establish your aerobic & VO2 max baseline."
          accentClass="text-emerald-600 dark:text-emerald-400"
          icon={<CheckCircle2 className="h-4 w-4" />}
          items={doingWell}
        />
        <ColumnCard
          title="Do More Of"
          emptyText="Your training mix looks well-rounded across base and intensity right now."
          accentClass="text-cyan-600 dark:text-cyan-400"
          icon={<ArrowUpCircle className="h-4 w-4" />}
          items={doMore}
        />
        <ColumnCard
          title="Do Less Of / Watch"
          emptyText="No red flags detected — recovery, pacing, and cardiac drift all look healthy."
          accentClass="text-amber-600 dark:text-amber-400"
          icon={<ArrowDownCircle className="h-4 w-4" />}
          items={doLess}
        />
      </div>
    </section>
  );
};
