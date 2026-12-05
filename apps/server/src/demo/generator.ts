import { createHash } from 'node:crypto';
import type {
  ProfileSnapshot,
  WorkoutLap,
  WorkoutStreams,
  WorkoutSummary,
  WorkoutType,
} from '@velolab/shared';
import { computeWorkoutAnalytics } from '../analytics/metrics.js';
import type { NewWorkoutInput, VeloDatabase } from '../db/database.js';

interface RouteWaypoint {
  lat: number;
  lng: number;
  altM: number;
}

interface VirtualRouteTemplate {
  id: string;
  name: string;
  region: string;
  waypoints: RouteWaypoint[];
}

export const DEMO_ROUTES: readonly VirtualRouteTemplate[] = [
  {
    id: 'alpe-dhuez',
    name: "Alpe d'Huez — 21 Switchbacks",
    region: 'Isère, France',
    waypoints: [
      { lat: 45.0554, lng: 6.0308, altM: 744 },
      { lat: 45.0602, lng: 6.0365, altM: 880 },
      { lat: 45.0641, lng: 6.0389, altM: 1020 },
      { lat: 45.0679, lng: 6.0442, altM: 1185 },
      { lat: 45.0728, lng: 6.0478, altM: 1340 },
      { lat: 45.0785, lng: 6.0531, altM: 1510 },
      { lat: 45.0846, lng: 6.0598, altM: 1685 },
      { lat: 45.0912, lng: 6.0684, altM: 1850 },
    ],
  },
  {
    id: 'sa-calobra',
    name: 'Sa Calobra — Coll dels Reis',
    region: 'Mallorca, Spain',
    waypoints: [
      { lat: 39.8511, lng: 2.7995, altM: 18 },
      { lat: 39.8473, lng: 2.8048, altM: 140 },
      { lat: 39.8439, lng: 2.8095, altM: 285 },
      { lat: 39.8398, lng: 2.8129, altM: 420 },
      { lat: 39.8351, lng: 2.8142, altM: 540 },
      { lat: 39.8305, lng: 2.8165, altM: 625 },
      { lat: 39.8264, lng: 2.8184, altM: 682 },
    ],
  },
  {
    id: 'stelvio',
    name: 'Passo dello Stelvio (Prato)',
    region: 'South Tyrol, Italy',
    waypoints: [
      { lat: 46.6175, lng: 10.5912, altM: 915 },
      { lat: 46.5924, lng: 10.5561, altM: 1210 },
      { lat: 46.5698, lng: 10.5252, altM: 1560 },
      { lat: 46.5561, lng: 10.5061, altM: 1890 },
      { lat: 46.5442, lng: 10.4834, altM: 2215 },
      { lat: 46.5356, lng: 10.4671, altM: 2490 },
      { lat: 46.5286, lng: 10.4533, altM: 2758 },
    ],
  },
  {
    id: 'box-hill',
    name: 'Box Hill & Surrey Lanes Loop',
    region: 'Surrey, UK',
    waypoints: [
      { lat: 51.2392, lng: -0.3245, altM: 65 },
      { lat: 51.2485, lng: -0.3182, altM: 112 },
      { lat: 51.2554, lng: -0.3091, altM: 188 },
      { lat: 51.2641, lng: -0.2952, altM: 145 },
      { lat: 51.2698, lng: -0.3145, altM: 98 },
      { lat: 51.2584, lng: -0.3358, altM: 82 },
      { lat: 51.2452, lng: -0.3341, altM: 71 },
      { lat: 51.2392, lng: -0.3245, altM: 65 },
    ],
  },
  {
    id: 'marin-headlands',
    name: 'Marin Headlands & Hawk Hill',
    region: 'California, USA',
    waypoints: [
      { lat: 37.8324, lng: -122.4795, altM: 48 },
      { lat: 37.8305, lng: -122.4872, altM: 135 },
      { lat: 37.8271, lng: -122.4991, altM: 281 },
      { lat: 37.8264, lng: -122.5125, altM: 120 },
      { lat: 37.8302, lng: -122.5284, altM: 24 },
      { lat: 37.8398, lng: -122.5142, altM: 75 },
      { lat: 37.8351, lng: -122.4932, altM: 62 },
      { lat: 37.8324, lng: -122.4795, altM: 48 },
    ],
  },
  {
    id: 'mont-ventoux',
    name: 'Mont Ventoux from Bédoin',
    region: 'Provence, France',
    waypoints: [
      { lat: 44.1232, lng: 5.1799, altM: 302 },
      { lat: 44.1342, lng: 5.2064, altM: 540 },
      { lat: 44.1489, lng: 5.2335, altM: 940 },
      { lat: 44.1605, lng: 5.2528, altM: 1380 },
      { lat: 44.1682, lng: 5.2665, altM: 1650 },
      { lat: 44.1736, lng: 5.2788, altM: 1909 },
    ],
  },
];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function interpolateRoute(
  route: VirtualRouteTemplate,
  progress01: number
): { lat: number; lng: number; altM: number } {
  const pts = route.waypoints;
  const clamped = Math.max(0, Math.min(1, progress01));
  const scaled = clamped * (pts.length - 1);
  const idx = Math.min(Math.floor(scaled), pts.length - 2);
  const frac = scaled - idx;
  const a = pts[idx];
  const b = pts[idx + 1];
  // Smooth micro-curves using sine wave lateral offset so routes look natural
  const curve = Math.sin(progress01 * Math.PI * 10) * 0.0008;
  return {
    lat: a.lat + (b.lat - a.lat) * frac + curve,
    lng: a.lng + (b.lng - a.lng) * frac - curve * 0.7,
    altM: a.altM + (b.altM - a.altM) * frac,
  };
}

