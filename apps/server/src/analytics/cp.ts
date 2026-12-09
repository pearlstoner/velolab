import type {
  HeartRateRecovery,
  MmpPoint,
  MonodCpModel,
  RideCpMetrics,
  WorkoutStreams,
} from '@velolab/shared';
import { resampleTo1Hz } from './mmp.js';

function round(v: number, digits = 1): number {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

const MONOD_FIT_DURATIONS = new Set([180, 300, 480, 600, 720, 900, 1200]);

/**
 * Fits the Monod-Scherrer Critical Power model via linear regression of total work:
 *   W(t) = P(t) * t = CP * t + W'
 * across 3m–20m maximal mean power efforts.
 * Guards against steady-ride collapse (requires strong R² and physiological W' bounds).
 */
export function fitMonodCpModel(mmp: MmpPoint[], fallbackFtpWatts: number): MonodCpModel {
  const pts = mmp
    .filter((p) => MONOD_FIT_DURATIONS.has(p.durationSec) && p.watts > 0)
    .sort((a, b) => a.durationSec - b.durationSec);

  const safeFtp = fallbackFtpWatts > 40 ? Math.round(fallbackFtpWatts) : 200;

  if (pts.length < 3) {
    return {
      cpWatts: safeFtp,
      wPrimeJoules: 15000,
      rSquared: null,
      source: 'ftp_fallback',
      pointsUsed: pts.length,
      note: 'Using profile FTP & 15.0 kJ default until at least 3 durations (3m–20m) are recorded.',
    };
  }

  // Filter out obviously non-monotonic sub-maximal shorter points (where P(t_short) <= P(t_long))
  const n = pts.length;
  let sumX = 0;
  let sumY = 0;
  let sumXX = 0;
  let sumXY = 0;

  for (const p of pts) {
    const x = p.durationSec;
    const y = p.watts * p.durationSec; // Work in Joules
    sumX += x;
    sumY += y;
    sumXX += x * x;
    sumXY += x * y;
  }

  const denom = n * sumXX - sumX * sumX;
  if (denom <= 0) {
    return {
      cpWatts: safeFtp,
      wPrimeJoules: 15000,
      rSquared: null,
      source: 'ftp_fallback',
      confidence: 'indicative',
      pointsUsed: n,
      note: 'Insufficient duration spread — using profile FTP & 15.0 kJ indicative default.',
    };
  }

  const cp = (n * sumXY - sumX * sumY) / denom;
  const wPrime = (sumY - cp * sumX) / n;

  // Compute R² on work-time regression
  const meanY = sumY / n;
  let ssTot = 0;
  let ssRes = 0;
  for (const p of pts) {
    const y = p.watts * p.durationSec;
    const yHat = cp * p.durationSec + wPrime;
    ssTot += (y - meanY) ** 2;
    ssRes += (y - yHat) ** 2;
  }
  const rSquared = ssTot > 0 ? Math.max(0, 1 - ssRes / ssTot) : 0;

  // Physiological sanity checks (steady rides produce tiny/negative W' or unrealistic CP)
  const validFit =
    Number.isFinite(cp) &&
    Number.isFinite(wPrime) &&
    cp >= 50 &&
    cp <= 550 &&
    wPrime >= 4000 &&
    wPrime <= 45000 &&
    rSquared >= 0.92;

  if (!validFit) {
    return {
      cpWatts: safeFtp,
      wPrimeJoules: 15000,
      rSquared: round(rSquared, 3),
      source: 'ftp_fallback',
      confidence: 'indicative',
      pointsUsed: n,
      note: 'Rides so far are too steady for a sharp Monod CP/W′ fit — using FTP & 15.0 kJ (indicative) until maximal 3m–20m efforts are logged.',
    };
  }

  // Steady / submaximal rides often fit with high R² yet artificially small W' (< 10 kJ)
  const p3m = pts.find((p) => p.durationSec <= 240)?.watts ?? null;
  const hasMaximalShortEffort = wPrime >= 10000 && (p3m == null || p3m >= cp * 1.12);
  const confidence: MonodCpModel['confidence'] = hasMaximalShortEffort ? 'high' : 'indicative';

  return {
    cpWatts: Math.round(cp),
    wPrimeJoules: Math.round(wPrime),
    rSquared: round(rSquared, 4),
    source: 'monod_fit',
    confidence,
    pointsUsed: n,
    note:
      confidence === 'high'
        ? `Monod–Scherrer fit across ${n} durations (3m–20m, R² = ${rSquared.toFixed(3)}).`
        : `Indicative Monod fit across ${n} submaximal durations (R² = ${rSquared.toFixed(3)}) — W′ (${(wPrime / 1000).toFixed(1)} kJ) is likely a floor until maximal short efforts are logged.`,
  };
}

/**
 * Skiba's xPower: 25-second exponentially weighted moving average of 1Hz power,
 * raised to the 4th power, averaged, then 4th root.
 */
export function computeXPower(power1Hz: Float64Array): number | null {
  const n = power1Hz.length;
  if (n === 0) return null;

  let validCount = 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    if (Number.isFinite(power1Hz[i])) {
      validCount++;
      sum += Math.max(0, power1Hz[i]);
    }
  }
  if (validCount === 0) return null;
  if (n < 25) return round(sum / validCount, 1);

  const alpha = 2 / (25 + 1);
  let ewma = Number.isFinite(power1Hz[0]) ? Math.max(0, power1Hz[0]) : 0;
  let fourthSum = 0;
  let count = 0;

  for (let i = 0; i < n; i++) {
    const p = Number.isFinite(power1Hz[i]) ? Math.max(0, power1Hz[i]) : 0;
    ewma = i === 0 ? p : alpha * p + (1 - alpha) * ewma;
    if (i >= 24) {
      fourthSum += ewma ** 4;
      count++;
    }
  }

  if (count === 0) return null;
  return round((fourthSum / count) ** 0.25, 1);
}

