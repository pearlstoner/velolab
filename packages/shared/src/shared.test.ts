import { describe, expect, it } from 'vitest';
import {
  DEFAULT_HR_ZONES,
  DEFAULT_POWER_ZONES,
  METRIC_EXPLAINERS,
  ageFromBirthYear,
  computeZoneRanges,
  convertDistance,
  convertElevation,
  convertSpeed,
  convertTemperature,
  convertWeight,
  estimateVo2Max,
  estimateWorkoutCalories,
  evaluateFullPowerProfile,
  evaluateVo2Max,
  findBenchmarkBand,
  formatDistance,
  formatDuration,
  formatElevation,
  formatSpeed,
  formatWeight,
  getAgeBracket,
  getHrZone,
  getPowerZone,
  lbToKg,
} from './index.js';

describe('Unit conversions', () => {
  it('converts distance between metric and imperial accurately', () => {
    expect(convertDistance(10000, 'metric')).toBeCloseTo(10, 4);
    expect(convertDistance(16093.44, 'imperial')).toBeCloseTo(10, 4);
    expect(formatDistance(42195, 'metric')).toBe('42.2 km');
    expect(formatDistance(16093.44, 'imperial')).toBe('10.0 mi');
  });

  it('converts speed, elevation, weight, and temperature', () => {
    expect(convertSpeed(10, 'metric')).toBeCloseTo(36, 2);
    expect(convertSpeed(10, 'imperial')).toBeCloseTo(22.369, 2);
    expect(formatSpeed(10, 'metric')).toBe('36.0 km/h');
    expect(formatSpeed(10, 'imperial')).toBe('22.4 mph');

    expect(convertElevation(1000, 'imperial')).toBeCloseTo(3280.84, 1);
    expect(formatElevation(1000, 'metric')).toBe('1,000 m');
    expect(formatElevation(1000, 'imperial')).toBe('3,281 ft');

    expect(convertWeight(75, 'imperial')).toBeCloseTo(165.347, 2);
    expect(lbToKg(165.3467)).toBeCloseTo(75, 2);
    expect(formatWeight(75, 'metric')).toBe('75.0 kg');

    expect(convertTemperature(37, 'imperial')).toBeCloseTo(98.6, 1);
    expect(formatDuration(3665)).toBe('1h 01m');
    expect(formatDuration(125)).toBe('2m 05s');
  });
});

describe('Power & HR zones', () => {
  it('resolves Coggan 7-zone power buckets correctly', () => {
    expect(getPowerZone(100, 250).zone).toBe(1);
    expect(getPowerZone(160, 250).zone).toBe(2);
    expect(getPowerZone(200, 250).zone).toBe(3);
    expect(getPowerZone(250, 250).zone).toBe(4);
    expect(getPowerZone(280, 250).zone).toBe(5);
    expect(getPowerZone(340, 250).zone).toBe(6);
    expect(getPowerZone(450, 250).zone).toBe(7);
  });

  it('resolves Friel 5-zone HR buckets and ranges', () => {
    expect(getHrZone(120, 170).zone).toBe(1);
    expect(getHrZone(145, 170).zone).toBe(2);
    expect(getHrZone(155, 170).zone).toBe(3);
    expect(getHrZone(165, 170).zone).toBe(4);
    expect(getHrZone(175, 170).zone).toBe(5);

    const powerRanges = computeZoneRanges(300, DEFAULT_POWER_ZONES);
    expect(powerRanges[3].minVal).toBe(270);
    expect(powerRanges[3].maxVal).toBe(315);
    expect(computeZoneRanges(170, DEFAULT_HR_ZONES)).toHaveLength(5);
  });
});

