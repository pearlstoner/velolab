import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BookOpen, GitCompare, Info, LineChart, Target } from 'lucide-react';
import { api, type OverviewResponse } from '../api';
import { GoalsPanel } from '../components/GoalsPanel';
import { useApp } from '../context/AppContext';
import { CompareLabPage } from './CompareLabPage';
import { CustomChartPage } from './CustomChartPage';

type AnalyticsTab = 'chart' | 'compare' | 'goals';

const TAB_GUIDE: Record<
  AnalyticsTab,
  { whatItIs: string; implication: string }
> = {
  chart: {
    whatItIs:
      'A multi-metric timeline where you overlay training load (rides & gym) against how your body responded (sleep, HRV, RHR, Resources, efficiency).',
    implication:
      'Look for divergence: when training load climbs above normal while HRV, Sleep, or Resources dip below your normal band, it is time to back off and absorb the work.',
  },
  compare: {
    whatItIs:
      'Side-by-side comparison of any two training blocks (e.g., this month vs. last month, or before vs. after a schedule change).',
    implication:
      'Shows whether a change in volume, Zone 2 share, or strength spacing actually improved your aerobic efficiency (EF), decoupling, and power.',
  },
  goals: {
    whatItIs:
      'Your long-term trajectory uniting all three goals: Lighter (weight & protein), Fitter (W/kg split into watts vs. weight), and Stronger (compound top lifts).',
    implication:
      'Protects against losing muscle while losing weight — sustainable pace (~0.5 lb/wk) with steady or rising lifts and W/kg means the plan is working.',
  },
};

export const AnalyticsPage: React.FC = () => {
  const { units, dataVersion } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialTab = ((): AnalyticsTab => {
    const t = searchParams.get('tab');
    if (t === 'compare' || t === 'goals') return t;
    return 'chart';
  })();

  const [tab, setTab] = useState<AnalyticsTab>(initialTab);
  const [overview, setOverview] = useState<OverviewResponse | null>(null);

  useEffect(() => {
    if (tab !== 'goals') return;
    let cancelled = false;
    api
      .getOverview({})
      .then((res) => {
        if (!cancelled) setOverview(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [tab, dataVersion]);

  const selectTab = (next: AnalyticsTab) => {
    setTab(next);
    if (next === 'chart') setSearchParams({});
    else setSearchParams({ tab: next });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Analytics
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Explore multi-metric time series, compare training blocks, and track long-term goals.
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          {(
            [
              { id: 'chart', label: 'Custom Chart', icon: <LineChart className="h-3.5 w-3.5" /> },
              { id: 'compare', label: 'Compare Lab', icon: <GitCompare className="h-3.5 w-3.5" /> },
              { id: 'goals', label: 'Goals & Physiology', icon: <Target className="h-3.5 w-3.5" /> },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => selectTab(t.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                tab === t.id
                  ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Plain-English Orientation: What you're looking at & what it implies */}
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-cyan-500/25 bg-cyan-500/[0.05] px-4 py-3 text-xs">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-cyan-600 dark:text-cyan-400" />
          <div className="space-y-1 leading-relaxed text-slate-700 dark:text-slate-200">
            <p>
              <strong className="font-bold text-slate-900 dark:text-white">
                What you&apos;re looking at:
              </strong>{' '}
              {TAB_GUIDE[tab].whatItIs}
            </p>
            <p>
              <strong className="font-bold text-cyan-700 dark:text-cyan-300">
                What it means for your training:
              </strong>{' '}
              {TAB_GUIDE[tab].implication}
            </p>
          </div>
        </div>
        <Link
          to="/help"
          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-cyan-500/35 bg-white px-2.5 py-1 text-[11px] font-bold text-cyan-700 transition hover:bg-cyan-500/10 dark:bg-slate-900 dark:text-cyan-300"
        >
          <BookOpen className="h-3.5 w-3.5" />
          Metric Glossary
        </Link>
      </div>

      {tab === 'chart' && <CustomChartPage />}
      {tab === 'compare' && <CompareLabPage />}
      {tab === 'goals' && (
        <div className="space-y-4">
          <GoalsPanel goals={overview?.goals} units={units} />
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-900/80">
            <span className="text-slate-600 dark:text-slate-300">
              Want to inspect your age-graded Masters power profile, zones, or anchor change history?
            </span>
            <div className="flex items-center gap-3">
              <Link
                to="/profile"
                className="font-bold text-cyan-600 hover:underline dark:text-cyan-400"
              >
                Open Physiology &amp; Zones →
              </Link>
              <Link
                to="/help"
                className="font-bold text-orange-600 hover:underline dark:text-orange-400"
              >
                Metric Glossary →
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
