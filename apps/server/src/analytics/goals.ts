import {
  computeCleanStrengthStats,
  getNormalizedSets,
  isPlausibleStrengthSet,
  type DailyWellness,
  type GoalsSummary,
  type MuscleGroup,
  type ProfileSnapshot,
  type WorkoutSummary,
} from '@velolab/shared';

function round(n: number, decimals = 2): number {
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
}

function isPlaceholderSnapshot(snap: ProfileSnapshot): boolean {
  const note = (snap.notes ?? '').toLowerCase();
  if (snap.effectiveDate === '2020-01-01' && snap.ftpWatts === 250 && snap.weightKg === 75) {
    return true;
  }
  if (note.includes('initial default profile')) {
    return true;
  }
  if (
    (snap.effectiveDate === '2026-10-01' && snap.ftpWatts === 245 && snap.weightKg === 76) ||
    note.includes('base block starting test')
  ) {
    return true;
  }
  return false;
}

const LOWER_COMPOUND_RE =
  /\b(squat|deadlift|rdl|romanian|leg press|lunge|split squat|hip thrust|step[- ]?up|trap bar)\b/i;
const UPPER_COMPOUND_RE =
  /\b(bench|chest press|incline press|row|pulldown|pull[- ]?up|chin[- ]?up|overhead press|shoulder press|military press|dip|dips|push[- ]?up)\b/i;
const ISOLATION_RE =
  /\b(curl|lateral raise|front raise|rear delt|fly|flye|extension|kickback|pushdown|calf|shrug|crunch|wrist|abductor|adductor)\b/i;

function compoundLiftPriority(name: string): number {
  if (ISOLATION_RE.test(name)) return 0;
  if (LOWER_COMPOUND_RE.test(name)) return 3;
  if (UPPER_COMPOUND_RE.test(name)) return 2;
  return 1;
}

/**
 * Computes the "Stronger · Fitter · Lighter" Goals summary from stored profile snapshots,
 * Intervals.icu daily wellness weight entries, and clean (validated) strength lift sets.
 */