interface DemoWorkoutPlan {
  daysAgo: number;
  routeIdx: number;
  title: string;
  workoutType: WorkoutType;
  durationSec: number;
  targetIf: number;
  isGroupDraft: boolean;
  isBreakthrough?: boolean;
  rpe: number;
  notes: string;
}

function buildDemoSchedule(): DemoWorkoutPlan[] {
  return [
    { daysAgo: 58, routeIdx: 3, title: 'Base Spin — Surrey Lanes', workoutType: 'endurance', durationSec: 3600, targetIf: 0.71, isGroupDraft: true, rpe: 5, notes: 'Smooth Z2 opener to kick off the block. Kept cadence high.' },
    { daysAgo: 56, routeIdx: 4, title: 'Tempo Loops — Marin Headlands', workoutType: 'tempo', durationSec: 3900, targetIf: 0.80, isGroupDraft: false, rpe: 6, notes: 'Steady tempo on Hawk Hill, felt strong on the descents.' },
    { daysAgo: 54, routeIdx: 3, title: 'Recovery Flush — Box Hill Flats', workoutType: 'recovery', durationSec: 2400, targetIf: 0.58, isGroupDraft: true, rpe: 3, notes: 'Easy legs, sat in the pacer group slipstream.' },
    { daysAgo: 52, routeIdx: 1, title: 'Sweet Spot 3×12m — Sa Calobra', workoutType: 'sweet_spot', durationSec: 4200, targetIf: 0.86, isGroupDraft: false, rpe: 7, notes: 'Nailed all three 12-minute blocks around 90% FTP.' },
    { daysAgo: 49, routeIdx: 0, title: "Alpine Endurance — Alpe d'Huez", workoutType: 'climbing', durationSec: 4800, targetIf: 0.82, isGroupDraft: false, rpe: 7, notes: 'Paced the 21 switchbacks steadily; low cardiac drift.' },
    { daysAgo: 47, routeIdx: 3, title: 'Biketerra Pacer Group Ride', workoutType: 'endurance', durationSec: 3900, targetIf: 0.74, isGroupDraft: true, rpe: 5, notes: 'Great pack riding — saved lots of watts in the draft.' },
    { daysAgo: 45, routeIdx: 4, title: 'VO2max 5×4m — Hawk Hill Repeats', workoutType: 'vo2max', durationSec: 3300, targetIf: 0.91, isGroupDraft: false, rpe: 9, notes: 'Brutal 4-minute intervals at 112% FTP. Legs burning by #5.' },
    { daysAgo: 43, routeIdx: 3, title: 'Coffee Spin Recovery', workoutType: 'recovery', durationSec: 2100, targetIf: 0.57, isGroupDraft: true, rpe: 3, notes: 'Active recovery spin after VO2 day.' },
    { daysAgo: 41, routeIdx: 5, title: 'Long Base Climb — Mont Ventoux', workoutType: 'climbing', durationSec: 5400, targetIf: 0.79, isGroupDraft: false, rpe: 7, notes: '90-minute steady grind up Ventoux from Bédoin.' },
    { daysAgo: 38, routeIdx: 1, title: 'Mallorca Threshold Cruise', workoutType: 'threshold', durationSec: 3900, targetIf: 0.91, isGroupDraft: false, rpe: 8, notes: '2×20m at threshold — breathing controlled.' },
    { daysAgo: 36, routeIdx: 3, title: 'Biketerra Wednesday Crit Race', workoutType: 'race', durationSec: 3000, targetIf: 0.95, isGroupDraft: true, rpe: 9, notes: 'Fast pack race! Surged out of every corner and sprinted top-5.' },
    { daysAgo: 34, routeIdx: 4, title: 'Z2 Aerobic Durability Check', workoutType: 'endurance', durationSec: 4500, targetIf: 0.72, isGroupDraft: true, rpe: 5, notes: 'Super low decoupling (<3%) — aerobic base is clearly improving.' },
    { daysAgo: 31, routeIdx: 2, title: 'Big Vertical Day — Passo dello Stelvio', workoutType: 'climbing', durationSec: 5700, targetIf: 0.83, isGroupDraft: false, rpe: 8, notes: 'Epic alpine climb to 2,758m. Fueled 80g carbs/hr.' },
    // Recovery week
    { daysAgo: 28, routeIdx: 3, title: 'Deload Easy Spin', workoutType: 'recovery', durationSec: 2400, targetIf: 0.59, isGroupDraft: true, rpe: 3, notes: 'Start of recovery week — keeping legs loose.' },
    { daysAgo: 26, routeIdx: 4, title: 'Deload Endurance + Openers', workoutType: 'endurance', durationSec: 3000, targetIf: 0.70, isGroupDraft: true, rpe: 4, notes: 'Short Z2 with three 30s sprints to keep snap.' },
    { daysAgo: 23, routeIdx: 1, title: 'Sa Calobra Sweet Spot Progression', workoutType: 'sweet_spot', durationSec: 4500, targetIf: 0.87, isGroupDraft: false, rpe: 7, notes: 'Fresh legs after recovery week! EF jumped nicely.' },
    { daysAgo: 21, routeIdx: 3, title: 'Fast Pack Tempo — Surrey', workoutType: 'tempo', durationSec: 3900, targetIf: 0.82, isGroupDraft: true, rpe: 6, notes: 'Rode in the front group with strong draft efficiency.' },
    { daysAgo: 19, routeIdx: 4, title: 'VO2max Micro-Bursts 3×10m', workoutType: 'vo2max', durationSec: 3600, targetIf: 0.92, isGroupDraft: false, rpe: 9, notes: '40/20s on Hawk Hill — punchy power felt snappy.' },
    { daysAgo: 16, routeIdx: 0, title: "Alpe d'Huez — Breakthrough Tempo-Threshold", workoutType: 'climbing', durationSec: 4200, targetIf: 0.93, isGroupDraft: false, rpe: 8, isBreakthrough: true, notes: 'Huge PR up the Alpe! Held above FTP for the final 20 minutes.' },
    { daysAgo: 14, routeIdx: 3, title: 'Recovery Spin w/ Pacer Bot', workoutType: 'recovery', durationSec: 2400, targetIf: 0.58, isGroupDraft: true, rpe: 3, notes: 'Spinning out the Alpe climb.' },
    { daysAgo: 12, routeIdx: 5, title: 'Ventoux Aerobic Endurance', workoutType: 'endurance', durationSec: 5100, targetIf: 0.74, isGroupDraft: false, rpe: 6, notes: 'Long steady aerobic volume; HR stayed super calm.' },
    { daysAgo: 9, routeIdx: 3, title: 'Biketerra Friday Night Virtual Race', workoutType: 'race', durationSec: 3300, targetIf: 0.96, isGroupDraft: true, rpe: 9, notes: 'Tactical pack race — averaged 26% draft before launching 15s sprint.' },
    { daysAgo: 7, routeIdx: 1, title: 'Sa Calobra Threshold Repeats', workoutType: 'threshold', durationSec: 4200, targetIf: 0.90, isGroupDraft: false, rpe: 8, notes: 'Dialed-in threshold pacing, VI right at 1.03.' },
    { daysAgo: 5, routeIdx: 4, title: 'Coastal Endurance — Marin', workoutType: 'endurance', durationSec: 4200, targetIf: 0.73, isGroupDraft: true, rpe: 5, notes: 'Smooth endurance spin with a fast mid-ride draft group.' },
    { daysAgo: 3, routeIdx: 2, title: 'Stelvio Sweet Spot Climb', workoutType: 'sweet_spot', durationSec: 4800, targetIf: 0.86, isGroupDraft: false, rpe: 7, notes: 'Strong sustained W/kg all the way to the summit.' },
    { daysAgo: 1, routeIdx: 3, title: 'Pre-Test Openers & Pack Cruise', workoutType: 'tempo', durationSec: 3000, targetIf: 0.78, isGroupDraft: true, rpe: 6, notes: 'Feeling sharp and aerobically efficient heading into the weekend.' },
  ];
}

