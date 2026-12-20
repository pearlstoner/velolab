import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { X, Calculator, Sparkles, BookOpen, Gauge, ExternalLink } from 'lucide-react';
import {
  findBenchmarkBand,
  findGlossaryIdForMetricKey,
  getMetricExplainer,
} from '@velolab/shared';
import { useApp } from '../context/AppContext';

export const MetricExplainerDrawer: React.FC = () => {
  const { activeExplainer, closeExplainer, units } = useApp();

  useEffect(() => {
    if (!activeExplainer) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeExplainer();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeExplainer, closeExplainer]);

  if (!activeExplainer) return null;

  const def = getMetricExplainer(activeExplainer.key);
  const liveFormula = def.buildLiveFormula(activeExplainer.context, units);
  const coaching = def.getCoachingTakeaway(activeExplainer.context.value, activeExplainer.context);

  // For relative benchmarks (NP % FTP, eFTP % FTP, HR % LTHR), normalize value for band highlighting
  let benchmarkVal = activeExplainer.context.value;
  if (
    (activeExplainer.key === 'normalized_power' || activeExplainer.key === 'eftp') &&
    benchmarkVal !== null &&
    activeExplainer.context.ftpWatts
  ) {
    benchmarkVal = benchmarkVal / activeExplainer.context.ftpWatts;
  } else if (
    activeExplainer.key === 'avg_hr' &&
    benchmarkVal !== null &&
    activeExplainer.context.lthr
  ) {
    benchmarkVal = benchmarkVal / activeExplainer.context.lthr;
  }
  const activeBand = findBenchmarkBand(activeExplainer.key, benchmarkVal);

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs transition-opacity"
        onClick={closeExplainer}
      />

      {/* Drawer Panel */}
      <aside className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-slate-200 px-6 py-5 dark:border-slate-800">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-500/15 px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wider text-orange-600 dark:text-orange-400">
              <BookOpen className="h-3.5 w-3.5" />
              Metric Deep Dive
            </span>
            <h2 className="mt-2 text-xl font-bold text-slate-900 dark:text-white">{def.title}</h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{def.shortTooltip}</p>
          </div>
          <button
            onClick={closeExplainer}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            aria-label="Close explainer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {/* Current Value + Active Band */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/70">
            <div className="flex items-baseline justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Your Score
              </span>
              {activeBand && (
                <span
                  className="rounded-full px-2.5 py-0.5 text-xs font-semibold"
                  style={{
                    backgroundColor: `${activeBand.color}22`,
                    color: activeBand.color,
                  }}
                >
                  {activeBand.label}
                </span>
              )}
            </div>
            <div className="mt-1 text-3xl font-extrabold tracking-tight tabular-nums text-slate-900 dark:text-white">
              {activeExplainer.displayValue}
            </div>
            {activeBand && (
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {activeBand.summary}
              </p>
            )}
          </div>

          {/* Live Formula Box */}
          <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/5 p-4">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-cyan-700 dark:text-cyan-400">
              <Calculator className="h-4 w-4" />
              Exact Formula
            </div>
            <div className="mt-2 rounded-lg bg-slate-900/5 px-3 py-2 font-mono text-xs text-slate-800 dark:bg-slate-950/90 dark:text-cyan-200">
              {def.formulaText}
            </div>
            {liveFormula && (
              <div className="mt-3">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  With Your Numbers
                </div>
                <div className="mt-1 rounded-lg border border-cyan-500/20 bg-white px-3 py-2 font-mono text-xs font-medium text-slate-900 dark:bg-slate-900 dark:text-white">
                  {liveFormula}
                </div>
              </div>
            )}
          </div>

          {/* Coaching Takeaway */}
          <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-4">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              <Sparkles className="h-4 w-4" />
              Coaching Takeaway
            </div>
            <p className="mt-2 text-sm leading-relaxed text-slate-700 dark:text-slate-200">
              {coaching}
            </p>
          </div>

          {/* Benchmark Reference Scale */}
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <Gauge className="h-4 w-4" />
              Interpretation Scale
            </div>
            <div className="mt-2.5 space-y-2">
              {def.benchmarks.map((band) => {
                const isCurrent = activeBand?.label === band.label;
                return (
                  <div
                    key={band.label}
                    className={`flex items-start gap-3 rounded-lg border p-2.5 text-xs transition ${
                      isCurrent
                        ? 'border-orange-500/60 bg-orange-500/10'
                        : 'border-slate-200/80 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-950/40'
                    }`}
                  >
                    <span
                      className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: band.color }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {band.label}
                        </span>
                        {isCurrent && (
                          <span className="rounded bg-orange-500 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">
                            You
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-slate-500 dark:text-slate-400">
                        {band.summary}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* What & Why */}
          <div className="space-y-3 border-t border-slate-200 pt-4 text-sm dark:border-slate-800">
            <div>
              <h3 className="font-semibold text-slate-900 dark:text-white">What it measures</h3>
              <p className="mt-1 leading-relaxed text-slate-600 dark:text-slate-300">
                {def.whatItMeasures}
              </p>
            </div>
            <div>
              <h3 className="font-semibold text-slate-900 dark:text-white">Why it matters</h3>
              <p className="mt-1 leading-relaxed text-slate-600 dark:text-slate-300">
                {def.whyItMatters}
              </p>
            </div>
            <div className="pt-2">
              <Link
                to={`/help#${findGlossaryIdForMetricKey(activeExplainer.key)}`}
                onClick={closeExplainer}
                className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/35 bg-cyan-500/10 px-3.5 py-2 text-xs font-bold text-cyan-700 transition hover:bg-cyan-500/20 dark:text-cyan-300"
              >
                <BookOpen className="h-3.5 w-3.5" />
                Open full Glossary entry (live anchors &amp; caveats)
                <ExternalLink className="h-3 w-3" />
              </Link>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
};
