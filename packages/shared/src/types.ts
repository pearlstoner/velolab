export type UnitSystem = 'metric' | 'imperial';

export type RiderSex = 'male' | 'female' | 'other';

export type WorkoutType =
  | 'endurance'
  | 'tempo'
  | 'sweet_spot'
  | 'threshold'
  | 'vo2max'
  | 'race'
  | 'recovery'
  | 'climbing'
  | 'strength'
  | 'hike'
  | 'other';

export const WORKOUT_TYPES: readonly WorkoutType[] = [
  'endurance',
  'tempo',
  'sweet_spot',
  'threshold',
  'vo2max',
  'race',
  'recovery',
  'climbing',
  'strength',
  'hike',
  'other',
] as const;

export type MuscleGroup = 'legs' | 'upper' | 'core' | 'full_body';

export interface StrengthSetDetail {
  reps: number;
  /** Weight in kg (canonical SI; converted to lb/kg in UI); null for bodyweight */
  weightKg: number | null;
}

export interface StrengthExercise {
  name: string;
  muscleGroup: MuscleGroup;
  sets: number;
  reps: number;
  /** Weight per rep in kg (or added load in kg when isBodyweight is true); null for pure bodyweight */
  weightKg: number | null;
  /** True when the movement lifts full body weight (load = bodyweightKg + added load) */
  isBodyweight?: boolean;
  /** Snapshot of profile bodyweight in kg when isBodyweight is true (never 0, never invented) */
  bodyweightKg?: number | null;
  /** True for unilateral exercises logged per side (volume accounts for both sides) */
  isUnilateral?: boolean;
  /** Optional equipment label (barbell, dumbbell, cable, machine, bodyweight, kettlebell) */
  equipment?: string | null;
  /** Optional per-set breakdown for pyramid / varying-weight sets */
  setDetails?: StrengthSetDetail[];
  notes?: string;
}

export interface CustomExercise {
  id: number;
  name: string;
  muscleGroup: MuscleGroup;
  equipment: string | null;
  isBodyweight: boolean;
  isUnilateral: boolean;
  createdAt: string;
}

export interface ZoneDefinition {
  zone: number;
  name: string;
  shortName: string;
  /** Lower bound as a fraction of FTP or LTHR (e.g. 0.55 = 55%) */
  minPct: number;
  /** Upper bound as a fraction of FTP or LTHR; null for top unbounded zone */
  maxPct: number | null;
  color: string;
}

export type AnchorSource = 'estimated' | 'tested';
export type PriorBlockState = 'normal' | 'hard_block' | 'break';
export type SchedulePattern = 'separate' | 'stacked';
export type MorningLegsFeel = 'fresh' | 'normal' | 'heavy' | 'leaden';
export type MorningOverallFeel = 'good' | 'flat' | 'rough';
export type LoadOverrideSource = 'manual' | 'session_rpe' | 'volume_estimate';
export type SleepOverrideSource = 'cpap' | 'manual';
export type StrengthSessionType = 'legs' | 'upper' | 'full_body' | 'core' | 'general';
export type WeightPhase = 'lose' | 'maintain' | 'build';
export type CalorieStance = 'deficit' | 'maintenance' | 'surplus';
export type ProteinHitStatus = 'hit' | 'close' | 'low';

export interface WeightFuelPoint {
  date: string;
  weightKg: number | null;
  trendWeightKg: number | null;
  waistCm: number | null;
  kcalConsumed: number | null;
  proteinG: number | null;
  workoutKcal: number;
  estimatedBurnKcal: number;
  calorieStance: CalorieStance | null;
  proteinHit: ProteinHitStatus | null;
  nutritionSource: string | null;
}

export interface WeightFuelSummary {
  asOfDate: string;
  phase: WeightPhase;
  /** Target weekly weight change in kg/week (negative = losing, 0 = maintain, positive = build) */
  targetRateKgPerWeek: number;
  /** Daily calorie adjustment implied by targetRateKgPerWeek (e.g. -250 for -0.5 lb/wk) */
  dailyCalorieDeltaKcal: number;
  heightCm: number;
  currentWeightKg: number;
  trendWeightKg: number;
  checkpointWeightKg: number;
  targetWeightKg: number;
  maintenanceBandKg: [number, number];
  /** Weekly weight rate from 7d trend over last 14–28 days (kg/week; negative = losing) */
  weeklyRateKg: number | null;
  rateStatus: 'on_target' | 'too_fast' | 'stable' | 'gaining' | 'insufficient_data';
  latestWaistCm: number | null;
  latestWaistDate: string | null;
  waistToHeightRatio: number | null;
  waistTargetCm: number;
  /** Adaptive Metabolism (MacroFactor-style) */
  metabolism: {
    mode: 'calibrating' | 'adaptive';
    formulaPriorTdee: number;
    adaptiveTdee: number;
    /** Non-exercise resting + daily movement baseline (adaptiveTdee - avgDailyWorkoutKcal) */
    nonExerciseBaselineKcal: number;
    avgDailyWorkoutKcal: number;
    todayWorkoutKcal: number;
    todayEstimatedBurnKcal: number;
    todayCalorieTargetKcal: number;
    maintenanceCalorieTargetKcal: number;
    /** Protein target anchored to target/checkpoint weight (~1.55 g/kg), not inflated by current weight */
    dailyProteinTargetG: number;
    loggedIntakeDays21d: number;
    weighInDays21d: number;
    avgDailyIntake21d: number | null;
    predictedWeightDeltaKg: number | null;
    actualWeightDeltaKg: number | null;
    basis: string;
  };
  /** 4-Signal Ideal Weight Check (Waist, Lifts, Power/VO2, Feel) */
  fourSignals: {
    waistOk: boolean | null;
    waistLabel: string;
    liftsOk: boolean | null;
    liftsLabel: string;
    powerOk: boolean | null;
    powerLabel: string;
    feelOk: boolean | null;
    feelLabel: string;
  };
  coachingHeadline: string;
  coachingDetail: string;
  todayEntry: {
    date: string;
    weightKg: number | null;
    waistCm: number | null;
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
    calorieStance: CalorieStance | null;
    proteinHit: ProteinHitStatus | null;
    nutritionNotes: string | null;
    nutritionSource: string | null;
  };
  series: WeightFuelPoint[];
}

