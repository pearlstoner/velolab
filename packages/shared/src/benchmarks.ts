import type { MmpPoint, RiderSex } from './types.js';

export type PowerProfileDurationKey = '5s' | '1m' | '5m' | '20m' | 'ftp';

export interface AgeBracketInfo {
  id: string;
  label: string;
  minAge: number;
  maxAge: number | null;
  aerobicFactor: number;
  sprintFactor: number;
}

export const AGE_BRACKETS: readonly AgeBracketInfo[] = [
  { id: 'open', label: 'Open (<35)', minAge: 0, maxAge: 34, aerobicFactor: 1.0, sprintFactor: 1.0 },
  { id: '35-39', label: 'Masters 35–39', minAge: 35, maxAge: 39, aerobicFactor: 0.98, sprintFactor: 0.96 },
  { id: '40-44', label: 'Masters 40–44', minAge: 40, maxAge: 44, aerobicFactor: 0.95, sprintFactor: 0.92 },
  { id: '45-49', label: 'Masters 45–49', minAge: 45, maxAge: 49, aerobicFactor: 0.91, sprintFactor: 0.87 },
  { id: '50-54', label: 'Masters 50–54', minAge: 50, maxAge: 54, aerobicFactor: 0.87, sprintFactor: 0.82 },
  { id: '55-59', label: 'Masters 55–59', minAge: 55, maxAge: 59, aerobicFactor: 0.82, sprintFactor: 0.76 },
  { id: '60-64', label: 'Masters 60–64', minAge: 60, maxAge: 64, aerobicFactor: 0.77, sprintFactor: 0.7 },
  { id: '65-69', label: 'Masters 65–69', minAge: 65, maxAge: 69, aerobicFactor: 0.71, sprintFactor: 0.64 },
  { id: '70-74', label: 'Masters 70–74', minAge: 70, maxAge: 74, aerobicFactor: 0.65, sprintFactor: 0.58 },
  { id: '75+', label: 'Masters 75+', minAge: 75, maxAge: null, aerobicFactor: 0.59, sprintFactor: 0.52 },
] as const;

export interface PowerTierMeta {
  id: string;
  label: string;
  shortLabel: string;
  color: string;
  percentileRange: string;
}

export const POWER_TIERS: readonly PowerTierMeta[] = [
  { id: 'untrained', label: 'Untrained / Returning', shortLabel: 'Untrained', color: '#64748b', percentileRange: '<20th pct' },
  { id: 'fair', label: 'Fair / Recreational', shortLabel: 'Fair', color: '#38bdf8', percentileRange: '20–40th pct' },
  { id: 'moderate', label: 'Moderate / Club', shortLabel: 'Moderate', color: '#3b82f6', percentileRange: '40–60th pct' },
  { id: 'good', label: 'Good / Strong', shortLabel: 'Good', color: '#10b981', percentileRange: '60–75th pct' },
  { id: 'very_good', label: 'Very Good / Competitive', shortLabel: 'Very Good', color: '#f59e0b', percentileRange: '75–90th pct' },
  { id: 'exceptional', label: 'Exceptional / Podium', shortLabel: 'Exceptional', color: '#f97316', percentileRange: '90–97th pct' },
  { id: 'elite', label: 'Elite / National Class', shortLabel: 'Elite', color: '#a855f7', percentileRange: 'Top 3%' },
] as const;

/**
 * Open (<35) W/kg lower bounds for the 7 tiers above (index 0 is 0).
 * Derived from Coggan Power Profile tables for Male and Female riders.
 * 'other' / null uses the midpoint between Male and Female baselines.
 */
const OPEN_MALE_THRESHOLDS: Record<PowerProfileDurationKey, readonly number[]> = {
  '5s': [0, 10.0, 12.2, 14.2, 16.5, 19.0, 21.5],
  '1m': [0, 5.2, 6.2, 7.2, 8.2, 9.3, 10.5],
  '5m': [0, 2.7, 3.3, 3.9, 4.6, 5.4, 6.2],
  '20m': [0, 2.2, 2.7, 3.25, 3.85, 4.5, 5.2],
  ftp: [0, 2.1, 2.55, 3.1, 3.65, 4.3, 4.95],
};

const OPEN_FEMALE_THRESHOLDS: Record<PowerProfileDurationKey, readonly number[]> = {
  '5s': [0, 8.2, 10.0, 11.7, 13.5, 15.5, 17.8],
  '1m': [0, 4.2, 5.1, 5.9, 6.8, 7.8, 8.8],
  '5m': [0, 2.2, 2.7, 3.25, 3.85, 4.55, 5.25],
  '20m': [0, 1.85, 2.3, 2.75, 3.25, 3.85, 4.45],
  ftp: [0, 1.75, 2.15, 2.6, 3.1, 3.65, 4.25],
};

