import type {
  StrengthExercise,
  StrengthSessionType,
  StrengthSetDetail,
  StrengthVolumeLoadEstimate,
  UnitSystem,
  WorkoutLoadSuggestion,
  WorkoutSummary,
} from './types.js';
import { kgToLb } from './units.js';

export const MAX_PLAUSIBLE_REPS = 50;
export const MAX_PLAUSIBLE_WEIGHT_KG = 500;
/** Fallback bodyweight (83.46 kg ≈ 184 lb) when neither workout nor profile provides one */
export const DEFAULT_BODYWEIGHT_KG = 83.46;

export const TYPICAL_STRENGTH_BASE_TSS: Record<StrengthSessionType, number> = {
  legs: 25,
  full_body: 24,
  upper: 18,
  core: 12,
  general: 20,
};

/** Fallback reference tonnage (kg) when the athlete has no prior sessions of that type yet */
const COLD_START_REFERENCE_TONNAGE_KG: Record<StrengthSessionType, number> = {
  legs: 10200, // ~22,500 lb
  full_body: 9000,
  upper: 6000,
  core: 2500,
  general: 7000,
};

export interface FlaggedStrengthSet {
  exerciseName: string;
  setIndex: number;
  reps: number;
  weightKg: number | null;
  reason: string;
}

export interface CleanStrengthStats {
  totalCleanSets: number;
  totalCleanVolumeKg: number;
  cleanRepsList: number[];
  flaggedSets: FlaggedStrengthSet[];
  bodyweightUsedKg: number;
  bodyweightSetCount: number;
}

export interface CleanStrengthOptions {
  /** Athlete bodyweight in kg used for bodyweight sets (weightKg == null). Never 0 or null in math. */
  bodyweightKg?: number | null;
}

