import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Dumbbell, Scale, Target, TrendingUp } from 'lucide-react';
import {
  convertWeight,
  formatWeight,
  lbToKg,
  weightUnit,
  type GoalsSummary,
  type UnitSystem,
} from '@velolab/shared';
import { api } from '../api';
import { useApp } from '../context/AppContext';
import { ChartInfoButton } from './ChartInfoButton';

interface GoalsPanelProps {
  goals: GoalsSummary | null | undefined;
  units: UnitSystem;
}

export const GoalsPanel: React.FC<GoalsPanelProps> = ({ goals, units }) => {
  const { refreshData } = useApp();
  const [weighInOpen, setWeighInOpen] = useState(false);
  const [weighInDismissed, setWeighInDismissed] = useState(false);
  const [weightDraft, setWeightDraft] = useState('');
  const [savingWeight, setSavingWeight] = useState(false);

  if (!goals) return null;

  const u = weightUnit(units);
  const targetRateLabel = units === 'imperial' ? '~0.5 lb/wk' : '~0.25 kg/wk';
  const maxSafeRateLabel = units === 'imperial' ? '1.1 lb/wk' : '0.5 kg/wk';

  const targetKg = goals.targetWeightKg ?? 77.1; // 170 lb default Lighter goal
  const remainingKg = Math.max(0, Math.round((goals.currentWeightKg - targetKg) * 10) / 10);
  const startKg = goals.earliestWeightKg ?? goals.currentWeightKg;
  const totalSpanKg = Math.max(0.5, startKg - targetKg);
  const progressPct =
    startKg > targetKg
      ? Math.max(0, Math.min(100, Math.round(((startKg - goals.currentWeightKg) / totalSpanKg) * 100)))
      : goals.currentWeightKg <= targetKg
        ? 100
        : 0;

  const handleLogWeight = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(weightDraft);
    if (!Number.isFinite(num) || num <= 0) return;
    const kg = units === 'imperial' ? lbToKg(num) : num;
    setSavingWeight(true);
    try {
      await api.logDailyWeight({ weightKg: Math.round(kg * 10) / 10 });
      setWeighInOpen(false);
      setWeightDraft('');
      refreshData();
    } finally {
      setSavingWeight(false);
    }
  };

  const weeklyRateDisplay =
    goals.weeklyRateKg != null
      ? `${goals.weeklyRateKg > 0 ? '+' : ''}${
          Math.round(convertWeight(goals.weeklyRateKg, units) * 100) / 100
        } ${u}/wk`
      : null;

  const rateBadge =
    goals.weightRateStatus === 'too_fast'
      ? {
          text: 'Too Fast · Muscle-Loss Risk',
          className: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
        }
      : goals.weightRateStatus === 'on_target'
        ? {
            text: 'Sustainable Pace',
            className: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
          }
        : goals.weightRateStatus === 'gaining'
          ? {
              text: 'Trending Up',
              className: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
            }
          : {
              text: goals.weightRateStatus === 'stable' ? 'Holding Steady' : 'Building Baseline',
              className: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300',
            };

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
              <Target className="h-3 w-3" />
              Goals · Stronger · Fitter · Lighter
            </span>
            <ChartInfoButton
              title="Stronger · Fitter · Lighter Goals"
              whatItShows="Tracks sustainable fat loss alongside lean-muscle protection (daily protein target ~1.6 g/kg), cycling power-to-weight (W/kg decomposed into watts gained vs. weight lost), and clean top-set strength progression."
              howToRead="For Masters athletes, losing faster than 0.5 kg/wk (1.1 lb/wk) risks losing muscle and cycling power. Pair a modest deficit with ~1.6 g/kg protein and 2×/wk strength work."
              target={`Aim for ${targetRateLabel} weight trend (never faster than ${maxSafeRateLabel}), steady or rising W/kg, and progressive top sets at 6–10 controlled reps.`}
            />
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Evidence-based longevity targets — protect lean muscle while building aerobic W/kg
          </p>
        </div>
        {goals.flaggedStrengthSetCount > 0 && (
          <Link
            to="/cross-training"
            className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-[11px] font-bold text-amber-700 transition hover:bg-amber-500/20 dark:text-amber-300"
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            {goals.flaggedStrengthSetCount} flagged strength set
            {goals.flaggedStrengthSetCount === 1 ? '' : 's'} excluded · Review
          </Link>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* 1) Lighter + Protein Guardrail */}
        <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              <Scale className="h-4 w-4" />
              Lighter &amp; Lean Mass
            </div>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${rateBadge.className}`}>
              {rateBadge.text}
            </span>
          </div>
          <div className="mt-2.5 flex items-baseline justify-between gap-2 tabular-nums">
            <div>
              <div className="text-[10px] font-semibold uppercase text-slate-400">Current Weight</div>
              <div className="text-xl font-extrabold text-slate-900 dark:text-white">
                {formatWeight(goals.currentWeightKg, units)}
              </div>
            </div>
            <div className="text-right">
              <div className="text-[10px] font-semibold uppercase text-slate-400">
                Daily Protein (1.6 g/kg)
              </div>
              <div className="text-base font-extrabold text-emerald-600 dark:text-emerald-400">
                ~{goals.dailyProteinTargetGrams} g/day
              </div>
            </div>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
            {weeklyRateDisplay ? (
              <>
                Trend: <strong className="tabular-nums">{weeklyRateDisplay}</strong> (target{' '}
                {targetRateLabel}; guardrail &le; {maxSafeRateLabel} to protect muscle).
              </>
            ) : (
              <>
                No trend yet — log weekly weigh-ins to track pace (target{' '}
                <strong className="font-semibold">{targetRateLabel}</strong>, guardrail &le;{' '}
                {maxSafeRateLabel}).
              </>
            )}
          </p>

          {/* Lighter Goal Progress (e.g. 184 -> 170 lb) + Gentle Weekly Weigh-In */}
          <div className="mt-2.5 rounded-lg border border-slate-200/80 bg-white/80 p-2.5 text-[11px] dark:border-slate-800 dark:bg-slate-900/70">
            <div className="flex items-center justify-between gap-2 tabular-nums">
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                Goal: {formatWeight(goals.currentWeightKg, units)} → {formatWeight(targetKg, units)}
              </span>
              <span className="font-bold text-emerald-600 dark:text-emerald-400">
                {remainingKg > 0
                  ? `${Math.round(convertWeight(remainingKg, units) * 10) / 10} ${u} to go`
                  : 'At goal'}
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all"
                style={{ width: `${Math.max(4, progressPct)}%` }}
              />
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10px] text-slate-400">
                {goals.lastWeighInDate
                  ? `Last weigh-in: ${goals.lastWeighInDate}`
                  : 'No scale weigh-in yet'}
              </span>
              {!weighInOpen && (
                <button
                  type="button"
                  onClick={() => {
                    setWeightDraft(convertWeight(goals.currentWeightKg, units).toFixed(1));
                    setWeighInOpen(true);
                  }}
                  className="text-[10px] font-bold text-cyan-600 hover:underline dark:text-cyan-400"
                >
                  {goals.weighInDue && !weighInDismissed ? 'Weekly weigh-in →' : '+ Log weigh-in'}
                </button>
              )}
            </div>
            {goals.weighInDue && !weighInDismissed && !weighInOpen && (
              <div className="mt-1.5 flex items-center justify-between gap-2 rounded-md bg-cyan-500/[0.08] px-2 py-1 text-[10px] text-cyan-800 dark:text-cyan-200">
                <span>Gentle weekly check-in — log today&apos;s weight (feeds W/kg &amp; BW lifts).</span>
                <button
                  type="button"
                  onClick={() => setWeighInDismissed(true)}
                  className="shrink-0 font-bold opacity-70 hover:opacity-100"
                >
                  Later
                </button>
              </div>
            )}
            {weighInOpen && (
              <form onSubmit={handleLogWeight} className="mt-2 flex items-center gap-1.5">
                <input
                  type="number"
                  step="0.1"
                  min={units === 'imperial' ? 75 : 35}
                  max={units === 'imperial' ? 500 : 250}
                  value={weightDraft}
                  onChange={(e) => setWeightDraft(e.target.value)}
                  className="w-20 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-bold tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
                <span className="text-[10px] text-slate-400">{u}</span>
                <button
                  type="submit"
                  disabled={savingWeight}
                  className="rounded-md bg-emerald-600 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                  {savingWeight ? 'Saving…' : 'Save'}
                </button>
                <button
                  type="button"
                  onClick={() => setWeighInOpen(false)}
                  className="text-[10px] font-semibold text-slate-400 hover:text-slate-600"
                >
                  Cancel
                </button>
              </form>
            )}
          </div>
        </div>

        {/* 2) Fitter: W/kg Decomposition */}
        <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-cyan-600 dark:text-cyan-400">
              <TrendingUp className="h-4 w-4" />
              Fitter · Power-to-Weight
            </div>
            <span className="rounded-full bg-cyan-500/15 px-2 py-0.5 text-[10px] font-bold text-cyan-700 dark:text-cyan-300">
              Headline Metric
            </span>
          </div>
          <div className="mt-2.5 flex items-baseline justify-between gap-2 tabular-nums">
            <div>
              <div className="text-[10px] font-semibold uppercase text-slate-400">Current FTP W/kg</div>
              <div className="text-xl font-extrabold text-slate-900 dark:text-white">
                {goals.currentWPerKg.toFixed(2)}{' '}
                <span className="text-xs font-semibold text-slate-500">W/kg</span>
              </div>
            </div>
            {goals.earliestWPerKg != null && (
              <div className="text-right">
                <div className="text-[10px] font-semibold uppercase text-slate-400">Start</div>
                <div className="text-sm font-bold text-slate-600 dark:text-slate-300">
                  {goals.earliestWPerKg.toFixed(2)} W/kg
                </div>
              </div>
            )}
          </div>
          {goals.wPerKgFromWatts != null && goals.wPerKgFromWeight != null ? (
            <div className="mt-2 grid grid-cols-2 gap-2 text-[11px] tabular-nums">
              <div className="rounded-lg bg-white/80 px-2.5 py-1.5 dark:bg-slate-900/70">
                <span className="block text-[10px] text-slate-400">From Watts</span>
                <strong className="font-bold text-slate-900 dark:text-white">
                  {goals.wPerKgFromWatts >= 0 ? '+' : ''}
                  {goals.wPerKgFromWatts.toFixed(2)} W/kg
                </strong>
              </div>
              <div className="rounded-lg bg-white/80 px-2.5 py-1.5 dark:bg-slate-900/70">
                <span className="block text-[10px] text-slate-400">From Weight</span>
                <strong className="font-bold text-slate-900 dark:text-white">
                  {goals.wPerKgFromWeight >= 0 ? '+' : ''}
                  {goals.wPerKgFromWeight.toFixed(2)} W/kg
                </strong>
              </div>
            </div>
          ) : (
            <p className="mt-2 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
              As you log weight or FTP snapshots over time, VeloLab splits W/kg gains into{' '}
              <strong className="font-semibold">watts gained</strong> vs.{' '}
              <strong className="font-semibold">weight lost</strong>.
            </p>
          )}
        </div>

        {/* 3) Stronger: Top Lifts */}
        <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-pink-600 dark:text-pink-400">
              <Dumbbell className="h-4 w-4" />
              Stronger · Top Lifts
            </div>
            <Link
              to="/cross-training"
              className="text-[11px] font-semibold text-pink-600 hover:underline dark:text-pink-400"
            >
              All Lifts →
            </Link>
          </div>
          {goals.topLifts.length === 0 ? (
            <p className="mt-2.5 text-xs text-slate-500 dark:text-slate-400">
              Log exercises in the Cross-Training tab to track top-set strength benchmarks beside cycling.
            </p>
          ) : (
            <div className="mt-2 space-y-1.5 tabular-nums">
              {goals.topLifts.map((lift) => {
                const wt =
                  lift.latestWeightKg != null && lift.latestWeightKg > 0
                    ? `${Math.round(convertWeight(lift.latestWeightKg, units) * 10) / 10} ${u} × ${lift.latestReps}`
                    : `BW × ${lift.latestReps}`;
                return (
                  <div
                    key={lift.name}
                    className="flex items-center justify-between gap-2 rounded-lg bg-white/80 px-2.5 py-1.5 text-xs dark:bg-slate-900/70"
                  >
                    <span className="truncate font-semibold text-slate-800 dark:text-slate-200">
                      {lift.name}
                    </span>
                    <span className="shrink-0 font-bold text-slate-900 dark:text-white">{wt}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
