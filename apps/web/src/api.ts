import type {
  AcuteLoadSummary,
  AnchorChangeEntry,
  AnchorSource,
  CalorieStance,
  ChartMetricId,
  ChartPreset,
  ChartRangeOption,
  ChartScaleMode,
  ChartSeriesResponse,
  CoachingReport,
  CustomExercise,
  DailyWellness,
  GoalsSummary,
  ImpliedProfileMetrics,
  IntervalsSyncConfig,
  LoadOverrideSource,
  MapRideSummary,
  MmpPoint,
  MonodCpModel,
  MorningLegsFeel,
  MorningOverallFeel,
  MorningResourcesSummary,
  MuscleGroup,
  NextWorkoutRecommendation,
  PeriodComparison,
  PeriodSummary,
  PersonalRecord,
  PmcPoint,
  PriorBlockState,
  ProfileSnapshot,
  ProteinHitStatus,
  QuickFindItem,
  QuickFindLogEntry,
  RecoveryEstimate,
  RecoveryPerformanceComparison,
  RideCpMetrics,
  RideReport,
  RiderSex,
  SchedulePattern,
  SegmentAnalytics,
  SleepOverrideSource,
  StrengthExercise,
  StrengthVolumeLoadEstimate,
  WeightFuelSummary,
  WeightPhase,
  WellnessBaseline,
  WorkoutLap,
  WorkoutLoadSuggestion,
  WorkoutStreams,
  WorkoutSummary,
  WorkoutType,
  ZoneDefinition,
} from '@velolab/shared';

export interface HealthResponse {
  ok: boolean;
  counts: { total: number; demo: number; real: number };
  hasDemo: boolean;
}

export interface WeeklyTrendPoint {
  weekStart: string;
  rideCount: number;
  tss: number;
  totalKcal: number;
  durationSec: number;
  z2Hours: number;
  distanceM: number;
  elevationGainM: number;
  avgEf: number | null;
  avgDecoupling: number | null;
  peakEftp: number | null;
  zoneSeconds: number[];
}

export interface EftpSuggestion {
  workoutId: number;
  workoutTitle: string;
  achievedAt: string;
  eftpWatts: number;
  currentFtpWatts: number;
  deltaWatts: number;
}

export interface OverviewResponse {
  period: PeriodSummary;
  comparisonPeriod: PeriodSummary | null;
  pmc: PmcPoint[];
  acuteLoad?: AcuteLoadSummary;
  resources?: MorningResourcesSummary;
  allTimeMmp: MmpPoint[];
  personalRecords: PersonalRecord[];
  prsByWorkoutId: Record<number, PersonalRecord[]>;
  weeklyTrend: WeeklyTrendPoint[];
  eftpSuggestions: EftpSuggestion[];
  impliedProfile: ImpliedProfileMetrics;
  cpModel: MonodCpModel;
  recovery: RecoveryEstimate | null;
  coaching: CoachingReport;
  nextWorkout: NextWorkoutRecommendation;
  goals?: GoalsSummary;
  wellness: {
    entries: DailyWellness[];
    baseline: WellnessBaseline;
    performanceComparison: RecoveryPerformanceComparison;
  };
  currentProfile: ProfileSnapshot;
}

export interface ProfileResponse {
  snapshots: ProfileSnapshot[];
  current: ProfileSnapshot;
  eftpSuggestions: EftpSuggestion[];
  impliedProfile: ImpliedProfileMetrics;
  allTimeMmp: MmpPoint[];
  wellnessBaseline?: WellnessBaseline;
  anchorChanges?: AnchorChangeEntry[];
}

export interface SaveProfilePayload {
  effectiveDate: string;
  ftpWatts: number;
  weightKg: number;
  maxHr: number;
  restingHr: number;
  lthr: number;
  birthYear?: number | null;
  sex?: RiderSex | null;
  lt1PowerWatts?: number | null;
  lt1HrBpm?: number | null;
  ftpSource?: AnchorSource;
  lthrSource?: AnchorSource;
  gradualIntensityGuard?: boolean;
  medicalContextNote?: string | null;
  typicalWeeklyTss?: number | null;
  priorBlockState?: PriorBlockState;
  sleepNeedHours?: number | null;
  strideLengthM?: number | null;
  timezone?: string | null;
  schedulePattern?: SchedulePattern;
  powerZones?: ZoneDefinition[];
  hrZones?: ZoneDefinition[];
  notes?: string | null;
  anchorChangeReason?: string | null;
  recalculate?: boolean;
}