function round(v: number, digits = 1): number {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

export function resolveBodyweightKg(bodyweightKg?: number | null): number {
  if (bodyweightKg != null && Number.isFinite(bodyweightKg) && bodyweightKg >= 35 && bodyweightKg <= 250) {
    return bodyweightKg;
  }
  return DEFAULT_BODYWEIGHT_KG;
}

export function isPlausibleStrengthSet(reps: number, weightKg: number | null): {
  valid: boolean;
  reason?: string;
} {
  if (!Number.isFinite(reps) || reps < 1 || reps > MAX_PLAUSIBLE_REPS) {
    return { valid: false, reason: `Implausible reps (${reps}; expected 1–${MAX_PLAUSIBLE_REPS})` };
  }
  if (
    weightKg != null &&
    (!Number.isFinite(weightKg) || weightKg < 0 || weightKg > MAX_PLAUSIBLE_WEIGHT_KG)
  ) {
    return {
      valid: false,
      reason: `Implausible weight (${Math.round(weightKg)} kg; expected 0–${MAX_PLAUSIBLE_WEIGHT_KG} kg)`,
    };
  }
  return { valid: true };
}

export function getNormalizedSets(ex: StrengthExercise): StrengthSetDetail[] {
  if (ex.setDetails && ex.setDetails.length > 0) return ex.setDetails;
  const count = Math.max(1, Math.min(20, Math.round(ex.sets || 1)));
  return Array.from({ length: count }, () => ({
    reps: ex.reps,
    weightKg: ex.weightKg,
  }));
}

export function effectiveSetLoadKg(
  ex: StrengthExercise,
  set: StrengthSetDetail,
  fallbackBodyweightKg?: number | null
): number {
  const bw = resolveBodyweightKg(ex.bodyweightKg ?? fallbackBodyweightKg);
  if (ex.isBodyweight) {
    const added =
      set.weightKg != null && Number.isFinite(set.weightKg) && set.weightKg > 0
        ? set.weightKg
        : 0;
    return Math.round((bw + added) * 10) / 10;
  }
  if (set.weightKg != null && Number.isFinite(set.weightKg) && set.weightKg > 0) {
    return set.weightKg;
  }
  // Bodyweight default: null or 0 weight uses profile bodyweight — never 0, never null
  return Math.round(bw * 10) / 10;
}

/**
 * Evaluates a workout's strength exercises, excluding any implausible sets (e.g. 1,212 reps)
 * from volume and rep-average calculations while reporting them cleanly for user review.
 *
 * Honors bodyweight (bodyweightKg + added load) and unilateral per-side (×2 sides) conventions.
 * Bodyweight sets (`weightKg == null` or `0`) use profile bodyweight by default — never 0,
 * never null in the volume maths.
 */
export function computeCleanStrengthStats(
  exercises: StrengthExercise[],
  optionsOrBw?: CleanStrengthOptions | number | null
): CleanStrengthStats {
  const rawBw =
    typeof optionsOrBw === 'number' || optionsOrBw == null
      ? optionsOrBw
      : optionsOrBw.bodyweightKg;
  const bwKg = resolveBodyweightKg(rawBw);
  let totalCleanSets = 0;
  let totalCleanVolumeKg = 0;
  let bodyweightSetCount = 0;
  const cleanRepsList: number[] = [];
  const flaggedSets: FlaggedStrengthSet[] = [];

  for (const ex of exercises) {
    const sets = getNormalizedSets(ex);
    const sideMultiplier = ex.isUnilateral ? 2 : 1;
    sets.forEach((s, idx) => {
      const effLoad = effectiveSetLoadKg(ex, s, bwKg);
      const check = isPlausibleStrengthSet(s.reps, effLoad);
      if (!check.valid) {
        flaggedSets.push({
          exerciseName: ex.name || 'Exercise',
          setIndex: idx + 1,
          reps: s.reps,
          weightKg: effLoad,
          reason: check.reason ?? 'Implausible set value',
        });
        return;
      }
      totalCleanSets += 1;
      cleanRepsList.push(s.reps);
      if (ex.isBodyweight || s.weightKg == null || s.weightKg <= 0) {
        bodyweightSetCount += 1;
      }
      if (effLoad > 0) {
        totalCleanVolumeKg += s.reps * effLoad * sideMultiplier;
      }
    });
  }

  return {
    totalCleanSets,
    totalCleanVolumeKg: round(totalCleanVolumeKg, 1),
    cleanRepsList,
    flaggedSets,
    bodyweightUsedKg: round(bwKg, 2),
    bodyweightSetCount,
  };
}

/**
 * Classifies a strength session by its documented muscle groups.
 * Note: A leg day that includes Deadlifts (tagged `full_body`) plus Squats/Leg Press (`legs`)
 * classifies as `legs` rather than `full_body`, unless upper-body work is also present.
 */
export function classifyStrengthSessionType(exercises: StrengthExercise[]): StrengthSessionType {
  if (!exercises || exercises.length === 0) return 'general';
  const groups = new Set(exercises.map((e) => e.muscleGroup));
  const hasLegs = groups.has('legs');
  const hasUpper = groups.has('upper');
  const hasFullBody = groups.has('full_body');
  const hasCore = groups.has('core');

  if (hasLegs && hasUpper) return 'full_body';
  if (hasLegs) return 'legs';
  if (hasFullBody && !hasUpper) return 'full_body';
  if (hasFullBody && hasUpper) return 'full_body';
  if (hasUpper) return 'upper';
  if (hasCore) return 'core';
  return 'general';
}

export function isLegDominantStrengthSession(w: Pick<WorkoutSummary, 'workoutType' | 'strengthExercises'>): boolean {
  if (w.workoutType !== 'strength') return false;
  if (!w.strengthExercises || w.strengthExercises.length === 0) return false;
  const t = classifyStrengthSessionType(w.strengthExercises);
  return t === 'legs' || t === 'full_body';
}

export function strengthSessionTypeLabel(type: StrengthSessionType): string {
  switch (type) {
    case 'legs':
      return 'leg days';
    case 'upper':
      return 'upper-body sessions';
    case 'full_body':
      return 'full-body sessions';
    case 'core':
      return 'core sessions';
    default:
      return 'strength sessions';
  }
}

/**
 * Computes the rolling typical (median) tonnage in kg for a given strength session type
 * from the athlete's own history (up to the 10 most recent prior sessions of that type).
 */
export function computeTypicalStrengthTonnageKg(
  historyWorkouts: WorkoutSummary[],
  sessionType: StrengthSessionType,
  options?: {
    excludeWorkoutId?: number;
    beforeDateIso?: string;
    fallbackBodyweightKg?: number | null;
    maxSessions?: number;
  }
): { typicalVolumeKg: number | null; sampleCount: number } {
  const maxSessions = options?.maxSessions ?? 10;
  const matching = historyWorkouts
    .filter((w) => {
      if (w.isCroppedSubset || w.workoutType !== 'strength') return false;
      if (options?.excludeWorkoutId != null && w.id === options.excludeWorkoutId) return false;
      if (options?.beforeDateIso && w.startedAt > options.beforeDateIso) return false;
      if (!w.strengthExercises || w.strengthExercises.length === 0) return false;
      return classifyStrengthSessionType(w.strengthExercises) === sessionType;
    })
    .sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1))
    .slice(0, maxSessions);

  const volumes: number[] = [];
  for (const w of matching) {
    const bw = w.weightUsedKg > 0 ? w.weightUsedKg : options?.fallbackBodyweightKg;
    const stats = computeCleanStrengthStats(w.strengthExercises, { bodyweightKg: bw });
    if (stats.totalCleanSets > 0 && stats.totalCleanVolumeKg > 0) {
      volumes.push(stats.totalCleanVolumeKg);
    }
  }

  const med = median(volumes);
  return {
    typicalVolumeKg: med != null ? round(med, 1) : null,
    sampleCount: volumes.length,
  };
}

