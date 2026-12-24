import {
  estimateStrengthVolumeLoad,
  type AcuteLoadSummary,
  type DailyWellness,
  type FatigueAgreementState,
  type FormZone,
  type PeriodComparison,
  type PeriodSummary,
  type PersonalRecord,
  type PmcPoint,
  type PriorBlockState,
  type ProfileSnapshot,
  type RecoveryEstimate,
  type WellnessBaseline,
  type WorkoutSummary,
  type ZoneDistributionEntry,
} from '@velolab/shared';
import { mergeMmpCurves } from './mmp.js';
import { toLocalIsoDate, todayInTimezone } from './dates.js';

export const DEFAULT_TYPICAL_WEEKLY_TSS = 300;
export const PMC_CALIBRATION_CONFIDENCE = 0.6;
export const DEFAULT_SLEEP_NEED_HOURS = 7.5;
export const RHR_ELEVATED_DELTA_BPM = 5;
export const SYNTHETIC_PRIOR_DAYS = 42;

export interface PmcSeedOptions {
  typicalWeeklyTss?: number | null;
  priorBlockState?: PriorBlockState | null;
  timezone?: string | null;
}

function round(v: number, digits = 1): number {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function daysBetween(earlierIsoDate: string, laterIsoDate: string): number {
  const a = new Date(`${earlierIsoDate.slice(0, 10)}T00:00:00Z`).getTime();
  const b = new Date(`${laterIsoDate.slice(0, 10)}T00:00:00Z`).getTime();
  return Math.round((b - a) / 86400000);
}

/**
 * Resolves the effective duration of a workout, preferring a user load correction
 * when present while keeping the original recorded duration intact.
 */
export function effectiveWorkoutDurationSec(w: WorkoutSummary): number {
  if (
    w.loadOverrideDurationSec != null &&
    Number.isFinite(w.loadOverrideDurationSec) &&
    w.loadOverrideDurationSec > 0
  ) {
    return w.loadOverrideDurationSec;
  }
  return w.durationSec;
}

/**
 * Resolves the effective daily TSS contribution of any workout (rides, strength, hikes).
 * Priority:
 *  1. Non-destructive load override (`loadOverrideTss`) when present
 *  2. Volume-based strength load estimate when a strength workout has documented exercises
 *  3. Recorded power/HR TSS (`w.tss`)
 *  4. Session-RPE fallback for strength/hike without power/HR/exercises
 */
export function effectiveWorkoutTss(
  w: WorkoutSummary,
  historyWorkouts?: WorkoutSummary[]
): number {
  if (w.loadOverrideTss != null && Number.isFinite(w.loadOverrideTss) && w.loadOverrideTss >= 0) {
    return round(w.loadOverrideTss, 1);
  }
  if (w.workoutType === 'strength' && w.strengthExercises && w.strengthExercises.length > 0) {
    const volEst = estimateStrengthVolumeLoad(w, historyWorkouts ?? []);
    if (volEst && (volEst.hrLooksTruncated || w.tss == null || w.tss <= 0)) {
      return volEst.estimatedTss;
    }
  }
  if (w.tss != null && Number.isFinite(w.tss) && w.tss > 0) return w.tss;
  if (w.workoutType === 'strength' || w.workoutType === 'hike') {
    const rpe = w.rpe != null ? Math.min(10, Math.max(1, w.rpe)) : 6;
    const rpeFactor = (rpe / 10) ** 1.35 * 75;
    return round((Math.max(600, effectiveWorkoutDurationSec(w)) / 3600) * rpeFactor, 1);
  }
  return 0;
}

/**
 * Classifies whether a session counts as a "hard day" for rolling 7/14-day density
 * and <48h spacing checks (quality ride, TSS >= 90, or leg strength).
 */
export function isHardSessionForLoad(w: WorkoutSummary): boolean {
  if (w.isCroppedSubset) return false;
  if (w.workoutType === 'strength') {
    const hasLegs = w.strengthExercises.some(
      (ex) => ex.muscleGroup === 'legs' || ex.muscleGroup === 'full_body'
    );
    if (hasLegs) return true;
    // If strength exercises weren't tagged yet, count high-RPE gym sessions
    return w.strengthExercises.length === 0 && (w.rpe ?? 0) >= 7;
  }
  if (w.workoutType === 'hike') {
    return effectiveWorkoutTss(w) >= 90;
  }
  return (
    (w.intensityFactor ?? 0) >= 0.85 ||
    effectiveWorkoutTss(w) >= 90 ||
    w.workoutType === 'threshold' ||
    w.workoutType === 'vo2max' ||
    w.workoutType === 'race'
  );
}

/**
 * Estimates an athlete's observed average weekly TSS from logged workouts when no
 * explicit `typicalWeeklyTss` is saved on the profile, preventing an overstated default
 * (300 TSS/wk -> CTL 42.9) from causing CTL to drift artificially downhill during warm-up.
 */
export function estimateObservedWeeklyTss(
  dailyTss: Map<string, number>,
  firstRealDate: string,
  endDate: string
): number | null {
  const spanDays = Math.max(1, daysBetween(firstRealDate, endDate) + 1);
  if (spanDays < 14) return null;
  let total = 0;
  let activeDays = 0;
  for (const [d, v] of dailyTss.entries()) {
    if (d >= firstRealDate && d <= endDate && v > 0) {
      total += v;
      activeDays += 1;
    }
  }
  if (total <= 0 || activeDays < 4) return null;
  const weeks = spanDays / 7;
  const avgWeekly = total / weeks;
  return Math.round(Math.max(80, Math.min(600, avgWeekly)));
}

export function resolvePmcSeeds(
  seed?: PmcSeedOptions | null,
  observedWeeklyTss?: number | null
): {
  typicalWeeklyTss: number;
  isEstimate: boolean;
  ctlSeed: number;
  atlSeed: number;
  priorBlockState: PriorBlockState;
} {
  const hasCustom =
    seed?.typicalWeeklyTss != null &&
    Number.isFinite(seed.typicalWeeklyTss) &&
    seed.typicalWeeklyTss > 0;
  const hasObserved =
    !hasCustom &&
    observedWeeklyTss != null &&
    Number.isFinite(observedWeeklyTss) &&
    observedWeeklyTss > 0;
  const typicalWeeklyTss = hasCustom
    ? seed!.typicalWeeklyTss!
    : hasObserved
      ? observedWeeklyTss!
      : DEFAULT_TYPICAL_WEEKLY_TSS;
  const priorBlockState: PriorBlockState =
    seed?.priorBlockState === 'hard_block' || seed?.priorBlockState === 'break'
      ? seed.priorBlockState
      : 'normal';
  const ctlSeed = typicalWeeklyTss / 7;
  const atlMultiplier =
    priorBlockState === 'hard_block' ? 1.3 : priorBlockState === 'break' ? 0.5 : 1.0;
  const atlSeed = ctlSeed * atlMultiplier;
  return {
    typicalWeeklyTss,
    isEstimate: !hasCustom,
    ctlSeed,
    atlSeed,
    priorBlockState,
  };
}

export function classifyFormZone(tsb: number, isCalibrating = false): FormZone {
  if (isCalibrating) return 'calibrating';
  if (tsb < -30) return 'high_risk';
  if (tsb < -10) return 'optimal';
  if (tsb < 5) return 'gray';
  if (tsb <= 25) return 'fresh';
  return 'transition';
}

/**
 * Computes daily Performance Management Chart (CTL 42d, ATL 7d, TSB) seeded with a
 * 42-day synthetic prior before the first real workout (synthetic days are never
 * returned as training). Direct EMA state initialization entering Day 1 ensures
 * `normal` (1.0x), `hard_block` (1.3x), and `break` (0.5x) ATL seeds take full effect.
 *
 * `pmcConfidence` = 1 - (41/42)^realDays tracks real-data weight; while < 0.6,
 * form zones are suppressed (`calibrating`) and `tsbRange` narrows dynamically
 * proportional to `(1 - pmcConfidence)`.
 */
export function computePmcSeries(
  workouts: WorkoutSummary[],
  startDate?: string,
  endDate?: string,
  seed?: PmcSeedOptions | null
): PmcPoint[] {
  const active = workouts.filter((w) => !w.isCroppedSubset);
  if (active.length === 0) return [];

  const tz = seed?.timezone ?? null;
  const localDay = (ts: string) => (tz ? toLocalIsoDate(ts, tz) : ts.slice(0, 10));

  const dailyTss = new Map<string, number>();
  let firstRealDate = localDay(active[0].startedAt);
  let maxRideDate = firstRealDate;

  for (const w of active) {
    const day = localDay(w.startedAt);
    if (day < firstRealDate) firstRealDate = day;
    if (day > maxRideDate) maxRideDate = day;
    dailyTss.set(day, (dailyTss.get(day) ?? 0) + effectiveWorkoutTss(w, active));
  }

  const todayIso = tz ? todayInTimezone(tz) : new Date().toISOString().slice(0, 10);
  const seriesEnd = endDate ?? (maxRideDate > todayIso ? maxRideDate : todayIso);

  const observedWeekly = estimateObservedWeeklyTss(dailyTss, firstRealDate, seriesEnd);
  const { ctlSeed, atlSeed } = resolvePmcSeeds(seed, observedWeekly);

  // Build 42 synthetic prior days before firstRealDate (internal only — stripped from output)
  const syntheticCtlHistory: number[] = [];
  let ctl = ctlSeed;
  for (let i = 0; i < SYNTHETIC_PRIOR_DAYS; i++) {
    ctl = ctl + (ctlSeed - ctl) / 42;
    syntheticCtlHistory.push(ctl);
  }
  // Directly initialize ATL entering Day 1 so hard_block (1.3x) / break (0.5x) / normal (1.0x)
  // take exact effect rather than decaying away during the 42-day synthetic warm-up.
  let atl = atlSeed;

  const series: PmcPoint[] = [];
  let cursor = firstRealDate;
  let realDayIdx = 0;

  while (cursor <= seriesEnd) {
    realDayIdx += 1;
    const tss = round(dailyTss.get(cursor) ?? 0, 1);
    const tsb = ctl - atl; // Standard TrainingPeaks convention: Form entering today
    ctl = ctl + (tss - ctl) / 42;
    atl = atl + (tss - atl) / 7;

    const pmcConfidence = round(Math.min(1, Math.max(0, 1 - (41 / 42) ** realDayIdx)), 3);
    const isCalibrating = pmcConfidence < PMC_CALIBRATION_CONFIDENCE;
    const halfWidth = isCalibrating
      ? Math.max(2, round(10 * (1 - pmcConfidence), 1))
      : null;
    const tsbRange: [number, number] | null =
      halfWidth !== null ? [round(tsb - halfWidth, 1), round(tsb + halfWidth, 1)] : null;

    const acwr = ctl >= 10 ? round(atl / ctl, 2) : null;
    const prev7Ctl =
      series.length >= 7
        ? series[series.length - 7].ctl
        : syntheticCtlHistory[syntheticCtlHistory.length - (7 - series.length)] ?? ctlSeed;
    const ctlRampRate = round(ctl - prev7Ctl, 1);

    series.push({
      date: cursor,
      tss,
      ctl: round(ctl, 1),
      atl: round(atl, 1),
      tsb: round(tsb, 1),
      acwr,
      ctlRampRate,
      formZone: classifyFormZone(tsb, isCalibrating),
      pmcConfidence,
      isCalibrating,
      tsbRange,
    });

    cursor = addDays(cursor, 1);
  }

  return series.filter((p) => {
    if (startDate && p.date < startDate) return false;
    if (endDate && p.date > endDate) return false;
    return true;
  });
}

/**
 * Computes acute fatigue metrics that work reliably even with limited history:
 * - 7-day load (all workouts incl. strength) / typicalWeeklyTss (>1.25 spike, >1.50 jeopardy)
 * - Foster monotony (mean / SD of 7 daily loads) and strain (7d load * monotony)
 * - Hard-day density (rolling 7d & 14d) and <48h spacing violations
 * - Week-over-week ramp (>20%) and calibrated CTL ramp (>5 pts/wk)
 * - Explicit Agreement Rule: fatigue is "systemic_critical" ONLY when load AND wellness agree.
 */
export function computeAcuteLoadSummary(params: {
  allWorkouts: WorkoutSummary[];
  pmc: PmcPoint[];
  profile: ProfileSnapshot;
  wellnessEntries?: DailyWellness[];
  wellnessBaseline?: WellnessBaseline | null;
  referenceDate?: string;
}): AcuteLoadSummary {
  const {
    allWorkouts,
    pmc,
    profile,
    wellnessBaseline = null,
  } = params;

  const active = allWorkouts
    .filter((w) => !w.isCroppedSubset)
    .sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1));

  const latestPmc = pmc[pmc.length - 1] ?? null;
  const asOfDate =
    params.referenceDate ??
    latestPmc?.date ??
    wellnessBaseline?.latestDate ??
    active[active.length - 1]?.startedAt.slice(0, 10) ??
    new Date().toISOString().slice(0, 10);

  const tz = profile.timezone ?? null;
  const localDay = (ts: string) => (tz ? toLocalIsoDate(ts, tz) : ts.slice(0, 10));

  // Build daily load map (all workouts: cycling, strength, hikes)
  const dailyLoad = new Map<string, number>();
  let firstRealDayForSeed: string | null = null;
  for (const w of active) {
    const d = localDay(w.startedAt);
    if (firstRealDayForSeed === null || d < firstRealDayForSeed) firstRealDayForSeed = d;
    dailyLoad.set(d, (dailyLoad.get(d) ?? 0) + effectiveWorkoutTss(w, active));
  }

  const observedWeekly =
    firstRealDayForSeed != null
      ? estimateObservedWeeklyTss(dailyLoad, firstRealDayForSeed, asOfDate)
      : null;

  const seeds = resolvePmcSeeds(
    {
      typicalWeeklyTss: profile.typicalWeeklyTss,
      priorBlockState: profile.priorBlockState,
    },
    observedWeekly
  );

  // Rolling 7-day daily loads ending on asOfDate (asOfDate - 6 .. asOfDate)
  const loads7d: number[] = [];
  for (let offset = 6; offset >= 0; offset--) {
    const d = addDays(asOfDate, -offset);
    loads7d.push(round(dailyLoad.get(d) ?? 0, 1));
  }
  const tss7d = round(loads7d.reduce((a, b) => a + b, 0), 1);

  // Previous 7-day window (asOfDate - 13 .. asOfDate - 7)
  const firstRealDate = active[0]?.startedAt.slice(0, 10) ?? null;
  const prevWindowStart = addDays(asOfDate, -13);
  const hasPriorWeekHistory = firstRealDate != null && firstRealDate <= addDays(asOfDate, -10);
  let prevTss7d: number | null = null;
  if (hasPriorWeekHistory) {
    let sum = 0;
    for (let offset = 13; offset >= 7; offset--) {
      sum += dailyLoad.get(addDays(asOfDate, -offset)) ?? 0;
    }
    prevTss7d = round(sum, 1);
  }
  void prevWindowStart;

  const loadRatio7d = round(tss7d / seeds.typicalWeeklyTss, 2);
  const loadRatioStatus: AcuteLoadSummary['loadRatioStatus'] =
    loadRatio7d > 1.5 ? 'jeopardy' : loadRatio7d > 1.25 ? 'spike' : 'normal';

  // Foster monotony & strain
  const mean7d = tss7d / 7;
  const variance7d =
    loads7d.reduce((acc, v) => acc + (v - mean7d) ** 2, 0) / 7;
  const sd7d = Math.sqrt(variance7d);
  // Guard when all days are identical (e.g. 0 load -> 0 monotony; identical non-zero -> capped at 4.0)
  const monotony7d =
    mean7d <= 0.5 ? 0 : sd7d < 1 ? 4.0 : round(Math.min(4.0, mean7d / sd7d), 2);
  const strain7d = round(tss7d * monotony7d, 0);
  const monotonyRisk = monotony7d > 2.0 && loadRatio7d > 1.15;

  // Hard-day density (rolling 7d & 14d) + <48h spacing violations
  const hardDates14d: string[] = [];
  const hardDateSet = new Set<string>();
  for (const w of active) {
    if (!isHardSessionForLoad(w)) continue;
    const d = w.startedAt.slice(0, 10);
    const diff = daysBetween(d, asOfDate);
    if (diff >= 0 && diff <= 13 && !hardDateSet.has(d)) {
      hardDateSet.add(d);
      hardDates14d.push(d);
    }
  }
  hardDates14d.sort();
  const hardDays14d = hardDates14d.length;
  const hardDays7d = hardDates14d.filter((d) => daysBetween(d, asOfDate) <= 6).length;

  let spacingViolations14d = 0;
  for (let i = 1; i < hardDates14d.length; i++) {
    if (daysBetween(hardDates14d[i - 1], hardDates14d[i]) <= 1) {
      spacingViolations14d += 1;
    }
  }

  // Ramp guardrail: WoW load > +20% (when prior week had >= 50 TSS) OR calibrated CTL ramp > 5/wk
  const pmcConfidence = latestPmc?.pmcConfidence ?? 0;
  const isCalibrating = latestPmc ? latestPmc.isCalibrating : true;
  const wowRampPct =
    prevTss7d != null && prevTss7d >= 50
      ? round(((tss7d - prevTss7d) / prevTss7d) * 100, 1)
      : null;
  const wowRampFlag = wowRampPct != null && wowRampPct > 20;
  const ctlRampFlag =
    !isCalibrating && latestPmc?.ctlRampRate != null && latestPmc.ctlRampRate > 5;
  const rampCaution = wowRampFlag || ctlRampFlag;
  const rampReason = wowRampFlag
    ? `7-day load jumped +${wowRampPct!.toFixed(0)}% week-over-week (${Math.round(prevTss7d!)} → ${Math.round(tss7d)} TSS, >20% guardrail)`
    : ctlRampFlag
      ? `CTL ramp rate +${latestPmc!.ctlRampRate!.toFixed(1)} pts/wk exceeds the 5 pts/wk Masters ceiling`
      : null;

  // Pinned Agreement Rule wellness thresholds:
  // - HRV suppressed: below personal 30d baseline band (mean - 1 SD)
  // - RHR elevated: >= +5 bpm over 30d baseline
  // - Sleep short: >1h under personal sleep need (7.5h - 1.0h = < 6.5h)
  const hrvSuppressed =
    wellnessBaseline?.latestHrv != null &&
    wellnessBaseline?.hrvBandLow != null &&
    wellnessBaseline.latestHrv < wellnessBaseline.hrvBandLow;
  const rhrElevated =
    wellnessBaseline?.latestRestingHr != null &&
    wellnessBaseline?.rhrAvg30d != null &&
    wellnessBaseline.latestRestingHr >= wellnessBaseline.rhrAvg30d + RHR_ELEVATED_DELTA_BPM;
  const sleepShort =
    wellnessBaseline?.latestSleepHours != null &&
    wellnessBaseline.latestSleepHours < DEFAULT_SLEEP_NEED_HOURS - 1.0;

  const firedLabels: string[] = [];
  if (hrvSuppressed && wellnessBaseline?.latestHrv != null) {
    firedLabels.push(`HRV ${Math.round(wellnessBaseline.latestHrv)} ms (< ${Math.round(wellnessBaseline.hrvBandLow!)} ms band)`);
  }
  if (rhrElevated && wellnessBaseline?.latestRestingHr != null) {
    firedLabels.push(`RHR ${Math.round(wellnessBaseline.latestRestingHr)} bpm (+${Math.round(wellnessBaseline.latestRestingHr - wellnessBaseline.rhrAvg30d!)} vs baseline)`);
  }
  if (sleepShort && wellnessBaseline?.latestSleepHours != null) {
    firedLabels.push(`Sleep ${wellnessBaseline.latestSleepHours.toFixed(1)}h (>1h under ${DEFAULT_SLEEP_NEED_HOURS}h need)`);
  }

  const loadHigh =
    loadRatioStatus !== 'normal' ||
    monotonyRisk ||
    rampCaution ||
    hardDays7d >= 3 ||
    spacingViolations14d > 0;
  const wellnessCount = firedLabels.length;

  let agreementState: FatigueAgreementState = 'normal';
  let agreementLabel = 'Balanced Load & Recovery';
  let agreementDetail =
    '7-day load and overnight recovery markers are aligned within normal ranges.';

  if (loadHigh && wellnessCount >= 2) {
    agreementState = 'systemic_critical';
    agreementLabel = 'Systemic Fatigue — Rest Needed';
    agreementDetail = `High 7-day load (${Math.round(tss7d)} TSS, ${loadRatio7d.toFixed(2)}× typical) agrees with suppressed overnight recovery (${firedLabels.join('; ')}). Prioritize full rest.`;
  } else if (loadHigh && wellnessCount === 0) {
    agreementState = 'peripheral_load';
    agreementLabel = 'Peripheral Load — Keep It Aerobic';
    agreementDetail = `Dense recent load (${Math.round(tss7d)} TSS, ${loadRatio7d.toFixed(2)}× typical${monotonyRisk ? `, monotony ${monotony7d.toFixed(1)}` : ''}) while overnight sleep, HRV, and RHR remain calm. Muscular/peripheral fatigue — keep rides aerobic and respect spacing.`;
  } else if (loadHigh && wellnessCount === 1) {
    agreementState = 'caution_mixed';
    agreementLabel = 'Elevated Load + Early Recovery Signal';
    agreementDetail = `Recent load is elevated (${Math.round(tss7d)} TSS, ${loadRatio7d.toFixed(2)}× typical) alongside 1 overnight caution signal (${firedLabels[0]}). Dial back intensity and watch tomorrow's trend.`;
  } else if (!loadHigh && wellnessCount >= 2) {
    agreementState = 'caution_mixed';
    agreementLabel = 'Recovery Dip — Ease Intensity';
    agreementDetail = `Training load is modest (${Math.round(tss7d)} TSS), but multiple overnight signals are dipped (${firedLabels.join('; ')}). Keep today easy or rest.`;
  }

  return {
    asOfDate,
    tss7d,
    prevTss7d,
    typicalWeeklyTss: seeds.typicalWeeklyTss,
    typicalWeeklyTssIsEstimate: seeds.isEstimate,
    ctlSeed: round(seeds.ctlSeed, 1),
    atlSeed: round(seeds.atlSeed, 1),
    loadRatio7d,
    loadRatioStatus,
    wowRampPct,
    rampCaution,
    rampReason,
    monotony7d,
    strain7d,
    monotonyRisk,
    hardDays7d,
    hardDays14d,
    spacingViolations14d,
    wellnessSignals: {
      hrvSuppressed,
      rhrElevated,
      sleepShort,
      firedLabels,
    },
    agreementState,
    agreementLabel,
    agreementDetail,
    pmcConfidence,
    isCalibrating,
  };
}

