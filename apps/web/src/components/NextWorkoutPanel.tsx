import React, { useEffect, useState } from 'react';
import {
  Bike,
  CalendarDays,
  Check,
  Compass,
  Dumbbell,
  Heart,
  ShieldAlert,
  Timer,
  X,
  Zap,
} from 'lucide-react';
import type {
  MorningLegsFeel,
  MorningOverallFeel,
  NextSessionPrescription,
  NextWorkoutRecommendation,
  ProfileSnapshot,
  WeeklyPlanDay,
} from '@velolab/shared';
import { api } from '../api';
import { ChartInfoButton } from './ChartInfoButton';

interface NextWorkoutPanelProps {
  recommendation: NextWorkoutRecommendation | null | undefined;
  currentProfile?: ProfileSnapshot | null;
  onProfileUpdated?: () => void;
}

const ROLE_DOT_COLOR: Record<WeeklyPlanDay['role'], string> = {
  quality: '#f59e0b',
  z2: '#3b82f6',
  legs: '#ec4899',
  rest: '#94a3b8',
  easy_hike: '#14b8a6',
};

const INTENSITY_BADGE: Record<
  NextSessionPrescription['intensityTag'],
  { label: string; className: string }
> = {
  rest: {
    label: 'Rest Day',
    className: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
  },
  recovery: {
    label: 'Zone 1 Recovery',
    className: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  },
  endurance: {
    label: 'Zone 2 Base',
    className: 'bg-blue-500/15 text-blue-700 dark:text-blue-300',
  },
  tempo: {
    label: 'Tempo / Sweet Spot',
    className: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  },
  intensity: {
    label: 'VO2 / Intensity',
    className: 'bg-orange-500/15 text-orange-700 dark:text-orange-300',
  },
  strength: {
    label: 'Strength Focus',
    className: 'bg-pink-500/15 text-pink-700 dark:text-pink-300',
  },
  mobility: {
    label: 'Mobility / Hike',
    className: 'bg-teal-500/15 text-teal-700 dark:text-teal-300',
  },
};

