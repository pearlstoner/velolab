import {
  DEFAULT_HR_ZONES,
  DEFAULT_POWER_ZONES,
  resolveZoneIndex,
  type DraftStats,
  type GeoBounds,
  type HalfSplitStats,
  type MmpPoint,
  type ProfileSnapshot,
  type RiderSex,
  type SegmentAnalytics,
  type WorkoutStreams,
  type ZoneDefinition,
  type ZoneDistributionEntry,
} from '@velolab/shared';
import { computeEftpFromMmp, computeMmpCurve, resampleTo1Hz } from './mmp.js';

export type { SegmentAnalytics };

export interface ComputedWorkoutAnalytics {
  durationSec: number;
  movingSec: number;
  distanceM: number;
  elevationGainM: number;
  elevationLossM: number;
  avgPower: number | null;
  maxPower: number | null;
  normalizedPower: number | null;
  intensityFactor: number | null;
  tss: number | null;
  tssSource: 'power' | 'hr' | 'none';
  variabilityIndex: number | null;
  workKj: number | null;
  wPerKg: number | null;
  eftpWatts: number | null;
  avgHr: number | null;
  maxHr: number | null;
  efficiencyFactor: number | null;
  aerobicDecouplingPct: number | null;
  avgCadence: number | null;
  maxCadence: number | null;
  avgSpeedMps: number | null;
  maxSpeedMps: number | null;
  draftStats: DraftStats;
  firstHalf: HalfSplitStats | null;
  secondHalf: HalfSplitStats | null;
  hasPower2: boolean;
  hasLrBalance: boolean;
  hasCoreTemp: boolean;
  hasGps: boolean;
  startLat: number | null;
  startLng: number | null;
  bounds: GeoBounds | null;
  mmp: MmpPoint[];
  powerZones: ZoneDistributionEntry[];
  hrZones: ZoneDistributionEntry[];
}

function round(val: number, digits = 1): number {
  const factor = 10 ** digits;
  return Math.round(val * factor) / factor;
}

/**
 * Coggan Normalized Power (NP):
 * 1) 30-second rolling average of 1Hz power
 * 2) Raise each rolling average to the 4th power
 * 3) Average the 4th-power values
 * 4) Take the 4th root
 */
export function computeNormalizedPower(power1Hz: Float64Array): number | null {
  const n = power1Hz.length;
  if (n === 0) return null;

  let validCount = 0;
  let totalSum = 0;
  for (let i = 0; i < n; i++) {
    if (Number.isFinite(power1Hz[i])) {
      validCount++;
      totalSum += Math.max(0, power1Hz[i]);
    }
  }
  if (validCount === 0) return null;

  const windowSize = 30;
  if (n < windowSize) {
    return round(totalSum / validCount, 1);
  }

  let rollingSum = 0;
  let fourthPowerSum = 0;
  let rollingCount = 0;

  for (let i = 0; i < n; i++) {
    const val = Number.isFinite(power1Hz[i]) ? Math.max(0, power1Hz[i]) : 0;
    rollingSum += val;
    if (i >= windowSize) {
      const oldVal = Number.isFinite(power1Hz[i - windowSize])
        ? Math.max(0, power1Hz[i - windowSize])
        : 0;
      rollingSum -= oldVal;
    }
    if (i >= windowSize - 1) {
      const avg30 = rollingSum / windowSize;
      fourthPowerSum += avg30 ** 4;
      rollingCount++;
    }
  }

  if (rollingCount === 0) return null;
  return round((fourthPowerSum / rollingCount) ** 0.25, 1);
}

export function computePowerTss(
  durationSec: number,
  normalizedPower: number,
  ftpWatts: number
): number | null {
  if (durationSec <= 0 || ftpWatts <= 0 || !Number.isFinite(normalizedPower)) return null;
  const intensityFactor = normalizedPower / ftpWatts;
  const tss = ((durationSec * normalizedPower * intensityFactor) / (ftpWatts * 3600)) * 100;
  return round(tss, 1);
}

/**
 * Banister TRIMP-normalized hrTSS fallback when power data is absent.
 * Uses sex-specific Banister constants (male: 0.64 / 1.92, female: 0.86 / 1.67, other: midpoint).
 * Calibrated so 1 hour sustained at LTHR equals ~100 hrTSS.
 */
