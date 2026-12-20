import {
  computeCleanStrengthStats,
  type DailyWellness,
  type LegSorenessWindow,
  type MorningResourcesSummary,
  type NextWorkoutRecommendation,
  type PmcPoint,
  type ProfileSnapshot,
  type ResourcesBand,
  type ResourcesComponentScore,
  type ResourcesConfidence,
  type ResourcesHistoryPoint,
  type ResourcesProjection,
  type SleepOverrideSource,
  type WorkoutSummary,
} from '@velolab/shared';
import { effectiveWorkoutTss, isHardSessionForLoad } from './pmc.js';
import { computeLegSorenessWindow as computeVolumeLegSorenessWindow } from './soreness.js';
import {
  effectiveSleepSecs,
  formatShortCalendarDate,
  formatSleepNightSpan,
  formatWellnessSource,
} from './wellness.js';

const WEIGHTS = {
  sleep: 0.35,
  hrv: 0.3,
  rhr: 0.15,
  load: 0.2,
} as const;

const DEFAULT_TIMEZONE = 'America/New_York';
const DEFAULT_SLEEP_NEED = 7.5;
const DEFAULT_STRIDE_M = 0.75;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function median(nums: number[]): number | null {
  if (nums.length === 0) return null;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function addDaysIso(isoDate: string, delta: number): string {
  const d = new Date(`${isoDate.slice(0, 10)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

/**
 * Converts an ISO timestamp (or YYYY-MM-DD) into a local calendar YYYY-MM-DD
 * in the rider's canonical timezone (default America/New_York).
 */
export function toLocalIsoDate(
  isoTimestampOrDate: string,
  timezone: string | null | undefined = DEFAULT_TIMEZONE
): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoTimestampOrDate)) {
    return isoTimestampOrDate;
  }
  const tz = timezone?.trim() || DEFAULT_TIMEZONE;
  const date = new Date(isoTimestampOrDate);
  if (!Number.isFinite(date.getTime())) {
    return isoTimestampOrDate.slice(0, 10);
  }
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: DEFAULT_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  }
}

export function todayInTimezone(
  timezone: string | null | undefined = DEFAULT_TIMEZONE,
  now: Date = new Date()
): string {
  return toLocalIsoDate(now.toISOString(), timezone);
}

/**
 * Estimates steps to subtract from daily total steps to avoid double-counting
 * FIT-uploaded hikes/walks (or rides with >500 steps).
 * Validates FIT-reported activitySteps against distance/stride within ±20% to guard
 * against vendor strides-vs-steps (2x) discrepancies.
 */
export function resolveActivityStepsToSubtract(
  w: WorkoutSummary,
  strideLengthM = DEFAULT_STRIDE_M
): number {
  if (w.isCroppedSubset) return 0;
  const stride = strideLengthM > 0.3 && strideLengthM < 1.5 ? strideLengthM : DEFAULT_STRIDE_M;

  if (w.workoutType === 'hike') {
    const distEst = w.distanceM > 200 ? Math.round(w.distanceM / stride) : null;
    if (w.activitySteps != null && w.activitySteps > 0) {
      if (distEst == null) return Math.round(w.activitySteps);
      const ratio = w.activitySteps / distEst;
      if (ratio >= 0.8 && ratio <= 1.2) {
        return Math.round(w.activitySteps);
      }
      // Outside ±20% sanity band -> fall back to distance / strideLengthM
      return distEst;
    }
    if (distEst != null) return distEst;
    if (w.avgCadence != null && w.avgCadence > 0 && w.durationSec > 0) {
      return Math.round(w.avgCadence * (w.durationSec / 60));
    }
    return 0;
  }

  // Rides generate negligible steps; only subtract if explicitly >500
  if (w.workoutType !== 'strength' && w.activitySteps != null && w.activitySteps > 500) {
    return Math.round(w.activitySteps);
  }

  return 0;
}

export function classifyResourcesBand(score: number): {
  band: ResourcesBand;
  label: MorningResourcesSummary['bandLabel'];
} {
  if (score >= 80) return { band: 'high', label: 'High' };
  if (score >= 65) return { band: 'good', label: 'Good' };
  if (score >= 50) return { band: 'moderate', label: 'Moderate' };
  if (score >= 35) return { band: 'low', label: 'Low' };
  return { band: 'very_low', label: 'Very Low' };
}

/**
 * Sleep component (0-100):
 * - >= need -> 100
 * - First 30 min below need: -12 pts (e.g. at need 7.5h: 7.0h -> 88)
 * - Below need - 0.5h (the cliff): -24.5 pts per 30 min (6.5h -> 64, 6.0h -> 39, 5.5h -> 14)
 * - Optional minor sleepScore modifier strictly capped at ±3 pts.
 */
function scoreSleepComponent(
  sleepHours: number,
  sleepNeedHours: number,
  sleepScore: number | null
): number {
  let base = 100;
  if (sleepHours < sleepNeedHours) {
    const deficitHrs = sleepNeedHours - sleepHours;
    if (deficitHrs <= 0.5) {
      base = 100 - (deficitHrs / 0.5) * 12;
    } else {
      const cliffHrs = deficitHrs - 0.5;
      base = 88 - (cliffHrs / 0.5) * 24.5;
    }
  }
  const modifier =
    sleepScore != null && Number.isFinite(sleepScore)
      ? clamp(Math.round((sleepScore - 75) / 8), -3, 3)
      : 0;
  return clamp(Math.round(base + modifier), 0, 100);
}

function isLegStrengthWorkout(w: WorkoutSummary): boolean {
  if (w.workoutType !== 'strength') return false;
  if (w.strengthExercises.length > 0) {
    return w.strengthExercises.some(
      (e) => e.muscleGroup === 'legs' || e.muscleGroup === 'full_body'
    );
  }
  return /\b(leg|legs|lower|squat|deadlift|rdl)\b/i.test(w.title);
}

/**
 * Computes the expected 48-72h leg soreness window after a lower-body strength session.
 * Normal volume -> 2 days (48h). >=20% over rolling typical leg volume (or first heavy leg session) -> 3 days (72h),
 * with Day 2 flagged as peak. Morning check-in ('fresh' clears; 'heavy'/'leaden' extends or activates).
 */
export function computeLegSorenessWindow(params: {
  targetDate: string;
  workoutsByLocalDate: Map<string, WorkoutSummary[]>;
  todayWell: DailyWellness | null;
}): LegSorenessWindow | null {
  const { targetDate, workoutsByLocalDate, todayWell } = params;
  const feel = todayWell?.morningFeel ?? null;

  // Gather all leg strength sessions strictly before targetDate
  const priorLegSessions: Array<{ date: string; title: string; volumeKg: number; daysAgo: number }> = [];
  const targetTs = new Date(`${targetDate}T12:00:00Z`).getTime();
  for (const [d, list] of workoutsByLocalDate.entries()) {
    if (d >= targetDate) continue;
    for (const w of list) {
      if (!isLegStrengthWorkout(w)) continue;
      const dTs = new Date(`${d}T12:00:00Z`).getTime();
      const daysAgo = Math.round((targetTs - dTs) / 86400000);
      if (daysAgo <= 0) continue;
      const stats = computeCleanStrengthStats(w.strengthExercises);
      priorLegSessions.push({
        date: d,
        title: w.title,
        volumeKg: stats.totalCleanVolumeKg,
        daysAgo,
      });
    }
  }
  priorLegSessions.sort((a, b) => a.daysAgo - b.daysAgo);

  const latest = priorLegSessions[0] ?? null;
  if (latest && latest.daysAgo <= 4) {
    const olderVols = priorLegSessions
      .slice(1)
      .map((s) => s.volumeKg)
      .filter((v) => v > 0);
    const typicalVol = median(olderVols);
    const volumeRatio =
      typicalVol != null && typicalVol > 0 && latest.volumeKg > 0
        ? Math.round((latest.volumeKg / typicalVol) * 100) / 100
        : null;
    const isHeavySession =
      (volumeRatio != null && volumeRatio >= 1.2) ||
      (olderVols.length === 0 && latest.volumeKg > 0);
    const baseWindowDays = isHeavySession ? 3 : 2;
    const clearedByCheckIn = feel === 'fresh';
    const extendedByCheckIn =
      !clearedByCheckIn &&
      (feel === 'heavy' || feel === 'leaden') &&
      latest.daysAgo > baseWindowDays;
    const windowDays = extendedByCheckIn ? latest.daysAgo : baseWindowDays;
    const withinWindow = latest.daysAgo <= windowDays;
    const active = withinWindow && !clearedByCheckIn;

    if (withinWindow || clearedByCheckIn) {
      const isPeakDay = active && latest.daysAgo === 2;
      const label = clearedByCheckIn
        ? `Legs cleared by morning check-in (day ${latest.daysAgo} post-${latest.title})`
        : `Legs rebuilding, day ${latest.daysAgo} of ${windowDays}${isPeakDay ? ' (peak)' : ''}${
            feel === 'leaden' ? ' · feel leaden' : feel === 'heavy' ? ' · feel heavy' : ''
          }`;
      return {
        active,
        dayNumber: latest.daysAgo,
        windowDays,
        isPeakDay,
        sourceDate: latest.date,
        sourceTitle: latest.title,
        volumeRatio,
        isHeavySession,
        clearedByCheckIn,
        extendedByCheckIn,
        label,
      };
    }
  }

  // Even without a logged leg session in the last 4 days, a 'leaden' or 'heavy' check-in activates soreness protection
  if (feel === 'leaden' || feel === 'heavy') {
    return {
      active: true,
      dayNumber: 1,
      windowDays: feel === 'leaden' ? 2 : 1,
      isPeakDay: feel === 'leaden',
      sourceDate: targetDate,
      sourceTitle: 'Morning check-in',
      volumeRatio: null,
      isHeavySession: feel === 'leaden',
      clearedByCheckIn: false,
      extendedByCheckIn: true,
      label:
        feel === 'leaden'
          ? 'Legs feel leaden (morning check-in — feel overrides inferred load)'
          : 'Legs feel heavy (morning check-in)',
    };
  }

  return null;
}

export interface DayResourcesEvaluation {
  date: string;
  score: number;
  rawScore: number;
  band: ResourcesBand;
  bandLabel: MorningResourcesSummary['bandLabel'];
  confidence: ResourcesConfidence;
  missingInputs: string[];
  capsApplied: Array<{ limit: number; reason: string }>;
  jeopardyFlags: string[];
  components: ResourcesComponentScore[];
  yesterdaySteps: MorningResourcesSummary['yesterdaySteps'];
  sorenessWindow: LegSorenessWindow | null;
  sleepOverride: MorningResourcesSummary['sleepOverride'];
  isHardDay: boolean;
}

export function evaluateResourcesForDate(params: {
  targetDate: string;
  workoutsByLocalDate: Map<string, WorkoutSummary[]>;
  allWorkouts?: WorkoutSummary[];
  wellnessByDate: Map<string, DailyWellness>;
  sortedWellness: DailyWellness[];
  pmcByDate: Map<string, PmcPoint>;
  profile: ProfileSnapshot;
}): DayResourcesEvaluation {
  const {
    targetDate,
    workoutsByLocalDate,
    wellnessByDate,
    sortedWellness,
    pmcByDate,
    profile,
  } = params;
  const allWorkouts =
    params.allWorkouts ?? Array.from(workoutsByLocalDate.values()).flat();

  const sleepNeed =
    profile.sleepNeedHours != null && profile.sleepNeedHours >= 5 && profile.sleepNeedHours <= 10
      ? profile.sleepNeedHours
      : DEFAULT_SLEEP_NEED;
  const strideM =
    profile.strideLengthM != null && profile.strideLengthM >= 0.4 && profile.strideLengthM <= 1.2
      ? profile.strideLengthM
      : DEFAULT_STRIDE_M;

  const todayWell = wellnessByDate.get(targetDate) ?? null;
  const yesterdayDate = addDaysIso(targetDate, -1);
  const twoDaysAgoDate = addDaysIso(targetDate, -2);
  const threeDaysAgoDate = addDaysIso(targetDate, -3);

  // Rolling 30-day wellness window up to targetDate (inclusive)
  const window30Start = addDaysIso(targetDate, -30);
  const well30d = sortedWellness.filter(
    (w) => w.date >= window30Start && w.date <= targetDate
  );
  const hrv30d = well30d.map((w) => w.hrv).filter((v): v is number => v != null && Number.isFinite(v));
  const rhr30d = well30d
    .map((w) => w.restingHr)
    .filter((v): v is number => v != null && Number.isFinite(v));

  let hrvMean: number | null = null;
  let hrvBandLow: number | null = null;
  let hrvBandHigh: number | null = null;
  if (hrv30d.length >= 3) {
    hrvMean = hrv30d.reduce((a, b) => a + b, 0) / hrv30d.length;
    const variance = hrv30d.reduce((s, v) => s + (v - hrvMean!) ** 2, 0) / hrv30d.length;
    const sd = Math.max(2, Math.sqrt(variance));
    hrvBandLow = Math.max(5, hrvMean - sd);
    hrvBandHigh = hrvMean + sd;
  } else if (hrv30d.length > 0) {
    hrvMean = hrv30d.reduce((a, b) => a + b, 0) / hrv30d.length;
  }

  const rhrMedian = median(rhr30d);

  // Non-activity steps for yesterday + 30d median non-activity steps
  const computeNonActSteps = (d: string): { total: number | null; sub: number; nonAct: number | null } => {
    const wEntry = wellnessByDate.get(d);
    const total = wEntry?.steps != null && Number.isFinite(wEntry.steps) ? Math.round(wEntry.steps) : null;
    const dayWorkouts = workoutsByLocalDate.get(d) ?? [];
    const sub = dayWorkouts.reduce((s, w) => s + resolveActivityStepsToSubtract(w, strideM), 0);
    const nonAct = total != null ? Math.max(0, total - sub) : null;
    return { total, sub, nonAct };
  };

  const yestStepInfo = computeNonActSteps(yesterdayDate);
  const nonAct30d: number[] = [];
  for (let i = 1; i <= 30; i++) {
    const info = computeNonActSteps(addDaysIso(targetDate, -i));
    if (info.nonAct != null && info.nonAct > 0) nonAct30d.push(info.nonAct);
  }
  const medianNonActSteps = median(nonAct30d);

  let stepPenalty = 0;
  let stepFlag: string | null = null;
  if (yestStepInfo.nonAct != null) {
    if (yestStepInfo.nonAct > 16000) {
      stepPenalty = 20;
      stepFlag = `High non-activity steps yesterday (${yestStepInfo.nonAct.toLocaleString('en-US')} > 16k)`;
    } else if (
      (medianNonActSteps != null && yestStepInfo.nonAct > medianNonActSteps * 1.5) ||
      yestStepInfo.nonAct > 12000
    ) {
      stepPenalty = 12;
    } else if (medianNonActSteps != null && yestStepInfo.nonAct > medianNonActSteps) {
      stepPenalty = 5;
    }
  }

  const missingInputs: string[] = [];
  const jeopardyFlags: string[] = [];
  const capsApplied: Array<{ limit: number; reason: string }> = [];

  // ── 1) Sleep Component (35%) — honors non-destructive CPAP / manual override ──
  const effSleepSec = effectiveSleepSecs(todayWell);
  const sleepHours = effSleepSec != null ? effSleepSec / 3600 : null;
  const isSleepOverride = Boolean(todayWell?.sleepOverrideSecs != null);
  const originalSleepHours =
    todayWell?.sleepSecs != null && todayWell.sleepSecs > 0
      ? Math.round((todayWell.sleepSecs / 3600) * 100) / 100
      : null;
  const sleepOverride: MorningResourcesSummary['sleepOverride'] =
    isSleepOverride && sleepHours != null && todayWell?.sleepOverrideSource
      ? {
          effectiveHours: Math.round(sleepHours * 100) / 100,
          originalHours: originalSleepHours,
          source: todayWell.sleepOverrideSource as SleepOverrideSource,
          reason: todayWell.sleepOverrideReason ?? null,
        }
      : null;

  let sleepScoreVal: number | null = null;
  let sleepFlag: string | null = null;
  if (sleepHours != null) {
    // When overridden (e.g. CPAP on a split night), do not let a stale watch sleepScore drag down verified hours
    sleepScoreVal = scoreSleepComponent(
      sleepHours,
      sleepNeed,
      isSleepOverride ? null : (todayWell?.sleepScore ?? null)
    );
    if (sleepHours < 6.0) {
      sleepFlag = `Sleep ${sleepHours.toFixed(1)}h (< 6.0h cliff)`;
    }
  } else {
    missingInputs.push('Sleep');
  }

  // ── 2) Overnight HRV Component (30%) ──────────────────────────────────────
  const latestHrv = todayWell?.hrv ?? null;
  let hrvScoreVal: number | null = null;
  let hrvFlag: string | null = null;
  if (latestHrv != null) {
    if (hrvBandLow != null && hrvBandHigh != null) {
      if (latestHrv >= hrvBandLow && latestHrv <= hrvBandHigh) {
        const pos = (latestHrv - hrvBandLow) / Math.max(1, hrvBandHigh - hrvBandLow);
        // 85 at bandLow, 95 at center (0.5), 100 at bandHigh
        hrvScoreVal =
          pos <= 0.5
            ? Math.round(85 + (pos / 0.5) * 10)
            : Math.round(95 + ((pos - 0.5) / 0.5) * 5);
      } else if (latestHrv < hrvBandLow) {
        const pctBelow = ((hrvBandLow - latestHrv) / hrvBandLow) * 100;
        hrvScoreVal = clamp(Math.round(85 - (pctBelow / 10) * 8), 0, 84);
        if (pctBelow > 20) {
          hrvFlag = `HRV ${Math.round(latestHrv)} ms (>20% below baseline band)`;
          jeopardyFlags.push(hrvFlag);
        }
      } else if (latestHrv > hrvBandHigh * 1.2) {
        hrvScoreVal = 80;
        hrvFlag = 'Unusually high HRV (>120% of band) — check context';
      } else {
        hrvScoreVal = 100;
      }
    } else {
      // Too few days for personal band yet — keep neutral-good while calibrating
      hrvScoreVal = 85;
    }
  } else {
    missingInputs.push('Overnight HRV');
  }

  // ── 3) Overnight RHR Component (15%) ──────────────────────────────────────
  const latestRhr = todayWell?.restingHr ?? null;
  let rhrScoreVal: number | null = null;
  let rhrFlag: string | null = null;
  if (latestRhr != null) {
    if (rhrMedian != null) {
      const delta = latestRhr - rhrMedian;
      if (delta <= 0) {
        rhrScoreVal = 100;
      } else {
        rhrScoreVal = clamp(Math.round(100 - delta * 6), 0, 100);
        if (delta >= 5) {
          rhrScoreVal = Math.min(rhrScoreVal, 40);
          rhrFlag = `Overnight RHR ${Math.round(latestRhr)} bpm (+${Math.round(delta)} over baseline — possible illness/overreach)`;
          jeopardyFlags.push(rhrFlag);
        }
      }
    } else {
      rhrScoreVal = 90;
    }
  } else {
    missingInputs.push('Overnight RHR');
  }

  // ── 4) Recent Load Component (20%) — uses Slice 1 seeded PMC A:C + strength + non-activity steps
  const yestWorkouts = workoutsByLocalDate.get(yesterdayDate) ?? [];
  const twoDaysWorkouts = workoutsByLocalDate.get(twoDaysAgoDate) ?? [];
  const threeDaysWorkouts = workoutsByLocalDate.get(threeDaysAgoDate) ?? [];
  const todayWorkouts = workoutsByLocalDate.get(targetDate) ?? [];

  const yestTss = yestWorkouts.reduce((s, w) => s + effectiveWorkoutTss(w, allWorkouts), 0);
  const yestHard = yestWorkouts.some(isHardSessionForLoad);
  const yestLegs = yestWorkouts.some(
    (w) =>
      w.workoutType === 'strength' &&
      w.strengthExercises.some((e) => e.muscleGroup === 'legs' || e.muscleGroup === 'full_body')
  );
  const twoDaysLegs = twoDaysWorkouts.some(
    (w) =>
      w.workoutType === 'strength' &&
      w.strengthExercises.some((e) => e.muscleGroup === 'legs' || e.muscleGroup === 'full_body')
  );
  const sorenessWindow = computeVolumeLegSorenessWindow({
    allWorkouts,
    profile,
    wellnessEntries: sortedWellness,
    asOfDate: targetDate,
  });
  const hardDaysLast3 =
    (yestHard ? 1 : 0) +
    (twoDaysWorkouts.some(isHardSessionForLoad) ? 1 : 0) +
    (threeDaysWorkouts.some(isHardSessionForLoad) ? 1 : 0);

  let loadScoreVal = 100;
  if (yestHard || yestTss >= 90) {
    loadScoreVal = clamp(Math.round(70 - Math.max(0, yestTss - 60) * 0.25), 55, 70);
  } else if (yestTss >= 30) {
    loadScoreVal = clamp(Math.round(92 - (yestTss - 30) * 0.3), 72, 92);
  } else if (yestTss > 0) {
    loadScoreVal = 96;
  }

  if (sorenessWindow?.active) {
    // Volume-driven leg soreness window (independent of HR)
    loadScoreVal -= sorenessWindow.isPeakDay ? 14 : 10;
  } else if (!yestLegs && twoDaysLegs && sorenessWindow?.feelAdjustment !== 'cleared') {
    loadScoreVal -= 8; // Leg strength within 48h peripheral cost
  }
  if (hardDaysLast3 >= 2) {
    loadScoreVal -= 10;
  }

  // Seeded PMC A:C ratio (from Slice 1)
  const pmcForLoad = pmcByDate.get(yesterdayDate) ?? pmcByDate.get(targetDate) ?? null;
  const acwr = pmcForLoad?.acwr ?? null;
  let loadFlag: string | null = stepFlag;
  if (acwr != null && acwr > 1.5) {
    loadScoreVal -= 30;
    const acFlag = `Acute:Chronic ratio ${acwr.toFixed(2)} (> 1.5)`;
    jeopardyFlags.push(acFlag);
    loadFlag = loadFlag ? `${acFlag}; ${loadFlag}` : acFlag;
  } else if (acwr != null && acwr > 1.3) {
    loadScoreVal -= 15;
  }

  if (stepPenalty > 0) {
    loadScoreVal -= stepPenalty;
    if (stepFlag) jeopardyFlags.push(stepFlag);
  }

  // Leg soreness window (48-72h) & morning feel penalty floor on Recent Load
  // Fixes Dec 12 bug where Load read 92 while legs were still rebuilding / leaden.
  if (sorenessWindow?.active) {
    const floorCap =
      todayWell?.morningFeel === 'leaden'
        ? 48
        : sorenessWindow.isPeakDay || todayWell?.morningFeel === 'heavy'
          ? 55
          : 62;
    if (loadScoreVal > floorCap) {
      loadScoreVal = floorCap;
    }
    loadFlag = loadFlag ? `${sorenessWindow.label}; ${loadFlag}` : sorenessWindow.label;
  }

  loadScoreVal = clamp(Math.round(loadScoreVal), 0, 100);

  const wellSourceLabel = todayWell ? formatWellnessSource(todayWell.source) : null;
  const sleepNightLabel = formatSleepNightSpan(targetDate);
  const shortDayLabel = formatShortCalendarDate(targetDate);
  const sleepProvenance =
    sleepHours != null
      ? isSleepOverride && sleepOverride
        ? `Last night (${sleepNightLabel}) · ${formatWellnessSource(sleepOverride.source)}${
            sleepOverride.originalHours != null ? ` (watch ${sleepOverride.originalHours.toFixed(1)}h)` : ''
          }`
        : `Last night (${sleepNightLabel}) · ${wellSourceLabel ?? 'Synced'}`
      : `No data for ${sleepNightLabel}`;

  const components: ResourcesComponentScore[] = [
    {
      key: 'sleep',
      label: 'Sleep',
      score: sleepScoreVal,
      weight: WEIGHTS.sleep,
      valueLabel: sleepHours != null ? `${sleepHours.toFixed(1)}h` : 'Missing',
      context:
        sleepHours != null
          ? isSleepOverride && sleepOverride?.reason
            ? `vs ${sleepNeed.toFixed(1)}h need · "${sleepOverride.reason}"`
            : `vs ${sleepNeed.toFixed(1)}h need${todayWell?.sleepScore != null ? ` · watch ${Math.round(todayWell.sleepScore)}` : ''}`
          : 'No sleep logged for last night',
      provenance: sleepProvenance,
      flag: sleepFlag,
    },
    {
      key: 'hrv',
      label: 'Overnight HRV',
      score: hrvScoreVal,
      weight: WEIGHTS.hrv,
      valueLabel: latestHrv != null ? `${Math.round(latestHrv)} ms` : 'Missing',
      context:
        latestHrv != null
          ? hrvBandLow != null && hrvBandHigh != null
            ? `30d band ${Math.round(hrvBandLow)}–${Math.round(hrvBandHigh)} ms`
            : 'Building 30d HRV band'
          : 'No overnight HRV synced',
      provenance:
        latestHrv != null
          ? `${shortDayLabel} · ${wellSourceLabel ?? 'Synced'}`
          : `No HRV for ${shortDayLabel}`,
      flag: hrvFlag,
    },
    {
      key: 'rhr',
      label: 'Overnight RHR',
      score: rhrScoreVal,
      weight: WEIGHTS.rhr,
      valueLabel: latestRhr != null ? `${Math.round(latestRhr)} bpm` : 'Missing',
      context:
        latestRhr != null
          ? rhrMedian != null
            ? `vs ${Math.round(rhrMedian)} bpm overnight median`
            : 'Building overnight RHR median'
          : 'No overnight RHR synced',
      provenance:
        latestRhr != null
          ? `${shortDayLabel} · ${wellSourceLabel ?? 'Synced'}`
          : `No RHR for ${shortDayLabel}`,
      flag: rhrFlag,
    },
    {
      key: 'load',
      label: 'Recent Load',
      score: loadScoreVal,
      weight: WEIGHTS.load,
      valueLabel: `${Math.round(yestTss)} TSS yest.`,
      context: [
        sorenessWindow?.active ? sorenessWindow.label : null,
        acwr != null ? `A:C ${acwr.toFixed(2)}` : null,
        yestStepInfo.nonAct != null
          ? `${yestStepInfo.nonAct.toLocaleString('en-US')} non-act steps`
          : null,
      ]
        .filter(Boolean)
        .join(' · ') || 'No prior-day load',
      provenance: `Thru ${formatShortCalendarDate(yesterdayDate)} · Rides, gym & steps`,
      flag: loadFlag,
    },
  ];

  // Weighted average over available components (re-normalized)
  let weightSum = 0;
  let weightedSum = 0;
  for (const c of components) {
    if (c.score != null) {
      weightSum += c.weight;
      weightedSum += c.score * c.weight;
    }
  }
  const rawScore = weightSum > 0 ? Math.round(weightedSum / weightSum) : 50;

  // ── Weakest-Link Caps (non-negotiable) ────────────────────────────────────
  let capped = rawScore;

  if (sleepHours != null && sleepHours < 6.0) {
    capsApplied.push({
      limit: 39,
      reason: `Sleep ${sleepHours.toFixed(1)}h (< 6h cliff) — capped at 39`,
    });
    capped = Math.min(capped, 39);
  }

  const below40 = components.filter((c) => c.score != null && c.score < 40);
  if (below40.length > 0) {
    capsApplied.push({
      limit: 49,
      reason: `${below40.map((c) => c.label).join(' & ')} below 40 — capped at 49`,
    });
    capped = Math.min(capped, 49);
  }

  if (jeopardyFlags.length > 0) {
    capsApplied.push({
      limit: 59,
      reason: `Jeopardy flag active (${jeopardyFlags[0]}) — capped at 59`,
    });
    capped = Math.min(capped, 59);
  }

  const band40to59 = components.filter(
    (c) => c.score != null && c.score >= 40 && c.score <= 59
  );
  if (band40to59.length > 0) {
    capsApplied.push({
      limit: 69,
      reason: `${band40to59.map((c) => c.label).join(' & ')} in 40–59 range — capped at 69`,
    });
    capped = Math.min(capped, 69);
  }

  // Tweak #2: Missing sleep or HRV caps total at 79 (top of Good) to prevent false "High" confidence
  if (sleepScoreVal == null || hrvScoreVal == null) {
    const missingKey = [
      sleepScoreVal == null ? 'Sleep' : null,
      hrvScoreVal == null ? 'HRV' : null,
    ]
      .filter(Boolean)
      .join(' & ');
    capsApplied.push({
      limit: 79,
      reason: `${missingKey} missing — capped at 79 (Good)`,
    });
    capped = Math.min(capped, 79);
  }

  // Feel veto & volume-driven soreness cap: never print "High" (>= 80) to a tired athlete
  const legsFeel = todayWell?.morningFeel ?? null;
  const overallFeel = todayWell?.morningOverall ?? null;
  if (legsFeel === 'leaden' || overallFeel === 'rough') {
    const reasonTag = [
      legsFeel === 'leaden' ? 'legs leaden' : null,
      overallFeel === 'rough' ? 'overall rough' : null,
    ]
      .filter(Boolean)
      .join(' & ');
    capsApplied.push({
      limit: 64,
      reason: `Morning check-in (${reasonTag}) — capped at 64 (Moderate)`,
    });
    capped = Math.min(capped, 64);
  } else if (
    legsFeel === 'heavy' ||
    overallFeel === 'flat' ||
    (sorenessWindow?.active && (sorenessWindow.isPeakDay || sorenessWindow.windowDays >= 3))
  ) {
    const capReason =
      legsFeel === 'heavy' || overallFeel === 'flat'
        ? `Morning check-in (${[legsFeel === 'heavy' ? 'legs heavy' : null, overallFeel === 'flat' ? 'overall flat' : null].filter(Boolean).join(' & ')}) — capped at 74 (Good)`
        : `${sorenessWindow!.label} — capped at 74 (Good)`;
    capsApplied.push({
      limit: 74,
      reason: capReason,
    });
    capped = Math.min(capped, 74);
  }

  const score = clamp(Math.round(capped), 0, 100);
  const { band, label: bandLabel } = classifyResourcesBand(score);

  const baselineDays = Math.max(hrv30d.length, rhr30d.length);
  const confidence: ResourcesConfidence =
    missingInputs.length > 0
      ? 'partial'
      : baselineDays < 14
        ? 'calibrating'
        : 'full';

  return {
    date: targetDate,
    score,
    rawScore,
    band,
    bandLabel,
    confidence,
    missingInputs,
    capsApplied,
    jeopardyFlags,
    components,
    yesterdaySteps: {
      date: yesterdayDate,
      totalSteps: yestStepInfo.total,
      activityStepsSubtracted: yestStepInfo.sub,
      nonActivitySteps: yestStepInfo.nonAct,
      medianNonActivitySteps: medianNonActSteps != null ? Math.round(medianNonActSteps) : null,
      stepPenalty,
    },
    sorenessWindow,
    sleepOverride,
    isHardDay: todayWorkouts.some(isHardSessionForLoad),
  };
}

/**
 * Estimates planned end-of-day resource cost summing ALL planned sessions for today
 * (both cycling and strength if both are prescribed, never just whichever renders first).
 */
export function computeResourcesProjection(
  morningScore: number,
  nextWorkout: NextWorkoutRecommendation | null | undefined
): ResourcesProjection | null {
  if (!nextWorkout) return null;

  const sessions: Array<{ label: string; cost: number }> = [];

  // 1) Cycling session cost
  const cyc = nextWorkout.cycling;
  if (cyc.intensityTag !== 'rest') {
    let rideCost = 12;
    let shortName = 'Z2 ride';
    if (cyc.intensityTag === 'recovery') {
      rideCost = 5;
      shortName = 'easy spin';
    } else if (cyc.intensityTag === 'intensity') {
      rideCost = 22; // ~85-90 TSS / 4
      shortName = 'quality ride';
    } else if (cyc.intensityTag === 'tempo') {
      rideCost = 18; // ~72 TSS / 4
      shortName = 'tempo ride';
    } else {
      rideCost = 14; // ~55 TSS / 4
      shortName = 'Zone 2 ride';
    }
    sessions.push({ label: shortName, cost: rideCost });
  }

  // 2) Strength session cost (summed alongside ride if both are prescribed!)
  const str = nextWorkout.strength;
  if (str.intensityTag === 'strength') {
    const isLegs = /lower|leg|full/i.test(str.title);
    sessions.push({
      label: isLegs ? 'leg strength' : 'upper strength',
      cost: isLegs ? 18 : 10,
    });
  }

  const totalPlannedCost = sessions.reduce((s, item) => s + item.cost, 0);
  const projectedEndOfDay = clamp(Math.round(morningScore - totalPlannedCost), 0, 100);
  const sessionDesc =
    sessions.length > 0
      ? sessions.map((s) => s.label).join(' + ')
      : 'rest day';
  const summaryLabel = `${morningScore} → ~${projectedEndOfDay} after today's ${sessionDesc} (est.)`;
  const lowTomorrowWarning =
    projectedEndOfDay < 35
      ? `Projected end-of-day (${projectedEndOfDay}) dips below 35 — tomorrow will likely start low; consider trimming today's dose.`
      : null;

  return {
    morningScore,
    projectedEndOfDay,
    totalPlannedCost,
    sessions,
    summaryLabel,
    lowTomorrowWarning,
  };
}

/**
 * Computes the Morning Resources Score (0-100) for today (in profile.timezone),
 * plus 28-day historical scores with hard-session markers and 7-day trend delta.
 */
export function computeMorningResources(params: {
  allWorkouts: WorkoutSummary[];
  pmc: PmcPoint[];
  profile: ProfileSnapshot;
  wellnessEntries: DailyWellness[];
  referenceDate?: string;
}): MorningResourcesSummary {
  const { allWorkouts, pmc, profile, wellnessEntries } = params;
  const timezone = profile.timezone?.trim() || DEFAULT_TIMEZONE;
  const targetDate = params.referenceDate
    ? toLocalIsoDate(params.referenceDate, timezone)
    : todayInTimezone(timezone);

  const workoutsByLocalDate = new Map<string, WorkoutSummary[]>();
  for (const w of allWorkouts) {
    if (w.isCroppedSubset) continue;
    const localDate = toLocalIsoDate(w.startedAt, timezone);
    const list = workoutsByLocalDate.get(localDate) ?? [];
    list.push(w);
    workoutsByLocalDate.set(localDate, list);
  }

  const sortedWellness = [...wellnessEntries].sort((a, b) => (a.date < b.date ? -1 : 1));
  const wellnessByDate = new Map<string, DailyWellness>();
  for (const w of sortedWellness) {
    wellnessByDate.set(w.date, w);
  }

  const pmcByDate = new Map<string, PmcPoint>();
  for (const p of pmc) {
    pmcByDate.set(p.date, p);
  }

  // Evaluate 28-day history ending on targetDate
  const history28d: ResourcesHistoryPoint[] = [];
  let todayEval: DayResourcesEvaluation | null = null;

  for (let offset = 27; offset >= 0; offset--) {
    const d = addDaysIso(targetDate, -offset);
    const hasAnyDataForDay =
      wellnessByDate.has(d) ||
      workoutsByLocalDate.has(addDaysIso(d, -1)) ||
      pmcByDate.has(d) ||
      offset === 0;

    if (!hasAnyDataForDay) {
      history28d.push({
        date: d,
        score: null,
        band: null,
        isHardDay: (workoutsByLocalDate.get(d) ?? []).some(isHardSessionForLoad),
        nonActivitySteps: null,
      });
      continue;
    }

    const ev = evaluateResourcesForDate({
      targetDate: d,
      workoutsByLocalDate,
      wellnessByDate,
      sortedWellness,
      pmcByDate,
      profile,
    });
    if (offset === 0) todayEval = ev;

    history28d.push({
      date: d,
      score: ev.score,
      band: ev.band,
      isHardDay: ev.isHardDay,
      nonActivitySteps: ev.yesterdaySteps.nonActivitySteps,
    });
  }

  const current =
    todayEval ??
    evaluateResourcesForDate({
      targetDate,
      workoutsByLocalDate,
      wellnessByDate,
      sortedWellness,
      pmcByDate,
      profile,
    });

  // 7-day rolling average (prior 7 days excluding today if available, else including today)
  const prior7Scores = history28d
    .slice(-8, -1)
    .map((h) => h.score)
    .filter((v): v is number => v != null);
  const avg7d =
    prior7Scores.length > 0
      ? Math.round(prior7Scores.reduce((a, b) => a + b, 0) / prior7Scores.length)
      : null;
  const trendDelta7d = avg7d != null ? current.score - avg7d : null;

  return {
    date: current.date,
    timezone,
    score: current.score,
    rawScore: current.rawScore,
    band: current.band,
    bandLabel: current.bandLabel,
    trendDelta7d,
    avg7d,
    confidence: current.confidence,
    missingInputs: current.missingInputs,
    capsApplied: current.capsApplied,
    jeopardyFlags: current.jeopardyFlags,
    components: current.components,
    yesterdaySteps: current.yesterdaySteps,
    sorenessWindow: current.sorenessWindow,
    sleepOverride: current.sleepOverride,
    projection: null,
    history28d,
  };
}
