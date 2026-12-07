import type {
  FormZone,
  PeriodComparison,
  PeriodSummary,
  PersonalRecord,
  PmcPoint,
  RecoveryEstimate,
  WorkoutSummary,
  ZoneDistributionEntry,
} from '@velolab/shared';
import { mergeMmpCurves } from './mmp.js';

function round(v: number, digits = 1): number {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function classifyFormZone(tsb: number): FormZone {
  if (tsb < -30) return 'high_risk';
  if (tsb < -10) return 'optimal';
  if (tsb < 5) return 'gray';
  if (tsb <= 25) return 'fresh';
  return 'transition';
}

/**
 * Computes daily Performance Management Chart (CTL 42d, ATL 7d, TSB) from the first
 * workout date through endDate (defaulting to today UTC), then optionally slices to
 * [startDate, endDate] so custom date ranges preserve accurate historical warm-up.
 */
export function computePmcSeries(
  workouts: WorkoutSummary[],
  startDate?: string,
  endDate?: string
): PmcPoint[] {
  const active = workouts.filter((w) => !w.isCroppedSubset);
  if (active.length === 0) return [];

  const dailyTss = new Map<string, number>();
  let minDate = active[0].startedAt.slice(0, 10);
  let maxRideDate = minDate;

  for (const w of active) {
    const day = w.startedAt.slice(0, 10);
    if (day < minDate) minDate = day;
    if (day > maxRideDate) maxRideDate = day;
    dailyTss.set(day, (dailyTss.get(day) ?? 0) + (w.tss ?? 0));
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const seriesStart = startDate && startDate < minDate ? startDate : minDate;
  const seriesEnd = endDate ?? (maxRideDate > todayIso ? maxRideDate : todayIso);

  const series: PmcPoint[] = [];
  let ctl = 0;
  let atl = 0;

  let cursor = seriesStart;
  while (cursor <= seriesEnd) {
    const tss = round(dailyTss.get(cursor) ?? 0, 1);
    const tsb = ctl - atl; // Standard TrainingPeaks convention: Form entering today
    ctl = ctl + (tss - ctl) / 42;
    atl = atl + (tss - atl) / 7;

    const acwr = ctl >= 10 ? round(atl / ctl, 2) : null;
    const prev7 = series.length >= 7 ? series[series.length - 7] : null;
    const ctlRampRate = prev7 ? round(ctl - prev7.ctl, 1) : null;

    series.push({
      date: cursor,
      tss,
      ctl: round(ctl, 1),
      atl: round(atl, 1),
      tsb: round(tsb, 1),
      acwr,
      ctlRampRate,
      formZone: classifyFormZone(tsb),
    });

    cursor = addDays(cursor, 1);
  }

  return series.filter((p) => {
    if (startDate && p.date < startDate) return false;
    if (endDate && p.date > endDate) return false;
    return true;
  });
}

/**
 * Transparent Recovery Time Estimate:
 * - When CTL >= 15 (established PMC history): projects CTL (42d) & ATL (7d)
 *   forward with 0 TSS rest days until Form (TSB = CTL - ATL) returns to >= 0,
 *   capped at 96h (4 days) for practical training guidance.
 * - When CTL < 15 (early history / cold-start PMC): Banister's TSB has an
 *   artificial deficit because CTL starts at 0, so we use acute ride-TSS
 *   recovery (~0.45h per TSS point from recent sessions minus elapsed rest)
 *   and clearly explain why in formulaSummary.
 */
export function computeRecoveryEstimate(pmc: PmcPoint[]): RecoveryEstimate | null {
  if (pmc.length === 0) return null;
  const latest = pmc[pmc.length - 1];
  const currentCtl = latest.ctl;
  const currentAtl = latest.atl;
  const currentTsb = round(currentCtl - currentAtl, 1);

  if (currentTsb >= 0 || currentAtl <= 0.1) {
    return {
      hoursToZeroTsb: 0,
      daysToZeroTsb: 0,
      currentCtl,
      currentAtl,
      currentTsb,
      status: 'fresh',
      formulaSummary: `CTL ${currentCtl.toFixed(1)} − ATL ${currentAtl.toFixed(1)} = ${currentTsb >= 0 ? '+' : ''}${currentTsb.toFixed(1)} TSB (already ≥ 0 → Fresh)`,
    };
  }

  // Cold-start PMC guard: when CTL < 15, Banister decay exaggerates recovery (e.g. 200+ hours)
  // because CTL hasn't had 6 weeks to build yet. Use realistic acute ride-TSS recovery instead.
  if (currentCtl < 15) {
    let lastActiveIdx = -1;
    for (let i = pmc.length - 1; i >= 0; i--) {
      if (pmc[i].tss > 0) {
        lastActiveIdx = i;
        break;
      }
    }
    if (lastActiveIdx === -1) {
      return {
        hoursToZeroTsb: 0,
        daysToZeroTsb: 0,
        currentCtl,
        currentAtl,
        currentTsb,
        status: 'fresh',
        formulaSummary: `No recent TSS logged — Fresh (0h).`,
      };
    }

    const lastTss = pmc[lastActiveIdx].tss;
    const daysSinceLast = pmc.length - 1 - lastActiveIdx;
    const recentStart = Math.max(0, pmc.length - 3);
    let tss3d = 0;
    for (let i = recentStart; i < pmc.length; i++) {
      tss3d += pmc[i].tss;
    }

    const baseHours = Math.min(
      72,
      Math.round(lastTss * 0.45 + Math.max(0, tss3d - lastTss) * 0.15)
    );
    const remainingHours = Math.max(0, baseHours - daysSinceLast * 24);
    const daysRounded = round(remainingHours / 24, 1);
    const status =
      remainingHours === 0 ? 'fresh' : remainingHours <= 36 ? 'recovering' : 'heavy';

    return {
      hoursToZeroTsb: remainingHours,
      daysToZeroTsb: daysRounded,
      currentCtl,
      currentAtl,
      currentTsb,
      status,
      formulaSummary: `Early history (CTL ${currentCtl.toFixed(1)} < 15): acute recovery from ${Math.round(lastTss)} TSS (${daysSinceLast === 0 ? 'today' : `${daysSinceLast}d ago`}) ≈ ${remainingHours}h (switches to full Banister TSB decay once CTL ≥ 15)`,
    };
  }

  let c = currentCtl;
  let a = currentAtl;
  let days = 0;
  const maxDays = 14;

  while (days < maxDays && c - a < 0) {
    const prevDiff = a - c;
    c = c * (41 / 42);
    a = a * (6 / 7);
    const nextDiff = a - c;
    if (nextDiff <= 0) {
      const frac = prevDiff > nextDiff ? prevDiff / (prevDiff - nextDiff) : 1;
      days += Math.min(1, Math.max(0, frac));
      break;
    }
    days += 1;
  }

  const rawHours = Math.round(days * 24);
  const hoursRounded = Math.min(96, rawHours);
  const daysRounded = round(hoursRounded / 24, 1);
  const status = hoursRounded <= 48 ? 'recovering' : 'heavy';

  return {
    hoursToZeroTsb: hoursRounded,
    daysToZeroTsb: daysRounded,
    currentCtl,
    currentAtl,
    currentTsb,
    status,
    formulaSummary: `CTL ${currentCtl.toFixed(1)} (42d) vs ATL ${currentAtl.toFixed(1)} (7d) → TSB ${currentTsb.toFixed(1)} recovers in ~${hoursRounded}h (${daysRounded}d at 0 TSS${rawHours > 96 ? `, capped at 96h from ${rawHours}h full taper` : ''})`,
  };
}

const PR_POWER_DURATIONS: readonly { sec: number; key: string; label: string }[] = [
  { sec: 5, key: 'mmp_5s', label: '5s Peak Power' },
  { sec: 15, key: 'mmp_15s', label: '15s Peak Power' },
  { sec: 60, key: 'mmp_1m', label: '1m Peak Power' },
  { sec: 300, key: 'mmp_5m', label: '5m Peak Power' },
  { sec: 1200, key: 'mmp_20m', label: '20m Peak Power' },
  { sec: 3600, key: 'mmp_60m', label: '60m Peak Power' },
];

export function computePersonalRecords(workouts: WorkoutSummary[]): {
  records: PersonalRecord[];
  byWorkoutId: Record<number, PersonalRecord[]>;
} {
  const active = workouts.filter((w) => !w.isCroppedSubset);
  const best = new Map<string, PersonalRecord>();

  for (const w of active) {
    for (const dur of PR_POWER_DURATIONS) {
      const pt = w.mmp.find((p) => p.durationSec === dur.sec);
      if (!pt || pt.watts <= 0) continue;
      const prev = best.get(dur.key);
      if (!prev || pt.watts > prev.value) {
        best.set(dur.key, {
          key: dur.key,
          label: dur.label,
          category: 'power',
          durationSec: dur.sec,
          value: pt.watts,
          unit: 'W',
          workoutId: w.id,
          workoutTitle: w.title,
          achievedAt: w.startedAt,
        });
      }
    }

    const volumeChecks: Array<{ key: string; label: string; value: number; unit: string }> = [
      { key: 'longest_distance', label: 'Longest Ride', value: w.distanceM, unit: 'm' },
      { key: 'biggest_climb', label: 'Biggest Climb', value: w.elevationGainM, unit: 'm' },
      { key: 'highest_tss', label: 'Highest TSS', value: w.tss ?? 0, unit: 'TSS' },
    ];

    for (const check of volumeChecks) {
      if (check.value <= 0) continue;
      const prev = best.get(check.key);
      if (!prev || check.value > prev.value) {
        best.set(check.key, {
          key: check.key,
          label: check.label,
          category: 'volume',
          value: check.value,
          unit: check.unit,
          workoutId: w.id,
          workoutTitle: w.title,
          achievedAt: w.startedAt,
        });
      }
    }
  }

  const records = Array.from(best.values());
  const byWorkoutId: Record<number, PersonalRecord[]> = {};
  for (const pr of records) {
    if (!byWorkoutId[pr.workoutId]) byWorkoutId[pr.workoutId] = [];
    byWorkoutId[pr.workoutId].push(pr);
  }

  return { records, byWorkoutId };
}

function aggregateZones(zoneLists: ZoneDistributionEntry[][]): ZoneDistributionEntry[] {
  const byZone = new Map<number, ZoneDistributionEntry>();
  let totalSec = 0;

  for (const list of zoneLists) {
    for (const z of list) {
      totalSec += z.seconds;
      const existing = byZone.get(z.zone);
      if (existing) {
        existing.seconds += z.seconds;
      } else {
        byZone.set(z.zone, { ...z });
      }
    }
  }

  return Array.from(byZone.values())
    .sort((a, b) => a.zone - b.zone)
    .map((z) => ({
      ...z,
      pct: totalSec > 0 ? round((z.seconds / totalSec) * 100, 1) : 0,
    }));
}

function avgNonNull(values: (number | null)[], digits = 1): number | null {
  let sum = 0;
  let count = 0;
  for (const v of values) {
    if (v !== null && Number.isFinite(v)) {
      sum += v;
      count++;
    }
  }
  return count > 0 ? round(sum / count, digits) : null;
}

export function computePeriodSummary(
  allWorkouts: WorkoutSummary[],
  startDate: string,
  endDate: string
): PeriodSummary {
  const periodWorkouts = allWorkouts.filter((w) => {
    if (w.isCroppedSubset) return false;
    const d = w.startedAt.slice(0, 10);
    return d >= startDate && d <= endDate;
  });

  const pmc = computePmcSeries(allWorkouts, startDate, endDate);
  const lastPmc = pmc.length > 0 ? pmc[pmc.length - 1] : null;

  let peakEftp: number | null = null;
  for (const w of periodWorkouts) {
    if (w.eftpWatts !== null && (peakEftp === null || w.eftpWatts > peakEftp)) {
      peakEftp = w.eftpWatts;
    }
  }

  return {
    startDate,
    endDate,
    rideCount: periodWorkouts.length,
    totalDurationSec: round(
      periodWorkouts.reduce((acc, w) => acc + w.durationSec, 0),
      0
    ),
    totalDistanceM: round(
      periodWorkouts.reduce((acc, w) => acc + w.distanceM, 0),
      1
    ),
    totalElevationGainM: round(
      periodWorkouts.reduce((acc, w) => acc + w.elevationGainM, 0),
      1
    ),
    totalTss: round(
      periodWorkouts.reduce((acc, w) => acc + (w.tss ?? 0), 0),
      1
    ),
    totalWorkKj: round(
      periodWorkouts.reduce((acc, w) => acc + (w.workKj ?? 0), 0),
      1
    ),
    avgPower: avgNonNull(periodWorkouts.map((w) => w.avgPower), 1),
    avgNormalizedPower: avgNonNull(periodWorkouts.map((w) => w.normalizedPower), 1),
    avgHr: avgNonNull(periodWorkouts.map((w) => w.avgHr), 1),
    avgEfficiencyFactor: avgNonNull(periodWorkouts.map((w) => w.efficiencyFactor), 3),
    avgDecouplingPct: avgNonNull(periodWorkouts.map((w) => w.aerobicDecouplingPct), 2),
    avgDraftPct: avgNonNull(
      periodWorkouts.map((w) => (w.draftStats.hasDraft ? w.draftStats.avgDraftPct : null)),
      1
    ),
    avgIntensityFactor: avgNonNull(periodWorkouts.map((w) => w.intensityFactor), 2),
    peakEftp,
    endCtl: lastPmc?.ctl ?? null,
    endAtl: lastPmc?.atl ?? null,
    endTsb: lastPmc?.tsb ?? null,
    mmp: mergeMmpCurves(periodWorkouts.map((w) => w.mmp)),
    powerZones: aggregateZones(periodWorkouts.map((w) => w.powerZones)),
    hrZones: aggregateZones(periodWorkouts.map((w) => w.hrZones)),
  };
}

function nullableDelta(a: number | null, b: number | null, digits = 2): number | null {
  if (a === null || b === null) return null;
  return round(a - b, digits);
}

export function computePeriodComparison(
  allWorkouts: WorkoutSummary[],
  rangeA: { startDate: string; endDate: string },
  rangeB: { startDate: string; endDate: string }
): PeriodComparison {
  const periodA = computePeriodSummary(allWorkouts, rangeA.startDate, rangeA.endDate);
  const periodB = computePeriodSummary(allWorkouts, rangeB.startDate, rangeB.endDate);

  return {
    periodA,
    periodB,
    deltas: {
      rideCount: periodA.rideCount - periodB.rideCount,
      durationSec: periodA.totalDurationSec - periodB.totalDurationSec,
      distanceM: round(periodA.totalDistanceM - periodB.totalDistanceM, 1),
      elevationGainM: round(periodA.totalElevationGainM - periodB.totalElevationGainM, 1),
      tss: round(periodA.totalTss - periodB.totalTss, 1),
      avgEfficiencyFactor: nullableDelta(
        periodA.avgEfficiencyFactor,
        periodB.avgEfficiencyFactor,
        3
      ),
      avgDecouplingPct: nullableDelta(periodA.avgDecouplingPct, periodB.avgDecouplingPct, 2),
      avgDraftPct: nullableDelta(periodA.avgDraftPct, periodB.avgDraftPct, 1),
      peakEftp: nullableDelta(periodA.peakEftp, periodB.peakEftp, 0),
    },
  };
}
