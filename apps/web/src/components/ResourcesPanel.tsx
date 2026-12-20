import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BatteryCharging,
  Check,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import type {
  MorningResourcesSummary,
  ResourcesBand,
  SleepOverrideSource,
} from '@velolab/shared';
import { api } from '../api';
import { RadialGauge } from './RadialGauge';

function formatSyncStamp(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

const BAND_STYLES: Record<
  ResourcesBand,
  { text: string; bg: string; bar: string; ring: string }
> = {
  high: {
    text: 'text-emerald-600 dark:text-emerald-400',
    bg: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
    bar: '#10b981',
    ring: 'border-emerald-500/30',
  },
  good: {
    text: 'text-cyan-600 dark:text-cyan-400',
    bg: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300',
    bar: '#06b6d4',
    ring: 'border-cyan-500/30',
  },
  moderate: {
    text: 'text-amber-600 dark:text-amber-400',
    bg: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
    bar: '#f59e0b',
    ring: 'border-amber-500/30',
  },
  low: {
    text: 'text-orange-600 dark:text-orange-400',
    bg: 'bg-orange-500/15 text-orange-700 dark:text-orange-300',
    bar: '#f97316',
    ring: 'border-orange-500/35',
  },
  very_low: {
    text: 'text-red-600 dark:text-red-400',
    bg: 'bg-red-500/15 text-red-700 dark:text-red-300',
    bar: '#ef4444',
    ring: 'border-red-500/40',
  },
};

function barColor(score: number | null): string {
  if (score == null) return '#94a3b8';
  if (score >= 80) return '#10b981';
  if (score >= 60) return '#06b6d4';
  if (score >= 40) return '#f59e0b';
  return '#ef4444';
}

export const ResourcesPanel: React.FC<{
  resources?: MorningResourcesSummary | null;
  lastSyncedAt?: string | null;
  onSyncComplete?: () => void;
  chartSelected?: boolean;
  onToggleChartSelect?: () => void;
}> = ({ resources, lastSyncedAt, onSyncComplete, chartSelected, onToggleChartSelect }) => {
  const [syncing, setSyncing] = useState(false);
  const [syncErr, setSyncErr] = useState<string | null>(null);
  const [sleepEditOpen, setSleepEditOpen] = useState(false);
  const [sleepDate, setSleepDate] = useState('');
  const [sleepHrs, setSleepHrs] = useState('8');
  const [sleepMins, setSleepMins] = useState('15');
  const [sleepSrc, setSleepSrc] = useState<SleepOverrideSource>('cpap');
  const [sleepReason, setSleepReason] = useState('');
  const [savingSleep, setSavingSleep] = useState(false);

  if (!resources) return null;

  const openSleepEditor = () => {
    const baseHrs = resources.sleepOverride?.effectiveHours ?? 8.0;
    const h = Math.floor(baseHrs);
    const m = Math.round((baseHrs - h) * 60);
    setSleepDate(resources.date);
    setSleepHrs(String(h));
    setSleepMins(String(m));
    setSleepSrc(resources.sleepOverride?.source ?? 'cpap');
    setSleepReason(resources.sleepOverride?.reason ?? 'Split night — CPAP mask-on time');
    setSleepEditOpen((prev) => !prev);
  };

  const handleSaveSleepOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSleep(true);
    setSyncErr(null);
    try {
      await api.setSleepOverride({
        date: sleepDate || resources.date,
        hours: Number(sleepHrs) || 0,
        minutes: Number(sleepMins) || 0,
        source: sleepSrc,
        reason: sleepReason.trim() || null,
      });
      setSleepEditOpen(false);
      onSyncComplete?.();
    } catch (err) {
      setSyncErr(err instanceof Error ? err.message : 'Failed to save sleep override');
    } finally {
      setSavingSleep(false);
    }
  };

  const handleClearSleepOverride = async () => {
    setSavingSleep(true);
    try {
      await api.setSleepOverride({ date: sleepDate || resources.date, clear: true });
      setSleepEditOpen(false);
      onSyncComplete?.();
    } finally {
      setSavingSleep(false);
    }
  };

  const syncClock = formatSyncStamp(lastSyncedAt);

  const handleSync = async () => {
    setSyncing(true);
    setSyncErr(null);
    try {
      await api.syncIntervalsWellness();
      onSyncComplete?.();
    } catch (err) {
      setSyncErr(err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setSyncing(false);
    }
  };

  const style = BAND_STYLES[resources.band];
  const hist = resources.history28d;
  const validPts = hist.filter((h) => h.score != null);

  // Build 28-day SVG sparkline with hard-session markers
  const w = 180;
  const h = 38;
  const padY = 5;
  const n = hist.length;
  const toX = (i: number) => (n > 1 ? (i / (n - 1)) * w : w / 2);
  const toY = (v: number) => h - padY - (Math.max(0, Math.min(100, v)) / 100) * (h - padY * 2);

  let sparkPath = '';
  let lastValid = false;
  for (let i = 0; i < n; i++) {
    const s = hist[i].score;
    if (s == null) {
      lastValid = false;
      continue;
    }
    sparkPath += `${lastValid ? 'L' : 'M'}${toX(i).toFixed(1)},${toY(s).toFixed(1)}`;
    lastValid = true;
  }

  return (
    <div
      className={`rounded-2xl border bg-white p-4 shadow-xs dark:bg-slate-900/85 ${
        chartSelected ? 'border-cyan-500/70 ring-2 ring-cyan-500/20' : style.ring
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        {/* Left: Headline Score + Band + Trend + Caps/Jeopardy */}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {onToggleChartSelect && (
              <button
                type="button"
                onClick={onToggleChartSelect}
                aria-pressed={Boolean(chartSelected)}
                title={chartSelected ? 'Remove Morning Resources from Custom Chart' : 'Select Morning Resources for Custom Chart'}
                className={`flex h-5 w-5 items-center justify-center rounded-md border transition ${
                  chartSelected
                    ? 'border-cyan-500 bg-cyan-500 text-white'
                    : 'border-slate-300 bg-slate-50 text-transparent hover:border-cyan-400 dark:border-slate-700 dark:bg-slate-950'
                }`}
              >
                <Check className="h-3 w-3 stroke-[3]" />
              </button>
            )}
            <Link
              to="/help#resources"
              className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-slate-600 transition hover:text-cyan-600 dark:text-slate-300 dark:hover:text-cyan-400"
              title="Open Morning Resources in Metric Glossary"
            >
              <BatteryCharging className="h-4 w-4 text-emerald-500" />
              Morning Resources
            </Link>
            <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${style.bg}`}>
              {resources.bandLabel}
            </span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {resources.confidence === 'full'
                ? 'Full confidence'
                : resources.confidence === 'calibrating'
                  ? 'Calibrating (<14d baseline)'
                  : `Partial · missing ${resources.missingInputs.join(', ')}`}
            </span>
            <span className="text-[11px] text-slate-400">
              {resources.date} ({resources.timezone})
              {syncClock ? ` · Synced ${syncClock}` : ''}
            </span>
            <button
              type="button"
              onClick={handleSync}
              disabled={syncing}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-600 transition hover:border-cyan-500/50 hover:text-cyan-600 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:text-cyan-400"
              title="Sync latest sleep, HRV, and RHR from Intervals.icu"
            >
              <RefreshCw className={`h-3 w-3 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? 'Syncing…' : 'Sync'}
            </button>
          </div>
          {syncErr && (
            <div className="mt-1 text-[11px] font-medium text-amber-600 dark:text-amber-400">
              Sync note: {syncErr}
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-4">
            <RadialGauge
              pct={resources.score}
              color={style.bar}
              size={84}
              strokeWidth={7.5}
              centerLabel={String(resources.score)}
              centerSublabel="/100"
              ariaLabel={`Morning Resources ${resources.score} out of 100 (${resources.bandLabel})`}
            />

            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                {resources.trendDelta7d != null && (
                  <span
                    className={`inline-flex items-center gap-0.5 rounded-lg px-2 py-0.5 text-xs font-bold tabular-nums ${
                      resources.trendDelta7d >= 3
                        ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                        : resources.trendDelta7d <= -3
                          ? 'bg-amber-500/12 text-amber-600 dark:text-amber-400'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {resources.trendDelta7d >= 3 ? (
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    ) : resources.trendDelta7d <= -3 ? (
                      <ArrowDownRight className="h-3.5 w-3.5" />
                    ) : (
                      <ArrowRight className="h-3.5 w-3.5" />
                    )}
                    {resources.trendDelta7d > 0 ? '+' : ''}
                    {resources.trendDelta7d} vs 7d avg ({resources.avg7d})
                  </span>
                )}
              </div>

              {resources.projection && (
                <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {resources.projection.summaryLabel}
                </div>
              )}
            </div>
          </div>

          {/* Caps & Jeopardy Flags — always shown in plain language right beside the score */}
          {(resources.capsApplied.length > 0 || resources.jeopardyFlags.length > 0) && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {resources.capsApplied.map((cap, i) => (
                <span
                  key={`cap-${i}`}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-800 dark:text-amber-200"
                >
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                  {cap.reason}
                </span>
              ))}
              {resources.jeopardyFlags
                .filter((f) => !resources.capsApplied.some((c) => c.reason.includes(f)))
                .map((flag, i) => (
                  <span
                    key={`jeop-${i}`}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-500/35 bg-red-500/10 px-2.5 py-1 text-[11px] font-semibold text-red-700 dark:text-red-300"
                  >
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-500" />
                    {flag}
                  </span>
                ))}
            </div>
          )}

          {resources.projection?.lowTomorrowWarning && (
            <div className="mt-2 text-xs font-medium text-amber-700 dark:text-amber-300">
              ⚠ {resources.projection.lowTomorrowWarning}
            </div>
          )}
        </div>

        {/* Right: 28-Day Sparkline with Hard-Session Markers */}
        {validPts.length >= 2 && (
          <div className="shrink-0 rounded-xl border border-slate-200/70 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/50">
            <div className="mb-1 flex items-center justify-between text-[10px] font-semibold text-slate-500 dark:text-slate-400">
              <span>28-Day Resources</span>
              <span className="inline-flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full bg-orange-500" />
                Hard day
              </span>
            </div>
            <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="overflow-visible">
              {/* 65 Good threshold reference line */}
              <line
                x1={0}
                y1={toY(65)}
                x2={w}
                y2={toY(65)}
                stroke="#94a3b8"
                strokeOpacity={0.3}
                strokeDasharray="2 2"
                strokeWidth={1}
              />
              <path
                d={sparkPath}
                fill="none"
                stroke={style.bar}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {hist.map((pt, i) =>
                pt.isHardDay && pt.score != null ? (
                  <circle
                    key={pt.date}
                    cx={toX(i)}
                    cy={toY(pt.score)}
                    r={2.7}
                    fill="#f97316"
                    stroke="#ffffff"
                    strokeWidth={0.8}
                  >
                    <title>{`${pt.date}: ${pt.score} (Hard session)`}</title>
                  </circle>
                ) : null
              )}
            </svg>
          </div>
        )}
      </div>

      {/* Four Always-Visible Component Bars */}
      <div className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-200/70 pt-3.5 sm:grid-cols-2 lg:grid-cols-4 dark:border-slate-800">
        {resources.components.map((comp) => {
          const glossarySlug = comp.key === 'load' ? 'recent_load' : comp.key;
          return (
          <div key={comp.key} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <Link
                to={`/help#${glossarySlug}`}
                className="font-bold text-slate-800 transition hover:text-cyan-600 dark:text-slate-100 dark:hover:text-cyan-400"
                title={`Open ${comp.label} in Metric Glossary`}
              >
                {comp.label}{' '}
                <span className="font-normal text-slate-400">
                  ({Math.round(comp.weight * 100)}%)
                </span>
              </Link>
              <span className="font-extrabold tabular-nums text-slate-900 dark:text-white">
                {comp.score != null ? comp.score : '—'}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${comp.score ?? 0}%`,
                  backgroundColor: barColor(comp.score),
                }}
              />
            </div>
            <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              <strong className="text-slate-700 dark:text-slate-200">{comp.valueLabel}</strong> ·{' '}
              {comp.context}
            </div>
            {comp.provenance && (
              <div className="flex items-center justify-between gap-1 text-[10px] text-slate-400 dark:text-slate-500">
                <span className="truncate">{comp.provenance}</span>
                {comp.key === 'sleep' && (
                  <button
                    type="button"
                    onClick={openSleepEditor}
                    className="shrink-0 font-bold text-cyan-600 hover:underline dark:text-cyan-400"
                    title="Enter CPAP mask-on time or manual sleep override (original watch value is preserved)"
                  >
                    {resources.sleepOverride ? 'Edit CPAP' : 'Fix / CPAP'}
                  </button>
                )}
              </div>
            )}
            {comp.flag && (
              <div className="text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                {comp.flag}
              </div>
            )}
          </div>
          );
        })}
      </div>

      {/* 1-Step CPAP / Manual Sleep Override Drawer (non-destructive — watch value preserved) */}
      {sleepEditOpen && (
        <form
          onSubmit={handleSaveSleepOverride}
          className="mt-3 flex flex-wrap items-end gap-2.5 rounded-xl border border-indigo-500/35 bg-indigo-500/[0.06] p-3 text-xs"
        >
          <div className="w-full text-[11px] font-semibold text-indigo-900 dark:text-indigo-200">
            Non-destructive Sleep Override — original watch value is preserved and never overwritten.
          </div>
          <label className="flex flex-col gap-0.5 text-[10px] font-bold uppercase text-slate-500">
            Wake Date
            <input
              type="date"
              value={sleepDate}
              onChange={(e) => setSleepDate(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </label>
          <label className="flex flex-col gap-0.5 text-[10px] font-bold uppercase text-slate-500">
            Source
            <select
              value={sleepSrc}
              onChange={(e) => setSleepSrc(e.target.value as SleepOverrideSource)}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            >
              <option value="cpap">CPAP mask-on</option>
              <option value="manual">Manual</option>
            </select>
          </label>
          <label className="flex flex-col gap-0.5 text-[10px] font-bold uppercase text-slate-500">
            Hours
            <input
              type="number"
              min={1}
              max={16}
              value={sleepHrs}
              onChange={(e) => setSleepHrs(e.target.value)}
              className="w-14 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </label>
          <label className="flex flex-col gap-0.5 text-[10px] font-bold uppercase text-slate-500">
            Min
            <input
              type="number"
              min={0}
              max={59}
              value={sleepMins}
              onChange={(e) => setSleepMins(e.target.value)}
              className="w-14 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </label>
          <label className="flex min-w-[180px] flex-1 flex-col gap-0.5 text-[10px] font-bold uppercase text-slate-500">
            Reason
            <input
              type="text"
              value={sleepReason}
              onChange={(e) => setSleepReason(e.target.value)}
              placeholder="e.g. Split night — CPAP 8h19"
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </label>
          <div className="flex items-center gap-1.5">
            <button
              type="submit"
              disabled={savingSleep}
              className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-indigo-500 disabled:opacity-50"
            >
              {savingSleep ? 'Saving…' : 'Apply'}
            </button>
            {resources.sleepOverride && (
              <button
                type="button"
                disabled={savingSleep}
                onClick={handleClearSleepOverride}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:text-red-600 dark:border-slate-700 dark:text-slate-300"
              >
                Restore Watch
              </button>
            )}
            <button
              type="button"
              onClick={() => setSleepEditOpen(false)}
              className="rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400"
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
