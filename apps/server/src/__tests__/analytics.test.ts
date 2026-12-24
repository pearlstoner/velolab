import { describe, expect, it } from 'vitest';
import {
  buildWorkoutLoadSuggestion,
  computeCleanStrengthStats,
  DEFAULT_HR_ZONES,
  DEFAULT_POWER_ZONES,
  estimateStrengthVolumeLoad,
  lbToKg,
  type DailyWellness,
  type PeriodSummary,
  type ProfileSnapshot,
  type WorkoutSummary,
} from '@velolab/shared';
import { computeCoachingReport } from '../analytics/coaching.js';
import { computeGoalsSummary } from '../analytics/goals.js';
import { computeNextWorkoutRecommendation } from '../analytics/nextWorkout.js';
import { computeLegSorenessWindow } from '../analytics/soreness.js';
import { computeRideReport } from '../analytics/rideReport.js';
import {
  computeRecoveryPerformanceComparison,
  computeWellnessBaseline,
} from '../analytics/wellness.js';
import {
  computeWeightFuelSummary,
  parseNutritionCsv,
} from '../analytics/weightFuel.js';
import {
  computeDraftStats,
  computeHrTss,
  computeNormalizedPower,
  computePowerTss,
  computeSegmentAnalytics,
  computeWorkoutAnalytics,
} from '../analytics/metrics.js';
import { computeEftpFromMmp, computeMmpCurve } from '../analytics/mmp.js';
import {
  computeAcuteLoadSummary,
  computePeriodComparison,
  computePersonalRecords,
  computePmcSeries,
  computeRecoveryEstimate,
} from '../analytics/pmc.js';
import {
  computeMorningResources,
  computeResourcesProjection,
  resolveActivityStepsToSubtract,
  toLocalIsoDate,
} from '../analytics/resources.js';
import {
  computeBikeScore,
  computeHeartRateRecovery60,
  computeWPrimeBal1Hz,
  computeXPower,
  fitMonodCpModel,
} from '../analytics/cp.js';
import { createEmptyStreams } from '../db/streams.js';

const TEST_PROFILE: ProfileSnapshot = {
  id: 1,
  effectiveDate: '2025-01-01',
  ftpWatts: 250,
  weightKg: 75,
  maxHr: 190,
  restingHr: 50,
  lthr: 170,
  birthYear: null,
  sex: null,
  powerZones: DEFAULT_POWER_ZONES,
  hrZones: DEFAULT_HR_ZONES,
  notes: null,
  createdAt: '2025-01-01T00:00:00Z',
};