export interface StrengthVolumeLoadEstimate {
  estimatedTss: number;
  sessionType: StrengthSessionType;
  totalVolumeKg: number;
  typicalVolumeKg: number | null;
  volumeRatio: number | null;
  bodyweightUsedKg: number;
  bodyweightSetCount: number;
  totalCleanSets: number;
  durationSecUsed: number;
  /** True when durationSecUsed was implied from set count rather than measured/overridden */
  durationIsImplied?: boolean;
  hrLooksTruncated: boolean;
  hrWarning: string | null;
  basis: string;
}

export interface WorkoutLoadSuggestion {
  suggestedTss: number | null;
  suggestedDurationSec: number;
  source: LoadOverrideSource;
  basis: string;
  needsRpeInput: boolean;
  rpeWarning: string | null;
  volumeEstimate: StrengthVolumeLoadEstimate | null;
}

export interface LegSorenessWindow {
  active: boolean;
  dayNumber: number;
  /** Alias for dayNumber (1-indexed day within window) */
  dayOfWindow?: number;
  windowDays: number;
  isPeakDay: boolean;
  sourceDate: string;
  sourceTitle: string;
  sourceWorkoutId?: number;
  sessionVolumeKg?: number;
  typicalVolumeKg?: number | null;
  volumeRatio: number | null;
  isHeavySession: boolean;
  clearedByCheckIn: boolean;
  extendedByCheckIn: boolean;
  label: string;
  basis?: string;
  feelAdjustment?: 'confirmed' | 'cleared' | 'extended' | 'none';
  feelNote?: string | null;
}

export type SorenessWindow = LegSorenessWindow;

export interface AnchorChangeEntry {
  id: number;
  effectiveDate: string;
  field: string;
  oldValue: string | null;
  newValue: string;
  source: string;
  reason: string | null;
  createdAt: string;
}

export interface ProfileSnapshot {
  id: number;
  /** ISO date YYYY-MM-DD when these settings take effect */
  effectiveDate: string;
  ftpWatts: number;
  weightKg: number;
  maxHr: number;
  restingHr: number;
  lthr: number;
  birthYear: number | null;
  sex: RiderSex | null;
  /** Talk-test aerobic threshold (LT1) power ceiling (W) */
  lt1PowerWatts?: number | null;
  /** Talk-test aerobic threshold (LT1) heart-rate cap (bpm) */
  lt1HrBpm?: number | null;
  /** Whether FTP was directly tested or estimated/implied */
  ftpSource?: AnchorSource;
  /** Whether LTHR was directly tested or estimated */
  lthrSource?: AnchorSource;
  /** Gradual intensity guard (e.g. ASCVD/cardiac-aware warm-ups & stop criteria) */
  gradualIntensityGuard?: boolean;
  /** Optional rider health/medical context note */
  medicalContextNote?: string | null;
  /** Prior typical weekly TSS used to seed cold-start PMC (defaults to 300 if unset) */
  typicalWeeklyTss?: number | null;
  /** Prior training state entering logged history: normal (1.0x ATL), hard_block (1.3x), break (0.5x) */
  priorBlockState?: PriorBlockState;
  /** Personal nightly sleep need in hours (default 7.5; non-linear cliff below need - 1h) */
  sleepNeedHours?: number | null;
  /** Personal walking/hiking stride length in meters for step deduplication fallback (default 0.75) */
  strideLengthM?: number | null;
  /** Canonical IANA timezone (e.g. 'America/New_York') used for all local-date calculations */
  timezone?: string | null;
  /** Preferred weekly template: 'separate' (hard ride & legs 72h apart, default) or 'stacked' (same day, ride first) */
  schedulePattern?: SchedulePattern;
  powerZones: ZoneDefinition[];
  hrZones: ZoneDefinition[];
  notes: string | null;
  createdAt: string;
}

export interface ImpliedFtpEstimate {
  durationSec: number;
  label: string;
  factor: number;
  peakWatts: number;
  impliedFtpWatts: number;
  workoutId: number;
  workoutTitle: string;
  achievedAt: string;
}