const PrescriptionCard: React.FC<{ session: NextSessionPrescription }> = ({ session }) => {
  const isCycling = session.category === 'cycling';
  const badge = INTENSITY_BADGE[session.intensityTag];

  return (
    <div className="flex flex-col rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className={`flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider ${
            isCycling
              ? 'text-cyan-600 dark:text-cyan-400'
              : 'text-pink-600 dark:text-pink-400'
          }`}
        >
          {isCycling ? <Bike className="h-4 w-4" /> : <Dumbbell className="h-4 w-4" />}
          {isCycling ? 'Next Cycling Session' : 'Next Strength / Cross-Training'}
        </div>
        <div className="flex items-center gap-1.5">
          {session.doseScaleLabel && (
            <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              {session.doseScaleLabel}
            </span>
          )}
          <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${badge.className}`}>
            {badge.label}
          </span>
        </div>
      </div>

      <h3 className="mt-2 text-sm font-bold text-slate-900 dark:text-white">{session.title}</h3>
      <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
        {session.summary}
      </p>

      {/* Target chips */}
      <div className="mt-3 flex flex-wrap gap-2 text-[11px] font-semibold">
        <span className="inline-flex items-center gap-1 rounded-lg border border-slate-200/80 bg-white px-2.5 py-1 text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200">
          <Timer className="h-3.5 w-3.5 text-slate-400" />
          {session.durationLabel}
        </span>
        {session.targetPowerLabel && (
          <span className="inline-flex items-center gap-1 rounded-lg border border-orange-500/25 bg-orange-500/10 px-2.5 py-1 text-orange-700 dark:text-orange-300">
            <Zap className="h-3.5 w-3.5" />
            {session.targetPowerLabel}
          </span>
        )}
        {session.targetHrLabel && (
          <span className="inline-flex items-center gap-1 rounded-lg border border-rose-500/25 bg-rose-500/10 px-2.5 py-1 text-rose-700 dark:text-rose-300">
            <Heart className="h-3.5 w-3.5" />
            {session.targetHrLabel}
          </span>
        )}
      </div>

      {/* Focus tags */}
      {session.focusAreas.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {session.focusAreas.map((tag) => (
            <span
              key={tag}
              className="rounded-md bg-slate-200/70 px-2 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              {tag}
            </span>
          ))}
        </div>
      )}

      {/* Purpose & Failure Mode */}
      {(session.purpose || session.failureMode) && (
        <div className="mt-2.5 space-y-1 text-[11px] leading-relaxed">
          {session.purpose && (
            <p className="text-slate-700 dark:text-slate-200">
              <strong className="font-semibold text-slate-900 dark:text-white">Purpose:</strong>{' '}
              {session.purpose}
            </p>
          )}
          {session.failureMode && (
            <p className="text-slate-600 dark:text-slate-300">
              <strong className="font-semibold text-amber-700 dark:text-amber-400">Avoid:</strong>{' '}
              {session.failureMode}
            </p>
          )}
        </div>
      )}

      {/* Why bullets */}
      {session.reasons.length > 0 && (
        <ul className="mt-3 space-y-1 border-t border-slate-200/80 pt-2.5 text-[11px] leading-relaxed text-slate-600 dark:border-slate-800 dark:text-slate-300">
          {session.reasons.map((r, i) => (
            <li key={i} className="flex gap-1.5">
              <span className="mt-0.5 text-slate-400">•</span>
              <span>{r}</span>
            </li>
          ))}
        </ul>
      )}

      {/* Safety / Cooling Guardrail */}
      {session.safetyNote && (
        <div className="mt-2.5 flex items-start gap-1.5 rounded-lg border border-amber-500/25 bg-amber-500/[0.07] px-2.5 py-1.5 text-[11px] leading-relaxed text-amber-900 dark:text-amber-200">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
          <span>{session.safetyNote}</span>
        </div>
      )}

      {/* Feel check */}
      <p className="mt-2.5 rounded-lg bg-white/80 px-2.5 py-1.5 text-[11px] leading-relaxed text-slate-700 dark:bg-slate-900/80 dark:text-slate-300">
        <strong className="font-semibold text-slate-900 dark:text-white">Feel Check:</strong>{' '}
        {session.feelCheck}
      </p>
    </div>
  );
};

