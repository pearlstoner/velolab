import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  DEFAULT_HR_ZONES,
  DEFAULT_POWER_ZONES,
  type AnchorChangeEntry,
  type AnchorSource,
  type CalorieStance,
  type CustomExercise,
  type DailyWellness,
  type DraftStats,
  type GeoBounds,
  type HalfSplitStats,
  type LoadOverrideSource,
  type MmpPoint,
  type MorningLegsFeel,
  type MorningOverallFeel,
  type MuscleGroup,
  type PriorBlockState,
  type ProfileSnapshot,
  type ProteinHitStatus,
  type QuickFindLogEntry,
  type RiderSex,
  type SleepOverrideSource,
  type SchedulePattern,
  type StrengthExercise,
  type WorkoutLap,
  type WorkoutStreams,
  type WorkoutSummary,
  type WorkoutType,
  type ZoneDefinition,
  type ZoneDistributionEntry,
} from '@velolab/shared';
import { decodeStreams, encodeStreams } from './streams.js';

export interface CreateProfileInput {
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
}

export interface WorkoutFilter {
  startDate?: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
  workoutType?: WorkoutType;
  search?: string;
  includeCropped?: boolean;
  hasGpsOnly?: boolean;
}

export interface UpdateJournalInput {
  title?: string;
  workoutType?: WorkoutType;
  rpe?: number | null;
  notes?: string | null;
  routeName?: string | null;
  strengthExercises?: StrengthExercise[];
}

export interface UpdateLoadOverrideInput {
  loadOverrideTss: number;
  loadOverrideDurationSec?: number | null;
  loadOverrideSource: LoadOverrideSource;
  loadOverrideReason: string;
}

export type NewWorkoutInput = Omit<WorkoutSummary, 'id' | 'createdAt'>;

interface RawProfileRow {
  id: number;
  effective_date: string;
  ftp_watts: number;
  weight_kg: number;
  max_hr: number;
  resting_hr: number;
  lthr: number;
  birth_year: number | null;
  sex: string | null;
  lt1_power_watts: number | null;
  lt1_hr_bpm: number | null;
  ftp_source: string | null;
  lthr_source: string | null;
  gradual_intensity_guard: number | null;
  medical_context_note: string | null;
  typical_weekly_tss: number | null;
  prior_block_state: string | null;
  sleep_need_hours: number | null;
  stride_length_m: number | null;
  timezone: string | null;
  schedule_pattern: string | null;
  power_zones_json: string;
  hr_zones_json: string;
  notes: string | null;
  created_at: string;
}

interface RawWorkoutRow {
  id: number;
  file_hash: string;
  source_filename: string | null;
  started_at: string;
  ended_at: string;
  title: string;
  workout_type: string;
  workout_type_manual: number;
  rpe: number | null;
  notes: string | null;
  is_demo: number;
  route_name: string | null;
  duration_sec: number;
  moving_sec: number;
  distance_m: number;
  elevation_gain_m: number;
  elevation_loss_m: number;
  avg_power: number | null;
  max_power: number | null;
  normalized_power: number | null;
  intensity_factor: number | null;
  tss: number | null;
  tss_source: string;
  variability_index: number | null;
  work_kj: number | null;
  w_per_kg: number | null;
  eftp_watts: number | null;
  avg_hr: number | null;
  max_hr: number | null;
  efficiency_factor: number | null;
  aerobic_decoupling_pct: number | null;
  avg_cadence: number | null;
  max_cadence: number | null;
  avg_speed_mps: number | null;
  max_speed_mps: number | null;
  draft_stats_json: string;
  first_half_json: string | null;
  second_half_json: string | null;
  calories: number | null;
  has_power2: number;
  has_lr_balance: number;
  has_core_temp: number;
  has_gps: number;
  start_lat: number | null;
  start_lng: number | null;
  bounds_json: string | null;
  ftp_used: number;
  weight_used_kg: number;
  lthr_used: number;
  mmp_json: string;
  power_zones_json: string;
  hr_zones_json: string;
  is_cropped_subset: number;
  parent_workout_id: number | null;
  strength_exercises_json: string | null;
  activity_steps: number | null;
  load_override_tss: number | null;
  load_override_duration_sec: number | null;
  load_override_source: string | null;
  load_override_reason: string | null;
  load_override_at: string | null;
  hr_warning_dismissed_at: string | null;
  created_at: string;
}

interface RawLapRow {
  id: number;
  workout_id: number;
  lap_index: number;
  start_sec: number;
  end_sec: number;
  duration_sec: number;
  distance_m: number;
  avg_power: number | null;
  normalized_power: number | null;
  max_power: number | null;
  avg_hr: number | null;
  max_hr: number | null;
  avg_cadence: number | null;
  avg_speed_mps: number | null;
  elevation_gain_m: number | null;
  avg_draft_pct: number | null;
}

function mapProfileRow(row: RawProfileRow): ProfileSnapshot {
  return {
    id: row.id,
    effectiveDate: row.effective_date,
    ftpWatts: row.ftp_watts,
    weightKg: row.weight_kg,
    maxHr: row.max_hr,
    restingHr: row.resting_hr,
    lthr: row.lthr,
    birthYear: row.birth_year ?? null,
    sex: (row.sex as RiderSex | null) ?? null,
    lt1PowerWatts: row.lt1_power_watts ?? null,
    lt1HrBpm: row.lt1_hr_bpm ?? null,
    ftpSource: (row.ftp_source === 'tested' ? 'tested' : 'estimated') as AnchorSource,
    lthrSource: (row.lthr_source === 'tested' ? 'tested' : 'estimated') as AnchorSource,
    gradualIntensityGuard: Boolean(row.gradual_intensity_guard),
    medicalContextNote: row.medical_context_note ?? null,
    typicalWeeklyTss: row.typical_weekly_tss ?? null,
    priorBlockState: (
      row.prior_block_state === 'hard_block' || row.prior_block_state === 'break'
        ? row.prior_block_state
        : 'normal'
    ) as PriorBlockState,
    sleepNeedHours: row.sleep_need_hours ?? 7.5,
    strideLengthM: row.stride_length_m ?? 0.75,
    timezone: row.timezone ?? 'America/New_York',
    schedulePattern: (row.schedule_pattern === 'stacked' ? 'stacked' : 'separate') as SchedulePattern,
    powerZones: JSON.parse(row.power_zones_json) as ZoneDefinition[],
    hrZones: JSON.parse(row.hr_zones_json) as ZoneDefinition[],
    notes: row.notes,
    createdAt: row.created_at,
  };
}

function mapWorkoutRow(row: RawWorkoutRow): WorkoutSummary {
  return {
    id: row.id,
    fileHash: row.file_hash,
    sourceFilename: row.source_filename,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    title: row.title,
    workoutType: row.workout_type as WorkoutType,
    workoutTypeManual: row.workout_type_manual === 1,
    rpe: row.rpe,
    notes: row.notes,
    isDemo: row.is_demo === 1,
    routeName: row.route_name,
    durationSec: row.duration_sec,
    movingSec: row.moving_sec,
    distanceM: row.distance_m,
    elevationGainM: row.elevation_gain_m,
    elevationLossM: row.elevation_loss_m,
    avgPower: row.avg_power,
    maxPower: row.max_power,
    normalizedPower: row.normalized_power,
    intensityFactor: row.intensity_factor,
    tss: row.tss,
    tssSource: row.tss_source as 'power' | 'hr' | 'none',
    variabilityIndex: row.variability_index,
    workKj: row.work_kj,
    wPerKg: row.w_per_kg,
    eftpWatts: row.eftp_watts,
    avgHr: row.avg_hr,
    maxHr: row.max_hr,
    efficiencyFactor: row.efficiency_factor,
    aerobicDecouplingPct: row.aerobic_decoupling_pct,
    avgCadence: row.avg_cadence,
    maxCadence: row.max_cadence,
    avgSpeedMps: row.avg_speed_mps,
    maxSpeedMps: row.max_speed_mps,
    draftStats: JSON.parse(row.draft_stats_json) as DraftStats,
    firstHalf: row.first_half_json ? (JSON.parse(row.first_half_json) as HalfSplitStats) : null,
    secondHalf: row.second_half_json ? (JSON.parse(row.second_half_json) as HalfSplitStats) : null,
    calories: row.calories,
    hasPower2: row.has_power2 === 1,
    hasLrBalance: row.has_lr_balance === 1,
    hasCoreTemp: row.has_core_temp === 1,
    hasGps: row.has_gps === 1,
    startLat: row.start_lat,
    startLng: row.start_lng,
    bounds: row.bounds_json ? (JSON.parse(row.bounds_json) as GeoBounds) : null,
    ftpUsed: row.ftp_used,
    weightUsedKg: row.weight_used_kg,
    lthrUsed: row.lthr_used,
    mmp: JSON.parse(row.mmp_json) as MmpPoint[],
    powerZones: JSON.parse(row.power_zones_json) as ZoneDistributionEntry[],
    hrZones: JSON.parse(row.hr_zones_json) as ZoneDistributionEntry[],
    isCroppedSubset: row.is_cropped_subset === 1,
    parentWorkoutId: row.parent_workout_id,
    strengthExercises: row.strength_exercises_json
      ? (JSON.parse(row.strength_exercises_json) as StrengthExercise[])
      : [],
    activitySteps: row.activity_steps ?? null,
    loadOverrideTss: row.load_override_tss ?? null,
    loadOverrideDurationSec: row.load_override_duration_sec ?? null,
    loadOverrideSource:
      row.load_override_source === 'manual' ||
      row.load_override_source === 'session_rpe' ||
      row.load_override_source === 'volume_estimate'
        ? (row.load_override_source as LoadOverrideSource)
        : null,
    loadOverrideReason: row.load_override_reason ?? null,
    loadOverrideAt: row.load_override_at ?? null,
    hrWarningDismissedAt: row.hr_warning_dismissed_at ?? null,
    createdAt: row.created_at,
  };
}

