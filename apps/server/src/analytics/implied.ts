import type {
  ImpliedFtpEstimate,
  ImpliedProfileMetrics,
  ProfileSnapshot,
  WorkoutSummary,
} from '@velolab/shared';

interface DurationFactor {
  durationSec: number;
  label: string;
  factor: number;
}

const PRIMARY_DURATION_FACTORS: readonly DurationFactor[] = [
  { durationSec: 480, label: '8m', factor: 0.9 },
  { durationSec: 720, label: '12m', factor: 0.92 },
  { durationSec: 1200, label: '20m', factor: 0.95 },
  { durationSec: 1800, label: '30m', factor: 0.97 },
  { durationSec: 3600, label: '60m', factor: 1.0 },
];

const SHORT_FALLBACK_FACTOR: DurationFactor = {
  durationSec: 300,
  label: '5m',
  factor: 0.85,
};

/**
 * Computes multi-duration implied eFTP and observed HR thresholds from a rider's
 * uploaded workouts without requiring a formal FTP test.
 * Prefers real (non-demo) rides when any exist.
 */
export function computeImpliedProfileMetrics(
  workouts: WorkoutSummary[],
  currentProfile: ProfileSnapshot
): ImpliedProfileMetrics {
  const nonCropped = workouts.filter((w) => !w.isCroppedSubset);
  const realRides = nonCropped.filter((w) => !w.isDemo);
  const usedRealRidesOnly = realRides.length > 0;
  const pool = usedRealRidesOnly ? realRides : nonCropped;

  const findBestForFactor = (spec: DurationFactor): ImpliedFtpEstimate | null => {
    let best: ImpliedFtpEstimate | null = null;
    for (const w of pool) {
      const pt = w.mmp.find((m) => m.durationSec === spec.durationSec);
      if (!pt || pt.watts <= 0) continue;
      const impliedFtpWatts = Math.round(pt.watts * spec.factor);
      if (!best || pt.watts > best.peakWatts) {
        best = {
          durationSec: spec.durationSec,
          label: spec.label,
          factor: spec.factor,
          peakWatts: Math.round(pt.watts),
          impliedFtpWatts,
          workoutId: w.id,
          workoutTitle: w.title,
          achievedAt: w.startedAt,
        };
      }
    }
    return best;
  };

  const estimates: ImpliedFtpEstimate[] = [];
  for (const spec of PRIMARY_DURATION_FACTORS) {
    const est = findBestForFactor(spec);
    if (est) estimates.push(est);
  }

  // Fallback to 5m if the user only has very short rides (<8 min)
  if (estimates.length === 0) {
    const shortEst = findBestForFactor(SHORT_FALLBACK_FACTOR);
    if (shortEst) estimates.push(shortEst);
  }

  let bestEstimate: ImpliedFtpEstimate | null = null;
  for (const est of estimates) {
    if (!bestEstimate || est.impliedFtpWatts > bestEstimate.impliedFtpWatts) {
      bestEstimate = est;
    }
  }

  // Observed Max HR & suggested LTHR
  let observedMaxHr: number | null = null;
  let bestSustainedAvgHr: number | null = null;
  for (const w of pool) {
    if (w.maxHr != null && w.maxHr > 90 && (observedMaxHr === null || w.maxHr > observedMaxHr)) {
      observedMaxHr = Math.round(w.maxHr);
    }
    if (
      w.durationSec >= 1200 &&
      w.avgHr != null &&
      w.avgHr > 80 &&
      (bestSustainedAvgHr === null || w.avgHr > bestSustainedAvgHr)
    ) {
      bestSustainedAvgHr = Math.round(w.avgHr);
    }
  }

  let suggestedLthr: number | null = null;
  if (observedMaxHr !== null) {
    const fromMax = Math.round(observedMaxHr * 0.91);
    suggestedLthr =
      bestSustainedAvgHr !== null
        ? Math.min(observedMaxHr - 5, Math.max(fromMax, bestSustainedAvgHr))
        : fromMax;
  } else if (bestSustainedAvgHr !== null) {
    suggestedLthr = bestSustainedAvgHr;
  }

  const impliedFtpWatts = bestEstimate ? bestEstimate.impliedFtpWatts : null;
  const deltaWatts =
    impliedFtpWatts !== null ? Math.round(impliedFtpWatts - currentProfile.ftpWatts) : null;

  const isDefaultProfile =
    (currentProfile.ftpWatts === 250 || currentProfile.ftpWatts === 255) &&
    (currentProfile.effectiveDate === '2020-01-01' ||
      (currentProfile.notes?.includes('Initial default profile') ?? false));

  const shouldSuggestCalibration =
    impliedFtpWatts !== null &&
    deltaWatts !== null &&
    (Math.abs(deltaWatts) >= 3 || (isDefaultProfile && deltaWatts !== 0));

  return {
    impliedFtpWatts,
    bestEstimate,
    estimates,
    currentFtpWatts: currentProfile.ftpWatts,
    deltaWatts,
    isDefaultProfile,
    shouldSuggestCalibration,
    observedMaxHr,
    suggestedLthr,
    ridesAnalyzed: pool.length,
    usedRealRidesOnly,
  };
}
