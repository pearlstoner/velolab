import type { StrengthExercise, StrengthSetDetail } from './types.js';

export const MAX_PLAUSIBLE_REPS = 50;
export const MAX_PLAUSIBLE_WEIGHT_KG = 500;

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
): number | null {
  if (ex.isBodyweight) {
    const bw = ex.bodyweightKg ?? fallbackBodyweightKg ?? null;
    if (bw != null && bw > 0) {
      const added = set.weightKg != null && Number.isFinite(set.weightKg) && set.weightKg > 0 ? set.weightKg : 0;
      return Math.round((bw + added) * 10) / 10;
    }
    return set.weightKg;
  }
  return set.weightKg;
}

/**
 * Evaluates a workout's strength exercises, excluding any implausible sets (e.g. 1,212 reps)
 * from volume and rep-average calculations while reporting them cleanly for user review.
 * Honors bodyweight (bodyweightKg + added load) and unilateral per-side (×2 sides) conventions.
 */
export function computeCleanStrengthStats(
  exercises: StrengthExercise[],
  fallbackBodyweightKg?: number | null
): CleanStrengthStats {
  let totalCleanSets = 0;
  let totalCleanVolumeKg = 0;
  const cleanRepsList: number[] = [];
  const flaggedSets: FlaggedStrengthSet[] = [];

  for (const ex of exercises) {
    const sets = getNormalizedSets(ex);
    const sideMultiplier = ex.isUnilateral ? 2 : 1;
    sets.forEach((s, idx) => {
      const effLoad = effectiveSetLoadKg(ex, s, fallbackBodyweightKg);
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
      if (effLoad != null && effLoad > 0) {
        totalCleanVolumeKg += s.reps * effLoad * sideMultiplier;
      }
    });
  }

  return {
    totalCleanSets,
    totalCleanVolumeKg,
    cleanRepsList,
    flaggedSets,
  };
}
