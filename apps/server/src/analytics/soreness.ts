import {
  computeCleanStrengthStats,
  computeTypicalStrengthTonnageKg,
  isLegDominantStrengthSession,
  kgToLb,
  resolveBodyweightKg,
  type DailyWellness,
  type MorningLegsFeel,
  type MorningOverallFeel,
  type ProfileSnapshot,
  type SorenessWindow,
  type WorkoutSummary,
} from '@velolab/shared';
import { toLocalIsoDate } from './dates.js';

function daysBetween(earlierIsoDate: string, laterIsoDate: string): number {
  const a = new Date(`${earlierIsoDate.slice(0, 10)}T00:00:00Z`).getTime();
  const b = new Date(`${laterIsoDate.slice(0, 10)}T00:00:00Z`).getTime();
  return Math.round((b - a) / 86400000);
}

function getLocalHour(isoTimestamp: string, timezone?: string | null): number {
  const d = new Date(isoTimestamp);
  if (!Number.isFinite(d.getTime())) return 12;
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone?.trim() || 'America/New_York',
      hour: '2-digit',
      hour12: false,
    }).formatToParts(d);
    const h = Number(parts.find((p) => p.type === 'hour')?.value ?? '12');
    return Number.isFinite(h) ? h % 24 : 12;
  } catch {
    return d.getUTCHours();
  }
}

/**
 * Computes the volume-driven leg soreness / rebuilding window (Feature 3).
 *
 * - Keys strictly off documented leg/full-body tonnage vs rolling typical leg tonnage
 *   (no HR requirement — works even when HR recording is missing or truncated).
 * - Within typical range (< +20%): 24–48h window (2 days).
 * - 20%+ over typical (or heavier-than-usual >= +10% evening session after 17:00 local):
 *   48–72h window (3 days), with day 2 peak.
 * - Morning check-in (legs: fresh/normal/heavy/leaden; overall: good/flat/rough) has veto power:
 *   clears when legs are fresh (and overall not flat/rough), confirms when heavy/leaden/rough,
 *   or extends by 1 day when still heavy/leaden/rough after the base window expires.
 * - No silent auto-tuning before 60 days of check-in data.
 */