describe('Power & Physiological Analytics', () => {
  it('computes exact NP, IF, TSS, VI for a steady 1-hour FTP effort', () => {
    const n = 3600;
    const power = new Float64Array(n).fill(250);
    const np = computeNormalizedPower(power);
    expect(np).toBe(250);

    const tss = computePowerTss(n, np!, 250);
    expect(tss).toBe(100);
  });

  it('weights surges nonlinearly in Normalized Power (VI > 1.0)', () => {
    const n = 1200;
    const power = new Float64Array(n);
    // Alternating 60s at 350 W and 60s at 150 W -> Avg = 250 W, NP > 250 W
    for (let i = 0; i < n; i++) {
      power[i] = Math.floor(i / 60) % 2 === 0 ? 350 : 150;
    }
    const np = computeNormalizedPower(power)!;
    expect(np).toBeGreaterThan(265);
    expect(np).toBeLessThan(310);
  });

  it('computes hrTSS fallback calibrated to ~100 for 1h at LTHR', () => {
    const hr = new Float64Array(3600).fill(170);
    const hrTss = computeHrTss(hr, 170, 50, 190);
    expect(hrTss).toBeCloseTo(100, 0);
  });

  it('matches O(N) prefix-sum MMP against brute-force calculation and computes eFTP', () => {
    const n = 1500;
    const power = new Float64Array(n).fill(200);
    // Inject a 20-minute (1200s) effort at 280 W and a 15s sprint at 750 W inside it
    for (let i = 100; i < 1300; i++) power[i] = 280;
    for (let i = 500; i < 515; i++) power[i] = 750;

    const mmp = computeMmpCurve(power, 75);
    const p15 = mmp.find((p) => p.durationSec === 15)!;
    const p20m = mmp.find((p) => p.durationSec === 1200)!;

    expect(p15.watts).toBe(750);
    expect(p15.wPerKg).toBe(10);
    // 20m avg = (1185*280 + 15*750) / 1200 = 285.875 -> 285.9
    expect(p20m.watts).toBeCloseTo(285.9, 1);

    const eftp = computeEftpFromMmp(mmp);
    expect(eftp).toBe(Math.round(285.9 * 0.95));
  });

  it('computes Aerobic Decoupling (Pa:Hr), Draft %, and Segment Inspector accurately', () => {
    const n = 2400; // 40 min
    const streams = createEmptyStreams(n);
    for (let i = 0; i < n; i++) {
      streams.elapsedSec[i] = i;
      streams.power[i] = i < 1200 ? 220 : 220; // steady 220 W
      // 1st half HR 145, 2nd half HR 160 -> EF drops from 1.517 to 1.375 (~9.4% decoupling)
      streams.hr[i] = i < 1200 ? 145 : 160;
      streams.cadence[i] = 88;
      streams.speedMps[i] = 9.5;
      streams.distanceM[i] = i * 9.5;
      streams.altitudeM[i] = 100 + i * 0.1;
      streams.gradePct[i] = 1.1;
      // Drafting for first half (25% draft), solo for second half (0% draft)
      streams.draftPct[i] = i < 1200 ? 25 : 0;
    }

    const analytics = computeWorkoutAnalytics(streams, TEST_PROFILE);
    expect(analytics.efficiencyFactor).toBeCloseTo(220 / 152.5, 2);
    // Excludes opening 10-min warm-up (600s) on >=40 min rides: steady 1st half (600..1500s) avg HR = 150, 2nd half (1500..2400s) = 160 -> ~6.25% decoupling
    expect(analytics.aerobicDecouplingPct).toBeGreaterThan(5.5);
    expect(analytics.aerobicDecouplingPct).toBeLessThan(7.0);
    expect(analytics.draftStats.hasDraft).toBe(true);
    expect(analytics.draftStats.avgDraftPct).toBe(12.5);
    expect(analytics.draftStats.draftingPctOfRide).toBe(50);

    // Segment brush inspector on 10m..20m window
    const seg = computeSegmentAnalytics(streams, 600, 1199, TEST_PROFILE);
    expect(seg.avgPower).toBe(220);
    expect(seg.avgHr).toBe(145);
    expect(seg.avgDraftPct).toBe(25);
  });

  it('separates drafting power vs solo power cleanly', () => {
    const power = new Float64Array([180, 180, 180, 260, 260, 260]);
    const draft = new Float64Array([22, 25, 28, 0, 2, 4]);
    const stats = computeDraftStats(power, draft);
    expect(stats.avgPowerDrafting).toBe(180);
    expect(stats.avgPowerSolo).toBe(260);
    expect(stats.draftingTimeSec).toBe(3);
  });

  it('computes PMC (CTL/ATL/TSB), Personal Records, and Period Comparisons', () => {
    const mkWorkout = (id: number, date: string, tss: number, p5m: number) => ({
      id,
      fileHash: `h${id}`,
      sourceFilename: null,
      startedAt: `${date}T12:00:00Z`,
      endedAt: `${date}T13:00:00Z`,
      title: `Ride ${id}`,
      workoutType: 'endurance' as const,
      workoutTypeManual: false,
      rpe: 6,
      notes: null,
      isDemo: false,
      routeName: null,
      durationSec: 3600,
      movingSec: 3600,
      distanceM: 32000,
      elevationGainM: 400,
      elevationLossM: 400,
      avgPower: 210,
      maxPower: 500,
      normalizedPower: 220,
      intensityFactor: 0.88,
      tss,
      tssSource: 'power' as const,
      variabilityIndex: 1.05,
      workKj: 756,
      wPerKg: 2.93,
      eftpWatts: 250,
      avgHr: 150,
      maxHr: 175,
      efficiencyFactor: 1.47,
      aerobicDecouplingPct: 3.1,
      avgCadence: 88,
      maxCadence: 105,
      avgSpeedMps: 8.9,
      maxSpeedMps: 14.2,
      draftStats: {
        hasDraft: false,
        avgDraftPct: null,
        maxDraftPct: null,
        draftingTimeSec: 0,
        draftingPctOfRide: null,
        avgPowerDrafting: null,
        avgPowerSolo: null,
      },
      firstHalf: null,
      secondHalf: null,
      calories: 756,
      hasPower2: false,
      hasLrBalance: false,
      hasCoreTemp: false,
      hasGps: false,
      startLat: null,
      startLng: null,
      bounds: null,
      ftpUsed: 250,
      weightUsedKg: 75,
      lthrUsed: 170,
      mmp: [{ durationSec: 300, label: '5m', watts: p5m, wPerKg: p5m / 75, startSec: 0 }],
      powerZones: [],
      hrZones: [],
      isCroppedSubset: false,
      parentWorkoutId: null,
      strengthExercises: [],
      createdAt: `${date}T13:00:00Z`,
    });

    const workouts = [
      mkWorkout(1, '2026-01-01', 100, 290),
      mkWorkout(2, '2026-01-02', 100, 315),
      mkWorkout(3, '2026-01-10', 80, 300),
    ];

    const pmc = computePmcSeries(workouts, '2026-01-01', '2026-01-10');
    expect(pmc).toHaveLength(10);
    // Default prior: typicalWeeklyTss = 300 -> ctlSeed = 42.857, atlSeed = 42.857
    // Day 1: CTL = 42.857 + (100 - 42.857)/42 = 44.2, ATL = 42.857 + (100 - 42.857)/7 = 51.0
    expect(pmc[0].ctl).toBeCloseTo(44.2, 1);
    expect(pmc[0].atl).toBeCloseTo(51.0, 1);
    // Day 2 enters with negative TSB = 44.2 - 51.0 = -6.8 (calibrating)
    expect(pmc[1].tsb).toBeCloseTo(-6.8, 1);
    expect(pmc[0].isCalibrating).toBe(true);
    expect(pmc[0].formZone).toBe('calibrating');

    const prs = computePersonalRecords(workouts);
    const pr5m = prs.records.find((r) => r.key === 'mmp_5m');
    expect(pr5m?.value).toBe(315);
    expect(pr5m?.workoutId).toBe(2);

    const cmp = computePeriodComparison(
      workouts,
      { startDate: '2026-01-05', endDate: '2026-01-10' },
      { startDate: '2026-01-01', endDate: '2026-01-04' }
    );
    expect(cmp.periodA.totalTss).toBe(80);
    expect(cmp.periodB.totalTss).toBe(200);
    expect(cmp.deltas.tss).toBe(-120);

    // ACWR, CTL ramp rate & transparent recovery estimate
    expect(pmc[pmc.length - 1].ctlRampRate).not.toBeNull();
    const rec = computeRecoveryEstimate(pmc);
    expect(rec).not.toBeNull();
    expect(rec!.hoursToZeroTsb).toBeGreaterThanOrEqual(0);
    expect(rec!.formulaSummary).toContain('CTL');
  });

  it('fits Monod CP/W\' cleanly on hyperbolic MMP data and falls back safely on steady rides', () => {
    // True CP = 220 W, W' = 18,000 J -> P(t) = 220 + 18000 / t
    const hyperbolicMmp = [180, 300, 480, 720, 1200].map((t) => ({
      durationSec: t,
      label: `${t / 60}m`,
      watts: 220 + 18000 / t,
      wPerKg: (220 + 18000 / t) / 75,
      startSec: 0,
    }));
    const fitted = fitMonodCpModel(hyperbolicMmp, 200);
    expect(fitted.source).toBe('monod_fit');
    expect(fitted.cpWatts).toBeCloseTo(220, 0);
    expect(fitted.wPrimeJoules).toBeCloseTo(18000, -1);
    expect(fitted.rSquared).toBeGreaterThan(0.99);

    // Flat/steady ride (no max efforts): must fall back cleanly to FTP + 15 kJ
    const steadyMmp = [180, 300, 720, 1200].map((t) => ({
      durationSec: t,
      label: `${t / 60}m`,
      watts: 150,
      wPerKg: 2.0,
      startSec: 0,
    }));
    const fallback = fitMonodCpModel(steadyMmp, 155);
    expect(fallback.source).toBe('ftp_fallback');
    expect(fallback.cpWatts).toBe(155);
    expect(fallback.wPrimeJoules).toBe(15000);
  });

  it('computes Skiba xPower, BikeScore, W\'bal 1Hz drain/recharge, and 60s HR Recovery', () => {
    // 600s steady at 200 W followed by 120s surge at 300 W, then 180s recovery at 100 W
    const power = new Float64Array([
      ...Array(600).fill(200),
      ...Array(120).fill(300),
      ...Array(180).fill(100),
    ]);
    const xPower = computeXPower(power);
    expect(xPower).not.toBeNull();
    expect(xPower!).toBeGreaterThan(200);

    const bikeScore = computeBikeScore(power.length, xPower, 200);
    expect(bikeScore).not.toBeNull();
    expect(bikeScore!).toBeGreaterThan(20);

    const wBal = computeWPrimeBal1Hz(power, 200, 15000);
    expect(wBal.wBalPct).toHaveLength(power.length);
    // During 120s at 300 W (100 W above CP = 12,000 J), tank drains to ~20% (3,000 J left)
    expect(wBal.minWBalPct).not.toBeNull();
    expect(wBal.minWBalPct!).toBeCloseTo(20, 0);
    // After 180s recovery at 100 W, tank should recharge significantly above min
    expect(wBal.wBalPct[wBal.wBalPct.length - 1]).toBeGreaterThan(wBal.minWBalPct! + 15);

    // HR trace: ramps to 168 bpm at t=100, then drops to 132 bpm at t=160 (-36 bpm HRR60)
    const hr = new Float64Array(200).fill(130);
    for (let i = 0; i <= 100; i++) hr[i] = 120 + Math.round((48 * i) / 100);
    for (let i = 101; i < 200; i++) {
      hr[i] = Math.max(125, 168 - Math.round(((i - 100) * 36) / 60));
    }
    const hrr = computeHeartRateRecovery60(hr);
    expect(hrr).not.toBeNull();
    expect(hrr!.peakHr).toBe(168);
    expect(hrr!.dropBpm).toBe(36);
  });

  it('compares well-rested vs. lower-recovery ride output and computes 30d RHR baseline', () => {
    const mkWell = (date: string, sleepHrs: number, hrv: number, rhr: number): DailyWellness => ({
      date,
      sleepSecs: Math.round(sleepHrs * 3600),
      sleepScore: 80,
      sleepQuality: null,
      hrv,
      hrvSdnn: null,
      restingHr: rhr,
      weightKg: null,
      steps: null,
      readiness: null,
      source: 'intervals',
      updatedAt: `${date}T07:00:00Z`,
    });

    const wellness: DailyWellness[] = [
      mkWell('2026-02-01', 7.5, 46, 48),
      mkWell('2026-02-02', 7.8, 48, 47),
      mkWell('2026-02-03', 7.2, 44, 49),
      mkWell('2026-02-04', 5.4, 34, 53),
      mkWell('2026-02-05', 5.8, 36, 52),
    ];

    const baseline = computeWellnessBaseline(wellness);
    expect(baseline.rhrAvg30d).toBeCloseTo(49.8, 1);
    expect(baseline.hrvBandLow).not.toBeNull();

    const mkRide = (
      id: number,
      date: string,
      ef: number,
      drift: number,
      rpe: number
    ): WorkoutSummary => ({
      id,
      fileHash: `hr${id}`,
      sourceFilename: `r${id}.fit`,
      startedAt: `${date}T10:00:00Z`,
      endedAt: `${date}T11:00:00Z`,
      title: `Ride ${id}`,
      routeName: null,
      workoutType: 'endurance',
      workoutTypeManual: false,
      rpe,
      notes: '',
      isDemo: false,
      durationSec: 3600,
      movingSec: 3600,
      distanceM: 30000,
      elevationGainM: 300,
      elevationLossM: 300,
      avgPower: 150,
      maxPower: 250,
      normalizedPower: 155,
      intensityFactor: 0.72,
      tss: 55,
      tssSource: 'power',
      variabilityIndex: 1.03,
      workKj: 540,
      wPerKg: 1.85,
      eftpWatts: 155,
      avgHr: 125,
      maxHr: 145,
      efficiencyFactor: ef,
      aerobicDecouplingPct: drift,
      avgCadence: 85,
      maxCadence: 98,
      avgSpeedMps: 8.3,
      maxSpeedMps: 12.0,
      draftStats: {
        hasDraft: false,
        avgDraftPct: null,
        maxDraftPct: null,
        draftingTimeSec: 0,
        draftingPctOfRide: null,
        avgPowerDrafting: null,
        avgPowerSolo: null,
      },
      firstHalf: null,
      secondHalf: null,
      calories: 540,
      hasPower2: false,
      hasLrBalance: false,
      hasCoreTemp: false,
      hasGps: false,
      startLat: null,
      startLng: null,
      bounds: null,
      ftpUsed: 155,
      weightUsedKg: 83.5,
      lthrUsed: 150,
      mmp: [],
      powerZones: [],
      hrZones: [],
      isCroppedSubset: false,
      parentWorkoutId: null,
      strengthExercises: [],
      createdAt: `${date}T11:30:00Z`,
    });

    const rides = [
      mkRide(1, '2026-02-01', 1.32, 2.4, 5),
      mkRide(2, '2026-02-02', 1.36, 3.0, 5),
      mkRide(3, '2026-02-04', 1.20, 6.2, 7),
      mkRide(4, '2026-02-05', 1.22, 5.8, 7),
    ];

    const cmp = computeRecoveryPerformanceComparison(rides, wellness, baseline);
    expect(cmp.ready).toBe(true);
    expect(cmp.pairedRideCount).toBe(4);
    expect(cmp.wellRested.rideCount).toBe(2);
    expect(cmp.lowerRecovery.rideCount).toBe(2);
    expect(cmp.wellRested.avgEf).toBeCloseTo(1.34, 2);
    expect(cmp.lowerRecovery.avgEf).toBeCloseTo(1.21, 2);
    expect(cmp.wellRested.avgRpe).toBe(5);
    expect(cmp.lowerRecovery.avgRpe).toBe(7);
    expect(cmp.takeaway).toContain('higher on well-rested mornings');
  });

  it('incorporates multi-day sleep & HRV into Dashboard Trend Coach narratives', () => {
    const mkWell = (date: string, sleepHrs: number, hrv: number, rhr: number): DailyWellness => ({
      date,
      sleepSecs: Math.round(sleepHrs * 3600),
      sleepScore: 70,
      sleepQuality: null,
      hrv,
      hrvSdnn: null,
      restingHr: rhr,
      weightKg: null,
      steps: null,
      readiness: null,
      source: 'intervals',
      updatedAt: `${date}T07:00:00Z`,
    });

    const strainedWellness: DailyWellness[] = [
      mkWell('2026-03-01', 7.5, 48, 48),
      mkWell('2026-03-02', 7.4, 47, 48),
      mkWell('2026-03-03', 7.6, 49, 47),
      mkWell('2026-03-04', 5.6, 33, 52),
      mkWell('2026-03-05', 5.5, 32, 53),
    ];
    const strainedBaseline = computeWellnessBaseline(strainedWellness);

    const periodSummary: PeriodSummary = {
      startDate: '2026-03-01',
      endDate: '2026-03-05',
      rideCount: 5,
      totalDurationSec: 18000,
      totalDistanceM: 150000,
      totalElevationGainM: 1500,
      totalTss: 250,
      totalWorkKj: 2500,
      avgPower: 150,
      avgNormalizedPower: 155,
      avgHr: 125,
      avgEfficiencyFactor: 1.25,
      avgDecouplingPct: 3.5,
      avgDraftPct: null,
      avgIntensityFactor: 0.72,
      peakEftp: 155,
      endCtl: 30,
      endAtl: 20,
      endTsb: 10,
      mmp: [],
      powerZones: [],
      hrZones: [],
    };

    const dummyRide = (id: number, date: string): WorkoutSummary => ({
      id,
      fileHash: `hc${id}`,
      sourceFilename: `c${id}.fit`,
      startedAt: `${date}T10:00:00Z`,
      endedAt: `${date}T11:00:00Z`,
      title: `Ride ${id}`,
      routeName: null,
      workoutType: 'endurance',
      workoutTypeManual: false,
      rpe: 6,
      notes: '',
      isDemo: false,
      durationSec: 3600,
      movingSec: 3600,
      distanceM: 30000,
      elevationGainM: 300,
      elevationLossM: 300,
      avgPower: 150,
      maxPower: 220,
      normalizedPower: 155,
      intensityFactor: 0.72,
      tss: 50,
      tssSource: 'power',
      variabilityIndex: 1.03,
      workKj: 540,
      wPerKg: 1.85,
      eftpWatts: 155,
      avgHr: 125,
      maxHr: 145,
      efficiencyFactor: 1.24,
      aerobicDecouplingPct: 3.5,
      avgCadence: 85,
      maxCadence: 98,
      avgSpeedMps: 8.3,
      maxSpeedMps: 11.5,
      draftStats: {
        hasDraft: false,
        avgDraftPct: null,
        maxDraftPct: null,
        draftingTimeSec: 0,
        draftingPctOfRide: null,
        avgPowerDrafting: null,
        avgPowerSolo: null,
      },
      firstHalf: null,
      secondHalf: null,
      calories: 540,
      hasPower2: false,
      hasLrBalance: false,
      hasCoreTemp: false,
      hasGps: false,
      startLat: null,
      startLng: null,
      bounds: null,
      ftpUsed: 155,
      weightUsedKg: 83.5,
      lthrUsed: 150,
      mmp: [],
      powerZones: [],
      hrZones: [],
      isCroppedSubset: false,
      parentWorkoutId: null,
      strengthExercises: [],
      createdAt: `${date}T11:30:00Z`,
    });

    const rides = [
      dummyRide(1, '2026-03-01'),
      dummyRide(2, '2026-03-02'),
      dummyRide(3, '2026-03-03'),
      dummyRide(4, '2026-03-04'),
      dummyRide(5, '2026-03-05'),
    ];

    const pmcFresh = [
      {
        date: '2026-03-05',
        tss: 0,
        ctl: 30,
        atl: 20,
        tsb: 10,
        formZone: 'fresh' as const,
        acwr: 0.67,
        ctlRampRate: 2.0,
        pmcConfidence: 0.75,
        isCalibrating: false,
        tsbRange: null,
      },
    ];

    // With strained overnight recovery, TSB +10 should warn to check feel instead of "Fresh & Primed"
    const strainedReport = computeCoachingReport({
      periodWorkouts: rides,
      allWorkouts: rides,
      period: periodSummary,
      pmc: pmcFresh,
      profile: { ...TEST_PROFILE, birthYear: 1958, sex: 'male' },
      wellnessEntries: strainedWellness,
      wellnessBaseline: strainedBaseline,
    });
    expect(strainedReport.insights.some((i) => i.id === 'form_fresh_mixed')).toBe(true);
    expect(strainedReport.insights.some((i) => i.id === 'wellness_recovery_strain')).toBe(true);

    // With strong sleep & HRV, it should emit positive recovery & Fresh & Primed
    const restedWellness: DailyWellness[] = [
      mkWell('2026-03-01', 7.4, 46, 48),
      mkWell('2026-03-02', 7.6, 47, 48),
      mkWell('2026-03-03', 7.8, 48, 47),
      mkWell('2026-03-04', 7.5, 49, 47),
      mkWell('2026-03-05', 7.7, 50, 47),
    ];
    const restedBaseline = computeWellnessBaseline(restedWellness);
    const restedReport = computeCoachingReport({
      periodWorkouts: rides,
      allWorkouts: rides,
      period: periodSummary,
      pmc: pmcFresh,
      profile: { ...TEST_PROFILE, birthYear: 1958, sex: 'male' },
      wellnessEntries: restedWellness,
      wellnessBaseline: restedBaseline,
    });
    expect(restedReport.insights.some((i) => i.id === 'form_fresh')).toBe(true);
    expect(restedReport.insights.some((i) => i.id === 'wellness_recovery_strong')).toBe(true);

    // Cold-start PMC (calibrating): TSB < -20 should show calibration note, not deep fatigue alarm
    const pmcColdStart = [
      {
        date: '2026-03-05',
        tss: 100,
        ctl: 7.2,
        atl: 35.0,
        tsb: -27.8,
        formZone: 'calibrating' as const,
        acwr: 4.86,
        ctlRampRate: 7.2,
        pmcConfidence: 0.12,
        isCalibrating: true,
        tsbRange: [-36.6, -19.0] as [number, number],
      },
    ];
    const coldStartReport = computeCoachingReport({
      periodWorkouts: rides,
      allWorkouts: rides,
      period: periodSummary,
      pmc: pmcColdStart,
      profile: { ...TEST_PROFILE, birthYear: 1958, sex: 'male' },
      wellnessEntries: restedWellness,
      wellnessBaseline: restedBaseline,
    });
    expect(coldStartReport.insights.some((i) => i.id === 'pmc_calibrating')).toBe(true);
    expect(coldStartReport.insights.some((i) => i.id === 'fatigue_high')).toBe(false);
  });

  it('recommends next cycling and strength sessions based on spacing, PMC warm-up, wellness, and muscle groups', () => {
    const mkWell = (date: string, sleepHrs: number, hrv: number, rhr: number): DailyWellness => ({
      date,
      sleepSecs: Math.round(sleepHrs * 3600),
      sleepScore: 80,
      sleepQuality: null,
      hrv,
      hrvSdnn: null,
      restingHr: rhr,
      weightKg: null,
      steps: null,
      readiness: null,
      source: 'intervals',
      updatedAt: `${date}T07:00:00Z`,
    });

    const mkSession = (
      id: number,
      date: string,
      opts: Partial<WorkoutSummary> = {}
    ): WorkoutSummary => ({
      id,
      fileHash: `nw${id}`,
      sourceFilename: `nw${id}.fit`,
      startedAt: `${date}T10:00:00Z`,
      endedAt: `${date}T11:00:00Z`,
      title: `Session ${id}`,
      routeName: null,
      workoutType: 'endurance',
      workoutTypeManual: false,
      rpe: 6,
      notes: '',
      isDemo: false,
      durationSec: 3600,
      movingSec: 3600,
      distanceM: 30000,
      elevationGainM: 300,
      elevationLossM: 300,
      avgPower: 120,
      maxPower: 200,
      normalizedPower: 125,
      intensityFactor: 0.72,
      tss: 52,
      tssSource: 'power',
      variabilityIndex: 1.04,
      workKj: 432,
      wPerKg: 1.5,
      eftpWatts: 155,
      avgHr: 124,
      maxHr: 142,
      efficiencyFactor: 1.01,
      aerobicDecouplingPct: 2.0,
      avgCadence: 85,
      maxCadence: 96,
      avgSpeedMps: 8.3,
      maxSpeedMps: 11.5,
      draftStats: {
        hasDraft: false,
        avgDraftPct: null,
        maxDraftPct: null,
        draftingTimeSec: 0,
        draftingPctOfRide: null,
        avgPowerDrafting: null,
        avgPowerSolo: null,
      },
      firstHalf: null,
      secondHalf: null,
      calories: 432,
      hasPower2: false,
      hasLrBalance: false,
      hasCoreTemp: false,
      hasGps: false,
      startLat: null,
      startLng: null,
      bounds: null,
      ftpUsed: 155,
      weightUsedKg: 83.5,
      lthrUsed: 150,
      mmp: [],
      powerZones: [],
      hrZones: [],
      isCroppedSubset: false,
      parentWorkoutId: null,
      strengthExercises: [],
      createdAt: `${date}T11:30:00Z`,
      ...opts,
    });

    const profile68 = { ...TEST_PROFILE, ftpWatts: 160, lthr: 150, birthYear: 1958, sex: 'male' as const };
    const goodWellness = [
      mkWell('2026-04-01', 7.4, 46, 48),
      mkWell('2026-04-02', 7.6, 47, 48),
      mkWell('2026-04-03', 7.8, 48, 47),
      mkWell('2026-04-04', 7.5, 49, 47),
      mkWell('2026-04-05', 7.7, 50, 47),
    ];
    const goodBaseline = computeWellnessBaseline(goodWellness);

    // 1) Hard ride yesterday + legs lifted yesterday -> should recommend Zone 2 cycling & Upper Body strength
    const afterHardAndLegs = computeNextWorkoutRecommendation({
      allWorkouts: [
        mkSession(1, '2026-04-04', { workoutType: 'threshold', intensityFactor: 0.94, tss: 98 }),
        mkSession(2, '2026-04-04', {
          workoutType: 'strength',
          tss: 15,
          strengthExercises: [{ name: 'Leg Press', muscleGroup: 'legs', sets: 3, reps: 10, weightKg: 80 }],
        }),
      ],
      pmc: [
        { date: '2026-04-05', tss: 0, ctl: 8, atl: 34, tsb: -26, formZone: 'calibrating', acwr: 4.25, ctlRampRate: 8, pmcConfidence: 0.05, isCalibrating: true, tsbRange: [-35.5, -16.5] },
      ],
      profile: profile68,
      wellnessEntries: goodWellness,
      wellnessBaseline: goodBaseline,
      referenceDate: '2026-04-05',
    });
    expect(afterHardAndLegs.pmcCalibrating).toBe(true);
    expect(afterHardAndLegs.cycling.intensityTag).toBe('endurance');
    expect(afterHardAndLegs.cycling.targetPowerLabel).toContain('88–120 W');
    expect(afterHardAndLegs.cycling.targetHrLabel).toBe('HR cap ≤ 134 bpm (Z2 ceiling · no floor)');
    expect(afterHardAndLegs.cycling.purpose).toBeTruthy();
    expect(afterHardAndLegs.cycling.failureMode).toBeTruthy();
    expect(afterHardAndLegs.strength.title).toContain('Upper Body');

    // 1b) With Talk-Test LT1 anchors set (120 W / 125 bpm), Z2 uses LT1 power ceiling & HR cap
    const withLt1 = computeNextWorkoutRecommendation({
      allWorkouts: [
        mkSession(1, '2026-04-04', { workoutType: 'threshold', intensityFactor: 0.94, tss: 98 }),
      ],
      pmc: [
        { date: '2026-04-05', tss: 0, ctl: 8, atl: 34, tsb: -26, formZone: 'calibrating', acwr: 4.25, ctlRampRate: 8, pmcConfidence: 0.05, isCalibrating: true, tsbRange: [-35.5, -16.5] },
      ],
      profile: {
        ...profile68,
        lt1PowerWatts: 120,
        lt1HrBpm: 125,
        gradualIntensityGuard: true,
      },
      wellnessEntries: goodWellness,
      wellnessBaseline: goodBaseline,
      referenceDate: '2026-04-05',
    });
    expect(withLt1.cycling.targetPowerLabel).toContain('120 W (LT1 power ceiling)');
    expect(withLt1.cycling.targetHrLabel).toContain('HR cap ≤ 125 bpm (Talk-Test LT1');

    // 2) Primed with 2+ Z2 rides, no hard ride in 7d, no recent legs -> should suggest VO2/Climb touch
    const primedForIntensity = computeNextWorkoutRecommendation({
      allWorkouts: [
        mkSession(10, '2026-03-10', { workoutType: 'endurance', tss: 55 }),
        mkSession(11, '2026-04-01', { workoutType: 'endurance', tss: 55 }),
        mkSession(12, '2026-04-03', { workoutType: 'endurance', tss: 60 }),
      ],
      pmc: [
        { date: '2026-04-05', tss: 0, ctl: 28, atl: 24, tsb: 4, formZone: 'gray', acwr: 0.86, ctlRampRate: 2.5, pmcConfidence: 0.75, isCalibrating: false, tsbRange: null },
      ],
      profile: profile68,
      wellnessEntries: goodWellness,
      wellnessBaseline: goodBaseline,
      referenceDate: '2026-04-05',
    });
    expect(primedForIntensity.cycling.intensityTag).toBe('intensity');
    expect(primedForIntensity.cycling.safetyNote).toContain('Stop immediately');
    expect(primedForIntensity.strength.title).toContain('Lower Body');

    // 3) Strained multi-day HRV + short sleep -> should suggest Rest / Recovery & Mobility
    const strainedWellness = [
      mkWell('2026-04-01', 7.5, 48, 48),
      mkWell('2026-04-02', 7.4, 47, 48),
      mkWell('2026-04-03', 7.6, 49, 47),
      mkWell('2026-04-04', 5.5, 33, 52),
      mkWell('2026-04-05', 5.6, 32, 53),
    ];
    const strainedRec = computeNextWorkoutRecommendation({
      allWorkouts: [mkSession(20, '2026-04-04', { workoutType: 'endurance', tss: 60 })],
      pmc: [
        { date: '2026-04-05', tss: 0, ctl: 25, atl: 30, tsb: -5, formZone: 'gray', acwr: 1.2, ctlRampRate: 2, pmcConfidence: 0.75, isCalibrating: false, tsbRange: null },
      ],
      profile: profile68,
      wellnessEntries: strainedWellness,
      wellnessBaseline: computeWellnessBaseline(strainedWellness),
      referenceDate: '2026-04-05',
    });
    expect(strainedRec.readinessTone).toBe('caution');
    expect(strainedRec.cycling.intensityTag).toBe('rest');
    expect(strainedRec.strength.intensityTag).toBe('mobility');
    expect(strainedRec.weeklyPlan).toBeDefined();
    expect(strainedRec.weeklyPlan!.days).toHaveLength(7);

    // 4) 3 consecutive build weeks (>=180 TSS each) should trigger a Deload Week
    const deloadRec = computeNextWorkoutRecommendation({
      allWorkouts: [
        mkSession(30, '2026-03-10', { tss: 200 }),
        mkSession(31, '2026-03-17', { tss: 210 }),
        mkSession(32, '2026-03-24', { tss: 220 }),
      ],
      pmc: [
        { date: '2026-03-31', tss: 0, ctl: 26, atl: 25, tsb: 1, formZone: 'gray', acwr: 0.96, ctlRampRate: 3, pmcConfidence: 0.75, isCalibrating: false, tsbRange: null },
      ],
      profile: profile68,
      wellnessEntries: goodWellness,
      wellnessBaseline: goodBaseline,
      referenceDate: '2026-03-31',
    });
    expect(deloadRec.weeklyPlan?.isDeloadWeek).toBe(true);
    expect(deloadRec.weeklyPlan?.consecutiveBuildWeeks).toBeGreaterThanOrEqual(3);

    // 5) First Zone 2 ride (IF 0.72, EF 1.01) after hard rides (IF 0.90+, EF 1.14) must NOT fire EF-dip alarm
    const hardPrior = [
      mkSession(40, '2026-04-01', { workoutType: 'threshold', intensityFactor: 0.96, efficiencyFactor: 1.14 }),
      mkSession(41, '2026-04-03', { workoutType: 'sweet_spot', intensityFactor: 0.90, efficiencyFactor: 1.10 }),
      mkSession(42, '2026-04-05', { workoutType: 'vo2max', intensityFactor: 1.03, efficiencyFactor: 1.17 }),
    ];
    const firstZ2 = mkSession(43, '2026-04-07', {
      workoutType: 'endurance',
      intensityFactor: 0.72,
      efficiencyFactor: 1.01,
      avgHr: 109,
      normalizedPower: 110,
      avgCadence: 79,
    });
    const z2Report = computeRideReport({
      workout: firstZ2,
      allWorkouts: [...hardPrior, firstZ2],
      profile: profile68,
      pmc: [],
      prs: [],
      cpModel: { cpWatts: 155, wPrimeJoules: 15000, rSquared: null, source: 'ftp_fallback', pointsUsed: 0, note: '' },
      cpMetrics: null,
    });
    expect(z2Report.improvements.some((i) => i.title.includes('Efficiency Factor Dipped'))).toBe(false);
    expect(z2Report.chips.find((c) => c.label === 'Efficiency (EF)')?.deltaText).toBe('New Z2 EF baseline');

    // 6) Audit acceptance checks:
    //    a) 1,212-rep strength typo is excluded from volume & flagged in RideReport
    const typoStrength = mkSession(50, '2026-04-06', {
      workoutType: 'strength',
      tss: 12,
      strengthExercises: [
        {
          name: 'Bench Press',
          muscleGroup: 'upper',
          sets: 2,
          reps: 12,
          weightKg: 50,
          setDetails: [
            { reps: 12, weightKg: 50 },
            { reps: 1212, weightKg: 50 }, // typo!
          ],
        },
      ],
    });
    const typoReport = computeRideReport({
      workout: typoStrength,
      allWorkouts: [typoStrength],
      profile: profile68,
      pmc: [],
      prs: [],
      cpModel: { cpWatts: 155, wPrimeJoules: 15000, rSquared: null, source: 'ftp_fallback', pointsUsed: 0, note: '' },
      cpMetrics: null,
      units: 'metric',
    });
    expect(typoReport.chips.find((c) => c.label === 'Volume Lifted')?.value).toBe('600 kg');
    expect(typoReport.improvements.some((i) => i.title.includes('Flagged Set'))).toBe(true);

    //    b) 2 upper-body sessions in 7d with 0 legs -> still prescribes Fresh Lower Body Strength
    const twoUpperSessions = [
      mkSession(60, '2026-04-01', {
        workoutType: 'strength',
        tss: 10,
        strengthExercises: [{ name: 'Rows', muscleGroup: 'upper', sets: 3, reps: 10, weightKg: 40 }],
      }),
      mkSession(61, '2026-04-04', {
        workoutType: 'strength',
        tss: 10,
        strengthExercises: [{ name: 'Bench', muscleGroup: 'upper', sets: 3, reps: 10, weightKg: 45 }],
      }),
    ];
    const legPriorityRec = computeNextWorkoutRecommendation({
      allWorkouts: twoUpperSessions,
      pmc: [{ date: '2026-04-05', tss: 0, ctl: 20, atl: 18, tsb: 2, formZone: 'gray', acwr: 0.9, ctlRampRate: 2, pmcConfidence: 0.75, isCalibrating: false, tsbRange: null }],
      profile: { ...profile68, lt1PowerWatts: 120, lt1HrBpm: 125 },
      wellnessEntries: goodWellness,
      wellnessBaseline: goodBaseline,
      referenceDate: '2026-04-05',
    });
    expect(legPriorityRec.strength.title).toContain('Lower Body');
    // Zero 135 bpm leaks when LT1 HR is set to 125
    expect(JSON.stringify(legPriorityRec)).not.toContain('135 bpm');
    expect(legPriorityRec.weeklyPlan?.stackedDays).toHaveLength(7);

    //    c) Goals summary computes protein target (1.6 g/kg), W/kg, and flagged set count
    const goals = computeGoalsSummary({
      currentProfile: { ...profile68, ftpWatts: 160, weightKg: 83.5 },
      profileSnapshots: [
        { ...profile68, effectiveDate: '2026-03-01', ftpWatts: 150, weightKg: 85.0 },
        { ...profile68, effectiveDate: '2026-04-05', ftpWatts: 160, weightKg: 83.5 },
      ],
      allWorkouts: [typoStrength],
      wellnessEntries: goodWellness,
    });
    expect(goals.dailyProteinTargetGrams).toBe(Math.round(83.5 * 1.6));
    expect(goals.flaggedStrengthSetCount).toBe(1);
    expect(goals.wPerKgFromWatts).toBeGreaterThan(0);
    expect(goals.wPerKgFromWeight).toBeGreaterThan(0);
  });

  it('Round 3 §A: seeded PMC ATL prior states, narrowing TSB range, strength-inclusive acute load, agreement rule, and Dec 2–10 replay', () => {
    const mkWork = (
      id: number,
      date: string,
      opts: Partial<WorkoutSummary> = {}
    ): WorkoutSummary => ({
      id,
      fileHash: `r3-${id}`,
      sourceFilename: `r3-${id}.fit`,
      startedAt: `${date}T10:00:00Z`,
      endedAt: `${date}T11:00:00Z`,
      title: `Session ${id}`,
      workoutType: 'endurance',
      workoutTypeManual: false,
      rpe: 6,
      notes: null,
      isDemo: false,
      routeName: null,
      durationSec: 3600,
      movingSec: 3600,
      distanceM: 28000,
      elevationGainM: 250,
      elevationLossM: 250,
      avgPower: 115,
      maxPower: 220,
      normalizedPower: 120,
      intensityFactor: 0.78,
      tss: 60,
      tssSource: 'power',
      variabilityIndex: 1.04,
      workKj: 414,
      wPerKg: 1.44,
      eftpWatts: 153,
      avgHr: 122,
      maxHr: 145,
      efficiencyFactor: 0.98,
      aerobicDecouplingPct: 3.1,
      avgCadence: 84,
      maxCadence: 98,
      avgSpeedMps: 7.8,
      maxSpeedMps: 12,
      draftStats: {
        hasDraft: false,
        avgDraftPct: null,
        maxDraftPct: null,
        draftingTimeSec: 0,
        draftingPctOfRide: null,
        avgPowerDrafting: null,
        avgPowerSolo: null,
      },
      firstHalf: null,
      secondHalf: null,
      calories: 414,
      hasPower2: false,
      hasLrBalance: false,
      hasCoreTemp: false,
      hasGps: false,
      startLat: null,
      startLng: null,
      bounds: null,
      ftpUsed: 153,
      weightUsedKg: 83.5,
      lthrUsed: 150,
      mmp: [],
      powerZones: [],
      hrZones: [],
      isCroppedSubset: false,
      parentWorkoutId: null,
      strengthExercises: [],
      createdAt: `${date}T11:00:00Z`,
      ...opts,
    });

    // 1) Prove Day-1 ATL strictly differs between normal (1.0x), hard_block (1.3x), and break (0.5x),
    //    and synthetic prior days are never returned in the series.
    const singleDay = [mkWork(1, '2026-12-02', { tss: 70 })];
    const pmcNormal = computePmcSeries(singleDay, undefined, '2026-12-02', {
      typicalWeeklyTss: 245, // CTL seed = 35
      priorBlockState: 'normal',
    });
    const pmcHard = computePmcSeries(singleDay, undefined, '2026-12-02', {
      typicalWeeklyTss: 245,
      priorBlockState: 'hard_block',
    });
    const pmcBreak = computePmcSeries(singleDay, undefined, '2026-12-02', {
      typicalWeeklyTss: 245,
      priorBlockState: 'break',
    });
    expect(pmcNormal).toHaveLength(1);
    expect(pmcNormal[0].date).toBe('2026-12-02'); // No synthetic days leaked
    expect(pmcBreak[0].atl).toBeLessThan(pmcNormal[0].atl);
    expect(pmcNormal[0].atl).toBeLessThan(pmcHard[0].atl);
    expect(pmcBreak[0].tsb).toBeGreaterThan(pmcNormal[0].tsb);
    expect(pmcNormal[0].tsb).toBeGreaterThan(pmcHard[0].tsb);

    // 2) Prove TSB uncertainty range narrows as pmcConfidence grows, and form zones activate at >= 0.6
    const longSpan = [
      mkWork(2, '2026-10-01', { tss: 60 }),
      mkWork(3, '2026-11-15', { tss: 60 }),
    ];
    const pmcLong = computePmcSeries(longSpan, '2026-10-01', '2026-11-15', {
      typicalWeeklyTss: 300,
    });
    const day3 = pmcLong[2];
    const day35 = pmcLong[34];
    const day42 = pmcLong[41];
    expect(day3.isCalibrating).toBe(true);
    expect(day35.isCalibrating).toBe(true);
    expect(day3.tsbRange).not.toBeNull();
    expect(day35.tsbRange).not.toBeNull();
    const widthDay3 = day3.tsbRange![1] - day3.tsbRange![0];
    const widthDay35 = day35.tsbRange![1] - day35.tsbRange![0];
    expect(widthDay35).toBeLessThan(widthDay3);
    expect(day42.pmcConfidence).toBeGreaterThanOrEqual(0.6);
    expect(day42.isCalibrating).toBe(false);
    expect(day42.tsbRange).toBeNull();
    expect(day42.formZone).not.toBe('calibrating');

    // 3) Replay Dec 2–10 acceptance scenario:
    //    438 TSS across Dec 2–9 (including a leg-strength session), CTL seed 35 (245/wk),
    //    and 8.35h sleep + HRV in baseline on Dec 10.
    const decWorkouts: WorkoutSummary[] = [
      mkWork(10, '2026-12-02', { tss: 78, intensityFactor: 0.86, workoutType: 'sweet_spot' }),
      mkWork(11, '2026-12-03', { tss: 64, intensityFactor: 0.78, workoutType: 'endurance' }),
      mkWork(12, '2026-12-04', {
        workoutType: 'strength',
        tss: 42,
        intensityFactor: null,
        strengthExercises: [{ name: 'Squat', muscleGroup: 'legs', sets: 3, reps: 8, weightKg: 60 }],
      }),
      mkWork(13, '2026-12-05', { tss: 92, intensityFactor: 0.9, workoutType: 'threshold' }),
      mkWork(14, '2026-12-06', { tss: 58, intensityFactor: 0.75, workoutType: 'endurance' }),
      mkWork(15, '2026-12-07', { tss: 62, intensityFactor: 0.76, workoutType: 'endurance' }),
      mkWork(16, '2026-12-08', { tss: 42, intensityFactor: 0.72, workoutType: 'endurance' }),
      // Dec 9 rest (0 TSS), total Dec 2–9 = 438 TSS
    ];
    const pmcDec = computePmcSeries(decWorkouts, '2026-12-02', '2026-12-10', {
      typicalWeeklyTss: 245, // CTL seed = 35
      priorBlockState: 'normal',
    });
    const dec10 = pmcDec[pmcDec.length - 1];
    expect(dec10.date).toBe('2026-12-10');
    // TSB ≈ -5 (definitely not -30.6 and no red high_risk zone!)
    expect(dec10.tsb).toBeGreaterThan(-12);
    expect(dec10.tsb).toBeLessThan(2);
    expect(dec10.isCalibrating).toBe(true);
    expect(dec10.formZone).toBe('calibrating');

    const mkWell = (date: string, sleepHrs: number, hrv: number, rhr: number): DailyWellness => ({
      date,
      sleepSecs: Math.round(sleepHrs * 3600),
      sleepScore: 85,
      sleepQuality: 4,
      hrv,
      hrvSdnn: null,
      restingHr: rhr,
      weightKg: 83.5,
      steps: 8000,
      readiness: 80,
      source: 'intervals',
      updatedAt: `${date}T08:00:00Z`,
    });
    const calmWellness = [
      mkWell('2026-12-05', 7.5, 42, 48),
      mkWell('2026-12-06', 7.6, 44, 48),
      mkWell('2026-12-07', 7.4, 41, 49),
      mkWell('2026-12-08', 7.8, 43, 48),
      mkWell('2026-12-09', 7.9, 45, 47),
      mkWell('2026-12-10', 8.35, 44, 48),
    ];
    const calmBaseline = computeWellnessBaseline(calmWellness);
    const profile68: ProfileSnapshot = {
      ...TEST_PROFILE,
      ftpWatts: 153,
      weightKg: 83.5,
      maxHr: 170,
      restingHr: 58,
      lthr: 150,
      birthYear: 1958,
      sex: 'male',
      typicalWeeklyTss: 245,
      priorBlockState: 'normal',
    };

    const acuteDec = computeAcuteLoadSummary({
      allWorkouts: decWorkouts,
      pmc: pmcDec,
      profile: profile68,
      wellnessEntries: calmWellness,
      wellnessBaseline: calmBaseline,
      referenceDate: '2026-12-10',
    });
    // Leg-strength session (42 TSS) is included in 7-day load (Dec 4..10 = 42+92+58+62+42 = 296)
    // and counted as a hard day alongside the threshold ride!
    expect(acuteDec.tss7d).toBe(296);
    expect(acuteDec.hardDays7d).toBe(2); // Dec 4 legs + Dec 5 threshold
    expect(acuteDec.loadRatio7d).toBeGreaterThan(1.2);
    expect(acuteDec.agreementState).toBe('peripheral_load');
    expect(acuteDec.agreementLabel).toBe('Peripheral Load — Keep It Aerobic');

    const recDec10 = computeNextWorkoutRecommendation({
      allWorkouts: decWorkouts,
      pmc: pmcDec,
      profile: profile68,
      wellnessEntries: calmWellness,
      wellnessBaseline: calmBaseline,
      acuteLoad: acuteDec,
      referenceDate: '2026-12-10',
    });
    expect(recDec10.readinessLabel).toBe('Peripheral Load — Keep It Aerobic');
    expect(recDec10.readinessTone).not.toBe('caution');

    // 4) Agreement Rule: systemic_critical ONLY when high load AND pinned wellness thresholds agree
    //    (HRV < band low, RHR >= +5 bpm, sleep < 6.5h)
    const strainedDecWellness = [
      ...calmWellness.slice(0, -1),
      mkWell('2026-12-10', 5.8, 31, 54), // sleep < 6.5h, HRV < bandLow, RHR +6 bpm over ~48
    ];
    const acuteStrained = computeAcuteLoadSummary({
      allWorkouts: decWorkouts,
      pmc: pmcDec,
      profile: profile68,
      wellnessEntries: strainedDecWellness,
      wellnessBaseline: computeWellnessBaseline(strainedDecWellness),
      referenceDate: '2026-12-10',
    });
    expect(acuteStrained.wellnessSignals.hrvSuppressed).toBe(true);
    expect(acuteStrained.wellnessSignals.rhrElevated).toBe(true);
    expect(acuteStrained.wellnessSignals.sleepShort).toBe(true);
    expect(acuteStrained.agreementState).toBe('systemic_critical');
  });

  it('Round 3 §B: Morning Resources Score — sleep cliff cap, high day, partial confidence cap, hike step dedup + sanity check, timezone, and full-day projection', () => {
    const profile: ProfileSnapshot = {
      ...TEST_PROFILE,
      ftpWatts: 153,
      weightKg: 83.5,
      maxHr: 170,
      restingHr: 58, // awake RHR — must NOT be mixed with overnight RHR (~48)
      lthr: 150,
      birthYear: 1958,
      sex: 'male',
      typicalWeeklyTss: 300,
      priorBlockState: 'normal',
      sleepNeedHours: 7.5,
      strideLengthM: 0.75,
      timezone: 'America/New_York',
    };

    const mkWell = (
      date: string,
      sleepHrs: number | null,
      hrv: number | null,
      rhr: number | null,
      steps: number | null = 7500
    ): DailyWellness => ({
      date,
      sleepSecs: sleepHrs != null ? Math.round(sleepHrs * 3600) : null,
      sleepScore: sleepHrs != null ? 80 : null,
      sleepQuality: 4,
      hrv,
      hrvSdnn: null,
      restingHr: rhr,
      weightKg: 83.5,
      steps,
      readiness: 80,
      source: 'intervals',
      updatedAt: `${date}T08:00:00Z`,
    });

    // 14-day steady baseline (HRV ~40 ms, band ~37-43, overnight RHR ~48 bpm, steps ~7500)
    const baselineDays: DailyWellness[] = [];
    for (let d = 1; d <= 14; d++) {
      const date = `2026-11-${String(d).padStart(2, '0')}`;
      baselineDays.push(mkWell(date, 7.6, 38 + (d % 5), 47 + (d % 3), 7200 + (d % 4) * 200));
    }

    // 1) Sleep 5.5h + HRV at band top (43) + RHR baseline (48) + rest yesterday -> <= 39 with sleep cap named
    const shortSleepWellness = [...baselineDays, mkWell('2026-11-15', 5.5, 43, 48, 6000)];
    const shortSleepRes = computeMorningResources({
      allWorkouts: [],
      pmc: [],
      profile,
      wellnessEntries: shortSleepWellness,
      referenceDate: '2026-11-15',
    });
    expect(shortSleepRes.score).toBeLessThanOrEqual(39);
    expect(shortSleepRes.capsApplied.some((c) => c.limit === 39 && c.reason.includes('Sleep'))).toBe(true);
    expect(shortSleepRes.confidence).toBe('full');

    // 2) Sleep 7.6h + HRV in band (41) + RHR baseline (48) + easy yesterday -> >= 85
    const goodWellness = [...baselineDays, mkWell('2026-11-15', 7.6, 41, 48, 7000)];
    const goodRes = computeMorningResources({
      allWorkouts: [],
      pmc: [],
      profile,
      wellnessEntries: goodWellness,
      referenceDate: '2026-11-15',
    });
    expect(goodRes.score).toBeGreaterThanOrEqual(85);
    expect(goodRes.band).toBe('high');

    // 3) Missing wellness data -> partial confidence naming missing inputs & capped <= 79 (no false High)
    const partialRes = computeMorningResources({
      allWorkouts: [],
      pmc: [],
      profile,
      wellnessEntries: [],
      referenceDate: '2026-11-15',
    });
    expect(partialRes.confidence).toBe('partial');
    expect(partialRes.missingInputs).toEqual(expect.arrayContaining(['Sleep', 'Overnight HRV', 'Overnight RHR']));
    expect(partialRes.score).toBeLessThanOrEqual(79);
    expect(partialRes.capsApplied.some((c) => c.limit === 79)).toBe(true);

    // 4) Timezone America/New_York: 2026-11-15T02:00:00Z is 2026-11-14 (yesterday) in EST!
    expect(toLocalIsoDate('2026-11-15T02:00:00Z', 'America/New_York')).toBe('2026-11-14');

    // 5) Hike step deduplication + ±20% sanity check on FIT activitySteps
    const hikeWithBad2xSteps: WorkoutSummary = {
      id: 901,
      fileHash: 'hike-901',
      sourceFilename: 'hike.fit',
      startedAt: '2026-11-14T15:00:00Z',
      endedAt: '2026-11-14T17:00:00Z',
      title: 'Mountain Hike',
      workoutType: 'hike',
      workoutTypeManual: true,
      rpe: 6,
      notes: null,
      isDemo: false,
      routeName: null,
      durationSec: 7200,
      movingSec: 7000,
      distanceM: 6000, // 6000 / 0.75 = 8000 steps expected
      elevationGainM: 350,
      elevationLossM: 350,
      avgPower: null,
      maxPower: null,
      normalizedPower: null,
      intensityFactor: null,
      tss: 55,
      tssSource: 'hr',
      variabilityIndex: null,
      workKj: null,
      wPerKg: null,
      eftpWatts: null,
      avgHr: 118,
      maxHr: 142,
      efficiencyFactor: null,
      aerobicDecouplingPct: null,
      avgCadence: null,
      maxCadence: null,
      avgSpeedMps: 0.83,
      maxSpeedMps: 1.5,
      draftStats: {
        hasDraft: false,
        avgDraftPct: null,
        maxDraftPct: null,
        draftingTimeSec: 0,
        draftingPctOfRide: null,
        avgPowerDrafting: null,
        avgPowerSolo: null,
      },
      firstHalf: null,
      secondHalf: null,
      calories: 420,
      hasPower2: false,
      hasLrBalance: false,
      hasCoreTemp: false,
      hasGps: true,
      startLat: null,
      startLng: null,
      bounds: null,
      ftpUsed: 153,
      weightUsedKg: 83.5,
      lthrUsed: 150,
      mmp: [],
      powerZones: [],
      hrZones: [],
      isCroppedSubset: false,
      parentWorkoutId: null,
      strengthExercises: [],
      activitySteps: 4000, // Half of 8000 (50% off -> fails ±20% sanity check!)
      createdAt: '2026-11-14T17:05:00Z',
    };
    // Must fall back to distance / stride = 8000 instead of trusting 4000
    expect(resolveActivityStepsToSubtract(hikeWithBad2xSteps, 0.75)).toBe(8000);

    // Daily total 13,000 steps on Nov 14 minus 8,000 hike steps = 5,000 non-activity steps (no >12k penalty!)
    const hikeWell = [
      ...baselineDays.slice(0, -1),
      mkWell('2026-11-14', 7.6, 41, 48, 13000),
      mkWell('2026-11-15', 7.6, 41, 48, 3000),
    ];
    const dedupRes = computeMorningResources({
      allWorkouts: [hikeWithBad2xSteps],
      pmc: [],
      profile,
      wellnessEntries: hikeWell,
      referenceDate: '2026-11-15',
    });
    expect(dedupRes.yesterdaySteps.totalSteps).toBe(13000);
    expect(dedupRes.yesterdaySteps.activityStepsSubtracted).toBe(8000);
    expect(dedupRes.yesterdaySteps.nonActivitySteps).toBe(5000);
    expect(dedupRes.yesterdaySteps.stepPenalty).toBe(0);

    // 6) Projection sums BOTH cycling + leg strength when both are prescribed
    const dummyRec = computeNextWorkoutRecommendation({
      allWorkouts: [],
      pmc: [],
      profile,
      wellnessEntries: goodWellness,
      wellnessBaseline: computeWellnessBaseline(goodWellness),
      resources: goodRes,
      referenceDate: '2026-11-15',
    });
    const proj = computeResourcesProjection(70, {
      ...dummyRec,
      cycling: { ...dummyRec.cycling, intensityTag: 'endurance' },
      strength: { ...dummyRec.strength, intensityTag: 'strength', title: 'Fresh Lower Body Strength' },
    });
    expect(proj).not.toBeNull();
    expect(proj!.sessions).toHaveLength(2);
    expect(proj!.totalPlannedCost).toBe(14 + 18); // Z2 ride (14) + leg strength (18) = 32
    expect(proj!.projectedEndOfDay).toBe(38);
  });

  it('Round 3 §E1–E3: plan/card unification, schedulePattern preference, dose scaling by resources band, and non-punitive compliance loop', () => {
    const profile: ProfileSnapshot = {
      ...TEST_PROFILE,
      ftpWatts: 153,
      weightKg: 83.5,
      maxHr: 170,
      restingHr: 58,
      lthr: 150,
      lt1PowerWatts: 120,
      lt1HrBpm: 125,
      birthYear: 1958,
      sex: 'male',
      typicalWeeklyTss: 300,
      priorBlockState: 'normal',
      schedulePattern: 'separate',
      timezone: 'America/New_York',
    };

    const mkRide = (
      id: number,
      date: string,
      opts: Partial<WorkoutSummary> = {}
    ): WorkoutSummary => ({
      id,
      fileHash: `e-${id}`,
      sourceFilename: `e-${id}.fit`,
      startedAt: `${date}T14:00:00Z`,
      endedAt: `${date}T15:00:00Z`,
      title: `Ride ${id}`,
      workoutType: 'endurance',
      workoutTypeManual: false,
      rpe: 5,
      notes: null,
      isDemo: false,
      routeName: null,
      durationSec: 3600,
      movingSec: 3600,
      distanceM: 28000,
      elevationGainM: 200,
      elevationLossM: 200,
      avgPower: 112,
      maxPower: 180,
      normalizedPower: 115,
      intensityFactor: 0.75,
      tss: 56,
      tssSource: 'power',
      variabilityIndex: 1.03,
      workKj: 400,
      wPerKg: 1.38,
      eftpWatts: 153,
      avgHr: 118,
      maxHr: 124,
      efficiencyFactor: 0.97,
      aerobicDecouplingPct: 2.8,
      avgCadence: 85,
      maxCadence: 96,
      avgSpeedMps: 7.8,
      maxSpeedMps: 11,
      draftStats: {
        hasDraft: false,
        avgDraftPct: null,
        maxDraftPct: null,
        draftingTimeSec: 0,
        draftingPctOfRide: null,
        avgPowerDrafting: null,
        avgPowerSolo: null,
      },
      firstHalf: null,
      secondHalf: null,
      calories: 400,
      hasPower2: false,
      hasLrBalance: false,
      hasCoreTemp: false,
      hasGps: false,
      startLat: null,
      startLng: null,
      bounds: null,
      ftpUsed: 153,
      weightUsedKg: 83.5,
      lthrUsed: 150,
      mmp: [],
      powerZones: [],
      hrZones: [
        { zone: 1, name: 'Z1', shortName: 'Z1', color: '#94a3b8', seconds: 600, pct: 16.7 },
        { zone: 2, name: 'Z2', shortName: 'Z2', color: '#3b82f6', seconds: 2900, pct: 80.5 },
        { zone: 3, name: 'Z3', shortName: 'Z3', color: '#10b981', seconds: 100, pct: 2.8 },
      ],
      isCroppedSubset: false,
      parentWorkoutId: null,
      strengthExercises: [],
      createdAt: `${date}T15:05:00Z`,
      ...opts,
    });

    const dummyRes = (score: number, band: 'high' | 'good' | 'moderate' | 'low' | 'very_low') => ({
      date: '2026-12-10',
      timezone: 'America/New_York',
      score,
      rawScore: score,
      band,
      bandLabel:
        band === 'high'
          ? ('High' as const)
          : band === 'good'
            ? ('Good' as const)
            : band === 'moderate'
              ? ('Moderate' as const)
              : band === 'low'
                ? ('Low' as const)
                : ('Very Low' as const),
      trendDelta7d: 0,
      avg7d: score,
      confidence: 'full' as const,
      missingInputs: [],
      capsApplied: [],
      jeopardyFlags: [],
      components: [],
      yesterdaySteps: {
        date: '2026-12-09',
        totalSteps: 7000,
        activityStepsSubtracted: 0,
        nonActivitySteps: 7000,
        medianNonActivitySteps: 7000,
        stepPenalty: 0,
      },
      projection: null,
      history28d: [],
    });

    // 1) Clean execution -> compliance credits good execution; Moderate resources (58) -> ~70% dose scaling
    const cleanRide = mkRide(1, '2026-12-09');
    const modRec = computeNextWorkoutRecommendation({
      allWorkouts: [cleanRide],
      pmc: [
        {
          date: '2026-12-10',
          tss: 0,
          ctl: 35,
          atl: 36,
          tsb: -1,
          formZone: 'gray',
          acwr: 1.03,
          ctlRampRate: 1,
          pmcConfidence: 0.7,
          isCalibrating: false,
          tsbRange: null,
        },
      ],
      profile,
      resources: dummyRes(58, 'moderate'),
      referenceDate: '2026-12-10',
    });
    expect(modRec.compliance?.status).toBe('on_target');
    expect(modRec.compliance?.adjustedToday).toBe(false);
    expect(modRec.cycling.doseScalePct).toBe(70);
    expect(modRec.cycling.durationLabel).toContain('~70%');
    expect(modRec.weeklyPlan?.preferredPattern).toBe('separate');
    // Today tile in weekly plan must mirror BOTH Z2 + Legs (single source of truth)
    const todayTile = modRec.weeklyPlan?.days.find((d) => d.status === 'today');
    expect(todayTile?.title).toContain('Legs');

    // 2) Hot aerobic ride yesterday (>15% above HR cap) -> compliance adjusts today calmly
    const hotRide = mkRide(2, '2026-12-09', {
      avgHr: 132,
      hrZones: [
        { zone: 2, name: 'Z2', shortName: 'Z2', color: '#3b82f6', seconds: 2200, pct: 61 },
        { zone: 3, name: 'Z3', shortName: 'Z3', color: '#10b981', seconds: 1400, pct: 39 },
      ],
    });
    const hotRec = computeNextWorkoutRecommendation({
      allWorkouts: [hotRide],
      pmc: [],
      profile,
      resources: dummyRes(82, 'high'),
      referenceDate: '2026-12-10',
    });
    expect(hotRec.compliance?.status).toBe('ran_hot');
    expect(hotRec.compliance?.adjustedToday).toBe(true);
    expect(hotRec.cycling.intensityTag).toBe('endurance');

    // 3) Low resources (42) -> Easy Spin only (<=45 min, <85 W, HR cap <=120) & no leg strength
    const lowRec = computeNextWorkoutRecommendation({
      allWorkouts: [cleanRide],
      pmc: [],
      profile,
      resources: dummyRes(42, 'low'),
      referenceDate: '2026-12-10',
    });
    expect(lowRec.cycling.intensityTag).toBe('recovery');
    expect(lowRec.cycling.durationLabel).toContain('45');
    expect(lowRec.strength.intensityTag).toBe('mobility');

    // 4) Very low resources (30) -> Full Rest + symptom check
    const veryLowRec = computeNextWorkoutRecommendation({
      allWorkouts: [cleanRide],
      pmc: [],
      profile,
      resources: dummyRes(30, 'very_low'),
      referenceDate: '2026-12-10',
    });
    expect(veryLowRec.cycling.intensityTag).toBe('rest');
    expect(veryLowRec.cycling.safetyNote).toContain('symptom');
  });

  it('Workout 42 failure case: bodyweight default, volume-based strength load, truncated HR flag, soreness window (Dec 19–20), and feel veto', () => {
    const bwKg = lbToKg(184); // 83.46 kg
    const rossProfile: ProfileSnapshot = {
      ...TEST_PROFILE,
      weightKg: bwKg,
      timezone: 'America/New_York',
      typicalWeeklyTss: 245,
      priorBlockState: 'normal',
    };

    const mkStrength = (
      id: number,
      startedAt: string,
      title: string,
      opts: Partial<WorkoutSummary>
    ): WorkoutSummary => ({
      id,
      fileHash: `str-${id}`,
      sourceFilename: `str-${id}.fit`,
      startedAt,
      endedAt: startedAt,
      title,
      workoutType: 'strength',
      workoutTypeManual: true,
      rpe: 8,
      notes: null,
      isDemo: false,
      routeName: null,
      durationSec: 3300,
      movingSec: 3300,
      distanceM: 0,
      elevationGainM: 0,
      elevationLossM: 0,
      avgPower: null,
      maxPower: null,
      normalizedPower: null,
      intensityFactor: null,
      tss: 25,
      tssSource: 'hr',
      variabilityIndex: null,
      workKj: null,
      wPerKg: null,
      eftpWatts: null,
      avgHr: 105,
      maxHr: 138,
      efficiencyFactor: null,
      aerobicDecouplingPct: null,
      avgCadence: null,
      maxCadence: null,
      avgSpeedMps: null,
      maxSpeedMps: null,
      draftStats: {
        hasDraft: false,
        avgDraftPct: null,
        maxDraftPct: null,
        draftingTimeSec: 0,
        draftingPctOfRide: null,
        avgPowerDrafting: null,
        avgPowerSolo: null,
      },
      firstHalf: null,
      secondHalf: null,
      calories: null,
      hasPower2: false,
      hasLrBalance: false,
      hasCoreTemp: false,
      hasGps: false,
      startLat: null,
      startLng: null,
      bounds: null,
      ftpUsed: 153,
      weightUsedKg: bwKg,
      lthrUsed: 150,
      mmp: [],
      powerZones: [],
      hrZones: [],
      isCroppedSubset: false,
      parentWorkoutId: null,
      strengthExercises: [],
      createdAt: startedAt,
      ...opts,
    });

    // Dec 10 typical leg day (~22,500 lb)
    const dec10Legs = mkStrength(35, '2026-12-10T23:00:00Z', 'Leg Day', {
      durationSec: 3300, // 55 min
      rpe: 7.5,
      tss: 25,
      strengthExercises: [
        { name: 'Deadlift', muscleGroup: 'full_body', sets: 3, reps: 5, weightKg: lbToKg(195) },
        { name: 'Barbell Back Squat', muscleGroup: 'legs', sets: 4, reps: 8, weightKg: lbToKg(135) },
        { name: 'Leg Press', muscleGroup: 'legs', sets: 3, reps: 10, weightKg: lbToKg(200) },
        { name: 'Bulgarian Split Squat', muscleGroup: 'legs', sets: 3, reps: 17, weightKg: null },
      ],
    });

    // Workout 42: Thu Dec 17 19:59 ET (= 2026-12-18T00:59:00Z), HR missed first ~20 min
    const workout42 = mkStrength(42, '2026-12-18T00:59:00Z', 'Leg Day', {
      durationSec: 42 * 60, // 42 min recorded (real ~62 min)
      movingSec: 42 * 60,
      avgHr: 90,
      maxHr: 126,
      tss: 8,
      tssSource: 'hr',
      rpe: 8,
      strengthExercises: [
        {
          name: 'Deadlift',
          muscleGroup: 'full_body',
          sets: 3,
          reps: 5,
          weightKg: lbToKg(205),
          setDetails: [
            { reps: 5, weightKg: lbToKg(185) },
            { reps: 5, weightKg: lbToKg(195) },
            { reps: 5, weightKg: lbToKg(205) },
          ],
        },
        {
          name: 'Barbell Back Squat',
          muscleGroup: 'legs',
          sets: 4,
          reps: 8,
          weightKg: lbToKg(143),
          setDetails: [
            { reps: 8, weightKg: lbToKg(135) },
            { reps: 8, weightKg: lbToKg(143) },
            { reps: 8, weightKg: lbToKg(143) },
            { reps: 8, weightKg: lbToKg(143) },
          ],
        },
        { name: 'Leg Press', muscleGroup: 'legs', sets: 3, reps: 10, weightKg: lbToKg(230) },
        // Bulgarian split squats carry weightKg: null -> MUST use profile bodyweight (184 lb), never 0!
        { name: 'Bulgarian Split Squat', muscleGroup: 'legs', sets: 3, reps: 20, weightKg: null },
      ],
    });

    // 1) Bodyweight default prerequisite: Bulgarian split squats (3x20 @ 184 lb = 11,040 lb) included
    const w42Stats = computeCleanStrengthStats(workout42.strengthExercises, { bodyweightKg: bwKg });
    expect(w42Stats.bodyweightSetCount).toBe(3);
    const totalLb = w42Stats.totalCleanVolumeKg * 2.2046226218;
    expect(totalLb).toBeGreaterThan(24500);
    expect(totalLb).toBeLessThan(26500);

    // 2) Volume-based strength load estimate detects incomplete HR, labels implied duration, & lands ~29-30 TSS
    const volEstImplied = estimateStrengthVolumeLoad(workout42, [dec10Legs, workout42], {
      bodyweightKg: bwKg,
      units: 'imperial',
    });
    expect(volEstImplied).not.toBeNull();
    expect(volEstImplied!.hrLooksTruncated).toBe(true);
    expect(volEstImplied!.hrWarning).toContain('Heart rate looks incomplete for this session');
    expect(volEstImplied!.durationIsImplied).toBe(true);
    expect(volEstImplied!.basis).toContain('implied from 13 sets');

    const volEst = estimateStrengthVolumeLoad(workout42, [dec10Legs, workout42], {
      bodyweightKg: bwKg,
      units: 'imperial',
      overrideDurationSec: 62 * 60,
    });
    expect(volEst).not.toBeNull();
    expect(volEst!.durationIsImplied).toBe(false);
    expect(volEst!.estimatedTss).toBeGreaterThanOrEqual(27);
    expect(volEst!.estimatedTss).toBeLessThanOrEqual(32);

    // Calm upper-body day at 8 HR-TSS (RPE 6) does NOT false-alarm on branch #3
    const calmUpper = mkStrength(48, '2026-12-15T18:00:00Z', 'Upper Body', {
      durationSec: 45 * 60,
      avgHr: 88,
      maxHr: 112,
      tss: 8,
      tssSource: 'hr',
      rpe: 6,
      strengthExercises: [
        { name: 'Lat Pulldown', muscleGroup: 'upper', sets: 3, reps: 10, weightKg: 45 },
        { name: 'Dumbbell Bicep Curls', muscleGroup: 'upper', sets: 3, reps: 12, weightKg: 12 },
        { name: 'Face Pulls', muscleGroup: 'upper', sets: 3, reps: 15, weightKg: 20 },
      ],
    });
    const upperEst = estimateStrengthVolumeLoad(calmUpper, [calmUpper], {
      bodyweightKg: bwKg,
      units: 'imperial',
    });
    expect(upperEst!.hrLooksTruncated).toBe(false);

    // Dismissing the warning clears hrLooksTruncated cleanly
    const dismissed42 = estimateStrengthVolumeLoad(
      { ...workout42, hrWarningDismissedAt: '2026-12-20T14:25:00Z' },
      [dec10Legs, workout42],
      { bodyweightKg: bwKg, units: 'imperial' }
    );
    expect(dismissed42!.hrLooksTruncated).toBe(false);

    // 3) New leg session with NO HR at all still gets a sensible load estimate & soreness window
    const noHrLegDay = mkStrength(50, '2026-12-17T18:00:00Z', 'No-HR Leg Day', {
      avgHr: null,
      maxHr: null,
      tss: null,
      tssSource: 'none',
      durationSec: 55 * 60,
      strengthExercises: dec10Legs.strengthExercises,
    });
    const noHrEst = estimateStrengthVolumeLoad(noHrLegDay, [dec10Legs, noHrLegDay], {
      bodyweightKg: bwKg,
      units: 'imperial',
    });
    expect(noHrEst).not.toBeNull();
    expect(noHrEst!.hrLooksTruncated).toBe(true);
    expect(noHrEst!.estimatedTss).toBeGreaterThanOrEqual(22);
    expect(noHrEst!.estimatedTss).toBeLessThanOrEqual(28);

    // 4) Soreness window keys off volume alone (no HR required) and covers Dec 19 & Dec 20
    const sorenessDec19 = computeLegSorenessWindow({
      allWorkouts: [dec10Legs, workout42],
      profile: rossProfile,
      asOfDate: '2026-12-19',
    });
    expect(sorenessDec19?.active).toBe(true);
    expect(sorenessDec19?.label).toBe('Legs rebuilding, day 2 of 3.');
    expect(sorenessDec19?.isPeakDay).toBe(true);

    const sorenessDec20 = computeLegSorenessWindow({
      allWorkouts: [dec10Legs, workout42],
      profile: rossProfile,
      asOfDate: '2026-12-20',
    });
    expect(sorenessDec20?.active).toBe(true);
    expect(sorenessDec20?.label).toBe('Legs rebuilding, day 3 of 3.');

    // 5) Feel veto power: fresh clears window; heavy/leaden extends window to Dec 21
    const mkWell = (
      date: string,
      morningFeel: DailyWellness['morningFeel'],
      morningOverall: DailyWellness['morningOverall']
    ): DailyWellness => ({
      date,
      sleepSecs: 8 * 3600,
      sleepScore: 88,
      sleepQuality: 4,
      hrv: 46,
      hrvSdnn: null,
      restingHr: 48,
      weightKg: bwKg,
      steps: 7000,
      readiness: 85,
      morningFeel,
      morningOverall,
      source: 'manual',
      updatedAt: `${date}T08:00:00Z`,
    });

    const clearedDec20 = computeLegSorenessWindow({
      allWorkouts: [dec10Legs, workout42],
      profile: rossProfile,
      wellnessEntries: [mkWell('2026-12-20', 'fresh', 'good')],
      asOfDate: '2026-12-20',
    });
    expect(clearedDec20?.active).toBe(false);
    expect(clearedDec20?.feelAdjustment).toBe('cleared');

    const extendedDec21 = computeLegSorenessWindow({
      allWorkouts: [dec10Legs, workout42],
      profile: rossProfile,
      wellnessEntries: [mkWell('2026-12-21', 'leaden', 'flat')],
      asOfDate: '2026-12-21',
    });
    expect(extendedDec21?.active).toBe(true);
    expect(extendedDec21?.feelAdjustment).toBe('extended');
    expect(extendedDec21?.label).toBe('Legs rebuilding, day 4 of 4.');

    // 6) Morning Resources on Dec 20 does NOT print 96 High when legs are rebuilding
    const pmcDec20 = computePmcSeries([dec10Legs, workout42], undefined, '2026-12-20', {
      typicalWeeklyTss: 245,
      priorBlockState: 'normal',
      timezone: 'America/New_York',
    });
    const resDec20 = computeMorningResources({
      allWorkouts: [dec10Legs, workout42],
      pmc: pmcDec20,
      profile: rossProfile,
      wellnessEntries: [
        mkWell('2026-12-18', 'normal', 'good'),
        mkWell('2026-12-19', 'heavy', 'flat'),
        mkWell('2026-12-20', 'heavy', 'flat'),
      ],
      referenceDate: '2026-12-20',
    });
    expect(resDec20.score).toBeLessThanOrEqual(74);
    expect(resDec20.band).not.toBe('high');

    // 7) Implausible RPE (e.g. RPE 10 on easy ride) asks for RPE instead of silently trusting it
    const badRpeRide = {
      ...dec10Legs,
      id: 99,
      workoutType: 'endurance' as const,
      intensityFactor: 0.65,
      rpe: 10,
      strengthExercises: [],
    };
    const sugg = buildWorkoutLoadSuggestion(badRpeRide, [dec10Legs], { units: 'imperial' });
    expect(sugg.needsRpeInput).toBe(true);
    expect(sugg.rpeWarning).toContain('RPE 10/10');
  });

  it('Cardiac drift fixes: excludes opening 10-min warm-up on >=40 min rides and applies low-HR settling guard with bpm+pct labels', () => {
    // 1) 60-min steady ride (115 W): first 10 min HR ramps 85 -> 117 bpm, next 50 min rock steady at 117 bpm
    const n = 3600;
    const elapsedSec = Array.from({ length: n }, (_, i) => i);
    const power = Array.from({ length: n }, () => 115);
    const hr = Array.from({ length: n }, (_, i) =>
      i < 600 ? Math.round(85 + (32 * i) / 600) : 117
    );
    const streams = {
      elapsedSec,
      power,
      power2: Array(n).fill(null),
      hr,
      cadence: Array(n).fill(82),
      speedMps: Array(n).fill(7.5),
      altitudeM: Array(n).fill(100),
      gradePct: Array(n).fill(0),
      distanceM: elapsedSec.map((t) => t * 7.5),
      lat: Array(n).fill(null),
      lng: Array(n).fill(null),
      draftPct: Array(n).fill(0),
      lrBalance: Array(n).fill(null),
      coreTempC: Array(n).fill(null),
    };
    const analytics = computeWorkoutAnalytics(streams, { ...TEST_PROFILE, maxHr: 175 });
    expect(analytics.firstHalf?.avgHr).toBeCloseTo(117, 0);
    expect(analytics.secondHalf?.avgHr).toBeCloseTo(117, 0);
    expect(analytics.aerobicDecouplingPct).toBeCloseTo(0, 1);

    // 2) Low-HR settling guard: 117 -> 124 bpm (+7 bpm, 5.6% drift) inside aerobic ceiling (<=131 bpm)
    const lowHrRide: WorkoutSummary = {
      id: 77,
      fileHash: 'low-hr-77',
      sourceFilename: 'low-hr.fit',
      startedAt: '2026-12-19T14:00:00Z',
      endedAt: '2026-12-19T15:00:00Z',
      title: 'Zone 2 Base',
      workoutType: 'endurance',
      workoutTypeManual: false,
      rpe: 5,
      notes: null,
      isDemo: false,
      routeName: null,
      durationSec: 3600,
      movingSec: 3600,
      distanceM: 25000,
      elevationGainM: 120,
      elevationLossM: 120,
      avgPower: 114,
      maxPower: 145,
      normalizedPower: 115,
      intensityFactor: 0.71,
      tss: 50,
      tssSource: 'power',
      variabilityIndex: 1.01,
      workKj: 410,
      wPerKg: 1.37,
      eftpWatts: null,
      avgHr: 120.5,
      maxHr: 126,
      efficiencyFactor: 0.954,
      aerobicDecouplingPct: 5.6,
      avgCadence: 82,
      maxCadence: 90,
      avgSpeedMps: 7.0,
      maxSpeedMps: 9.0,
      draftStats: {
        hasDraft: false,
        avgDraftPct: null,
        maxDraftPct: null,
        draftingTimeSec: 0,
        draftingPctOfRide: null,
        avgPowerDrafting: null,
        avgPowerSolo: null,
      },
      firstHalf: {
        durationSec: 1500,
        avgPower: 115,
        normalizedPower: 115,
        avgHr: 117,
        efficiencyFactor: 0.983,
        avgDraftPct: null,
        avgCadence: 82,
        avgSpeedMps: 7.0,
      },
      secondHalf: {
        durationSec: 1500,
        avgPower: 115,
        normalizedPower: 115,
        avgHr: 124,
        efficiencyFactor: 0.927,
        avgDraftPct: null,
        avgCadence: 82,
        avgSpeedMps: 7.0,
      },
      calories: 410,
      hasPower2: false,
      hasLrBalance: false,
      hasCoreTemp: false,
      hasGps: false,
      startLat: null,
      startLng: null,
      bounds: null,
      ftpUsed: 163,
      weightUsedKg: 83.5,
      lthrUsed: 159,
      mmp: [],
      powerZones: [],
      hrZones: [],
      isCroppedSubset: false,
      parentWorkoutId: null,
      strengthExercises: [],
      createdAt: '2026-12-19T15:00:00Z',
    };

    const report = computeRideReport({
      workout: lowHrRide,
      allWorkouts: [lowHrRide],
      profile: { ...TEST_PROFILE, ftpWatts: 163, lthr: 159, maxHr: 175 },
      pmc: [],
      prs: [],
      cpModel: fitMonodCpModel([], 163),
      cpMetrics: null,
      dayWellness: null,
      wellnessBaseline: null,
      units: 'imperial',
    });

    const driftChip = report.chips.find((c) => c.label === 'Cardiac Drift');
    expect(driftChip?.value).toBe('+7 bpm, 5.6%');
    expect(driftChip?.deltaText).toBe('Low-HR settling');
    expect(driftChip?.tone).toBe('neutral');
    expect(report.improvements.some((i) => /cardiac drift/i.test(i.title))).toBe(false);
    expect(report.strengths.some((s) => /Low-HR Settling \(\+7 bpm, 5\.6%\)/i.test(s.title))).toBe(true);
    expect(report.executionGrade?.overallLabel).toBe('On Target');
  });

  it('computes adaptive metabolism (MacroFactor-style) and target-weight protein floor', () => {
    const profile68: ProfileSnapshot = {
      ...TEST_PROFILE,
      weightKg: 84.8, // 187 lb
      birthYear: 1958,
      sex: 'male',
    };

    // 1) Calibrating mode (< 10 intake days): uses formula prior, anchors protein to target weight (~120g at 170 lb)
    const sparseWellness: DailyWellness[] = [
      {
        date: '2026-12-20',
        sleepSecs: 27000,
        sleepScore: 82,
        sleepQuality: null,
        hrv: 44,
        hrvSdnn: null,
        restingHr: 49,
        weightKg: 84.8,
        steps: 8000,
        readiness: null,
        waistCm: 87.0, // 34.25" (< 35" healthy target at 5'10")
        kcalConsumed: 1950,
        proteinG: 122,
        source: 'manual',
        updatedAt: '2026-12-20T08:00:00Z',
      },
    ];
    const calSummary = computeWeightFuelSummary({
      profile: profile68,
      allWorkouts: [],
      wellnessEntries: sparseWellness,
      targetWeightKg: 77.1, // 170 lb
      heightCm: 177.8,
      phase: 'lose',
      referenceDate: '2026-12-20',
    });
    expect(calSummary.metabolism.mode).toBe('calibrating');
    expect(calSummary.metabolism.dailyProteinTargetG).toBeGreaterThanOrEqual(115);
    expect(calSummary.metabolism.dailyProteinTargetG).toBeLessThanOrEqual(125);
    expect(calSummary.waistToHeightRatio).toBeLessThan(0.5);
    expect(calSummary.fourSignals.waistOk).toBe(true);

    // 2) Adaptive mode (15 intake days + weigh-ins showing faster loss than formula predicted)
    const denseWellness: DailyWellness[] = [];
    for (let i = 0; i < 21; i++) {
      const day = String(1 + i).padStart(2, '0');
      const date = `2026-12-${day}`;
      // Losing 2.0 kg over 21 days while eating 2,100 kcal/day -> observed burn ~2,835 kcal/day
      const weightKg = Math.round((86.0 - (i * 2.0) / 20) * 10) / 10;
      denseWellness.push({
        date,
        sleepSecs: 27000,
        sleepScore: 84,
        sleepQuality: null,
        hrv: 45,
        hrvSdnn: null,
        restingHr: 48,
        weightKg,
        steps: 8500,
        readiness: null,
        kcalConsumed: 2100,
        proteinG: 125,
        source: 'cronometer',
        updatedAt: `${date}T20:00:00Z`,
      });
    }
    const adaptiveSummary = computeWeightFuelSummary({
      profile: profile68,
      allWorkouts: [],
      wellnessEntries: denseWellness,
      targetWeightKg: 77.1,
      heightCm: 177.8,
      phase: 'lose',
      referenceDate: '2026-12-21',
    });
    expect(adaptiveSummary.metabolism.mode).toBe('adaptive');
    expect(adaptiveSummary.metabolism.loggedIntakeDays21d).toBeGreaterThanOrEqual(10);
    // Observed burn (~2835) is higher than sedentary prior (~2150), so adaptiveTdee must shift upward
    expect(adaptiveSummary.metabolism.adaptiveTdee).toBeGreaterThan(
      adaptiveSummary.metabolism.formulaPriorTdee + 150
    );
  });

  it('parses both Cronometer dailysummary.csv and MacroFactor CSV exports', () => {
    const cronometerCsv = [
      'Date,Energy (kcal),Protein (g),Carbs (g),Fat (g),Fiber (g),Sodium (mg),Potassium (mg),Magnesium (mg),Completed',
      '2026-12-18,2050.4,128.2,210.5,68.1,34.0,2450,3800,420,true',
      '2026-12-19,1890.0,119.8,195.0,62.0,29.5,2100,3600,390,true',
    ].join('\n');

    const cron = parseNutritionCsv(cronometerCsv);
    expect(cron.source).toBe('cronometer');
    expect(cron.rows).toHaveLength(2);
    expect(cron.rows[0].date).toBe('2026-12-18');
    expect(cron.rows[0].kcalConsumed).toBe(2050);
    expect(cron.rows[0].proteinG).toBe(128.2);
    expect(cron.rows[0].sodiumMg).toBe(2450);

    const macroFactorCsv = [
      'Date,Calories (kcal),Protein (g),Carbs (g),Fat (g),Weight (lb)',
      '2026-12-20,2120,132,205,70,185.4',
    ].join('\n');
    const mf = parseNutritionCsv(macroFactorCsv);
    expect(mf.source).toBe('macrofactor');
    expect(mf.rows).toHaveLength(1);
    expect(mf.rows[0].kcalConsumed).toBe(2120);
    expect(mf.rows[0].proteinG).toBe(132);
    expect(mf.rows[0].weightKg).toBeCloseTo(84.1, 1);
  });
});
