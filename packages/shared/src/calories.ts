import { ageFromBirthYear } from './benchmarks.js';
import type { ProfileSnapshot, RiderSex, WorkoutSummary } from './types.js';

export type CalorieEstimateSource =
  | 'power_kj'
  | 'strength_hr_lifts'
  | 'strength_lifts'
  | 'hr_keytel'
  | 'device'
  | 'none';

export interface WorkoutCalorieEstimate {
  kcal: number | null;
  kcalPerHour: number | null;
  source: CalorieEstimateSource;
  sourceLabel: string;
  fatPct: number | null;
  carbPct: number | null;
  /** Raw calories recorded by the watch / .fit file (e.g., Suunto) for comparison */
  deviceCalories: number | null;
  formulaText: string;
}

/**
 * Keytel et al. (2005) heart-rate energy expenditure formula (kcal/min).
 * Validated for aerobic exercise using age, sex, body mass, and average HR.
 */
function keytelKcal(params: {
  avgHr: number;
  weightKg: number;
  age: number;
  sex: RiderSex | null;
  durationMin: number;
}): number {
  const { avgHr, weightKg, age, sex, durationMin } = params;
  // Default to male formula when sex is unspecified (or average if 'other')
  const maleKcalMin =
    (-55.0969 + 0.6309 * avgHr + 0.1988 * weightKg + 0.2017 * age) / 4.184;
  const femaleKcalMin =
    (-20.4022 + 0.4472 * avgHr - 0.1263 * weightKg + 0.074 * age) / 4.184;

  const kcalPerMin =
    sex === 'female'
      ? femaleKcalMin
      : sex === 'other'
        ? (maleKcalMin + femaleKcalMin) / 2
        : maleKcalMin;

  return Math.max(0, kcalPerMin * durationMin);
}

/**
 * Estimates cycling substrate oxidation (% Fat vs % Carb) from Intensity Factor (IF).
 * Grounded in Romijn et al. / San Millan crossover curves:
 * - Z1/Easy (IF <= 0.60): ~65% fat / 35% carb
 * - Z2 Endurance (IF ~0.70): ~55% fat / 45% carb
 * - Z3 Tempo (IF ~0.82): ~35% fat / 65% carb
 * - Z4 Threshold (IF ~0.95): ~15% fat / 85% carb
 * - Z5+ (IF >= 1.05): ~8% fat / 92% carb
 */
function estimateCyclingFatCarbPct(intensityFactor: number | null): {
  fatPct: number | null;
  carbPct: number | null;
} {
  if (intensityFactor == null || !Number.isFinite(intensityFactor) || intensityFactor <= 0) {
    return { fatPct: null, carbPct: null };
  }
  // Smooth piecewise linear interpolation across IF
  const clamped = Math.max(0.45, Math.min(1.15, intensityFactor));
  let fat: number;
  if (clamped <= 0.6) {
    fat = 65;
  } else if (clamped <= 0.72) {
    fat = 65 - ((clamped - 0.6) / 0.12) * 12; // 65% -> 53%
  } else if (clamped <= 0.85) {
    fat = 53 - ((clamped - 0.72) / 0.13) * 23; // 53% -> 30%
  } else if (clamped <= 1.0) {
    fat = 30 - ((clamped - 0.85) / 0.15) * 18; // 30% -> 12%
  } else {
    fat = Math.max(8, 12 - ((clamped - 1.0) / 0.15) * 4);
  }
  const fatPct = Math.round(fat);
  return { fatPct, carbPct: 100 - fatPct };
}

/**
 * Computes transparent, weight-management-honest active energy expenditure (kcal)
 * across Cycling, Strength, and Hiking:
 * - Cycling w/ power: 1 kJ ≈ 1 kcal (23.9% gross efficiency, ±5–10% gold standard)
 * - Strength: conservative blend of resistance-damped Keytel HR (×0.82) +
 *   ACSM METs scaled by logged sets & RPE (avoids 20–40% watch over-counting)
 * - Hikes / HR-only cardio: Keytel (2005) HR formula, falling back to device kcal
 */
