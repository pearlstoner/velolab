import { gunzipSync } from 'node:zlib';
import type {
  DailyWellness,
  RecoveryPerformanceBucket,
  RecoveryPerformanceComparison,
  WellnessBaseline,
  WorkoutSummary,
} from '@velolab/shared';

function round(n: number, decimals = 1): number {
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
}

function asNum(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  return null;
}

function meanOrNull(nums: number[], decimals = 2): number | null {
  if (nums.length === 0) return null;
  return round(nums.reduce((a, b) => a + b, 0) / nums.length, decimals);
}

const SHORT_MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;

/** Formats a wake-up ISO date (e.g. "2026-12-12") as a night span: "Dec 11 → 12". */
export function formatSleepNightSpan(wakeIsoDate: string): string {
  const wake = new Date(`${wakeIsoDate.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(wake.getTime())) return wakeIsoDate;
  const bed = new Date(wake.getTime() - 86400 * 1000);
  const bMon = SHORT_MONTHS[bed.getUTCMonth()];
  const bDay = bed.getUTCDate();
  const wMon = SHORT_MONTHS[wake.getUTCMonth()];
  const wDay = wake.getUTCDate();
  return bMon === wMon ? `${bMon} ${bDay} → ${wDay}` : `${bMon} ${bDay} → ${wMon} ${wDay}`;
}

export function formatShortCalendarDate(isoDate: string): string {
  const d = new Date(`${isoDate.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return `${SHORT_MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

export function effectiveSleepSecs(entry: DailyWellness | null | undefined): number | null {
  if (!entry) return null;
  if (entry.sleepOverrideSecs != null && entry.sleepOverrideSecs > 0) {
    return entry.sleepOverrideSecs;
  }
  if (entry.sleepSecs != null && entry.sleepSecs > 0) {
    return entry.sleepSecs;
  }
  return null;
}

export function formatWellnessSource(source: string | null | undefined): string {
  if (!source) return 'Synced';
  const s = source.toLowerCase();
  if (s === 'intervals' || s === 'intervals.icu') return 'Intervals.icu';
  if (s === 'cpap') return 'CPAP override';
  if (s === 'manual') return 'Manual override';
  return source;
}

/**
 * Computes personal 30-day HRV baseline band (mean ± 1 SD), 30-day RHR average,
 * and 7-day sleep average from stored DailyWellness entries (sorted ascending by date).
 */
export function computeWellnessBaseline(
  entries: DailyWellness[],
  lastSyncedAt?: string | null
): WellnessBaseline {
  if (entries.length === 0) {
    return {
      latestDate: null,
      latestHrv: null,
      latestSleepHours: null,
      latestSleepScore: null,
      latestRestingHr: null,
      latestSleepDate: null,
      latestSleepNightLabel: null,
      latestSleepSource: null,
      latestHrvDate: null,
      latestHrvSource: null,
      latestRhrDate: null,
      latestRhrSource: null,
      latestUpdatedAt: null,
      lastSyncedAt: lastSyncedAt ?? null,
      hrvAvg30d: null,
      hrvBandLow: null,
      hrvBandHigh: null,
      rhrAvg30d: null,
      sleepAvg7d: null,
      hrvStatus: 'unknown',
      daysCount: 0,
    };
  }

  const sorted = [...entries].sort((a, b) => (a.date < b.date ? -1 : 1));
  const latestWithAny = [...sorted]
    .reverse()
    .find((e) => e.hrv != null || e.sleepSecs != null || e.restingHr != null) ?? sorted[sorted.length - 1];

  const latestHrvEntry = [...sorted].reverse().find((e) => e.hrv != null) ?? null;
  const latestSleepEntry =
    [...sorted].reverse().find((e) => effectiveSleepSecs(e) != null) ?? null;
  const latestRhrEntry = [...sorted].reverse().find((e) => e.restingHr != null) ?? null;

  // 30-day window ending at latest HRV date
  const hrvValues30d: number[] = [];
  if (latestHrvEntry) {
    const endTs = new Date(`${latestHrvEntry.date}T00:00:00Z`).getTime();
    const startTs = endTs - 30 * 86400 * 1000;
    for (const e of sorted) {
      if (e.hrv == null) continue;
      const ts = new Date(`${e.date}T00:00:00Z`).getTime();
      if (ts >= startTs && ts <= endTs) {
        hrvValues30d.push(e.hrv);
      }
    }
  }

  let hrvAvg30d: number | null = null;
  let hrvBandLow: number | null = null;
  let hrvBandHigh: number | null = null;
  if (hrvValues30d.length >= 3) {
    const mean = hrvValues30d.reduce((a, b) => a + b, 0) / hrvValues30d.length;
    const variance =
      hrvValues30d.reduce((s, v) => s + (v - mean) ** 2, 0) / hrvValues30d.length;
    const sd = Math.max(2, Math.sqrt(variance));
    hrvAvg30d = round(mean, 1);
    hrvBandLow = round(Math.max(5, mean - sd), 1);
    hrvBandHigh = round(mean + sd, 1);
  } else if (hrvValues30d.length > 0) {
    hrvAvg30d = round(hrvValues30d.reduce((a, b) => a + b, 0) / hrvValues30d.length, 1);
  }

  // 30-day rolling overnight RHR average
  const rhrValues30d: number[] = [];
  if (latestRhrEntry) {
    const endTs = new Date(`${latestRhrEntry.date}T00:00:00Z`).getTime();
    const startTs = endTs - 30 * 86400 * 1000;
    for (const e of sorted) {
      if (e.restingHr == null) continue;
      const ts = new Date(`${e.date}T00:00:00Z`).getTime();
      if (ts >= startTs && ts <= endTs) {
        rhrValues30d.push(e.restingHr);
      }
    }
  }
  const rhrAvg30d = meanOrNull(rhrValues30d, 1);

  // 7-day rolling sleep average (honoring non-destructive sleep overrides)
  const sleepValues7d: number[] = [];
  if (latestSleepEntry) {
    const endTs = new Date(`${latestSleepEntry.date}T00:00:00Z`).getTime();
    const startTs = endTs - 7 * 86400 * 1000;
    for (const e of sorted) {
      const eff = effectiveSleepSecs(e);
      if (eff == null) continue;
      const ts = new Date(`${e.date}T00:00:00Z`).getTime();
      if (ts >= startTs && ts <= endTs) {
        sleepValues7d.push(eff / 3600);
      }
    }
  }
  const sleepAvg7d =
    sleepValues7d.length > 0
      ? round(sleepValues7d.reduce((a, b) => a + b, 0) / sleepValues7d.length, 2)
      : null;

  const latestHrv = latestHrvEntry?.hrv != null ? round(latestHrvEntry.hrv, 1) : null;
  let hrvStatus: WellnessBaseline['hrvStatus'] = 'unknown';
  if (latestHrv != null && hrvBandLow != null && hrvBandHigh != null) {
    if (latestHrv < hrvBandLow) hrvStatus = 'below';
    else if (latestHrv > hrvBandHigh) hrvStatus = 'above';
    else hrvStatus = 'normal';
  }

  const latestSleepEff = effectiveSleepSecs(latestSleepEntry);
  const latestSleepIsOverride = Boolean(latestSleepEntry?.sleepOverrideSecs != null);

  return {
    latestDate: latestWithAny.date,
    latestHrv,
    latestSleepHours: latestSleepEff != null ? round(latestSleepEff / 3600, 2) : null,
    latestSleepScore: latestSleepEntry?.sleepScore ?? null,
    latestRestingHr: latestRhrEntry?.restingHr != null ? round(latestRhrEntry.restingHr, 0) : null,
    latestSleepDate: latestSleepEntry?.date ?? null,
    latestSleepNightLabel: latestSleepEntry ? formatSleepNightSpan(latestSleepEntry.date) : null,
    latestSleepSource: latestSleepEntry
      ? formatWellnessSource(
          latestSleepIsOverride ? latestSleepEntry.sleepOverrideSource : latestSleepEntry.source
        )
      : null,
    latestSleepIsOverride,
    latestSleepOriginalHours:
      latestSleepEntry?.sleepSecs != null ? round(latestSleepEntry.sleepSecs / 3600, 2) : null,
    latestSleepOverrideReason: latestSleepEntry?.sleepOverrideReason ?? null,
    latestHrvDate: latestHrvEntry?.date ?? null,
    latestHrvSource: latestHrvEntry ? formatWellnessSource(latestHrvEntry.source) : null,
    latestRhrDate: latestRhrEntry?.date ?? null,
    latestRhrSource: latestRhrEntry ? formatWellnessSource(latestRhrEntry.source) : null,
    latestUpdatedAt: latestWithAny.updatedAt ?? null,
    lastSyncedAt: lastSyncedAt ?? latestWithAny.updatedAt ?? null,
    hrvAvg30d,
    hrvBandLow,
    hrvBandHigh,
    rhrAvg30d,
    sleepAvg7d,
    hrvStatus,
    daysCount: sorted.length,
  };
}

/**
 * Compares cycling ride efficiency, cardiac drift, and RPE on well-rested mornings
 * versus shorter-sleep or below-baseline-HRV mornings.
 */
export function computeRecoveryPerformanceComparison(
  workouts: WorkoutSummary[],
  wellnessEntries: DailyWellness[],
  baseline: WellnessBaseline
): RecoveryPerformanceComparison {
  const byDate = new Map<string, DailyWellness>();
  for (const e of wellnessEntries) {
    byDate.set(e.date, e);
  }

  type Paired = { workout: WorkoutSummary; sleepHrs: number | null; hrv: number | null };
  const wellRestedItems: Paired[] = [];
  const lowerRecoveryItems: Paired[] = [];

  for (const w of workouts) {
    if (w.isCroppedSubset || w.workoutType === 'strength' || w.workoutType === 'hike') continue;
    const dateKey = w.startedAt.slice(0, 10);
    const day = byDate.get(dateKey);
    if (!day) continue;
    const sleepHrs = day.sleepSecs != null && day.sleepSecs > 0 ? day.sleepSecs / 3600 : null;
    const hrv = day.hrv;
    if (sleepHrs == null && hrv == null) continue;

    const shortSleep = sleepHrs != null && sleepHrs < 6.5;
    const lowHrv = hrv != null && baseline.hrvBandLow != null && hrv < baseline.hrvBandLow;

    if (shortSleep || lowHrv) {
      lowerRecoveryItems.push({ workout: w, sleepHrs, hrv });
    } else {
      wellRestedItems.push({ workout: w, sleepHrs, hrv });
    }
  }

  const summarize = (items: Paired[]): RecoveryPerformanceBucket => ({
    rideCount: items.length,
    avgSleepHours: meanOrNull(
      items.map((i) => i.sleepHrs).filter((v): v is number => v != null),
      2
    ),
    avgHrv: meanOrNull(
      items.map((i) => i.hrv).filter((v): v is number => v != null),
      1
    ),
    avgEf: meanOrNull(
      items.map((i) => i.workout.efficiencyFactor).filter((v): v is number => v != null),
      2
    ),
    avgDecouplingPct: meanOrNull(
      items.map((i) => i.workout.aerobicDecouplingPct).filter((v): v is number => v != null),
      1
    ),
    avgRpe: meanOrNull(
      items.map((i) => i.workout.rpe).filter((v): v is number => v != null),
      1
    ),
  });

  const wellRested = summarize(wellRestedItems);
  const lowerRecovery = summarize(lowerRecoveryItems);
  const pairedRideCount = wellRested.rideCount + lowerRecovery.rideCount;
  const ready = wellRested.rideCount >= 2 && lowerRecovery.rideCount >= 2;

  let takeaway: string | null = null;
  if (ready) {
    const notes: string[] = [];
    if (wellRested.avgEf != null && lowerRecovery.avgEf != null && lowerRecovery.avgEf > 0) {
      const efDiffPct = ((wellRested.avgEf - lowerRecovery.avgEf) / lowerRecovery.avgEf) * 100;
      if (efDiffPct >= 2.5) {
        notes.push(
          `Aerobic efficiency averages ${efDiffPct.toFixed(1)}% higher on well-rested mornings (${wellRested.avgEf.toFixed(2)} vs. ${lowerRecovery.avgEf.toFixed(2)} W/bpm).`
        );
      } else if (efDiffPct <= -2.5) {
        notes.push(
          `Your bike efficiency has held steady even on shorter-sleep mornings (${lowerRecovery.avgEf.toFixed(2)} vs. ${wellRested.avgEf.toFixed(2)} W/bpm) — trust how you feel over watch estimates alone.`
        );
      } else {
        notes.push(
          `Aerobic efficiency is nearly identical across both groups (${wellRested.avgEf.toFixed(2)} vs. ${lowerRecovery.avgEf.toFixed(2)} W/bpm).`
        );
      }
    }
    if (wellRested.avgDecouplingPct != null && lowerRecovery.avgDecouplingPct != null) {
      const driftDelta = lowerRecovery.avgDecouplingPct - wellRested.avgDecouplingPct;
      if (driftDelta >= 1.5) {
        notes.push(
          `Late-ride cardiac drift runs +${driftDelta.toFixed(1)}% higher after lower-recovery mornings.`
        );
      }
    }
    takeaway =
      notes.length > 0
        ? notes.join(' ')
        : 'Keep logging rides and RPE to sharpen how overnight recovery tracks with your on-bike output.';
  }

  return {
    pairedRideCount,
    ready,
    wellRested,
    lowerRecovery,
    takeaway,
  };
}

/**
 * Fetches daily wellness records (sleep, overnight HRV, resting HR, steps, weight)
 * from Intervals.icu official REST API using Basic Auth ("API_KEY:<apiKey>").
 */
export async function fetchIntervalsWellness(params: {
  athleteId: string;
  apiKey: string;
  oldest: string; // YYYY-MM-DD
  newest: string; // YYYY-MM-DD
}): Promise<Array<Omit<DailyWellness, 'updatedAt'>>> {
  const { athleteId, apiKey, oldest, newest } = params;
  const cleanId = athleteId.trim();
  const url = `https://intervals.icu/api/v1/athlete/${encodeURIComponent(
    cleanId
  )}/wellness?oldest=${encodeURIComponent(oldest)}&newest=${encodeURIComponent(newest)}`;

  const authHeader = `Basic ${Buffer.from(`API_KEY:${apiKey.trim()}`, 'utf8').toString('base64')}`;
  const res = await fetch(url, {
    headers: {
      Authorization: authHeader,
      Accept: 'application/json',
    },
  });

  if (res.status === 401 || res.status === 403) {
    throw new Error('Intervals.icu authentication failed — double-check your Athlete ID and API Key.');
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Intervals.icu API error (${res.status}): ${text.slice(0, 180) || res.statusText}`);
  }

  const raw = (await res.json()) as unknown;
  if (!Array.isArray(raw)) {
    throw new Error('Unexpected response format from Intervals.icu wellness endpoint.');
  }

  const entries: Array<Omit<DailyWellness, 'updatedAt'>> = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const date = typeof rec.id === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rec.id) ? rec.id : null;
    if (!date) continue;

    const sleepSecs = asNum(rec.sleepSecs);
    const sleepScore = asNum(rec.sleepScore);
    const sleepQuality = asNum(rec.sleepQuality);
    const hrv = asNum(rec.hrv);
    const hrvSdnn = asNum(rec.hrvSDNN);
    const restingHr = asNum(rec.restingHR);
    const weightKg = asNum(rec.weight);
    const steps = asNum(rec.steps);
    const readiness = asNum(rec.readiness);
    const kcalConsumed = asNum(rec.kcalConsumed);
    const carbsG = asNum(rec.carbs);
    const proteinG = asNum(rec.protein);
    const fatG = asNum(rec.fat);

    // Only keep days that actually contain at least one wellness or nutrition metric
    if (
      sleepSecs == null &&
      sleepScore == null &&
      hrv == null &&
      hrvSdnn == null &&
      restingHr == null &&
      weightKg == null &&
      steps == null &&
      readiness == null &&
      kcalConsumed == null &&
      proteinG == null
    ) {
      continue;
    }

    entries.push({
      date,
      sleepSecs,
      sleepScore,
      sleepQuality: sleepQuality != null ? Math.round(sleepQuality) : null,
      hrv,
      hrvSdnn,
      restingHr,
      weightKg,
      steps: steps != null ? Math.round(steps) : null,
      readiness,
      kcalConsumed: kcalConsumed != null ? Math.round(kcalConsumed) : null,
      proteinG: proteinG != null ? round(proteinG, 1) : null,
      carbsG: carbsG != null ? round(carbsG, 1) : null,
      fatG: fatG != null ? round(fatG, 1) : null,
      nutritionSource: kcalConsumed != null || proteinG != null ? 'intervals' : null,
      source: 'intervals',
    });
  }

  return entries;
}

