import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Check,
  Dumbbell,
  Flame,
  Scale,
  Sparkles,
  Upload,
  Zap,
} from 'lucide-react';
import { convertWeight, lbToKg, weightUnit } from '@velolab/shared';
import { api, type OverviewResponse } from '../api';
import { NextWorkoutPanel } from '../components/NextWorkoutPanel';
import { ResourcesPanel } from '../components/ResourcesPanel';
import { useApp } from '../context/AppContext';

export const TodayPage: React.FC = () => {
  const { units, dataVersion, refreshData, setImportModalOpen } = useApp();

  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Implied eFTP 1-click apply state
  const [applyingImplied, setApplyingImplied] = useState(false);
  const [impliedAppliedMsg, setImpliedAppliedMsg] = useState<string | null>(null);

  // Inline Quick Weigh-In state
  const [weighInOpen, setWeighInOpen] = useState(false);
  const [weighInInput, setWeighInInput] = useState('');
  const [savingWeighIn, setSavingWeighIn] = useState(false);
  const [weighInSavedMsg, setWeighInSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .getOverview({})
      .then((res) => {
        if (cancelled) return;
        setOverview(res);
        if (res.goals?.currentWeightKg) {
          const disp = Math.round(convertWeight(res.goals.currentWeightKg, units) * 10) / 10;
          setWeighInInput(String(disp));
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Failed to load VeloLab overview');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [dataVersion, units]);

  const handleApplyImpliedFtp = async () => {
    if (!overview?.impliedProfile?.impliedFtpWatts) return;
    setApplyingImplied(true);
    try {
      const res = await api.applyImpliedProfile({ applyHr: false });
      setImpliedAppliedMsg(
        `Updated FTP to ${Math.round(res.snapshot.ftpWatts)} W and recalculated ${res.recalculatedCount} rides.`
      );
      refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply implied eFTP');
    } finally {
      setApplyingImplied(false);
    }
  };

  const handleSaveWeighIn = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = Number(weighInInput);
    if (!Number.isFinite(raw) || raw <= 0) return;
    const weightKg = units === 'imperial' ? lbToKg(raw) : raw;
    setSavingWeighIn(true);
    try {
      await api.logDailyWeight({ weightKg });
      setWeighInSavedMsg(`Logged ${raw.toFixed(1)} ${weightUnit(units)}`);
      setWeighInOpen(false);
      refreshData();
    } finally {
      setSavingWeighIn(false);
    }
  };

  if (loading && !overview) {
    return (
      <div className="space-y-4">
        <div className="h-44 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/60" />
        <div className="h-72 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/60" />
        <div className="h-28 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/60" />
      </div>
    );
  }

  if (error && !overview) {
    return (
      <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-6 text-center">
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          Unable to load VeloLab
        </h2>
        <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{error}</p>
      </div>
    );
  }

  if (!overview) return null;

  const { resources, nextWorkout, acuteLoad, coaching, goals, impliedProfile, currentProfile, wellness } =
    overview;
  const weekly = coaching?.weeklySummary;
  const isEmpty = overview.period.rideCount === 0 && overview.pmc.length === 0;

  if (isEmpty) {
    return (
      <div className="rounded-3xl border border-slate-200/80 bg-white p-10 text-center shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
          Welcome to VeloLab
        </h1>
        <p className="mx-auto mt-2 max-w-md text-sm text-slate-500 dark:text-slate-400">
          Drop your Biketerra or Suunto <code>.fit</code> files anywhere on this window to get
          started.
        </p>
        <button
          type="button"
          onClick={() => setImportModalOpen(true)}
          className="mt-5 inline-flex items-center gap-2 rounded-xl bg-orange-500 px-5 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-orange-400"
        >
          <Upload className="h-4 w-4" />
          Upload .FIT Files
        </button>
      </div>
    );
  }

  const showFtpBanner =
    impliedProfile?.shouldSuggestCalibration &&
    impliedProfile.impliedFtpWatts != null &&
    (impliedProfile.deltaWatts ?? 0) >= 3 &&
    !impliedAppliedMsg;

  return (
    <div className="space-y-5">
      {/* Compact Breakthrough Banner when a new higher eFTP is observed */}
      {showFtpBanner && impliedProfile.impliedFtpWatts != null && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-xs">
          <div className="flex items-center gap-2.5 text-emerald-950 dark:text-emerald-100">
            <Sparkles className="h-4 w-4 shrink-0 text-emerald-500" />
            <span>
              <strong className="font-bold">
                New Implied eFTP Observed: {Math.round(impliedProfile.impliedFtpWatts)} W
              </strong>{' '}
              (current profile {Math.round(impliedProfile.currentFtpWatts)} W
              {impliedProfile.bestEstimate
                ? ` · from ${impliedProfile.bestEstimate.label} peak ${impliedProfile.bestEstimate.peakWatts} W`
                : ''}
              ). Updating keeps your Zone 2 ceiling and TSS accurate.
            </span>
          </div>
          <button
            type="button"
            disabled={applyingImplied}
            onClick={() => void handleApplyImpliedFtp()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-500 disabled:opacity-50"
          >
            <Zap className="h-3.5 w-3.5" />
            {applyingImplied
              ? 'Applying…'
              : `Apply ${Math.round(impliedProfile.impliedFtpWatts)} W eFTP`}
          </button>
        </div>
      )}

      {impliedAppliedMsg && (
        <div className="flex items-center gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
          <Check className="h-4 w-4" />
          {impliedAppliedMsg}
        </div>
      )}

      {/* BLOCK 1: Morning Readiness (with inline Sync Intervals.icu + Adjust Sleep CPAP) */}
      <ResourcesPanel
        resources={resources}
        lastSyncedAt={wellness?.baseline?.lastSyncedAt}
        onSyncComplete={refreshData}
      />

      {/* BLOCK 2: Today's Plan, 2-Tap Morning Check-In, Soreness Window & 7-Day Rhythm */}
      <NextWorkoutPanel
        recommendation={nextWorkout}
        currentProfile={currentProfile}
        onProfileUpdated={refreshData}
      />

      {/* BLOCK 3: Slim Week Pulse & Quick Weigh-In (with direct links to Trends & Log) */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold tracking-tight text-slate-900 dark:text-white">
              Week Pulse
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Single days are weather; multi-week trends live in{' '}
              <Link to="/analytics" className="font-semibold text-cyan-600 hover:underline dark:text-cyan-400">
                Trends
              </Link>
              .
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/activities"
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-orange-500/40 hover:text-orange-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              Activity Log
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              to="/analytics"
              className="inline-flex items-center gap-1 rounded-xl bg-cyan-600 px-3 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-cyan-500"
            >
              Open Trends
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-200/70 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <Flame className="h-3.5 w-3.5 text-orange-500" />
              7-Day Load
            </div>
            <div className="mt-1 text-xl font-extrabold tabular-nums text-slate-900 dark:text-white">
              {Math.round(acuteLoad?.tss7d ?? weekly?.tss7d ?? 0)} TSS
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {acuteLoad
                ? `vs ~${Math.round(acuteLoad.typicalWeeklyTss)} typical (${acuteLoad.loadRatio7d.toFixed(2)}×)`
                : 'Rides + strength'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/70 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <Activity className="h-3.5 w-3.5 text-cyan-500" />
              Zone 2 Base
            </div>
            <div className="mt-1 text-xl font-extrabold tabular-nums text-slate-900 dark:text-white">
              {(weekly?.z2Hours7d ?? 0).toFixed(1)} hrs
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {weekly?.rideCount7d ?? 0} ride{(weekly?.rideCount7d ?? 0) === 1 ? '' : 's'} last 7d
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/70 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <Dumbbell className="h-3.5 w-3.5 text-pink-500" />
              Strength
            </div>
            <div className="mt-1 text-xl font-extrabold tabular-nums text-slate-900 dark:text-white">
              {weekly?.strengthCount7d ?? 0} session{(weekly?.strengthCount7d ?? 0) === 1 ? '' : 's'}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              Last 7 days logged
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/70 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex items-center justify-between gap-1">
              <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <Scale className="h-3.5 w-3.5 text-emerald-500" />
                Weight
              </span>
              <button
                type="button"
                onClick={() => {
                  setWeighInOpen((v) => !v);
                  setWeighInSavedMsg(null);
                }}
                className="text-[11px] font-bold text-cyan-600 hover:underline dark:text-cyan-400"
              >
                {weighInOpen ? 'Close' : 'Log weigh-in'}
              </button>
            </div>
            <div className="mt-1 text-xl font-extrabold tabular-nums text-slate-900 dark:text-white">
              {goals?.currentWeightKg
                ? `${(Math.round(convertWeight(goals.currentWeightKg, units) * 10) / 10).toFixed(1)} ${weightUnit(units)}`
                : '—'}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {weighInSavedMsg
                ? weighInSavedMsg
                : goals?.currentWPerKg
                  ? `${goals.currentWPerKg.toFixed(2)} W/kg · FTP ${Math.round(currentProfile.ftpWatts)} W`
                  : `FTP ${Math.round(currentProfile.ftpWatts)} W`}
            </div>
          </div>
        </div>

        {/* Inline 1-step Weigh-In Drawer */}
        {weighInOpen && (
          <form
            onSubmit={handleSaveWeighIn}
            className="mt-3 flex flex-wrap items-end gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/[0.06] p-3 text-xs"
          >
            <label className="block">
              <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                Today&apos;s Weight ({weightUnit(units)})
              </span>
              <input
                type="number"
                step="0.1"
                min={30}
                max={400}
                required
                value={weighInInput}
                onChange={(e) => setWeighInInput(e.target.value)}
                className="mt-1 w-28 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-bold tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </label>
            <button
              type="submit"
              disabled={savingWeighIn}
              className="rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-500 disabled:opacity-50"
            >
              {savingWeighIn ? 'Saving…' : 'Save Weigh-In'}
            </button>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Updates W/kg, protein target, and bodyweight strength volume automatically.
            </span>
          </form>
        )}

        {weekly?.priority && (
          <div className="mt-3 rounded-xl border border-slate-200/70 bg-slate-50/70 px-3.5 py-2 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300">
            <strong className="font-bold text-slate-900 dark:text-white">Next priority:</strong>{' '}
            {weekly.priority}
          </div>
        )}
      </section>
    </div>
  );
};