export function estimateWorkoutCalories(
  workout: Pick<
    WorkoutSummary,
    | 'workoutType'
    | 'durationSec'
    | 'workKj'
    | 'calories'
    | 'avgHr'
    | 'intensityFactor'
    | 'weightUsedKg'
    | 'rpe'
    | 'strengthExercises'
  >,
  profile?: Pick<ProfileSnapshot, 'birthYear' | 'sex' | 'weightKg'> | null
): WorkoutCalorieEstimate {
  const durationHours = workout.durationSec > 0 ? workout.durationSec / 3600 : 0;
  const durationMin = workout.durationSec > 0 ? workout.durationSec / 60 : 0;
  const weightKg = workout.weightUsedKg > 0 ? workout.weightUsedKg : (profile?.weightKg ?? 75);
  const age = ageFromBirthYear(profile?.birthYear) ?? 45;
  const sex = profile?.sex ?? null;
  const deviceCalories =
    workout.calories != null && workout.calories > 0 ? Math.round(workout.calories) : null;

  // 1) Cycling with power meter: 1 kJ ≈ 1 kcal
  if (
    workout.workoutType !== 'strength' &&
    workout.workoutType !== 'hike' &&
    workout.workKj != null &&
    workout.workKj > 0
  ) {
    const kcal = Math.round(workout.workKj);
    const kcalPerHour = durationHours > 0 ? Math.round(kcal / durationHours) : null;
    const { fatPct, carbPct } = estimateCyclingFatCarbPct(workout.intensityFactor);
    return {
      kcal,
      kcalPerHour,
      source: 'power_kj',
      sourceLabel: 'Power 1:1',
      fatPct,
      carbPct,
      deviceCalories,
      formulaText: `${Math.round(workout.workKj)} kJ mechanical work ÷ (4.184 × 23.9% efficiency) ≈ ${kcal} kcal${
        kcalPerHour ? ` (${kcalPerHour} kcal/hr)` : ''
      }`,
    };
  }

  // 2) Strength training: conservative resistance-damped Keytel HR + ACSM METs from lifts/RPE
  if (workout.workoutType === 'strength' && durationMin > 0) {
    const totalSets = (workout.strengthExercises ?? []).reduce(
      (s, ex) => s + (ex.setDetails?.length ?? ex.sets ?? 0),
      0
    );
    const rpeBonus = workout.rpe != null && workout.rpe >= 7 ? 0.35 : 0;
    const setBonus = Math.min(1.2, (totalSets / 10) * 0.35);
    const met = Math.min(5.5, 3.5 + setBonus + rpeBonus);
    const metKcal = (met * 3.5 * weightKg) / 200 * durationMin;

    if (workout.avgHr != null && workout.avgHr >= 70) {
      const rawKeytel = keytelKcal({
        avgHr: workout.avgHr,
        weightKg,
        age,
        sex,
        durationMin,
      });
      // Resistance training elevates HR slightly higher per unit VO2 than steady cardio -> 0.82 damping
      const dampedKeytel = rawKeytel * 0.82;
      const blended = Math.round(0.55 * dampedKeytel + 0.45 * metKcal);
      const kcalPerHour = durationHours > 0 ? Math.round(blended / durationHours) : null;
      return {
        kcal: blended,
        kcalPerHour,
        source: 'strength_hr_lifts',
        sourceLabel: 'HR + Lifts',
        fatPct: null,
        carbPct: null,
        deviceCalories,
        formulaText: `55% × Keytel HR (${Math.round(rawKeytel)} × 0.82 resistance factor) + 45% × ACSM ${met.toFixed(1)} METs (${Math.round(metKcal)} kcal) = ${blended} kcal${
          deviceCalories != null ? ` (watch reported ${deviceCalories} kcal)` : ''
        }`,
      };
    }

    const kcal = Math.round(metKcal);
    const kcalPerHour = durationHours > 0 ? Math.round(kcal / durationHours) : null;
    return {
      kcal,
      kcalPerHour,
      source: 'strength_lifts',
      sourceLabel: 'Lifts Est.',
      fatPct: null,
      carbPct: null,
      deviceCalories,
      formulaText: `ACSM resistance training ${met.toFixed(1)} METs × ${weightKg.toFixed(1)} kg × ${Math.round(durationMin)}m = ${kcal} kcal${
        deviceCalories != null ? ` (watch reported ${deviceCalories} kcal)` : ''
      }`,
    };
  }

  // 3) Hikes & HR-only cardio: Keytel (2005) HR equation
  if (workout.avgHr != null && workout.avgHr >= 70 && durationMin > 0) {
    const kcal = Math.round(
      keytelKcal({
        avgHr: workout.avgHr,
        weightKg,
        age,
        sex,
        durationMin,
      })
    );
    const kcalPerHour = durationHours > 0 ? Math.round(kcal / durationHours) : null;
    return {
      kcal,
      kcalPerHour,
      source: 'hr_keytel',
      sourceLabel: 'HR Est.',
      fatPct: null,
      carbPct: null,
      deviceCalories,
      formulaText: `Keytel (2005) HR equation (${Math.round(workout.avgHr)} bpm, ${weightKg.toFixed(1)} kg, age ${age}, ${Math.round(durationMin)}m) = ${kcal} kcal${
        deviceCalories != null ? ` (watch reported ${deviceCalories} kcal)` : ''
      }`,
    };
  }

  // 4) Device fallback
  if (deviceCalories != null) {
    const kcalPerHour = durationHours > 0 ? Math.round(deviceCalories / durationHours) : null;
    return {
      kcal: deviceCalories,
      kcalPerHour,
      source: 'device',
      sourceLabel: 'Device',
      fatPct: null,
      carbPct: null,
      deviceCalories,
      formulaText: `Device-reported active energy: ${deviceCalories} kcal`,
    };
  }

  return {
    kcal: null,
    kcalPerHour: null,
    source: 'none',
    sourceLabel: '—',
    fatPct: null,
    carbPct: null,
    deviceCalories: null,
    formulaText: 'No power, heart rate, or device calorie data recorded.',
  };
}
