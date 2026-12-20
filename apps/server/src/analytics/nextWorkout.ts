import {
  DEFAULT_HR_ZONES,
  DEFAULT_POWER_ZONES,
  ageFromBirthYear,
  computeZoneRanges,
  getAgeBracket,
  type AcuteLoadSummary,
  type ComplianceSummary,
  type DailyWellness,
  type MorningResourcesSummary,
  type MuscleGroup,
  type NextSessionPrescription,
  type NextWorkoutRecommendation,
  type PmcPoint,
  type ProfileSnapshot,
  type SchedulePattern,
  type WeeklyPlanDay,
  type WeeklyPlanSummary,
  type WellnessBaseline,
  type WorkoutSummary,
} from '@velolab/shared';
import { computeAcuteLoadSummary, effectiveWorkoutTss, isHardSessionForLoad } from './pmc.js';
import { computeLegSorenessWindow } from './soreness.js';

function daysBetween(earlierIsoDate: string, laterIsoDate: string): number {
  const a = new Date(`${earlierIsoDate.slice(0, 10)}T00:00:00Z`).getTime();
  const b = new Date(`${laterIsoDate.slice(0, 10)}T00:00:00Z`).getTime();
  return Math.round((b - a) / 86400000);
}

function isoMondayOf(isoDate: string): string {
  const d = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  const day = d.getUTCDay(); // 0=Sun..6=Sat
  const diff = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + diff);
  return d.toISOString().slice(0, 10);
}