export interface ImpliedProfileMetrics {
  /** Best implied FTP across multi-duration efforts (8m, 12m, 20m, 30m, 60m) */
  impliedFtpWatts: number | null;
  /** Which effort produced the winning implied eFTP */
  bestEstimate: ImpliedFtpEstimate | null;
  /** Breakdown across all available standard durations */
  estimates: ImpliedFtpEstimate[];
  /** Current profile FTP for comparison */
  currentFtpWatts: number;
  /** impliedFtpWatts - currentFtpWatts */
  deltaWatts: number | null;
  /** True when the current profile appears to still be at the untouched default */
  isDefaultProfile: boolean;
  /** True when we recommend applying implied eFTP (higher OR lower by >= 3 W, or default profile) */
  shouldSuggestCalibration: boolean;
  /** Highest HR observed across rides */
  observedMaxHr: number | null;
  /** Suggested LTHR derived from observed rides (~91% of observed max HR or best 20m HR) */
  suggestedLthr: number | null;
  /** Number of rides analyzed */
  ridesAnalyzed: number;
  /** Whether analysis used real rides only (excluding demo rides) */
  usedRealRidesOnly: boolean;
}

export interface SegmentAnalytics {
  startSec: number;
  endSec: number;
  durationSec: number;
  distanceM: number;
  elevationGainM: number;
  avgGradePct: number | null;
  avgPower: number | null;
  maxPower: number | null;
  normalizedPower: number | null;
  intensityFactor: number | null;
  wPerKg: number | null;
  avgHr: number | null;
  maxHr: number | null;
  efficiencyFactor: number | null;
  avgCadence: number | null;
  avgSpeedMps: number | null;
  avgDraftPct: number | null;
}

export interface MapRideSummary {
  workoutId: number;
  title: string;
  routeName: string | null;
  startedAt: string;
  workoutType: WorkoutType;
  distanceM: number;
  elevationGainM: number;
  durationSec: number;
  normalizedPower: number | null;
  tss: number | null;
  startLat: number | null;
  startLng: number | null;
  bounds: GeoBounds | null;
  coordinates: [number, number][];
}

export type CoachingInsightCategory = 'how_youre_doing' | 'do_more' | 'do_less';
export type CoachingInsightTone = 'positive' | 'focus' | 'caution';

export interface CoachingInsight {
  id: string;
  category: CoachingInsightCategory;
  tone: CoachingInsightTone;
  title: string;
  metricBadge?: string;
  summary: string;
  action: string;
}

export interface CoachingWeeklySummary {
  windowLabel: string;
  tss7d: number;
  z2Hours7d: number;
  rideCount7d: number;
  strengthCount7d: number;
  sleepAvg7d: number | null;
  hrvStatus: 'above' | 'normal' | 'below' | 'unknown';
  priority: string;
  /** Plain-language weekly narrative covering load vs plan, power zones, strength, wellness & next-week priority */
  narrative?: string;
}

export interface CoachingReport {
  headline: string;
  subheadline: string;
  ageBracketLabel: string;
  ridesAnalyzed: number;
  weeklySummary?: CoachingWeeklySummary;
  insights: CoachingInsight[];
}

export interface WeeklyPlanDay {
  /** Mon..Sun short label */
  dayLabel: string;
  /** ISO date YYYY-MM-DD */
  date: string;
  status: 'completed' | 'today' | 'upcoming';
  role: 'quality' | 'z2' | 'legs' | 'rest' | 'easy_hike';
  title: string;
  subtitle: string;
  loggedSummary?: string | null;
}

export interface WeeklyPlanSummary {
  weekStart: string;
  weekEnd: string;
  isDeloadWeek: boolean;
  consecutiveBuildWeeks: number;
  daysSinceLastIntensity: number | null;
  nextIntensityWindowDays: number;
  /** Preferred schedule pattern from profile ('separate' | 'stacked') */
  preferredPattern?: SchedulePattern;
  days: WeeklyPlanDay[];
  /** Alternative stacked schedule (hard ride + legs same day) for optional toggle */
  stackedDays?: WeeklyPlanDay[];
}

export interface ComplianceSummary {
  status: 'on_target' | 'ran_hot' | 'spacing_tight' | 'no_recent_ride';
  /** Percentage of last aerobic ride spent above the Z2/LT1 HR cap (null if N/A) */
  pctTimeAboveHrCap: number | null;
  /** Actual TSS of last ride vs target dose window (±20% tolerance) */
  doseStatus: 'on_target' | 'above_target' | 'below_target' | 'unknown';
  /** Number of <48h hard-session spacing violations in last 7d */
  spacingViolations7d: number;
  /** Calm, non-punitive feedback (credits good execution or informs today's adjustment) */
  message: string;
  /** True when compliance directly scaled or softened today's prescription */
  adjustedToday: boolean;
}

export interface NextSessionPrescription {
  category: 'cycling' | 'strength';
  intensityTag: 'rest' | 'recovery' | 'endurance' | 'tempo' | 'intensity' | 'strength' | 'mobility';
  title: string;
  durationLabel: string;
  /** Explicit dose scale applied by Morning Resources band (e.g. 100, 70, 40, 0) */
  doseScalePct?: number;
  doseScaleLabel?: string | null;
  targetPowerLabel: string | null;
  targetHrLabel: string | null;
  /** One-line physiological purpose of this session */
  purpose?: string;
  /** Common failure mode to avoid during execution */
  failureMode?: string;
  /** Optional safety / stop-criteria / cooling guardrail */
  safetyNote?: string | null;
  focusAreas: string[];
  summary: string;
  reasons: string[];
  feelCheck: string;
}