export interface IntervalsActivityMeta {
  id: string;
  name: string;
  type: string;
  startDateLocal: string;
  startDateUtc: string;
  movingTimeSec: number;
  elapsedTimeSec: number;
  source: string | null;
}

/**
 * Fetches activity metadata from Intervals.icu for a date window.
 */
export async function fetchIntervalsActivities(params: {
  athleteId: string;
  apiKey: string;
  oldest: string;
  newest: string;
}): Promise<IntervalsActivityMeta[]> {
  const { athleteId, apiKey, oldest, newest } = params;
  const cleanId = athleteId.trim();
  const url = `https://intervals.icu/api/v1/athlete/${encodeURIComponent(
    cleanId
  )}/activities?oldest=${encodeURIComponent(oldest)}&newest=${encodeURIComponent(newest)}`;

  const authHeader = `Basic ${Buffer.from(`API_KEY:${apiKey.trim()}`, 'utf8').toString('base64')}`;
  const res = await fetch(url, {
    headers: { Authorization: authHeader, Accept: 'application/json' },
  });

  if (res.status === 401 || res.status === 403) {
    throw new Error('Intervals.icu authentication failed — double-check your Athlete ID and API Key.');
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Intervals.icu activities error (${res.status}): ${text.slice(0, 180) || res.statusText}`);
  }

  const raw = (await res.json()) as unknown;
  if (!Array.isArray(raw)) return [];

  const list: IntervalsActivityMeta[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id : null;
    const startUtc =
      typeof rec.start_date === 'string'
        ? rec.start_date
        : typeof rec.start_date_local === 'string'
          ? rec.start_date_local
          : null;
    if (!id || !startUtc) continue;
    list.push({
      id,
      name: typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim() : `Activity ${id}`,
      type: typeof rec.type === 'string' ? rec.type : 'Ride',
      startDateLocal: typeof rec.start_date_local === 'string' ? rec.start_date_local : startUtc,
      startDateUtc: startUtc,
      movingTimeSec: asNum(rec.moving_time) ?? 0,
      elapsedTimeSec: asNum(rec.elapsed_time) ?? asNum(rec.moving_time) ?? 0,
      source: typeof rec.source === 'string' ? rec.source : null,
    });
  }
  return list;
}

/**
 * Downloads the original .FIT file binary for an Intervals.icu activity (auto-gunzipping if compressed).
 * Returns null if the activity has no FIT file available on Intervals.icu.
 */
export async function downloadIntervalsFitFile(params: {
  activityId: string;
  apiKey: string;
}): Promise<Buffer | null> {
  const { activityId, apiKey } = params;
  const url = `https://intervals.icu/api/v1/activity/${encodeURIComponent(activityId)}/fit-file`;
  const authHeader = `Basic ${Buffer.from(`API_KEY:${apiKey.trim()}`, 'utf8').toString('base64')}`;
  const res = await fetch(url, {
    headers: { Authorization: authHeader },
  });
  if (res.status === 404 || res.status === 204) return null;
  if (!res.ok) {
    throw new Error(`Failed to download FIT for ${activityId} (${res.status})`);
  }
  const arr = await res.arrayBuffer();
  if (arr.byteLength < 14) return null;
  const buf = Buffer.from(arr);
  // Intervals.icu frequently returns gzipped .fit.gz files (magic bytes 0x1f 0x8b)
  if (buf[0] === 0x1f && buf[1] === 0x8b) {
    return gunzipSync(buf);
  }
  return buf;
}