/**
 * Transparent Recovery Time Estimate:
 * - When CTL >= 15 (established PMC history): projects CTL (42d) & ATL (7d)
 *   forward with 0 TSS rest days until Form (TSB = CTL - ATL) returns to >= 0,
 *   capped at 96h (4 days) for practical training guidance.
 * - When CTL < 15 (early history / cold-start PMC): Banister's TSB has an
 *   artificial deficit because CTL starts at 0, so we use acute ride-TSS
 *   recovery (~0.45h per TSS point from recent sessions minus elapsed rest)
 *   and clearly explain why in formulaSummary.
 */
export function computeRecoveryEstimate(pmc: PmcPoint[]): RecoveryEstimate | null {
  if (pmc.length === 0) return null;
  const latest = pmc[pmc.length - 1];
  const currentCtl = latest.ctl;
  const currentAtl = latest.atl;
  const currentTsb = round(currentCtl - currentAtl, 1);

  if (currentTsb >= 0 || currentAtl <= 0.1) {
    return {
      hoursToZeroTsb: 0,
      daysToZeroTsb: 0,
      currentCtl,
      currentAtl,
      currentTsb,
      status: 'fresh',
      formulaSummary: `CTL ${currentCtl.toFixed(1)} − ATL ${currentAtl.toFixed(1)} = ${currentTsb >= 0 ? '+' : ''}${currentTsb.toFixed(1)} TSB (already ≥ 0 → Fresh)`,
    };
  }

  // Cold-start PMC guard: while PMC is still calibrating (<60% real-data weight),
  // Banister decay can still reflect prior assumptions, so use acute ride-TSS recovery.
  if (latest.isCalibrating || currentCtl < 15) {
    let lastActiveIdx = -1;
    for (let i = pmc.length - 1; i >= 0; i--) {
      if (pmc[i].tss > 0) {
        lastActiveIdx = i;
        break;
      }
    }
    if (lastActiveIdx === -1) {
      return {
        hoursToZeroTsb: 0,
        daysToZeroTsb: 0,
        currentCtl,
        currentAtl,
        currentTsb,
        status: 'fresh',
        formulaSummary: `No recent TSS logged — Fresh (0h).`,
      };
    }

    const lastTss = pmc[lastActiveIdx].tss;
    const daysSinceLast = pmc.length - 1 - lastActiveIdx;
    const recentStart = Math.max(0, pmc.length - 3);
    let tss3d = 0;
    for (let i = recentStart; i < pmc.length; i++) {
      tss3d += pmc[i].tss;
    }

    const baseHours = Math.min(
      72,
      Math.round(lastTss * 0.45 + Math.max(0, tss3d - lastTss) * 0.15)
    );
    const remainingHours = Math.max(0, baseHours - daysSinceLast * 24);
    const daysRounded = round(remainingHours / 24, 1);
    const status =
      remainingHours === 0 ? 'fresh' : remainingHours <= 36 ? 'recovering' : 'heavy';

    return {
      hoursToZeroTsb: remainingHours,
      daysToZeroTsb: daysRounded,
      currentCtl,
      currentAtl,
      currentTsb,
      status,
      formulaSummary: `Early history (CTL ${currentCtl.toFixed(1)} < 15): acute recovery from ${Math.round(lastTss)} TSS (${daysSinceLast === 0 ? 'today' : `${daysSinceLast}d ago`}) ≈ ${remainingHours}h (switches to full Banister TSB decay once CTL ≥ 15)`,
    };
  }

  let c = currentCtl;
  let a = currentAtl;
  let days = 0;
  const maxDays = 14;

  while (days < maxDays && c - a < 0) {
    const prevDiff = a - c;
    c = c * (41 / 42);
    a = a * (6 / 7);
    const nextDiff = a - c;
    if (nextDiff <= 0) {
      const frac = prevDiff > nextDiff ? prevDiff / (prevDiff - nextDiff) : 1;
      days += Math.min(1, Math.max(0, frac));
      break;
    }
    days += 1;
  }

  const rawHours = Math.round(days * 24);
  const hoursRounded = Math.min(96, rawHours);
  const daysRounded = round(hoursRounded / 24, 1);
  const status = hoursRounded <= 48 ? 'recovering' : 'heavy';

  return {
    hoursToZeroTsb: hoursRounded,
    daysToZeroTsb: daysRounded,
    currentCtl,
    currentAtl,
    currentTsb,
    status,
    formulaSummary: `CTL ${currentCtl.toFixed(1)} (42d) vs ATL ${currentAtl.toFixed(1)} (7d) → TSB ${currentTsb.toFixed(1)} recovers in ~${hoursRounded}h (${daysRounded}d at 0 TSS${rawHours > 96 ? `, capped at 96h from ${rawHours}h full taper` : ''})`,
  };
}

