import type {
  MmpPoint,
  PeriodSummary,
  PersonalRecord,
  PmcPoint,
  ProfileSnapshot,
  WorkoutLap,
  WorkoutStreams,
  WorkoutSummary,
  WorkoutType,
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
  durationSec: number;
  distanceM: number;
  elevationGainM: number;
  avgEf: number | null;
  avgDecoupling: number | null;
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
  allTimeMmp: MmpPoint[];
  personalRecords: PersonalRecord[];
  prsByWorkoutId: Record<number, PersonalRecord[]>;
  weeklyTrend: WeeklyTrendPoint[];
  eftpSuggestions: EftpSuggestion[];
  currentProfile: ProfileSnapshot;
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

  getWorkout: (id: number) =>
    fetchJson<{
      workout: WorkoutSummary;
      laps: WorkoutLap[];
      prs: PersonalRecord[];
      allTimeMmp: MmpPoint[];
    }>(`/api/workouts/${id}`),

  getWorkoutStreams: (id: number, maxPoints = 1800) =>
    fetchJson<{
      pointCount: number;
      originalPointCount: number;
      streams: WorkoutStreams;
    }>(`/api/workouts/${id}/streams?maxPoints=${maxPoints}`),

  deleteWorkout: (id: number) =>
    fetchJson<{ deleted: boolean }>(`/api/workouts/${id}`, { method: 'DELETE' }),
};