function synthesizeDemoRide(
  plan: DemoWorkoutPlan,
  profile: ProfileSnapshot,
  seed: number,
  nowMs: number
): { summary: NewWorkoutInput; streams: WorkoutStreams; laps: WorkoutLap[] } {
  const rand = mulberry32(seed);
  const route = DEMO_ROUTES[plan.routeIdx];
  const n = plan.durationSec;

  const startDate = new Date(nowMs - plan.daysAgo * 86400 * 1000);
  startDate.setUTCHours(13 + (seed % 6), (seed * 7) % 50, 0, 0);
  const startedAt = startDate.toISOString();
  const endedAt = new Date(startDate.getTime() + n * 1000).toISOString();

  const elapsedSec = new Array<number>(n);
  const power = new Array<number | null>(n);
  const power2 = new Array<number | null>(n);
  const hr = new Array<number | null>(n);
  const cadence = new Array<number | null>(n);
  const speedMps = new Array<number | null>(n);
  const altitudeM = new Array<number | null>(n);
  const gradePct = new Array<number | null>(n);
  const distanceM = new Array<number | null>(n);
  const lat = new Array<number | null>(n);
  const lng = new Array<number | null>(n);
  const draftPct = new Array<number | null>(n);
  const lrBalance = new Array<number | null>(n);
  const coreTempC = new Array<number | null>(n);

  const ftp = profile.ftpWatts;
  const baseTargetW = ftp * plan.targetIf;
  let currentHr = profile.restingHr + 38;
  let totalDist = 0;
  let prevAlt = route.waypoints[0].altM;

  // Slightly better aerobic efficiency later in the 60-day block
  const fitnessProgress = (60 - plan.daysAgo) / 60; // 0 -> 1

  for (let i = 0; i < n; i++) {
    elapsedSec[i] = i;
    const frac = i / Math.max(1, n - 1);

    // Structured workout power profile
    let p = baseTargetW;
    if (i < 360) {
      // 6-min warmup ramp
      p = ftp * (0.48 + (plan.targetIf - 0.48) * (i / 360));
    } else if (i > n - 240) {
      // 4-min cooldown
      p = ftp * (0.55 - 0.12 * ((i - (n - 240)) / 240));
    } else if (plan.isBreakthrough && i >= n - 1500 && i < n - 300) {
      // 20-minute breakthrough push at ~109% FTP -> eFTP > current FTP
      p = ftp * 1.09 + Math.sin(i / 25) * 10;
    } else if (plan.workoutType === 'vo2max') {
      const block = (i - 360) % 420;
      p = block < 240 ? ftp * 1.14 : ftp * 0.56;
    } else if (plan.workoutType === 'sweet_spot') {
      const block = (i - 360) % 900;
      p = block < 720 ? ftp * 0.90 : ftp * 0.58;
    } else if (plan.workoutType === 'race') {
      // Punchy surges + final sprint
      const surge = Math.sin(i / 45) > 0.78 ? ftp * 0.32 : 0;
      const sprint = i >= n - 270 && i < n - 252 ? ftp * 1.45 : 0;
      p = baseTargetW * 0.92 + surge + sprint;
    } else {
      // Natural terrain undulations
      p = baseTargetW * (1 + 0.08 * Math.sin(i / 110));
    }

    // Add realistic micro-noise
    p = Math.max(0, Math.round(p + (rand() - 0.5) * 18));
    power[i] = p;
    power2[i] = null;

    // Biketerra Draft %
    let dPct: number | null = null;
    if (plan.isGroupDraft) {
      const inPack = Math.sin(i / 90 + seed) > -0.35;
      dPct = inPack
        ? Math.max(0, Math.min(48, Math.round((22 + Math.sin(i / 23) * 11 + (rand() - 0.5) * 8) * 10) / 10))
        : Math.max(0, Math.round((rand() * 5) * 10) / 10);
    } else {
      // Solo ride occasionally passes someone briefly
      dPct = rand() > 0.96 ? Math.round(rand() * 12 * 10) / 10 : 0;
    }
    draftPct[i] = dPct;

    // Route position & elevation
    const pos = interpolateRoute(route, frac);
    lat[i] = Math.round(pos.lat * 1e6) / 1e6;
    lng[i] = Math.round(pos.lng * 1e6) / 1e6;
    const alt = Math.round((pos.altM + Math.sin(i / 35) * 1.2) * 10) / 10;
    altitudeM[i] = alt;

    // Realistic speed based on power, gradient, and draft
    const rawAltStep = alt - prevAlt;
    const estGrade = i > 0 ? Math.max(-10, Math.min(14, (rawAltStep / 6.5) * 100)) : 0;
    gradePct[i] = Math.round(estGrade * 10) / 10;

    const draftBoost = 1 + ((dPct ?? 0) / 100) * 0.22;
    const gradeFactor = Math.max(0.32, 1 - estGrade * 0.068);
    const spd = Math.max(2.2, Math.min(18.5, Math.cbrt(Math.max(40, p) / 0.22) * gradeFactor * draftBoost * 0.88));
    speedMps[i] = Math.round(spd * 100) / 100;
    totalDist += spd;
    distanceM[i] = Math.round(totalDist * 10) / 10;
    prevAlt = alt;

    // Realistic Heart Rate with physiological lag + slight cardiac drift
    const driftBpm = frac * (plan.workoutType === 'race' ? 7 : 3.8 - fitnessProgress * 1.4);
    const targetHr =
      profile.restingHr +
      (profile.lthr - profile.restingHr) * (0.28 + 0.72 * (p / Math.max(120, ftp))) -
      fitnessProgress * 3.5 +
      driftBpm;
    currentHr = currentHr + (targetHr - currentHr) * 0.035 + (rand() - 0.5) * 0.6;
    hr[i] = Math.round(Math.max(profile.restingHr + 15, Math.min(profile.maxHr - 2, currentHr)));

    // Cadence correlated with gradient & effort
    const baseCad = estGrade > 5 ? 77 : plan.workoutType === 'recovery' ? 88 : 85;
    cadence[i] = p > 20 ? Math.round(baseCad + (rand() - 0.5) * 7 + (p > ftp ? 4 : 0)) : 0;

    lrBalance[i] = null;
    coreTempC[i] = null;
  }

  const streams: WorkoutStreams = {
    elapsedSec,
    power,
    power2,
    hr,
    cadence,
    speedMps,
    altitudeM,
    gradePct,
    distanceM,
    lat,
    lng,
    draftPct,
    lrBalance,
    coreTempC,
  };

  const analytics = computeWorkoutAnalytics(streams, profile);

  // Build 3-5 clean laps (Warmup, Main Set splits, Cooldown)
  const lapBoundaries = [0, 360, Math.floor(n * 0.45), Math.floor(n * 0.75), Math.max(n - 240, 361), n];
  const uniqueBounds = Array.from(new Set(lapBoundaries)).sort((a, b) => a - b);
  const laps: WorkoutLap[] = [];
  for (let li = 0; li < uniqueBounds.length - 1; li++) {
    const s = uniqueBounds[li];
    const e = uniqueBounds[li + 1];
    if (e - s < 30) continue;
    let pSum = 0;
    let pMax = 0;
    let hSum = 0;
    let hMax = 0;
    let cSum = 0;
    let cCnt = 0;
    let dSum = 0;
    for (let k = s; k < e; k++) {
      const pw = power[k] ?? 0;
      pSum += pw;
      if (pw > pMax) pMax = pw;
      const hv = hr[k] ?? 0;
      hSum += hv;
      if (hv > hMax) hMax = hv;
      if ((cadence[k] ?? 0) > 0) {
        cSum += cadence[k] ?? 0;
        cCnt++;
      }
      dSum += draftPct[k] ?? 0;
    }
    const dur = e - s;
    const dist = Math.max(0, (distanceM[e - 1] ?? 0) - (distanceM[s] ?? 0));
    laps.push({
      lapIndex: laps.length + 1,
      startSec: s,
      endSec: e,
      durationSec: dur,
      distanceM: Math.round(dist * 10) / 10,
      avgPower: Math.round((pSum / dur) * 10) / 10,
      normalizedPower: Math.round((pSum / dur) * 10.3) / 10,
      maxPower: pMax,
      avgHr: Math.round((hSum / dur) * 10) / 10,
      maxHr: hMax,
      avgCadence: cCnt > 0 ? Math.round((cSum / cCnt) * 10) / 10 : null,
      avgSpeedMps: Math.round((dist / dur) * 100) / 100,
      elevationGainM: Math.max(0, Math.round((altitudeM[e - 1] ?? 0) - (altitudeM[s] ?? 0))),
      avgDraftPct: Math.round((dSum / dur) * 10) / 10,
    });
  }

  const fileHash = createHash('sha256')
    .update(`velolab-demo-v1:${plan.daysAgo}:${plan.title}:${route.id}`)
    .digest('hex');

  const summary: NewWorkoutInput = {
    fileHash,
    sourceFilename: `biketerra_${route.id}_d${plan.daysAgo}.fit`,
    startedAt,
    endedAt,
    title: plan.title,
    workoutType: plan.workoutType,
    workoutTypeManual: false,
    rpe: plan.rpe,
    notes: plan.notes,
    isDemo: true,
    routeName: `${route.name} (${route.region})`,
    durationSec: analytics.durationSec,
    movingSec: analytics.movingSec,
    distanceM: analytics.distanceM,
    elevationGainM: analytics.elevationGainM,
    elevationLossM: analytics.elevationLossM,
    avgPower: analytics.avgPower,
    maxPower: analytics.maxPower,
    normalizedPower: analytics.normalizedPower,
    intensityFactor: analytics.intensityFactor,
    tss: analytics.tss,
    tssSource: analytics.tssSource,
    variabilityIndex: analytics.variabilityIndex,
    workKj: analytics.workKj,
    wPerKg: analytics.wPerKg,
    eftpWatts: analytics.eftpWatts,
    avgHr: analytics.avgHr,
    maxHr: analytics.maxHr,
    efficiencyFactor: analytics.efficiencyFactor,
    aerobicDecouplingPct: analytics.aerobicDecouplingPct,
    avgCadence: analytics.avgCadence,
    maxCadence: analytics.maxCadence,
    avgSpeedMps: analytics.avgSpeedMps,
    maxSpeedMps: analytics.maxSpeedMps,
    draftStats: analytics.draftStats,
    firstHalf: analytics.firstHalf,
    secondHalf: analytics.secondHalf,
    calories: analytics.workKj !== null ? Math.round(analytics.workKj) : null,
    hasPower2: false,
    hasLrBalance: false,
    hasCoreTemp: false,
    hasGps: analytics.hasGps,
    startLat: analytics.startLat,
    startLng: analytics.startLng,
    bounds: analytics.bounds,
    ftpUsed: profile.ftpWatts,
    weightUsedKg: profile.weightKg,
    lthrUsed: profile.lthr,
    mmp: analytics.mmp,
    powerZones: analytics.powerZones,
    hrZones: analytics.hrZones,
    isCroppedSubset: false,
    parentWorkoutId: null,
    strengthExercises: [],
  };

  return { summary, streams, laps };
}