const PR_POWER_DURATIONS: readonly { sec: number; key: string; label: string }[] = [
  { sec: 5, key: 'mmp_5s', label: '5s Peak Power' },
  { sec: 15, key: 'mmp_15s', label: '15s Peak Power' },
  { sec: 60, key: 'mmp_1m', label: '1m Peak Power' },
  { sec: 300, key: 'mmp_5m', label: '5m Peak Power' },
  { sec: 1200, key: 'mmp_20m', label: '20m Peak Power' },
  { sec: 3600, key: 'mmp_60m', label: '60m Peak Power' },
];

export function computePersonalRecords(workouts: WorkoutSummary[]): {
  records: PersonalRecord[];
  byWorkoutId: Record<number, PersonalRecord[]>;
} {
  const active = workouts.filter((w) => !w.isCroppedSubset);
  const best = new Map<string, PersonalRecord>();

  for (const w of active) {
    for (const dur of PR_POWER_DURATIONS) {
      const pt = w.mmp.find((p) => p.durationSec === dur.sec);
      if (!pt || pt.watts <= 0) continue;
      const prev = best.get(dur.key);
      if (!prev || pt.watts > prev.value) {
        best.set(dur.key, {
          key: dur.key,
          label: dur.label,
          category: 'power',
          durationSec: dur.sec,
          value: pt.watts,
          unit: 'W',
          workoutId: w.id,
          workoutTitle: w.title,
          achievedAt: w.startedAt,
        });
      }
    }

    const volumeChecks: Array<{ key: string; label: string; value: number; unit: string }> = [
      { key: 'longest_distance', label: 'Longest Ride', value: w.distanceM, unit: 'm' },
      { key: 'biggest_climb', label: 'Biggest Climb', value: w.elevationGainM, unit: 'm' },
      { key: 'highest_tss', label: 'Highest TSS', value: effectiveWorkoutTss(w, active), unit: 'TSS' },
    ];

    for (const check of volumeChecks) {
      if (check.value <= 0) continue;
      const prev = best.get(check.key);
      if (!prev || check.value > prev.value) {
        best.set(check.key, {
          key: check.key,
          label: check.label,
          category: 'volume',
          value: check.value,
          unit: check.unit,
          workoutId: w.id,
          workoutTitle: w.title,
          achievedAt: w.startedAt,
        });
      }
    }
  }

  const records = Array.from(best.values());
  const byWorkoutId: Record<number, PersonalRecord[]> = {};
  for (const pr of records) {
    if (!byWorkoutId[pr.workoutId]) byWorkoutId[pr.workoutId] = [];
    byWorkoutId[pr.workoutId].push(pr);
  }

  return { records, byWorkoutId };
}