function mapLapRow(row: RawLapRow): WorkoutLap {
  return {
    id: row.id,
    workoutId: row.workout_id,
    lapIndex: row.lap_index,
    startSec: row.start_sec,
    endSec: row.end_sec,
    durationSec: row.duration_sec,
    distanceM: row.distance_m,
    avgPower: row.avg_power,
    normalizedPower: row.normalized_power,
    maxPower: row.max_power,
    avgHr: row.avg_hr,
    maxHr: row.max_hr,
    avgCadence: row.avg_cadence,
    avgSpeedMps: row.avg_speed_mps,
    elevationGainM: row.elevation_gain_m,
    avgDraftPct: row.avg_draft_pct,
  };
}

export class VeloDatabase {
  public readonly db: DatabaseSync;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.migrate();
    this.ensureDefaultProfile();
  }

  close(): void {
    this.db.close();
  }

  /**
   * Creates a consistent, self-contained SQLite backup file (safely consolidating WAL)
   * using SQLite's VACUUM INTO statement.
   */
  createConsistentBackup(destPath: string): void {
    mkdirSync(dirname(destPath), { recursive: true });
    const escaped = destPath.replace(/'/g, "''");
    this.db.exec(`VACUUM INTO '${escaped}'`);
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS profile_snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        effective_date TEXT NOT NULL UNIQUE,
        ftp_watts REAL NOT NULL,
        weight_kg REAL NOT NULL,
        max_hr INTEGER NOT NULL,
        resting_hr INTEGER NOT NULL,
        lthr INTEGER NOT NULL,
        power_zones_json TEXT NOT NULL,
        hr_zones_json TEXT NOT NULL,
        notes TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS workouts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        file_hash TEXT NOT NULL UNIQUE,
        source_filename TEXT,
        started_at TEXT NOT NULL,
        ended_at TEXT NOT NULL,
        title TEXT NOT NULL,
        workout_type TEXT NOT NULL DEFAULT 'endurance',
        rpe INTEGER,
        notes TEXT,
        is_demo INTEGER NOT NULL DEFAULT 0,
        route_name TEXT,
        duration_sec REAL NOT NULL,
        moving_sec REAL NOT NULL,
        distance_m REAL NOT NULL,
        elevation_gain_m REAL NOT NULL,
        elevation_loss_m REAL NOT NULL,
        avg_power REAL,
        max_power REAL,
        normalized_power REAL,
        intensity_factor REAL,
        tss REAL,
        tss_source TEXT NOT NULL DEFAULT 'none',
        variability_index REAL,
        work_kj REAL,
        w_per_kg REAL,
        eftp_watts REAL,
        avg_hr REAL,
        max_hr REAL,
        efficiency_factor REAL,
        aerobic_decoupling_pct REAL,
        avg_cadence REAL,
        max_cadence REAL,
        avg_speed_mps REAL,
        max_speed_mps REAL,
        draft_stats_json TEXT NOT NULL,
        first_half_json TEXT,
        second_half_json TEXT,
        calories REAL,
        has_power2 INTEGER NOT NULL DEFAULT 0,
        has_lr_balance INTEGER NOT NULL DEFAULT 0,
        has_core_temp INTEGER NOT NULL DEFAULT 0,
        has_gps INTEGER NOT NULL DEFAULT 0,
        start_lat REAL,
        start_lng REAL,
        bounds_json TEXT,
        ftp_used REAL NOT NULL,
        weight_used_kg REAL NOT NULL,
        lthr_used INTEGER NOT NULL,
        mmp_json TEXT NOT NULL,
        power_zones_json TEXT NOT NULL,
        hr_zones_json TEXT NOT NULL,
        is_cropped_subset INTEGER NOT NULL DEFAULT 0,
        parent_workout_id INTEGER REFERENCES workouts(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_workouts_started_at ON workouts(started_at);
      CREATE INDEX IF NOT EXISTS idx_workouts_is_demo ON workouts(is_demo);

      CREATE TABLE IF NOT EXISTS workout_streams (
        workout_id INTEGER PRIMARY KEY REFERENCES workouts(id) ON DELETE CASCADE,
        point_count INTEGER NOT NULL,
        stream_blob BLOB NOT NULL
      );

      CREATE TABLE IF NOT EXISTS workout_laps (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workout_id INTEGER NOT NULL REFERENCES workouts(id) ON DELETE CASCADE,
        lap_index INTEGER NOT NULL,
        start_sec REAL NOT NULL,
        end_sec REAL NOT NULL,
        duration_sec REAL NOT NULL,
        distance_m REAL NOT NULL,
        avg_power REAL,
        normalized_power REAL,
        max_power REAL,
        avg_hr REAL,
        max_hr REAL,
        avg_cadence REAL,
        avg_speed_mps REAL,
        elevation_gain_m REAL,
        avg_draft_pct REAL
      );

      CREATE INDEX IF NOT EXISTS idx_workout_laps_workout ON workout_laps(workout_id, lap_index);

      CREATE TABLE IF NOT EXISTS daily_wellness (
        date TEXT PRIMARY KEY,
        sleep_secs REAL,
        sleep_score REAL,
        sleep_quality INTEGER,
        hrv REAL,
        hrv_sdnn REAL,
        resting_hr REAL,
        weight_kg REAL,
        steps INTEGER,
        readiness REAL,
        source TEXT NOT NULL DEFAULT 'intervals',
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS anchor_changes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        effective_date TEXT NOT NULL,
        field TEXT NOT NULL,
        old_value TEXT,
        new_value TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'user',
        reason TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_anchor_changes_date ON anchor_changes(effective_date DESC, id DESC);

      CREATE TABLE IF NOT EXISTS health_connect_nutrition_records (
        record_id TEXT PRIMARY KEY,
        local_date TEXT NOT NULL,
        data_origin TEXT NOT NULL,
        meal_name TEXT,
        kcal REAL NOT NULL DEFAULT 0,
        protein_g REAL NOT NULL DEFAULT 0,
        carbs_g REAL NOT NULL DEFAULT 0,
        fat_g REAL NOT NULL DEFAULT 0,
        fiber_g REAL NOT NULL DEFAULT 0,
        saturated_fat_g REAL NOT NULL DEFAULT 0,
        monounsaturated_fat_g REAL NOT NULL DEFAULT 0,
        polyunsaturated_fat_g REAL NOT NULL DEFAULT 0,
        trans_fat_g REAL NOT NULL DEFAULT 0,
        cholesterol_mg REAL NOT NULL DEFAULT 0,
        sodium_mg REAL NOT NULL DEFAULT 0,
        potassium_mg REAL NOT NULL DEFAULT 0,
        magnesium_mg REAL NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_hc_nutrition_local_date ON health_connect_nutrition_records(local_date);
    `);

    // Additive Phase 4 schema migrations (safe for existing user DBs)
    const profileCols = new Set(
      (
        this.db.prepare('PRAGMA table_info(profile_snapshots)').all() as Array<{ name: string }>
      ).map((c) => c.name)
    );
    if (!profileCols.has('birth_year')) {
      this.db.exec('ALTER TABLE profile_snapshots ADD COLUMN birth_year INTEGER');
    }
    if (!profileCols.has('sex')) {
      this.db.exec('ALTER TABLE profile_snapshots ADD COLUMN sex TEXT');
    }
    if (!profileCols.has('lt1_power_watts')) {
      this.db.exec('ALTER TABLE profile_snapshots ADD COLUMN lt1_power_watts REAL');
    }
    if (!profileCols.has('lt1_hr_bpm')) {
      this.db.exec('ALTER TABLE profile_snapshots ADD COLUMN lt1_hr_bpm INTEGER');
    }
    if (!profileCols.has('ftp_source')) {
      this.db.exec("ALTER TABLE profile_snapshots ADD COLUMN ftp_source TEXT DEFAULT 'estimated'");
    }
    if (!profileCols.has('lthr_source')) {
      this.db.exec("ALTER TABLE profile_snapshots ADD COLUMN lthr_source TEXT DEFAULT 'estimated'");
    }
    if (!profileCols.has('gradual_intensity_guard')) {
      this.db.exec('ALTER TABLE profile_snapshots ADD COLUMN gradual_intensity_guard INTEGER NOT NULL DEFAULT 0');
    }
    if (!profileCols.has('medical_context_note')) {
      this.db.exec('ALTER TABLE profile_snapshots ADD COLUMN medical_context_note TEXT');
    }
    if (!profileCols.has('typical_weekly_tss')) {
      this.db.exec('ALTER TABLE profile_snapshots ADD COLUMN typical_weekly_tss REAL');
    }
    if (!profileCols.has('prior_block_state')) {
      this.db.exec("ALTER TABLE profile_snapshots ADD COLUMN prior_block_state TEXT DEFAULT 'normal'");
    }
    if (!profileCols.has('sleep_need_hours')) {
      this.db.exec('ALTER TABLE profile_snapshots ADD COLUMN sleep_need_hours REAL DEFAULT 7.5');
    }
    if (!profileCols.has('stride_length_m')) {
      this.db.exec('ALTER TABLE profile_snapshots ADD COLUMN stride_length_m REAL DEFAULT 0.75');
    }
    if (!profileCols.has('timezone')) {
      this.db.exec("ALTER TABLE profile_snapshots ADD COLUMN timezone TEXT DEFAULT 'America/New_York'");
    }
    if (!profileCols.has('schedule_pattern')) {
      this.db.exec("ALTER TABLE profile_snapshots ADD COLUMN schedule_pattern TEXT DEFAULT 'separate'");
    }

    const workoutCols = new Set(
      (this.db.prepare('PRAGMA table_info(workouts)').all() as Array<{ name: string }>).map(
        (c) => c.name
      )
    );
    if (!workoutCols.has('workout_type_manual')) {
      this.db.exec(
        'ALTER TABLE workouts ADD COLUMN workout_type_manual INTEGER NOT NULL DEFAULT 0'
      );
    }
    if (!workoutCols.has('strength_exercises_json')) {
      this.db.exec(
        "ALTER TABLE workouts ADD COLUMN strength_exercises_json TEXT NOT NULL DEFAULT '[]'"
      );
    }
    if (!workoutCols.has('activity_steps')) {
      this.db.exec('ALTER TABLE workouts ADD COLUMN activity_steps INTEGER');
    }
    if (!workoutCols.has('load_override_tss')) {
      this.db.exec('ALTER TABLE workouts ADD COLUMN load_override_tss REAL');
    }
    if (!workoutCols.has('load_override_duration_sec')) {
      this.db.exec('ALTER TABLE workouts ADD COLUMN load_override_duration_sec REAL');
    }
    if (!workoutCols.has('load_override_source')) {
      this.db.exec('ALTER TABLE workouts ADD COLUMN load_override_source TEXT');
    }
    if (!workoutCols.has('load_override_reason')) {
      this.db.exec('ALTER TABLE workouts ADD COLUMN load_override_reason TEXT');
    }
    if (!workoutCols.has('load_override_at')) {
      this.db.exec('ALTER TABLE workouts ADD COLUMN load_override_at TEXT');
    }
    if (!workoutCols.has('hr_warning_dismissed_at')) {
      this.db.exec('ALTER TABLE workouts ADD COLUMN hr_warning_dismissed_at TEXT');
    }

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS quick_find_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        query TEXT NOT NULL,
        selected_category TEXT,
        selected_title TEXT,
        selected_path TEXT,
        result_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_quick_find_logs_created ON quick_find_logs(created_at DESC, id DESC);

      CREATE TABLE IF NOT EXISTS custom_exercises (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE COLLATE NOCASE,
        muscle_group TEXT NOT NULL DEFAULT 'upper',
        equipment TEXT,
        is_bodyweight INTEGER NOT NULL DEFAULT 0,
        is_unilateral INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);

    const wellnessCols = new Set(
      (this.db.prepare('PRAGMA table_info(daily_wellness)').all() as Array<{ name: string }>).map(
        (c) => c.name
      )
    );
    if (!wellnessCols.has('morning_feel')) {
      this.db.exec('ALTER TABLE daily_wellness ADD COLUMN morning_feel TEXT');
    }
    if (!wellnessCols.has('morning_overall')) {
      this.db.exec('ALTER TABLE daily_wellness ADD COLUMN morning_overall TEXT');
    }
    if (!wellnessCols.has('sleep_override_secs')) {
      this.db.exec('ALTER TABLE daily_wellness ADD COLUMN sleep_override_secs INTEGER');
    }
    if (!wellnessCols.has('sleep_override_source')) {
      this.db.exec('ALTER TABLE daily_wellness ADD COLUMN sleep_override_source TEXT');
    }
    if (!wellnessCols.has('sleep_override_reason')) {
      this.db.exec('ALTER TABLE daily_wellness ADD COLUMN sleep_override_reason TEXT');
    }
    if (!wellnessCols.has('sleep_override_at')) {
      this.db.exec('ALTER TABLE daily_wellness ADD COLUMN sleep_override_at TEXT');
    }
    if (!wellnessCols.has('kcal_consumed')) {
      this.db.exec('ALTER TABLE daily_wellness ADD COLUMN kcal_consumed REAL');
    }
    if (!wellnessCols.has('protein_g')) {
      this.db.exec('ALTER TABLE daily_wellness ADD COLUMN protein_g REAL');
    }
    if (!wellnessCols.has('carbs_g')) {
      this.db.exec('ALTER TABLE daily_wellness ADD COLUMN carbs_g REAL');
    }
    if (!wellnessCols.has('fat_g')) {
      this.db.exec('ALTER TABLE daily_wellness ADD COLUMN fat_g REAL');
    }
    if (!wellnessCols.has('fiber_g')) {
      this.db.exec('ALTER TABLE daily_wellness ADD COLUMN fiber_g REAL');
    }
    if (!wellnessCols.has('saturated_fat_g')) {
      this.db.exec('ALTER TABLE daily_wellness ADD COLUMN saturated_fat_g REAL');
    }
    if (!wellnessCols.has('monounsaturated_fat_g')) {
      this.db.exec('ALTER TABLE daily_wellness ADD COLUMN monounsaturated_fat_g REAL');
    }
    if (!wellnessCols.has('polyunsaturated_fat_g')) {
      this.db.exec('ALTER TABLE daily_wellness ADD COLUMN polyunsaturated_fat_g REAL');
    }
    if (!wellnessCols.has('trans_fat_g')) {
      this.db.exec('ALTER TABLE daily_wellness ADD COLUMN trans_fat_g REAL');
    }
    if (!wellnessCols.has('cholesterol_mg')) {
      this.db.exec('ALTER TABLE daily_wellness ADD COLUMN cholesterol_mg REAL');
    }
    if (!wellnessCols.has('sodium_mg')) {
      this.db.exec('ALTER TABLE daily_wellness ADD COLUMN sodium_mg REAL');
    }

    const hcRecCols = new Set(
      (
        this.db.prepare('PRAGMA table_info(health_connect_nutrition_records)').all() as Array<{
          name: string;
        }>
      ).map((c) => c.name)
    );
    if (!hcRecCols.has('saturated_fat_g')) {
      this.db.exec(
        'ALTER TABLE health_connect_nutrition_records ADD COLUMN saturated_fat_g REAL NOT NULL DEFAULT 0'
      );
    }
    if (!hcRecCols.has('monounsaturated_fat_g')) {
      this.db.exec(
        'ALTER TABLE health_connect_nutrition_records ADD COLUMN monounsaturated_fat_g REAL NOT NULL DEFAULT 0'
      );
    }
    if (!hcRecCols.has('polyunsaturated_fat_g')) {
      this.db.exec(
        'ALTER TABLE health_connect_nutrition_records ADD COLUMN polyunsaturated_fat_g REAL NOT NULL DEFAULT 0'
      );
    }
    if (!hcRecCols.has('trans_fat_g')) {
      this.db.exec(
        'ALTER TABLE health_connect_nutrition_records ADD COLUMN trans_fat_g REAL NOT NULL DEFAULT 0'
      );
    }
    if (!hcRecCols.has('cholesterol_mg')) {
      this.db.exec(
        'ALTER TABLE health_connect_nutrition_records ADD COLUMN cholesterol_mg REAL NOT NULL DEFAULT 0'
      );
    }

    // One-time cleanup: remove legacy pre-alias zero-macro ghost rows (`hc_%` where kcal > 0
    // but protein=carbs=fat=0) on any date that already has real macro-parsed records, and recompute.
    const ghostDates = (
      this.db
        .prepare(
          `SELECT DISTINCT g.local_date
           FROM health_connect_nutrition_records g
           WHERE g.record_id LIKE 'hc_%'
             AND g.kcal > 0 AND g.protein_g = 0 AND g.carbs_g = 0 AND g.fat_g = 0
             AND EXISTS (
               SELECT 1 FROM health_connect_nutrition_records r
               WHERE r.local_date = g.local_date
                 AND (r.protein_g > 0 OR r.carbs_g > 0 OR r.fat_g > 0)
             )`
        )
        .all() as Array<{ local_date: string }>
    ).map((r) => r.local_date);

    if (ghostDates.length > 0) {
      this.db
        .prepare(
          `DELETE FROM health_connect_nutrition_records
           WHERE record_id LIKE 'hc_%'
             AND kcal > 0 AND protein_g = 0 AND carbs_g = 0 AND fat_g = 0
             AND local_date IN (${ghostDates.map(() => '?').join(',')})`
        )
        .run(...ghostDates);
      for (const date of ghostDates) {
        const totals = this.db
          .prepare(
            `SELECT SUM(kcal) as kcal FROM health_connect_nutrition_records WHERE local_date = ?`
          )
          .get(date) as { kcal: number | null } | undefined;
        if (totals && totals.kcal != null) {
          this.db
            .prepare(
              `UPDATE daily_wellness
               SET kcal_consumed = ?, updated_at = datetime('now')
               WHERE date = ?`
            )
            .run(Math.round(totals.kcal), date);
        }
      }
    }

    // One-time cleanup: remove HC Webhook "Test webhook" dummy rows (Chicken bowl 620 / Oatmeal 350
    // from com.google.android.apps.fitness) and recompute affected dates in daily_wellness.
    const testDummyDates = (
      this.db
        .prepare(
          `SELECT DISTINCT local_date
           FROM health_connect_nutrition_records
           WHERE data_origin = 'com.google.android.apps.fitness'
             AND record_id LIKE 'hc_%'
             AND meal_name IN ('Chicken bowl', 'Oatmeal')
             AND kcal IN (620, 350)`
        )
        .all() as Array<{ local_date: string }>
    ).map((r) => r.local_date);

    if (testDummyDates.length > 0) {
      this.db
        .prepare(
          `DELETE FROM health_connect_nutrition_records
           WHERE data_origin = 'com.google.android.apps.fitness'
             AND record_id LIKE 'hc_%'
             AND meal_name IN ('Chicken bowl', 'Oatmeal')
             AND kcal IN (620, 350)`
        )
        .run();
      for (const date of testDummyDates) {
        const totals = this.db
          .prepare(
            `SELECT COUNT(*) as cnt,
                    SUM(kcal) as kcal, SUM(protein_g) as protein_g, SUM(carbs_g) as carbs_g,
                    SUM(fat_g) as fat_g, SUM(fiber_g) as fiber_g,
                    SUM(saturated_fat_g) as saturated_fat_g,
                    SUM(monounsaturated_fat_g) as monounsaturated_fat_g,
                    SUM(polyunsaturated_fat_g) as polyunsaturated_fat_g,
                    SUM(trans_fat_g) as trans_fat_g,
                    SUM(cholesterol_mg) as cholesterol_mg,
                    SUM(sodium_mg) as sodium_mg, SUM(potassium_mg) as potassium_mg,
                    SUM(magnesium_mg) as magnesium_mg
             FROM health_connect_nutrition_records WHERE local_date = ?`
          )
          .get(date) as Record<string, number | null> | undefined;
        if (!totals || !totals.cnt) {
          this.db
            .prepare(
              `UPDATE daily_wellness
               SET kcal_consumed = NULL, protein_g = NULL, carbs_g = NULL, fat_g = NULL,
                   fiber_g = NULL, saturated_fat_g = NULL, monounsaturated_fat_g = NULL,
                   polyunsaturated_fat_g = NULL, trans_fat_g = NULL, cholesterol_mg = NULL,
                   sodium_mg = NULL, potassium_mg = NULL, magnesium_mg = NULL,
                   nutrition_source = NULL, updated_at = datetime('now')
               WHERE date = ? AND nutrition_source = 'health_connect'`
            )
            .run(date);
        } else {
          const r1 = (v: number | null) => (v != null ? Math.round(v * 10) / 10 : null);
          this.db
            .prepare(
              `UPDATE daily_wellness
               SET kcal_consumed = ?, protein_g = ?, carbs_g = ?, fat_g = ?, fiber_g = ?,
                   saturated_fat_g = ?, monounsaturated_fat_g = ?, polyunsaturated_fat_g = ?,
                   trans_fat_g = ?, cholesterol_mg = ?, sodium_mg = ?, potassium_mg = ?,
                   magnesium_mg = ?, updated_at = datetime('now')
               WHERE date = ?`
            )
            .run(
              totals.kcal != null ? Math.round(totals.kcal) : null,
              r1(totals.protein_g),
              r1(totals.carbs_g),
              r1(totals.fat_g),
              r1(totals.fiber_g),
              r1(totals.saturated_fat_g),
              r1(totals.monounsaturated_fat_g),
              r1(totals.polyunsaturated_fat_g),
              r1(totals.trans_fat_g),
              totals.cholesterol_mg != null && totals.cholesterol_mg > 0
                ? Math.round(totals.cholesterol_mg)
                : null,
              totals.sodium_mg != null && totals.sodium_mg > 0 ? Math.round(totals.sodium_mg) : null,
              totals.potassium_mg != null && totals.potassium_mg > 0
                ? Math.round(totals.potassium_mg)
                : null,
              totals.magnesium_mg != null && totals.magnesium_mg > 0
                ? Math.round(totals.magnesium_mg)
                : null,
              date
            );
        }
      }
    }
    if (!wellnessCols.has('potassium_mg')) {
      this.db.exec('ALTER TABLE daily_wellness ADD COLUMN potassium_mg REAL');
    }
    if (!wellnessCols.has('magnesium_mg')) {
      this.db.exec('ALTER TABLE daily_wellness ADD COLUMN magnesium_mg REAL');
    }
    if (!wellnessCols.has('calorie_stance')) {
      this.db.exec('ALTER TABLE daily_wellness ADD COLUMN calorie_stance TEXT');
    }
    if (!wellnessCols.has('protein_hit')) {
      this.db.exec('ALTER TABLE daily_wellness ADD COLUMN protein_hit TEXT');
    }
    if (!wellnessCols.has('nutrition_notes')) {
      this.db.exec('ALTER TABLE daily_wellness ADD COLUMN nutrition_notes TEXT');
    }
    if (!wellnessCols.has('nutrition_source')) {
      this.db.exec('ALTER TABLE daily_wellness ADD COLUMN nutrition_source TEXT');
    }
    if (!wellnessCols.has('waist_cm')) {
      this.db.exec('ALTER TABLE daily_wellness ADD COLUMN waist_cm REAL');
    }
  }

  private ensureDefaultProfile(): void {
    const row = this.db.prepare('SELECT COUNT(*) as cnt FROM profile_snapshots').get() as {
      cnt: number;
    };
    if (row.cnt === 0) {
      this.createProfileSnapshot({
        effectiveDate: '2020-01-01',
        ftpWatts: 250,
        weightKg: 75,
        maxHr: 188,
        restingHr: 54,
        lthr: 170,
        notes: 'Initial default profile — update with your current FTP, weight, and HR thresholds.',
      });
    }
  }

  listProfileSnapshots(): ProfileSnapshot[] {
    const rows = this.db
      .prepare('SELECT * FROM profile_snapshots ORDER BY effective_date DESC')
      .all() as unknown as RawProfileRow[];
    return rows.map(mapProfileRow);
  }

  getProfileForDate(isoTimestampOrDate: string): ProfileSnapshot {
    const dateOnly = isoTimestampOrDate.slice(0, 10);
    const match = this.db
      .prepare(
        'SELECT * FROM profile_snapshots WHERE effective_date <= ? ORDER BY effective_date DESC LIMIT 1'
      )
      .get(dateOnly) as unknown as RawProfileRow | undefined;

    if (match) return mapProfileRow(match);

    const earliest = this.db
      .prepare('SELECT * FROM profile_snapshots ORDER BY effective_date ASC LIMIT 1')
      .get() as unknown as RawProfileRow;
    return mapProfileRow(earliest);
  }

  createProfileSnapshot(input: CreateProfileInput): ProfileSnapshot {
    const powerZones = input.powerZones ?? DEFAULT_POWER_ZONES;
    const hrZones = input.hrZones ?? DEFAULT_HR_ZONES;

    const stmt = this.db.prepare(`
      INSERT INTO profile_snapshots (
        effective_date, ftp_watts, weight_kg, max_hr, resting_hr, lthr,
        birth_year, sex, lt1_power_watts, lt1_hr_bpm, ftp_source, lthr_source,
        gradual_intensity_guard, medical_context_note, typical_weekly_tss, prior_block_state,
        sleep_need_hours, stride_length_m, timezone, schedule_pattern,
        power_zones_json, hr_zones_json, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(effective_date) DO UPDATE SET
        ftp_watts = excluded.ftp_watts,
        weight_kg = excluded.weight_kg,
        max_hr = excluded.max_hr,
        resting_hr = excluded.resting_hr,
        lthr = excluded.lthr,
        birth_year = excluded.birth_year,
        sex = excluded.sex,
        lt1_power_watts = excluded.lt1_power_watts,
        lt1_hr_bpm = excluded.lt1_hr_bpm,
        ftp_source = excluded.ftp_source,
        lthr_source = excluded.lthr_source,
        gradual_intensity_guard = excluded.gradual_intensity_guard,
        medical_context_note = excluded.medical_context_note,
        typical_weekly_tss = excluded.typical_weekly_tss,
        prior_block_state = excluded.prior_block_state,
        sleep_need_hours = excluded.sleep_need_hours,
        stride_length_m = excluded.stride_length_m,
        timezone = excluded.timezone,
        schedule_pattern = excluded.schedule_pattern,
        power_zones_json = excluded.power_zones_json,
        hr_zones_json = excluded.hr_zones_json,
        notes = excluded.notes
    `);

    stmt.run(
      input.effectiveDate,
      input.ftpWatts,
      input.weightKg,
      input.maxHr,
      input.restingHr,
      input.lthr,
      input.birthYear ?? null,
      input.sex ?? null,
      input.lt1PowerWatts ?? null,
      input.lt1HrBpm ?? null,
      input.ftpSource ?? 'estimated',
      input.lthrSource ?? 'estimated',
      input.gradualIntensityGuard ? 1 : 0,
      input.medicalContextNote ?? null,
      input.typicalWeeklyTss ?? null,
      input.priorBlockState ?? 'normal',
      input.sleepNeedHours ?? 7.5,
      input.strideLengthM ?? 0.75,
      input.timezone?.trim() || 'America/New_York',
      input.schedulePattern === 'stacked' ? 'stacked' : 'separate',
      JSON.stringify(powerZones),
      JSON.stringify(hrZones),
      input.notes ?? null
    );

    const row = this.db
      .prepare('SELECT * FROM profile_snapshots WHERE effective_date = ?')
      .get(input.effectiveDate) as unknown as RawProfileRow;
    return mapProfileRow(row);
  }

  deleteProfileSnapshot(id: number): boolean {
    const countRow = this.db.prepare('SELECT COUNT(*) as cnt FROM profile_snapshots').get() as {
      cnt: number;
    };
    if (countRow.cnt <= 1) {
      throw new Error('Cannot delete the last remaining profile snapshot.');
    }
    const result = this.db.prepare('DELETE FROM profile_snapshots WHERE id = ?').run(id);
    return Number(result.changes) > 0;
  }

  findWorkoutByHash(fileHash: string): WorkoutSummary | null {
    const row = this.db
      .prepare('SELECT * FROM workouts WHERE file_hash = ?')
      .get(fileHash) as unknown as RawWorkoutRow | undefined;
    return row ? mapWorkoutRow(row) : null;
  }

  /**
   * Finds existing workouts whose time span overlaps with [startedAt, endedAt].
   * Used to identify Biketerra zoomed/cropped exports of an already-imported full ride.
   */
  findOverlappingWorkouts(startedAt: string, endedAt: string): WorkoutSummary[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM workouts
         WHERE started_at <= ? AND ended_at >= ?
         ORDER BY duration_sec DESC`
      )
      .all(endedAt, startedAt) as unknown as RawWorkoutRow[];
    return rows.map(mapWorkoutRow);
  }

  insertWorkout(
    summary: NewWorkoutInput,
    streams: WorkoutStreams,
    laps: WorkoutLap[]
  ): WorkoutSummary {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const insertStmt = this.db.prepare(`
        INSERT INTO workouts (
          file_hash, source_filename, started_at, ended_at, title, workout_type, workout_type_manual,
          rpe, notes, is_demo, route_name,
          duration_sec, moving_sec, distance_m, elevation_gain_m, elevation_loss_m,
          avg_power, max_power, normalized_power, intensity_factor, tss, tss_source,
          variability_index, work_kj, w_per_kg, eftp_watts,
          avg_hr, max_hr, efficiency_factor, aerobic_decoupling_pct,
          avg_cadence, max_cadence, avg_speed_mps, max_speed_mps,
          draft_stats_json, first_half_json, second_half_json, calories,
          has_power2, has_lr_balance, has_core_temp,
          has_gps, start_lat, start_lng, bounds_json,
          ftp_used, weight_used_kg, lthr_used,
          mmp_json, power_zones_json, hr_zones_json,
          is_cropped_subset, parent_workout_id, strength_exercises_json, activity_steps
        ) VALUES (
          ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?,
          ?, ?, ?,
          ?, ?, ?, ?
        )
      `);

      const res = insertStmt.run(
        summary.fileHash,
        summary.sourceFilename,
        summary.startedAt,
        summary.endedAt,
        summary.title,
        summary.workoutType,
        summary.workoutTypeManual ? 1 : 0,
        summary.rpe,
        summary.notes,
        summary.isDemo ? 1 : 0,
        summary.routeName,
        summary.durationSec,
        summary.movingSec,
        summary.distanceM,
        summary.elevationGainM,
        summary.elevationLossM,
        summary.avgPower,
        summary.maxPower,
        summary.normalizedPower,
        summary.intensityFactor,
        summary.tss,
        summary.tssSource,
        summary.variabilityIndex,
        summary.workKj,
        summary.wPerKg,
        summary.eftpWatts,
        summary.avgHr,
        summary.maxHr,
        summary.efficiencyFactor,
        summary.aerobicDecouplingPct,
        summary.avgCadence,
        summary.maxCadence,
        summary.avgSpeedMps,
        summary.maxSpeedMps,
        JSON.stringify(summary.draftStats),
        summary.firstHalf ? JSON.stringify(summary.firstHalf) : null,
        summary.secondHalf ? JSON.stringify(summary.secondHalf) : null,
        summary.calories,
        summary.hasPower2 ? 1 : 0,
        summary.hasLrBalance ? 1 : 0,
        summary.hasCoreTemp ? 1 : 0,
        summary.hasGps ? 1 : 0,
        summary.startLat,
        summary.startLng,
        summary.bounds ? JSON.stringify(summary.bounds) : null,
        summary.ftpUsed,
        summary.weightUsedKg,
        summary.lthrUsed,
        JSON.stringify(summary.mmp),
        JSON.stringify(summary.powerZones),
        JSON.stringify(summary.hrZones),
        summary.isCroppedSubset ? 1 : 0,
        summary.parentWorkoutId,
        JSON.stringify(summary.strengthExercises ?? []),
        summary.activitySteps ?? null
      );

      const workoutId = Number(res.lastInsertRowid);

      const blob = encodeStreams(streams);
      this.db
        .prepare(
          'INSERT INTO workout_streams (workout_id, point_count, stream_blob) VALUES (?, ?, ?)'
        )
        .run(workoutId, streams.elapsedSec.length, blob);

      if (laps.length > 0) {
        const lapStmt = this.db.prepare(`
          INSERT INTO workout_laps (
            workout_id, lap_index, start_sec, end_sec, duration_sec, distance_m,
            avg_power, normalized_power, max_power, avg_hr, max_hr,
            avg_cadence, avg_speed_mps, elevation_gain_m, avg_draft_pct
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const lap of laps) {
          lapStmt.run(
            workoutId,
            lap.lapIndex,
            lap.startSec,
            lap.endSec,
            lap.durationSec,
            lap.distanceM,
            lap.avgPower,
            lap.normalizedPower,
            lap.maxPower,
            lap.avgHr,
            lap.maxHr,
            lap.avgCadence,
            lap.avgSpeedMps,
            lap.elevationGainM,
            lap.avgDraftPct
          );
        }
      }

      this.db.exec('COMMIT');
      const inserted = this.getWorkoutById(workoutId);
      if (!inserted) throw new Error('Failed to retrieve newly inserted workout');
      return inserted;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  getWorkoutById(id: number): WorkoutSummary | null {
    const row = this.db
      .prepare('SELECT * FROM workouts WHERE id = ?')
      .get(id) as unknown as RawWorkoutRow | undefined;
    return row ? mapWorkoutRow(row) : null;
  }

  getWorkoutStreams(workoutId: number): WorkoutStreams | null {
    const row = this.db
      .prepare('SELECT stream_blob FROM workout_streams WHERE workout_id = ?')
      .get(workoutId) as unknown as { stream_blob: Uint8Array } | undefined;
    if (!row) return null;
    return decodeStreams(row.stream_blob);
  }

  getWorkoutLaps(workoutId: number): WorkoutLap[] {
    const rows = this.db
      .prepare('SELECT * FROM workout_laps WHERE workout_id = ? ORDER BY lap_index ASC')
      .all(workoutId) as unknown as RawLapRow[];
    return rows.map(mapLapRow);
  }

  listWorkouts(filter: WorkoutFilter = {}): WorkoutSummary[] {
    const clauses: string[] = [];
    const params: (string | number)[] = [];

    if (!filter.includeCropped) {
      clauses.push('is_cropped_subset = 0');
    }
    if (filter.startDate) {
      clauses.push('substr(started_at, 1, 10) >= ?');
      params.push(filter.startDate);
    }
    if (filter.endDate) {
      clauses.push('substr(started_at, 1, 10) <= ?');
      params.push(filter.endDate);
    }
    if (filter.workoutType) {
      clauses.push('workout_type = ?');
      params.push(filter.workoutType);
    }
    if (filter.hasGpsOnly) {
      clauses.push('has_gps = 1');
    }
    if (filter.search && filter.search.trim().length > 0) {
      const q = `%${filter.search.trim().toLowerCase()}%`;
      clauses.push(
        '(LOWER(title) LIKE ? OR LOWER(COALESCE(route_name, \'\')) LIKE ? OR LOWER(COALESCE(notes, \'\')) LIKE ?)'
      );
      params.push(q, q, q);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const sql = `SELECT * FROM workouts ${where} ORDER BY started_at DESC`;
    const rows = this.db.prepare(sql).all(...params) as unknown as RawWorkoutRow[];
    return rows.map(mapWorkoutRow);
  }

  private sanitizeStrengthExercises(list: StrengthExercise[]): StrengthExercise[] {
    return list.map((ex) => {
      const cleanSets = (ex.setDetails ?? []).map((s) => ({
        reps: Math.min(50, Math.max(1, Math.round(Number(s.reps) || 1))),
        weightKg:
          s.weightKg != null && Number.isFinite(Number(s.weightKg)) && Number(s.weightKg) >= 0
            ? Math.min(500, Math.round(Number(s.weightKg) * 100) / 100)
            : null,
      }));
      const first = cleanSets[0];
      return {
        ...ex,
        sets: Math.min(20, Math.max(1, cleanSets.length || Math.round(Number(ex.sets) || 1))),
        reps: first ? first.reps : Math.min(50, Math.max(1, Math.round(Number(ex.reps) || 1))),
        weightKg:
          first !== undefined
            ? first.weightKg
            : ex.weightKg != null && Number.isFinite(Number(ex.weightKg)) && Number(ex.weightKg) >= 0
              ? Math.min(500, Math.round(Number(ex.weightKg) * 100) / 100)
              : null,
        setDetails: cleanSets.length > 0 ? cleanSets : undefined,
      };
    });
  }

  updateWorkoutJournal(id: number, input: UpdateJournalInput): WorkoutSummary | null {
    const existing = this.getWorkoutById(id);
    if (!existing) return null;

    const workoutTypeManual =
      input.workoutType !== undefined ? 1 : existing.workoutTypeManual ? 1 : 0;

    this.db
      .prepare(
        `UPDATE workouts
         SET title = ?, workout_type = ?, workout_type_manual = ?, rpe = ?, notes = ?, route_name = ?, strength_exercises_json = ?
         WHERE id = ?`
      )
      .run(
        input.title !== undefined ? input.title : existing.title,
        input.workoutType !== undefined ? input.workoutType : existing.workoutType,
        workoutTypeManual,
        input.rpe !== undefined ? input.rpe : existing.rpe,
        input.notes !== undefined ? input.notes : existing.notes,
        input.routeName !== undefined ? input.routeName : existing.routeName,
        JSON.stringify(
          input.strengthExercises !== undefined
            ? this.sanitizeStrengthExercises(input.strengthExercises)
            : existing.strengthExercises
        ),
        id
      );

    return this.getWorkoutById(id);
  }

  updateWorkoutAnalytics(id: number, updated: NewWorkoutInput): WorkoutSummary | null {
    this.db
      .prepare(
        `UPDATE workouts SET
          workout_type = ?,
          avg_power = ?, max_power = ?, normalized_power = ?, intensity_factor = ?,
          tss = ?, tss_source = ?, variability_index = ?, work_kj = ?, w_per_kg = ?,
          eftp_watts = ?, avg_hr = ?, max_hr = ?, efficiency_factor = ?,
          aerobic_decoupling_pct = ?, draft_stats_json = ?, first_half_json = ?,
          second_half_json = ?, ftp_used = ?, weight_used_kg = ?, lthr_used = ?,
          mmp_json = ?, power_zones_json = ?, hr_zones_json = ?
        WHERE id = ?`
      )
      .run(
        updated.workoutType,
        updated.avgPower,
        updated.maxPower,
        updated.normalizedPower,
        updated.intensityFactor,
        updated.tss,
        updated.tssSource,
        updated.variabilityIndex,
        updated.workKj,
        updated.wPerKg,
        updated.eftpWatts,
        updated.avgHr,
        updated.maxHr,
        updated.efficiencyFactor,
        updated.aerobicDecouplingPct,
        JSON.stringify(updated.draftStats),
        updated.firstHalf ? JSON.stringify(updated.firstHalf) : null,
        updated.secondHalf ? JSON.stringify(updated.secondHalf) : null,
        updated.ftpUsed,
        updated.weightUsedKg,
        updated.lthrUsed,
        JSON.stringify(updated.mmp),
        JSON.stringify(updated.powerZones),
        JSON.stringify(updated.hrZones),
        id
      );
    return this.getWorkoutById(id);
  }

  deleteWorkout(id: number): boolean {
    const res = this.db.prepare('DELETE FROM workouts WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  deleteDemoWorkouts(): number {
    const res = this.db.prepare('DELETE FROM workouts WHERE is_demo = 1').run();
    return Number(res.changes);
  }

  countWorkouts(): { total: number; demo: number; real: number } {
    const row = this.db
      .prepare(
        `SELECT
          COUNT(*) as total,
          SUM(CASE WHEN is_demo = 1 THEN 1 ELSE 0 END) as demo,
          SUM(CASE WHEN is_demo = 0 THEN 1 ELSE 0 END) as real
         FROM workouts`
      )
      .get() as unknown as { total: number; demo: number | null; real: number | null };
    return {
      total: row.total,
      demo: row.demo ?? 0,
      real: row.real ?? 0,
    };
  }

  // ── App Settings (local-only integration config) ──────────────────────────
  getSetting(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as
      | { value: string }
      | undefined;
    return row ? row.value : null;
  }

  setSetting(key: string, value: string): void {
    this.db
      .prepare(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES (?, ?, datetime('now'))
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
      )
      .run(key, value);
  }

  deleteSetting(key: string): void {
    this.db.prepare('DELETE FROM app_settings WHERE key = ?').run(key);
  }

  // ── Daily Wellness (Sleep, Overnight HRV, Resting HR, Steps, Weight) ──────
  upsertDailyWellness(
    entries: Array<Omit<DailyWellness, 'updatedAt'>>
  ): number {
    if (entries.length === 0) return 0;
    const stmt = this.db.prepare(`
      INSERT INTO daily_wellness (
        date, sleep_secs, sleep_score, sleep_quality,
        hrv, hrv_sdnn, resting_hr, weight_kg, steps, readiness,
        kcal_consumed, protein_g, carbs_g, fat_g, nutrition_source,
        source, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(date) DO UPDATE SET
        sleep_secs = COALESCE(excluded.sleep_secs, daily_wellness.sleep_secs),
        sleep_score = COALESCE(excluded.sleep_score, daily_wellness.sleep_score),
        sleep_quality = COALESCE(excluded.sleep_quality, daily_wellness.sleep_quality),
        hrv = COALESCE(excluded.hrv, daily_wellness.hrv),
        hrv_sdnn = COALESCE(excluded.hrv_sdnn, daily_wellness.hrv_sdnn),
        resting_hr = COALESCE(excluded.resting_hr, daily_wellness.resting_hr),
        weight_kg = COALESCE(excluded.weight_kg, daily_wellness.weight_kg),
        steps = COALESCE(excluded.steps, daily_wellness.steps),
        readiness = COALESCE(excluded.readiness, daily_wellness.readiness),
        kcal_consumed = COALESCE(daily_wellness.kcal_consumed, excluded.kcal_consumed),
        protein_g = COALESCE(daily_wellness.protein_g, excluded.protein_g),
        carbs_g = COALESCE(daily_wellness.carbs_g, excluded.carbs_g),
        fat_g = COALESCE(daily_wellness.fat_g, excluded.fat_g),
        nutrition_source = COALESCE(daily_wellness.nutrition_source, excluded.nutrition_source),
        source = excluded.source,
        updated_at = datetime('now')
    `);

    this.db.exec('BEGIN');
    try {
      for (const e of entries) {
        stmt.run(
          e.date,
          e.sleepSecs,
          e.sleepScore,
          e.sleepQuality,
          e.hrv,
          e.hrvSdnn,
          e.restingHr,
          e.weightKg,
          e.steps,
          e.readiness,
          e.kcalConsumed ?? null,
          e.proteinG ?? null,
          e.carbsG ?? null,
          e.fatG ?? null,
          e.nutritionSource ?? null,
          e.source
        );
      }
      this.db.exec('COMMIT');
      return entries.length;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  listDailyWellness(startDate?: string, endDate?: string): DailyWellness[] {
    const clauses: string[] = [];
    const params: string[] = [];
    if (startDate) {
      clauses.push('date >= ?');
      params.push(startDate);
    }
    if (endDate) {
      clauses.push('date <= ?');
      params.push(endDate);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db
      .prepare(`SELECT * FROM daily_wellness ${where} ORDER BY date ASC`)
      .all(...params) as Array<{
      date: string;
      sleep_secs: number | null;
      sleep_score: number | null;
      sleep_quality: number | null;
      hrv: number | null;
      hrv_sdnn: number | null;
      resting_hr: number | null;
      weight_kg: number | null;
      steps: number | null;
      readiness: number | null;
      morning_feel: string | null;
      morning_overall: string | null;
      sleep_override_secs: number | null;
      sleep_override_source: string | null;
      sleep_override_reason: string | null;
      sleep_override_at: string | null;
      kcal_consumed: number | null;
      protein_g: number | null;
      carbs_g: number | null;
      fat_g: number | null;
      fiber_g: number | null;
      saturated_fat_g: number | null;
      monounsaturated_fat_g: number | null;
      polyunsaturated_fat_g: number | null;
      trans_fat_g: number | null;
      cholesterol_mg: number | null;
      sodium_mg: number | null;
      potassium_mg: number | null;
      magnesium_mg: number | null;
      calorie_stance: string | null;
      protein_hit: string | null;
      nutrition_notes: string | null;
      nutrition_source: string | null;
      waist_cm: number | null;
      source: string;
      updated_at: string;
    }>;

    return rows.map((r) => ({
      date: r.date,
      sleepSecs: r.sleep_secs,
      sleepScore: r.sleep_score,
      sleepQuality: r.sleep_quality,
      hrv: r.hrv,
      hrvSdnn: r.hrv_sdnn,
      restingHr: r.resting_hr,
      weightKg: r.weight_kg,
      steps: r.steps,
      readiness: r.readiness,
      morningFeel:
        r.morning_feel === 'fresh' ||
        r.morning_feel === 'normal' ||
        r.morning_feel === 'heavy' ||
        r.morning_feel === 'leaden'
          ? (r.morning_feel as MorningLegsFeel)
          : null,
      morningOverall:
        r.morning_overall === 'good' ||
        r.morning_overall === 'flat' ||
        r.morning_overall === 'rough'
          ? (r.morning_overall as MorningOverallFeel)
          : null,
      sleepOverrideSecs: r.sleep_override_secs ?? null,
      sleepOverrideSource:
        r.sleep_override_source === 'cpap' || r.sleep_override_source === 'manual'
          ? (r.sleep_override_source as SleepOverrideSource)
          : null,
      sleepOverrideReason: r.sleep_override_reason ?? null,
      sleepOverrideAt: r.sleep_override_at ?? null,
      kcalConsumed: r.kcal_consumed ?? null,
      proteinG: r.protein_g ?? null,
      carbsG: r.carbs_g ?? null,
      fatG: r.fat_g ?? null,
      fiberG: r.fiber_g ?? null,
      saturatedFatG: r.saturated_fat_g ?? null,
      monounsaturatedFatG: r.monounsaturated_fat_g ?? null,
      polyunsaturatedFatG: r.polyunsaturated_fat_g ?? null,
      transFatG: r.trans_fat_g ?? null,
      cholesterolMg: r.cholesterol_mg ?? null,
      sodiumMg: r.sodium_mg ?? null,
      potassiumMg: r.potassium_mg ?? null,
      magnesiumMg: r.magnesium_mg ?? null,
      calorieStance:
        r.calorie_stance === 'deficit' ||
        r.calorie_stance === 'maintenance' ||
        r.calorie_stance === 'surplus'
          ? (r.calorie_stance as CalorieStance)
          : null,
      proteinHit:
        r.protein_hit === 'hit' || r.protein_hit === 'close' || r.protein_hit === 'low'
          ? (r.protein_hit as ProteinHitStatus)
          : null,
      nutritionNotes: r.nutrition_notes ?? null,
      nutritionSource: r.nutrition_source ?? null,
      waistCm: r.waist_cm ?? null,
      source: r.source,
      updatedAt: r.updated_at,
    }));
  }

  setMorningFeel(
    date: string,
    feel: MorningLegsFeel | null | undefined,
    overall?: MorningOverallFeel | null
  ): void {
    const existing = this.getDailyWellnessByDate(date);
    const nextFeel = feel !== undefined ? feel : (existing?.morningFeel ?? null);
    const nextOverall =
      overall !== undefined ? overall : (existing?.morningOverall ?? null);
    this.db
      .prepare(
        `INSERT INTO daily_wellness (date, morning_feel, morning_overall, source, updated_at)
         VALUES (?, ?, ?, 'manual', datetime('now'))
         ON CONFLICT(date) DO UPDATE SET
           morning_feel = excluded.morning_feel,
           morning_overall = excluded.morning_overall,
           updated_at = datetime('now')`
      )
      .run(date, nextFeel, nextOverall);
  }

  updateWorkoutLoadOverride(id: number, input: UpdateLoadOverrideInput): WorkoutSummary | null {
    const existing = this.getWorkoutById(id);
    if (!existing) return null;
    const nowIso = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE workouts
         SET load_override_tss = ?,
             load_override_duration_sec = ?,
             load_override_source = ?,
             load_override_reason = ?,
             load_override_at = ?
         WHERE id = ?`
      )
      .run(
        Math.round(input.loadOverrideTss * 10) / 10,
        input.loadOverrideDurationSec != null && input.loadOverrideDurationSec > 0
          ? Math.round(input.loadOverrideDurationSec)
          : null,
        input.loadOverrideSource,
        input.loadOverrideReason.trim(),
        nowIso,
        id
      );
    return this.getWorkoutById(id);
  }

  clearWorkoutLoadOverride(id: number): WorkoutSummary | null {
    const existing = this.getWorkoutById(id);
    if (!existing) return null;
    this.db
      .prepare(
        `UPDATE workouts
         SET load_override_tss = NULL,
             load_override_duration_sec = NULL,
             load_override_source = NULL,
             load_override_reason = NULL,
             load_override_at = NULL
         WHERE id = ?`
      )
      .run(id);
    return this.getWorkoutById(id);
  }

  setHrWarningDismissed(id: number, dismissed: boolean): WorkoutSummary | null {
    const existing = this.getWorkoutById(id);
    if (!existing) return null;
    this.db
      .prepare('UPDATE workouts SET hr_warning_dismissed_at = ? WHERE id = ?')
      .run(dismissed ? new Date().toISOString() : null, id);
    return this.getWorkoutById(id);
  }

  setSleepOverride(
    date: string,
    input:
      | { clear: true }
      | {
          clear?: false;
          sleepSecs: number;
          source: SleepOverrideSource;
          reason: string | null;
        }
  ): DailyWellness | null {
    if (input.clear) {
      this.db
        .prepare(
          `UPDATE daily_wellness
           SET sleep_override_secs = NULL,
               sleep_override_source = NULL,
               sleep_override_reason = NULL,
               sleep_override_at = NULL,
               updated_at = datetime('now')
           WHERE date = ?`
        )
        .run(date);
    } else {
      this.db
        .prepare(
          `INSERT INTO daily_wellness (
             date, sleep_override_secs, sleep_override_source, sleep_override_reason, sleep_override_at, source, updated_at
           ) VALUES (?, ?, ?, ?, datetime('now'), 'manual', datetime('now'))
           ON CONFLICT(date) DO UPDATE SET
             sleep_override_secs = excluded.sleep_override_secs,
             sleep_override_source = excluded.sleep_override_source,
             sleep_override_reason = excluded.sleep_override_reason,
             sleep_override_at = datetime('now'),
             updated_at = datetime('now')`
        )
        .run(date, Math.round(input.sleepSecs), input.source, input.reason);
    }
    return this.getDailyWellnessByDate(date);
  }

  setDailyWeight(date: string, weightKg: number): DailyWellness | null {
    const rounded = Math.round(weightKg * 10) / 10;
    this.db
      .prepare(
        `INSERT INTO daily_wellness (date, weight_kg, source, updated_at)
         VALUES (?, ?, 'manual', datetime('now'))
         ON CONFLICT(date) DO UPDATE SET
           weight_kg = excluded.weight_kg,
           updated_at = datetime('now')`
      )
      .run(date, rounded);
    return this.getDailyWellnessByDate(date);
  }

  upsertDailyNutrition(input: {
    date: string;
    weightKg?: number | null;
    waistCm?: number | null;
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
  }): DailyWellness | null {
    const existing = this.getDailyWellnessByDate(input.date);
    const pick = <T>(val: T | undefined, fallback: T | null | undefined): T | null =>
      val !== undefined ? val : (fallback ?? null);
    this.db
      .prepare(
        `INSERT INTO daily_wellness (
           date, weight_kg, waist_cm, kcal_consumed, protein_g, carbs_g, fat_g, fiber_g,
           saturated_fat_g, monounsaturated_fat_g, polyunsaturated_fat_g, trans_fat_g, cholesterol_mg,
           sodium_mg, potassium_mg, magnesium_mg, calorie_stance, protein_hit,
           nutrition_notes, nutrition_source, source, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual', datetime('now'))
         ON CONFLICT(date) DO UPDATE SET
           weight_kg = excluded.weight_kg,
           waist_cm = excluded.waist_cm,
           kcal_consumed = excluded.kcal_consumed,
           protein_g = excluded.protein_g,
           carbs_g = excluded.carbs_g,
           fat_g = excluded.fat_g,
           fiber_g = excluded.fiber_g,
           saturated_fat_g = excluded.saturated_fat_g,
           monounsaturated_fat_g = excluded.monounsaturated_fat_g,
           polyunsaturated_fat_g = excluded.polyunsaturated_fat_g,
           trans_fat_g = excluded.trans_fat_g,
           cholesterol_mg = excluded.cholesterol_mg,
           sodium_mg = excluded.sodium_mg,
           potassium_mg = excluded.potassium_mg,
           magnesium_mg = excluded.magnesium_mg,
           calorie_stance = excluded.calorie_stance,
           protein_hit = excluded.protein_hit,
           nutrition_notes = excluded.nutrition_notes,
           nutrition_source = excluded.nutrition_source,
           updated_at = datetime('now')`
      )
      .run(
        input.date,
        pick(input.weightKg, existing?.weightKg),
        pick(input.waistCm, existing?.waistCm),
        pick(input.kcalConsumed, existing?.kcalConsumed),
        pick(input.proteinG, existing?.proteinG),
        pick(input.carbsG, existing?.carbsG),
        pick(input.fatG, existing?.fatG),
        pick(input.fiberG, existing?.fiberG),
        pick(input.saturatedFatG, existing?.saturatedFatG),
        pick(input.monounsaturatedFatG, existing?.monounsaturatedFatG),
        pick(input.polyunsaturatedFatG, existing?.polyunsaturatedFatG),
        pick(input.transFatG, existing?.transFatG),
        pick(input.cholesterolMg, existing?.cholesterolMg),
        pick(input.sodiumMg, existing?.sodiumMg),
        pick(input.potassiumMg, existing?.potassiumMg),
        pick(input.magnesiumMg, existing?.magnesiumMg),
        pick(input.calorieStance, existing?.calorieStance),
        pick(input.proteinHit, existing?.proteinHit),
        pick(input.nutritionNotes, existing?.nutritionNotes),
        pick(input.nutritionSource, existing?.nutritionSource)
      );
    return this.getDailyWellnessByDate(input.date);
  }

  /**
   * Idempotently stores individual Android Health Connect nutrition records by record_id,
   * then recomputes exact daily totals into daily_wellness for every affected local date.
   * Re-syncing the same records never double-counts; editing a meal updates the daily total.
   */
  upsertHealthConnectNutritionRecords(
    records: Array<{
      recordId: string;
      localDate: string;
      dataOrigin: string;
      mealName: string | null;
      kcal: number;
      proteinG: number;
      carbsG: number;
      fatG: number;
      fiberG: number;
      saturatedFatG: number;
      monounsaturatedFatG: number;
      polyunsaturatedFatG: number;
      transFatG: number;
      cholesterolMg: number;
      sodiumMg: number;
      potassiumMg: number;
      magnesiumMg: number;
    }>
  ): { processed: number; datesUpdated: string[] } {
    if (records.length === 0) return { processed: 0, datesUpdated: [] };

    const upsertStmt = this.db.prepare(`
      INSERT INTO health_connect_nutrition_records (
        record_id, local_date, data_origin, meal_name,
        kcal, protein_g, carbs_g, fat_g, fiber_g,
        saturated_fat_g, monounsaturated_fat_g, polyunsaturated_fat_g, trans_fat_g, cholesterol_mg,
        sodium_mg, potassium_mg, magnesium_mg, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(record_id) DO UPDATE SET
        local_date = excluded.local_date,
        data_origin = excluded.data_origin,
        meal_name = excluded.meal_name,
        kcal = excluded.kcal,
        protein_g = excluded.protein_g,
        carbs_g = excluded.carbs_g,
        fat_g = excluded.fat_g,
        fiber_g = excluded.fiber_g,
        saturated_fat_g = excluded.saturated_fat_g,
        monounsaturated_fat_g = excluded.monounsaturated_fat_g,
        polyunsaturated_fat_g = excluded.polyunsaturated_fat_g,
        trans_fat_g = excluded.trans_fat_g,
        cholesterol_mg = excluded.cholesterol_mg,
        sodium_mg = excluded.sodium_mg,
        potassium_mg = excluded.potassium_mg,
        magnesium_mg = excluded.magnesium_mg,
        updated_at = datetime('now')
    `);

    const sumStmt = this.db.prepare(`
      SELECT
        SUM(kcal) as kcal,
        SUM(protein_g) as protein_g,
        SUM(carbs_g) as carbs_g,
        SUM(fat_g) as fat_g,
        SUM(fiber_g) as fiber_g,
        SUM(saturated_fat_g) as saturated_fat_g,
        SUM(monounsaturated_fat_g) as monounsaturated_fat_g,
        SUM(polyunsaturated_fat_g) as polyunsaturated_fat_g,
        SUM(trans_fat_g) as trans_fat_g,
        SUM(cholesterol_mg) as cholesterol_mg,
        SUM(sodium_mg) as sodium_mg,
        SUM(potassium_mg) as potassium_mg,
        SUM(magnesium_mg) as magnesium_mg
      FROM health_connect_nutrition_records
      WHERE local_date = ?
    `);

    const prevDateStmt = this.db.prepare(
      'SELECT local_date FROM health_connect_nutrition_records WHERE record_id = ?'
    );

    // Group incoming record IDs by (localDate, dataOrigin) so multi-item window syncs
    // (e.g. HC Webhook "Past 1 Day") automatically prune items deleted or replaced in Cronometer.
    const incomingByDateOrigin = new Map<string, { localDate: string; dataOrigin: string; ids: string[] }>();
    for (const r of records) {
      const key = `${r.localDate}|${r.dataOrigin}`;
      const bucket = incomingByDateOrigin.get(key) ?? {
        localDate: r.localDate,
        dataOrigin: r.dataOrigin,
        ids: [],
      };
      bucket.ids.push(r.recordId);
      incomingByDateOrigin.set(key, bucket);
    }

    const affectedDates = new Set<string>();
    this.db.exec('BEGIN');
    try {
      for (const bucket of incomingByDateOrigin.values()) {
        if (bucket.ids.length >= 2) {
          const placeholders = bucket.ids.map(() => '?').join(',');
          this.db
            .prepare(
              `DELETE FROM health_connect_nutrition_records
               WHERE local_date = ? AND data_origin = ? AND record_id NOT IN (${placeholders})`
            )
            .run(bucket.localDate, bucket.dataOrigin, ...bucket.ids);
          affectedDates.add(bucket.localDate);
        }
      }

      for (const r of records) {
        const prev = prevDateStmt.get(r.recordId) as { local_date: string } | undefined;
        if (prev?.local_date && prev.local_date !== r.localDate) {
          affectedDates.add(prev.local_date);
        }
        upsertStmt.run(
          r.recordId,
          r.localDate,
          r.dataOrigin,
          r.mealName,
          r.kcal,
          r.proteinG,
          r.carbsG,
          r.fatG,
          r.fiberG,
          r.saturatedFatG,
          r.monounsaturatedFatG,
          r.polyunsaturatedFatG,
          r.transFatG,
          r.cholesterolMg,
          r.sodiumMg,
          r.potassiumMg,
          r.magnesiumMg
        );
        affectedDates.add(r.localDate);
      }

      for (const date of affectedDates) {
        const totals = sumStmt.get(date) as
          | {
              kcal: number | null;
              protein_g: number | null;
              carbs_g: number | null;
              fat_g: number | null;
              fiber_g: number | null;
              saturated_fat_g: number | null;
              monounsaturated_fat_g: number | null;
              polyunsaturated_fat_g: number | null;
              trans_fat_g: number | null;
              cholesterol_mg: number | null;
              sodium_mg: number | null;
              potassium_mg: number | null;
              magnesium_mg: number | null;
            }
          | undefined;
        if (totals) {
          const r1 = (v: number | null) => (v != null ? Math.round(v * 10) / 10 : null);
          this.upsertDailyNutrition({
            date,
            kcalConsumed: totals.kcal != null ? Math.round(totals.kcal) : null,
            proteinG: r1(totals.protein_g),
            carbsG: r1(totals.carbs_g),
            fatG: r1(totals.fat_g),
            fiberG: r1(totals.fiber_g),
            saturatedFatG: r1(totals.saturated_fat_g),
            monounsaturatedFatG: r1(totals.monounsaturated_fat_g),
            polyunsaturatedFatG: r1(totals.polyunsaturated_fat_g),
            transFatG: r1(totals.trans_fat_g),
            cholesterolMg:
              totals.cholesterol_mg != null && totals.cholesterol_mg > 0
                ? Math.round(totals.cholesterol_mg)
                : null,
            sodiumMg: totals.sodium_mg != null && totals.sodium_mg > 0 ? Math.round(totals.sodium_mg) : null,
            potassiumMg:
              totals.potassium_mg != null && totals.potassium_mg > 0
                ? Math.round(totals.potassium_mg)
                : null,
            magnesiumMg:
              totals.magnesium_mg != null && totals.magnesium_mg > 0
                ? Math.round(totals.magnesium_mg)
                : null,
            nutritionSource: 'health_connect',
          });
        }
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return {
      processed: records.length,
      datesUpdated: Array.from(affectedDates).sort(),
    };
  }

  countHealthConnectNutritionRecords(): number {
    const row = this.db
      .prepare('SELECT COUNT(*) as c FROM health_connect_nutrition_records')
      .get() as { c: number };
    return row?.c ?? 0;
  }

  recordAnchorChanges(
    entries: Array<{
      effectiveDate: string;
      field: string;
      oldValue: string | null;
      newValue: string;
      source: string;
      reason: string | null;
    }>
  ): void {
    if (entries.length === 0) return;
    const stmt = this.db.prepare(`
      INSERT INTO anchor_changes (effective_date, field, old_value, new_value, source, reason)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    for (const e of entries) {
      stmt.run(e.effectiveDate, e.field, e.oldValue, e.newValue, e.source, e.reason);
    }
  }

  listAnchorChanges(limit = 50): AnchorChangeEntry[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM anchor_changes ORDER BY effective_date DESC, id DESC LIMIT ?`
      )
      .all(limit) as Array<{
      id: number;
      effective_date: string;
      field: string;
      old_value: string | null;
      new_value: string;
      source: string;
      reason: string | null;
      created_at: string;
    }>;
    return rows.map((r) => ({
      id: r.id,
      effectiveDate: r.effective_date,
      field: r.field,
      oldValue: r.old_value,
      newValue: r.new_value,
      source: r.source,
      reason: r.reason,
      createdAt: r.created_at,
    }));
  }

  getDailyWellnessByDate(date: string): DailyWellness | null {
    const list = this.listDailyWellness(date, date);
    return list[0] ?? null;
  }

  countDailyWellness(): number {
    const row = this.db.prepare('SELECT COUNT(*) as cnt FROM daily_wellness').get() as {
      cnt: number;
    };
    return row.cnt;
  }

  logQuickFindQuery(input: {
    query: string;
    selectedCategory?: string | null;
    selectedTitle?: string | null;
    selectedPath?: string | null;
    resultCount?: number;
  }): QuickFindLogEntry {
    const cleanQuery = input.query.trim().slice(0, 120);
    const info = this.db
      .prepare(
        `INSERT INTO quick_find_logs (query, selected_category, selected_title, selected_path, result_count)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(
        cleanQuery,
        input.selectedCategory ?? null,
        input.selectedTitle ?? null,
        input.selectedPath ?? null,
        input.resultCount ?? 0
      );
    const row = this.db
      .prepare('SELECT * FROM quick_find_logs WHERE id = ?')
      .get(Number(info.lastInsertRowid)) as {
      id: number;
      query: string;
      selected_category: string | null;
      selected_title: string | null;
      selected_path: string | null;
      result_count: number;
      created_at: string;
    };
    return {
      id: row.id,
      query: row.query,
      selectedCategory: row.selected_category,
      selectedTitle: row.selected_title,
      selectedPath: row.selected_path,
      resultCount: row.result_count,
      createdAt: row.created_at,
    };
  }

  listQuickFindLogs(limit = 50): QuickFindLogEntry[] {
    const rows = this.db
      .prepare('SELECT * FROM quick_find_logs ORDER BY id DESC LIMIT ?')
      .all(limit) as Array<{
      id: number;
      query: string;
      selected_category: string | null;
      selected_title: string | null;
      selected_path: string | null;
      result_count: number;
      created_at: string;
    }>;
    return rows.map((r) => ({
      id: r.id,
      query: r.query,
      selectedCategory: r.selected_category,
      selectedTitle: r.selected_title,
      selectedPath: r.selected_path,
      resultCount: r.result_count,
      createdAt: r.created_at,
    }));
  }

  listCustomExercises(): CustomExercise[] {
    const rows = this.db
      .prepare('SELECT * FROM custom_exercises ORDER BY name ASC')
      .all() as Array<{
      id: number;
      name: string;
      muscle_group: string;
      equipment: string | null;
      is_bodyweight: number;
      is_unilateral: number;
      created_at: string;
    }>;
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      muscleGroup: (r.muscle_group === 'legs' ||
      r.muscle_group === 'upper' ||
      r.muscle_group === 'core' ||
      r.muscle_group === 'full_body'
        ? r.muscle_group
        : 'upper') as MuscleGroup,
      equipment: r.equipment,
      isBodyweight: r.is_bodyweight === 1,
      isUnilateral: r.is_unilateral === 1,
      createdAt: r.created_at,
    }));
  }

  upsertCustomExercise(input: {
    name: string;
    muscleGroup: MuscleGroup;
    equipment?: string | null;
    isBodyweight?: boolean;
    isUnilateral?: boolean;
  }): CustomExercise {
    const cleanName = input.name.trim();
    this.db
      .prepare(
        `INSERT INTO custom_exercises (name, muscle_group, equipment, is_bodyweight, is_unilateral)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(name) DO UPDATE SET
           muscle_group = excluded.muscle_group,
           equipment = excluded.equipment,
           is_bodyweight = excluded.is_bodyweight,
           is_unilateral = excluded.is_unilateral`
      )
      .run(
        cleanName,
        input.muscleGroup,
        input.equipment?.trim() || null,
        input.isBodyweight ? 1 : 0,
        input.isUnilateral ? 1 : 0
      );
    const row = this.db
      .prepare('SELECT * FROM custom_exercises WHERE name = ? COLLATE NOCASE')
      .get(cleanName) as {
      id: number;
      name: string;
      muscle_group: string;
      equipment: string | null;
      is_bodyweight: number;
      is_unilateral: number;
      created_at: string;
    };
    return {
      id: row.id,
      name: row.name,
      muscleGroup: row.muscle_group as MuscleGroup,
      equipment: row.equipment,
      isBodyweight: row.is_bodyweight === 1,
      isUnilateral: row.is_unilateral === 1,
      createdAt: row.created_at,
    };
  }
}