/**
 * Checks whether a workout's logged RPE is plausible enough to use in load estimation.
 * Guards against known bad entries (e.g., RPE 10 on an easy ride or RPE 1 on a heavy leg day).
 */
export function assessRpePlausibility(w: Pick<WorkoutSummary, 'workoutType' | 'rpe' | 'intensityFactor' | 'avgHr' | 'lthrUsed' | 'strengthExercises'>): {
  usable: boolean;
  rpe: number | null;
  warning: string | null;
} {
  if (w.rpe == null || !Number.isFinite(w.rpe) || w.rpe < 1 || w.rpe > 10) {
    return {
      usable: false,
      rpe: null,
      warning: 'Session RPE is not logged yet — enter how hard it felt (1–10) to refine the estimate.',
    };
  }
  const rpe = Math.round(w.rpe);
  if (w.workoutType !== 'strength' && w.workoutType !== 'hike') {
    if (rpe >= 9 && w.intensityFactor != null && w.intensityFactor < 0.72) {
      return {
        usable: false,
        rpe,
        warning: `Logged RPE ${rpe}/10 looks unusually high for an easy ride (IF ${w.intensityFactor.toFixed(2)}) — confirm RPE before using it.`,
      };
    }
  } else if (w.workoutType === 'strength') {
    if (rpe === 10 || rpe <= 2) {
      return {
        usable: false,
        rpe,
        warning: `Logged RPE ${rpe}/10 looks extreme for a strength session — confirm RPE before using it.`,
      };
    }
  }
  return { usable: true, rpe, warning: null };
}

function formatTonnage(kg: number, units: UnitSystem): string {
  if (units === 'imperial') {
    return `${Math.round(kgToLb(kg)).toLocaleString('en-US')} lb`;
  }
  return `${Math.round(kg).toLocaleString('en-US')} kg`;
}

/**
 * Volume-based strength load estimator (Feature 2).
 *
 * Formula (transparent, no silent auto-tuning):
 *   estimatedTss = clamp(baseTss * M_vol * M_dur * M_rpe, 8, 65)
 *
 * Where:
 *   - baseTss: calibrated per session type (legs = 25, full_body = 24, upper = 18, core = 12, general = 20)
 *   - M_vol:   (tonnage / typicalTonnage)^0.75 (clamped ratio 0.50..1.60); falls back to cold-start
 *              reference tonnage with exponent 0.65 when no prior sessions of that type exist
 *   - M_dur:   (effectiveDurationMin / 55)^0.35 (clamped ratio 0.65..1.35)
 *   - M_rpe:   1 + (rpe - 7.5) * 0.06 when RPE is present and plausible (3..9); otherwise 1.0
 *
 * HR is used only as a supporting diagnostic signal to detect truncated/missing HR recordings.
 */
