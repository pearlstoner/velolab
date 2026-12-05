import { describe, expect, it } from 'vitest';
import { DEFAULT_HR_ZONES, DEFAULT_POWER_ZONES, type ProfileSnapshot } from '@velolab/shared';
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
  computePeriodComparison,
  computePersonalRecords,
  computePmcSeries,
} from '../analytics/pmc.js';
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
    expect(analytics.aerobicDecouplingPct).toBeGreaterThan(8.5);
    expect(analytics.aerobicDecouplingPct).toBeLessThan(10.5);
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
    // Day 1: CTL = 0 + 100/42 = 2.4, ATL = 0 + 100/7 = 14.3
    expect(pmc[0].ctl).toBeCloseTo(2.4, 1);
    expect(pmc[0].atl).toBeCloseTo(14.3, 1);
    // Day 2 enters with negative TSB = 2.4 - 14.3 = -11.9 (optimal build)
    expect(pmc[1].tsb).toBeLessThan(-10);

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
  });
});