export function ageFromBirthYear(
  birthYear: number | null | undefined,
  refYear = new Date().getUTCFullYear()
): number | null {
  if (birthYear == null || !Number.isFinite(birthYear)) return null;
  const age = refYear - Math.round(birthYear);
  if (age < 10 || age > 110) return null;
  return age;
}

export function getAgeBracket(age: number | null | undefined): AgeBracketInfo {
  if (age == null || !Number.isFinite(age)) return AGE_BRACKETS[0];
  for (const b of AGE_BRACKETS) {
    if (age >= b.minAge && (b.maxAge === null || age <= b.maxAge)) {
      return b;
    }
  }
  return AGE_BRACKETS[AGE_BRACKETS.length - 1];
}

export function getScaledThresholds(
  durationKey: PowerProfileDurationKey,
  age: number | null | undefined,
  sex: RiderSex | null | undefined
): number[] {
  const bracket = getAgeBracket(age);
  const factor =
    durationKey === '5s'
      ? bracket.sprintFactor
      : durationKey === '1m'
        ? (bracket.sprintFactor + bracket.aerobicFactor) / 2
        : bracket.aerobicFactor;

  const male = OPEN_MALE_THRESHOLDS[durationKey];
  const female = OPEN_FEMALE_THRESHOLDS[durationKey];
  const base =
    sex === 'female'
      ? female
      : sex === 'other'
        ? male.map((m, i) => (m + female[i]) / 2)
        : male;

  return base.map((v) => Math.round(v * factor * 100) / 100);
}

export interface PowerProfileBenchmarkResult {
  key: PowerProfileDurationKey;
  label: string;
  durationSec: number;
  watts: number | null;
  wPerKg: number | null;
  tier: PowerTierMeta | null;
  tierIndex: number; // 0..6, or -1 if no data
  /** Estimated percentile within the rider's age/sex cohort (1..99) */
  estimatedPercentile: number | null;
  /** Progress 0..100 across the benchmark bar */
  barPct: number;
  nextTierLabel: string | null;
  nextTierWPerKg: number | null;
  thresholds: number[];
}

export interface FullPowerProfileReport {
  age: number | null;
  sex: RiderSex | null;
  bracket: AgeBracketInfo;
  entries: PowerProfileBenchmarkResult[];
  overallTier: PowerTierMeta | null;
  ageGradedFtpEquivalentWPerKg: number | null;
}

const DURATION_META: Record<PowerProfileDurationKey, { label: string; durationSec: number }> = {
  '5s': { label: '5 sec Sprint', durationSec: 5 },
  '1m': { label: '1 min Anaerobic', durationSec: 60 },
  '5m': { label: '5 min VO2 Max', durationSec: 300 },
  '20m': { label: '20 min Threshold', durationSec: 1200 },
  ftp: { label: 'FTP (60m)', durationSec: 3600 },
};

const TIER_PERCENTILE_ANCHORS = [5, 25, 45, 65, 80, 92, 98, 99.5];

export function evaluatePowerProfileEntry(
  key: PowerProfileDurationKey,
  watts: number | null,
  weightKg: number | null,
  age: number | null | undefined,
  sex: RiderSex | null | undefined
): PowerProfileBenchmarkResult {
  const meta = DURATION_META[key];
  const thresholds = getScaledThresholds(key, age, sex);
  const wPerKg =
    watts !== null && weightKg !== null && weightKg > 0
      ? Math.round((watts / weightKg) * 100) / 100
      : null;

  if (wPerKg === null) {
    return {
      key,
      label: meta.label,
      durationSec: meta.durationSec,
      watts,
      wPerKg: null,
      tier: null,
      tierIndex: -1,
      estimatedPercentile: null,
      barPct: 0,
      nextTierLabel: POWER_TIERS[1].shortLabel,
      nextTierWPerKg: thresholds[1],
      thresholds,
    };
  }

  let tierIndex = 0;
  for (let i = thresholds.length - 1; i >= 0; i--) {
    if (wPerKg >= thresholds[i]) {
      tierIndex = i;
      break;
    }
  }

  const tier = POWER_TIERS[tierIndex];
  const low = thresholds[tierIndex];
  const high = tierIndex < thresholds.length - 1 ? thresholds[tierIndex + 1] : low * 1.15;
  const frac = high > low ? Math.min(1, Math.max(0, (wPerKg - low) / (high - low))) : 1;

  const pctLow = TIER_PERCENTILE_ANCHORS[tierIndex];
  const pctHigh = TIER_PERCENTILE_ANCHORS[tierIndex + 1] ?? 99.5;
  const estimatedPercentile = Math.min(99, Math.max(1, Math.round(pctLow + frac * (pctHigh - pctLow))));

  const topVal = thresholds[thresholds.length - 1] * 1.1;
  const barPct = Math.min(100, Math.max(4, Math.round((wPerKg / topVal) * 100)));

  return {
    key,
    label: meta.label,
    durationSec: meta.durationSec,
    watts: watts !== null ? Math.round(watts) : null,
    wPerKg,
    tier,
    tierIndex,
    estimatedPercentile,
    barPct,
    nextTierLabel: tierIndex < POWER_TIERS.length - 1 ? POWER_TIERS[tierIndex + 1].shortLabel : null,
    nextTierWPerKg: tierIndex < thresholds.length - 1 ? thresholds[tierIndex + 1] : null,
    thresholds,
  };
}