/**
 * Populates the database with a realistic 60-day Biketerra virtual training season.
 * Idempotent: clears any prior demo rides first while keeping all real user rides untouched.
 */
export function seedDemoSeason(db: VeloDatabase, referenceDate = new Date()): WorkoutSummary[] {
  db.deleteDemoWorkouts();

  const nowMs = referenceDate.getTime();
  const snapshots = db.listProfileSnapshots();
  if (snapshots.length <= 1) {
    const startSnapDate = new Date(nowMs - 65 * 86400 * 1000).toISOString().slice(0, 10);
    const midSnapDate = new Date(nowMs - 25 * 86400 * 1000).toISOString().slice(0, 10);
    db.createProfileSnapshot({
      effectiveDate: startSnapDate,
      ftpWatts: 245,
      weightKg: 76.0,
      maxHr: 188,
      restingHr: 54,
      lthr: 170,
      notes: 'Base block starting test',
    });
    db.createProfileSnapshot({
      effectiveDate: midSnapDate,
      ftpWatts: 255,
      weightKg: 74.8,
      maxHr: 188,
      restingHr: 52,
      lthr: 171,
      notes: 'Mid-block FTP bump (+10 W) & weight drop',
    });
  }

  const schedule = buildDemoSchedule();
  const inserted: WorkoutSummary[] = [];

  for (let idx = 0; idx < schedule.length; idx++) {
    const plan = schedule[idx];
    const rideDate = new Date(nowMs - plan.daysAgo * 86400 * 1000).toISOString().slice(0, 10);
    const profile = db.getProfileForDate(rideDate);
    const { summary, streams, laps } = synthesizeDemoRide(plan, profile, 4201 + idx * 97, nowMs);
    inserted.push(db.insertWorkout(summary, streams, laps));
  }

  return inserted;
}