export function computeHrTss(
  hr1Hz: Float64Array,
  lthr: number,
  restingHr: number,
  maxHr: number,
  sex: RiderSex | null = null
): number | null {
  const coeff = sex === 'female' ? 0.86 : sex === 'other' ? 0.75 : 0.64;
  const exponent = sex === 'female' ? 1.67 : sex === 'other' ? 1.795 : 1.92;

  const hrRange = Math.max(maxHr - restingHr, 30);
  const lthrReserve = Math.min(Math.max((lthr - restingHr) / hrRange, 0.5), 0.98);
  const trimpPerHourAtLthr = 60 * lthrReserve * coeff * Math.exp(exponent * lthrReserve);
  if (trimpPerHourAtLthr <= 0) return null;

  let trimp = 0;
  let validSeconds = 0;
  for (let i = 0; i < hr1Hz.length; i++) {
    const hr = hr1Hz[i];
    if (!Number.isFinite(hr) || hr <= restingHr) continue;
    validSeconds++;
    const hrr = Math.min(Math.max((hr - restingHr) / hrRange, 0), 1.05);
    trimp += (1 / 60) * hrr * coeff * Math.exp(exponent * hrr);
  }

  if (validSeconds < 30) return null;
  return round((trimp / trimpPerHourAtLthr) * 100, 1);
}

export function computeZoneDistribution(
  stream1Hz: Float64Array,
  threshold: number,
  zones: ZoneDefinition[]
): ZoneDistributionEntry[] {
  const counts = new Array<number>(zones.length).fill(0);
  let totalValid = 0;

  for (let i = 0; i < stream1Hz.length; i++) {
    const v = stream1Hz[i];
    if (!Number.isFinite(v) || v < 0) continue;
    const idx = resolveZoneIndex(v, threshold, zones);
    counts[idx]++;
    totalValid++;
  }

  return zones.map((z, idx) => ({
    zone: z.zone,
    name: z.name,
    shortName: z.shortName,
    color: z.color,
    seconds: counts[idx],
    pct: totalValid > 0 ? round((counts[idx] / totalValid) * 100, 1) : 0,
  }));
}

/**
 * Computes elevation gain/loss with a hysteresis threshold (default 1.5 m)
 * to filter micro-jitter while preserving genuine climbs.
 */
export function computeElevationGainLoss(
  altitudeM: (number | null)[],
  hysteresisM = 1.5
): { gainM: number; lossM: number } {
  let gain = 0;
  let loss = 0;
  let anchor: number | null = null;

  for (let i = 0; i < altitudeM.length; i++) {
    const alt = altitudeM[i];
    if (alt === null || alt === undefined || !Number.isFinite(alt)) continue;
    if (anchor === null) {
      anchor = alt;
      continue;
    }
    const diff = alt - anchor;
    if (diff >= hysteresisM) {
      gain += diff;
      anchor = alt;
    } else if (diff <= -hysteresisM) {
      loss += -diff;
      anchor = alt;
    }
  }

  return { gainM: round(gain, 1), lossM: round(loss, 1) };
}

export function computeDraftStats(
  power1Hz: Float64Array,
  draft1Hz: Float64Array,
  draftingThresholdPct = 10
): DraftStats {
  let draftSum = 0;
  let draftCount = 0;
  let maxDraft = 0;
  let draftingTimeSec = 0;
  let draftPowerSum = 0;
  let draftPowerCount = 0;
  let soloPowerSum = 0;
  let soloPowerCount = 0;

  for (let i = 0; i < draft1Hz.length; i++) {
    const d = draft1Hz[i];
    if (!Number.isFinite(d)) continue;
    const clamped = Math.max(0, Math.min(100, d));
    draftSum += clamped;
    draftCount++;
    if (clamped > maxDraft) maxDraft = clamped;

    const p = i < power1Hz.length ? power1Hz[i] : Number.NaN;
    if (clamped >= draftingThresholdPct) {
      draftingTimeSec++;
      if (Number.isFinite(p)) {
        draftPowerSum += p;
        draftPowerCount++;
      }
    } else if (Number.isFinite(p)) {
      soloPowerSum += p;
      soloPowerCount++;
    }
  }

  if (draftCount === 0) {
    return {
      hasDraft: false,
      avgDraftPct: null,
      maxDraftPct: null,
      draftingTimeSec: 0,
      draftingPctOfRide: null,
      avgPowerDrafting: null,
      avgPowerSolo: null,
    };
  }

  return {
    hasDraft: true,
    avgDraftPct: round(draftSum / draftCount, 1),
    maxDraftPct: round(maxDraft, 1),
    draftingTimeSec,
    draftingPctOfRide: round((draftingTimeSec / draftCount) * 100, 1),
    avgPowerDrafting: draftPowerCount > 0 ? round(draftPowerSum / draftPowerCount, 1) : null,
    avgPowerSolo: soloPowerCount > 0 ? round(soloPowerSum / soloPowerCount, 1) : null,
  };
}