/**
 * Skiba's BikeScore: (xPower / CP)² × Hours × 100
 */
export function computeBikeScore(
  durationSec: number,
  xPower: number | null,
  cpWatts: number
): number | null {
  if (xPower == null || durationSec <= 0 || cpWatts <= 0) return null;
  const score = (xPower / cpWatts) ** 2 * (durationSec / 3600) * 100;
  return round(score, 1);
}

/**
 * Skiba Differential W'bal 1Hz model:
 *   - When P > CP: W'bal drains by (P - CP) Joules/sec
 *   - When P <= CP: W'bal recharges exponentially with tau = 546 * exp(-0.01 * D_CP) + 316
 */
export function computeWPrimeBal1Hz(
  power1Hz: Float64Array,
  cpWatts: number,
  wPrimeJoules: number
): {
  wBalKj: Float64Array;
  wBalPct: Float64Array;
  minWBalKj: number | null;
  minWBalPct: number | null;
  maxWPrimeDepletedKj: number | null;
} {
  const n = power1Hz.length;
  if (n === 0 || cpWatts <= 0 || wPrimeJoules <= 0) {
    return {
      wBalKj: new Float64Array(0),
      wBalPct: new Float64Array(0),
      minWBalKj: null,
      minWBalPct: null,
      maxWPrimeDepletedKj: null,
    };
  }

  const wBalKj = new Float64Array(n);
  const wBalPct = new Float64Array(n);
  let wBal = wPrimeJoules;
  let minWBal = wPrimeJoules;

  for (let i = 0; i < n; i++) {
    const p = Number.isFinite(power1Hz[i]) ? Math.max(0, power1Hz[i]) : 0;
    if (p > cpWatts) {
      wBal = Math.max(0, wBal - (p - cpWatts));
    } else {
      const dCp = cpWatts - p;
      const tau = 546 * Math.exp(-0.01 * dCp) + 316;
      wBal = Math.min(wPrimeJoules, wBal + (wPrimeJoules - wBal) * (1 - Math.exp(-1 / tau)));
    }
    if (wBal < minWBal) minWBal = wBal;
    wBalKj[i] = round(wBal / 1000, 2);
    wBalPct[i] = round((wBal / wPrimeJoules) * 100, 1);
  }

  return {
    wBalKj,
    wBalPct,
    minWBalKj: round(minWBal / 1000, 2),
    minWBalPct: round((minWBal / wPrimeJoules) * 100, 1),
    maxWPrimeDepletedKj: round((wPrimeJoules - minWBal) / 1000, 2),
  };
}

