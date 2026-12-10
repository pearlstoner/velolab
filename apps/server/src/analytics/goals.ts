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

/**
 * Computes the "Stronger · Fitter · Lighter" Goals summary from stored profile snapshots,
 * Intervals.icu daily wellness weight entries, and clean (validated) strength lift sets.
 */
export function computeGoalsSummary(params: {
  currentProfile: ProfileSnapshot;
  profileSnapshots: ProfileSnapshot[];
  allWorkouts: WorkoutSummary[];
  wellnessEntries: DailyWellness[];
}): GoalsSummary {
  const { currentProfile, profileSnapshots, allWorkouts, wellnessEntries } = params;

  // 1) Weight series (Intervals.icu wellness + profile snapshots, deduplicated by date)
  const weightByDate = new Map<string, { weightKg: number; source: 'wellness' | 'profile' }>();
  for (const snap of [...profileSnapshots].sort((a, b) =>
    a.effectiveDate < b.effectiveDate ? -1 : 1
  )) {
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

  // 3) W/kg headline & decomposition (watts gained vs. kilos lost)
  const currentWPerKg =
    currentWeightKg > 0 ? round(currentProfile.ftpWatts / currentWeightKg, 2) : 0;
  const sortedSnaps = [...profileSnapshots].sort((a, b) =>
    a.effectiveDate < b.effectiveDate ? -1 : 1
  );
  // Skip the untouched 2020-01-01 default 250W/75kg row if real snapshots exist
  const realSnaps = sortedSnaps.filter(
    (s) => !(s.effectiveDate === '2020-01-01' && s.ftpWatts === 250 && s.weightKg === 75)
  );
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
    const cleanStats = computeCleanStrengthStats(s.strengthExercises);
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
    .sort((a, b) => b.sessionCount - a.sessionCount || (b.latestWeightKg ?? 0) - (a.latestWeightKg ?? 0))
    .slice(0, 4);

  return {
    currentWeightKg,
    earliestWeightKg,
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