export function evaluateFullPowerProfile(
  mmp: MmpPoint[],
  ftpWatts: number | null,
  weightKg: number | null,
  age: number | null | undefined,
  sex: RiderSex | null | undefined
): FullPowerProfileReport {
  const bracket = getAgeBracket(age);
  const bySec = new Map<number, number>();
  for (const pt of mmp) {
    bySec.set(pt.durationSec, pt.watts);
  }

  const keys: PowerProfileDurationKey[] = ['5s', '1m', '5m', '20m', 'ftp'];
  const entries = keys.map((key) => {
    const watts = key === 'ftp' ? ftpWatts : (bySec.get(DURATION_META[key].durationSec) ?? null);
    return evaluatePowerProfileEntry(key, watts, weightKg, age, sex);
  });

  const valid = entries.filter((e) => e.tierIndex >= 0);
  const overallTier =
    valid.length > 0
      ? POWER_TIERS[
          Math.round(valid.reduce((acc, e) => acc + e.tierIndex, 0) / valid.length)
        ]
      : null;

  const ftpEntry = entries.find((e) => e.key === 'ftp');
  const ageGradedFtpEquivalentWPerKg =
    ftpEntry?.wPerKg != null && bracket.aerobicFactor > 0
      ? Math.round((ftpEntry.wPerKg / bracket.aerobicFactor) * 100) / 100
      : null;

  return {
    age: age ?? null,
    sex: sex ?? null,
    bracket,
    entries,
    overallTier,
    ageGradedFtpEquivalentWPerKg,
  };
}

export type Vo2MaxSource = '5m_power' | 'ftp' | 'hr_ratio';

export interface Vo2MaxEstimate {
  value: number;
  source: Vo2MaxSource;
  sourceLabel: string;
  best5mWatts: number | null;
  /** True when derived from a submaximal 5-min effort (floor, not a true lab ceiling) */
  isSubmaximalFloor?: boolean;
  caveat?: string;
}

/**
 * Estimates cycling VO2 max (mL/kg/min):
 * 1) Primary (ACSM / Hawley & Noakes): 10.8 * (Best_5m_Power / Weight_kg) + 7.0
 * 2) FTP fallback (MAP ≈ FTP / 0.80): 10.8 * (FTP / 0.80 / Weight_kg) + 7.0
 * 3) HR-only fallback (Uth-Sørensen): 15.3 * (MaxHR / AwakeRestingHR)
 */
export function estimateVo2Max(params: {
  best5mWatts?: number | null;
  ftpWatts?: number | null;
  weightKg?: number | null;
  maxHr?: number | null;
  restingHr?: number | null;
}): Vo2MaxEstimate | null {
  const { best5mWatts, ftpWatts, weightKg, maxHr, restingHr } = params;

  if (best5mWatts != null && best5mWatts > 0 && weightKg != null && weightKg > 0) {
    const val = Math.round((10.8 * (best5mWatts / weightKg) + 7.0) * 10) / 10;
    const isSubmaximalFloor =
      ftpWatts != null && ftpWatts > 0 ? best5mWatts <= ftpWatts * 1.2 : true;
    return {
      value: val,
      source: '5m_power',
      sourceLabel: isSubmaximalFloor
        ? '5-min Best Power (Submaximal Floor)'
        : '5-min Peak Power (ACSM)',
      best5mWatts: Math.round(best5mWatts),
      isSubmaximalFloor,
      caveat: isSubmaximalFloor
        ? 'Derived from a submaximal 5-min effort — treat as a floor (≥ value), ±10% vs lab testing.'
        : 'ACSM cycling power estimate (±10% vs lab gas-exchange testing).',
    };
  }

  if (ftpWatts != null && ftpWatts > 0 && weightKg != null && weightKg > 0) {
    const mapWatts = ftpWatts / 0.8;
    const val = Math.round((10.8 * (mapWatts / weightKg) + 7.0) * 10) / 10;
    return {
      value: val,
      source: 'ftp',
      sourceLabel: 'FTP-Derived Estimate',
      best5mWatts: null,
      isSubmaximalFloor: true,
      caveat: 'Estimated from FTP (MAP ≈ FTP ÷ 0.80), ±10% vs lab testing.',
    };
  }

  if (maxHr != null && maxHr > 90 && restingHr != null && restingHr >= 45) {
    const val = Math.round(15.3 * (maxHr / restingHr) * 10) / 10;
    return {
      value: val,
      source: 'hr_ratio',
      sourceLabel: 'Awake HR Ratio (Uth Fallback)',
      best5mWatts: null,
      caveat:
        'HR-ratio fallback expects awake seated RHR (not overnight watch HR) and can overestimate on strong bradycardic hearts.',
    };
  }

  return null;
}

