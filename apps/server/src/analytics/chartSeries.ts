import type {
  AnchorChangeEntry,
  ChartMetricId,
  ChartOverlayMarkers,
  ChartPreset,
  ChartRangeOption,
  ChartSeriesDefinition,
  ChartSeriesResponse,
  DailyWellness,
  PmcPoint,
  ProfileSnapshot,
  WellnessBaseline,
  WorkoutSummary,
} from '@velolab/shared';
import {
  DEFAULT_TYPICAL_WEEKLY_TSS,
  effectiveWorkoutTss,
  isHardSessionForLoad,
} from './pmc.js';
import {
  evaluateResourcesForDate,
  resolveActivityStepsToSubtract,
  toLocalIsoDate,
  todayInTimezone,
} from './resources.js';
import { effectiveSleepSecs } from './wellness.js';

export const BUILTIN_CHART_PRESETS: ChartPreset[] = [
  {
    id: 'builtin_recovery',
    name: 'Recovery',
    metrics: ['resources', 'sleep', 'hrv', 'rhr'],
    range: '28',
    mode: 'normalized',
    rolling7d: false,
    isBuiltIn: true,
  },
  {
    id: 'builtin_jeopardy',
    name: 'Jeopardy watch',
    metrics: ['load7d', 'hrv', 'sleep'],
    range: '28',
    mode: 'normalized',
    rolling7d: false,
    isBuiltIn: true,
  },
  {
    id: 'builtin_fitness',
    name: 'Fitness & Efficiency',
    metrics: ['ctl', 'ef', 'decoupling'],
    range: '90',
    mode: 'normalized',
    rolling7d: true,
    isBuiltIn: true,
  },
];

