import {
  DEFAULT_HR_ZONES,
  DEFAULT_POWER_ZONES,
  ageFromBirthYear,
  computeZoneRanges,
  getAgeBracket,
  type DailyWellness,
  type MuscleGroup,
  type NextSessionPrescription,
  type NextWorkoutRecommendation,
  type PmcPoint,
  type ProfileSnapshot,
  type WeeklyPlanDay,
  type WeeklyPlanSummary,
  type WellnessBaseline,
  type WorkoutSummary,
} from '@velolab/shared';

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

function daysBetween(earlierIsoDate: string, laterIsoDate: string): number {
  const a = new Date(`${earlierIsoDate.slice(0, 10)}T00:00:00Z`).getTime();
  const b = new Date(`${laterIsoDate.slice(0, 10)}T00:00:00Z`).getTime();
  return Math.round((b - a) / 86400000);
}

function isHardRide(w: WorkoutSummary): boolean {
  return (
    (w.intensityFactor ?? 0) >= 0.85 ||
    (w.tss ?? 0) >= 85 ||
    w.workoutType === 'threshold' ||
    w.workoutType === 'vo2max' ||
    w.workoutType === 'race'
  );
}

const STOP_CRITERIA_NOTE =
  'Stop immediately for chest pressure, pain radiating to jaw/arm, disproportionate breathlessness, or dizziness. Vigorous intervals assume cardiologist awareness of your training intensity and a gradual build.';

const COOLING_NOTE =
  'Indoor heat drives cardiac drift — run a strong fan and hydrate with electrolytes on rides over 45 min.';

/**
 * Deterministic, Masters-aware next-session recommender combining 7-day cycling load,
 * hard-day spacing, PMC state (with cold-start warm-up guard), overnight Sleep/HRV/RHR,
 * LT1 talk-test anchors, safety guardrails, and recent strength muscle-group balance.
 */