export function computeLegSorenessWindow(params: {
  allWorkouts: WorkoutSummary[];
  profile: ProfileSnapshot;
  wellnessEntries?: DailyWellness[];
  asOfDate: string;
}): SorenessWindow | null {
  const { allWorkouts, profile, wellnessEntries = [], asOfDate } = params;
  const tz = profile.timezone ?? 'America/New_York';

  // Find the most recent leg-dominant strength session within 1..4 days before asOfDate
  const legSessions = allWorkouts
    .filter((w) => !w.isCroppedSubset && isLegDominantStrengthSession(w))
    .map((w) => ({
      workout: w,
      localDate: toLocalIsoDate(w.startedAt, tz),
    }))
    .filter((item) => {
      const diff = daysBetween(item.localDate, asOfDate);
      return diff >= 1 && diff <= 4;
    })
    .sort((a, b) => (a.workout.startedAt < b.workout.startedAt ? 1 : -1));

  if (legSessions.length === 0) return null;

  const latest = legSessions[0];
  const w = latest.workout;
  const daysSince = daysBetween(latest.localDate, asOfDate);
  const bwKg = resolveBodyweightKg(w.weightUsedKg > 0 ? w.weightUsedKg : profile.weightKg);
  const stats = computeCleanStrengthStats(w.strengthExercises, { bodyweightKg: bwKg });
  if (stats.totalCleanSets === 0 || stats.totalCleanVolumeKg <= 0) return null;

  // Rolling typical leg tonnage from prior leg sessions (before this workout)
  const priorHistory = allWorkouts.filter(
    (other) => other.id !== w.id && other.startedAt <= w.startedAt
  );
  const { typicalVolumeKg, sampleCount } = computeTypicalStrengthTonnageKg(
    priorHistory,
    'legs',
    {
      excludeWorkoutId: w.id,
      fallbackBodyweightKg: bwKg,
    }
  );

  const volumeRatio =
    typicalVolumeKg != null && typicalVolumeKg > 0
      ? Math.round((stats.totalCleanVolumeKg / typicalVolumeKg) * 100) / 100
      : null;

  const startedLocalHour = getLocalHour(w.startedAt, tz);
  const isOverload20 = volumeRatio != null && volumeRatio >= 1.2;
  const isHeavyEvening =
    volumeRatio != null && volumeRatio >= 1.1 && startedLocalHour >= 17;

  let baseWindowDays = isOverload20 || isHeavyEvening ? 3 : 2;
  const isPeakDay = (isOverload20 || isHeavyEvening) ? daysSince === 2 : daysSince === 1;

  // Morning check-in feel has veto power
  const todayWell = wellnessEntries.find((e) => e.date === asOfDate) ?? null;
  const legsFeel: MorningLegsFeel | null = todayWell?.morningFeel ?? null;
  const overallFeel: MorningOverallFeel | null = todayWell?.morningOverall ?? null;

  const feelHeavy = legsFeel === 'heavy' || legsFeel === 'leaden';
  const feelRough = overallFeel === 'rough';
  const feelFlat = overallFeel === 'flat';
  const feelFresh = legsFeel === 'fresh' && !feelRough && !feelFlat;

  let active = daysSince <= baseWindowDays;
  let windowDays = baseWindowDays;
  let feelAdjustment: SorenessWindow['feelAdjustment'] = 'none';
  let feelNote: string | null = null;

  if (active && feelFresh) {
    active = false;
    feelAdjustment = 'cleared';
    feelNote = 'Cleared by morning check-in (legs fresh). Feel overrides model.';
  } else if (active && (feelHeavy || feelRough || feelFlat)) {
    feelAdjustment = 'confirmed';
    const tags = [
      legsFeel === 'leaden' ? 'legs leaden' : legsFeel === 'heavy' ? 'legs heavy' : null,
      overallFeel === 'rough' ? 'overall rough' : overallFeel === 'flat' ? 'overall flat' : null,
    ].filter(Boolean);
    feelNote = `Confirmed by morning check-in (${tags.join(', ')}).`;
  } else if (!active && daysSince === baseWindowDays + 1 && (feelHeavy || feelRough)) {
    active = true;
    windowDays = daysSince;
    feelAdjustment = 'extended';
    const tags = [
      legsFeel === 'leaden' ? 'legs leaden' : legsFeel === 'heavy' ? 'legs heavy' : null,
      overallFeel === 'rough' ? 'overall rough' : null,
    ].filter(Boolean);
    feelNote = `Extended by morning check-in (${tags.join(', ')}). Feel overrides model.`;
  }

  // If outside window and not cleared/extended today, return null
  if (!active && feelAdjustment !== 'cleared') {
    return null;
  }

  const volLb = Math.round(kgToLb(stats.totalCleanVolumeKg)).toLocaleString('en-US');
  const typLb =
    typicalVolumeKg != null
      ? Math.round(kgToLb(typicalVolumeKg)).toLocaleString('en-US')
      : null;
  const pctDiff =
    volumeRatio != null ? Math.round((volumeRatio - 1) * 100) : null;

  const basis =
    typLb != null && pctDiff != null
      ? `${w.title} (${latest.localDate}): ${volLb} lb (${pctDiff >= 0 ? '+' : ''}${pctDiff}% vs ${typLb} lb typical across ${sampleCount} prior leg day${sampleCount === 1 ? '' : 's'})`
      : `${w.title} (${latest.localDate}): ${volLb} lb documented leg volume (${stats.totalCleanSets} sets)`;

  const label = active
    ? `Legs rebuilding, day ${daysSince} of ${windowDays}.`
    : `Legs rebuilding cleared by morning check-in.`;

  return {
    active,
    dayNumber: daysSince,
    dayOfWindow: daysSince,
    windowDays,
    isPeakDay: active && isPeakDay,
    sourceDate: latest.localDate,
    sourceTitle: w.title,
    sourceWorkoutId: w.id,
    sessionVolumeKg: stats.totalCleanVolumeKg,
    typicalVolumeKg,
    volumeRatio,
    isHeavySession: isOverload20 || isHeavyEvening,
    clearedByCheckIn: feelAdjustment === 'cleared',
    extendedByCheckIn: feelAdjustment === 'extended',
    label,
    basis,
    feelAdjustment,
    feelNote,
  };
}