function addDaysIso(isoDate: string, delta: number): string {
  const d = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

function isHardRide(w: WorkoutSummary): boolean {
  return (
    (w.intensityFactor ?? 0) >= 0.85 ||
    (w.tss ?? 0) >= 85 ||
    w.workoutType === 'threshold' ||
    w.workoutType === 'vo2max' ||
    w.workoutType === 'race'
  );
}

function classifyStrengthSession(w: WorkoutSummary): 'Legs' | 'Upper' | 'Core' | 'Full Body' | 'Gym' {
  if (w.strengthExercises.length === 0) return 'Gym';
  const groups = new Set(w.strengthExercises.map((e) => e.muscleGroup));
  if (groups.has('full_body') || (groups.has('legs') && groups.has('upper'))) return 'Full Body';
  if (groups.has('legs')) return 'Legs';
  if (groups.has('upper')) return 'Upper';
  if (groups.has('core')) return 'Core';
  return 'Gym';
}

const STOP_CRITERIA_NOTE =
  'Masters gradual-build practice: warm up progressively. Stop immediately for chest pressure, radiating pain, disproportionate breathlessness, or dizziness.';

const COOLING_NOTE =
  'Indoor heat drives cardiac drift — run a strong fan and hydrate with electrolytes on rides over 45 min.';

/**
 * Deterministic, physiology-grounded next-session recommender combining 7-day cycling load,
 * hard-day spacing, PMC state (with cold-start warm-up guard), 2-of-3 morning readiness,
 * LT1 talk-test anchors (with provisional cap when misaligned), safety guardrails,
 * muscle-group-aware strength coverage, and actuals-reconciled 7-day weekly plans.
 */
export function computeNextWorkoutRecommendation(params: {
  allWorkouts: WorkoutSummary[];
  pmc: PmcPoint[];
  profile: ProfileSnapshot;
  wellnessEntries?: DailyWellness[];
  wellnessBaseline?: WellnessBaseline | null;
  acuteLoad?: AcuteLoadSummary | null;
  resources?: MorningResourcesSummary | null;
  referenceDate?: string;
}): NextWorkoutRecommendation {
  const {
    allWorkouts,
    pmc,
    profile,
    wellnessEntries = [],
    wellnessBaseline = null,
    resources = null,
  } = params;

  const nonCropped = allWorkouts
    .filter((w) => !w.isCroppedSubset)
    .sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1));

  const latestPmc = pmc[pmc.length - 1] ?? null;
  const asOfDate =
    params.referenceDate ??
    latestPmc?.date ??
    wellnessBaseline?.latestDate ??
    nonCropped[nonCropped.length - 1]?.startedAt.slice(0, 10) ??
    new Date().toISOString().slice(0, 10);

  const age = ageFromBirthYear(profile.birthYear);
  const isMasters60 = age != null && age >= 60;
  const isMasters50 = age != null && age >= 50;
  const bracket = getAgeBracket(age);
  const needsSafetyGuard = Boolean(profile.gradualIntensityGuard) || isMasters60;

  const ftp = Math.max(80, Math.round(profile.ftpWatts || 150));
  const lthr = Math.max(100, Math.round(profile.lthr || 150));

  // Source all power & HR ranges directly from the rider's active profile zones
  const powerZones = computeZoneRanges(
    ftp,
    profile.powerZones && profile.powerZones.length >= 5 ? profile.powerZones : DEFAULT_POWER_ZONES
  );
  const hrZones = computeZoneRanges(
    lthr,
    profile.hrZones && profile.hrZones.length >= 5 ? profile.hrZones : DEFAULT_HR_ZONES
  );
  const pZ1 = powerZones[0];
  const pZ2 = powerZones[1];
  const pZ3 = powerZones[2];
  const pZ5 = powerZones[4];
  const hrZ1 = hrZones[0];
  const hrZ2 = hrZones[1];
  const hrZ4 = hrZones[3];

  const pct = (v: number | null | undefined, fallback: number) =>
    Math.round((v ?? fallback) * 100);

  // Detect power-vs-HR zone misalignment across recent cycling rides (last 30d)
  const cyclingAll = nonCropped.filter(
    (w) => w.workoutType !== 'strength' && w.workoutType !== 'hike'
  );
  let recentPowerTotalSec = 0;
  let recentPowerZ12Sec = 0;
  let recentHrTotalSec = 0;
  let recentHrZ12Sec = 0;
  for (const r of cyclingAll.slice(-10)) {
    for (const z of r.powerZones) {
      recentPowerTotalSec += z.seconds;
      if (z.zone <= 2) recentPowerZ12Sec += z.seconds;
    }
    for (const z of r.hrZones) {
      recentHrTotalSec += z.seconds;
      if (z.zone <= 2) recentHrZ12Sec += z.seconds;
    }
  }
  const hrZonesShiftedHigh =
    recentPowerTotalSec >= 900 &&
    recentHrTotalSec >= 900 &&
    (recentHrZ12Sec / recentHrTotalSec) * 100 - (recentPowerZ12Sec / recentPowerTotalSec) * 100 >= 20;

  // LT1 talk-test anchor overrides for Zone 2 ceiling (never prescribes an HR floor!)
  const lt1Power = profile.lt1PowerWatts ?? null;
  const lt1Hr = profile.lt1HrBpm ?? null;
  const needsLt1Prompt = lt1Hr == null && lt1Power == null;

  // If LT1 HR is unset and HR zones are shifted high vs power, derive a provisional cap from
  // actual Z2/steady ride HR rather than falling back to an overestimated %LTHR ceiling.
  let provisionalLt1HrCap: number | null = null;
  if (lt1Hr == null && hrZonesShiftedHigh) {
    const z2Rides = cyclingAll
      .slice(-10)
      .filter((r) => (r.intensityFactor ?? 1) <= 0.78 && r.avgHr != null);
    if (z2Rides.length > 0) {
      const avgZ2Hr = z2Rides.reduce((s, r) => s + r.avgHr!, 0) / z2Rides.length;
      provisionalLt1HrCap = Math.min(
        (hrZ2.maxVal ?? Math.round(lthr * 0.89)) - 5,
        Math.max(112, Math.round(avgZ2Hr + 12))
      );
    } else {
      provisionalLt1HrCap = Math.round(lthr * 0.81);
    }
  }

  const z2PowerCeiling = lt1Power ?? (pZ2.maxVal ?? Math.round(ftp * 0.75));
  const z2PowerFloor = lt1Power
    ? Math.max(pZ2.minVal, Math.round(lt1Power * 0.84))
    : pZ2.minVal;
  const z2HrCap = lt1Hr ?? provisionalLt1HrCap ?? (hrZ2.maxVal ?? Math.round(lthr * 0.89));
  const z2HrCapSource = lt1Hr
    ? 'Talk-Test LT1'
    : provisionalLt1HrCap != null
      ? 'Provisional — set LT1'
      : 'Z2 ceiling';
  const easyHrCap =
    lt1Hr != null
      ? Math.min(hrZ1.maxVal ?? 120, Math.max(100, lt1Hr - 5))
      : provisionalLt1HrCap != null
        ? Math.max(100, provisionalLt1HrCap - 6)
        : (hrZ1.maxVal ?? Math.round(lthr * 0.81));

  const acuteLoad =
    params.acuteLoad ??
    computeAcuteLoadSummary({
      allWorkouts,
      pmc,
      profile,
      wellnessEntries,
      wellnessBaseline,
      referenceDate: asOfDate,
    });

  // History span & PMC calibration check (real-data weight >= 0.6 at ~38 real days)
  let historySpanDays = 0;
  if (nonCropped.length >= 2) {
    historySpanDays = daysBetween(
      nonCropped[0].startedAt.slice(0, 10),
      asOfDate
    );
  }
  const pmcCalibrating = latestPmc != null ? latestPmc.isCalibrating : true;
  const weeksToCalibratePmc = pmcCalibrating
    ? Math.max(1, Math.ceil(Math.max(0, 38 - historySpanDays) / 7))
    : 0;

  // 7-day lookback workouts
  const lookbackDays = 7;
  const recentAll = nonCropped.filter((w) => {
    const diff = daysBetween(w.startedAt.slice(0, 10), asOfDate);
    return diff >= 0 && diff <= lookbackDays;
  });

  const recentRides = recentAll.filter(
    (w) => w.workoutType !== 'strength' && w.workoutType !== 'hike'
  );
  const recentStrength = recentAll.filter((w) => w.workoutType === 'strength');

  const lastRide = cyclingAll[cyclingAll.length - 1] ?? null;
  const lastHardRide = [...cyclingAll].reverse().find(isHardRide) ?? null;
  const lastStrength =
    [...nonCropped].reverse().find((w) => w.workoutType === 'strength') ?? null;

  const daysSinceLastRide = lastRide
    ? Math.max(0, daysBetween(lastRide.startedAt.slice(0, 10), asOfDate))
    : null;
  const daysSinceLastHardRide = lastHardRide
    ? Math.max(0, daysBetween(lastHardRide.startedAt.slice(0, 10), asOfDate))
    : null;
  const daysSinceLastStrength = lastStrength
    ? Math.max(0, daysBetween(lastStrength.startedAt.slice(0, 10), asOfDate))
    : null;

  // Track recent muscle groups worked in last 7 days
  const recentMuscleCounts: Record<MuscleGroup, number> = {
    legs: 0,
    upper: 0,
    core: 0,
    full_body: 0,
  };
  let daysSinceLastLegs: number | null = null;
  let daysSinceLastUpper: number | null = null;

  for (const s of [...nonCropped].filter((w) => w.workoutType === 'strength').reverse()) {
    const diff = Math.max(0, daysBetween(s.startedAt.slice(0, 10), asOfDate));
    const groups = new Set(s.strengthExercises.map((e) => e.muscleGroup));
    if (diff <= lookbackDays) {
      for (const ex of s.strengthExercises) {
        recentMuscleCounts[ex.muscleGroup] += 1;
      }
    }
    if (daysSinceLastLegs == null && (groups.has('legs') || groups.has('full_body'))) {
      daysSinceLastLegs = diff;
    }
    if (daysSinceLastUpper == null && (groups.has('upper') || groups.has('full_body'))) {
      daysSinceLastUpper = diff;
    }
  }

  // 7-day zone mix (by power)
  let recentZ2Sec = 0;
  let recentZ4PlusSec = 0;
  let recentTss7d = 0;
  for (const r of recentRides) {
    recentTss7d += effectiveWorkoutTss(r, nonCropped);
    for (const z of r.powerZones) {
      if (z.zone === 2) recentZ2Sec += z.seconds;
      if (z.zone >= 4) recentZ4PlusSec += z.seconds;
    }
  }
  const recentZ2Hours = recentZ2Sec / 3600;
  const recentZ4PlusMin = recentZ4PlusSec / 60;

  // Overnight wellness signals & explicit 2-of-3 Morning Readiness Test (aligned with pinned thresholds)
  const sleepAvg7d = wellnessBaseline?.sleepAvg7d ?? null;
  const latestSleep = wellnessBaseline?.latestSleepHours ?? null;
  const hrvStatus = wellnessBaseline?.hrvStatus ?? 'unknown';
  const latestHrv = wellnessBaseline?.latestHrv ?? null;
  const hrvBandLow = wellnessBaseline?.hrvBandLow ?? null;
  const rhrElevated = acuteLoad.wellnessSignals.rhrElevated;

  const recentHrvEntries = [...wellnessEntries]
    .filter((w) => w.hrv != null)
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .slice(-3);
  const recentLowHrvDays =
    hrvBandLow != null
      ? recentHrvEntries.filter((w) => w.hrv! < hrvBandLow).length
      : 0;

  const poorSleepSignal =
    acuteLoad.wellnessSignals.sleepShort ||
    (sleepAvg7d != null && sleepAvg7d < 6.3);
  const lowHrvSignal = acuteLoad.wellnessSignals.hrvSuppressed || recentLowHrvDays >= 2;
  const todayWellnessEntry =
    wellnessEntries.find((w) => w.date === asOfDate) ?? null;
  const morningFeel = todayWellnessEntry?.morningFeel ?? null;
  const morningOverall = todayWellnessEntry?.morningOverall ?? null;
  const leadenLegsSignal = morningFeel === 'leaden';
  const heavyLegsSignal = morningFeel === 'heavy' || leadenLegsSignal;
  const overallDownSignal = morningOverall === 'flat' || morningOverall === 'rough';
  const latestRpeHigh = lastRide?.rpe != null && lastRide.rpe >= 8;
  const sorenessWindow =
    computeLegSorenessWindow({
      allWorkouts: nonCropped,
      profile,
      wellnessEntries,
      asOfDate,
    }) ??
    resources?.sorenessWindow ??
    null;
  const sorenessActive = Boolean(sorenessWindow?.active);
  const denseLoadSignal =
    acuteLoad.loadRatioStatus !== 'normal' ||
    acuteLoad.monotonyRisk ||
    acuteLoad.rampCaution ||
    latestRpeHigh ||
    rhrElevated ||
    sorenessActive;

  // Explicit Two-of-Three Morning Readiness Rule (E6) + 2-tap check-in (legs + overall):
  // 1) Poor sleep, 2) HRV below baseline band, 3) Heavy/leaden legs, flat/rough overall, or elevated RPE (>=8)
  const morningFlags: string[] = [];
  if (poorSleepSignal) morningFlags.push('short sleep');
  if (lowHrvSignal) morningFlags.push('HRV below baseline');
  if (heavyLegsSignal || overallDownSignal || latestRpeHigh) {
    const feelBits = [
      leadenLegsSignal
        ? 'leaden legs (morning check-in)'
        : heavyLegsSignal
          ? 'heavy legs (morning check-in)'
          : null,
      morningOverall === 'rough'
        ? 'rough overall (morning check-in)'
        : morningOverall === 'flat'
          ? 'flat overall (morning check-in)'
          : null,
      !heavyLegsSignal && !overallDownSignal && latestRpeHigh
        ? `elevated RPE (${lastRide!.rpe}/10)`
        : null,
    ].filter(Boolean);
    morningFlags.push(feelBits.join(' · '));
  }
  const twoOfThreeFired = morningFlags.length >= 2;

  const wellnessStrained =
    recentLowHrvDays >= 2 ||
    (lowHrvSignal && (poorSleepSignal || rhrElevated));
  const wellnessStrong =
    (hrvStatus === 'above' || hrvStatus === 'normal') &&
    (sleepAvg7d == null || sleepAvg7d >= 7.0) &&
    !rhrElevated;

  const tsbDeep =
    !pmcCalibrating &&
    latestPmc != null &&
    latestPmc.tsb < (isMasters60 ? -22 : -30);
  const tsbModerateFatigue =
    !pmcCalibrating &&
    latestPmc != null &&
    latestPmc.tsb < (isMasters60 ? -15 : -22);

  // ── 0) Compliance Loop (pinned metrics + non-punitive, credit-giving voice) ──
  const computeCompliance = (): ComplianceSummary => {
    const recentHardDates: string[] = [];
    const seenHard = new Set<string>();
    for (const w of recentAll) {
      if (!isHardSessionForLoad(w)) continue;
      const d = w.startedAt.slice(0, 10);
      if (!seenHard.has(d)) {
        seenHard.add(d);
        recentHardDates.push(d);
      }
    }
    recentHardDates.sort();
    let spacingViolations7d = 0;
    for (let i = 1; i < recentHardDates.length; i++) {
      if (daysBetween(recentHardDates[i - 1], recentHardDates[i]) <= 1) {
        spacingViolations7d += 1;
      }
    }

    const latestRecentRide = recentRides[recentRides.length - 1] ?? null;
    if (!latestRecentRide) {
      return {
        status: 'no_recent_ride',
        pctTimeAboveHrCap: null,
        doseStatus: 'unknown',
        spacingViolations7d,
        message: 'No recent rides in the last 7 days — start cleanly within your aerobic caps.',
        adjustedToday: false,
      };
    }

    // % of ride time above HR cap (for aerobic/steady rides)
    const isAerobicRide =
      (latestRecentRide.intensityFactor ?? 0.75) <= 0.82 ||
      latestRecentRide.workoutType === 'endurance' ||
      latestRecentRide.workoutType === 'recovery';
    let pctTimeAboveHrCap: number | null = null;
    const totalHrSec = latestRecentRide.hrZones.reduce((s, z) => s + z.seconds, 0);
    if (isAerobicRide && totalHrSec >= 300) {
      const aboveZ2Sec = latestRecentRide.hrZones
        .filter((z) => z.zone >= 3)
        .reduce((s, z) => s + z.seconds, 0);
      pctTimeAboveHrCap = Math.round((aboveZ2Sec / totalHrSec) * 100);
    } else if (isAerobicRide && latestRecentRide.avgHr != null) {
      pctTimeAboveHrCap = latestRecentRide.avgHr > z2HrCap ? 55 : 0;
    }

    // Actual TSS vs expected session dose (±20% tolerance)
    const actualTss = effectiveWorkoutTss(latestRecentRide, nonCropped);
    const targetTss = isHardRide(latestRecentRide) ? 85 : 55;
    const doseStatus: ComplianceSummary['doseStatus'] =
      actualTss <= 0
        ? 'unknown'
        : actualTss > targetTss * 1.2
          ? 'above_target'
          : actualTss < targetTss * 0.8
            ? 'below_target'
            : 'on_target';

    const ranHot =
      (pctTimeAboveHrCap != null && pctTimeAboveHrCap > 15) ||
      (isAerobicRide && latestRecentRide.avgHr != null && latestRecentRide.avgHr > z2HrCap);
    const isYesterdayOrToday =
      daysSinceLastRide != null && daysSinceLastRide <= 1;

    if (ranHot && isYesterdayOrToday) {
      const capDetail =
        pctTimeAboveHrCap != null && pctTimeAboveHrCap > 0
          ? ` (${pctTimeAboveHrCap}% of ride > ${z2HrCap} bpm cap)`
          : '';
      return {
        status: 'ran_hot',
        pctTimeAboveHrCap,
        doseStatus,
        spacingViolations7d,
        message: `Your last ride ran a bit hot above cap${capDetail}, so today stays aerobic to let your legs absorb it cleanly.`,
        adjustedToday: true,
      };
    }

    if (spacingViolations7d > 0) {
      return {
        status: 'spacing_tight',
        pctTimeAboveHrCap,
        doseStatus,
        spacingViolations7d,
        message: `Two hard sessions landed within 48 hours this week, so today leans aerobic/easy to protect recovery spacing.`,
        adjustedToday: true,
      };
    }

    // Credit good execution!
    return {
      status: 'on_target',
      pctTimeAboveHrCap,
      doseStatus,
      spacingViolations7d: 0,
      message: `Clean execution on your last ride (${Math.round(actualTss)} TSS${
        pctTimeAboveHrCap != null ? `, ${pctTimeAboveHrCap}% above ${z2HrCap} bpm cap` : ''
      }) — disciplined pacing keeps today's plan right on track.`,
      adjustedToday: false,
    };
  };

  const compliance = computeCompliance();

  // Explicit Dose Scale from Morning Resources Band (E2)
  const doseScalePct: number = !resources
    ? 100
    : resources.band === 'very_low'
      ? 0
      : resources.band === 'low'
        ? 40
        : resources.band === 'moderate'
          ? 70
          : 100;
  const doseScaleLabel: string | null = !resources
    ? null
    : resources.band === 'very_low'
      ? 'Rest (Resources < 35)'
      : resources.band === 'low'
        ? 'Easy Spin Only (Resources 35–49)'
        : resources.band === 'moderate'
          ? '~70% Strain (Resources 50–64)'
          : resources.band === 'good'
            ? 'As Written (Resources 65–79)'
            : 'Full Dose (Resources 80–100)';

  // Overall readiness state (Feel wins on disagreement + Agreement Rule + Morning Resources + Compliance)
  type ReadinessState = 'strained' | 'cautious' | 'ready' | 'primed';
  let readinessState: ReadinessState = 'ready';
  let feelOverrideNote: string | null = null;
  const watchLooksStrong =
    (resources == null || resources.score >= 65) && !poorSleepSignal && !lowHrvSignal;

  if (
    leadenLegsSignal ||
    morningOverall === 'rough' ||
    acuteLoad.agreementState === 'systemic_critical' ||
    wellnessStrained ||
    twoOfThreeFired ||
    (resources != null && (resources.band === 'very_low' || resources.band === 'low'))
  ) {
    readinessState = 'strained';
    if ((leadenLegsSignal || morningOverall === 'rough') && watchLooksStrong) {
      feelOverrideNote = `Feel wins — your morning check-in (${
        leadenLegsSignal ? 'leaden legs' : 'rough overall'
      }) overrides strong watch markers today.`;
    }
  } else if (
    heavyLegsSignal ||
    overallDownSignal ||
    sorenessActive ||
    acuteLoad.agreementState === 'peripheral_load' ||
    acuteLoad.agreementState === 'caution_mixed' ||
    acuteLoad.rampCaution ||
    compliance.adjustedToday ||
    (resources != null && resources.band === 'moderate') ||
    tsbDeep ||
    tsbModerateFatigue ||
    hrvStatus === 'below' ||
    poorSleepSignal ||
    denseLoadSignal ||
    (isMasters50 && daysSinceLastHardRide != null && daysSinceLastHardRide <= 1)
  ) {
    readinessState = 'cautious';
    if ((heavyLegsSignal || overallDownSignal) && watchLooksStrong) {
      feelOverrideNote = `Feel wins — keeping today easy/aerobic based on your morning check-in (${
        heavyLegsSignal ? 'heavy legs' : 'flat overall'
      }) despite solid watch markers.`;
    }
  } else if (
    (resources == null || resources.band === 'high') &&
    (wellnessStrong || hrvStatus === 'unknown') &&
    (daysSinceLastHardRide == null || daysSinceLastHardRide >= (isMasters50 ? 2 : 1)) &&
    (pmcCalibrating || latestPmc == null || latestPmc.tsb >= -8)
  ) {
    readinessState = 'primed';
  }

  const baseReadinessLabel =
    readinessState === 'strained'
      ? 'Recovery Priority'
      : readinessState === 'cautious'
        ? acuteLoad.agreementState === 'peripheral_load' ||
          (denseLoadSignal && !poorSleepSignal && !lowHrvSignal)
          ? 'Peripheral Load — Keep It Aerobic'
          : 'Keep It Aerobic / Easy'
        : readinessState === 'primed'
          ? 'Primed for Quality Work'
          : 'Ready for Steady Training';

  const readinessLabel = resources
    ? `Resources ${resources.score} (${resources.bandLabel}) · ${baseReadinessLabel}`
    : baseReadinessLabel;

  const readinessTone: NextWorkoutRecommendation['readinessTone'] =
    readinessState === 'strained'
      ? 'caution'
      : readinessState === 'primed'
        ? 'positive'
        : 'focus';

  const wellnessSummaryBits = [
    latestSleep != null ? `Sleep ${latestSleep.toFixed(1)}h` : null,
    latestHrv != null
      ? `Overnight HRV ${Math.round(latestHrv)} ms${
          hrvStatus === 'above'
            ? ' (above baseline)'
            : hrvStatus === 'normal'
              ? ' (in baseline)'
              : hrvStatus === 'below'
                ? ' (below baseline)'
                : ''
        }`
      : null,
    wellnessBaseline?.latestRestingHr != null
      ? `Overnight HR ${Math.round(wellnessBaseline.latestRestingHr)} bpm`
      : null,
  ].filter(Boolean);

  // ── 1) Next Cycling Session Prescription ──────────────────────────────────
  let cycling: NextSessionPrescription;
  const legsFreshlyWorked = daysSinceLastLegs != null && daysSinceLastLegs <= 1;

  if (readinessState === 'strained') {
    const reasons: string[] = [];
    if (resources) {
      const capNote =
        resources.capsApplied.length > 0
          ? ` — ${resources.capsApplied[0].reason}`
          : '';
      reasons.push(
        `Morning Resources ${resources.score}/100 (${resources.bandLabel})${capNote}.`
      );
    }
    if (twoOfThreeFired) {
      reasons.push(
        `2-of-3 morning readiness test triggered (${morningFlags.join(' + ')}).`
      );
    }
    if (tsbDeep && latestPmc) {
      reasons.push(`Form (TSB ${latestPmc.tsb.toFixed(1)}) is deep in the fatigue zone.`);
    }
    if (wellnessStrained && !twoOfThreeFired) {
      reasons.push(
        `Multi-day overnight recovery markers are trending low${
          wellnessSummaryBits.length > 0 ? ` (${wellnessSummaryBits.join(' · ')})` : ''
        }.`
      );
    }
    if (recentRides.length > 0) {
      reasons.push(
        `You logged ${recentRides.length} ride${recentRides.length === 1 ? '' : 's'} (${Math.round(recentTss7d)} TSS) over the past 7 days.`
      );
    }

    const suggestFullRest =
      (resources != null && resources.band === 'very_low') ||
      (daysSinceLastRide != null && daysSinceLastRide <= 1 && resources?.band !== 'low');
    const easyCapBpm = Math.min(120, Math.max(115, easyHrCap));
    const easyMaxW = Math.min(85, pZ1.maxVal ?? Math.round(ftp * 0.55));
    cycling = suggestFullRest
      ? {
          category: 'cycling',
          intensityTag: 'rest',
          title: 'Full Rest Day or 20-Min Mobility',
          durationLabel: 'Off the bike',
          doseScalePct,
          doseScaleLabel,
          targetPowerLabel: null,
          targetHrLabel: null,
          purpose: 'Lets your cardiovascular system and muscles absorb recent training and rebuild stronger.',
          failureMode: 'Sneaking in a "quick tempo ride" when recovery signals are asking for rest.',
          safetyNote:
            resources?.band === 'very_low'
              ? 'Very low resources (<35) — check for short sleep, elevated overnight RHR, or early illness symptoms before resuming training.'
              : null,
          focusAreas: ['Sleep', 'Hydration', 'Symptom Check'],
          summary:
            'Give your nervous system and legs a clean day off so recent training turns into fitness gains.',
          reasons,
          feelCheck:
            'If you wake up feeling unexpectedly sharp and your watch simply missed part of a split night, an Easy Spin (<25 TSS) is fine.',
        }
      : {
          category: 'cycling',
          intensityTag: 'recovery',
          title: 'Easy Recovery Spin (Zone 1)',
          durationLabel: '≤ 45 min (<25 TSS)',
          doseScalePct,
          doseScaleLabel,
          targetPowerLabel: `< ${easyMaxW} W (Z1, <${pct(pZ1.maxPct, 0.55)}% FTP)`,
          targetHrLabel: `HR cap ≤ ${easyCapBpm} bpm (lower is fine)`,
          purpose: 'Promotes blood flow and clears leg heaviness without adding aerobic or muscular debt.',
          failureMode: 'Pushing into Zone 2 or chasing hills — success means finishing fresher than you started.',
          safetyNote: null,
          focusAreas: ['80–90 rpm Easy Spin', 'RPE 1–2', '≤ 45 min'],
          summary:
            'Flush residual fatigue with genuinely effortless spinning — keep resistance light and cadence smooth.',
          reasons,
          feelCheck:
            'Keep breathing completely conversational; if HR creeps toward the cap or legs feel heavy, wrap up at 25–30 minutes.',
        };
  } else if (
    readinessState === 'cautious' ||
    legsFreshlyWorked ||
    (daysSinceLastHardRide != null && daysSinceLastHardRide <= 2)
  ) {
    const reasons: string[] = [];
    if (resources) {
      const capNote =
        resources.capsApplied.length > 0
          ? ` (${resources.capsApplied[0].reason})`
          : '';
      reasons.push(
        `Morning Resources ${resources.score}/100 (${resources.bandLabel})${capNote}${
          resources.band === 'moderate' ? ' — dose scaled to ~70% strain' : ''
        }.`
      );
    }
    if (compliance.status !== 'no_recent_ride') {
      reasons.push(compliance.message);
    }
    if (denseLoadSignal && !poorSleepSignal && !lowHrvSignal) {
      reasons.push(
        `Peripheral training load is elevated (${Math.round(acuteLoad.tss7d)} TSS in 7d, ${acuteLoad.loadRatio7d.toFixed(2)}× typical) while overnight sleep/HRV look calm — easy aerobic work clears muscular fatigue cleanly.`
      );
    }
    if (acuteLoad.rampCaution && acuteLoad.rampReason) {
      reasons.push(`Ramp guardrail active: ${acuteLoad.rampReason}.`);
    }
    if (daysSinceLastHardRide != null && daysSinceLastHardRide <= 2) {
      reasons.push(
        `Your last hard ride was ${
          daysSinceLastHardRide === 0
            ? 'today'
            : daysSinceLastHardRide === 1
              ? 'yesterday'
              : '2 days ago'
        } — ${bracket.label} athletes adapt best with 48h+ between intense efforts.`
      );
    }
    if (legsFreshlyWorked) {
      reasons.push(
        `You trained legs in the gym ${
          daysSinceLastLegs === 0 ? 'today' : 'yesterday'
        }, so steady aerobic cadence beats high-torque surges.`
      );
    }
    if (wellnessSummaryBits.length > 0) {
      reasons.push(`Latest overnight check-in: ${wellnessSummaryBits.join(' · ')}.`);
    }
    if (pmcCalibrating) {
      reasons.push(
        `PMC is still calibrating (~${weeksToCalibratePmc} wk${weeksToCalibratePmc === 1 ? '' : 's'} remaining), so this leans on ride spacing and overnight wellness.`
      );
    } else if (tsbModerateFatigue && latestPmc) {
      reasons.push(`Form (TSB ${latestPmc.tsb.toFixed(1)}) favors aerobic volume over extra intensity.`);
    }

    const isModerateDose = doseScalePct === 70;
    cycling = {
      category: 'cycling',
      intensityTag: 'endurance',
      title: isModerateDose
        ? 'Shortened Zone 2 Aerobic Ride (~70% Dose)'
        : 'Steady Zone 2 Aerobic Base Ride',
      durationLabel: isModerateDose ? '35–50 min (~70% dose)' : '50–75 min',
      doseScalePct,
      doseScaleLabel,
      targetPowerLabel: lt1Power
        ? `${z2PowerFloor}–${z2PowerCeiling} W (LT1 power ceiling)`
        : `${z2PowerFloor}–${z2PowerCeiling} W (Z2, ${pct(pZ2.minPct, 0.55)}–${pct(pZ2.maxPct, 0.75)}% FTP)`,
      targetHrLabel: `HR cap ≤ ${z2HrCap} bpm (${z2HrCapSource} · no floor)`,
      purpose: 'Builds mitochondrial density, capillary network, and fat oxidation while raising your aerobic threshold (LT1).',
      failureMode: `Chasing an HR floor or letting HR drift above ${z2HrCap} bpm — if speech turns breathy, drop 5–10 W so you stay in true Zone 2.`,
      safetyNote: COOLING_NOTE,
      focusAreas: ['78–88 rpm Smooth Cadence', 'Conversational Pace', 'Power Primary · HR Cap Only'],
      summary:
        'Hold steady power below your aerobic ceiling on a flat or gently rolling Biketerra route. Higher cadence shifts work onto your strong heart and off your leg muscles.',
      reasons,
      feelCheck:
        'You should be able to speak in full sentences throughout; there is zero penalty if your HR stays comfortably below the cap.',
    };
  } else if (
    readinessState === 'primed' &&
    recentRides.length >= 2 &&
    (daysSinceLastHardRide == null || daysSinceLastHardRide >= (isMasters60 ? 7 : 5)) &&
    recentZ4PlusMin < 12
  ) {
    const reasons: string[] = [
      daysSinceLastHardRide == null
        ? 'No high-intensity (Z4+ by power) touch in the past 7+ days — a well-spaced aerobic ceiling stimulus.'
        : `It has been ${daysSinceLastHardRide} days since your last hard ride, giving full recovery between intense sessions.`,
    ];
    if (wellnessSummaryBits.length > 0) {
      reasons.push(`Overnight recovery looks favorable: ${wellnessSummaryBits.join(' · ')}.`);
    }
    if (isMasters50) {
      reasons.push(
        `For ${bracket.label} riders, spacing focused VO2 touches roughly every 7–10 days preserves aerobic ceiling without overtaxing recovery.`
      );
    }

    cycling = {
      category: 'cycling',
      intensityTag: 'intensity',
      title: needsSafetyGuard
        ? 'Controlled Aerobic-Ceiling Intervals (4 × 3 min at ~90%)'
        : 'Crisp VO2 / Climb Intervals (4 × 3 min)',
      durationLabel: '45–55 min total',
      targetPowerLabel: `${pZ5.minVal}–${pZ5.maxVal} W (Z5) · ${z2PowerFloor}–${z2PowerCeiling} W easy`,
      targetHrLabel: `Z4–Z5 effort (≥ ${hrZ4.minVal} bpm on reps)`,
      purpose: 'Stimulates stroke volume and VO2 max ceiling while preserving fast-twitch aerobic power.',
      failureMode: 'Starting too hard on rep 1 without a full 12–15 min progressive warm-up, or pushing through warning symptoms.',
      safetyNote: `${STOP_CRITERIA_NOTE} ${COOLING_NOTE}`,
      focusAreas: ['15m Gradual Warm-Up', '4×3m Controlled w/ 3m Easy', '10m Cool-Down'],
      summary:
        'Build gradually through a 15-minute warm-up, then complete 4 controlled 3-minute climbs or efforts with full 3-minute easy spins between reps.',
      reasons,
      feelCheck:
        'Check your legs during the warm-up: if HR feels sluggish or RPE feels unusually high, pivot to a steady Zone 2 ride instead.',
    };
  } else {
    const reasons: string[] = [];
    if (wellnessSummaryBits.length > 0) {
      reasons.push(`Overnight signals are supportive: ${wellnessSummaryBits.join(' · ')}.`);
    }
    if (recentZ2Hours < 2.0) {
      reasons.push(
        `You logged ${recentZ2Hours.toFixed(1)} hrs in Z2 (by power) over the last 7 days — controlled Tempo/Sweet Spot builds aerobic durability without red-lining.`
      );
    } else {
      reasons.push(
        `Solid recent base (${recentZ2Hours.toFixed(1)}h Z2 by power across ${recentRides.length} ride${recentRides.length === 1 ? '' : 's'}) supports a controlled Sweet Spot session.`
      );
    }
    if (pmcCalibrating) {
      reasons.push(
        `PMC is still calibrating (~${weeksToCalibratePmc} wk${weeksToCalibratePmc === 1 ? '' : 's'} remaining), so pace by breathing, HR, and RPE.`
      );
    } else if (latestPmc) {
      reasons.push(`Current Form (TSB ${latestPmc.tsb >= 0 ? '+' : ''}${latestPmc.tsb.toFixed(1)}) supports productive aerobic work.`);
    }

    cycling = {
      category: 'cycling',
      intensityTag: 'tempo',
      title: 'Controlled Tempo / Sweet Spot Ride',
      durationLabel: '50–65 min',
      targetPowerLabel: `${pZ3.minVal}–${pZ3.maxVal} W (Z3, ${pct(pZ3.minPct, 0.75)}–${pct(pZ3.maxPct, 0.90)}% FTP)`,
      targetHrLabel: `HR cap ≤ ${hrZ4.maxVal} bpm (Z3–Z4 · lower is fine)`,
      purpose: 'Raises sustained sub-threshold durability and muscular endurance with far less cardiac strain than maximal intervals.',
      failureMode: 'Creeping above threshold on climbs — keep blocks smooth and finish feeling like you had 1 more rep in reserve.',
      safetyNote: needsSafetyGuard ? `${COOLING_NOTE} ${STOP_CRITERIA_NOTE}` : COOLING_NOTE,
      focusAreas: ['12m Progressive Warm-Up', '2×15m or 3×12m Steady', '78–88 rpm'],
      summary:
        'High aerobic return for the time invested: hold crisp, controlled tempo-to-sweet-spot blocks after a thorough warm-up.',
      reasons,
      feelCheck:
        'Effort should feel "comfortably hard" (RPE 6–7/10). If legs feel heavy after the warm-up, settle into pure Zone 2.',
    };
  }

  // ── 2) Next Strength / Cross-Training Focus (Muscle-Group Aware!) ─────────
  let strength: NextSessionPrescription;
  const cyclingIsHard =
    cycling.intensityTag === 'intensity' || cycling.intensityTag === 'tempo';
  const legsOverdue = daysSinceLastLegs == null || daysSinceLastLegs >= 7;
  const hardRideTooCloseForLegs = daysSinceLastHardRide != null && daysSinceLastHardRide <= 1;

  if (readinessState === 'strained') {
    strength = {
      category: 'strength',
      intensityTag: 'mobility',
      title: 'Gentle Mobility Walk or 20-Min Core/Stretch',
      durationLabel: '25–40 min',
      targetPowerLabel: null,
      targetHrLabel: `HR cap ≤ ${easyHrCap} bpm (Z1)`,
      purpose: 'Maintains joint range of motion and parasympathetic recovery without muscular fatigue.',
      failureMode: 'Turning a recovery day into a grinding gym session.',
      safetyNote: null,
      focusAreas: ['Hip Mobility', 'Thoracic Spine', 'Easy Walk'],
      summary:
        'Skip heavy resistance loads today and focus on joint mobility, light core stability, or an easy outdoor walk.',
      reasons: [
        'Overnight recovery markers or 2-of-3 readiness flags favor recovery over heavy lifting.',
        'Light movement keeps joints supple without adding muscular fatigue.',
      ],
      feelCheck: 'You should finish feeling looser and more energized, not taxed.',
    };
  } else if (legsOverdue && !hardRideTooCloseForLegs) {
    // Muscle-group coverage takes priority over total gym session count (e.g., 2 upper-body sessions still leave legs overdue!)
    const reasons: string[] = [
      daysSinceLastLegs == null
        ? 'No lower-body strength exercises logged yet — 1–2 weekly leg sessions protect cycling power, economy, and bone density.'
        : `It has been ${daysSinceLastLegs} days since your last lower-body session (even with recent upper-body gym work).`,
      cyclingIsHard
        ? 'Keep this on a separate day from your Tempo/Quality ride (≥48h spacing) — or if you choose to stack them, ride first and keep leg sets controlled.'
        : 'Your last hard ride was ≥48h ago, so today is a clean window to lift legs fresh (if adding a Zone 2 spin, lift fresh first and spin Z2 second).',
    ];

    strength = {
      category: 'strength',
      intensityTag: 'strength',
      title: 'Fresh Lower Body & Posterior Chain Strength',
      durationLabel: '40–50 min',
      targetPowerLabel: null,
      targetHrLabel: null,
      purpose: 'Preserves leg strength, cycling economy, and bone density without compromising hard-ride quality.',
      failureMode: 'Breath-holding (Valsalva) on heavy reps or lifting legs <48h before a hard bike session.',
      safetyNote: needsSafetyGuard
        ? 'Use 6–10 controlled reps with 2 reps in reserve (RPE 7–8) and steady exhalation on effort to avoid blood-pressure spikes.'
        : null,
      focusAreas: ['Squat / Leg Press', 'Hip Hinge / RDL', 'Split Squats & Calves', '6–10 Controlled Reps'],
      summary:
        'Compound lifts first (squat/press, hip hinge), then single-leg & calves, core last. Leave 48h+ before your next hard ride.',
      reasons,
      feelCheck:
        'Prioritize smooth tempo and pain-free knee/hip tracking; log sets in Cross-Training so VeloLab tracks lift progression.',
    };
  } else if (
    (daysSinceLastLegs != null && daysSinceLastLegs <= 2) ||
    cyclingIsHard ||
    hardRideTooCloseForLegs
  ) {
    const reasons: string[] = [];
    if (daysSinceLastLegs != null && daysSinceLastLegs <= 2) {
      reasons.push(
        `Lower-body lifting was logged ${
          daysSinceLastLegs === 0
            ? 'today'
            : daysSinceLastLegs === 1
              ? 'yesterday'
              : '2 days ago'
        } — give quads and glutes 48–72h to rebuild.`
      );
    }
    if (cyclingIsHard || hardRideTooCloseForLegs) {
      reasons.push(
        'Keeping leg lifting ≥48h away from hard rides protects both bike quality and lifting form (upper body & core has zero leg interference).'
      );
    }
    if (legsOverdue) {
      reasons.push(
        'Note: lower-body work is due once 48h have passed since your last hard ride.'
      );
    }
    if (recentMuscleCounts.upper === 0) {
      reasons.push('No upper-body exercises logged in the past 7 days.');
    }

    strength = {
      category: 'strength',
      intensityTag: 'strength',
      title: 'Upper Body (Push/Pull) & Core Strength',
      durationLabel: '35–45 min',
      targetPowerLabel: null,
      targetHrLabel: null,
      purpose: 'Builds posture, shoulder resilience, and core stability for long rides with zero leg interference.',
      failureMode: 'Holding your breath (Valsalva) on heavy reps — exhale steadily on effort and leave 2 reps in reserve.',
      safetyNote: null,
      focusAreas: ['Rows / Pulldowns', 'Chest / Overhead Press', 'Planks / Dead Bugs', '6–10 Controlled Reps'],
      summary:
        'Pairs cleanly with a Zone 2 or rest day — focus on crisp form at RPE 7–8/10 with steady breathing.',
      reasons,
      feelCheck:
        'Leave ~2 reps in reserve on each set; smooth tempo beats grinding to failure.',
    };
  } else if (recentStrength.length >= 2 && daysSinceLastStrength != null && daysSinceLastStrength <= 1) {
    strength = {
      category: 'strength',
      intensityTag: 'mobility',
      title: 'Active Recovery Hike or Mobility Session',
      durationLabel: '40–60 min',
      targetPowerLabel: null,
      targetHrLabel: `HR cap ≤ ${z2HrCap} bpm (Z1–Z2)`,
      purpose: 'Adds weight-bearing bone-density stimulus and low-stress aerobic volume between gym days.',
      failureMode: 'Pushing steep hills into tempo effort on an intended recovery day.',
      safetyNote: null,
      focusAreas: ['Weight-Bearing Walk/Hike', 'Hip Flexors', 'Calves & Glutes'],
      summary:
        'You already have balanced gym coverage this week — an outdoor hike adds bone-density stimulus and low-stress aerobic time.',
      reasons: [
        `You logged ${recentStrength.length} strength sessions in the last 7 days (most recent ${
          daysSinceLastStrength === 0 ? 'today' : 'yesterday'
        }).`,
        'Spacing strength days by 48 hours maximizes muscle protein synthesis for Masters athletes.',
      ],
      feelCheck: 'Keep hills conversational and enjoy the change of scenery.',
    };
  } else if (
    daysSinceLastLegs == null ||
    daysSinceLastLegs >= 4 ||
    (daysSinceLastUpper != null && daysSinceLastUpper <= 2)
  ) {
    strength = {
      category: 'strength',
      intensityTag: 'strength',
      title: 'Fresh Lower Body & Posterior Chain Strength',
      durationLabel: '40–50 min',
      targetPowerLabel: null,
      targetHrLabel: null,
      purpose: 'Preserves leg strength, cycling economy, and bone density without compromising hard-ride quality.',
      failureMode: 'Breath-holding (Valsalva) on heavy reps or lifting legs <48h before a hard bike session.',
      safetyNote: needsSafetyGuard
        ? 'Use 6–10 controlled reps with 2 reps in reserve (RPE 7–8) and steady exhalation on effort to avoid blood-pressure spikes.'
        : null,
      focusAreas: ['Squat / Leg Press', 'Hip Hinge / RDL', 'Split Squats & Calves', '6–10 Controlled Reps'],
      summary:
        'Compound lifts first (squat/press, hip hinge), then single-leg & calves, core last. Leave 48h+ before your next hard ride.',
      reasons: [
        daysSinceLastLegs == null
          ? 'No lower-body strength exercises logged recently — 1–2 weekly leg sessions protect cycling power and bone density.'
          : `It has been ${daysSinceLastLegs} days since your last lower-body session.`,
        'Lift legs fresh on a separate day from hard rides (if combining with an easy Zone 2 spin, lift fresh first and spin Z2 second).',
      ],
      feelCheck:
        'Prioritize smooth tempo and pain-free knee/hip tracking; log sets in Cross-Training so VeloLab tracks lift progression.',
    };
  } else {
    strength = {
      category: 'strength',
      intensityTag: 'strength',
      title: 'Full-Body Longevity Strength',
      durationLabel: '40–50 min',
      targetPowerLabel: null,
      targetHrLabel: null,
      purpose: 'Preserves lean muscle mass and strength across major movement patterns while supporting sustainable weight loss.',
      failureMode: 'Rushing rest intervals or holding breath under load.',
      safetyNote: null,
      focusAreas: ['Squat or Hinge', 'Push + Pull Pair', 'Loaded Carry / Core', '6–10 Controlled Reps'],
      summary:
        'Balanced full-body resistance session at 6–10 controlled reps per set (RPE 7–8/10) with steady breathing.',
      reasons: [
        recentStrength.length === 0
          ? 'No strength sessions logged in the past 7 days — aiming for 2×/week supports Masters healthspan and cycling durability.'
          : `${recentStrength.length} gym session logged in the past 7 days — a balanced full-body hit rounds out the week.`,
        'Log your exercises in the Cross-Training tab to unlock automatic upper/lower rotation.',
      ],
      feelCheck: 'Aim for 2–3 quality sets per movement at RPE 7–8/10 with full rest between sets.',
    };
  }

  // Attach doseScalePct & compliance credit to cycling/strength if not already set
  if (cycling.doseScalePct === undefined) {
    cycling.doseScalePct = doseScalePct;
    cycling.doseScaleLabel = doseScaleLabel;
  }
  if (
    compliance.status === 'on_target' &&
    !cycling.reasons.includes(compliance.message)
  ) {
    cycling.reasons = [compliance.message, ...cycling.reasons];
  }
  if (strength.doseScalePct === undefined) {
    strength.doseScalePct = doseScalePct;
    strength.doseScaleLabel = doseScaleLabel;
  }
  if (doseScalePct === 70 && strength.intensityTag === 'strength') {
    strength.durationLabel = '25–35 min (~70% dose · 2 sets)';
  }

  // ── 3) Actuals-Reconciled 7-Day Weekly Plan (Single Source of Truth with Cards) ──
  const preferredPattern: SchedulePattern =
    profile.schedulePattern === 'stacked' ? 'stacked' : 'separate';
  const weekStart = isoMondayOf(asOfDate);
  const weekEnd = addDaysIso(weekStart, 6);

  const tssByWeek = new Map<string, number>();
  for (const w of nonCropped) {
    const wk = isoMondayOf(w.startedAt.slice(0, 10));
    tssByWeek.set(wk, (tssByWeek.get(wk) ?? 0) + (w.tss ?? 0));
  }
  let consecutiveBuildWeeks = 0;
  for (let back = 1; back <= 6; back++) {
    const priorWk = addDaysIso(weekStart, -7 * back);
    if ((tssByWeek.get(priorWk) ?? 0) >= 180) {
      consecutiveBuildWeeks++;
    } else {
      break;
    }
  }
  const isDeloadWeek = consecutiveBuildWeeks >= 3;

  const cadenceDays = isMasters60 ? 10 : 7;
  const daysSinceLastIntensity = daysSinceLastHardRide;
  const nextIntensityWindowDays =
    isDeloadWeek
      ? 7
      : daysSinceLastIntensity == null
        ? 0
        : Math.max(0, cadenceDays - daysSinceLastIntensity);

  const workoutsByDate = new Map<string, WorkoutSummary[]>();
  for (const w of nonCropped) {
    const d = w.startedAt.slice(0, 10);
    if (d >= weekStart && d <= weekEnd) {
      const list = workoutsByDate.get(d) ?? [];
      list.push(w);
      workoutsByDate.set(d, list);
    }
  }

  const z2Short = `≤ ${z2PowerCeiling} W · ≤ ${z2HrCap} bpm`;
  const alreadyDidQualityThisWeek = Array.from(workoutsByDate.values())
    .flat()
    .some((w) => w.workoutType !== 'strength' && w.workoutType !== 'hike' && isHardRide(w));

  const buildDays = (stackedMode: boolean): WeeklyPlanDay[] => {
    const futureTemplate: Array<{
      role: WeeklyPlanDay['role'];
      title: string;
      subtitle: string;
    }> = isDeloadWeek
      ? [
          { role: 'z2', title: 'Easy Z2 Spin', subtitle: `40m · ${z2Short}` },
          { role: 'rest', title: 'Full Rest', subtitle: 'Mobility / walk' },
          { role: 'z2', title: 'Z2 + Upper', subtitle: `45m · ${z2Short}` },
          { role: 'rest', title: 'Full Rest', subtitle: 'Absorb build' },
          { role: 'legs', title: 'Light Legs', subtitle: '2×8 · RPE 6' },
          { role: 'z2', title: 'Easy Z2', subtitle: `45m · ${z2Short}` },
          { role: 'rest', title: 'Full Rest', subtitle: 'Fresh for next wk' },
        ]
      : stackedMode
        ? [
            { role: 'quality', title: 'Quality + Legs', subtitle: `Ride 1st · ${pZ3.minVal}–${pZ3.maxVal} W` },
            { role: 'rest', title: 'Full Rest', subtitle: 'Absorb stacked day' },
            { role: 'z2', title: 'Z2 + Upper', subtitle: `60m · ${z2Short}` },
            { role: 'z2', title: 'Steady Z2', subtitle: `55m · ${z2Short}` },
            { role: 'rest', title: 'Full Rest', subtitle: 'Fresh legs' },
            { role: 'z2', title: 'Long Z2', subtitle: `65m · ${z2Short}` },
            { role: 'easy_hike', title: 'Easy / Hike', subtitle: `< ${pZ1.maxVal} W or rest` },
          ]
        : [
            { role: 'quality', title: 'Quality Ride', subtitle: `50m · ${pZ3.minVal}–${pZ3.maxVal} W` },
            { role: 'rest', title: 'Full Rest', subtitle: 'Absorb hard ride' },
            { role: 'z2', title: 'Z2 + Upper', subtitle: `60m · ${z2Short}` },
            { role: 'legs', title: 'Fresh Legs', subtitle: '6–10 reps · RPE 7' },
            { role: 'rest', title: 'Full Rest', subtitle: 'Absorb leg day' },
            { role: 'z2', title: 'Long Z2', subtitle: `65m · ${z2Short}` },
            { role: 'easy_hike', title: 'Easy / Hike', subtitle: `< ${pZ1.maxVal} W or rest` },
          ];

    return WEEKDAY_SHORT.map((dayLabel, idx) => {
      const date = addDaysIso(weekStart, idx);
      const dayWorkouts = workoutsByDate.get(date) ?? [];
      const tmpl = futureTemplate[idx];

      // Past days & logged days derive role, title, and subtitle STRICTLY from actual logged workouts!
      if (dayWorkouts.length > 0) {
        const hasHard = dayWorkouts.some(
          (w) => w.workoutType !== 'strength' && w.workoutType !== 'hike' && isHardRide(w)
        );
        const hasRide = dayWorkouts.some(
          (w) => w.workoutType !== 'strength' && w.workoutType !== 'hike'
        );
        const strengthList = dayWorkouts.filter((w) => w.workoutType === 'strength');
        const hasLegs = strengthList.some((w) => {
          const c = classifyStrengthSession(w);
          return c === 'Legs' || c === 'Full Body';
        });
        const hasHike = dayWorkouts.some((w) => w.workoutType === 'hike');

        const parts = dayWorkouts.map((w) => {
          if (w.workoutType === 'strength') return classifyStrengthSession(w);
          if (w.workoutType === 'hike') return 'Hike';
          const tssPart = w.tss != null ? ` ${Math.round(w.tss)} TSS` : '';
          const typeLabel =
            w.workoutType === 'sweet_spot'
              ? 'Sweet Spot'
              : w.workoutType === 'endurance'
                ? 'Zone 2'
                : w.workoutType === 'threshold'
                  ? 'Threshold'
                  : w.workoutType === 'vo2max'
                    ? 'VO2'
                    : w.workoutType;
          return `${typeLabel}${tssPart}`;
        });
        const loggedSummary = parts.join(' + ');

        const actualRole: WeeklyPlanDay['role'] = hasHard
          ? 'quality'
          : hasRide
            ? 'z2'
            : hasLegs
              ? 'legs'
              : 'easy_hike';

        const actualTitle = hasHard
          ? strengthList.length > 0
            ? `Hard Ride + ${classifyStrengthSession(strengthList[0])}`
            : 'Quality Ride'
          : hasRide
            ? strengthList.length > 0
              ? `Z2 + ${classifyStrengthSession(strengthList[0])}`
              : 'Zone 2 Ride'
            : strengthList.length > 0
              ? `Gym: ${classifyStrengthSession(strengthList[0])}`
              : hasHike
                ? 'Hike'
                : 'Workout';

        return {
          dayLabel,
          date,
          status: 'completed',
          role: actualRole,
          title: actualTitle,
          subtitle: loggedSummary,
          loggedSummary,
        };
      }

      // Past day with NO workout logged -> always Rest Day with role 'rest'
      if (date < asOfDate) {
        return {
          dayLabel,
          date,
          status: 'completed',
          role: 'rest',
          title: 'Rest Day',
          subtitle: 'Off bike',
          loggedSummary: null,
        };
      }

      // Today (no workout logged yet) -> strictly mirrors BOTH cycling & strength cards (single source of truth!)
      if (date === asOfDate) {
        const strIsLegs =
          strength.intensityTag === 'strength' && /lower|leg|full/i.test(strength.title);
        const strIsUpper =
          strength.intensityTag === 'strength' && !strIsLegs;
        const cycIsRest = cycling.intensityTag === 'rest';
        const cycIsQuality =
          cycling.intensityTag === 'intensity' || cycling.intensityTag === 'tempo';

        let todayRole: WeeklyPlanDay['role'] = 'z2';
        let todayTitle = 'Zone 2 Base';
        if (cycIsRest && !strIsLegs && !strIsUpper) {
          todayRole = 'rest';
          todayTitle = 'Rest Day';
        } else if (cycIsQuality && strIsLegs) {
          todayRole = 'quality';
          todayTitle = 'Quality + Legs';
        } else if (cycIsQuality) {
          todayRole = 'quality';
          todayTitle = cycling.intensityTag === 'tempo' ? 'Tempo / SS' : 'VO2 Touch';
        } else if (strIsLegs && cycIsRest) {
          todayRole = 'legs';
          todayTitle = 'Fresh Legs';
        } else if (strIsLegs) {
          todayRole = 'legs';
          todayTitle = cycling.intensityTag === 'recovery' ? 'Easy + Legs' : 'Z2 + Legs';
        } else if (cycling.intensityTag === 'recovery') {
          todayRole = 'easy_hike';
          todayTitle = strIsUpper ? 'Easy + Upper' : 'Easy Spin';
        } else {
          todayRole = 'z2';
          todayTitle = strIsUpper ? 'Z2 + Upper' : 'Zone 2 Base';
        }

        const todaySubtitle =
          todayRole === 'rest'
            ? 'Recovery priority'
            : doseScalePct === 70
              ? `~70% dose · ${cycling.durationLabel}`
              : cycling.intensityTag === 'endurance'
                ? z2Short
                : cycling.durationLabel;

        return {
          dayLabel,
          date,
          status: 'today',
          role: todayRole,
          title: todayTitle,
          subtitle: todaySubtitle,
          loggedSummary: null,
        };
      }

      // Upcoming future day: place quality session on the exact day matching nextIntensityWindowDays
      const qualityUnlockDate = addDaysIso(asOfDate, nextIntensityWindowDays);
      if (
        !isDeloadWeek &&
        !alreadyDidQualityThisWeek &&
        date === qualityUnlockDate &&
        date > asOfDate
      ) {
        return {
          dayLabel,
          date,
          status: 'upcoming',
          role: 'quality',
          title: stackedMode ? 'Quality + Legs' : 'Quality Ride',
          subtitle: stackedMode
            ? `Ride 1st · ${pZ3.minVal}–${pZ3.maxVal} W`
            : `50m · ${pZ3.minVal}–${pZ3.maxVal} W`,
          loggedSummary: null,
        };
      }

      // If quality was already done earlier this week (or unlocks on a different future day), keep template quality day aerobic
      if (
        tmpl.role === 'quality' &&
        (alreadyDidQualityThisWeek || (qualityUnlockDate > asOfDate && qualityUnlockDate <= weekEnd && date !== qualityUnlockDate))
      ) {
        return {
          dayLabel,
          date,
          status: 'upcoming',
          role: 'z2',
          title: 'Steady Z2',
          subtitle: `55m · ${z2Short}`,
          loggedSummary: null,
        };
      }

      return {
        dayLabel,
        date,
        status: 'upcoming',
        role: tmpl.role,
        title: tmpl.title,
        subtitle: tmpl.subtitle,
        loggedSummary: null,
      };
    });
  };

  const weeklyPlan: WeeklyPlanSummary = {
    weekStart,
    weekEnd,
    isDeloadWeek,
    consecutiveBuildWeeks,
    daysSinceLastIntensity,
    nextIntensityWindowDays,
    preferredPattern,
    days: buildDays(false),
    stackedDays: buildDays(true),
  };

  // Surface volume-driven soreness window in cycling & strength reasons when active
  if (sorenessWindow?.active) {
    const note = sorenessWindow.basis
      ? `${sorenessWindow.label} ${sorenessWindow.basis}${sorenessWindow.feelNote ? ` — ${sorenessWindow.feelNote}` : ''}`
      : sorenessWindow.label;
    cycling = {
      ...cycling,
      reasons: cycling.reasons.includes(note) ? cycling.reasons : [note, ...cycling.reasons],
    };
    strength = {
      ...strength,
      reasons: strength.reasons.includes(note) ? strength.reasons : [note, ...strength.reasons],
    };
  }
  if (feelOverrideNote) {
    cycling = {
      ...cycling,
      reasons: [feelOverrideNote, ...cycling.reasons],
    };
  }

  return {
    asOfDate,
    readinessLabel,
    readinessTone,
    pmcCalibrating,
    weeksToCalibratePmc,
    provisionalLt1HrCap,
    needsLt1Prompt,
    lookbackDays,
    twoOfThree: {
      triggered: twoOfThreeFired,
      firedSignals: morningFlags,
      morningFeel,
      morningOverall,
      feelOverrideNote,
    },
    sorenessWindow,
    compliance,
    weeklyPlan,
    cycling,
    strength,
  };
}
