import {
  ageFromBirthYear,
  estimateWorkoutCalories,
  kgToLb,
  lbToKg,
  type CalorieStance,
  type DailyWellness,
  type GoalsSummary,
  type ProfileSnapshot,
  type ProteinHitStatus,
  type WeightFuelPoint,
  type WeightFuelSummary,
  type WeightPhase,
  type WorkoutSummary,
} from '@velolab/shared';
import { toLocalIsoDate, todayInTimezone } from './dates.js';
import { resolveActivityStepsToSubtract } from './resources.js';

const DEFAULT_HEIGHT_CM = 177.8; // 5'10"
const KCAL_PER_KG_BODYWEIGHT = 7716; // ~3,500 kcal / lb

function round(v: number, digits = 1): number {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function addDaysIso(isoDate: string, delta: number): string {
  const d = new Date(`${isoDate.slice(0, 10)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function daysBetween(earlierIso: string, laterIso: string): number {
  const a = new Date(`${earlierIso.slice(0, 10)}T00:00:00Z`).getTime();
  const b = new Date(`${laterIso.slice(0, 10)}T00:00:00Z`).getTime();
  return Math.round((b - a) / 86400000);
}

/**
 * Mifflin-St Jeor Resting Metabolic Rate (BMR) in kcal/day.
 */
export function computeMifflinBmr(params: {
  weightKg: number;
  heightCm: number;
  age: number | null;
  sex: ProfileSnapshot['sex'];
}): number {
  const age = params.age ?? 65;
  const base = 10 * params.weightKg + 6.25 * params.heightCm - 5 * age;
  if (params.sex === 'female') return Math.round(base - 161);
  if (params.sex === 'male') return Math.round(base + 5);
  return Math.round(base - 78);
}

/**
 * Computes the complete Weight, Fueling & MacroFactor-style Adaptive Metabolism summary.
 *
 * Adaptive Expenditure Formula:
 *   Observed Daily Burn = Avg Daily Intake - (Delta Trend Weight (kg) * 7716) / Days
 *
 * Activates smoothly once >= 10 days of calorie intake and >= 4 weigh-ins exist in the
 * rolling 21-day window; otherwise displays Formula Prior (Calibrating) transparently.
 */
export function computeWeightFuelSummary(params: {
  profile: ProfileSnapshot;
  allWorkouts: WorkoutSummary[];
  wellnessEntries: DailyWellness[];
  goals?: GoalsSummary | null;
  phase?: WeightPhase;
  targetRateKgPerWeek?: number | null;
  checkpointWeightKg?: number | null;
  targetWeightKg?: number | null;
  heightCm?: number | null;
  referenceDate?: string;
}): WeightFuelSummary {
  const {
    profile,
    allWorkouts,
    wellnessEntries,
    goals = null,
    phase = 'lose',
  } = params;

  const tz = profile.timezone ?? 'America/New_York';
  const asOfDate = params.referenceDate ?? todayInTimezone(tz);
  const heightCm =
    params.heightCm != null && params.heightCm >= 120 && params.heightCm <= 230
      ? params.heightCm
      : DEFAULT_HEIGHT_CM;
  const age = ageFromBirthYear(profile.birthYear);
  const strideM = profile.strideLengthM ?? 0.75;

  const wellnessByDate = new Map<string, DailyWellness>();
  for (const w of wellnessEntries) {
    wellnessByDate.set(w.date, w);
  }

  // Group non-cropped workouts by local date
  const workoutsByDate = new Map<string, WorkoutSummary[]>();
  for (const w of allWorkouts) {
    if (w.isCroppedSubset) continue;
    const d = toLocalIsoDate(w.startedAt, tz);
    const list = workoutsByDate.get(d) ?? [];
    list.push(w);
    workoutsByDate.set(d, list);
  }

  // Build 60-day daily series ending on asOfDate
  const startIso = addDaysIso(asOfDate, -59);
  const dates: string[] = [];
  for (let i = 0; i < 60; i++) {
    dates.push(addDaysIso(startIso, i));
  }

  // Resolve initial weight seed before startIso (or profile.weightKg)
  const sortedWeights = wellnessEntries
    .filter((w) => w.weightKg != null && w.weightKg > 30 && w.date <= asOfDate)
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  const latestWeightEntry = sortedWeights[sortedWeights.length - 1] ?? null;
  const currentWeightKg = round(latestWeightEntry?.weightKg ?? profile.weightKg, 1);

  const priorWeight =
    [...sortedWeights].reverse().find((w) => w.date <= startIso)?.weightKg ??
    sortedWeights[0]?.weightKg ??
    currentWeightKg;

  // 7-day EMA weight trendline (updates cleanly on weigh-in days; carries forward gently on skip days)
  let emaWeight = priorWeight;
  const alpha = 2 / (7 + 1); // 0.25

  // Formula prior BMR & non-exercise daily movement baseline
  const bmr = computeMifflinBmr({
    weightKg: currentWeightKg,
    heightCm,
    age,
    sex: profile.sex,
  });
  // Base sedentary + light daily living (1.20x BMR) + Suunto non-activity steps (~0.04 kcal/step above 3,000)
  const nonActStepsList: number[] = [];
  for (let i = 1; i <= 21; i++) {
    const d = addDaysIso(asOfDate, -i);
    const well = wellnessByDate.get(d);
    if (well?.steps != null && well.steps > 0) {
      const sub = (workoutsByDate.get(d) ?? []).reduce(
        (s, w) => s + resolveActivityStepsToSubtract(w, strideM),
        0
      );
      nonActStepsList.push(Math.max(0, well.steps - sub));
    }
  }
  const avgNonActSteps =
    nonActStepsList.length > 0
      ? nonActStepsList.reduce((a, b) => a + b, 0) / nonActStepsList.length
      : 6500;
  const neatStepKcal = Math.round(Math.max(0, avgNonActSteps - 3000) * 0.04);
  const formulaNonExerciseBaseline = Math.round(bmr * 1.2 + neatStepKcal);

  // Build daily points & compute 21-day rolling workout burn
  let workoutKcalSum21 = 0;
  const window21Start = addDaysIso(asOfDate, -20);

  const rawPoints: Array<Omit<WeightFuelPoint, 'estimatedBurnKcal'>> = [];
  for (const d of dates) {
    const well = wellnessByDate.get(d);
    const dayWorkouts = workoutsByDate.get(d) ?? [];
    const workoutKcal = Math.round(
      dayWorkouts.reduce((s, w) => s + (estimateWorkoutCalories(w, profile).kcal ?? 0), 0)
    );
    if (d >= window21Start && d <= asOfDate) {
      workoutKcalSum21 += workoutKcal;
    }

    const wKg = well?.weightKg != null && well.weightKg > 30 ? round(well.weightKg, 1) : null;
    if (wKg != null) {
      emaWeight = emaWeight + alpha * (wKg - emaWeight);
    }

    rawPoints.push({
      date: d,
      weightKg: wKg,
      trendWeightKg: round(emaWeight, 2),
      waistCm: well?.waistCm ?? null,
      kcalConsumed: well?.kcalConsumed != null ? Math.round(well.kcalConsumed) : null,
      proteinG: well?.proteinG != null ? round(well.proteinG, 1) : null,
      workoutKcal,
      calorieStance: well?.calorieStance ?? null,
      proteinHit: well?.proteinHit ?? null,
      nutritionSource: well?.nutritionSource ?? null,
    });
  }

  const avgDailyWorkoutKcal = Math.round(workoutKcalSum21 / 21);
  const formulaPriorTdee = formulaNonExerciseBaseline + avgDailyWorkoutKcal;

  // ── MacroFactor-style Adaptive Expenditure over rolling 21-day window ────
  const window21Points = rawPoints.filter((p) => p.date >= window21Start && p.date <= asOfDate);
  const intakePoints21 = window21Points.filter(
    (p) => p.kcalConsumed != null && p.kcalConsumed >= 800 && p.kcalConsumed <= 6000
  );
  const weighInPoints21 = window21Points.filter((p) => p.weightKg != null);

  const loggedIntakeDays21d = intakePoints21.length;
  const weighInDays21d = weighInPoints21.length;
  const avgDailyIntake21d =
    loggedIntakeDays21d > 0
      ? Math.round(
          intakePoints21.reduce((s, p) => s + p.kcalConsumed!, 0) / loggedIntakeDays21d
        )
      : null;

  const firstTrend21 = window21Points[0]?.trendWeightKg ?? currentWeightKg;
  const latestTrend21 = window21Points[window21Points.length - 1]?.trendWeightKg ?? currentWeightKg;
  const actualDeltaKg21 = round(latestTrend21 - firstTrend21, 2);

  let mode: 'calibrating' | 'adaptive' = 'calibrating';
  let adaptiveTdee = formulaPriorTdee;
  let predictedWeightDeltaKg: number | null = null;
  let metabolismBasis = `Formula prior: BMR ${bmr} kcal + daily movement ~${formulaNonExerciseBaseline - bmr} kcal + avg workouts ${avgDailyWorkoutKcal} kcal/day. Log ≥ 10 days of calories & ≥ 4 weigh-ins over 21 days to unlock Adaptive Metabolism.`;

  if (avgDailyIntake21d != null) {
    predictedWeightDeltaKg = round(
      ((avgDailyIntake21d - formulaPriorTdee) * 21) / KCAL_PER_KG_BODYWEIGHT,
      2
    );
  }

  if (loggedIntakeDays21d >= 10 && weighInDays21d >= 4 && avgDailyIntake21d != null) {
    mode = 'adaptive';
    // Observed daily burn = Avg Intake - (Delta Trend Weight * 7716) / 21
    const rawObservedTdee =
      avgDailyIntake21d - (actualDeltaKg21 * KCAL_PER_KG_BODYWEIGHT) / 21;
    const safeObserved = clamp(rawObservedTdee, bmr * 1.05, bmr * 2.45);
    // Smooth blend (70% observed, 30% prior) for stability against water noise
    adaptiveTdee = Math.round(0.7 * safeObserved + 0.3 * formulaPriorTdee);
    const diffPrior = adaptiveTdee - formulaPriorTdee;
    metabolismBasis = `Adaptive from ${loggedIntakeDays21d} logged intake days (avg ${avgDailyIntake21d} kcal/day) & ${weighInDays21d} weigh-ins (21d trend ${actualDeltaKg21 >= 0 ? '+' : ''}${round(kgToLb(actualDeltaKg21), 1)} lb): observed burn ~${adaptiveTdee} kcal/day (${diffPrior >= 0 ? '+' : ''}${diffPrior} vs textbook prior).`;
  }

  const nonExerciseBaselineKcal = Math.max(
    Math.round(bmr * 1.05),
    adaptiveTdee - avgDailyWorkoutKcal
  );

  const todayPoint = rawPoints[rawPoints.length - 1];
  const todayWorkoutKcal = todayPoint?.workoutKcal ?? 0;
  const todayEstimatedBurnKcal = nonExerciseBaselineKcal + todayWorkoutKcal;

  const defaultRateForPhase =
    phase === 'lose' ? -0.227 : phase === 'build' ? 0.113 : 0; // -0.5 lb/wk, +0.25 lb/wk, 0
  const targetRateKgPerWeek = round(
    clamp(
      params.targetRateKgPerWeek != null && Number.isFinite(params.targetRateKgPerWeek)
        ? params.targetRateKgPerWeek
        : defaultRateForPhase,
      -0.91, // ~ -2.0 lb/wk max
      0.45 // ~ +1.0 lb/wk max
    ),
    3
  );
  const dailyCalorieDeltaKcal = Math.round((targetRateKgPerWeek * KCAL_PER_KG_BODYWEIGHT) / 7);
  const todayCalorieTargetKcal = Math.max(
    Math.round(bmr * 0.9),
    Math.round(todayEstimatedBurnKcal + dailyCalorieDeltaKcal)
  );
  const maintenanceCalorieTargetKcal = todayEstimatedBurnKcal;

  // Populate estimatedBurnKcal on each day in the 60-day series
  const series: WeightFuelPoint[] = rawPoints.map((p) => ({
    ...p,
    estimatedBurnKcal: nonExerciseBaselineKcal + p.workoutKcal,
  }));

  const trendWeightKg = round(latestTrend21, 1);
  const targetWeightKg = round(
    params.targetWeightKg ?? goals?.targetWeightKg ?? 77.1, // ~170 lb
    1
  );
  const checkpointWeightKg = round(
    params.checkpointWeightKg ??
      (currentWeightKg > targetWeightKg + 4.5
        ? round(currentWeightKg - 3.6, 1) // ~8 lb staged checkpoint
        : targetWeightKg),
    1
  );
  const maintenanceBandKg: [number, number] = [
    round(checkpointWeightKg - 0.9, 1), // ±2 lb band
    round(checkpointWeightKg + 0.9, 1),
  ];

  // Protein target anchored to target weight (1.55 g/kg), not inflated by current overweight scale weight
  const proteinAnchorKg = Math.min(currentWeightKg, Math.max(55, targetWeightKg));
  const dailyProteinTargetG = Math.round(proteinAnchorKg * 1.55);

  // Weekly weight rate from trend over 14–28 days
  let weeklyRateKg: number | null = null;
  if (sortedWeights.length >= 2) {
    const recentSpanStart = addDaysIso(asOfDate, -21);
    const startPt = series.find((p) => p.date >= recentSpanStart && p.trendWeightKg != null);
    const endPt = series[series.length - 1];
    const weighInsIn28 = sortedWeights.filter((w) => daysBetween(w.date, asOfDate) <= 28);
    if (startPt?.trendWeightKg != null && endPt?.trendWeightKg != null && weighInsIn28.length >= 2) {
      const spanDays = Math.max(7, daysBetween(startPt.date, endPt.date));
      weeklyRateKg = round(((endPt.trendWeightKg - startPt.trendWeightKg) / spanDays) * 7, 2);
    }
  }

  let rateStatus: WeightFuelSummary['rateStatus'] = 'insufficient_data';
  if (weeklyRateKg != null) {
    if (weeklyRateKg < -0.55) rateStatus = 'too_fast';
    else if (weeklyRateKg <= -0.1) rateStatus = 'on_target';
    else if (weeklyRateKg <= 0.12) rateStatus = 'stable';
    else rateStatus = 'gaining';
  }

  // Latest waist & Waist-to-Height Ratio (< 0.50 target = < 35" at 5'10")
  const waistEntries = wellnessEntries
    .filter((w) => w.waistCm != null && w.waistCm > 40 && w.date <= asOfDate)
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  const latestWaist = waistEntries[waistEntries.length - 1] ?? null;
  const latestWaistCm = latestWaist?.waistCm ?? null;
  const waistTargetCm = round(heightCm * 0.5, 1);
  const waistToHeightRatio =
    latestWaistCm != null ? round(latestWaistCm / heightCm, 3) : null;

  // 4-Signal Ideal Weight Check
  const waistOk = waistToHeightRatio != null ? waistToHeightRatio < 0.5 : null;
  const waistLabel =
    waistToHeightRatio != null
      ? `WHtR ${waistToHeightRatio.toFixed(2)} (${waistOk ? '< 0.50 healthy' : 'target < 0.50'})`
      : `Log waist once every 2–4 wks (target < ${round(waistTargetCm / 2.54, 1)}")`;

  const topLifts = goals?.topLifts ?? [];
  const liftsWithDelta = topLifts.filter((l) => l.deltaWeightKg != null);
  const liftsHolding =
    liftsWithDelta.length > 0
      ? liftsWithDelta.every((l) => (l.deltaWeightKg ?? 0) >= -2.5)
      : topLifts.length > 0
        ? true
        : null;
  const liftsLabel =
    liftsHolding === true
      ? 'Compound lifts holding / rising'
      : liftsHolding === false
        ? 'Lift drop detected — protect protein'
        : 'Log strength lifts to track lean mass';

  const wPerKgDelta =
    goals?.earliestWPerKg != null ? round(goals.currentWPerKg - goals.earliestWPerKg, 2) : null;
  const powerOk = wPerKgDelta != null ? wPerKgDelta >= -0.03 : goals ? true : null;
  const powerLabel =
    goals != null
      ? `${goals.currentWPerKg.toFixed(2)} W/kg${wPerKgDelta != null ? ` (${wPerKgDelta >= 0 ? '+' : ''}${wPerKgDelta.toFixed(2)})` : ''}`
      : 'Sync rides to track W/kg';

  const todayWell = wellnessByDate.get(asOfDate) ?? null;
  const feelOk =
    todayWell?.morningOverall === 'rough' || todayWell?.morningFeel === 'leaden'
      ? false
      : todayWell?.morningOverall != null || todayWell?.morningFeel != null
        ? true
        : null;
  const feelLabel =
    feelOk === false
      ? 'Low energy today — fuel rides well'
      : feelOk === true
        ? 'Energy & recovery sustainable'
        : 'Use morning check-in on Today';

  // Calm Coaching Verdict
  let coachingHeadline = 'Steady, Sustainable Trajectory';
  let coachingDetail = `Aim for ~${todayCalorieTargetKcal.toLocaleString('en-US')} kcal today (includes ${todayWorkoutKcal} kcal workout burn) and ~${dailyProteinTargetG} g protein. Focus on your 7-day trend line, not single-morning water swings.`;

  if (phase === 'maintain') {
    const aboveBand = trendWeightKg > maintenanceBandKg[1];
    if (aboveBand) {
      const overLb = round(kgToLb(trendWeightKg - checkpointWeightKg), 1);
      coachingHeadline = `Maintenance Drift (+${overLb} lb Above Band)`;
      coachingDetail = `Your 7-day trend (${round(kgToLb(trendWeightKg), 1)} lb) crept slightly above your maintenance band. 5–7 calm days at ~${(todayEstimatedBurnKcal - 250).toLocaleString('en-US')} kcal brings you right back into band before it ever becomes a rebound.`;
    } else {
      coachingHeadline = 'Holding Your Maintenance Band';
      coachingDetail = `7-day trend sits cleanly in maintenance. Eat near ~${maintenanceCalorieTargetKcal.toLocaleString('en-US')} kcal today (flexing up on ride/leg days) and keep protein near ~${dailyProteinTargetG} g/day.`;
    }
  } else if (rateStatus === 'too_fast') {
    coachingHeadline = 'Losing Slightly Fast — Protect Muscle & Watts';
    coachingDetail = `Your 7-day trend is dropping faster than 1.1 lb/wk (${round(kgToLb(weeklyRateKg!), 1)} lb/wk). Add ~200–250 kcal around your rides and hit ~${dailyProteinTargetG} g protein so you keep your leg strength and avoid a rebound.`;
  } else if (rateStatus === 'on_target') {
    coachingHeadline = `On Target (${round(kgToLb(weeklyRateKg!), 1)} lb/wk)`;
    coachingDetail = `Clean, sustainable fat-loss pace while keeping training fueled. Hold ~${todayCalorieTargetKcal.toLocaleString('en-US')} kcal today and ~${dailyProteinTargetG} g protein; pause in Maintenance Mode for 3–4 weeks once you reach your ${round(kgToLb(checkpointWeightKg), 0)} lb checkpoint.`;
  } else if (rateStatus === 'gaining' && phase === 'lose') {
    coachingHeadline = '7-Day Trend Drifted Up Slightly';
    coachingDetail = `Check whether the last 2 weeks included extra dinners or untracked snacks, and keep logging daily intake (even 10-second dinner estimates) so Adaptive Metabolism can dial in your exact calorie target.`;
  }

  return {
    asOfDate,
    phase,
    targetRateKgPerWeek,
    dailyCalorieDeltaKcal,
    heightCm,
    currentWeightKg,
    trendWeightKg,
    checkpointWeightKg,
    targetWeightKg,
    maintenanceBandKg,
    weeklyRateKg,
    rateStatus,
    latestWaistCm,
    latestWaistDate: latestWaist?.date ?? null,
    waistToHeightRatio,
    waistTargetCm,
    metabolism: {
      mode,
      formulaPriorTdee,
      adaptiveTdee,
      nonExerciseBaselineKcal,
      avgDailyWorkoutKcal,
      todayWorkoutKcal,
      todayEstimatedBurnKcal,
      todayCalorieTargetKcal,
      maintenanceCalorieTargetKcal,
      dailyProteinTargetG,
      loggedIntakeDays21d,
      weighInDays21d,
      avgDailyIntake21d,
      predictedWeightDeltaKg,
      actualWeightDeltaKg: actualDeltaKg21,
      basis: metabolismBasis,
    },
    fourSignals: {
      waistOk,
      waistLabel,
      liftsOk: liftsHolding,
      liftsLabel,
      powerOk,
      powerLabel,
      feelOk,
      feelLabel,
    },
    coachingHeadline,
    coachingDetail,
    todayEntry: {
      date: asOfDate,
      weightKg: todayWell?.weightKg ?? null,
      waistCm: todayWell?.waistCm ?? null,
      kcalConsumed: todayWell?.kcalConsumed ?? null,
      proteinG: todayWell?.proteinG ?? null,
      carbsG: todayWell?.carbsG ?? null,
      fatG: todayWell?.fatG ?? null,
      fiberG: todayWell?.fiberG ?? null,
      saturatedFatG: todayWell?.saturatedFatG ?? null,
      monounsaturatedFatG: todayWell?.monounsaturatedFatG ?? null,
      polyunsaturatedFatG: todayWell?.polyunsaturatedFatG ?? null,
      transFatG: todayWell?.transFatG ?? null,
      cholesterolMg: todayWell?.cholesterolMg ?? null,
      sodiumMg: todayWell?.sodiumMg ?? null,
      potassiumMg: todayWell?.potassiumMg ?? null,
      magnesiumMg: todayWell?.magnesiumMg ?? null,
      calorieStance: todayWell?.calorieStance ?? null,
      proteinHit: todayWell?.proteinHit ?? null,
      nutritionNotes: todayWell?.nutritionNotes ?? null,
      nutritionSource: todayWell?.nutritionSource ?? null,
    },
    series,
  };
}

export interface ParsedNutritionCsvRow {
  date: string;
  kcalConsumed: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  fiberG: number | null;
  saturatedFatG: number | null;
  monounsaturatedFatG: number | null;
  polyunsaturatedFatG: number | null;
  transFatG: number | null;
  cholesterolMg: number | null;
  sodiumMg: number | null;
  potassiumMg: number | null;
  magnesiumMg: number | null;
  weightKg: number | null;
  source: 'cronometer' | 'macrofactor';
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseIsoDateFlexible(raw: string): string | null {
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) {
    const mm = m[1].padStart(2, '0');
    const dd = m[2].padStart(2, '0');
    return `${m[3]}-${mm}-${dd}`;
  }
  return null;
}

function numOrNull(raw: string | undefined): number | null {
  if (!raw) return null;
  const n = Number(raw.replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : null;
}

/**
 * Parses both Cronometer (`dailysummary.csv`) and MacroFactor daily CSV exports cleanly.
 */
export function parseNutritionCsv(csvText: string): {
  source: 'cronometer' | 'macrofactor';
  rows: ParsedNutritionCsvRow[];
} {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    return { source: 'cronometer', rows: [] };
  }

  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const findCol = (patterns: RegExp[]): number =>
    headers.findIndex((h) => patterns.some((p) => p.test(h)));

  const dateIdx = findCol([/^date$/]);
  const kcalIdx = findCol([/^energy\s*\(kcal\)/, /^calories\s*\(kcal\)/, /^calories$/, /^kcal$/]);
  const protIdx = findCol([/^protein\s*\(g\)/, /^protein$/]);
  const carbIdx = findCol([/^carbs\s*\(g\)/, /^carbohydrates\s*\(g\)/, /^carbs$/]);
  const fatIdx = findCol([/^fat\s*\(g\)/, /^fat$/]);
  const fiberIdx = findCol([/^fiber\s*\(g\)/, /^fiber$/]);
  const satFatIdx = findCol([/^saturated\s*\(g\)/, /^saturated fat\s*\(g\)/]);
  const monoFatIdx = findCol([/^monounsaturated\s*\(g\)/, /^monounsaturated fat\s*\(g\)/]);
  const polyFatIdx = findCol([/^polyunsaturated\s*\(g\)/, /^polyunsaturated fat\s*\(g\)/]);
  const transFatIdx = findCol([/^trans[-\s]*fats?\s*\(g\)/]);
  const cholIdx = findCol([/^cholesterol\s*\(mg\)/]);
  const sodiumIdx = findCol([/^sodium\s*\(mg\)/]);
  const potassiumIdx = findCol([/^potassium\s*\(mg\)/]);
  const magnesiumIdx = findCol([/^magnesium\s*\(mg\)/]);
  const weightLbIdx = findCol([/weight\s*\(lb/i, /scale weight\s*\(lb/i]);
  const weightKgIdx = findCol([/weight\s*\(kg/i, /scale weight\s*\(kg/i]);

  const isMacroFactor =
    headers.some((h) => h.includes('expenditure') || h.includes('trend weight') || h.startsWith('calories (')) &&
    !headers.some((h) => h.startsWith('energy (kcal)'));
  const source: 'cronometer' | 'macrofactor' = isMacroFactor ? 'macrofactor' : 'cronometer';

  if (dateIdx < 0) return { source, rows: [] };

  const rows: ParsedNutritionCsvRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    const date = parseIsoDateFlexible(cols[dateIdx] ?? '');
    if (!date) continue;

    const kcal = kcalIdx >= 0 ? numOrNull(cols[kcalIdx]) : null;
    const prot = protIdx >= 0 ? numOrNull(cols[protIdx]) : null;
    const carbs = carbIdx >= 0 ? numOrNull(cols[carbIdx]) : null;
    const fat = fatIdx >= 0 ? numOrNull(cols[fatIdx]) : null;
    const fiber = fiberIdx >= 0 ? numOrNull(cols[fiberIdx]) : null;
    const satFat = satFatIdx >= 0 ? numOrNull(cols[satFatIdx]) : null;
    const monoFat = monoFatIdx >= 0 ? numOrNull(cols[monoFatIdx]) : null;
    const polyFat = polyFatIdx >= 0 ? numOrNull(cols[polyFatIdx]) : null;
    const transFat = transFatIdx >= 0 ? numOrNull(cols[transFatIdx]) : null;
    const chol = cholIdx >= 0 ? numOrNull(cols[cholIdx]) : null;
    const sodium = sodiumIdx >= 0 ? numOrNull(cols[sodiumIdx]) : null;
    const potassium = potassiumIdx >= 0 ? numOrNull(cols[potassiumIdx]) : null;
    const magnesium = magnesiumIdx >= 0 ? numOrNull(cols[magnesiumIdx]) : null;
    let weightKg: number | null = null;
    if (weightKgIdx >= 0) {
      weightKg = numOrNull(cols[weightKgIdx]);
    } else if (weightLbIdx >= 0) {
      const lb = numOrNull(cols[weightLbIdx]);
      if (lb != null && lb > 60) weightKg = round(lbToKg(lb), 2);
    }

    // Skip completely blank or 0-kcal unlogged days unless weight is present
    if ((kcal == null || kcal <= 0) && (prot == null || prot <= 0) && weightKg == null) {
      continue;
    }

    rows.push({
      date,
      kcalConsumed: kcal != null && kcal > 0 ? Math.round(kcal) : null,
      proteinG: prot != null && prot > 0 ? round(prot, 1) : null,
      carbsG: carbs != null && carbs >= 0 ? round(carbs, 1) : null,
      fatG: fat != null && fat >= 0 ? round(fat, 1) : null,
      fiberG: fiber != null && fiber >= 0 ? round(fiber, 1) : null,
      saturatedFatG: satFat != null && satFat >= 0 ? round(satFat, 1) : null,
      monounsaturatedFatG: monoFat != null && monoFat >= 0 ? round(monoFat, 1) : null,
      polyunsaturatedFatG: polyFat != null && polyFat >= 0 ? round(polyFat, 1) : null,
      transFatG: transFat != null && transFat >= 0 ? round(transFat, 1) : null,
      cholesterolMg: chol != null && chol >= 0 ? Math.round(chol) : null,
      sodiumMg: sodium != null && sodium >= 0 ? Math.round(sodium) : null,
      potassiumMg: potassium != null && potassium >= 0 ? Math.round(potassium) : null,
      magnesiumMg: magnesium != null && magnesium >= 0 ? Math.round(magnesium) : null,
      weightKg,
      source,
    });
  }

  return { source, rows };
}
