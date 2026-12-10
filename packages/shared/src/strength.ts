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

/**
 * Evaluates a workout's strength exercises, excluding any implausible sets (e.g. 1,212 reps)
 * from volume and rep-average calculations while reporting them cleanly for user review.
 */
export function computeCleanStrengthStats(exercises: StrengthExercise[]): CleanStrengthStats {
  let totalCleanSets = 0;
  let totalCleanVolumeKg = 0;
  const cleanRepsList: number[] = [];
  const flaggedSets: FlaggedStrengthSet[] = [];

  for (const ex of exercises) {
    const sets = getNormalizedSets(ex);
    sets.forEach((s, idx) => {
      const check = isPlausibleStrengthSet(s.reps, s.weightKg);
      if (!check.valid) {
        flaggedSets.push({
          exerciseName: ex.name || 'Exercise',
          setIndex: idx + 1,
          reps: s.reps,
          weightKg: s.weightKg,
          reason: check.reason ?? 'Implausible set value',
        });
        return;
      }
      totalCleanSets += 1;
      cleanRepsList.push(s.reps);
      if (s.weightKg != null && s.weightKg > 0) {
        totalCleanVolumeKg += s.reps * s.weightKg;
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