function meanValid(arr: Float64Array, positiveOnly = false): number | null {
  let sum = 0;
  let count = 0;
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    if (!Number.isFinite(v)) continue;
    if (positiveOnly && v <= 0) continue;
    sum += v;
    count++;
  }
  return count > 0 ? sum / count : null;
}

function maxValid(arr: Float64Array): number | null {
  let best = -Infinity;
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    if (Number.isFinite(v) && v > best) best = v;
  }
  return best === -Infinity ? null : best;
}

function hasAnyFinite(arr: (number | null)[]): boolean {
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    if (v !== null && v !== undefined && Number.isFinite(v)) return true;
  }
  return false;
}

function computeHalfSplit(
  power: Float64Array,
  hr: Float64Array,
  draft: Float64Array,
  cadence: Float64Array,
  speed: Float64Array,
  startIdx: number,
  endIdx: number
): HalfSplitStats {
  const pSlice = power.subarray(startIdx, endIdx);
  const hSlice = hr.subarray(startIdx, endIdx);
  const dSlice = draft.subarray(startIdx, endIdx);
  const cSlice = cadence.subarray(startIdx, endIdx);
  const sSlice = speed.subarray(startIdx, endIdx);

  const avgPower = meanValid(pSlice);
  const np = computeNormalizedPower(pSlice);
  const avgHr = meanValid(hSlice, true);
  const ef = np !== null && avgHr !== null && avgHr > 0 ? round(np / avgHr, 3) : null;
  const avgDraft = meanValid(dSlice);
  const avgCad = meanValid(cSlice, true);
  const avgSpd = meanValid(sSlice, true);

  return {
    durationSec: endIdx - startIdx,
    avgPower: avgPower !== null ? round(avgPower, 1) : null,
    normalizedPower: np,
    avgHr: avgHr !== null ? round(avgHr, 1) : null,
    efficiencyFactor: ef,
    avgDraftPct: avgDraft !== null ? round(avgDraft, 1) : null,
    avgCadence: avgCad !== null ? round(avgCad, 1) : null,
    avgSpeedMps: avgSpd !== null ? round(avgSpd, 2) : null,
  };
}