export interface NextWorkoutRecommendation {
  asOfDate: string;
  readinessLabel: string;
  readinessTone: 'positive' | 'focus' | 'caution';
  pmcCalibrating: boolean;
  /** Estimated weeks of ride history remaining until CTL stabilizes */
  weeksToCalibratePmc?: number;
  /** True when LT1 anchors are unset and a provisional Z2 HR cap was derived from data */
  provisionalLt1HrCap?: number | null;
  /** True when rider has not yet saved Talk-Test LT1 anchors */
  needsLt1Prompt?: boolean;
  lookbackDays: number;
  /** Explicit Two-of-Three Morning Readiness Rule state (E6) */
  twoOfThree?: {
    triggered: boolean;
    firedSignals: string[];
    morningFeel: MorningLegsFeel | null;
    morningOverall?: MorningOverallFeel | null;
    feelOverrideNote?: string | null;
  };
  /** Volume-driven leg soreness / rebuilding window (independent of HR; feel has veto power) */
  sorenessWindow?: LegSorenessWindow | null;
  compliance?: ComplianceSummary;
  weeklyPlan?: WeeklyPlanSummary;
  cycling: NextSessionPrescription;
  strength: NextSessionPrescription;
}

export interface MmpPoint {
  durationSec: number;
  label: string;
  watts: number;
  wPerKg: number | null;
  startSec: number;
}

export interface ZoneDistributionEntry {
  zone: number;
  name: string;
  shortName: string;
  color: string;
  seconds: number;
  pct: number;
}

export interface HalfSplitStats {
  durationSec: number;
  avgPower: number | null;
  normalizedPower: number | null;
  avgHr: number | null;
  efficiencyFactor: number | null;
  avgDraftPct: number | null;
  avgCadence: number | null;
  avgSpeedMps: number | null;
}

export interface DraftStats {
  hasDraft: boolean;
  avgDraftPct: number | null;
  maxDraftPct: number | null;
  draftingTimeSec: number;
  draftingPctOfRide: number | null;
  avgPowerDrafting: number | null;
  avgPowerSolo: number | null;
}

export interface GeoBounds {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

export interface WorkoutLap {
  id?: number;
  workoutId?: number;
  lapIndex: number;
  startSec: number;
  endSec: number;
  durationSec: number;
  distanceM: number;
  avgPower: number | null;
  normalizedPower: number | null;
  maxPower: number | null;
  avgHr: number | null;
  maxHr: number | null;
  avgCadence: number | null;
  avgSpeedMps: number | null;
  elevationGainM: number | null;
  avgDraftPct: number | null;
}

export interface WorkoutSummary {
  id: number;
  fileHash: string;
  sourceFilename: string | null;
  startedAt: string; // ISO-8601 UTC timestamp
  endedAt: string;
  title: string;
  workoutType: WorkoutType;
  workoutTypeManual: boolean;
  rpe: number | null; // 1-10
  notes: string | null;
  isDemo: boolean;
  routeName: string | null;

  // Core duration & distance (canonical SI)
  durationSec: number;
  movingSec: number;
  distanceM: number;
  elevationGainM: number;
  elevationLossM: number;

  // Power metrics
  avgPower: number | null;
  maxPower: number | null;
  normalizedPower: number | null;
  intensityFactor: number | null;
  tss: number | null;
  tssSource: 'power' | 'hr' | 'none';
  variabilityIndex: number | null;
  workKj: number | null;
  wPerKg: number | null;
  eftpWatts: number | null;

  // Heart rate & efficiency
  avgHr: number | null;
  maxHr: number | null;
  efficiencyFactor: number | null;
  aerobicDecouplingPct: number | null;

  // Cadence & speed
  avgCadence: number | null;
  maxCadence: number | null;
  avgSpeedMps: number | null;
  maxSpeedMps: number | null;

  // Biketerra & pacing extras
  draftStats: DraftStats;
  firstHalf: HalfSplitStats | null;
  secondHalf: HalfSplitStats | null;
  calories: number | null;
  hasPower2: boolean;
  hasLrBalance: boolean;
  hasCoreTemp: boolean;

  // GPS
  hasGps: boolean;
  startLat: number | null;
  startLng: number | null;
  bounds: GeoBounds | null;

  // Profile snapshot used for calculations
  ftpUsed: number;
  weightUsedKg: number;
  lthrUsed: number;

  // Curves & distributions
  mmp: MmpPoint[];
  powerZones: ZoneDistributionEntry[];
  hrZones: ZoneDistributionEntry[];

  // Cropped-export tracking
  isCroppedSubset: boolean;
  parentWorkoutId: number | null;

  // Cross-training strength log (populated for strength workouts)
  strengthExercises: StrengthExercise[];
  /** Validated activity step count from FIT session (used to deduplicate hike/walk steps from daily total) */
  activitySteps?: number | null;

  // Non-destructive load correction (layered over recorded FIT/manual values; never overwrites source)
  loadOverrideTss?: number | null;
  loadOverrideDurationSec?: number | null;
  loadOverrideSource?: LoadOverrideSource | null;
  loadOverrideReason?: string | null;
  loadOverrideAt?: string | null;
  /** Timestamp when user confirmed HR was complete and dismissed the incomplete-HR banner */
  hrWarningDismissedAt?: string | null;