export const NextWorkoutPanel: React.FC<NextWorkoutPanelProps> = ({
  recommendation,
  currentProfile,
  onProfileUpdated,
}) => {
  const [planMode, setPlanMode] = useState<'separate' | 'stacked'>(
    recommendation?.weeklyPlan?.preferredPattern ?? currentProfile?.schedulePattern ?? 'separate'
  );
  const [dismissedLt1, setDismissedLt1] = useState(false);
  const [lt1HrInput, setLt1HrInput] = useState('125');
  const [lt1PowerInput, setLt1PowerInput] = useState('118');
  const [savingLt1, setSavingLt1] = useState(false);
  const [savingFeel, setSavingFeel] = useState(false);

  const handleSetMorningFeel = async (nextFeel: MorningLegsFeel) => {
    const currentFeel = recommendation?.twoOfThree?.morningFeel ?? null;
    const target: MorningLegsFeel | null = currentFeel === nextFeel ? null : nextFeel;
    setSavingFeel(true);
    try {
      await api.setMorningFeel(target, recommendation?.asOfDate, undefined);
      onProfileUpdated?.();
    } finally {
      setSavingFeel(false);
    }
  };

  const handleSetMorningOverall = async (nextOverall: MorningOverallFeel) => {
    const currentOverall = recommendation?.twoOfThree?.morningOverall ?? null;
    const target: MorningOverallFeel | null = currentOverall === nextOverall ? null : nextOverall;
    setSavingFeel(true);
    try {
      await api.setMorningFeel(undefined, recommendation?.asOfDate, target);
      onProfileUpdated?.();
    } finally {
      setSavingFeel(false);
    }
  };

  useEffect(() => {
    const pref = recommendation?.weeklyPlan?.preferredPattern ?? currentProfile?.schedulePattern;
    if (pref === 'separate' || pref === 'stacked') {
      setPlanMode(pref);
    }
  }, [recommendation?.weeklyPlan?.preferredPattern, currentProfile?.schedulePattern]);

  const handleSelectPlanMode = async (nextMode: 'separate' | 'stacked') => {
    setPlanMode(nextMode);
    if (!currentProfile) return;
    try {
      await api.saveProfile({
        effectiveDate: currentProfile.effectiveDate,
        ftpWatts: currentProfile.ftpWatts,
        weightKg: currentProfile.weightKg,
        maxHr: currentProfile.maxHr,
        restingHr: currentProfile.restingHr,
        lthr: currentProfile.lthr,
        birthYear: currentProfile.birthYear,
        sex: currentProfile.sex,
        lt1PowerWatts: currentProfile.lt1PowerWatts ?? null,
        lt1HrBpm: currentProfile.lt1HrBpm ?? null,
        ftpSource: currentProfile.ftpSource ?? 'estimated',
        lthrSource: currentProfile.lthrSource ?? 'estimated',
        gradualIntensityGuard: currentProfile.gradualIntensityGuard ?? false,
        medicalContextNote: currentProfile.medicalContextNote ?? null,
        typicalWeeklyTss: currentProfile.typicalWeeklyTss ?? null,
        priorBlockState: currentProfile.priorBlockState ?? 'normal',
        sleepNeedHours: currentProfile.sleepNeedHours ?? 7.5,
        strideLengthM: currentProfile.strideLengthM ?? 0.75,
        timezone: currentProfile.timezone ?? 'America/New_York',
        schedulePattern: nextMode,
        powerZones: currentProfile.powerZones,
        hrZones: currentProfile.hrZones,
        notes: currentProfile.notes,
        recalculate: false,
      });
      onProfileUpdated?.();
    } catch {
      // keep optimistic UI state
    }
  };

  if (!recommendation) return null;

  const handleSaveLt1 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentProfile) return;
    const hrVal = Math.round(Number(lt1HrInput));
    const pVal = Math.round(Number(lt1PowerInput));
    if (!Number.isFinite(hrVal) || hrVal < 80 || hrVal > 190) return;
    setSavingLt1(true);
    try {
      await api.saveProfile({
        effectiveDate: currentProfile.effectiveDate,
        ftpWatts: currentProfile.ftpWatts,
        weightKg: currentProfile.weightKg,
        maxHr: currentProfile.maxHr,
        restingHr: currentProfile.restingHr,
        lthr: currentProfile.lthr,
        birthYear: currentProfile.birthYear,
        sex: currentProfile.sex,
        lt1PowerWatts: Number.isFinite(pVal) && pVal >= 50 ? pVal : null,
        lt1HrBpm: hrVal,
        ftpSource: currentProfile.ftpSource ?? 'estimated',
        lthrSource: currentProfile.lthrSource ?? 'estimated',
        gradualIntensityGuard: currentProfile.gradualIntensityGuard ?? false,
        medicalContextNote: currentProfile.medicalContextNote ?? null,
        powerZones: currentProfile.powerZones,
        hrZones: currentProfile.hrZones,
        notes: currentProfile.notes,
        recalculate: false,
      });
      setDismissedLt1(true);
      onProfileUpdated?.();
    } finally {
      setSavingLt1(false);
    }
  };

  const activePlanDays =
    planMode === 'stacked' && recommendation.weeklyPlan?.stackedDays
      ? recommendation.weeklyPlan.stackedDays
      : recommendation.weeklyPlan?.days ?? [];

  const readinessPillClass =
    recommendation.readinessTone === 'positive'
      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
      : recommendation.readinessTone === 'caution'
        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
        : 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300';

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-cyan-500/12 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-cyan-600 dark:text-cyan-400">
              <Compass className="h-3 w-3" />
              Today&apos;s Plan
            </span>
            <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${readinessPillClass}`}>
              {recommendation.readinessLabel}
            </span>
            {recommendation.pmcCalibrating && (
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                PMC Calibrating
                {recommendation.weeksToCalibratePmc
                  ? ` (~${recommendation.weeksToCalibratePmc} wk${recommendation.weeksToCalibratePmc === 1 ? '' : 's'} left)`
                  : ''}{' '}
                · Guided by HRV &amp; Spacing
              </span>
            )}
            {recommendation.weeklyPlan?.isDeloadWeek ? (
              <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                Deload Week (~50% TSS)
              </span>
            ) : (
              recommendation.weeklyPlan && (
                <span
                  className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                  title="Masters 60+ intensity spacing is 10 days between hard/quality sessions"
                >
                  {recommendation.weeklyPlan.nextIntensityWindowDays === 0
                    ? '10d Masters Intensity Window: Ready'
                    : `Next Quality in ${recommendation.weeklyPlan.nextIntensityWindowDays}d · 10d Masters spacing${
                        recommendation.weeklyPlan.daysSinceLastIntensity != null
                          ? ` (last hard ${recommendation.weeklyPlan.daysSinceLastIntensity}d ago)`
                          : ''
                      }`}
                </span>
              )
            )}
            <ChartInfoButton
              title="Recommended Next Session & Weekly Rhythm"
              whatItShows="Prescribes your next cycling ride and strength/cross-training focus alongside a 7-day Masters rhythm (1 Quality Ride, 2–3 Z2 rides, 1 Fresh Leg day ≥48h from hard rides, 1 Upper/Core day, and 2 Full Rest days)."
              howToRead="Completed days show what you actually logged this week; TODAY highlights your live prescription; upcoming days map out the balanced rest of the week with a 10-day intensity cadence and automatic 4th-week deload."
              target="Use the Feel Check during your 10–15 minute warm-up: if legs and HR feel sluggish, drop down one intensity tier to easy Zone 2."
            />
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Based on your last {recommendation.lookbackDays} days of rides, strength muscle groups, and overnight recovery (as of {recommendation.asOfDate})
          </p>
        </div>
      </div>

      {/* One-time Talk-Test LT1 Onboarding Prompt (dismissible) */}
      {recommendation.needsLt1Prompt && !dismissedLt1 && currentProfile && (
        <form
          onSubmit={handleSaveLt1}
          className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-cyan-500/35 bg-cyan-500/[0.06] px-4 py-3 text-xs"
        >
          <div className="min-w-0 flex-1">
            <div className="font-bold text-slate-900 dark:text-white">
              Anchor Your Zone 2 Cap with the Talk Test (1 Quick Question)
            </div>
            <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
              At what HR &amp; power does your speech turn breathy (LT1)? Saving this replaces estimated %LTHR caps everywhere in VeloLab.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              HR Cap
              <input
                type="number"
                min={80}
                max={190}
                value={lt1HrInput}
                onChange={(e) => setLt1HrInput(e.target.value)}
                className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
              <span className="text-slate-400">bpm</span>
            </label>
            <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              Power
              <input
                type="number"
                min={50}
                max={450}
                value={lt1PowerInput}
                onChange={(e) => setLt1PowerInput(e.target.value)}
                className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
              <span className="text-slate-400">W</span>
            </label>
            <button
              type="submit"
              disabled={savingLt1}
              className="rounded-lg bg-cyan-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-cyan-500 disabled:opacity-50"
            >
              {savingLt1 ? 'Saving…' : 'Save LT1'}
            </button>
            <button
              type="button"
              onClick={() => setDismissedLt1(true)}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-200/60 hover:text-slate-600 dark:hover:bg-slate-800"
              title="Dismiss"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </form>
      )}

      {/* Pre-Ride Target Strip (E9 — top strip of prescription card, one glance before clipping in) + 1-Tap Morning Legs Feel (E6) */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/90 px-3 py-2 text-[11px] dark:border-slate-800 dark:bg-slate-950/70">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Pre-Ride Target:
          </span>
          <span className="font-bold text-slate-900 dark:text-white">
            {recommendation.cycling.durationLabel}
          </span>
          {recommendation.cycling.targetPowerLabel && (
            <span className="font-semibold text-orange-600 dark:text-orange-400">
              {recommendation.cycling.targetPowerLabel}
            </span>
          )}
          {recommendation.cycling.targetHrLabel && (
            <span className="font-semibold text-rose-600 dark:text-rose-400">
              {recommendation.cycling.targetHrLabel}
            </span>
          )}
          {recommendation.cycling.intensityTag === 'intensity' &&
            recommendation.cycling.safetyNote && (
              <span className="font-semibold text-amber-700 dark:text-amber-300">
                · Stop criteria active
              </span>
            )}
        </div>

        {/* 2-Tap Morning Check-In: Legs (fresh/normal/heavy/leaden) + Overall (good/flat/rough) */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1">
            <span className="mr-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Legs:
            </span>
            {(['fresh', 'normal', 'heavy', 'leaden'] as const).map((opt) => {
              const active = recommendation.twoOfThree?.morningFeel === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  disabled={savingFeel}
                  onClick={() => void handleSetMorningFeel(opt)}
                  className={`rounded-md px-2 py-0.5 text-[10px] font-bold capitalize transition ${
                    active
                      ? opt === 'leaden'
                        ? 'bg-red-600 text-white'
                        : opt === 'heavy'
                          ? 'bg-amber-500 text-white'
                          : opt === 'fresh'
                            ? 'bg-emerald-500 text-white'
                            : 'bg-cyan-600 text-white'
                      : 'border border-slate-200 bg-white text-slate-600 hover:border-cyan-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  {opt}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-1">
            <span className="mr-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Overall:
            </span>
            {(['good', 'flat', 'rough'] as const).map((opt) => {
              const active = recommendation.twoOfThree?.morningOverall === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  disabled={savingFeel}
                  onClick={() => void handleSetMorningOverall(opt)}
                  className={`rounded-md px-2 py-0.5 text-[10px] font-bold capitalize transition ${
                    active
                      ? opt === 'rough'
                        ? 'bg-red-600 text-white'
                        : opt === 'flat'
                          ? 'bg-amber-500 text-white'
                          : 'bg-emerald-500 text-white'
                      : 'border border-slate-200 bg-white text-slate-600 hover:border-cyan-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  {opt}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Volume-Driven Leg Soreness / Rebuilding Window & Feel-Wins Override */}
      {(recommendation.sorenessWindow || recommendation.twoOfThree?.feelOverrideNote) && (
        <div
          className={`mb-3 rounded-xl border px-3 py-2 text-xs ${
            recommendation.sorenessWindow?.active || recommendation.twoOfThree?.feelOverrideNote
              ? 'border-orange-500/35 bg-orange-500/10 text-orange-950 dark:text-orange-200'
              : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-950 dark:text-emerald-200'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              {recommendation.sorenessWindow && (
                <>
                  <strong className="font-bold">{recommendation.sorenessWindow.label}</strong>
                  {recommendation.sorenessWindow.isPeakDay && (
                    <span className="ml-2 rounded-full bg-orange-500/20 px-2 py-0.5 text-[10px] font-bold text-orange-700 dark:text-orange-300">
                      Day 2 peak
                    </span>
                  )}
                  {recommendation.sorenessWindow.basis && (
                    <span className="ml-2 text-[11px] opacity-85">
                      {recommendation.sorenessWindow.basis}
                    </span>
                  )}
                </>
              )}
              {recommendation.twoOfThree?.feelOverrideNote && (
                <span className="ml-2 font-medium">{recommendation.twoOfThree.feelOverrideNote}</span>
              )}
            </div>
            {recommendation.sorenessWindow?.feelNote && (
              <span className="text-[11px] font-semibold opacity-90">
                {recommendation.sorenessWindow.feelNote}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Explicit 2-of-3 Morning Readiness Rule notice when triggered */}
      {recommendation.twoOfThree?.triggered && (
        <div className="mb-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
          <strong className="font-bold">2-of-3 Readiness Rule triggered:</strong>{' '}
          {recommendation.twoOfThree.firedSignals.join(' + ')} → prioritizing rest or easy spin today.
        </div>
      )}

      {/* Compliance Loop Feedback (non-punitive, credits good execution) */}
      {recommendation.compliance && recommendation.compliance.status !== 'no_recent_ride' && (
        <div
          className={`mb-4 flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-xs ${
            recommendation.compliance.status === 'on_target'
              ? 'border-emerald-500/25 bg-emerald-500/[0.06] text-emerald-800 dark:text-emerald-200'
              : 'border-cyan-500/25 bg-cyan-500/[0.06] text-slate-700 dark:text-slate-200'
          }`}
        >
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
              recommendation.compliance.status === 'on_target'
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
            }`}
          >
            {recommendation.compliance.status === 'on_target'
              ? 'Execution On Target'
              : recommendation.compliance.status === 'ran_hot'
                ? 'Pacing Adjustment'
                : 'Spacing Adjustment'}
          </span>
          <span>{recommendation.compliance.message}</span>
        </div>
      )}

      {/* 7-Day Masters Weekly Rhythm Strip */}
      {recommendation.weeklyPlan && activePlanDays.length > 0 && (
        <div className="mb-4 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                <CalendarDays className="h-3.5 w-3.5 text-cyan-500" />
                This Week&apos;s Rhythm ({recommendation.weeklyPlan.weekStart.slice(5)} →{' '}
                {recommendation.weeklyPlan.weekEnd.slice(5)})
              </div>
              {recommendation.weeklyPlan.stackedDays && (
                <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[10px] font-bold dark:border-slate-700 dark:bg-slate-900">
                  <button
                    type="button"
                    onClick={() => void handleSelectPlanMode('separate')}
                    className={`rounded-md px-2 py-0.5 transition ${
                      planMode === 'separate'
                        ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                        : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'
                    }`}
                  >
                    Separate Days
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSelectPlanMode('stacked')}
                    className={`rounded-md px-2 py-0.5 transition ${
                      planMode === 'stacked'
                        ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                        : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'
                    }`}
                  >
                    Stack Hard + Legs
                  </button>
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2.5 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                Quality
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-blue-500" />
                Zone 2
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-pink-500" />
                Legs
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-slate-400" />
                Rest
              </span>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
            {activePlanDays.map((day) => {
              const isToday = day.status === 'today';
              const isDone = day.status === 'completed';
              const hasLogged = Boolean(day.loggedSummary);
              return (
                <div
                  key={day.date}
                  className={`flex flex-col justify-between rounded-xl border px-2.5 py-2 transition ${
                    isToday
                      ? 'border-cyan-500/60 bg-white ring-2 ring-cyan-500/20 shadow-xs dark:border-cyan-400/50 dark:bg-slate-900'
                      : isDone && hasLogged
                        ? 'border-emerald-500/25 bg-emerald-500/[0.06] dark:border-emerald-500/20 dark:bg-emerald-500/[0.08]'
                        : 'border-slate-200/70 bg-white/75 dark:border-slate-800/80 dark:bg-slate-900/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`text-[10px] font-extrabold uppercase tracking-wider ${
                        isToday
                          ? 'text-cyan-600 dark:text-cyan-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {day.dayLabel}
                    </span>
                    {isToday ? (
                      <span className="rounded-full bg-cyan-500/15 px-1.5 py-0.2 text-[9px] font-extrabold uppercase text-cyan-700 dark:text-cyan-300">
                        Today
                      </span>
                    ) : isDone && hasLogged ? (
                      <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-400">
                        <Check className="h-2.5 w-2.5" />
                      </span>
                    ) : (
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: ROLE_DOT_COLOR[day.role] }}
                      />
                    )}
                  </div>
                  <div className="mt-1.5 text-xs font-bold leading-tight text-slate-900 dark:text-white">
                    {day.title}
                  </div>
                  <div
                    className="mt-0.5 truncate text-[10px] text-slate-500 dark:text-slate-400"
                    title={day.subtitle}
                  >
                    {day.subtitle}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <PrescriptionCard session={recommendation.cycling} />
        <PrescriptionCard session={recommendation.strength} />
      </div>
    </section>
  );
};