export function computeWorkoutAnalytics(
  streams: WorkoutStreams,
  profile: ProfileSnapshot
): ComputedWorkoutAnalytics {
  const n = streams.elapsedSec.length;
  const durationSec =
    n >= 2
      ? Math.max(1, Math.round(streams.elapsedSec[n - 1] - streams.elapsedSec[0]) + 1)
      : n;

  const hasPower = hasAnyFinite(streams.power);
  const hasHr = hasAnyFinite(streams.hr);
  const hasDraft = hasAnyFinite(streams.draftPct);

  const power1Hz = hasPower
    ? resampleTo1Hz(streams.elapsedSec, streams.power, true)
    : new Float64Array(0);
  const hr1Hz = hasHr
    ? resampleTo1Hz(streams.elapsedSec, streams.hr, false)
    : new Float64Array(0);
  const cadence1Hz = resampleTo1Hz(streams.elapsedSec, streams.cadence, false);
  const speed1Hz = resampleTo1Hz(streams.elapsedSec, streams.speedMps, false);
  const draft1Hz = hasDraft
    ? resampleTo1Hz(streams.elapsedSec, streams.draftPct, false)
    : new Float64Array(0);

  // Moving time: speed > 0.5 m/s OR power > 0 OR cadence > 0
  let movingSec = 0;
  const gridLen = Math.max(power1Hz.length, speed1Hz.length, cadence1Hz.length, durationSec);
  for (let i = 0; i < gridLen; i++) {
    const spd = i < speed1Hz.length ? speed1Hz[i] : Number.NaN;
    const pwr = i < power1Hz.length ? power1Hz[i] : Number.NaN;
    const cad = i < cadence1Hz.length ? cadence1Hz[i] : Number.NaN;
    if (
      (Number.isFinite(spd) && spd > 0.5) ||
      (Number.isFinite(pwr) && pwr > 0) ||
      (Number.isFinite(cad) && cad > 0)
    ) {
      movingSec++;
    }
  }
  if (movingSec === 0) movingSec = durationSec;

  // Distance: prefer final distance stream minus initial distance
  let distanceM = 0;
  let firstDist: number | null = null;
  let lastDist: number | null = null;
  for (let i = 0; i < streams.distanceM.length; i++) {
    const d = streams.distanceM[i];
    if (d !== null && d !== undefined && Number.isFinite(d)) {
      if (firstDist === null) firstDist = d;
      lastDist = d;
    }
  }
  if (firstDist !== null && lastDist !== null && lastDist >= firstDist) {
    distanceM = round(lastDist - firstDist, 1);
  } else if (speed1Hz.length > 0) {
    let integrated = 0;
    for (let i = 0; i < speed1Hz.length; i++) {
      if (Number.isFinite(speed1Hz[i]) && speed1Hz[i] > 0) integrated += speed1Hz[i];
    }
    distanceM = round(integrated, 1);
  }

  const { gainM: elevationGainM, lossM: elevationLossM } = computeElevationGainLoss(
    streams.altitudeM
  );

  // Power metrics
  const rawAvgPower = hasPower ? meanValid(power1Hz) : null;
  const avgPower = rawAvgPower !== null ? round(rawAvgPower, 1) : null;
  const rawMaxPower = hasPower ? maxValid(power1Hz) : null;
  const maxPower = rawMaxPower !== null ? round(rawMaxPower, 0) : null;
  const normalizedPower = hasPower ? computeNormalizedPower(power1Hz) : null;
  const intensityFactor =
    normalizedPower !== null && profile.ftpWatts > 0
      ? round(normalizedPower / profile.ftpWatts, 3)
      : null;
  const variabilityIndex =
    normalizedPower !== null && avgPower !== null && avgPower > 0
      ? round(normalizedPower / avgPower, 3)
      : null;

  let workKj: number | null = null;
  if (hasPower) {
    let joules = 0;
    for (let i = 0; i < power1Hz.length; i++) {
      if (Number.isFinite(power1Hz[i]) && power1Hz[i] > 0) joules += power1Hz[i];
    }
    workKj = round(joules / 1000, 1);
  }

  const wPerKg =
    (normalizedPower ?? avgPower) !== null && profile.weightKg > 0
      ? round((normalizedPower ?? avgPower ?? 0) / profile.weightKg, 2)
      : null;

  // Heart rate metrics
  const rawAvgHr = hasHr ? meanValid(hr1Hz, true) : null;
  const avgHr = rawAvgHr !== null ? round(rawAvgHr, 1) : null;
  const rawMaxHr = hasHr ? maxValid(hr1Hz) : null;
  const maxHr = rawMaxHr !== null ? round(rawMaxHr, 0) : null;

  // TSS (power primary, hrTSS fallback)
  let tss: number | null = null;
  let tssSource: 'power' | 'hr' | 'none' = 'none';
  if (normalizedPower !== null && profile.ftpWatts > 0) {
    tss = computePowerTss(power1Hz.length, normalizedPower, profile.ftpWatts);
    tssSource = 'power';
  } else if (hasHr) {
    tss = computeHrTss(hr1Hz, profile.lthr, profile.restingHr, profile.maxHr, profile.sex);
    if (tss !== null) tssSource = 'hr';
  }

  const efficiencyFactor =
    normalizedPower !== null && avgHr !== null && avgHr > 0
      ? round(normalizedPower / avgHr, 3)
      : null;

  // Half splits & aerobic decoupling (Pa:Hr)
  // Standard Friel steady-state protocol: exclude opening 10-min warm-up (600s) on rides >= 40 min
  // so cold-start HR ramp (e.g. 80 -> 117 bpm) does not manufacture fake decoupling.
  let firstHalf: HalfSplitStats | null = null;
  let secondHalf: HalfSplitStats | null = null;
  let aerobicDecouplingPct: number | null = null;

  const splitLen = Math.max(power1Hz.length, hr1Hz.length);
  if (splitLen >= 120) {
    const warmupSec = splitLen >= 2400 ? 600 : 0;
    const mid = warmupSec + Math.floor((splitLen - warmupSec) / 2);
    firstHalf = computeHalfSplit(
      power1Hz,
      hr1Hz,
      draft1Hz,
      cadence1Hz,
      speed1Hz,
      warmupSec,
      Math.min(mid, splitLen)
    );
    secondHalf = computeHalfSplit(
      power1Hz,
      hr1Hz,
      draft1Hz,
      cadence1Hz,
      speed1Hz,
      mid,
      splitLen
    );

    if (
      splitLen >= 1200 &&
      firstHalf.efficiencyFactor !== null &&
      secondHalf.efficiencyFactor !== null &&
      firstHalf.efficiencyFactor > 0
    ) {
      aerobicDecouplingPct = round(
        ((firstHalf.efficiencyFactor - secondHalf.efficiencyFactor) /
          firstHalf.efficiencyFactor) *
          100,
        2
      );
    }
  }

  // Cadence & speed
  const rawAvgCad = meanValid(cadence1Hz, true);
  const avgCadence = rawAvgCad !== null ? round(rawAvgCad, 1) : null;
  const rawMaxCad = maxValid(cadence1Hz);
  const maxCadence = rawMaxCad !== null ? round(rawMaxCad, 0) : null;

  const rawAvgSpd =
    distanceM > 0 && movingSec > 0 ? distanceM / movingSec : meanValid(speed1Hz, true);
  const avgSpeedMps = rawAvgSpd !== null ? round(rawAvgSpd, 2) : null;
  const rawMaxSpd = maxValid(speed1Hz);
  const maxSpeedMps = rawMaxSpd !== null ? round(rawMaxSpd, 2) : null;

  // Draft stats
  const draftStats = computeDraftStats(power1Hz, draft1Hz);

  // MMP & eFTP
  const mmp = hasPower ? computeMmpCurve(power1Hz, profile.weightKg) : [];
  const eftpWatts = computeEftpFromMmp(mmp);

  // Zones
  const powerZones = hasPower
    ? computeZoneDistribution(
        power1Hz,
        profile.ftpWatts,
        profile.powerZones.length > 0 ? profile.powerZones : DEFAULT_POWER_ZONES
      )
    : [];
  const hrZones = hasHr
    ? computeZoneDistribution(
        hr1Hz,
        profile.lthr,
        profile.hrZones.length > 0 ? profile.hrZones : DEFAULT_HR_ZONES
      )
    : [];

  // GPS bounds
  let hasGps = false;
  let startLat: number | null = null;
  let startLng: number | null = null;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;

  for (let i = 0; i < streams.lat.length; i++) {
    const lat = streams.lat[i];
    const lng = streams.lng[i];
    if (
      lat === null ||
      lng === null ||
      lat === undefined ||
      lng === undefined ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      (Math.abs(lat) < 1e-6 && Math.abs(lng) < 1e-6)
    ) {
      continue;
    }
    if (!hasGps) {
      hasGps = true;
      startLat = lat;
      startLng = lng;
    }
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
  }

  return {
    durationSec,
    movingSec,
    distanceM,
    elevationGainM,
    elevationLossM,
    avgPower,
    maxPower,
    normalizedPower,
    intensityFactor,
    tss,
    tssSource,
    variabilityIndex,
    workKj,
    wPerKg,
    eftpWatts,
    avgHr,
    maxHr,
    efficiencyFactor,
    aerobicDecouplingPct,
    avgCadence,
    maxCadence,
    avgSpeedMps,
    maxSpeedMps,
    draftStats,
    firstHalf,
    secondHalf,
    hasPower2: hasAnyFinite(streams.power2),
    hasLrBalance: hasAnyFinite(streams.lrBalance),
    hasCoreTemp: hasAnyFinite(streams.coreTempC),
    hasGps,
    startLat,
    startLng,
    bounds: hasGps ? { minLat, maxLat, minLng, maxLng } : null,
    mmp,
    powerZones,
    hrZones,
  };
}