function addDaysIso(isoDate: string, delta: number): string {
  const d = new Date(`${isoDate.slice(0, 10)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function round(n: number, digits = 2): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

function meanOrNull(nums: (number | null)[]): number | null {
  const valid = nums.filter((v): v is number => v != null && Number.isFinite(v));
  if (valid.length === 0) return null;
  return valid.reduce((a, b) => a + b, 0) / valid.length;
}

function sdOrFallback(nums: (number | null)[], fallback: number): number {
  const valid = nums.filter((v): v is number => v != null && Number.isFinite(v));
  if (valid.length < 3) return fallback;
  const mean = valid.reduce((a, b) => a + b, 0) / valid.length;
  const variance = valid.reduce((s, v) => s + (v - mean) ** 2, 0) / valid.length;
  const sd = Math.sqrt(variance);
  return sd >= fallback * 0.25 ? round(sd, 3) : fallback;
}

/**
 * Builds the full registered time-series dataset for the Custom Metric Chart (/chart).
 * Retroactively backfills Morning Resources and Non-Activity Steps across the entire
 * requested range (7 / 14 / 28 / 90 / 180 / all) using pure historical evaluation.
 */
export function computeChartTimeSeries(params: {
  allWorkouts: WorkoutSummary[];
  pmc: PmcPoint[];
  profile: ProfileSnapshot;
  profileSnapshots: ProfileSnapshot[];
  anchorChanges?: AnchorChangeEntry[];
  wellnessEntries: DailyWellness[];
  wellnessBaseline: WellnessBaseline;
  range: ChartRangeOption;
  referenceDate?: string;
}): ChartSeriesResponse {
  const {
    allWorkouts,
    pmc,
    profile,
    profileSnapshots,
    anchorChanges: storedAnchorChanges = [],
    wellnessEntries,
    wellnessBaseline,
    range,
  } = params;

  const timezone = profile.timezone?.trim() || 'America/New_York';
  const endDate = params.referenceDate
    ? toLocalIsoDate(params.referenceDate, timezone)
    : todayInTimezone(timezone);

  const activeWorkouts = allWorkouts.filter((w) => !w.isCroppedSubset);
  const workoutsByLocalDate = new Map<string, WorkoutSummary[]>();
  for (const w of activeWorkouts) {
    const localDate = toLocalIsoDate(w.startedAt, timezone);
    const list = workoutsByLocalDate.get(localDate) ?? [];
    list.push(w);
    workoutsByLocalDate.set(localDate, list);
  }

  const sortedWellness = [...wellnessEntries].sort((a, b) => (a.date < b.date ? -1 : 1));
  const wellnessByDate = new Map<string, DailyWellness>();
  for (const w of sortedWellness) {
    wellnessByDate.set(w.date, w);
  }

  const pmcByDate = new Map<string, PmcPoint>();
  for (const p of pmc) {
    pmcByDate.set(p.date, p);
  }

  // Determine earliest date across workouts and wellness for 'all'
  let earliestDate = addDaysIso(endDate, -27);
  if (range === 'all') {
    const candidates: string[] = [];
    for (const d of workoutsByLocalDate.keys()) candidates.push(d);
    if (sortedWellness.length > 0) candidates.push(sortedWellness[0].date);
    if (pmc.length > 0) candidates.push(pmc[0].date);
    if (candidates.length > 0) {
      candidates.sort();
      earliestDate = candidates[0];
    }
  } else {
    const days = Number(range) || 28;
    earliestDate = addDaysIso(endDate, -(days - 1));
  }

  // Cap 'all' to 730 days to keep payload crisp
  const maxEarliest = addDaysIso(endDate, -730);
  if (earliestDate < maxEarliest) earliestDate = maxEarliest;

  const dates: string[] = [];
  let cursor = earliestDate;
  while (cursor <= endDate) {
    dates.push(cursor);
    cursor = addDaysIso(cursor, 1);
  }

  const strideM =
    profile.strideLengthM != null && profile.strideLengthM >= 0.4 && profile.strideLengthM <= 1.2
      ? profile.strideLengthM
      : 0.75;
  const sleepNeed =
    profile.sleepNeedHours != null && profile.sleepNeedHours >= 5 && profile.sleepNeedHours <= 10
      ? profile.sleepNeedHours
      : 7.5;
  const typicalWeeklyTss =
    profile.typicalWeeklyTss != null && profile.typicalWeeklyTss > 0
      ? profile.typicalWeeklyTss
      : DEFAULT_TYPICAL_WEEKLY_TSS;

  // Precompute daily total load (rides + strength + hikes) for rolling 7-day load
  const dailyLoadByDate = new Map<string, number>();
  for (const [d, list] of workoutsByLocalDate.entries()) {
    dailyLoadByDate.set(
      d,
      round(
        list.reduce((s, w) => s + effectiveWorkoutTss(w, allWorkouts), 0),
        1
      )
    );
  }

  const sleepVals: (number | null)[] = [];
  const sleepNotes: (string | null)[] = [];
  const hrvVals: (number | null)[] = [];
  const rhrVals: (number | null)[] = [];
  const dailyLoadVals: (number | null)[] = [];
  const srpeLoadVals: (number | null)[] = [];
  const load7dVals: (number | null)[] = [];
  const ctlVals: (number | null)[] = [];
  const atlVals: (number | null)[] = [];
  const tsbVals: (number | null)[] = [];
  const resourcesVals: (number | null)[] = [];
  const resourcesNotes: (string | null)[] = [];
  const stepsVals: (number | null)[] = [];
  const nonActStepsVals: (number | null)[] = [];
  const weightVals: (number | null)[] = [];
  const weightNotes: (string | null)[] = [];
  const decouplingVals: (number | null)[] = [];
  const efVals: (number | null)[] = [];

  // Filter out default/demo placeholder snapshots for weight fallback & approx anchor markers
  const realSnapshots = [...profileSnapshots]
    .filter((s) => {
      const n = (s.notes ?? '').toLowerCase();
      if (s.effectiveDate === '2020-01-01' && s.ftpWatts === 250 && s.weightKg === 75) return false;
      if (n.includes('initial default profile')) return false;
      if ((s.effectiveDate === '2026-10-01' && s.ftpWatts === 245 && s.weightKg === 76) || n.includes('base block starting test')) {
        return false;
      }
      return true;
    })
    .sort((a, b) => (a.effectiveDate < b.effectiveDate ? -1 : 1));

  const hardDays: string[] = [];
  const legDays: string[] = [];
  const jeopardyDays: Array<{ date: string; reason: string }> = [];
  let firstCalDate: string | null = null;
  let lastCalDate: string | null = null;

  for (const d of dates) {
    const well = wellnessByDate.get(d) ?? null;
    const pmcPt = pmcByDate.get(d) ?? null;
    const dayWorkouts = workoutsByLocalDate.get(d) ?? [];

    // Wellness raw values (honoring non-destructive sleep overrides)
    const effSleep = effectiveSleepSecs(well);
    const sleepHrs = effSleep != null ? round(effSleep / 3600, 2) : null;
    sleepVals.push(sleepHrs);
    sleepNotes.push(
      well?.sleepOverrideSecs != null
        ? `${well.sleepOverrideSource === 'cpap' ? 'CPAP' : 'Manual'} override${
            well.sleepSecs != null ? ` (watch ${(well.sleepSecs / 3600).toFixed(1)}h)` : ''
          }${well.sleepOverrideReason ? ` · ${well.sleepOverrideReason}` : ''}`
        : null
    );
    hrvVals.push(well?.hrv != null ? round(well.hrv, 1) : null);
    rhrVals.push(well?.restingHr != null ? round(well.restingHr, 1) : null);

    // Session-RPE load (sRPE * durationMin) summed across the day's workouts with RPE
    const rpeWorkouts = dayWorkouts.filter((w) => w.rpe != null && w.rpe > 0 && w.durationSec > 0);
    const daySrpe =
      rpeWorkouts.length > 0
        ? Math.round(rpeWorkouts.reduce((sum, w) => sum + w.rpe! * (w.durationSec / 60), 0))
        : null;
    srpeLoadVals.push(daySrpe);

    // Weight: prefer daily wellness scale reading; otherwise carry forward real profile snapshot weight (explicitly tagged!)
    if (well?.weightKg != null && well.weightKg > 30 && well.weightKg < 250) {
      weightVals.push(round(well.weightKg, 1));
      weightNotes.push(null);
    } else {
      let snapWeight: number | null = null;
      for (let i = realSnapshots.length - 1; i >= 0; i--) {
        if (realSnapshots[i].effectiveDate <= d && realSnapshots[i].weightKg > 30) {
          snapWeight = round(realSnapshots[i].weightKg, 1);
          break;
        }
      }
      if (snapWeight == null && realSnapshots.length === 0 && profile.weightKg > 30) {
        snapWeight = round(profile.weightKg, 1);
      }
      weightVals.push(snapWeight);
      weightNotes.push(snapWeight != null ? 'profile weight' : null);
    }

    // Steps & backfilled Non-Activity Steps
    const totalSteps = well?.steps != null ? Math.round(well.steps) : null;
    const subSteps = dayWorkouts.reduce(
      (s, w) => s + resolveActivityStepsToSubtract(w, strideM),
      0
    );
    stepsVals.push(totalSteps);
    nonActStepsVals.push(totalSteps != null ? Math.max(0, totalSteps - subSteps) : null);

    // Daily load & rolling 7-day load (all workouts incl. strength)
    const todayLoad = dailyLoadByDate.get(d) ?? 0;
    dailyLoadVals.push(todayLoad);
    let sum7 = 0;
    for (let off = 0; off < 7; off++) {
      sum7 += dailyLoadByDate.get(addDaysIso(d, -off)) ?? 0;
    }
    load7dVals.push(round(sum7, 1));

    // PMC values & calibrating range
    ctlVals.push(pmcPt ? pmcPt.ctl : null);
    atlVals.push(pmcPt ? pmcPt.atl : null);
    tsbVals.push(pmcPt ? pmcPt.tsb : null);
    if (pmcPt?.isCalibrating) {
      if (!firstCalDate) firstCalDate = d;
      lastCalDate = d;
    }

    // Backfilled Morning Resources Score for every day with any wellness/load/PMC history
    const hasAnyInput =
      well != null ||
      pmcPt != null ||
      (workoutsByLocalDate.get(addDaysIso(d, -1))?.length ?? 0) > 0;
    if (hasAnyInput) {
      const ev = evaluateResourcesForDate({
        targetDate: d,
        workoutsByLocalDate,
        wellnessByDate,
        sortedWellness,
        pmcByDate,
        profile,
      });
      resourcesVals.push(ev.score);
      if (ev.capsApplied.length > 0 && ev.score < ev.rawScore) {
        const tightest = [...ev.capsApplied].sort((a, b) => a.limit - b.limit)[0];
        // Identify lowest scored component for crystal-clear tooltip transparency
        const lowestComp = [...ev.components]
          .filter((c) => c.score != null)
          .sort((a, b) => a.score! - b.score!)[0];
        const binder =
          lowestComp && lowestComp.score != null
            ? `${lowestComp.label} ${lowestComp.score}`
            : tightest.reason;
        resourcesNotes.push(`capped at ${tightest.limit} · ${binder}`);
      } else {
        resourcesNotes.push(null);
      }
      if (ev.jeopardyFlags.length > 0) {
        jeopardyDays.push({ date: d, reason: ev.jeopardyFlags[0] });
      }
    } else {
      resourcesVals.push(null);
      resourcesNotes.push(null);
    }

    // Ride EF & Aerobic Decoupling (mean of cycling rides on that day)
    const dayRides = dayWorkouts.filter(
      (w) => w.workoutType !== 'strength' && w.workoutType !== 'hike'
    );
    const dayEf = meanOrNull(dayRides.map((r) => r.efficiencyFactor));
    const dayDec = meanOrNull(dayRides.map((r) => r.aerobicDecouplingPct));
    efVals.push(dayEf != null ? round(dayEf, 2) : null);
    decouplingVals.push(dayDec != null ? round(dayDec, 1) : null);

    // Overlays: Hard days & Leg strength days
    if (dayWorkouts.some(isHardSessionForLoad)) {
      hardDays.push(d);
    }
    const isLegDay = dayWorkouts.some(
      (w) =>
        w.workoutType === 'strength' &&
        w.strengthExercises.some((e) => e.muscleGroup === 'legs' || e.muscleGroup === 'full_body')
    );
    if (isLegDay) {
      legDays.push(d);
    }
  }

  // Anchor-change markers within the date window: prefer exact anchor_changes log;
  // label any pre-existing snapshot fallback explicitly as approximate.
  const dateSet = new Set(dates);
  const anchorChanges: Array<{ date: string; label: string }> = [];
  const loggedAnchorDates = new Set<string>();
  for (const ch of storedAnchorChanges) {
    if (!dateSet.has(ch.effectiveDate)) continue;
    loggedAnchorDates.add(ch.effectiveDate);
    anchorChanges.push({
      date: ch.effectiveDate,
      label: `${ch.field}: ${ch.oldValue ?? '—'} → ${ch.newValue}${ch.reason ? ` (${ch.reason})` : ''}`,
    });
  }
  for (const s of realSnapshots) {
    if (!dateSet.has(s.effectiveDate) || loggedAnchorDates.has(s.effectiveDate)) continue;
    anchorChanges.push({
      date: s.effectiveDate,
      label: `Approx. (snapshot): FTP ${Math.round(s.ftpWatts)}W · LTHR ${Math.round(s.lthr)} bpm`,
    });
  }

  const overlays: ChartOverlayMarkers = {
    hardDays,
    legDays,
    anchorChanges,
    jeopardyDays,
    calibratingRange: firstCalDate && lastCalDate ? [firstCalDate, lastCalDate] : null,
  };

  const series: Record<ChartMetricId, ChartSeriesDefinition> = {
    sleep: {
      id: 'sleep',
      label: 'Sleep',
      unit: 'hrs',
      source: 'Intervals.icu (Suunto / CPAP)',
      color: '#6366f1',
      baseline: sleepNeed,
      normScale: 0.75,
      baselineBand: [sleepNeed - 0.5, sleepNeed + 0.75],
      values: sleepVals,
      pointNotes: sleepNotes,
    },
    hrv: {
      id: 'hrv',
      label: 'Overnight HRV',
      unit: 'ms',
      source: 'Intervals.icu (Suunto)',
      color: '#10b981',
      baseline: wellnessBaseline.hrvAvg30d ?? meanOrNull(hrvVals),
      normScale: sdOrFallback(hrvVals, 4),
      baselineBand:
        wellnessBaseline.hrvBandLow != null && wellnessBaseline.hrvBandHigh != null
          ? [wellnessBaseline.hrvBandLow, wellnessBaseline.hrvBandHigh]
          : null,
      values: hrvVals,
    },
    rhr: {
      id: 'rhr',
      label: 'Overnight RHR',
      unit: 'bpm',
      source: 'Intervals.icu (Suunto)',
      color: '#f43f5e',
      baseline: wellnessBaseline.rhrAvg30d ?? meanOrNull(rhrVals),
      normScale: sdOrFallback(rhrVals, 2.5),
      values: rhrVals,
    },
    dailyLoad: {
      id: 'dailyLoad',
      label: 'Daily Load',
      unit: 'TSS',
      source: 'VeloLab (rides + gym)',
      color: '#fb923c',
      baseline: round(typicalWeeklyTss / 7, 1),
      normScale: Math.max(15, round(typicalWeeklyTss / 7, 1)),
      values: dailyLoadVals,
    },
    srpeLoad: {
      id: 'srpeLoad',
      label: 'Session-RPE Load',
      unit: 'AU',
      source: 'VeloLab (sRPE × min)',
      color: '#ec4899',
      baseline: meanOrNull(srpeLoadVals) ?? 300,
      normScale: sdOrFallback(srpeLoadVals, 120),
      values: srpeLoadVals,
    },
    load7d: {
      id: 'load7d',
      label: '7-Day Load',
      unit: 'TSS',
      source: 'VeloLab (rides + gym)',
      color: '#f97316',
      baseline: typicalWeeklyTss,
      normScale: Math.max(40, round(typicalWeeklyTss * 0.25, 0)),
      baselineBand: [round(typicalWeeklyTss * 0.8, 0), round(typicalWeeklyTss * 1.25, 0)],
      values: load7dVals,
    },
    ctl: {
      id: 'ctl',
      label: 'Fitness (CTL)',
      unit: 'CTL',
      source: 'VeloLab Seeded PMC',
      color: '#38bdf8',
      baseline: round(typicalWeeklyTss / 7, 1),
      normScale: sdOrFallback(ctlVals, 5),
      values: ctlVals,
    },
    atl: {
      id: 'atl',
      label: 'Fatigue (ATL)',
      unit: 'ATL',
      source: 'VeloLab Seeded PMC',
      color: '#e11d48',
      baseline: round(typicalWeeklyTss / 7, 1),
      normScale: sdOrFallback(atlVals, 8),
      values: atlVals,
    },
    tsb: {
      id: 'tsb',
      label: 'Form (TSB)',
      unit: 'TSB',
      source: 'VeloLab Seeded PMC',
      color: '#14b8a6',
      baseline: 0,
      normScale: 10,
      baselineBand: [-10, 5],
      values: tsbVals,
    },
    resources: {
      id: 'resources',
      label: 'Morning Resources',
      unit: '/100',
      source: 'VeloLab Resources (backfilled)',
      color: '#22c55e',
      baseline: 75,
      normScale: 15,
      baselineBand: [65, 100],
      values: resourcesVals,
      pointNotes: resourcesNotes,
    },
    steps: {
      id: 'steps',
      label: 'Daily Steps',
      unit: 'steps',
      source: 'Intervals.icu (Suunto)',
      color: '#8b5cf6',
      baseline: meanOrNull(stepsVals) != null ? Math.round(meanOrNull(stepsVals)!) : 7500,
      normScale: sdOrFallback(stepsVals, 2500),
      values: stepsVals,
    },
    nonActivitySteps: {
      id: 'nonActivitySteps',
      label: 'Non-Activity Steps',
      unit: 'steps',
      source: 'VeloLab (daily − hikes)',
      color: '#a855f7',
      baseline:
        meanOrNull(nonActStepsVals) != null ? Math.round(meanOrNull(nonActStepsVals)!) : 6500,
      normScale: sdOrFallback(nonActStepsVals, 2000),
      values: nonActStepsVals,
    },
    weight: {
      id: 'weight',
      label: 'Body Weight',
      unit: 'kg',
      source: 'Intervals.icu / Profile',
      color: '#0ea5e9',
      baseline: profile.weightKg,
      normScale: sdOrFallback(weightVals, 1.0),
      values: weightVals,
      pointNotes: weightNotes,
    },
    decoupling: {
      id: 'decoupling',
      label: 'Aerobic Drift (Pa:Hr)',
      unit: '%',
      source: 'VeloLab Ride Telemetry',
      color: '#eab308',
      baseline: 5.0,
      normScale: 2.5,
      baselineBand: [0, 5.0],
      values: decouplingVals,
    },
    ef: {
      id: 'ef',
      label: 'Efficiency Factor (EF)',
      unit: 'W/bpm',
      source: 'VeloLab Ride Telemetry',
      color: '#06b6d4',
      baseline: meanOrNull(efVals) != null ? round(meanOrNull(efVals)!, 2) : null,
      normScale: sdOrFallback(efVals, 0.08),
      values: efVals,
    },
  };

  return {
    dates,
    timezone,
    range,
    series,
    overlays,
  };
}