export function computeGoalsSummary(params: {
  currentProfile: ProfileSnapshot;
  profileSnapshots: ProfileSnapshot[];
  allWorkouts: WorkoutSummary[];
  wellnessEntries: DailyWellness[];
  targetWeightKg?: number | null;
  referenceDate?: string;
}): GoalsSummary {
  const {
    currentProfile,
    profileSnapshots,
    allWorkouts,
    wellnessEntries,
    targetWeightKg = 77.1,
    referenceDate,
  } = params;

  const realSnaps = [...profileSnapshots]
    .filter((s) => !isPlaceholderSnapshot(s))
    .sort((a, b) => (a.effectiveDate < b.effectiveDate ? -1 : 1));

  // 1) Weight series (real profile snapshots + Intervals.icu wellness, deduplicated by date)
  const weightByDate = new Map<string, { weightKg: number; source: 'wellness' | 'profile' }>();
  for (const snap of realSnaps) {
    if (snap.weightKg > 30 && snap.weightKg < 250) {
      weightByDate.set(snap.effectiveDate, { weightKg: round(snap.weightKg, 1), source: 'profile' });
    }
  }
  for (const w of wellnessEntries) {
    if (w.weightKg != null && w.weightKg > 30 && w.weightKg < 250) {
      weightByDate.set(w.date, { weightKg: round(w.weightKg, 1), source: 'wellness' });
    }
  }

  const weightSeries = Array.from(weightByDate.entries())
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([date, info]) => ({ date, weightKg: info.weightKg, source: info.source }));

  const latestWeightPt = weightSeries[weightSeries.length - 1] ?? null;
  const currentWeightKg = latestWeightPt?.weightKg ?? currentProfile.weightKg;
  const latestScalePt =
    [...weightSeries].reverse().find((p) => p.source === 'wellness') ?? latestWeightPt;
  const lastWeighInDate = latestScalePt?.date ?? null;
  const refIso = referenceDate ?? new Date().toISOString().slice(0, 10);
  const daysSinceWeighIn =
    lastWeighInDate != null
      ? Math.round(
          (new Date(`${refIso}T00:00:00Z`).getTime() -
            new Date(`${lastWeighInDate}T00:00:00Z`).getTime()) /
            86400000
        )
      : 999;
  const weighInDue = daysSinceWeighIn >= 7;
  const earliestWeightPt = weightSeries.length >= 2 ? weightSeries[0] : null;
  const earliestWeightKg = earliestWeightPt?.weightKg ?? null;
  const weightDeltaKg =
    earliestWeightKg != null ? round(currentWeightKg - earliestWeightKg, 2) : null;

  let weeklyRateKg: number | null = null;
  let weightRateStatus: GoalsSummary['weightRateStatus'] = 'insufficient_data';
  if (earliestWeightPt && latestWeightPt) {
    const spanDays =
      (new Date(`${latestWeightPt.date}T00:00:00Z`).getTime() -
        new Date(`${earliestWeightPt.date}T00:00:00Z`).getTime()) /
      86400000;
    if (spanDays >= 7) {
      weeklyRateKg = round((currentWeightKg - earliestWeightPt.weightKg) / (spanDays / 7), 2);
      if (weeklyRateKg < -0.5) weightRateStatus = 'too_fast';
      else if (weeklyRateKg <= -0.1) weightRateStatus = 'on_target';
      else if (weeklyRateKg > 0.15) weightRateStatus = 'gaining';
      else weightRateStatus = 'stable';
    }
  }

  // 2) Evidence-based daily protein target (~1.6 g/kg/day for Masters muscle preservation)
  const dailyProteinTargetGrams = Math.round(currentWeightKg * 1.6);

  // 3) W/kg headline & decomposition (watts gained vs. kilos lost) — ONLY from real snapshots
  const currentWPerKg =
    currentWeightKg > 0 ? round(currentProfile.ftpWatts / currentWeightKg, 2) : 0;
  const baseSnap = realSnaps.length >= 2 ? realSnaps[0] : null;

  let earliestWPerKg: number | null = null;
  let wPerKgFromWatts: number | null = null;
  let wPerKgFromWeight: number | null = null;
  if (baseSnap && baseSnap.weightKg > 0 && currentWeightKg > 0) {
    earliestWPerKg = round(baseSnap.ftpWatts / baseSnap.weightKg, 2);
    wPerKgFromWatts = round((currentProfile.ftpWatts - baseSnap.ftpWatts) / baseSnap.weightKg, 2);
    wPerKgFromWeight = round(
      currentProfile.ftpWatts / currentWeightKg - currentProfile.ftpWatts / baseSnap.weightKg,
      2
    );
  }

  // 4) Clean strength lift progression + total flagged set count
  let flaggedStrengthSetCount = 0;
  const byLift = new Map<
    string,
    {
      name: string;
      muscleGroup: MuscleGroup;
      sessions: Array<{ weightKg: number | null; reps: number }>;
    }
  >();

  const strengthChrono = allWorkouts
    .filter((w) => !w.isCroppedSubset && w.workoutType === 'strength')
    .sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1));

  for (const s of strengthChrono) {
    const cleanStats = computeCleanStrengthStats(s.strengthExercises, {
      bodyweightKg: s.weightUsedKg > 0 ? s.weightUsedKg : currentProfile.weightKg,
    });
    flaggedStrengthSetCount += cleanStats.flaggedSets.length;

    for (const ex of s.strengthExercises) {
      const cleanName = ex.name.trim();
      if (!cleanName) continue;
      const validSets = getNormalizedSets(ex).filter(
        (st) => isPlausibleStrengthSet(st.reps, st.weightKg).valid
      );
      if (validSets.length === 0) continue;

      let top = validSets[0];
      for (const st of validSets) {
        const w = st.weightKg ?? 0;
        const topW = top.weightKg ?? 0;
        if (w > topW || (w === topW && st.reps > top.reps)) {
          top = st;
        }
      }
      const key = cleanName.toLowerCase();
      const entry = byLift.get(key) ?? {
        name: cleanName,
        muscleGroup: ex.muscleGroup,
        sessions: [],
      };
      entry.sessions.push({ weightKg: top.weightKg, reps: top.reps });
      byLift.set(key, entry);
    }
  }

  const topLifts = Array.from(byLift.values())
    .map((item) => {
      const first = item.sessions[0];
      const latest = item.sessions[item.sessions.length - 1];
      const deltaWeightKg =
        item.sessions.length >= 2 && latest.weightKg != null && first.weightKg != null
          ? round(latest.weightKg - first.weightKg, 1)
          : null;
      return {
        name: item.name,
        muscleGroup: item.muscleGroup,
        latestWeightKg: latest.weightKg,
        latestReps: latest.reps,
        deltaWeightKg,
        sessionCount: item.sessions.length,
      };
    })
    .sort(
      (a, b) =>
        compoundLiftPriority(b.name) - compoundLiftPriority(a.name) ||
        b.sessionCount - a.sessionCount ||
        (b.latestWeightKg ?? 0) - (a.latestWeightKg ?? 0)
    )
    .slice(0, 4);

  return {
    currentWeightKg,
    earliestWeightKg,
    targetWeightKg: targetWeightKg != null && targetWeightKg > 30 ? round(targetWeightKg, 1) : null,
    lastWeighInDate,
    weighInDue,
    weightDeltaKg,
    weeklyRateKg,
    weightRateStatus,
    weightSeries,
    dailyProteinTargetGrams,
    currentWPerKg,
    earliestWPerKg,
    wPerKgFromWatts,
    wPerKgFromWeight,
    topLifts,
    flaggedStrengthSetCount,
  };
}