  createdAt: string;
}

export interface WorkoutStreams {
  /** Elapsed seconds from ride start (1Hz ideal, handles gaps) */
  elapsedSec: number[];
  power: (number | null)[];
  power2: (number | null)[];
  hr: (number | null)[];
  cadence: (number | null)[];
  speedMps: (number | null)[];
  altitudeM: (number | null)[];
  gradePct: (number | null)[];
  distanceM: (number | null)[];
  lat: (number | null)[];
  lng: (number | null)[];
  draftPct: (number | null)[];
  lrBalance: (number | null)[];
  coreTempC: (number | null)[];
}

export type FormZone = 'high_risk' | 'optimal' | 'gray' | 'fresh' | 'transition' | 'calibrating';

export interface PmcPoint {
  date: string; // YYYY-MM-DD
  tss: number;
  ctl: number; // 42-day fitness
  atl: number; // 7-day fatigue
  tsb: number; // Form = CTL_prev - ATL_prev
  acwr: number | null; // ATL / CTL (null when CTL < 10)
  ctlRampRate: number | null; // CTL_today - CTL_7d_ago (pts/week)
  formZone: FormZone;
  /** Real-data weight fraction (0..1); decays synthetic prior naturally over 42 real days */
  pmcConfidence: number;
  /** True while pmcConfidence < 0.6 — form-zone alarm colors are suppressed */
  isCalibrating: boolean;
  /** Uncertainty range [low, high] around TSB while calibrating; narrows as pmcConfidence grows; null once calibrated */
  tsbRange: [number, number] | null;
}

export type FatigueAgreementState =
  | 'systemic_critical'
  | 'peripheral_load'
  | 'caution_mixed'
  | 'normal';

export interface AcuteLoadSummary {
  asOfDate: string;
  /** Total 7-day load (all workouts including rides, strength, hikes) */
  tss7d: number;
  /** Previous 7-day load (days -14 to -8), or null if no prior real-week data */
  prevTss7d: number | null;
  /** Typical weekly TSS used as baseline (profile.typicalWeeklyTss ?? 300) */
  typicalWeeklyTss: number;
  /** Whether typicalWeeklyTss came from profile or default 300 estimate */
  typicalWeeklyTssIsEstimate: boolean;
  /** CTL seed used for cold-start prior (typicalWeeklyTss / 7) */
  ctlSeed: number;
  /** ATL seed entering Day 1 of real history */
  atlSeed: number;
  /** 7-day load / typicalWeeklyTss */
  loadRatio7d: number;
  /** 'normal' | 'spike' (>1.25) | 'jeopardy' (>1.50) */
  loadRatioStatus: 'normal' | 'spike' | 'jeopardy';
  /** Week-over-week load % change when prior week had real load (>50 TSS), else null */
  wowRampPct: number | null;
  /** True when WoW load > +20% OR (calibrated CTL ramp > 5 pts/wk) */
  rampCaution: boolean;
  rampReason: string | null;
  /** Foster monotony = mean(daily load 7d) / SD(daily load 7d) */
  monotony7d: number;
  /** Foster strain = tss7d * monotony7d */
  strain7d: number;
  /** True when monotony > 2.0 alongside elevated load (loadRatio7d > 1.15) */
  monotonyRisk: boolean;
  /** Hard sessions (quality ride, TSS >= 90, or leg strength) in rolling 7d & 14d */
  hardDays7d: number;
  hardDays14d: number;
  /** Number of <48h back-to-back hard-session spacing violations in last 14d */
  spacingViolations14d: number;
  /** Explicit wellness signals evaluated against pinned thresholds */
  wellnessSignals: {
    hrvSuppressed: boolean;
    rhrElevated: boolean;
    sleepShort: boolean;
    firedLabels: string[];
  };
  /** Explicit Agreement Rule verdict — TSB alone can never produce systemic_critical */
  agreementState: FatigueAgreementState;
  agreementLabel: string;
  agreementDetail: string;
  /** Latest real-data confidence fraction (0..1) */
  pmcConfidence: number;
  isCalibrating: boolean;
}

export type ResourcesBand = 'high' | 'good' | 'moderate' | 'low' | 'very_low';
export type ResourcesConfidence = 'full' | 'calibrating' | 'partial';

export interface ResourcesComponentScore {
  key: 'sleep' | 'hrv' | 'rhr' | 'load';
  label: string;
  /** 0-100 score, or null if input is missing */
  score: number | null;
  /** Base weight fraction (0.35, 0.30, 0.15, 0.20) */
  weight: number;
  /** Plain-language value + baseline context (e.g. "HRV 42 ms — in baseline band") */
  valueLabel: string;
  context: string;
  /** Date / night span, source, and sync provenance for this component */
  provenance?: string | null;
  flag?: string | null;
}

export interface ResourcesHistoryPoint {
  date: string; // Local YYYY-MM-DD
  score: number | null;
  band: ResourcesBand | null;
  isHardDay: boolean;
  nonActivitySteps: number | null;
}

export interface ResourcesProjection {
  morningScore: number;
  projectedEndOfDay: number;
  totalPlannedCost: number;
  /** Breakdown of every planned session included in today's cost (e.g. ride + strength) */
  sessions: Array<{ label: string; cost: number }>;
  summaryLabel: string;
  lowTomorrowWarning: string | null;
}

export interface MorningResourcesSummary {
  /** Local ISO date YYYY-MM-DD in profile.timezone */
  date: string;
  timezone: string;
  /** Whole-number 0-100 morning resources score */
  score: number;
  /** Uncapped weighted score before weakest-link caps */
  rawScore: number;
  band: ResourcesBand;
  bandLabel: 'High' | 'Good' | 'Moderate' | 'Low' | 'Very Low';
  /** Trend delta vs 7-day rolling average of morning resources */
  trendDelta7d: number | null;
  avg7d: number | null;
  confidence: ResourcesConfidence;
  missingInputs: string[];
  /** Active weakest-link caps applied to the score */
  capsApplied: Array<{ limit: number; reason: string }>;
  /** Active jeopardy flags (RHR +5, A:C > 1.5, HRV > 20% below band, steps > 16k) */
  jeopardyFlags: string[];
  components: ResourcesComponentScore[];
  /** Yesterday's finalized step deduplication breakdown */
  yesterdaySteps: {
    date: string;
    totalSteps: number | null;
    activityStepsSubtracted: number;
    nonActivitySteps: number | null;
    medianNonActivitySteps: number | null;
    stepPenalty: number;
  };
  /** Predicted end-of-day resources summing all planned sessions for today (clearly an estimate) */
  projection: ResourcesProjection | null;
  /** Active leg-soreness recovery window (48-72h after lower-body strength) */
  sorenessWindow?: LegSorenessWindow | null;
  /** Non-destructive manual / CPAP sleep override active for today */
  sleepOverride?: {
    effectiveHours: number;
    originalHours: number | null;
    source: SleepOverrideSource;
    reason: string | null;
  } | null;
  /** Up to 28 days of historical morning resources scores with hard-session markers */
  history28d: ResourcesHistoryPoint[];
}

export type ChartMetricId =
  | 'sleep'
  | 'hrv'
  | 'rhr'
  | 'dailyLoad'
  | 'srpeLoad'
  | 'load7d'
  | 'ctl'
  | 'atl'
  | 'tsb'
  | 'resources'
  | 'steps'
  | 'nonActivitySteps'
  | 'weight'
  | 'decoupling'
  | 'ef';

export type ChartRangeOption = '7' | '14' | '28' | '90' | '180' | 'all';
export type ChartScaleMode = 'normalized' | 'raw';

export interface ChartSeriesDefinition {
  id: ChartMetricId;
  label: string;
  unit: string;
  source: string;
  color: string;
  /** Personal baseline value used for normalized deviation mode & reference band */
  baseline: number | null;
  /** Standard deviation or characteristic scale used to normalize deviations onto a shared axis */
  normScale: number;
  /** Optional personal normal band [low, high] (e.g. 30d HRV band) */
  baselineBand?: [number, number] | null;
  values: (number | null)[];
  /** Optional per-day context notes (e.g. "profile weight" or "capped at 69 · Load 56") */
  pointNotes?: (string | null)[];
}

export interface ChartOverlayMarkers {
  hardDays: string[];
  legDays: string[];
  anchorChanges: Array<{ date: string; label: string }>;
  jeopardyDays: Array<{ date: string; reason: string }>;
  calibratingRange: [string, string] | null;
}

export interface ChartSeriesResponse {
  dates: string[];
  timezone: string;
  range: ChartRangeOption;
  series: Record<ChartMetricId, ChartSeriesDefinition>;
  overlays: ChartOverlayMarkers;
}

export interface ChartPreset {
  id: string;
  name: string;
  metrics: ChartMetricId[];
  range: ChartRangeOption;
  mode: ChartScaleMode;
  rolling7d: boolean;
  isBuiltIn?: boolean;
}

export interface MonodCpModel {
  cpWatts: number;
  wPrimeJoules: number;
  rSquared: number | null;
  source: 'monod_fit' | 'ftp_fallback';
  /** 'indicative' when derived from steady/submaximal efforts without maximal 1m & 3m tests */
  confidence?: 'high' | 'indicative';
  pointsUsed: number;
  note: string;
}

export interface HeartRateRecovery {
  peakHr: number;
  recoveryHr: number;
  dropBpm: number;
  peakAtSec: number;
  windowSec: number;
}

export interface RecoveryEstimate {
  hoursToZeroTsb: number;
  daysToZeroTsb: number;
  currentCtl: number;
  currentAtl: number;
  currentTsb: number;
  status: 'fresh' | 'recovering' | 'heavy';
  formulaSummary: string;
}

export interface RideCpMetrics {
  xPower: number | null;
  bikeScore: number | null;
  cpUsed: number;
  wPrimeUsedJ: number;
  minWBalPct: number | null;
  minWBalKj: number | null;
  maxWPrimeDepletedKj: number | null;
  hrr60: HeartRateRecovery | null;
}

export interface RideReportMetricChip {
  label: string;
  value: string;
  deltaText?: string;
  tone: 'positive' | 'neutral' | 'caution';
}

export interface RideReportItem {
  title: string;
  detail: string;
  badge?: string;
}

export interface RideExecutionItem {
  label: string;
  status: 'pass' | 'warn' | 'info';
  detail: string;
}

export interface RideExecutionGrade {
  intendedSession: string;
  overallLabel: 'On Target' | 'Mostly On Target' | 'Slightly Hot';
  overallTone: 'positive' | 'focus' | 'caution';
  checks: RideExecutionItem[];
}

export interface RideReport {
  headline: string;
  journeyContext: string;
  rideNumber: number;
  totalRidesInLog: number;
  readinessSummary: string | null;
  executionGrade?: RideExecutionGrade | null;
  chips: RideReportMetricChip[];
  strengths: RideReportItem[];
  improvements: RideReportItem[];
  nextStep: string;
}

export interface DailyWellness {
  /** ISO date YYYY-MM-DD */
  date: string;
  sleepSecs: number | null;
  sleepScore: number | null;
  sleepQuality: number | null;
  /** Overnight HRV rMSSD in ms */
  hrv: number | null;
  hrvSdnn: number | null;
  restingHr: number | null;
  weightKg: number | null;
  steps: number | null;
  readiness: number | null;
  /** Optional 2-tap morning check-in tags (legs feel + overall feel) */
  morningFeel?: MorningLegsFeel | null;
  morningOverall?: MorningOverallFeel | null;
  /** Optional non-destructive sleep override (original sleepSecs & source always preserved) */
  sleepOverrideSecs?: number | null;
  sleepOverrideSource?: SleepOverrideSource | null;
  sleepOverrideReason?: string | null;
  sleepOverrideAt?: string | null;
  /** Optional daily nutrition & waist tracking (Intervals.icu, Cronometer/MacroFactor CSV, or manual check-in) */
  kcalConsumed?: number | null;
  proteinG?: number | null;
  carbsG?: number | null;
  fatG?: number | null;
  fiberG?: number | null;
  saturatedFatG?: number | null;
  monounsaturatedFatG?: number | null;
  polyunsaturatedFatG?: number | null;
  transFatG?: number | null;
  cholesterolMg?: number | null;
  sodiumMg?: number | null;
  potassiumMg?: number | null;
  magnesiumMg?: number | null;
  calorieStance?: CalorieStance | null;
  proteinHit?: ProteinHitStatus | null;
  nutritionNotes?: string | null;
  nutritionSource?: string | null;
  waistCm?: number | null;
  source: string;
  updatedAt: string;
}

export interface GoalsSummary {
  currentWeightKg: number;
  earliestWeightKg: number | null;
  /** Target goal weight in kg (e.g. 77.1 kg / 170 lb) */
  targetWeightKg?: number | null;
  /** ISO date of the most recent scale / manual weigh-in */
  lastWeighInDate?: string | null;
  /** True when > 7 days since the last weigh-in (gentle weekly prompt, never daily nagging) */
  weighInDue?: boolean;
  weightDeltaKg: number | null;
  /** Average weekly weight change in kg/week (negative = losing weight) */
  weeklyRateKg: number | null;
  weightRateStatus: 'on_target' | 'too_fast' | 'stable' | 'gaining' | 'insufficient_data';
  weightSeries: Array<{ date: string; weightKg: number; source: 'wellness' | 'profile' }>;
  dailyProteinTargetGrams: number;
  currentWPerKg: number;
  earliestWPerKg: number | null;
  /** W/kg gain attributable to FTP/power change */
  wPerKgFromWatts: number | null;
  /** W/kg gain attributable to weight change */
  wPerKgFromWeight: number | null;
  topLifts: Array<{
    name: string;
    muscleGroup: MuscleGroup;
    latestWeightKg: number | null;
    latestReps: number;
    deltaWeightKg: number | null;
    sessionCount: number;
  }>;
  flaggedStrengthSetCount: number;
}

export interface WellnessBaseline {
  latestDate: string | null;
  latestHrv: number | null;
  latestSleepHours: number | null;
  latestSleepScore: number | null;
  latestRestingHr: number | null;
  /** Provenance fields: exact date/night, source, and last sync timestamp */
  latestSleepDate?: string | null;
  latestSleepNightLabel?: string | null;
  latestSleepSource?: string | null;
  latestSleepIsOverride?: boolean;
  latestSleepOriginalHours?: number | null;
  latestSleepOverrideReason?: string | null;
  latestHrvDate?: string | null;
  latestHrvSource?: string | null;
  latestRhrDate?: string | null;
  latestRhrSource?: string | null;
  latestUpdatedAt?: string | null;
  lastSyncedAt?: string | null;
  /** 30-day rolling HRV average (ms) */
  hrvAvg30d: number | null;
  /** Personal normal HRV band low (mean - 1 SD) */
  hrvBandLow: number | null;
  /** Personal normal HRV band high (mean + 1 SD) */
  hrvBandHigh: number | null;
  /** 30-day rolling overnight resting HR average (bpm) */
  rhrAvg30d: number | null;
  /** 7-day rolling average sleep hours */
  sleepAvg7d: number | null;
  hrvStatus: 'above' | 'normal' | 'below' | 'unknown';
  daysCount: number;
}

export type QuickFindCategory = 'workout' | 'exercise' | 'glossary' | 'preset' | 'setting';

export interface QuickFindItem {
  id: string;
  category: QuickFindCategory;
  title: string;
  subtitle: string;
  /** In-app route to navigate to on select */
  path: string;
  /** Optional metric key to open in the Metric Explainer / Glossary */
  metricKey?: string;
  badge?: string;
}

export interface QuickFindLogEntry {
  id: number;
  query: string;
  selectedCategory: string | null;
  selectedTitle: string | null;
  selectedPath: string | null;
  resultCount: number;
  createdAt: string;
}

export interface RecoveryPerformanceBucket {
  rideCount: number;
  avgSleepHours: number | null;
  avgHrv: number | null;
  avgEf: number | null;
  avgDecouplingPct: number | null;
  avgRpe: number | null;
}

export interface RecoveryPerformanceComparison {
  pairedRideCount: number;
  ready: boolean;
  wellRested: RecoveryPerformanceBucket;
  lowerRecovery: RecoveryPerformanceBucket;
  takeaway: string | null;
}

export interface IntervalsSyncConfig {
  athleteId: string | null;
  hasApiKey: boolean;
  lastSyncedAt: string | null;
  syncedDaysCount: number;
}

export interface PersonalRecord {
  key: string;
  label: string;
  category: 'power' | 'volume';
  durationSec?: number;
  value: number;
  unit: string;
  workoutId: number;
  workoutTitle: string;
  achievedAt: string;
}

export interface PeriodSummary {
  startDate: string;
  endDate: string;
  rideCount: number;
  totalDurationSec: number;
  totalDistanceM: number;
  totalElevationGainM: number;
  totalTss: number;
  totalWorkKj: number;
  avgPower: number | null;
  avgNormalizedPower: number | null;
  avgHr: number | null;
  avgEfficiencyFactor: number | null;
  avgDecouplingPct: number | null;
  avgDraftPct: number | null;
  avgIntensityFactor: number | null;
  peakEftp: number | null;
  endCtl: number | null;
  endAtl: number | null;
  endTsb: number | null;
  mmp: MmpPoint[];
  powerZones: ZoneDistributionEntry[];
  hrZones: ZoneDistributionEntry[];
}

export interface PeriodComparison {
  periodA: PeriodSummary;
  periodB: PeriodSummary;
  deltas: {
    rideCount: number;
    durationSec: number;
    distanceM: number;
    elevationGainM: number;
    tss: number;
    avgEfficiencyFactor: number | null;
    avgDecouplingPct: number | null;
    avgDraftPct: number | null;
    peakEftp: number | null;
  };
}

export type MetricKey =
  | 'avg_power'
  | 'normalized_power'
  | 'intensity_factor'
  | 'tss'
  | 'variability_index'
  | 'work_kj'
  | 'w_per_kg'
  | 'eftp'
  | 'avg_hr'
  | 'efficiency_factor'
  | 'aerobic_decoupling'
  | 'avg_draft_pct'
  | 'ctl'
  | 'atl'
  | 'tsb'
  | 'avg_cadence'
  | 'avg_speed'
  | 'elevation_gain'
  | 'vo2max'
  | 'bikescore'
  | 'w_prime_bal'
  | 'acwr'
  | 'ctl_ramp'
  | 'hrr_60s'
  | 'recovery_time'
  | 'calories'
  | 'hrv'
  | 'sleep';

export interface MetricBenchmarkBand {
  label: string;
  min: number | null;
  max: number | null;
  color: string;
  summary: string;
}

export interface MetricExplainerContext {
  value: number | null;
  avgPower?: number | null;
  normalizedPower?: number | null;
  intensityFactor?: number | null;
  tss?: number | null;
  tssSource?: 'power' | 'hr' | 'none';
  ftpWatts?: number | null;
  weightKg?: number | null;
  durationSec?: number | null;
  avgHr?: number | null;
  maxHr?: number | null;
  lthr?: number | null;
  efFirstHalf?: number | null;
  efSecondHalf?: number | null;
  ctl?: number | null;
  atl?: number | null;
  tsb?: number | null;
  best20mPower?: number | null;
  best5mPower?: number | null;
  vo2MaxSource?: '5m_power' | 'ftp' | 'hr_ratio' | null;
  restingHr?: number | null;
  xPower?: number | null;
  cpWatts?: number | null;
  wPrimeKj?: number | null;
  minWBalPct?: number | null;
  acwr?: number | null;
  ctlRampRate?: number | null;
  hrrPeakHr?: number | null;
  hrrRecoveryHr?: number | null;
  recoveryHours?: number | null;
  recoveryFormula?: string | null;
  kcalPerHour?: number | null;
  fatPct?: number | null;
  carbPct?: number | null;
  deviceCalories?: number | null;
  caloriesSource?: string | null;
  caloriesFormula?: string | null;
  hrvBandLow?: number | null;
  hrvBandHigh?: number | null;
  hrvAvg30d?: number | null;
  sleepScore?: number | null;
  sleepAvg7d?: number | null;
  draftingPctOfRide?: number | null;
  avgPowerDrafting?: number | null;
  avgPowerSolo?: number | null;
  distanceM?: number | null;
  elevationGainM?: number | null;
  avgSpeedMps?: number | null;
  workKj?: number | null;
  age?: number | null;
  sex?: RiderSex | null;
}

export interface MetricExplainerDefinition {
  key: MetricKey;
  title: string;
  shortLabel: string;
  category: 'power' | 'cardio' | 'load' | 'pacing' | 'ride';
  shortTooltip: string;
  whatItMeasures: string;
  whyItMatters: string;
  formulaText: string;
  benchmarks: MetricBenchmarkBand[];
  buildLiveFormula: (ctx: MetricExplainerContext, units: UnitSystem) => string | null;
  getCoachingTakeaway: (value: number | null, ctx: MetricExplainerContext) => string;
}