/**
 * Computes live stats for any brushed/selected sub-interval [startSec, endSec] of a workout.
 */
export function computeSegmentAnalytics(
  streams: WorkoutStreams,
  startSec: number,
  endSec: number,
  profile: ProfileSnapshot
): SegmentAnalytics {
  const sElapsed: number[] = [];
  const sPower: (number | null)[] = [];
  const sHr: (number | null)[] = [];
  const sCad: (number | null)[] = [];
  const sSpd: (number | null)[] = [];
  const sAlt: (number | null)[] = [];
  const sGrade: (number | null)[] = [];
  const sDist: (number | null)[] = [];
  const sDraft: (number | null)[] = [];

  for (let i = 0; i < streams.elapsedSec.length; i++) {
    const t = streams.elapsedSec[i];
    if (t >= startSec && t <= endSec) {
      sElapsed.push(t);
      sPower.push(streams.power[i]);
      sHr.push(streams.hr[i]);
      sCad.push(streams.cadence[i]);
      sSpd.push(streams.speedMps[i]);
      sAlt.push(streams.altitudeM[i]);
      sGrade.push(streams.gradePct[i]);
      sDist.push(streams.distanceM[i]);
      sDraft.push(streams.draftPct[i]);
    }
  }

  const power1Hz = hasAnyFinite(sPower) ? resampleTo1Hz(sElapsed, sPower, true) : new Float64Array(0);
  const hr1Hz = hasAnyFinite(sHr) ? resampleTo1Hz(sElapsed, sHr, false) : new Float64Array(0);
  const cad1Hz = resampleTo1Hz(sElapsed, sCad, false);
  const spd1Hz = resampleTo1Hz(sElapsed, sSpd, false);
  const draft1Hz = hasAnyFinite(sDraft) ? resampleTo1Hz(sElapsed, sDraft, false) : new Float64Array(0);
  const grade1Hz = hasAnyFinite(sGrade) ? resampleTo1Hz(sElapsed, sGrade, false) : new Float64Array(0);

  let distanceM = 0;
  const validDists = sDist.filter((d): d is number => d !== null && Number.isFinite(d));
  if (validDists.length >= 2) {
    distanceM = round(Math.max(0, validDists[validDists.length - 1] - validDists[0]), 1);
  }

  const { gainM } = computeElevationGainLoss(sAlt);
  const avgPower = power1Hz.length > 0 ? meanValid(power1Hz) : null;
  const maxPower = power1Hz.length > 0 ? maxValid(power1Hz) : null;
  const np = power1Hz.length > 0 ? computeNormalizedPower(power1Hz) : null;
  const avgHr = hr1Hz.length > 0 ? meanValid(hr1Hz, true) : null;
  const maxHr = hr1Hz.length > 0 ? maxValid(hr1Hz) : null;
  const avgCad = meanValid(cad1Hz, true);
  const avgSpd = meanValid(spd1Hz, true);
  const avgDraft = draft1Hz.length > 0 ? meanValid(draft1Hz) : null;
  const avgGrade = grade1Hz.length > 0 ? meanValid(grade1Hz) : null;

  return {
    startSec,
    endSec,
    durationSec: Math.max(0, Math.round(endSec - startSec)),
    distanceM,
    elevationGainM: gainM,
    avgGradePct: avgGrade !== null ? round(avgGrade, 1) : null,
    avgPower: avgPower !== null ? round(avgPower, 1) : null,
    maxPower: maxPower !== null ? round(maxPower, 0) : null,
    normalizedPower: np,
    intensityFactor: np !== null && profile.ftpWatts > 0 ? round(np / profile.ftpWatts, 2) : null,
    wPerKg:
      (np ?? avgPower) !== null && profile.weightKg > 0
        ? round((np ?? avgPower ?? 0) / profile.weightKg, 2)
        : null,
    avgHr: avgHr !== null ? round(avgHr, 1) : null,
    maxHr: maxHr !== null ? round(maxHr, 0) : null,
    efficiencyFactor: np !== null && avgHr !== null && avgHr > 0 ? round(np / avgHr, 2) : null,
    avgCadence: avgCad !== null ? round(avgCad, 1) : null,
    avgSpeedMps: avgSpd !== null ? round(avgSpd, 2) : null,
    avgDraftPct: avgDraft !== null ? round(avgDraft, 1) : null,
  };
}
