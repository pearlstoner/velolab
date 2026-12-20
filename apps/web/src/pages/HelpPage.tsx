import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Calculator,
  CheckCircle2,
  Compass,
  GraduationCap,
  Link2,
  Loader2,
  Search,
  Sparkles,
} from 'lucide-react';
import {
  GLOSSARY_ENTRIES,
  TUTORIAL_SCREENS,
  type GlossaryGroup,
  type GlossaryLiveContext,
} from '@velolab/shared';
import { api, type OverviewResponse } from '../api';
import { useApp } from '../context/AppContext';

const GROUPS: Array<'All' | GlossaryGroup> = [
  'All',
  'Readiness & Recovery',
  'Training Load & PMC',
  'Ride & Aerobic Physiology',
  'Thresholds & Capacity',
  'Planning & Goals',
];

export const HelpPage: React.FC = () => {
  const { units, dataVersion } = useApp();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialTab = searchParams.get('tab') === 'tutorial' ? 'tutorial' : 'glossary';
  const [tab, setTab] = useState<'glossary' | 'tutorial'>(initialTab);
  const [tutorialIdx, setTutorialIdx] = useState(0);
  const [query, setQuery] = useState('');
  const [selectedGroup, setSelectedGroup] = useState<'All' | GlossaryGroup>('All');
  const [highlightedId, setHighlightedId] = useState<string | null>(null);

  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .getOverview({})
      .then((res) => {
        if (!cancelled) setOverview(res);
      })
      .catch(() => {
        if (!cancelled) setOverview(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [dataVersion]);

  // Sync tab with URL query param
  useEffect(() => {
    if (searchParams.get('tab') === 'tutorial') {
      setTab('tutorial');
    } else if (location.hash) {
      setTab('glossary');
    }
  }, [searchParams, location.hash]);

  // Smooth scroll & highlight when navigating to /help#<metricId>
  useEffect(() => {
    const hashId = location.hash.replace(/^#/, '').trim();
    if (!hashId) return;
    setTab('glossary');
    setSelectedGroup('All');
    setQuery('');
    setHighlightedId(hashId);
    const timer = setTimeout(() => {
      const el = document.getElementById(`glossary-${hashId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 80);
    return () => clearTimeout(timer);
  }, [location.hash, loading]);

  const liveCtx: GlossaryLiveContext = useMemo(() => {
    const pmc = overview?.pmc ?? [];
    return {
      profile: overview?.currentProfile ?? null,
      wellnessBaseline: overview?.wellness?.baseline ?? null,
      resources: overview?.resources ?? null,
      acuteLoad: overview?.acuteLoad ?? null,
      period: overview?.period ?? null,
      latestPmc: pmc.length > 0 ? pmc[pmc.length - 1] : null,
      nextWorkout: overview?.nextWorkout ?? null,
      goals: overview?.goals ?? null,
      units,
    };
  }, [overview, units]);

  const filteredEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    return GLOSSARY_ENTRIES.filter((entry) => {
      if (selectedGroup !== 'All' && entry.group !== selectedGroup) return false;
      if (!q) return true;
      return (
        entry.title.toLowerCase().includes(q) ||
        entry.shortLabel.toLowerCase().includes(q) ||
        entry.whatItIs.toLowerCase().includes(q) ||
        entry.keywords.toLowerCase().includes(q) ||
        entry.group.toLowerCase().includes(q)
      );
    });
  }, [query, selectedGroup]);

  const jumpToEntry = (id: string) => {
    setTab('glossary');
    setSelectedGroup('All');
    setQuery('');
    setHighlightedId(id);
    setTimeout(() => {
      const el = document.getElementById(`glossary-${id}`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
  };

  const activeTutorial = TUTORIAL_SCREENS[tutorialIdx] ?? TUTORIAL_SCREENS[0];
  const profile = liveCtx.profile;
  const wb = liveCtx.wellnessBaseline;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-cyan-500/12 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-cyan-600 dark:text-cyan-400">
              <BookOpen className="h-3.5 w-3.5" />
              Help &amp; Reference
            </span>
            {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" />}
          </div>
          <h1 className="mt-1.5 text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Metric Glossary &amp; Daily Workflow Tutorial
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Every metric in VeloLab explained with your live anchors, personal baselines, and honest
            notes on when a number can lie to you.
          </p>
        </div>

        {/* Mode Switcher */}
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => {
              setTab('glossary');
              setSearchParams({});
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
              tab === 'glossary'
                ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            Metric Glossary ({GLOSSARY_ENTRIES.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('tutorial');
              setSearchParams({ tab: 'tutorial' });
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
              tab === 'tutorial'
                ? 'bg-orange-500/15 text-orange-700 dark:text-orange-300'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <GraduationCap className="h-3.5 w-3.5" />
            5-Screen Tutorial (10 min)
          </button>
        </div>
      </div>

      {/* Live Anchors Strip (always pulled live from Profile — never hard-coded) */}
      {profile && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 text-xs shadow-2xs dark:border-slate-800 dark:bg-slate-900/80">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 tabular-nums">
            <span className="font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Your Live Anchors:
            </span>
            <span>
              FTP <strong className="text-slate-900 dark:text-white">{Math.round(profile.ftpWatts)} W</strong>
            </span>
            <span>
              LTHR <strong className="text-slate-900 dark:text-white">{Math.round(profile.lthr)} bpm</strong>
            </span>
            <span>
              LT1{' '}
              <strong className="text-slate-900 dark:text-white">
                {profile.lt1PowerWatts != null ? `${Math.round(profile.lt1PowerWatts)} W` : 'unset'} /{' '}
                {profile.lt1HrBpm != null ? `${Math.round(profile.lt1HrBpm)} bpm` : 'unset'}
              </strong>
            </span>
            <span>
              Sleep Need{' '}
              <strong className="text-slate-900 dark:text-white">
                {(profile.sleepNeedHours ?? 7.5).toFixed(1)}h
              </strong>
            </span>
            {wb?.hrvBandLow != null && wb?.hrvBandHigh != null && (
              <span>
                HRV Band{' '}
                <strong className="text-slate-900 dark:text-white">
                  {Math.round(wb.hrvBandLow)}–{Math.round(wb.hrvBandHigh)} ms
                </strong>
              </span>
            )}
          </div>
          <Link
            to="/profile"
            className="text-[11px] font-bold text-cyan-600 hover:underline dark:text-cyan-400"
          >
            Edit in Profile →
          </Link>
        </div>
      )}

      {/* TAB 1: 5-Screen Tutorial */}
      {tab === 'tutorial' ? (
        <section className="space-y-4">
          {/* Step Progress Bar */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
            {TUTORIAL_SCREENS.map((s, idx) => {
              const active = idx === tutorialIdx;
              const done = idx < tutorialIdx;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setTutorialIdx(idx)}
                  className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-xs transition ${
                    active
                      ? 'border-orange-500/60 bg-orange-500/10 font-bold text-orange-700 dark:text-orange-300'
                      : done
                        ? 'border-emerald-500/30 bg-emerald-500/[0.06] font-semibold text-emerald-700 dark:text-emerald-300'
                        : 'border-slate-200/80 bg-white font-semibold text-slate-600 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-300'
                  }`}
                >
                  <span className="truncate">{s.title}</span>
                  <span className="shrink-0 text-[10px] opacity-75">{s.readTime}</span>
                </button>
              );
            })}
          </div>

          {/* Active Screen Card */}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900/85">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="rounded-full bg-orange-500/12 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-orange-600 dark:text-orange-400">
                Screen {activeTutorial.step} of {TUTORIAL_SCREENS.length} · {activeTutorial.readTime} read
              </span>
              <Link
                to="/"
                className="inline-flex items-center gap-1 text-xs font-semibold text-cyan-600 hover:underline dark:text-cyan-400"
              >
                <Compass className="h-3.5 w-3.5" />
                Open Today Screen
              </Link>
            </div>

            <h2 className="mt-3 text-xl font-extrabold text-slate-900 dark:text-white">
              {activeTutorial.title}
            </h2>
            <p className="mt-1 text-sm font-medium text-slate-600 dark:text-slate-300">
              {activeTutorial.subtitle}
            </p>
            <p className="mt-3 text-sm leading-relaxed text-slate-700 dark:text-slate-200">
              {activeTutorial.summary}
            </p>

            {/* Live Highlight */}
            <div className="mt-4 rounded-xl border border-cyan-500/30 bg-cyan-500/[0.06] px-4 py-3 text-xs font-semibold text-cyan-900 dark:text-cyan-200">
              <span className="mr-1.5 inline-flex items-center gap-1 font-extrabold uppercase tracking-wider text-cyan-600 dark:text-cyan-400">
                <Sparkles className="h-3.5 w-3.5" />
                Your Live Data:
              </span>
              {activeTutorial.liveHighlight(liveCtx)}
            </div>

            {/* What to Look For */}
            <div className="mt-5">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                What to look for
              </h3>
              <ul className="mt-2 space-y-2 text-sm text-slate-700 dark:text-slate-200">
                {activeTutorial.whatToLookFor.map((item, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Honest Override Rule */}
            <div className="mt-5 rounded-xl border border-amber-500/30 bg-amber-500/[0.07] px-4 py-3 text-xs leading-relaxed text-amber-900 dark:text-amber-200">
              <div className="mb-1 flex items-center gap-1.5 font-extrabold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                <AlertTriangle className="h-3.5 w-3.5" />
                When to override the number
              </div>
              {activeTutorial.whenToOverride}
            </div>

            {/* Related Glossary Chips */}
            <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-slate-200/70 pt-4 dark:border-slate-800">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Related metrics:
              </span>
              {activeTutorial.relatedGlossaryIds.map((id) => {
                const entry = GLOSSARY_ENTRIES.find((g) => g.id === id);
                if (!entry) return null;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => jumpToEntry(id)}
                    className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:border-cyan-500/50 hover:text-cyan-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:text-cyan-400"
                  >
                    <Link2 className="h-3 w-3" />
                    {entry.shortLabel}
                  </button>
                );
              })}
            </div>

            {/* Prev / Next Controls */}
            <div className="mt-5 flex items-center justify-between">
              <button
                type="button"
                disabled={tutorialIdx === 0}
                onClick={() => setTutorialIdx((i) => Math.max(0, i - 1))}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Previous
              </button>
              {tutorialIdx < TUTORIAL_SCREENS.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setTutorialIdx((i) => Math.min(TUTORIAL_SCREENS.length - 1, i + 1))}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-orange-600"
                >
                  Next Screen
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setTab('glossary');
                    setSearchParams({});
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-cyan-500"
                >
                  Browse Full Glossary
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </section>
      ) : (
        /* TAB 2: Full Metric Glossary */
        <section className="space-y-4">
          {/* Search + Group Filters */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative min-w-[240px] flex-1 max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter metrics (e.g. HRV, decoupling, LT1, monotony)…"
                className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 placeholder-slate-400 outline-none focus:border-cyan-500 dark:border-slate-800 dark:bg-slate-900 dark:text-white"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {GROUPS.map((grp) => (
                <button
                  key={grp}
                  type="button"
                  onClick={() => setSelectedGroup(grp)}
                  className={`rounded-full px-3 py-1 text-[11px] font-bold transition ${
                    selectedGroup === grp
                      ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {grp}
                </button>
              ))}
            </div>
          </div>

          {/* Glossary Cards */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {filteredEntries.map((entry) => {
              const isHighlighted = highlightedId === entry.id;
              return (
                <article
                  key={entry.id}
                  id={`glossary-${entry.id}`}
                  className={`flex flex-col justify-between rounded-2xl border bg-white p-5 shadow-2xs transition dark:bg-slate-900/85 ${
                    isHighlighted
                      ? 'border-cyan-500 ring-2 ring-cyan-500/25'
                      : 'border-slate-200/80 dark:border-slate-800'
                  }`}
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {entry.group}
                      </span>
                    </div>
                    <h2 className="mt-2 text-base font-extrabold text-slate-900 dark:text-white">
                      {entry.title}
                    </h2>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                      {entry.whatItIs}
                    </p>

                    {/* How it's calculated (live anchors) */}
                    <div className="mt-3 rounded-xl border border-slate-200/70 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                      <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        <Calculator className="h-3 w-3 text-cyan-500" />
                        How it&apos;s calculated (your live anchors)
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                        {entry.howCalculated(liveCtx)}
                      </p>
                    </div>

                    {/* What's normal for you (live baseline + current) */}
                    <div className="mt-2.5 rounded-xl border border-emerald-500/20 bg-emerald-500/[0.05] p-3">
                      <div className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                        What&apos;s normal for you (live)
                      </div>
                      <p className="mt-1 text-xs font-medium leading-relaxed text-slate-800 dark:text-slate-200">
                        {entry.whatsNormalForYou(liveCtx)}
                      </p>
                    </div>

                    {/* When to distrust it */}
                    <div className="mt-2.5 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] p-3">
                      <div className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                        <AlertTriangle className="h-3 w-3" />
                        When this number can lie to you
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-amber-950 dark:text-amber-200">
                        {entry.whenToDistrust}
                      </p>
                    </div>
                  </div>

                  {/* Related links */}
                  {entry.relatedIds.length > 0 && (
                    <div className="mt-3.5 flex flex-wrap items-center gap-1.5 border-t border-slate-200/70 pt-3 dark:border-slate-800">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Relates to:
                      </span>
                      {entry.relatedIds.map((relId) => {
                        const rel = GLOSSARY_ENTRIES.find((g) => g.id === relId);
                        if (!rel) return null;
                        return (
                          <button
                            key={relId}
                            type="button"
                            onClick={() => jumpToEntry(relId)}
                            className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-600 transition hover:border-cyan-500/50 hover:text-cyan-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:text-cyan-400"
                          >
                            {rel.shortLabel}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