export interface Vo2MaxRating {
  tierLabel: 'Poor' | 'Fair' | 'Good' | 'Excellent' | 'Superior';
  color: string;
  ageGroupLabel: string;
  percentileHint: string;
  thresholds: [number, number, number, number]; // [Fair, Good, Excellent, Superior]
}

interface Vo2AgeNorm {
  minAge: number;
  maxAge: number | null;
  label: string;
  male: [number, number, number, number]; // lower bounds for [Fair, Good, Excellent, Superior]
  female: [number, number, number, number];
}

// Cooper Institute / FRIEND Registry cardiorespiratory fitness norms (mL/kg/min)
const VO2_NORMS: readonly Vo2AgeNorm[] = [
  { minAge: 0, maxAge: 29, label: 'Age <30', male: [35, 42, 49, 55], female: [28, 34, 40, 46] },
  { minAge: 30, maxAge: 39, label: 'Age 30–39', male: [33, 40, 46, 52], female: [27, 32, 37, 43] },
  { minAge: 40, maxAge: 49, label: 'Age 40–49', male: [30, 36, 42, 48], female: [24, 29, 34, 40] },
  { minAge: 50, maxAge: 59, label: 'Age 50–59', male: [26, 32, 38, 44], female: [21, 26, 31, 36] },
  { minAge: 60, maxAge: 69, label: 'Age 60–69', male: [23, 27, 32, 37], female: [19, 23, 27, 32] },
  { minAge: 70, maxAge: null, label: 'Age 70+', male: [20, 24, 29, 34], female: [17, 20, 24, 29] },
];

export function evaluateVo2Max(
  vo2Max: number | null,
  age: number | null | undefined,
  sex: RiderSex | null | undefined
): Vo2MaxRating | null {
  if (vo2Max == null || !Number.isFinite(vo2Max)) return null;
  const effectiveAge = age ?? 35;
  const norm =
    VO2_NORMS.find((n) => effectiveAge >= n.minAge && (n.maxAge === null || effectiveAge <= n.maxAge)) ??
    VO2_NORMS[0];

  const thresholds: [number, number, number, number] =
    sex === 'female'
      ? norm.female
      : sex === 'other'
        ? [
            Math.round((norm.male[0] + norm.female[0]) / 2),
            Math.round((norm.male[1] + norm.female[1]) / 2),
            Math.round((norm.male[2] + norm.female[2]) / 2),
            Math.round((norm.male[3] + norm.female[3]) / 2),
          ]
        : norm.male;

  if (vo2Max >= thresholds[3]) {
    return { tierLabel: 'Superior', color: '#a855f7', ageGroupLabel: norm.label, percentileHint: 'Top 10%', thresholds };
  }
  if (vo2Max >= thresholds[2]) {
    return { tierLabel: 'Excellent', color: '#10b981', ageGroupLabel: norm.label, percentileHint: '75–90th pct', thresholds };
  }
  if (vo2Max >= thresholds[1]) {
    return { tierLabel: 'Good', color: '#3b82f6', ageGroupLabel: norm.label, percentileHint: '50–75th pct', thresholds };
  }
  if (vo2Max >= thresholds[0]) {
    return { tierLabel: 'Fair', color: '#f59e0b', ageGroupLabel: norm.label, percentileHint: '25–50th pct', thresholds };
  }
  return { tierLabel: 'Poor', color: '#64748b', ageGroupLabel: norm.label, percentileHint: '<25th pct', thresholds };
}