function aggregateZones(zoneLists: ZoneDistributionEntry[][]): ZoneDistributionEntry[] {
  const byZone = new Map<number, ZoneDistributionEntry>();
  let totalSec = 0;

  for (const list of zoneLists) {
    for (const z of list) {
      totalSec += z.seconds;
      const existing = byZone.get(z.zone);
      if (existing) {
        existing.seconds += z.seconds;
      } else {
        byZone.set(z.zone, { ...z });
      }
    }
  }

  return Array.from(byZone.values())
    .sort((a, b) => a.zone - b.zone)
    .map((z) => ({
      ...z,
      pct: totalSec > 0 ? round((z.seconds / totalSec) * 100, 1) : 0,
    }));
}

function avgNonNull(values: (number | null)[], digits = 1): number | null {
  let sum = 0;
  let count = 0;
  for (const v of values) {
    if (v !== null && Number.isFinite(v)) {
      sum += v;
      count++;
    }
  }
  return count > 0 ? round(sum / count, digits) : null;
}

export function computePeriodSummary(
  allWorkouts: WorkoutSummary[],
  startDate: string,
  endDate: string,
  seed?: PmcSeedOptions | null
): PeriodSummary {
  const tz = seed?.timezone ?? null;
  const periodWorkouts = allWorkouts.filter((w) => {
    if (w.isCroppedSubset) return false;
    const d = tz ? toLocalIsoDate(w.startedAt, tz) : w.startedAt.slice(0, 10);
    return d >= startDate && d <= endDate;
  });

  const pmc = computePmcSeries(allWorkouts, startDate, endDate, seed);
  const lastPmc = pmc.length > 0 ? pmc[pmc.length - 1] : null;

  let peakEftp: number | null = null;
  for (const w of periodWorkouts) {
    if (w.eftpWatts !== null && (peakEftp === null || w.eftpWatts > peakEftp)) {
      peakEftp = w.eftpWatts;
    }
  }

  return {
    startDate,
    endDate,
    rideCount: periodWorkouts.length,
    totalDurationSec: round(
      periodWorkouts.reduce((acc, w) => acc + effectiveWorkoutDurationSec(w), 0),
      0
    ),
    totalDistanceM: round(
      periodWorkouts.reduce((acc, w) => acc + w.distanceM, 0),
      1
    ),
    totalElevationGainM: round(
      periodWorkouts.reduce((acc, w) => acc + w.elevationGainM, 0),
      1
    ),
    totalTss: round(
      periodWorkouts.reduce((acc, w) => acc + effectiveWorkoutTss(w, allWorkouts), 0),
      1
    ),
    totalWorkKj: round(
      periodWorkouts.reduce((acc, w) => acc + (w.workKj ?? 0), 0),
      1
    ),
    avgPower: avgNonNull(periodWorkouts.map((w) => w.avgPower), 1),
    avgNormalizedPower: avgNonNull(periodWorkouts.map((w) => w.normalizedPower), 1),
    avgHr: avgNonNull(periodWorkouts.map((w) => w.avgHr), 1),
    avgEfficiencyFactor: avgNonNull(periodWorkouts.map((w) => w.efficiencyFactor), 3),
    avgDecouplingPct: avgNonNull(periodWorkouts.map((w) => w.aerobicDecouplingPct), 2),
    avgDraftPct: avgNonNull(
      periodWorkouts.map((w) => (w.draftStats.hasDraft ? w.draftStats.avgDraftPct : null)),
      1
    ),
    avgIntensityFactor: avgNonNull(periodWorkouts.map((w) => w.intensityFactor), 2),
    peakEftp,
    endCtl: lastPmc?.ctl ?? null,
    endAtl: lastPmc?.atl ?? null,
    endTsb: lastPmc?.tsb ?? null,
    mmp: mergeMmpCurves(periodWorkouts.map((w) => w.mmp)),
    powerZones: aggregateZones(periodWorkouts.map((w) => w.powerZones)),
    hrZones: aggregateZones(periodWorkouts.map((w) => w.hrZones)),
  };
}

