import type { MmpPoint } from '@velolab/shared';

export interface MmpDurationSpec {
  durationSec: number;
  label: string;
}

export const STANDARD_MMP_DURATIONS: readonly MmpDurationSpec[] = [
  { durationSec: 1, label: '1s' },
  { durationSec: 5, label: '5s' },
  { durationSec: 10, label: '10s' },
  { durationSec: 15, label: '15s' },
  { durationSec: 30, label: '30s' },
  { durationSec: 45, label: '45s' },
  { durationSec: 60, label: '1m' },
  { durationSec: 120, label: '2m' },
  { durationSec: 180, label: '3m' },
  { durationSec: 300, label: '5m' },
  { durationSec: 480, label: '8m' },
  { durationSec: 600, label: '10m' },
  { durationSec: 720, label: '12m' },
  { durationSec: 900, label: '15m' },
  { durationSec: 1200, label: '20m' },
  { durationSec: 1800, label: '30m' },
  { durationSec: 2700, label: '45m' },
  { durationSec: 3600, label: '60m' },
  { durationSec: 5400, label: '90m' },
  { durationSec: 7200, label: '2h' },
  { durationSec: 10800, label: '3h' },
] as const;

/**
 * Resamples an irregular (or 1Hz) stream onto a dense 1-second grid of length
 * `totalSeconds` (capped safely to prevent runaway allocations from corrupted timestamps).
 * Short gaps <= 5s carry forward the previous sample; longer gaps (pauses) fill with NaN (or 0 for power).
 */
export function resampleTo1Hz(
  elapsedSec: number[],
  values: (number | null)[],
  fillLongGapWithZero = false
): Float64Array {
  const n = elapsedSec.length;
  if (n === 0) return new Float64Array(0);

  const startT = Math.floor(elapsedSec[0]);
  const rawEndT = Math.floor(elapsedSec[n - 1]);
  // Safety cap: max 24 hours per single workout
  const totalSec = Math.min(Math.max(rawEndT - startT + 1, 1), 86400);
  const grid = new Float64Array(totalSec);
  grid.fill(fillLongGapWithZero ? 0 : Number.NaN);

  let prevIdx = -1;
  let prevVal = Number.NaN;

  for (let i = 0; i < n; i++) {
    const idx = Math.floor(elapsedSec[i]) - startT;
    if (idx < 0 || idx >= totalSec) continue;
    const raw = values[i];
    if (raw === null || raw === undefined || !Number.isFinite(raw)) continue;

    grid[idx] = raw;

    // Fill short gaps (1..5s) smoothly
    if (prevIdx >= 0 && idx - prevIdx > 1 && idx - prevIdx <= 5 && Number.isFinite(prevVal)) {
      const span = idx - prevIdx;
      for (let k = 1; k < span; k++) {
        grid[prevIdx + k] = prevVal + ((raw - prevVal) * k) / span;
      }
    }

    prevIdx = idx;
    prevVal = raw;
  }

  return grid;
}

/**
 * Computes Mean Maximal Power (Power Duration Curve) in O(N) per duration using a prefix sum.
 * Returns points for every standard duration <= ride length.
 */
export function computeMmpCurve(
  power1Hz: Float64Array,
  weightKg: number | null,
  durations: readonly MmpDurationSpec[] = STANDARD_MMP_DURATIONS
): MmpPoint[] {
  const n = power1Hz.length;
  if (n === 0) return [];

  let anyPositive = false;
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    const v = Number.isFinite(power1Hz[i]) && power1Hz[i] > 0 ? power1Hz[i] : 0;
    if (v > 0) anyPositive = true;
    prefix[i + 1] = prefix[i] + v;
  }

  if (!anyPositive) return [];

  const points: MmpPoint[] = [];
  for (const spec of durations) {
    const w = spec.durationSec;
    if (w > n) break;

    let bestSum = -1;
    let bestStart = 0;
    for (let start = 0; start <= n - w; start++) {
      const sum = prefix[start + w] - prefix[start];
      if (sum > bestSum) {
        bestSum = sum;
        bestStart = start;
      }
    }

    const watts = Math.round((bestSum / w) * 10) / 10;
    points.push({
      durationSec: w,
      label: spec.label,
      watts,
      wPerKg:
        weightKg && weightKg > 0 ? Math.round((watts / weightKg) * 100) / 100 : null,
      startSec: bestStart,
    });
  }

  return points;
}

const EFTP_DURATION_FACTORS: ReadonlyArray<{ durationSec: number; factor: number }> = [
  { durationSec: 480, factor: 0.9 },   // 8m
  { durationSec: 720, factor: 0.92 },  // 12m
  { durationSec: 1200, factor: 0.95 }, // 20m
  { durationSec: 1800, factor: 0.97 }, // 30m
  { durationSec: 3600, factor: 1.0 },  // 60m
];

/**
 * Estimates per-ride eFTP across standard sustained durations (8m/12m/20m/30m/60m),
 * taking the highest implied FTP — matching multi-duration models (Intervals.icu / Biketerra)
 * so hard 8–15 min climbs are observed accurately alongside 20-min efforts.
 * Returns null if the ride is shorter than 8 minutes or lacks power data.
 */
export function computeEftpFromMmp(mmp: MmpPoint[]): number | null {
  let best: number | null = null;
  for (const spec of EFTP_DURATION_FACTORS) {
    const pt = mmp.find((p) => p.durationSec === spec.durationSec);
    if (!pt || pt.watts <= 0) continue;
    const est = Math.round(pt.watts * spec.factor);
    if (best === null || est > best) {
      best = est;
    }
  }
  return best;
}

/**
 * Merges multiple ride MMP curves into a single best-effort envelope curve.
 */
export function mergeMmpCurves(curves: MmpPoint[][]): MmpPoint[] {
  const bestByDuration = new Map<number, MmpPoint>();
  for (const curve of curves) {
    for (const pt of curve) {
      const prev = bestByDuration.get(pt.durationSec);
      if (!prev || pt.watts > prev.watts) {
        bestByDuration.set(pt.durationSec, { ...pt });
      }
    }
  }
  return Array.from(bestByDuration.values()).sort((a, b) => a.durationSec - b.durationSec);
}