export interface UpdateJournalPayload {
  title?: string;
  workoutType?: WorkoutType;
  rpe?: number | null;
  notes?: string | null;
  routeName?: string | null;
  strengthExercises?: StrengthExercise[];
}

export interface CreateManualWorkoutPayload {
  date: string;
  title: string;
  workoutType: 'strength' | 'hike';
  durationMin: number;
  distanceM?: number;
  elevationGainM?: number;
  avgHr?: number | null;
  rpe?: number | null;
  notes?: string | null;
  routeName?: string | null;
  strengthExercises?: StrengthExercise[];
}

export interface ImportFileResult {
  filename: string;
  status: 'imported' | 'duplicate' | 'error';
  workout?: WorkoutSummary;
  isCroppedSubset?: boolean;
  parentWorkoutId?: number | null;
  detectedDeveloperFields?: string[];
  error?: string;
}

export interface ImportResponse {
  importedCount: number;
  duplicateCount: number;
  errorCount: number;
  results: ImportFileResult[];
}

export interface BackupSnapshotEntry {
  filename: string;
  sizeBytes: number;
  createdAt: string;
}

export interface BackupInfoResponse {
  dbPath: string;
  rawFitsDir: string | null;
  backupsDir: string | null;
  rawFitCount: number;
  counts: { total: number; demo: number; real: number };
  snapshots: BackupSnapshotEntry[];
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error((errBody as { error?: string }).error || `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () => fetchJson<HealthResponse>('/api/health'),

  seedDemo: () =>
    fetchJson<{ seeded: number; counts: HealthResponse['counts'] }>('/api/demo/seed', {
      method: 'POST',
    }),

  clearDemo: () =>
    fetchJson<{ deleted: number; counts: HealthResponse['counts'] }>('/api/demo', {
      method: 'DELETE',
    }),

  importFitFiles: async (files: File[]): Promise<ImportResponse> => {
    const formData = new FormData();
    for (const file of files) {
      formData.append('files', file, file.name);
    }
    return fetchJson<ImportResponse>('/api/import', {
      method: 'POST',
      body: formData,
    });
  },

  getOverview: (params: { startDate?: string; endDate?: string }) => {
    const qs = new URLSearchParams();
    if (params.startDate) qs.set('startDate', params.startDate);
    if (params.endDate) qs.set('endDate', params.endDate);
    const query = qs.toString();
    return fetchJson<OverviewResponse>(`/api/analytics/overview${query ? `?${query}` : ''}`);
  },

  listWorkouts: (params: {
    startDate?: string;
    endDate?: string;
    workoutType?: WorkoutType | '';
    search?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params.startDate) qs.set('startDate', params.startDate);
    if (params.endDate) qs.set('endDate', params.endDate);
    if (params.workoutType) qs.set('workoutType', params.workoutType);
    if (params.search) qs.set('search', params.search);
    const query = qs.toString();
    return fetchJson<{
      workouts: WorkoutSummary[];
      prsByWorkoutId: Record<number, PersonalRecord[]>;
    }>(`/api/workouts${query ? `?${query}` : ''}`);
  },

  getWorkout: (id: number, units: 'metric' | 'imperial' = 'imperial') =>
    fetchJson<{
      workout: WorkoutSummary;
      laps: WorkoutLap[];
      prs: PersonalRecord[];
      allTimeMmp: MmpPoint[];
      profile: ProfileSnapshot;
      cpModel: MonodCpModel;
      cpMetrics: RideCpMetrics | null;
      rideReport: RideReport;
      volumeEstimate?: StrengthVolumeLoadEstimate | null;
      loadSuggestion?: WorkoutLoadSuggestion | null;
    }>(`/api/workouts/${id}?units=${units}`),

  getWorkoutStreams: (id: number, maxPoints = 1800) =>
    fetchJson<{
      pointCount: number;
      originalPointCount: number;
      streams: WorkoutStreams;
      wBalPct: (number | null)[];
      cpModel: MonodCpModel;
      cpMetrics: RideCpMetrics | null;
    }>(`/api/workouts/${id}/streams?maxPoints=${maxPoints}`),

  inspectWorkoutSegment: (id: number, startSec: number, endSec: number) =>
    fetchJson<{ segment: SegmentAnalytics }>(`/api/workouts/${id}/segment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ startSec, endSec }),
    }),

  updateWorkoutJournal: (id: number, payload: UpdateJournalPayload) =>
    fetchJson<{ workout: WorkoutSummary }>(`/api/workouts/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  saveWorkoutLoadOverride: (
    id: number,
    payload: {
      loadOverrideTss: number;
      loadOverrideDurationSec?: number | null;
      loadOverrideSource: LoadOverrideSource;
      loadOverrideReason: string;
    }
  ) =>
    fetchJson<{ workout: WorkoutSummary }>(`/api/workouts/${id}/load-override`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  clearWorkoutLoadOverride: (id: number) =>
    fetchJson<{ workout: WorkoutSummary }>(`/api/workouts/${id}/load-override`, {
      method: 'DELETE',
    }),

  getWorkoutLoadSuggestion: (
    id: number,
    payload: { durationMin?: number | null; rpe?: number | null; units?: 'metric' | 'imperial' }
  ) =>
    fetchJson<{ suggestion: WorkoutLoadSuggestion }>(`/api/workouts/${id}/load-suggestion`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  dismissWorkoutHrWarning: (id: number, dismissed = true) =>
    fetchJson<{ workout: WorkoutSummary }>(`/api/workouts/${id}/dismiss-hr-warning`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dismissed }),
    }),

  createManualWorkout: (payload: CreateManualWorkoutPayload) =>
    fetchJson<{ workout: WorkoutSummary }>('/api/workouts/manual', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  deleteWorkout: (id: number) =>
    fetchJson<{ deleted: boolean }>(`/api/workouts/${id}`, { method: 'DELETE' }),

  getProfile: () => fetchJson<ProfileResponse>('/api/profile'),

  saveProfile: (payload: SaveProfilePayload) =>
    fetchJson<{ snapshot: ProfileSnapshot; recalculatedCount: number }>('/api/profile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  deleteProfileSnapshot: (id: number) =>
    fetchJson<{ deleted: boolean }>(`/api/profile/${id}`, { method: 'DELETE' }),

  recalculateWorkouts: () =>
    fetchJson<{ recalculatedCount: number }>('/api/profile/recalculate', {
      method: 'POST',
    }),

  applyImpliedProfile: (opts: { applyHr?: boolean; effectiveDate?: string } = {}) =>
    fetchJson<{
      snapshot: ProfileSnapshot;
      recalculatedCount: number;
      impliedProfile: ImpliedProfileMetrics;
    }>('/api/profile/apply-implied', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(opts),
    }),

  getMapRides: (params?: { startDate?: string; endDate?: string }) => {
    const qs = new URLSearchParams();
    if (params?.startDate) qs.set('startDate', params.startDate);
    if (params?.endDate) qs.set('endDate', params.endDate);
    const query = qs.toString();
    return fetchJson<{ routes: MapRideSummary[] }>(`/api/map/rides${query ? `?${query}` : ''}`);
  },

  comparePeriods: (params: { aStart: string; aEnd: string; bStart: string; bEnd: string }) => {
    const qs = new URLSearchParams(params);
    return fetchJson<{ comparison: PeriodComparison }>(`/api/analytics/compare?${qs.toString()}`);
  },

  getBackupInfo: () => fetchJson<BackupInfoResponse>('/api/backup/info'),

  createBackupSnapshot: () =>
    fetchJson<{ created: BackupSnapshotEntry; snapshots: BackupSnapshotEntry[] }>(
      '/api/backup/snapshot',
      { method: 'POST' }
    ),

  getIntervalsConfig: () => fetchJson<IntervalsSyncConfig>('/api/integrations/intervals'),

  saveIntervalsConfig: (payload: {
    athleteId?: string;
    apiKey?: string;
    disconnect?: boolean;
  }) =>
    fetchJson<IntervalsSyncConfig>('/api/integrations/intervals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  syncIntervalsWellness: (payload: {
    days?: number;
    athleteId?: string;
    apiKey?: string;
  } = {}) =>
    fetchJson<{
      syncedCount: number;
      totalDays: number;
      lastSyncedAt: string;
      baseline: WellnessBaseline;
    }>('/api/integrations/intervals/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  getChartSeries: (range: ChartRangeOption = '28') =>
    fetchJson<ChartSeriesResponse>(`/api/analytics/series?range=${encodeURIComponent(range)}`),

  getChartPresets: () => fetchJson<{ presets: ChartPreset[] }>('/api/chart/presets'),

  saveChartPreset: (payload: {
    name: string;
    metrics: ChartMetricId[];
    range: ChartRangeOption;
    mode: ChartScaleMode;
    rolling7d: boolean;
  }) =>
    fetchJson<{ preset: ChartPreset; presets: ChartPreset[] }>('/api/chart/presets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  deleteChartPreset: (id: string) =>
    fetchJson<{ deleted: boolean; presets: ChartPreset[] }>(`/api/chart/presets/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  setMorningFeel: (
    feel: MorningLegsFeel | null | undefined,
    date?: string,
    overall?: MorningOverallFeel | null
  ) =>
    fetchJson<{
      date: string;
      feel: MorningLegsFeel | null;
      overall: MorningOverallFeel | null;
    }>('/api/wellness/feel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(feel !== undefined ? { feel } : {}),
        ...(overall !== undefined ? { overall } : {}),
        date,
      }),
    }),

  setSleepOverride: (payload: {
    date?: string;
    hours?: number;
    minutes?: number;
    source?: SleepOverrideSource;
    reason?: string | null;
    clear?: boolean;
  }) =>
    fetchJson<{
      date: string;
      wellness: DailyWellness | null;
      resources: MorningResourcesSummary;
      baseline: WellnessBaseline;
    }>('/api/wellness/sleep-override', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  searchQuickFind: (query: string) =>
    fetchJson<{ query: string; total: number; items: QuickFindItem[] }>(
      `/api/search?q=${encodeURIComponent(query)}`
    ),

  logQuickFind: (payload: {
    query: string;
    selectedCategory?: string | null;
    selectedTitle?: string | null;
    selectedPath?: string | null;
    resultCount?: number;
  }) =>
    fetchJson<{ entry: QuickFindLogEntry }>('/api/search/log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  getQuickFindLogs: () => fetchJson<{ logs: QuickFindLogEntry[] }>('/api/search/logs'),

  listCustomExercises: () => fetchJson<{ exercises: CustomExercise[] }>('/api/exercises'),

  saveCustomExercise: (payload: {
    name: string;
    muscleGroup: MuscleGroup;
    equipment?: string | null;
    isBodyweight?: boolean;
    isUnilateral?: boolean;
  }) =>
    fetchJson<{ exercise: CustomExercise; exercises: CustomExercise[] }>('/api/exercises', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  logDailyWeight: (payload: { date?: string; weightKg?: number; targetWeightKg?: number }) =>
    fetchJson<{ date: string; wellness: DailyWellness | null; targetWeightKg: number }>(
      '/api/wellness/weight',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    ),

  syncIntervalsActivities: (payload?: { days?: number; includeWellness?: boolean }) =>
    fetchJson<{
      checkedCount: number;
      importedCount: number;
      skippedCount: number;
      errorCount: number;
      importedTitles: string[];
      errors: string[];
      wellnessSyncedCount: number;
      lastSyncedAt: string;
    }>('/api/integrations/intervals/sync-activities', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload ?? {}),
    }),

  getWeightFuel: () => fetchJson<WeightFuelSummary>('/api/weight-fuel'),

  saveWeightFuelCheckin: (payload: {
    date?: string;
    weightKg?: number | null;
    waistCm?: number | null;
    kcalConsumed?: number | null;
    proteinG?: number | null;
    carbsG?: number | null;
    fatG?: number | null;
    calorieStance?: CalorieStance | null;
    proteinHit?: ProteinHitStatus | null;
    nutritionNotes?: string | null;
  }) =>
    fetchJson<{ date: string; wellness: DailyWellness | null; summary: WeightFuelSummary }>(
      '/api/weight-fuel/checkin',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    ),

  saveWeightFuelSettings: (payload: {
    phase?: WeightPhase;
    targetRateKgPerWeek?: number;
    checkpointWeightKg?: number | null;
    targetWeightKg?: number | null;
    heightCm?: number | null;
  }) =>
    fetchJson<{ summary: WeightFuelSummary }>('/api/weight-fuel/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  importNutritionCsv: (csvText: string) =>
    fetchJson<{ source: string; importedCount: number; summary: WeightFuelSummary }>(
      '/api/weight-fuel/import-csv',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ csvText }),
      }
    ),

  getHealthConnectWebhookConfig: () =>
    fetchJson<{
      token: string;
      headerName: string;
      path: string;
      lastReceivedAt: string | null;
      lastSummary: string | null;
      lastSample: string | null;
      totalRecords: number;
    }>('/api/webhooks/health-connect/config'),
};
