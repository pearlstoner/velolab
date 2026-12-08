import type { DailyWellness, WellnessBaseline } from '@velolab/shared';

function round(n: number, decimals = 1): number {
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
}

function asNum(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  return null;
}

/**
 * Computes personal 30-day HRV baseline band (mean ± 1 SD) and 7-day sleep average
 * from stored DailyWellness entries (sorted ascending by date).
 */
export function computeWellnessBaseline(entries: DailyWellness[]): WellnessBaseline {
  if (entries.length === 0) {
    return {
      latestDate: null,
      latestHrv: null,
      latestSleepHours: null,
      latestSleepScore: null,
      latestRestingHr: null,
      hrvAvg30d: null,
      hrvBandLow: null,
      hrvBandHigh: null,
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
  const latestSleepEntry = [...sorted].reverse().find((e) => e.sleepSecs != null && e.sleepSecs > 0) ?? null;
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

  // 7-day rolling sleep average
  const sleepValues7d: number[] = [];
  if (latestSleepEntry) {
    const endTs = new Date(`${latestSleepEntry.date}T00:00:00Z`).getTime();
    const startTs = endTs - 7 * 86400 * 1000;
    for (const e of sorted) {
      if (e.sleepSecs == null || e.sleepSecs <= 0) continue;
      const ts = new Date(`${e.date}T00:00:00Z`).getTime();
      if (ts >= startTs && ts <= endTs) {
        sleepValues7d.push(e.sleepSecs / 3600);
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

  return {
    latestDate: latestWithAny.date,
    latestHrv,
    latestSleepHours:
      latestSleepEntry?.sleepSecs != null ? round(latestSleepEntry.sleepSecs / 3600, 2) : null,
    latestSleepScore: latestSleepEntry?.sleepScore ?? null,
    latestRestingHr: latestRhrEntry?.restingHr != null ? round(latestRhrEntry.restingHr, 0) : null,
    hrvAvg30d,
    hrvBandLow,
    hrvBandHigh,
    sleepAvg7d,
    hrvStatus,
    daysCount: sorted.length,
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

    // Only keep days that actually contain at least one wellness metric
    if (
      sleepSecs == null &&
      sleepScore == null &&
      hrv == null &&
      hrvSdnn == null &&
      restingHr == null &&
      weightKg == null &&
      steps == null &&
      readiness == null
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
      source: 'intervals',
    });
  }

  return entries;
}