export function estimateStrengthVolumeLoad(
  workout: WorkoutSummary,
  historyWorkouts: WorkoutSummary[],
  options?: {
    bodyweightKg?: number | null;
    units?: UnitSystem;
    overrideDurationSec?: number | null;
    overrideRpe?: number | null;
  }
): StrengthVolumeLoadEstimate | null {
  if (workout.workoutType !== 'strength') return null;
  if (!workout.strengthExercises || workout.strengthExercises.length === 0) return null;

  const units = options?.units ?? 'imperial';
  const bwKg = resolveBodyweightKg(
    options?.bodyweightKg ?? (workout.weightUsedKg > 0 ? workout.weightUsedKg : null)
  );
  const stats = computeCleanStrengthStats(workout.strengthExercises, { bodyweightKg: bwKg });
  if (stats.totalCleanSets === 0 || stats.totalCleanVolumeKg <= 0) return null;

  const sessionType = classifyStrengthSessionType(workout.strengthExercises);
  const { typicalVolumeKg, sampleCount } = computeTypicalStrengthTonnageKg(
    historyWorkouts,
    sessionType,
    {
      excludeWorkoutId: workout.id,
      fallbackBodyweightKg: bwKg,
    }
  );

  // Implied session duration from set count (~3.5 min per working set incl. warm-up/rest)
  const impliedDurationSec = Math.max(1200, stats.totalCleanSets * 210);
  const explicitDurationSec =
    options?.overrideDurationSec ?? workout.loadOverrideDurationSec ?? null;

  const baseTss = TYPICAL_STRENGTH_BASE_TSS[sessionType];
  let volumeRatio: number | null = null;
  let mVol = 1;
  if (typicalVolumeKg != null && typicalVolumeKg > 0) {
    volumeRatio = round(stats.totalCleanVolumeKg / typicalVolumeKg, 2);
    mVol = clamp(volumeRatio, 0.5, 1.6) ** 0.75;
  } else {
    const refKg = COLD_START_REFERENCE_TONNAGE_KG[sessionType];
    const coldRatio = clamp(stats.totalCleanVolumeKg / refKg, 0.6, 1.5);
    mVol = coldRatio ** 0.65;
  }

  const rpeCheck =
    options?.overrideRpe != null
      ? { usable: options.overrideRpe >= 3 && options.overrideRpe <= 9, rpe: Math.round(options.overrideRpe), warning: null }
      : assessRpePlausibility(workout);

  // Detect missing or incomplete HR recording
  const noHrRecorded = workout.avgHr == null && workout.maxHr == null;
  const durationShortVsSets =
    stats.totalCleanSets >= 6 && workout.durationSec > 0 && workout.durationSec < impliedDurationSec * 0.78;
  const prelimTss = baseTss * mVol;
  // Branch #3: restricted to legs/full-body sessions or RPE >= 7 so calm upper-body/core days don't false-alarm
  const highDemandSession =
    sessionType === 'legs' ||
    sessionType === 'full_body' ||
    (rpeCheck.usable && (rpeCheck.rpe ?? 0) >= 7);
  const hrTssImplausiblyLow =
    highDemandSession &&
    stats.totalCleanSets >= 6 &&
    workout.tssSource === 'hr' &&
    (workout.tss ?? 0) < Math.min(15, prelimTss * 0.55);

  const dismissedByUser = Boolean(workout.hrWarningDismissedAt);
  const hrLooksTruncated =
    !dismissedByUser && (noHrRecorded || durationShortVsSets || hrTssImplausiblyLow);
  const hrWarning = noHrRecorded
    ? 'No heart rate recorded — load estimated from documented exercises.'
    : hrLooksTruncated
      ? 'Heart rate looks incomplete for this session — load estimated from documented exercises.'
      : null;

  const useImpliedDuration =
    !(explicitDurationSec != null && explicitDurationSec > 0) &&
    ((hrLooksTruncated && impliedDurationSec > workout.durationSec) || workout.durationSec <= 0);
  const durationSecUsed =
    explicitDurationSec != null && explicitDurationSec > 0
      ? explicitDurationSec
      : useImpliedDuration
        ? impliedDurationSec
        : Math.max(600, workout.durationSec);

  const durationMin = durationSecUsed / 60;
  const mDur = clamp(durationMin / 55, 0.65, 1.35) ** 0.35;
  const mRpe = rpeCheck.usable && rpeCheck.rpe != null ? 1 + (rpeCheck.rpe - 7.5) * 0.06 : 1.0;

  const estimatedTss = round(clamp(baseTss * mVol * mDur * mRpe, 8, 65), 1);

  const volStr = formatTonnage(stats.totalCleanVolumeKg, units);
  const typStr =
    typicalVolumeKg != null
      ? ` vs ${formatTonnage(typicalVolumeKg, units)} typical (${sampleCount} prior ${strengthSessionTypeLabel(sessionType)})`
      : ` (${stats.totalCleanSets} sets)`;
  const durStr = useImpliedDuration
    ? `~${Math.round(durationMin)} min implied from ${stats.totalCleanSets} sets`
    : `${Math.round(durationMin)} min`;
  const rpeStr = rpeCheck.usable && rpeCheck.rpe != null ? `, RPE ${rpeCheck.rpe}` : '';
  const bwStr =
    stats.bodyweightSetCount > 0
      ? ` · includes ${stats.bodyweightSetCount} bodyweight set${stats.bodyweightSetCount === 1 ? '' : 's'} at ${formatTonnage(bwKg, units)}`
      : '';

  const basis = `Estimated from ${volStr}${typStr}, ${durStr}${rpeStr}: ~${Math.round(estimatedTss)} TSS.${bwStr}`;

  return {
    estimatedTss,
    sessionType,
    totalVolumeKg: stats.totalCleanVolumeKg,
    typicalVolumeKg,
    volumeRatio,
    bodyweightUsedKg: stats.bodyweightUsedKg,
    bodyweightSetCount: stats.bodyweightSetCount,
    totalCleanSets: stats.totalCleanSets,
    durationSecUsed: Math.round(durationSecUsed),
    durationIsImplied: useImpliedDuration,
    hrLooksTruncated,
    hrWarning,
    basis,
  };
}