describe('Metric explainers', () => {
  it('generates live formulas populated with ride values and respects units', () => {
    const tssFormula = METRIC_EXPLAINERS.tss.buildLiveFormula(
      {
        value: 81,
        durationSec: 3600,
        normalizedPower: 225,
        intensityFactor: 0.9,
        ftpWatts: 250,
        tss: 81,
        tssSource: 'power',
      },
      'metric'
    );
    expect(tssFormula).toContain('3600s');
    expect(tssFormula).toContain('225W');
    expect(tssFormula).toContain('81.0 TSS');

    const wkgImperial = METRIC_EXPLAINERS.w_per_kg.buildLiveFormula(
      { value: 3.33, normalizedPower: 250, weightKg: 75 },
      'imperial'
    );
    expect(wkgImperial).toContain('lb');
    expect(wkgImperial).toContain('3.33 W/kg');

    const band = findBenchmarkBand('aerobic_decoupling', 3.2);
    expect(band?.label).toContain('Coupled');
  });

  it('provides Masters 65–69 age-graded power benchmarks and age-aware coaching takeaways', () => {
    expect(ageFromBirthYear(1958, 2026)).toBe(68);
    expect(getAgeBracket(68).id).toBe('65-69');

    const report = evaluateFullPowerProfile(
      [
        { durationSec: 5, label: '5s', watts: 680, wPerKg: 9.07, startSec: 0 },
        { durationSec: 60, label: '1m', watts: 320, wPerKg: 4.27, startSec: 0 },
        { durationSec: 300, label: '5m', watts: 215, wPerKg: 2.87, startSec: 0 },
        { durationSec: 1200, label: '20m', watts: 185, wPerKg: 2.47, startSec: 0 },
      ],
      175,
      75,
      68,
      'male'
    );

    expect(report.bracket.label).toBe('Masters 65–69');
    const ftpEntry = report.entries.find((e) => e.key === 'ftp')!;
    expect(ftpEntry.wPerKg).toBeCloseTo(2.33, 2);
    expect(ftpEntry.tier?.id).toBe('good');
    expect(report.ageGradedFtpEquivalentWPerKg).toBeGreaterThan(3.0);

    const tssCoaching = METRIC_EXPLAINERS.tss.getCoachingTakeaway(140, {
      value: 140,
      age: 68,
      sex: 'male',
    });
    expect(tssCoaching).toContain('Masters 65–69');

    const vo2 = estimateVo2Max({ best5mWatts: 215, weightKg: 83.5 });
    expect(vo2?.source).toBe('5m_power');
    expect(vo2?.value).toBeCloseTo(34.8, 1);

    const rating = evaluateVo2Max(vo2!.value, 68, 'male');
    expect(rating?.tierLabel).toBe('Excellent');
    expect(rating?.ageGroupLabel).toBe('Age 60–69');
  });

  it('estimates honest cross-sport active calories (1:1 power kJ, conservative strength HR+lifts, hike Keytel)', () => {
    const profile = { birthYear: 1958, sex: 'male' as const, weightKg: 83.5 };

    // Cycling with power: 1 kJ ≈ 1 kcal + higher fat % in Zone 2
    const z2Ride = estimateWorkoutCalories(
      {
        workoutType: 'endurance',
        durationSec: 3600,
        workKj: 420,
        calories: 510,
        avgHr: 128,
        intensityFactor: 0.70,
        weightUsedKg: 83.5,
        rpe: 4,
        strengthExercises: [],
      },
      profile
    );
    expect(z2Ride.source).toBe('power_kj');
    expect(z2Ride.kcal).toBe(420);
    expect(z2Ride.kcalPerHour).toBe(420);
    expect(z2Ride.fatPct).toBeGreaterThanOrEqual(50);

    // Strength: conservative blend vs inflated watch calorie claim
    const gym = estimateWorkoutCalories(
      {
        workoutType: 'strength',
        durationSec: 2700, // 45 min
        workKj: null,
        calories: 440, // typical inflated watch claim
        avgHr: 112,
        intensityFactor: null,
        weightUsedKg: 83.5,
        rpe: 6,
        strengthExercises: [
          { name: 'Squat', muscleGroup: 'legs', sets: 3, reps: 10, weightKg: 40 },
          { name: 'Bench', muscleGroup: 'upper', sets: 3, reps: 10, weightKg: 45 },
        ],
      },
      profile
    );
    expect(gym.source).toBe('strength_hr_lifts');
    expect(gym.kcal).not.toBeNull();
    expect(gym.kcal!).toBeGreaterThan(150);
    expect(gym.kcal!).toBeLessThan(350);
    expect(gym.deviceCalories).toBe(440);
  });
});