export function computeNextWorkoutRecommendation(params: {
  allWorkouts: WorkoutSummary[];
  pmc: PmcPoint[];
  profile: ProfileSnapshot;
  wellnessEntries?: DailyWellness[];
  wellnessBaseline?: WellnessBaseline | null;
  referenceDate?: string;
}): NextWorkoutRecommendation {
  const {
    allWorkouts,
    pmc,
    profile,
    wellnessEntries = [],
    wellnessBaseline = null,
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

  // Source all power & HR ranges directly from the rider's active profile zones (single source of truth)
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
  const hrZ3 = hrZones[2];
  const hrZ4 = hrZones[3];

  const pct = (v: number | null | undefined, fallback: number) =>
    Math.round((v ?? fallback) * 100);

  // LT1 talk-test anchor overrides for Zone 2 ceiling (never prescribes an HR floor!)
  const lt1Power = profile.lt1PowerWatts ?? null;
  const lt1Hr = profile.lt1HrBpm ?? null;
  const z2PowerCeiling = lt1Power ?? (pZ2.maxVal ?? Math.round(ftp * 0.75));
  const z2PowerFloor = lt1Power
    ? Math.max(pZ2.minVal, Math.round(lt1Power * 0.84))
    : pZ2.minVal;
  const z2HrCap = lt1Hr ?? (hrZ2.maxVal ?? Math.round(lthr * 0.89));
  const easyHrCap =
    lt1Hr != null
      ? Math.min(hrZ1.maxVal ?? 120, Math.max(100, lt1Hr - 5))
      : (hrZ1.maxVal ?? Math.round(lthr * 0.81));

  // History span & PMC warm-up check (matches Trend Coach)
  let historySpanDays = 0;
  if (nonCropped.length >= 2) {
    historySpanDays = daysBetween(
      nonCropped[0].startedAt.slice(0, 10),
      nonCropped[nonCropped.length - 1].startedAt.slice(0, 10)
    );
  }
  const pmcCalibrating =
    latestPmc != null && (latestPmc.ctl < 15 || historySpanDays < 21);
  const weeksToCalibratePmc = pmcCalibrating
    ? Math.max(1, Math.ceil(Math.max(0, 21 - historySpanDays) / 7))
    : 0;

  // 7-day lookback workouts
  const lookbackDays = 7;
  const recentAll = nonCropped.filter((w) => {
    const diff = daysBetween(w.startedAt.slice(0, 10), asOfDate);
    return diff >= 0 && diff <= lookbackDays;
  });

  const cyclingAll = nonCropped.filter(
    (w) => w.workoutType !== 'strength' && w.workoutType !== 'hike'
  );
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
    recentTss7d += r.tss ?? 0;
    for (const z of r.powerZones) {
      if (z.zone === 2) recentZ2Sec += z.seconds;
      if (z.zone >= 4) recentZ4PlusSec += z.seconds;
    }
  }
  const recentZ2Hours = recentZ2Sec / 3600;
  const recentZ4PlusMin = recentZ4PlusSec / 60;

  // Overnight wellness signals
  const sleepAvg7d = wellnessBaseline?.sleepAvg7d ?? null;
  const latestSleep = wellnessBaseline?.latestSleepHours ?? null;
  const hrvStatus = wellnessBaseline?.hrvStatus ?? 'unknown';
  const latestHrv = wellnessBaseline?.latestHrv ?? null;
  const hrvBandLow = wellnessBaseline?.hrvBandLow ?? null;
  const rhrElevated =
    wellnessBaseline?.latestRestingHr != null &&
    wellnessBaseline?.rhrAvg30d != null &&
    wellnessBaseline.latestRestingHr >= wellnessBaseline.rhrAvg30d + 3;

  const recentHrvEntries = [...wellnessEntries]
    .filter((w) => w.hrv != null)
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .slice(-3);
  const recentLowHrvDays =
    hrvBandLow != null
      ? recentHrvEntries.filter((w) => w.hrv! < hrvBandLow).length
      : 0;

  const sleepShort7d = sleepAvg7d != null && sleepAvg7d < 6.5;
  const wellnessStrained =
    recentLowHrvDays >= 2 ||
    (hrvStatus === 'below' && (sleepShort7d || rhrElevated));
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

  // Overall readiness state
  type ReadinessState = 'strained' | 'cautious' | 'ready' | 'primed';
  let readinessState: ReadinessState = 'ready';
  if (wellnessStrained || tsbDeep) {
    readinessState = 'strained';
  } else if (
    tsbModerateFatigue ||
    hrvStatus === 'below' ||
    (sleepAvg7d != null && sleepAvg7d < 6.2) ||
    (isMasters50 && daysSinceLastHardRide != null && daysSinceLastHardRide <= 1)
  ) {
    readinessState = 'cautious';
  } else if (
    (wellnessStrong || hrvStatus === 'unknown') &&
    (daysSinceLastHardRide == null || daysSinceLastHardRide >= (isMasters50 ? 2 : 1)) &&
    (pmcCalibrating || latestPmc == null || latestPmc.tsb >= -8)
  ) {
    readinessState = 'primed';
  }

  const readinessLabel =
    readinessState === 'strained'
      ? 'Recovery Priority'
      : readinessState === 'cautious'
        ? 'Keep It Aerobic / Easy'
        : readinessState === 'primed'
          ? 'Primed for Quality Work'
          : 'Ready for Steady Training';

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
    if (tsbDeep && latestPmc) {
      reasons.push(`Form (TSB ${latestPmc.tsb.toFixed(1)}) is deep in the fatigue zone.`);
    }
    if (wellnessStrained) {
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

    const suggestFullRest = daysSinceLastRide != null && daysSinceLastRide <= 1;
    cycling = suggestFullRest
      ? {
          category: 'cycling',
          intensityTag: 'rest',
          title: 'Full Rest Day or 20-Min Mobility',
          durationLabel: 'Off the bike',
          targetPowerLabel: null,
          targetHrLabel: null,
          purpose: 'Lets your cardiovascular system and muscles absorb recent training and rebuild stronger.',
          failureMode: 'Sneaking in a "quick tempo ride" when recovery signals are asking for rest.',
          safetyNote: null,
          focusAreas: ['Sleep', 'Hydration', 'Light Stretching'],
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
          durationLabel: '30–45 min (<25 TSS)',
          targetPowerLabel: `< ${pZ1.maxVal ?? Math.round(ftp * 0.55)} W (Z1, <${pct(pZ1.maxPct, 0.55)}% FTP)`,
          targetHrLabel: `HR cap ≤ ${easyHrCap} bpm (lower is fine)`,
          purpose: 'Promotes blood flow and clears leg heaviness without adding aerobic or muscular debt.',
          failureMode: 'Pushing into Zone 2 or chasing hills — success means finishing fresher than you started.',
          safetyNote: null,
          focusAreas: ['80–90 rpm Easy Spin', 'RPE 1–2', '<25 TSS'],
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

    cycling = {
      category: 'cycling',
      intensityTag: 'endurance',
      title: 'Steady Zone 2 Aerobic Base Ride',
      durationLabel: '50–75 min',
      targetPowerLabel: lt1Power
        ? `${z2PowerFloor}–${z2PowerCeiling} W (LT1 power ceiling)`
        : `${z2PowerFloor}–${z2PowerCeiling} W (Z2, ${pct(pZ2.minPct, 0.55)}–${pct(pZ2.maxPct, 0.75)}% FTP)`,
      targetHrLabel: `HR cap ≤ ${z2HrCap} bpm (${lt1Hr ? 'Talk-Test LT1' : 'Z2 ceiling'} · no floor)`,
      purpose: 'Builds mitochondrial density, capillary network, and fat oxidation while raising your aerobic threshold (LT1).',
      failureMode: `Chasing an HR floor or letting HR drift above ${z2HrCap} bpm — if speech turns breathy, drop 5–10 W so you stay in true Zone 2.`,
      safetyNote: COOLING_NOTE,
      focusAreas: ['80–90 rpm Cadence', 'Conversational Pace', 'Power Primary · HR Cap Only'],
      summary:
        'Hold steady power below your aerobic ceiling on a flat or gently rolling Biketerra route. Higher cadence (80–90 rpm) shifts work onto your strong heart and off your leg muscles.',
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
      targetPowerLabel: `${pZ5.minVal}–${pZ5.maxVal} W (Z5) · ${pZ2.minVal}–${pZ2.maxVal} W easy`,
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
      focusAreas: ['12m Progressive Warm-Up', '2×15m or 3×12m Steady', '80–90 rpm'],
      summary:
        'High aerobic return for the time invested: hold crisp, controlled tempo-to-sweet-spot blocks after a thorough warm-up.',
      reasons,
      feelCheck:
        'Effort should feel "comfortably hard" (RPE 6–7/10). If legs feel heavy after the warm-up, settle into pure Zone 2.',
    };
  }

  // ── 2) Next Strength / Cross-Training Focus (Separate-Days Default) ───────
  let strength: NextSessionPrescription;
  const cyclingIsHard =
    cycling.intensityTag === 'intensity' || cycling.intensityTag === 'tempo';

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
        'Overnight recovery markers or accumulated load favor recovery over heavy lifting.',
        'Light movement keeps joints supple without adding muscular fatigue.',
      ],
      feelCheck: 'You should finish feeling looser and more energized, not taxed.',
    };
  } else if (
    (daysSinceLastLegs != null && daysSinceLastLegs <= 2) ||
    cyclingIsHard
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
    if (cyclingIsHard) {
      reasons.push(
        'Keeping leg lifting on a separate day (≥48h away from hard rides) protects both bike quality and lifting form.'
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
        'You already have solid gym volume this week — an outdoor hike adds bone-density stimulus and low-stress aerobic time.',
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
    const reasons: string[] = [
      daysSinceLastLegs == null
        ? 'No lower-body strength exercises logged recently — 1–2 weekly leg sessions protect cycling power and bone density.'
        : `It has been ${daysSinceLastLegs} days since your last lower-body session.`,
      'Lift legs fresh on a separate day from hard rides (if combining with an easy Zone 2 spin, lift fresh first and spin Z2 second).',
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

  // ── 3) 7-Day Masters Weekly Template, 10-Day Intensity Cadence & Deload ──
  const weekStart = isoMondayOf(asOfDate);
  const weekEnd = addDaysIso(weekStart, 6);

  // Count consecutive prior build weeks (weekly TSS >= 180) to trigger a ~50% deload every 4th week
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

  // 10-day maximal/high-intensity cadence
  const cadenceDays = isMasters60 ? 10 : 7;
  const daysSinceLastIntensity = daysSinceLastHardRide;
  const nextIntensityWindowDays =
    isDeloadWeek
      ? 7
      : daysSinceLastIntensity == null
        ? 0
        : Math.max(0, cadenceDays - daysSinceLastIntensity);

  // Group workouts by ISO date for this week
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
  const templateRoles: Array<{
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
    : [
        {
          role: 'quality',
          title: nextIntensityWindowDays === 0 ? 'Quality Ride' : 'Sweet Spot',
          subtitle:
            nextIntensityWindowDays === 0
              ? `50m · ${pZ3.minVal}–${pZ3.maxVal} W`
              : `55m · ${pZ3.minVal}–${pZ3.maxVal} W`,
        },
        { role: 'rest', title: 'Full Rest', subtitle: 'Absorb hard ride' },
        { role: 'z2', title: 'Z2 + Upper', subtitle: `60m · ${z2Short}` },
        { role: 'legs', title: 'Fresh Legs', subtitle: '6–10 reps · RPE 7' },
        { role: 'rest', title: 'Full Rest', subtitle: 'Absorb leg day' },
        { role: 'z2', title: 'Long Z2', subtitle: `65m · ${z2Short}` },
        { role: 'easy_hike', title: 'Easy / Hike', subtitle: `< ${pZ1.maxVal} W or rest` },
      ];

  const planDays: WeeklyPlanDay[] = WEEKDAY_SHORT.map((dayLabel, idx) => {
    const date = addDaysIso(weekStart, idx);
    const dayWorkouts = workoutsByDate.get(date) ?? [];
    const tmpl = templateRoles[idx];

    let loggedSummary: string | null = null;
    if (dayWorkouts.length > 0) {
      const parts = dayWorkouts.map((w) => {
        if (w.workoutType === 'strength') {
          const groups = new Set(w.strengthExercises.map((e) => e.muscleGroup));
          const tag = groups.has('legs') || groups.has('full_body')
            ? 'Legs'
            : groups.has('upper')
              ? 'Upper'
              : 'Gym';
          return tag;
        }
        if (w.workoutType === 'hike') return 'Hike';
        const tssPart = w.tss != null ? ` ${Math.round(w.tss)} TSS` : '';
        return `${w.workoutType === 'sweet_spot' ? 'Sweet Spot' : w.workoutType === 'endurance' ? 'Z2' : w.workoutType}${tssPart}`;
      });
      loggedSummary = parts.join(' + ');
    }

    const status: WeeklyPlanDay['status'] =
      date === asOfDate
        ? dayWorkouts.length > 0
          ? 'completed'
          : 'today'
        : date < asOfDate
          ? 'completed'
          : 'upcoming';

    // On "today", align the tile directly with the live prescription
    if (status === 'today') {
      const todayRole: WeeklyPlanDay['role'] =
        cycling.intensityTag === 'rest'
          ? 'rest'
          : cycling.intensityTag === 'intensity' || cycling.intensityTag === 'tempo'
            ? 'quality'
            : cycling.intensityTag === 'recovery'
              ? 'easy_hike'
              : 'z2';
      return {
        dayLabel,
        date,
        status,
        role: todayRole,
        title:
          cycling.intensityTag === 'rest'
            ? 'Rest Day'
            : cycling.intensityTag === 'recovery'
              ? 'Easy Spin'
              : cycling.intensityTag === 'endurance'
                ? 'Zone 2 Base'
                : cycling.intensityTag === 'tempo'
                  ? 'Tempo / SS'
                  : 'VO2 Touch',
        subtitle:
          cycling.intensityTag === 'rest'
            ? 'Recovery priority'
            : cycling.intensityTag === 'endurance'
              ? z2Short
              : cycling.durationLabel,
        loggedSummary,
      };
    }

    return {
      dayLabel,
      date,
      status,
      role: tmpl.role,
      title: loggedSummary ? tmpl.title : date < asOfDate ? 'Rest Day' : tmpl.title,
      subtitle: loggedSummary ?? (date < asOfDate ? 'Off bike' : tmpl.subtitle),
      loggedSummary,
    };
  });

  const weeklyPlan: WeeklyPlanSummary = {
    weekStart,
    weekEnd,
    isDeloadWeek,
    consecutiveBuildWeeks,
    daysSinceLastIntensity,
    nextIntensityWindowDays,
    days: planDays,
  };

  return {
    asOfDate,
    readinessLabel,
    readinessTone,
    pmcCalibrating,
    weeksToCalibratePmc,
    lookbackDays,
    weeklyPlan,
    cycling,
    strength,
  };
}