/**
 * Builds a suggested-value helper payload for the Feature 1 load correction UI.
 * Never auto-applied — the user inspects the plain-language basis and confirms.
 */
export function buildWorkoutLoadSuggestion(
  workout: WorkoutSummary,
  historyWorkouts: WorkoutSummary[],
  options?: {
    bodyweightKg?: number | null;
    units?: UnitSystem;
    draftDurationMin?: number | null;
    draftRpe?: number | null;
  }
): WorkoutLoadSuggestion {
  const units = options?.units ?? 'imperial';
  const draftDurationSec =
    options?.draftDurationMin != null && options.draftDurationMin > 0
      ? Math.round(options.draftDurationMin * 60)
      : null;

  const volumeEstimate = estimateStrengthVolumeLoad(workout, historyWorkouts, {
    bodyweightKg: options?.bodyweightKg,
    units,
    overrideDurationSec: draftDurationSec,
    overrideRpe: options?.draftRpe,
  });

  const rpeCheck =
    options?.draftRpe != null && Number.isFinite(options.draftRpe) && options.draftRpe >= 1 && options.draftRpe <= 10
      ? { usable: true, rpe: Math.round(options.draftRpe), warning: null }
      : assessRpePlausibility(workout);

  const suggestedDurationSec =
    draftDurationSec ??
    workout.loadOverrideDurationSec ??
    volumeEstimate?.durationSecUsed ??
    workout.durationSec;

  const durMin = Math.max(1, Math.round(suggestedDurationSec / 60));

  // If this is a strength workout with documented exercises, calibrate against volume + RPE + prior sessions
  if (workout.workoutType === 'strength' && volumeEstimate) {
    if (!rpeCheck.usable) {
      return {
        suggestedTss: volumeEstimate.estimatedTss,
        suggestedDurationSec,
        source: 'volume_estimate',
        basis: volumeEstimate.basis,
        needsRpeInput: true,
        rpeWarning: rpeCheck.warning,
        volumeEstimate,
      };
    }

    const typeLabel = strengthSessionTypeLabel(volumeEstimate.sessionType);
    const durLabel = volumeEstimate.durationIsImplied
      ? `~${durMin} min implied from ${volumeEstimate.totalCleanSets} sets`
      : `${durMin} min`;
    const basis =
      volumeEstimate.typicalVolumeKg != null
        ? `Estimated from ${durLabel} at RPE ${rpeCheck.rpe} and your other ${typeLabel} (${formatTonnage(volumeEstimate.totalVolumeKg, units)} vs ${formatTonnage(volumeEstimate.typicalVolumeKg, units)} typical): ~${Math.round(volumeEstimate.estimatedTss)} TSS.`
        : `Estimated from ${durLabel} at RPE ${rpeCheck.rpe} and ${formatTonnage(volumeEstimate.totalVolumeKg, units)} documented volume: ~${Math.round(volumeEstimate.estimatedTss)} TSS.`;

    return {
      suggestedTss: volumeEstimate.estimatedTss,
      suggestedDurationSec,
      source: 'session_rpe',
      basis,
      needsRpeInput: false,
      rpeWarning: null,
      volumeEstimate,
    };
  }

  // Non-strength workout or strength without exercises: session-RPE calibrated estimate
  if (!rpeCheck.usable || rpeCheck.rpe == null) {
    return {
      suggestedTss: null,
      suggestedDurationSec,
      source: 'session_rpe',
      basis: 'Enter a session RPE (1–10) to calculate a suggested load.',
      needsRpeInput: true,
      rpeWarning: rpeCheck.warning,
      volumeEstimate: null,
    };
  }

  // Calibrate TSS/hr from athlete's other workouts of same type when available
  const peerWorkouts = historyWorkouts.filter(
    (w) =>
      w.id !== workout.id &&
      !w.isCroppedSubset &&
      w.workoutType === workout.workoutType &&
      w.durationSec >= 900 &&
      (w.loadOverrideTss ?? w.tss ?? 0) > 5 &&
      w.rpe != null &&
      w.rpe >= 3 &&
      w.rpe <= 9
  );

  let suggestedTss: number;
  let basis: string;
  if (peerWorkouts.length >= 2) {
    const tssPerRpeMin = median(
      peerWorkouts.map((w) => {
        const tss = w.loadOverrideTss ?? w.tss ?? 0;
        const mins = (w.loadOverrideDurationSec ?? w.durationSec) / 60;
        return tss / (mins * w.rpe!);
      })
    )!;
    suggestedTss = round(clamp(tssPerRpeMin * durMin * rpeCheck.rpe, 5, 350), 1);
    const kind = workout.workoutType === 'strength' ? 'strength sessions' : `${workout.workoutType.replace('_', ' ')} sessions`;
    basis = `Estimated from ${durMin} min at RPE ${rpeCheck.rpe} and your other ${kind}: ~${Math.round(suggestedTss)} TSS.`;
  } else {
    const rpeFactor = (rpeCheck.rpe / 10) ** 1.35 * 75;
    suggestedTss = round(clamp((suggestedDurationSec / 3600) * rpeFactor, 5, 350), 1);
    basis = `Estimated from ${durMin} min at RPE ${rpeCheck.rpe}: ~${Math.round(suggestedTss)} TSS.`;
  }

  return {
    suggestedTss,
    suggestedDurationSec,
    source: 'session_rpe',
    basis,
    needsRpeInput: false,
    rpeWarning: null,
    volumeEstimate: null,
  };
}