/**
 * Computes Heart-Rate Recovery (HRR 60s): largest 60-second HR drop following an elevated effort.
 */
export function computeHeartRateRecovery60(hr1Hz: Float64Array): HeartRateRecovery | null {
  const n = hr1Hz.length;
  const windowSec = 60;
  if (n <= windowSec + 10) return null;

  let maxHr = 0;
  for (let i = 0; i < n; i++) {
    if (Number.isFinite(hr1Hz[i]) && hr1Hz[i] > maxHr) maxHr = hr1Hz[i];
  }
  if (maxHr < 105) return null;

  const minPeakThreshold = Math.max(115, maxHr * 0.78);
  let bestDrop = -1;
  let bestPeak = 0;
  let bestRec = 0;
  let bestAt = 0;

  for (let t = 0; t + windowSec < n; t++) {
    const hr0 = hr1Hz[t];
    const hr60 = hr1Hz[t + windowSec];
    if (!Number.isFinite(hr0) || !Number.isFinite(hr60)) continue;
    if (hr0 < minPeakThreshold) continue;
    const drop = hr0 - hr60;
    if (drop > bestDrop) {
      bestDrop = drop;
      bestPeak = hr0;
      bestRec = hr60;
      bestAt = t;
    }
  }

  if (bestDrop <= 0) return null;
  return {
    peakHr: Math.round(bestPeak),
    recoveryHr: Math.round(bestRec),
    dropBpm: Math.round(bestDrop),
    peakAtSec: bestAt,
    windowSec,
  };
}

/**
 * Computes full ride CP/W'/BikeScore/HRR summary + aligned W'bal % array for chart display.
 */
export function computeRideCpAndWBal(
  streams: WorkoutStreams,
  cpModel: MonodCpModel
): {
  metrics: RideCpMetrics;
  wBalPctAligned: (number | null)[];
} {
  const hasPower = streams.power.some((v) => v != null && Number.isFinite(v));
  const hasHr = streams.hr.some((v) => v != null && Number.isFinite(v));

  const power1Hz = hasPower
    ? resampleTo1Hz(streams.elapsedSec, streams.power, true)
    : new Float64Array(0);
  const hr1Hz = hasHr
    ? resampleTo1Hz(streams.elapsedSec, streams.hr, false)
    : new Float64Array(0);

  const xPower = hasPower ? computeXPower(power1Hz) : null;
  const bikeScore = hasPower
    ? computeBikeScore(power1Hz.length, xPower, cpModel.cpWatts)
    : null;
  const wBalRes = hasPower
    ? computeWPrimeBal1Hz(power1Hz, cpModel.cpWatts, cpModel.wPrimeJoules)
    : null;
  const hrr60 = hasHr ? computeHeartRateRecovery60(hr1Hz) : null;

  const startT = streams.elapsedSec.length > 0 ? Math.floor(streams.elapsedSec[0]) : 0;
  const wBalPctAligned: (number | null)[] = streams.elapsedSec.map((t) => {
    if (!wBalRes || wBalRes.wBalPct.length === 0) return null;
    const idx = Math.max(0, Math.min(wBalRes.wBalPct.length - 1, Math.floor(t) - startT));
    return wBalRes.wBalPct[idx];
  });

  return {
    metrics: {
      xPower,
      bikeScore,
      cpUsed: cpModel.cpWatts,
      wPrimeUsedJ: cpModel.wPrimeJoules,
      minWBalPct: wBalRes?.minWBalPct ?? null,
      minWBalKj: wBalRes?.minWBalKj ?? null,
      maxWPrimeDepletedKj: wBalRes?.maxWPrimeDepletedKj ?? null,
      hrr60,
    },
    wBalPctAligned,
  };
}
