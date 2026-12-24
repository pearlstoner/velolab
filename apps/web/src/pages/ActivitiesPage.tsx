import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Activity,
  Bike,
  Dumbbell,
  FileUp,
  Footprints,
  Loader2,
  Map as MapIcon,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import {
  formatDistance,
  formatDuration,
  formatWatts,
  type WorkoutSummary,
} from '@velolab/shared';
import { api } from '../api';
import { useApp } from '../context/AppContext';
import { CrossTrainingPage } from './CrossTrainingPage';
import { WorldMapPage } from './WorldMapPage';

type ActivityFilter = 'all' | 'rides' | 'strength' | 'hikes' | 'routes';

export const ActivitiesPage: React.FC = () => {
  const { units, dataVersion, setImportModalOpen, refreshData } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialFilter = ((): ActivityFilter => {
    const t = searchParams.get('tab');
    if (t === 'rides' || t === 'strength' || t === 'hikes' || t === 'routes') return t;
    return 'all';
  })();

  const [filter, setFilter] = useState<ActivityFilter>(initialFilter);
  const [query, setQuery] = useState('');
  const [workouts, setWorkouts] = useState<WorkoutSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [syncBanner, setSyncBanner] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const handleSyncIntervals = async () => {
    setSyncing(true);
    setSyncBanner(null);
    try {
      const res = await api.syncIntervalsActivities({ days: 30, includeWellness: true });
      const text =
        res.importedCount > 0
          ? `Imported ${res.importedCount} new activit${res.importedCount === 1 ? 'y' : 'ies'} from Intervals.icu${res.skippedCount > 0 ? ` (${res.skippedCount} already in log)` : ''}.`
          : `All caught up — checked ${res.checkedCount} Intervals.icu activit${res.checkedCount === 1 ? 'y' : 'ies'}, no new files.`;
      setSyncBanner({ tone: 'ok', text });
      refreshData();
    } catch (err) {
      setSyncBanner({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Intervals.icu sync failed.',
      });
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .listWorkouts({})
      .then((res) => {
        if (!cancelled) setWorkouts(res.workouts);
      })
      .catch(() => {
        if (!cancelled) setWorkouts([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [dataVersion]);

  const selectFilter = (next: ActivityFilter) => {
    setFilter(next);
    if (next === 'all') setSearchParams({});
    else setSearchParams({ tab: next });
  };

  const counts = useMemo(() => {
    let rides = 0;
    let strength = 0;
    let hikes = 0;
    for (const w of workouts) {
      if (w.workoutType === 'strength') strength++;
      else if (w.workoutType === 'hike') hikes++;
      else rides++;
    }
    return { all: workouts.length, rides, strength, hikes };
  }, [workouts]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return workouts.filter((w) => {
      if (filter === 'rides' && (w.workoutType === 'strength' || w.workoutType === 'hike')) {
        return false;
      }
      if (filter === 'strength' && w.workoutType !== 'strength') return false;
      if (filter === 'hikes' && w.workoutType !== 'hike') return false;
      if (!q) return true;
      const inExercises = w.strengthExercises.some((e) =>
        e.name.toLowerCase().includes(q)
      );
      return (
        w.title.toLowerCase().includes(q) ||
        (w.routeName ?? '').toLowerCase().includes(q) ||
        (w.notes ?? '').toLowerCase().includes(q) ||
        w.workoutType.toLowerCase().includes(q) ||
        w.startedAt.slice(0, 10).includes(q) ||
        inExercises
      );
    });
  }, [workouts, filter, query]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Activity Log
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            All rides, strength sessions, hikes, and GPS routes — searchable by title, route, notes, or lift.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleSyncIntervals}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 shadow-2xs transition hover:border-orange-400 hover:text-orange-600 disabled:opacity-60 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-orange-500 dark:hover:text-orange-400"
          >
            {syncing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            Sync Intervals.icu
          </button>

          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-orange-600"
          >
            <FileUp className="h-4 w-4" />
            Import .FIT
          </button>
        </div>
      </div>

      {syncBanner && (
        <div
          className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium ${
            syncBanner.tone === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300'
              : 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300'
          }`}
        >
          <span>{syncBanner.text}</span>
          <button
            type="button"
            onClick={() => setSyncBanner(null)}
            className="opacity-70 hover:opacity-100"
            aria-label="Dismiss"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Filter Tabs + Instant Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          {(
            [
              { id: 'all', label: `All (${counts.all})`, icon: <Activity className="h-3.5 w-3.5" /> },
              { id: 'rides', label: `Rides (${counts.rides})`, icon: <Bike className="h-3.5 w-3.5" /> },
              { id: 'strength', label: `Strength (${counts.strength})`, icon: <Dumbbell className="h-3.5 w-3.5" /> },
              { id: 'hikes', label: `Hikes (${counts.hikes})`, icon: <Footprints className="h-3.5 w-3.5" /> },
              { id: 'routes', label: 'Routes Map', icon: <MapIcon className="h-3.5 w-3.5" /> },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => selectFilter(t.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                filter === t.id
                  ? 'bg-orange-500/12 text-orange-600 dark:text-orange-400'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </div>

        {(filter === 'all' || filter === 'rides') && (
          <div className="relative min-w-[240px] flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search titles, routes, notes, or lifts…"
              className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-8 text-xs text-slate-900 placeholder-slate-400 outline-none focus:border-cyan-500 dark:border-slate-800 dark:bg-slate-900 dark:text-white"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                aria-label="Clear search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Strength / Hikes / Routes tabs */}
      {filter === 'routes' ? (
        <WorldMapPage />
      ) : filter === 'strength' || filter === 'hikes' ? (
        <CrossTrainingPage />
      ) : loading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-xs text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin text-orange-500" />
          Loading activities…
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-400">
          No activities match your filter. Try clearing search or importing a `.FIT` file.
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
          <div className="divide-y divide-slate-200/70 dark:divide-slate-800">
            {filtered.map((w) => {
              const isStrength = w.workoutType === 'strength';
              const isHike = w.workoutType === 'hike';
              return (
                <Link
                  key={w.id}
                  to={`/workouts/${w.id}`}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition hover:bg-slate-50 dark:hover:bg-slate-800/50"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                        isStrength
                          ? 'bg-pink-500/12 text-pink-600 dark:text-pink-400'
                          : isHike
                            ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                            : 'bg-orange-500/12 text-orange-600 dark:text-orange-400'
                      }`}
                    >
                      {isStrength ? (
                        <Dumbbell className="h-4 w-4" />
                      ) : isHike ? (
                        <Footprints className="h-4 w-4" />
                      ) : (
                        <Bike className="h-4 w-4" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-bold text-slate-900 dark:text-white">
                        {w.title}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="tabular-nums">{w.startedAt.slice(0, 10)}</span>
                        <span className="rounded-full bg-slate-100 px-2 py-0.2 text-[10px] font-semibold capitalize dark:bg-slate-800">
                          {w.workoutType.replace('_', ' ')}
                        </span>
                        {w.routeName && <span className="truncate">· {w.routeName}</span>}
                        {isStrength && w.strengthExercises.length > 0 && (
                          <span className="truncate text-pink-600 dark:text-pink-400">
                            · {w.strengthExercises.map((e) => e.name).slice(0, 3).join(', ')}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                    <span>{formatDuration(w.durationSec)}</span>
                    {w.distanceM > 0 && <span>{formatDistance(w.distanceM, units)}</span>}
                    {w.normalizedPower != null && (
                      <span className="text-orange-600 dark:text-orange-400">
                        NP {formatWatts(w.normalizedPower)}
                      </span>
                    )}
                    {w.avgHr != null && (
                      <span className="text-rose-600 dark:text-rose-400">
                        {Math.round(w.avgHr)} bpm
                      </span>
                    )}
                    {w.tss != null && (
                      <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-bold dark:bg-slate-800">
                        {Math.round(w.tss)} TSS
                      </span>
                    )}
                    {w.rpe != null && (
                      <span className="rounded-lg bg-cyan-500/12 px-2 py-0.5 text-[11px] font-bold text-cyan-700 dark:text-cyan-300">
                        RPE {w.rpe}
                      </span>
                    )}
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