function nullableDelta(a: number | null, b: number | null, digits = 2): number | null {
  if (a === null || b === null) return null;
  return round(a - b, digits);
}

export function computePeriodComparison(
  allWorkouts: WorkoutSummary[],
  rangeA: { startDate: string; endDate: string },
  rangeB: { startDate: string; endDate: string },
  seed?: PmcSeedOptions | null
): PeriodComparison {
  const periodA = computePeriodSummary(allWorkouts, rangeA.startDate, rangeA.endDate, seed);
  const periodB = computePeriodSummary(allWorkouts, rangeB.startDate, rangeB.endDate, seed);

  return {
    periodA,
    periodB,
    deltas: {
      rideCount: periodA.rideCount - periodB.rideCount,
      durationSec: periodA.totalDurationSec - periodB.totalDurationSec,
      distanceM: round(periodA.totalDistanceM - periodB.totalDistanceM, 1),
      elevationGainM: round(periodA.totalElevationGainM - periodB.totalElevationGainM, 1),
      tss: round(periodA.totalTss - periodB.totalTss, 1),
      avgEfficiencyFactor: nullableDelta(
        periodA.avgEfficiencyFactor,
        periodB.avgEfficiencyFactor,
        3
      ),
      avgDecouplingPct: nullableDelta(periodA.avgDecouplingPct, periodB.avgDecouplingPct, 2),
      avgDraftPct: nullableDelta(periodA.avgDraftPct, periodB.avgDraftPct, 1),
      peakEftp: nullableDelta(periodA.peakEftp, periodB.peakEftp, 0),
    },
  };
}
