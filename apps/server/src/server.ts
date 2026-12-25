import { createHash, randomBytes } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import {
  buildWorkoutLoadSuggestion,
  estimateStrengthVolumeLoad,
  GLOSSARY_ENTRIES,
  estimateWorkoutCalories,
  type CalorieStance,
  type ChartMetricId,
  type ChartPreset,
  type ChartRangeOption,
  type ChartScaleMode,
  type LoadOverrideSource,
  type MorningLegsFeel,
  type MorningOverallFeel,
  type MuscleGroup,
  type ProfileSnapshot,
  type ProteinHitStatus,
  type QuickFindItem,
  type SleepOverrideSource,
  type StrengthExercise,
  type WeightPhase,
  type WorkoutStreams,
  type WorkoutSummary,
  type WorkoutType,
} from '@velolab/shared';
import { createEmptyStreams } from './db/streams.js';
import {
  computeSegmentAnalytics,
  computeWorkoutAnalytics,
} from './analytics/metrics.js';
import { computeCoachingReport } from './analytics/coaching.js';
import { computeGoalsSummary } from './analytics/goals.js';
import { computeNextWorkoutRecommendation } from './analytics/nextWorkout.js';
import { computeRideCpAndWBal, fitMonodCpModel } from './analytics/cp.js';
import { computeRideReport } from './analytics/rideReport.js';
import {
  computeRecoveryPerformanceComparison,
  computeWellnessBaseline,
  downloadIntervalsFitFile,
  fetchIntervalsActivities,
  fetchIntervalsWellness,
} from './analytics/wellness.js';
import {
  computeWeightFuelSummary,
  parseNutritionCsv,
} from './analytics/weightFuel.js';
import { parseHealthConnectWebhookPayload } from './analytics/healthConnect.js';
import { computeImpliedProfileMetrics } from './analytics/implied.js';
import { mergeMmpCurves } from './analytics/mmp.js';
import {
  computeAcuteLoadSummary,
  computePeriodComparison,
  computePeriodSummary,
  computePersonalRecords,
  computePmcSeries,
  computeRecoveryEstimate,
  effectiveWorkoutDurationSec,
  effectiveWorkoutTss,
} from './analytics/pmc.js';
import {
  computeMorningResources,
  computeResourcesProjection,
  toLocalIsoDate,
  todayInTimezone,
} from './analytics/resources.js';
import {
  BUILTIN_CHART_PRESETS,
  computeChartTimeSeries,
} from './analytics/chartSeries.js';
import {
  VeloDatabase,
  type CreateProfileInput,
  type UpdateJournalInput,
} from './db/database.js';
import { seedDemoSeason } from './demo/generator.js';
import { buildWorkoutFromParsedFit, inferWorkoutType, parseFitBuffer } from './fit/parser.js';

export interface ServerOptions {
  dbPath?: string;
  rawFitsDir?: string | null;
  backupsDir?: string | null;
  webDistDir?: string | null;
  logger?: boolean;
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

function isoWeekMonday(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  const day = d.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + diff);
  return d.toISOString().slice(0, 10);
}

function buildWeeklyTrend(
  workouts: WorkoutSummary[],
  profile: ProfileSnapshot,
  timezone?: string | null
): WeeklyTrendPoint[] {
  const byWeek = new Map<
    string,
    {
      rideCount: number;
      tss: number;
      totalKcal: number;
      durationSec: number;
      distanceM: number;
      elevationGainM: number;
      efSum: number;
      efCnt: number;
      decSum: number;
      decCnt: number;
      peakEftp: number | null;
      zoneSeconds: number[];
    }
  >();

  for (const w of workouts) {
    if (w.isCroppedSubset) continue;
    const wk = isoWeekMonday(toLocalIsoDate(w.startedAt, timezone));
    let bucket = byWeek.get(wk);
    if (!bucket) {
      bucket = {
        rideCount: 0,
        tss: 0,
        totalKcal: 0,
        durationSec: 0,
        distanceM: 0,
        elevationGainM: 0,
        efSum: 0,
        efCnt: 0,
        decSum: 0,
        decCnt: 0,
        peakEftp: null,
        zoneSeconds: [0, 0, 0, 0, 0, 0, 0],
      };
      byWeek.set(wk, bucket);
    }
    bucket.rideCount++;
    bucket.tss += effectiveWorkoutTss(w, workouts);
    bucket.totalKcal += estimateWorkoutCalories(w, profile).kcal ?? 0;
    bucket.durationSec += effectiveWorkoutDurationSec(w);
    bucket.distanceM += w.distanceM;
    bucket.elevationGainM += w.elevationGainM;
    if (w.efficiencyFactor !== null) {
      bucket.efSum += w.efficiencyFactor;
      bucket.efCnt++;
    }
    if (w.aerobicDecouplingPct !== null) {
      bucket.decSum += w.aerobicDecouplingPct;
      bucket.decCnt++;
    }
    if (w.eftpWatts !== null && (bucket.peakEftp === null || w.eftpWatts > bucket.peakEftp)) {
      bucket.peakEftp = w.eftpWatts;
    }
    for (const z of w.powerZones) {
      if (z.zone >= 1 && z.zone <= 7) {
        bucket.zoneSeconds[z.zone - 1] += z.seconds;
      }
    }
  }

  return Array.from(byWeek.entries())
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([weekStart, b]) => ({
      weekStart,
      rideCount: b.rideCount,
      tss: Math.round(b.tss * 10) / 10,
      totalKcal: Math.round(b.totalKcal),
      durationSec: Math.round(b.durationSec),
      z2Hours: Math.round((b.zoneSeconds[1] / 3600) * 100) / 100,
      distanceM: Math.round(b.distanceM),
      elevationGainM: Math.round(b.elevationGainM),
      avgEf: b.efCnt > 0 ? Math.round((b.efSum / b.efCnt) * 1000) / 1000 : null,
      avgDecoupling: b.decCnt > 0 ? Math.round((b.decSum / b.decCnt) * 100) / 100 : null,
      peakEftp: b.peakEftp,
      zoneSeconds: b.zoneSeconds,
    }));
}

function findEftpSuggestions(
  workouts: WorkoutSummary[],
  currentProfile: ProfileSnapshot
): EftpSuggestion[] {
  const suggestions: EftpSuggestion[] = [];
  for (const w of workouts) {
    if (w.isCroppedSubset || w.eftpWatts === null) continue;
    const delta = Math.round(w.eftpWatts - currentProfile.ftpWatts);
    if (delta >= 3) {
      suggestions.push({
        workoutId: w.id,
        workoutTitle: w.title,
        achievedAt: w.startedAt,
        eftpWatts: w.eftpWatts,
        currentFtpWatts: currentProfile.ftpWatts,
        deltaWatts: delta,
      });
    }
  }
  return suggestions.sort((a, b) => b.eftpWatts - a.eftpWatts).slice(0, 5);
}

function downsampleStreams(streams: WorkoutStreams, maxPoints: number): WorkoutStreams {
  const n = streams.elapsedSec.length;
  if (n <= maxPoints || maxPoints < 10) return streams;

  const stride = (n - 1) / (maxPoints - 1);
  const pick = <T>(arr: T[]): T[] => {
    const out: T[] = new Array(maxPoints);
    for (let i = 0; i < maxPoints; i++) {
      out[i] = arr[Math.min(n - 1, Math.round(i * stride))];
    }
    return out;
  };

  return {
    elapsedSec: pick(streams.elapsedSec),
    power: pick(streams.power),
    power2: pick(streams.power2),
    hr: pick(streams.hr),
    cadence: pick(streams.cadence),
    speedMps: pick(streams.speedMps),
    altitudeM: pick(streams.altitudeM),
    gradePct: pick(streams.gradePct),
    distanceM: pick(streams.distanceM),
    lat: pick(streams.lat),
    lng: pick(streams.lng),
    draftPct: pick(streams.draftPct),
    lrBalance: pick(streams.lrBalance),
    coreTempC: pick(streams.coreTempC),
  };
}

function extractSimplifiedPolyline(
  streams: WorkoutStreams,
  maxCoords = 120
): [number, number][] {
  const coords: [number, number][] = [];
  for (let i = 0; i < streams.lat.length; i++) {
    const lat = streams.lat[i];
    const lng = streams.lng[i];
    if (lat !== null && lng !== null && Number.isFinite(lat) && Number.isFinite(lng)) {
      coords.push([lng, lat]);
    }
  }
  if (coords.length <= maxCoords) return coords;
  const step = (coords.length - 1) / (maxCoords - 1);
  const sampled: [number, number][] = [];
  for (let i = 0; i < maxCoords; i++) {
    sampled.push(coords[Math.min(coords.length - 1, Math.round(i * step))]);
  }
  return sampled;
}

function recalculateAllWorkouts(db: VeloDatabase): number {
  const all = db.listWorkouts({ includeCropped: true });
  let updated = 0;
  for (const w of all) {
    const streams = db.getWorkoutStreams(w.id);
    if (!streams) continue;
    const profile = db.getProfileForDate(w.startedAt);
    const analytics = computeWorkoutAnalytics(streams, profile);
    const workoutType =
      w.workoutTypeManual || w.workoutType === 'strength' || w.workoutType === 'hike'
        ? w.workoutType
        : inferWorkoutType(
            analytics.intensityFactor,
            analytics.variabilityIndex,
            analytics.elevationGainM,
            analytics.distanceM,
            analytics.draftStats.avgDraftPct
          );
    db.updateWorkoutAnalytics(w.id, {
      ...w,
      workoutType,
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
      draftStats: analytics.draftStats,
      firstHalf: analytics.firstHalf,
      secondHalf: analytics.secondHalf,
      ftpUsed: profile.ftpWatts,
      weightUsedKg: profile.weightKg,
      lthrUsed: profile.lthr,
      mmp: analytics.mmp,
      powerZones: analytics.powerZones,
      hrZones: analytics.hrZones,
    });
    updated++;
  }
  return updated;
}

export async function buildServer(
  options: ServerOptions = {}
): Promise<{ app: FastifyInstance; db: VeloDatabase }> {
  const dbPath = options.dbPath ?? resolve(process.cwd(), 'data/velolab.db');
  const rawFitsDir =
    options.rawFitsDir === undefined
      ? resolve(process.cwd(), 'data/raw_fits')
      : options.rawFitsDir;
  const backupsDir =
    options.backupsDir === undefined
      ? dbPath === ':memory:'
        ? null
        : resolve(process.cwd(), 'data/backups')
      : options.backupsDir;

  if (rawFitsDir) {
    mkdirSync(rawFitsDir, { recursive: true });
  }
  if (backupsDir) {
    mkdirSync(backupsDir, { recursive: true });
  }

  const db = new VeloDatabase(dbPath);
  const app = Fastify({ logger: options.logger ?? false });

  await app.register(cors, { origin: true });
  await app.register(multipart, {
    limits: {
      fileSize: 50 * 1024 * 1024, // 50 MB per FIT file
      files: 50,
    },
  });

  app.addHook('onClose', async () => {
    db.close();
  });

  // ── Health ────────────────────────────────────────────────────────────────
  app.get('/api/health', async () => {
    const counts = db.countWorkouts();
    return {
      ok: true,
      counts,
      hasDemo: counts.demo > 0,
    };
  });

  // ── Demo Season ───────────────────────────────────────────────────────────
  app.post('/api/demo/seed', async () => {
    const seeded = seedDemoSeason(db);
    return {
      seeded: seeded.length,
      counts: db.countWorkouts(),
    };
  });

  app.delete('/api/demo', async () => {
    const deleted = db.deleteDemoWorkouts();
    return {
      deleted,
      counts: db.countWorkouts(),
    };
  });

  // ── Bulk & Single FIT Import ──────────────────────────────────────────────
  app.post('/api/import', async (request, reply) => {
    const results: Array<{
      filename: string;
      status: 'imported' | 'duplicate' | 'error';
      workout?: WorkoutSummary;
      isCroppedSubset?: boolean;
      parentWorkoutId?: number | null;
      detectedDeveloperFields?: string[];
      error?: string;
    }> = [];

    const parts = request.files();
    for await (const part of parts) {
      const filename = part.filename || 'upload.fit';
      try {
        const buffer = await part.toBuffer();
        const parsed = parseFitBuffer(buffer, filename);

        const existing = db.findWorkoutByHash(parsed.fileHash);
        if (existing) {
          results.push({
            filename,
            status: 'duplicate',
            workout: existing,
          });
          continue;
        }

        // Detect Biketerra cropped/zoomed subset of an existing longer ride
        let isCroppedSubset = false;
        let parentWorkoutId: number | null = null;
        const overlaps = db.findOverlappingWorkouts(parsed.startedAt, parsed.endedAt);
        const parsedDurSec = Math.max(
          1,
          (new Date(parsed.endedAt).getTime() - new Date(parsed.startedAt).getTime()) / 1000
        );
        for (const other of overlaps) {
          if (
            !other.isCroppedSubset &&
            other.startedAt <= parsed.startedAt &&
            other.endedAt >= parsed.endedAt &&
            other.durationSec > parsedDurSec * 1.15
          ) {
            isCroppedSubset = true;
            parentWorkoutId = other.id;
            break;
          }
        }

        const profile = db.getProfileForDate(parsed.startedAt);
        const workoutInput = buildWorkoutFromParsedFit(parsed, profile, {
          sourceFilename: filename,
          isCroppedSubset,
          parentWorkoutId,
        });

        const saved = db.insertWorkout(workoutInput, parsed.streams, parsed.laps);

        if (rawFitsDir) {
          writeFileSync(join(rawFitsDir, `${parsed.fileHash}.fit`), buffer);
        }

        results.push({
          filename,
          status: 'imported',
          workout: saved,
          isCroppedSubset,
          parentWorkoutId,
          detectedDeveloperFields: parsed.detectedDeveloperFields,
        });
      } catch (err) {
        results.push({
          filename,
          status: 'error',
          error: err instanceof Error ? err.message : 'Failed to parse FIT file',
        });
      }
    }

    if (results.length === 0) {
      return reply.code(400).send({ error: 'No .fit files were uploaded.' });
    }

    return {
      importedCount: results.filter((r) => r.status === 'imported').length,
      duplicateCount: results.filter((r) => r.status === 'duplicate').length,
      errorCount: results.filter((r) => r.status === 'error').length,
      results,
    };
  });

  // ── Workouts CRUD & Telemetry ─────────────────────────────────────────────
  app.get<{
    Querystring: {
      startDate?: string;
      endDate?: string;
      workoutType?: WorkoutType;
      search?: string;
      includeCropped?: string;
    };
  }>('/api/workouts', async (request) => {
    const { startDate, endDate, workoutType, search, includeCropped } = request.query;
    const workouts = db.listWorkouts({
      startDate,
      endDate,
      workoutType,
      search,
      includeCropped: includeCropped === 'true',
    });
    const allWorkouts = db.listWorkouts();
    const { byWorkoutId } = computePersonalRecords(allWorkouts);
    return {
      workouts,
      prsByWorkoutId: byWorkoutId,
    };
  });

  app.get<{ Params: { id: string }; Querystring: { units?: string } }>(
    '/api/workouts/:id',
    async (request, reply) => {
      const id = Number(request.params.id);
      if (!Number.isInteger(id)) {
        return reply.code(400).send({ error: 'Invalid workout ID' });
      }
      const units = request.query.units === 'metric' ? 'metric' : 'imperial';
      const workout = db.getWorkoutById(id);
      if (!workout) {
        return reply.code(404).send({ error: 'Workout not found' });
      }
      const laps = db.getWorkoutLaps(id);
      const allWorkouts = db.listWorkouts();
      const { byWorkoutId } = computePersonalRecords(allWorkouts);
      const allTimeMmp = mergeMmpCurves(allWorkouts.map((w) => w.mmp));
      const profile = db.getProfileForDate(workout.startedAt);
      const cpModel = fitMonodCpModel(allTimeMmp, profile.ftpWatts);
      const streams = db.getWorkoutStreams(id);
      const cpMetrics = streams ? computeRideCpAndWBal(streams, cpModel).metrics : null;

      const prsForWorkout = byWorkoutId[id] ?? [];
      const latestProfile = db.getProfileForDate(new Date().toISOString().slice(0, 10));
      const pmcAll = computePmcSeries(allWorkouts, undefined, undefined, {
        typicalWeeklyTss: latestProfile.typicalWeeklyTss,
        priorBlockState: latestProfile.priorBlockState,
      });
      const allWellness = db.listDailyWellness();
      const wellnessBaseline = computeWellnessBaseline(allWellness);
      const dayWellness = db.getDailyWellnessByDate(workout.startedAt.slice(0, 10));
      const rideReport = computeRideReport({
        workout,
        allWorkouts,
        profile,
        pmc: pmcAll,
        prs: prsForWorkout,
        cpModel,
        cpMetrics,
        dayWellness,
        wellnessBaseline,
        units,
      });

      const volumeEstimate = estimateStrengthVolumeLoad(workout, allWorkouts, {
        bodyweightKg: workout.weightUsedKg > 0 ? workout.weightUsedKg : profile.weightKg,
        units,
      });
      const loadSuggestion = buildWorkoutLoadSuggestion(workout, allWorkouts, {
        bodyweightKg: workout.weightUsedKg > 0 ? workout.weightUsedKg : profile.weightKg,
        units,
      });

      return {
        workout,
        laps,
        prs: prsForWorkout,
        allTimeMmp,
        profile,
        cpModel,
        cpMetrics,
        rideReport,
        volumeEstimate,
        loadSuggestion,
      };
    }
  );

  app.get<{
    Params: { id: string };
    Querystring: { maxPoints?: string };
  }>('/api/workouts/:id/streams', async (request, reply) => {
    const id = Number(request.params.id);
    if (!Number.isInteger(id)) {
      return reply.code(400).send({ error: 'Invalid workout ID' });
    }
    const workout = db.getWorkoutById(id);
    const streams = db.getWorkoutStreams(id);
    if (!workout || !streams) {
      return reply.code(404).send({ error: 'Streams not found' });
    }
    const allWorkouts = db.listWorkouts();
    const allTimeMmp = mergeMmpCurves(allWorkouts.map((w) => w.mmp));
    const profile = db.getProfileForDate(workout.startedAt);
    const cpModel = fitMonodCpModel(allTimeMmp, profile.ftpWatts);
    const { metrics: cpMetrics, wBalPctAligned } = computeRideCpAndWBal(streams, cpModel);

    const maxPoints = request.query.maxPoints ? Number(request.query.maxPoints) : 0;
    const out = maxPoints > 0 ? downsampleStreams(streams, maxPoints) : streams;

    let outWBalPct = wBalPctAligned;
    if (maxPoints > 0 && wBalPctAligned.length > maxPoints && maxPoints >= 10) {
      const n = wBalPctAligned.length;
      const stride = (n - 1) / (maxPoints - 1);
      outWBalPct = new Array(maxPoints);
      for (let i = 0; i < maxPoints; i++) {
        outWBalPct[i] = wBalPctAligned[Math.min(n - 1, Math.round(i * stride))];
      }
    }

    return {
      pointCount: out.elapsedSec.length,
      originalPointCount: streams.elapsedSec.length,
      streams: out,
      wBalPct: outWBalPct,
      cpModel,
      cpMetrics,
    };
  });

  app.get<{
    Params: { id: string };
    Querystring: { startSec: string; endSec: string };
  }>('/api/workouts/:id/segment', async (request, reply) => {
    const id = Number(request.params.id);
    const startSec = Number(request.query.startSec);
    const endSec = Number(request.query.endSec);
    if (!Number.isInteger(id) || !Number.isFinite(startSec) || !Number.isFinite(endSec)) {
      return reply.code(400).send({ error: 'Invalid workout ID or segment range' });
    }
    const workout = db.getWorkoutById(id);
    const streams = db.getWorkoutStreams(id);
    if (!workout || !streams) {
      return reply.code(404).send({ error: 'Workout not found' });
    }
    const profile = db.getProfileForDate(workout.startedAt);
    const segment = computeSegmentAnalytics(
      streams,
      Math.min(startSec, endSec),
      Math.max(startSec, endSec),
      profile
    );
    return { segment };
  });

  app.post<{
    Params: { id: string };
    Body: { startSec: number; endSec: number };
  }>('/api/workouts/:id/segment', async (request, reply) => {
    const id = Number(request.params.id);
    const startSec = Number(request.body?.startSec);
    const endSec = Number(request.body?.endSec);
    if (!Number.isInteger(id) || !Number.isFinite(startSec) || !Number.isFinite(endSec)) {
      return reply.code(400).send({ error: 'Invalid workout ID or segment range' });
    }
    const workout = db.getWorkoutById(id);
    const streams = db.getWorkoutStreams(id);
    if (!workout || !streams) {
      return reply.code(404).send({ error: 'Workout not found' });
    }
    const profile = db.getProfileForDate(workout.startedAt);
    const segment = computeSegmentAnalytics(
      streams,
      Math.min(startSec, endSec),
      Math.max(startSec, endSec),
      profile
    );
    return { segment };
  });

  app.patch<{
    Params: { id: string };
    Body: UpdateJournalInput;
  }>('/api/workouts/:id', async (request, reply) => {
    const id = Number(request.params.id);
    if (!Number.isInteger(id)) {
      return reply.code(400).send({ error: 'Invalid workout ID' });
    }
    const body = request.body ?? {};
    if (body.rpe !== undefined && body.rpe !== null && (body.rpe < 1 || body.rpe > 10)) {
      return reply.code(400).send({ error: 'RPE must be between 1 and 10' });
    }
    const updated = db.updateWorkoutJournal(id, body);
    if (!updated) {
      return reply.code(404).send({ error: 'Workout not found' });
    }
    return { workout: updated };
  });

  app.put<{
    Params: { id: string };
    Body: {
      loadOverrideTss: number;
      loadOverrideDurationSec?: number | null;
      loadOverrideSource?: LoadOverrideSource;
      loadOverrideReason: string;
    };
  }>('/api/workouts/:id/load-override', async (request, reply) => {
    const id = Number(request.params.id);
    if (!Number.isInteger(id)) {
      return reply.code(400).send({ error: 'Invalid workout ID' });
    }
    const b = request.body ?? ({} as never);
    const tss = Number(b.loadOverrideTss);
    if (!Number.isFinite(tss) || tss < 0 || tss > 600) {
      return reply.code(400).send({ error: 'Corrected load (TSS) must be between 0 and 600' });
    }
    const durationSec =
      b.loadOverrideDurationSec != null && b.loadOverrideDurationSec !== undefined
        ? Number(b.loadOverrideDurationSec)
        : null;
    if (durationSec !== null && (!Number.isFinite(durationSec) || durationSec < 60 || durationSec > 86400)) {
      return reply.code(400).send({ error: 'Corrected duration must be between 1 min and 24 hrs' });
    }
    const reason = typeof b.loadOverrideReason === 'string' ? b.loadOverrideReason.trim() : '';
    if (!reason) {
      return reply.code(400).send({ error: 'Please provide a brief reason for the corrected load' });
    }
    const source: LoadOverrideSource =
      b.loadOverrideSource === 'session_rpe' ||
      b.loadOverrideSource === 'volume_estimate' ||
      b.loadOverrideSource === 'manual'
        ? b.loadOverrideSource
        : 'manual';

    const updated = db.updateWorkoutLoadOverride(id, {
      loadOverrideTss: tss,
      loadOverrideDurationSec: durationSec,
      loadOverrideSource: source,
      loadOverrideReason: reason,
    });
    if (!updated) {
      return reply.code(404).send({ error: 'Workout not found' });
    }
    return { workout: updated };
  });

  app.delete<{ Params: { id: string } }>(
    '/api/workouts/:id/load-override',
    async (request, reply) => {
      const id = Number(request.params.id);
      if (!Number.isInteger(id)) {
        return reply.code(400).send({ error: 'Invalid workout ID' });
      }
      const updated = db.clearWorkoutLoadOverride(id);
      if (!updated) {
        return reply.code(404).send({ error: 'Workout not found' });
      }
      return { workout: updated };
    }
  );

  app.post<{
    Params: { id: string };
    Body: { durationMin?: number | null; rpe?: number | null; units?: string };
  }>('/api/workouts/:id/load-suggestion', async (request, reply) => {
    const id = Number(request.params.id);
    if (!Number.isInteger(id)) {
      return reply.code(400).send({ error: 'Invalid workout ID' });
    }
    const workout = db.getWorkoutById(id);
    if (!workout) {
      return reply.code(404).send({ error: 'Workout not found' });
    }
    const allWorkouts = db.listWorkouts();
    const profile = db.getProfileForDate(workout.startedAt);
    const units = request.body?.units === 'metric' ? 'metric' : 'imperial';
    const suggestion = buildWorkoutLoadSuggestion(workout, allWorkouts, {
      bodyweightKg: workout.weightUsedKg > 0 ? workout.weightUsedKg : profile.weightKg,
      units,
      draftDurationMin: request.body?.durationMin ?? null,
      draftRpe: request.body?.rpe ?? null,
    });
    return { suggestion };
  });

  app.post<{
    Params: { id: string };
    Body: { dismissed?: boolean };
  }>('/api/workouts/:id/dismiss-hr-warning', async (request, reply) => {
    const id = Number(request.params.id);
    if (!Number.isInteger(id)) {
      return reply.code(400).send({ error: 'Invalid workout ID' });
    }
    const dismissed = request.body?.dismissed !== false;
    const updated = db.setHrWarningDismissed(id, dismissed);
    if (!updated) {
      return reply.code(404).send({ error: 'Workout not found' });
    }
    return { workout: updated };
  });

  app.post<{
    Body: {
      date: string; // YYYY-MM-DD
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
    };
  }>('/api/workouts/manual', async (request, reply) => {
    const b = request.body;
    if (!b?.date || !b?.title || !b?.durationMin || b.durationMin <= 0) {
      return reply.code(400).send({ error: 'date, title, and positive durationMin are required' });
    }
    const workoutType = b.workoutType === 'hike' ? 'hike' : 'strength';
    const durationSec = Math.round(b.durationMin * 60);
    const startedAt = `${b.date.slice(0, 10)}T12:00:00.000Z`;
    const endedAt = new Date(new Date(startedAt).getTime() + durationSec * 1000).toISOString();
    const profile = db.getProfileForDate(startedAt);
    const rpe = b.rpe != null ? Math.min(10, Math.max(1, Math.round(b.rpe))) : 6;

    // Session-RPE estimated training stress (so strength/hike load reflects cleanly on PMC)
    const rpeFactor = (rpe / 10) ** 1.35 * 75;
    const estTss = Math.round((durationSec / 3600) * rpeFactor * 10) / 10;

    const fileHash = createHash('sha256')
      .update(`manual:${Date.now()}:${Math.random()}:${b.title}`)
      .digest('hex');

    const distanceM = b.distanceM && b.distanceM > 0 ? b.distanceM : 0;
    const elevationGainM = b.elevationGainM && b.elevationGainM > 0 ? b.elevationGainM : 0;
    const avgSpeedMps = distanceM > 0 && durationSec > 0 ? Math.round((distanceM / durationSec) * 100) / 100 : null;

    const saved = db.insertWorkout(
      {
        fileHash,
        sourceFilename: null,
        startedAt,
        endedAt,
        title: b.title.trim(),
        workoutType,
        workoutTypeManual: true,
        rpe,
        notes: b.notes?.trim() || null,
        isDemo: false,
        routeName: b.routeName?.trim() || null,
        durationSec,
        movingSec: durationSec,
        distanceM,
        elevationGainM,
        elevationLossM: elevationGainM,
        avgPower: null,
        maxPower: null,
        normalizedPower: null,
        intensityFactor: null,
        tss: estTss,
        tssSource: b.avgHr ? 'hr' : 'none',
        variabilityIndex: null,
        workKj: null,
        wPerKg: null,
        eftpWatts: null,
        avgHr: b.avgHr ?? null,
        maxHr: null,
        efficiencyFactor: null,
        aerobicDecouplingPct: null,
        avgCadence: null,
        maxCadence: null,
        avgSpeedMps,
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
        ftpUsed: profile.ftpWatts,
        weightUsedKg: profile.weightKg,
        lthrUsed: profile.lthr,
        mmp: [],
        powerZones: [],
        hrZones: [],
        isCroppedSubset: false,
        parentWorkoutId: null,
        strengthExercises: b.strengthExercises ?? [],
      },
      createEmptyStreams(),
      []
    );

    return { workout: saved };
  });

  app.delete<{ Params: { id: string } }>('/api/workouts/:id', async (request, reply) => {
    const id = Number(request.params.id);
    if (!Number.isInteger(id)) {
      return reply.code(400).send({ error: 'Invalid workout ID' });
    }
    const deleted = db.deleteWorkout(id);
    if (!deleted) {
      return reply.code(404).send({ error: 'Workout not found' });
    }
    return { deleted: true };
  });

  // ── Analytics Overview, PMC, Comparisons & World Map ──────────────────────
  app.get<{
    Querystring: {
      startDate?: string;
      endDate?: string;
      compareStartDate?: string;
      compareEndDate?: string;
    };
  }>('/api/analytics/overview', async (request) => {
    const allWorkouts = db.listWorkouts();
    const utcToday = new Date().toISOString().slice(0, 10);
    const currentProfile = db.getProfileForDate(utcToday);
    const today = todayInTimezone(currentProfile.timezone);
    const defaultStart =
      allWorkouts.length > 0
        ? allWorkouts[allWorkouts.length - 1].startedAt.slice(0, 10)
        : today;

    const startDate = request.query.startDate || defaultStart;
    const endDate = request.query.endDate || today;

    const pmcSeed = {
      typicalWeeklyTss: currentProfile.typicalWeeklyTss,
      priorBlockState: currentProfile.priorBlockState,
      timezone: currentProfile.timezone,
    };

    const period = computePeriodSummary(allWorkouts, startDate, endDate, pmcSeed);
    const comparisonPeriod =
      request.query.compareStartDate && request.query.compareEndDate
        ? computePeriodSummary(
            allWorkouts,
            request.query.compareStartDate,
            request.query.compareEndDate,
            pmcSeed
          )
        : null;

    const pmc = computePmcSeries(allWorkouts, startDate, endDate, pmcSeed);
    const allTimeMmp = mergeMmpCurves(allWorkouts.map((w) => w.mmp));
    const { records: personalRecords, byWorkoutId: prsByWorkoutId } =
      computePersonalRecords(allWorkouts);

    const periodWorkouts = allWorkouts.filter((w) => {
      const d = toLocalIsoDate(w.startedAt, currentProfile.timezone);
      return d >= startDate && d <= endDate;
    });
    const weeklyTrend = buildWeeklyTrend(periodWorkouts, currentProfile, currentProfile.timezone);
    const eftpSuggestions = findEftpSuggestions(allWorkouts, currentProfile);
    const impliedProfile = computeImpliedProfileMetrics(allWorkouts, currentProfile);
    const cpModel = fitMonodCpModel(allTimeMmp, currentProfile.ftpWatts);
    const recovery = computeRecoveryEstimate(pmc);
    const allWellness = db.listDailyWellness();
    const periodWellness = allWellness.filter(
      (w) => w.date >= startDate && w.date <= endDate
    );
    const intervalsLastSyncedAt = db.getSetting('intervals_last_synced_at');
    const wellnessBaseline = computeWellnessBaseline(allWellness, intervalsLastSyncedAt);
    const pmcFullForResources = computePmcSeries(allWorkouts, undefined, today, pmcSeed);
    const resources = computeMorningResources({
      allWorkouts,
      pmc: pmcFullForResources,
      profile: currentProfile,
      wellnessEntries: allWellness,
      referenceDate: today,
    });
    const acuteLoad = computeAcuteLoadSummary({
      allWorkouts,
      pmc: pmcFullForResources,
      profile: currentProfile,
      wellnessEntries: allWellness,
      wellnessBaseline,
      referenceDate: today,
    });
    const performanceComparison = computeRecoveryPerformanceComparison(
      periodWorkouts,
      allWellness,
      wellnessBaseline
    );
    const coaching = computeCoachingReport({
      periodWorkouts,
      allWorkouts,
      period,
      pmc,
      profile: currentProfile,
      wellnessEntries: periodWellness,
      wellnessBaseline,
      acuteLoad,
    });
    const nextWorkout = computeNextWorkoutRecommendation({
      allWorkouts,
      pmc: pmcFullForResources,
      profile: currentProfile,
      wellnessEntries: allWellness,
      wellnessBaseline,
      acuteLoad,
      resources,
      referenceDate: today,
    });
    resources.projection = computeResourcesProjection(resources.score, nextWorkout);
    const savedGoalWeightRaw = db.getSetting('goal_weight_kg');
    const targetWeightKg =
      savedGoalWeightRaw != null && Number.isFinite(Number(savedGoalWeightRaw))
        ? Number(savedGoalWeightRaw)
        : 77.1; // 170 lb default Lighter target

    const goals = computeGoalsSummary({
      currentProfile,
      profileSnapshots: db.listProfileSnapshots(),
      allWorkouts,
      wellnessEntries: allWellness,
      targetWeightKg,
      referenceDate: today,
    });

    return {
      period,
      comparisonPeriod,
      pmc,
      acuteLoad,
      resources,
      allTimeMmp,
      personalRecords,
      prsByWorkoutId,
      weeklyTrend,
      eftpSuggestions,
      impliedProfile,
      cpModel,
      recovery,
      coaching,
      nextWorkout,
      goals,
      wellness: {
        entries: periodWellness,
        baseline: wellnessBaseline,
        performanceComparison,
      },
      currentProfile,
    };
  });

  // ── Intervals.icu Sleep & HRV Wellness Integration ────────────────────────
  app.get('/api/integrations/intervals', async () => {
    return {
      athleteId: db.getSetting('intervals_athlete_id'),
      hasApiKey: Boolean(db.getSetting('intervals_api_key')),
      lastSyncedAt: db.getSetting('intervals_last_synced_at'),
      syncedDaysCount: db.countDailyWellness(),
    };
  });

  app.post<{
    Body: { athleteId?: string; apiKey?: string; disconnect?: boolean };
  }>('/api/integrations/intervals', async (request, reply) => {
    const { athleteId, apiKey, disconnect } = request.body ?? {};
    if (disconnect) {
      db.deleteSetting('intervals_athlete_id');
      db.deleteSetting('intervals_api_key');
      db.deleteSetting('intervals_last_synced_at');
      return {
        athleteId: null,
        hasApiKey: false,
        lastSyncedAt: null,
        syncedDaysCount: db.countDailyWellness(),
      };
    }

    const cleanId = athleteId?.trim();
    if (!cleanId) {
      return reply.code(400).send({ error: 'Athlete ID is required (e.g. i123456).' });
    }
    db.setSetting('intervals_athlete_id', cleanId);
    if (apiKey && apiKey.trim().length > 0) {
      db.setSetting('intervals_api_key', apiKey.trim());
    }

    return {
      athleteId: db.getSetting('intervals_athlete_id'),
      hasApiKey: Boolean(db.getSetting('intervals_api_key')),
      lastSyncedAt: db.getSetting('intervals_last_synced_at'),
      syncedDaysCount: db.countDailyWellness(),
    };
  });

  app.post<{
    Body: { days?: number; athleteId?: string; apiKey?: string };
  }>('/api/integrations/intervals/sync', async (request, reply) => {
    const body = request.body ?? {};
    if (body.athleteId?.trim()) {
      db.setSetting('intervals_athlete_id', body.athleteId.trim());
    }
    if (body.apiKey?.trim()) {
      db.setSetting('intervals_api_key', body.apiKey.trim());
    }

    const athleteId = db.getSetting('intervals_athlete_id');
    const apiKey = db.getSetting('intervals_api_key');
    if (!athleteId || !apiKey) {
      return reply
        .code(400)
        .send({ error: 'Please enter both your Intervals.icu Athlete ID and API Key first.' });
    }

    const days = Math.min(365, Math.max(7, Number(body.days) || 180));
    const newestDate = new Date();
    const oldestDate = new Date(newestDate.getTime() - days * 86400 * 1000);
    const oldest = oldestDate.toISOString().slice(0, 10);
    const newest = newestDate.toISOString().slice(0, 10);

    try {
      const entries = await fetchIntervalsWellness({
        athleteId,
        apiKey,
        oldest,
        newest,
      });
      const syncedCount = db.upsertDailyWellness(entries);
      const nowIso = new Date().toISOString();
      db.setSetting('intervals_last_synced_at', nowIso);
      const allWellness = db.listDailyWellness();
      const baseline = computeWellnessBaseline(allWellness);

      return {
        syncedCount,
        totalDays: allWellness.length,
        lastSyncedAt: nowIso,
        baseline,
      };
    } catch (err) {
      return reply.code(502).send({
        error: err instanceof Error ? err.message : 'Failed to sync from Intervals.icu',
      });
    }
  });

  app.post<{
    Body: {
      days?: number;
      athleteId?: string;
      apiKey?: string;
      includeWellness?: boolean;
    };
  }>('/api/integrations/intervals/sync-activities', async (request, reply) => {
    const body = request.body ?? {};
    if (body.athleteId?.trim()) {
      db.setSetting('intervals_athlete_id', body.athleteId.trim());
    }
    if (body.apiKey?.trim()) {
      db.setSetting('intervals_api_key', body.apiKey.trim());
    }

    const athleteId = db.getSetting('intervals_athlete_id');
    const apiKey = db.getSetting('intervals_api_key');
    if (!athleteId || !apiKey) {
      return reply.code(400).send({
        error: 'Please configure your Intervals.icu Athlete ID and API Key in Profile first.',
      });
    }

    const days = Math.min(180, Math.max(1, Number(body.days) || 30));
    const newestDate = new Date();
    const oldestDate = new Date(newestDate.getTime() - days * 86400 * 1000);
    const oldest = oldestDate.toISOString().slice(0, 10);
    const newest = newestDate.toISOString().slice(0, 10);

    try {
      let wellnessSyncedCount = 0;
      if (body.includeWellness) {
        const wEntries = await fetchIntervalsWellness({
          athleteId,
          apiKey,
          oldest,
          newest,
        });
        wellnessSyncedCount = db.upsertDailyWellness(wEntries);
        db.setSetting('intervals_last_synced_at', new Date().toISOString());
      }

      const activities = await fetchIntervalsActivities({
        athleteId,
        apiKey,
        oldest,
        newest,
      });

      const existingWorkouts = db.listWorkouts({ includeCropped: true });
      const existingByTime = existingWorkouts.map((w) => ({
        id: w.id,
        startMs: new Date(w.startedAt).getTime(),
        durationSec: w.durationSec,
      }));

      let importedCount = 0;
      let skippedCount = 0;
      let errorCount = 0;
      const importedTitles: string[] = [];
      const errors: string[] = [];

      for (const act of activities) {
        const actStartMs = new Date(act.startDateUtc || act.startDateLocal).getTime();
        const actDurSec = act.movingTimeSec ?? act.elapsedTimeSec ?? 0;

        // Deduplicate against already-imported manual FIT uploads by start time (±2 min) + duration
        const likelyDuplicate =
          Number.isFinite(actStartMs) &&
          existingByTime.some((ex) => {
            const diffSec = Math.abs(ex.startMs - actStartMs) / 1000;
            if (diffSec > 120) return false;
            if (actDurSec <= 0 || ex.durationSec <= 0) return true;
            const ratio = Math.min(actDurSec, ex.durationSec) / Math.max(actDurSec, ex.durationSec);
            return ratio >= 0.85;
          });

        if (likelyDuplicate) {
          skippedCount++;
          continue;
        }

        try {
          const fitBuffer = await downloadIntervalsFitFile({
            activityId: act.id,
            apiKey,
          });
          if (!fitBuffer) {
            skippedCount++;
            continue;
          }

          const filename = `intervals-${act.id}.fit`;
          const parsed = parseFitBuffer(fitBuffer, filename);

          const existingByHash = db.findWorkoutByHash(parsed.fileHash);
          if (existingByHash) {
            skippedCount++;
            continue;
          }

          const profile = db.getProfileForDate(parsed.startedAt);
          const workoutInput = buildWorkoutFromParsedFit(parsed, profile, {
            sourceFilename: filename,
          });
          if (act.name && act.name.trim().length > 0) {
            workoutInput.title = act.name.trim();
          }

          const saved = db.insertWorkout(workoutInput, parsed.streams, parsed.laps);
          if (rawFitsDir) {
            writeFileSync(join(rawFitsDir, `${parsed.fileHash}.fit`), fitBuffer);
          }
          existingByTime.push({
            id: saved.id,
            startMs: new Date(saved.startedAt).getTime(),
            durationSec: saved.durationSec,
          });
          importedCount++;
          importedTitles.push(saved.title);
        } catch (err) {
          errorCount++;
          errors.push(
            `${act.name || act.id}: ${err instanceof Error ? err.message : 'Failed to import'}`
          );
        }
      }

      const nowIso = new Date().toISOString();
      db.setSetting('intervals_activities_last_synced_at', nowIso);

      return {
        checkedCount: activities.length,
        importedCount,
        skippedCount,
        errorCount,
        importedTitles,
        errors: errors.slice(0, 5),
        wellnessSyncedCount,
        lastSyncedAt: nowIso,
      };
    } catch (err) {
      return reply.code(502).send({
        error: err instanceof Error ? err.message : 'Failed to sync activities from Intervals.icu',
      });
    }
  });

  // ── Weight, Fueling & Adaptive Metabolism ─────────────────────────────────
  const buildWeightFuelPayload = () => {
    const utcToday = new Date().toISOString().slice(0, 10);
    const currentProfile = db.getProfileForDate(utcToday);
    const today = todayInTimezone(currentProfile.timezone);
    const allWorkouts = db.listWorkouts();
    const allWellness = db.listDailyWellness();

    const savedGoalWeightRaw = db.getSetting('goal_weight_kg');
    const targetWeightKg =
      savedGoalWeightRaw != null && Number.isFinite(Number(savedGoalWeightRaw))
        ? Number(savedGoalWeightRaw)
        : 77.1;

    const savedPhaseRaw = db.getSetting('weight_phase');
    const phase: WeightPhase =
      savedPhaseRaw === 'maintain' || savedPhaseRaw === 'build' || savedPhaseRaw === 'lose'
        ? savedPhaseRaw
        : 'lose';

    const savedRateRaw = db.getSetting('weight_target_rate_kg_per_week');
    const targetRateKgPerWeek =
      savedRateRaw != null && Number.isFinite(Number(savedRateRaw))
        ? Number(savedRateRaw)
        : null;

    const savedCheckpointRaw = db.getSetting('weight_checkpoint_kg');
    const checkpointWeightKg =
      savedCheckpointRaw != null && Number.isFinite(Number(savedCheckpointRaw))
        ? Number(savedCheckpointRaw)
        : null;

    const savedHeightRaw = db.getSetting('height_cm');
    const heightCm =
      savedHeightRaw != null && Number.isFinite(Number(savedHeightRaw))
        ? Number(savedHeightRaw)
        : 177.8;

    const goals = computeGoalsSummary({
      currentProfile,
      profileSnapshots: db.listProfileSnapshots(),
      allWorkouts,
      wellnessEntries: allWellness,
      targetWeightKg,
      referenceDate: today,
    });

    return computeWeightFuelSummary({
      profile: currentProfile,
      allWorkouts,
      wellnessEntries: allWellness,
      goals,
      phase,
      targetRateKgPerWeek,
      checkpointWeightKg,
      targetWeightKg,
      heightCm,
      referenceDate: today,
    });
  };

  app.get('/api/weight-fuel', async () => {
    return buildWeightFuelPayload();
  });

  app.post<{
    Body: {
      date?: string;
      weightKg?: number | null;
      waistCm?: number | null;
      kcalConsumed?: number | null;
      proteinG?: number | null;
      carbsG?: number | null;
      fatG?: number | null;
      fiberG?: number | null;
      sodiumMg?: number | null;
      potassiumMg?: number | null;
      magnesiumMg?: number | null;
      calorieStance?: CalorieStance | null;
      proteinHit?: ProteinHitStatus | null;
      nutritionNotes?: string | null;
    };
  }>('/api/weight-fuel/checkin', async (request, reply) => {
    const body = request.body ?? {};
    const utcToday = new Date().toISOString().slice(0, 10);
    const currentProfile = db.getProfileForDate(utcToday);
    const date =
      body.date && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
        ? body.date
        : todayInTimezone(currentProfile.timezone);

    if (body.weightKg != null) {
      if (!Number.isFinite(body.weightKg) || body.weightKg < 35 || body.weightKg > 250) {
        return reply.code(400).send({ error: 'Weight must be between 35 and 250 kg.' });
      }
    }
    if (body.waistCm != null) {
      if (!Number.isFinite(body.waistCm) || body.waistCm < 50 || body.waistCm > 180) {
        return reply.code(400).send({ error: 'Waist must be between 50 and 180 cm.' });
      }
    }
    if (body.kcalConsumed != null) {
      if (!Number.isFinite(body.kcalConsumed) || body.kcalConsumed < 0 || body.kcalConsumed > 12000) {
        return reply.code(400).send({ error: 'Calories must be between 0 and 12,000 kcal.' });
      }
    }
    if (body.proteinG != null) {
      if (!Number.isFinite(body.proteinG) || body.proteinG < 0 || body.proteinG > 500) {
        return reply.code(400).send({ error: 'Protein must be between 0 and 500 g.' });
      }
    }

    const roundedWeight =
      body.weightKg != null ? Math.round(body.weightKg * 10) / 10 : undefined;

    const wellness = db.upsertDailyNutrition({
      date,
      weightKg: roundedWeight,
      waistCm: body.waistCm !== undefined ? (body.waistCm != null ? Math.round(body.waistCm * 10) / 10 : null) : undefined,
      kcalConsumed: body.kcalConsumed !== undefined ? (body.kcalConsumed != null ? Math.round(body.kcalConsumed) : null) : undefined,
      proteinG: body.proteinG !== undefined ? (body.proteinG != null ? Math.round(body.proteinG) : null) : undefined,
      carbsG: body.carbsG !== undefined ? (body.carbsG != null ? Math.round(body.carbsG) : null) : undefined,
      fatG: body.fatG !== undefined ? (body.fatG != null ? Math.round(body.fatG) : null) : undefined,
      fiberG: body.fiberG !== undefined ? (body.fiberG != null ? Math.round(body.fiberG) : null) : undefined,
      sodiumMg: body.sodiumMg !== undefined ? (body.sodiumMg != null ? Math.round(body.sodiumMg) : null) : undefined,
      potassiumMg: body.potassiumMg !== undefined ? (body.potassiumMg != null ? Math.round(body.potassiumMg) : null) : undefined,
      magnesiumMg: body.magnesiumMg !== undefined ? (body.magnesiumMg != null ? Math.round(body.magnesiumMg) : null) : undefined,
      calorieStance: body.calorieStance,
      proteinHit: body.proteinHit,
      nutritionNotes: body.nutritionNotes,
      nutritionSource: 'manual',
    });

    if (roundedWeight != null && Math.abs(currentProfile.weightKg - roundedWeight) >= 0.05) {
      db.createProfileSnapshot({
        ...currentProfile,
        weightKg: roundedWeight,
      });
    }

    return {
      date,
      wellness,
      summary: buildWeightFuelPayload(),
    };
  });

  app.post<{
    Body: {
      phase?: WeightPhase;
      targetRateKgPerWeek?: number;
      checkpointWeightKg?: number | null;
      targetWeightKg?: number | null;
      heightCm?: number | null;
    };
  }>('/api/weight-fuel/settings', async (request, reply) => {
    const body = request.body ?? {};
    if (body.targetRateKgPerWeek !== undefined) {
      if (
        !Number.isFinite(body.targetRateKgPerWeek) ||
        body.targetRateKgPerWeek < -0.95 ||
        body.targetRateKgPerWeek > 0.5
      ) {
        return reply
          .code(400)
          .send({ error: 'Target weekly pace must be between -2.0 lb/wk and +1.0 lb/wk.' });
      }
      const clampedRate = Math.round(body.targetRateKgPerWeek * 1000) / 1000;
      db.setSetting('weight_target_rate_kg_per_week', String(clampedRate));
      const derivedPhase: WeightPhase =
        clampedRate < -0.02 ? 'lose' : clampedRate > 0.02 ? 'build' : 'maintain';
      db.setSetting('weight_phase', derivedPhase);
    } else if (body.phase !== undefined) {
      if (body.phase !== 'lose' && body.phase !== 'maintain' && body.phase !== 'build') {
        return reply.code(400).send({ error: "phase must be 'lose', 'maintain', or 'build'." });
      }
      db.setSetting('weight_phase', body.phase);
      const snapRate = body.phase === 'lose' ? -0.227 : body.phase === 'build' ? 0.113 : 0;
      db.setSetting('weight_target_rate_kg_per_week', String(snapRate));
    }
    if (body.checkpointWeightKg !== undefined) {
      if (body.checkpointWeightKg === null) {
        db.deleteSetting('weight_checkpoint_kg');
      } else if (
        !Number.isFinite(body.checkpointWeightKg) ||
        body.checkpointWeightKg < 35 ||
        body.checkpointWeightKg > 250
      ) {
        return reply.code(400).send({ error: 'Checkpoint weight must be between 35 and 250 kg.' });
      } else {
        db.setSetting(
          'weight_checkpoint_kg',
          String(Math.round(body.checkpointWeightKg * 10) / 10)
        );
      }
    }
    if (body.targetWeightKg != null) {
      if (!Number.isFinite(body.targetWeightKg) || body.targetWeightKg < 35 || body.targetWeightKg > 250) {
        return reply.code(400).send({ error: 'Target weight must be between 35 and 250 kg.' });
      }
      db.setSetting('goal_weight_kg', String(Math.round(body.targetWeightKg * 10) / 10));
    }
    if (body.heightCm != null) {
      if (!Number.isFinite(body.heightCm) || body.heightCm < 120 || body.heightCm > 230) {
        return reply.code(400).send({ error: 'Height must be between 120 and 230 cm.' });
      }
      db.setSetting('height_cm', String(Math.round(body.heightCm * 10) / 10));
    }

    return {
      summary: buildWeightFuelPayload(),
    };
  });

  app.post<{
    Body: { csvText?: string };
  }>('/api/weight-fuel/import-csv', async (request, reply) => {
    const csvText = request.body?.csvText;
    if (!csvText || typeof csvText !== 'string' || csvText.trim().length === 0) {
      return reply.code(400).send({ error: 'Please provide a Cronometer or MacroFactor CSV file.' });
    }
    const parsed = parseNutritionCsv(csvText);
    if (parsed.rows.length === 0) {
      return reply.code(400).send({
        error:
          'No daily nutrition rows found. Make sure this is a Cronometer Daily Summary CSV or MacroFactor Nutrition CSV with Date and Energy/Calories columns.',
      });
    }

    for (const row of parsed.rows) {
      db.upsertDailyNutrition({
        date: row.date,
        kcalConsumed: row.kcalConsumed,
        proteinG: row.proteinG,
        carbsG: row.carbsG,
        fatG: row.fatG,
        fiberG: row.fiberG,
        saturatedFatG: row.saturatedFatG,
        monounsaturatedFatG: row.monounsaturatedFatG,
        polyunsaturatedFatG: row.polyunsaturatedFatG,
        transFatG: row.transFatG,
        cholesterolMg: row.cholesterolMg,
        sodiumMg: row.sodiumMg,
        potassiumMg: row.potassiumMg,
        magnesiumMg: row.magnesiumMg,
        weightKg: row.weightKg ?? undefined,
        nutritionSource: row.source,
      });
    }

    return {
      source: parsed.source,
      importedCount: parsed.rows.length,
      summary: buildWeightFuelPayload(),
    };
  });

  // ── Android Health Connect Webhook Receiver (HC Webhook / Cronometer) ────
  const ensureHcWebhookToken = (): string => {
    const existing = db.getSetting('hc_webhook_token');
    if (existing && existing.trim().length >= 16) return existing.trim();
    const fresh = randomBytes(16).toString('hex');
    db.setSetting('hc_webhook_token', fresh);
    return fresh;
  };

  app.get('/api/webhooks/health-connect/config', async () => {
    const token = ensureHcWebhookToken();
    return {
      token,
      headerName: 'X-Webhook-Token',
      path: '/api/webhooks/health-connect',
      lastReceivedAt: db.getSetting('hc_webhook_last_received_at'),
      lastSummary: db.getSetting('hc_webhook_last_summary'),
      lastSample: db.getSetting('hc_webhook_last_sample'),
      totalRecords: db.countHealthConnectNutritionRecords(),
    };
  });

  app.post('/api/webhooks/health-connect/rotate-token', async () => {
    const fresh = randomBytes(16).toString('hex');
    db.setSetting('hc_webhook_token', fresh);
    return {
      token: fresh,
      headerName: 'X-Webhook-Token',
      path: '/api/webhooks/health-connect',
    };
  });

  app.post<{
    Querystring: { token?: string };
    Body: unknown;
  }>('/api/webhooks/health-connect', async (request, reply) => {
    const expectedToken = ensureHcWebhookToken();
    const headerToken =
      (typeof request.headers['x-webhook-token'] === 'string'
        ? request.headers['x-webhook-token'].trim()
        : null) ||
      (typeof request.headers.authorization === 'string' &&
      request.headers.authorization.toLowerCase().startsWith('bearer ')
        ? request.headers.authorization.slice(7).trim()
        : null) ||
      (typeof request.query?.token === 'string' ? request.query.token.trim() : null);

    if (!headerToken || headerToken !== expectedToken) {
      return reply.code(401).send({
        error:
          'Invalid or missing webhook token. Add header X-Webhook-Token from VeloLab Weight page.',
      });
    }

    const utcToday = new Date().toISOString().slice(0, 10);
    const currentProfile = db.getProfileForDate(utcToday);
    const tz = currentProfile.timezone || 'America/New_York';
    const parsed = parseHealthConnectWebhookPayload(request.body, tz);

    const nutritionRes = db.upsertHealthConnectNutritionRecords(parsed.nutrition);

    // Optional weight records (latest per localDate wins)
    const latestWeightByDate = new Map<string, { weightKg: number; timestamp: string }>();
    for (const w of parsed.weights) {
      const prev = latestWeightByDate.get(w.localDate);
      if (!prev || w.timestamp >= prev.timestamp) {
        latestWeightByDate.set(w.localDate, { weightKg: w.weightKg, timestamp: w.timestamp });
      }
    }
    const weightDatesUpdated: string[] = [];
    for (const [date, entry] of latestWeightByDate.entries()) {
      db.setDailyWeight(date, entry.weightKg);
      weightDatesUpdated.push(date);
    }
    if (weightDatesUpdated.length > 0) {
      const latestDate = weightDatesUpdated.sort().slice(-1)[0];
      const latestW = latestWeightByDate.get(latestDate);
      if (latestW && Math.abs(currentProfile.weightKg - latestW.weightKg) >= 0.05) {
        db.createProfileSnapshot({
          ...currentProfile,
          weightKg: latestW.weightKg,
        });
      }
    }

    const nowIso = new Date().toISOString();
    const datesLabel =
      nutritionRes.datesUpdated.length === 1
        ? `on ${nutritionRes.datesUpdated[0]}`
        : `across ${nutritionRes.datesUpdated.length} days (${nutritionRes.datesUpdated.join(', ')})`;
    const summaryText =
      nutritionRes.processed > 0 || weightDatesUpdated.length > 0
        ? `${nutritionRes.processed} meal item${nutritionRes.processed === 1 ? '' : 's'} ${datesLabel}${
            weightDatesUpdated.length > 0 ? ` + ${weightDatesUpdated.length} weigh-in` : ''
          }`
        : 'Ping received (no new nutrition records in payload)';
    db.setSetting('hc_webhook_last_received_at', nowIso);
    db.setSetting('hc_webhook_last_summary', summaryText);
    try {
      const bodyObj =
        request.body && typeof request.body === 'object'
          ? (request.body as Record<string, unknown>)
          : null;
      const samplePayload =
        bodyObj && Array.isArray(bodyObj.nutrition) && bodyObj.nutrition.length > 0
          ? { topKeys: Object.keys(bodyObj), firstNutritionRecord: bodyObj.nutrition[0] }
          : bodyObj;
      db.setSetting(
        'hc_webhook_last_sample',
        JSON.stringify(samplePayload ?? request.body, null, 2).slice(0, 2000)
      );
    } catch {
      // ignore sample serialization errors
    }

    return {
      ok: true,
      nutritionRecordsProcessed: nutritionRes.processed,
      datesUpdated: nutritionRes.datesUpdated,
      weightRecordsProcessed: weightDatesUpdated.length,
      summary: summaryText,
      receivedAt: nowIso,
    };
  });

  app.get<{
    Querystring: { startDate?: string; endDate?: string };
  }>('/api/wellness', async (request) => {
    const entries = db.listDailyWellness(request.query.startDate, request.query.endDate);
    const allWellness = db.listDailyWellness();
    const intervalsLastSyncedAt = db.getSetting('intervals_last_synced_at');
    return {
      entries,
      baseline: computeWellnessBaseline(allWellness, intervalsLastSyncedAt),
    };
  });

  app.post<{
    Body: {
      date?: string;
      feel?: MorningLegsFeel | null;
      overall?: MorningOverallFeel | null;
      overallFeel?: MorningOverallFeel | null;
    };
  }>('/api/wellness/feel', async (request, reply) => {
    const body = request.body ?? {};
    const feel = body.feel;
    const overall = body.overall !== undefined ? body.overall : body.overallFeel;
    if (
      feel !== undefined &&
      feel !== null &&
      feel !== 'fresh' &&
      feel !== 'normal' &&
      feel !== 'heavy' &&
      feel !== 'leaden'
    ) {
      return reply
        .code(400)
        .send({ error: "feel must be 'fresh', 'normal', 'heavy', 'leaden', or null" });
    }
    if (
      overall !== undefined &&
      overall !== null &&
      overall !== 'good' &&
      overall !== 'flat' &&
      overall !== 'rough'
    ) {
      return reply.code(400).send({ error: "overall must be 'good', 'flat', 'rough', or null" });
    }
    const utcToday = new Date().toISOString().slice(0, 10);
    const currentProfile = db.getProfileForDate(utcToday);
    const date =
      body.date && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
        ? body.date
        : todayInTimezone(currentProfile.timezone);
    const existing = db.getDailyWellnessByDate(date);
    const nextFeel = feel !== undefined ? feel : (existing?.morningFeel ?? null);
    const nextOverall = overall !== undefined ? overall : (existing?.morningOverall ?? null);
    db.setMorningFeel(date, nextFeel, nextOverall);
    return { date, feel: nextFeel, overall: nextOverall, overallFeel: nextOverall };
  });

  app.post<{
    Body: {
      date?: string;
      hours?: number;
      minutes?: number;
      sleepSecs?: number;
      source?: SleepOverrideSource;
      reason?: string | null;
      clear?: boolean;
    };
  }>('/api/wellness/sleep-override', async (request, reply) => {
    const body = request.body ?? {};
    const utcToday = new Date().toISOString().slice(0, 10);
    const currentProfile = db.getProfileForDate(utcToday);
    const date =
      body.date && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
        ? body.date
        : todayInTimezone(currentProfile.timezone);

    let updated;
    if (body.clear) {
      updated = db.setSleepOverride(date, { clear: true });
    } else {
      let totalSecs: number;
      if (typeof body.sleepSecs === 'number' && Number.isFinite(body.sleepSecs)) {
        totalSecs = Math.round(body.sleepSecs);
      } else {
        const hrs = Number(body.hours ?? 0);
        const mins = Number(body.minutes ?? 0);
        if (!Number.isFinite(hrs) || !Number.isFinite(mins)) {
          return reply.code(400).send({ error: 'Valid hours/minutes or sleepSecs required.' });
        }
        totalSecs = Math.round(hrs * 3600 + mins * 60);
      }
      if (totalSecs < 600 || totalSecs > 18 * 3600) {
        return reply
          .code(400)
          .send({ error: 'Sleep override must be between 10 minutes and 18 hours.' });
      }
      const source: SleepOverrideSource = body.source === 'manual' ? 'manual' : 'cpap';
      const reason = body.reason?.trim() || null;
      updated = db.setSleepOverride(date, { sleepSecs: totalSecs, source, reason });
    }

    const allWellness = db.listDailyWellness();
    const allWorkouts = db.listWorkouts();
    const today = todayInTimezone(currentProfile.timezone);
    const pmcSeed = {
      typicalWeeklyTss: currentProfile.typicalWeeklyTss,
      priorBlockState: currentProfile.priorBlockState,
      timezone: currentProfile.timezone,
    };
    const pmcFull = computePmcSeries(allWorkouts, undefined, today, pmcSeed);
    const resources = computeMorningResources({
      allWorkouts,
      pmc: pmcFull,
      profile: currentProfile,
      wellnessEntries: allWellness,
      referenceDate: date,
    });
    const baseline = computeWellnessBaseline(
      allWellness,
      db.getSetting('intervals_last_synced_at')
    );

    return { date, wellness: updated, resources, baseline };
  });

  app.post<{
    Body: {
      date?: string;
      weightKg?: number;
      targetWeightKg?: number;
    };
  }>('/api/wellness/weight', async (request, reply) => {
    const body = request.body ?? {};
    const utcToday = new Date().toISOString().slice(0, 10);
    const currentProfile = db.getProfileForDate(utcToday);
    const date =
      body.date && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
        ? body.date
        : todayInTimezone(currentProfile.timezone);

    if (typeof body.targetWeightKg === 'number' && Number.isFinite(body.targetWeightKg)) {
      if (body.targetWeightKg < 35 || body.targetWeightKg > 200) {
        return reply.code(400).send({ error: 'Target weight must be between 35 and 200 kg.' });
      }
      db.setSetting('goal_weight_kg', String(Math.round(body.targetWeightKg * 10) / 10));
    }

    let updatedWellness = null;
    if (typeof body.weightKg === 'number' && Number.isFinite(body.weightKg)) {
      if (body.weightKg < 35 || body.weightKg > 250) {
        return reply.code(400).send({ error: 'Weight must be between 35 and 250 kg.' });
      }
      const roundedKg = Math.round(body.weightKg * 10) / 10;
      updatedWellness = db.setDailyWeight(date, roundedKg);

      // Keep active profile weight unified so W/kg, weight series & bodyweight strength defaults share one source
      if (Math.abs(currentProfile.weightKg - roundedKg) >= 0.05) {
        db.createProfileSnapshot({
          ...currentProfile,
          weightKg: roundedKg,
        });
      }
    }

    return {
      date,
      wellness: updatedWellness,
      targetWeightKg: Number(db.getSetting('goal_weight_kg') ?? 77.1),
    };
  });

  // ── Global Quick-Find (⌘K) Search & Local Query Log ───────────────────────
  const QUICK_FIND_SETTINGS: QuickFindItem[] = [
    { id: 'nav_today', category: 'setting', title: 'Today (Dashboard)', subtitle: "Morning Resources, Today's plan, and daily evidence", path: '/' },
    { id: 'nav_weight', category: 'setting', title: 'Weight & Fuel (Adaptive Metabolism)', subtitle: 'Anti-yo-yo trend, MacroFactor-style burn rate, protein floor, Cronometer CSV', path: '/weight' },
    { id: 'nav_chart', category: 'setting', title: 'Custom Metric Chart', subtitle: 'Plot any metrics together with anchor-change overlays', path: '/chart' },
    { id: 'nav_strength', category: 'setting', title: 'Strength & Cross-Training', subtitle: 'Logged gym sessions, top-set progression, hikes', path: '/cross-training' },
    { id: 'nav_compare', category: 'setting', title: 'Compare Lab', subtitle: 'Compare two date ranges side by side', path: '/compare' },
    { id: 'nav_map', category: 'setting', title: 'World Map', subtitle: 'All GPS rides and routes on an interactive map', path: '/map' },
    { id: 'set_profile', category: 'setting', title: 'Profile & Physiology Anchors', subtitle: 'FTP, LTHR, LT1 talk-test caps, weight, timezone & Anchor Audit', path: '/profile' },
    { id: 'set_intervals', category: 'setting', title: 'Intervals.icu Sleep & HRV Sync', subtitle: 'Configure API key and sync overnight wellness data', path: '/profile#intervals' },
    { id: 'set_backup', category: 'setting', title: 'Backups & Data Export', subtitle: 'SQLite snapshots and portable workout exports', path: '/profile#backups' },
    { id: 'nav_help', category: 'setting', title: 'Help, Metric Glossary & Tutorial', subtitle: 'Every metric explained with your live anchors + 5-screen walkthrough', path: '/help' },
    { id: 'nav_tutorial', category: 'setting', title: '5-Screen Tutorial Walkthrough', subtitle: "Resources → Today's Plan → Execution → Compliance → Weekly Summary", path: '/help?tab=tutorial' },
  ];

  const QUICK_FIND_GLOSSARY: Array<QuickFindItem & { keywords: string }> = GLOSSARY_ENTRIES.map(
    (g) => ({
      id: `g_${g.id}`,
      category: 'glossary',
      title: g.title,
      subtitle: `${g.group} · ${g.whatItIs.slice(0, 95)}${g.whatItIs.length > 95 ? '…' : ''}`,
      path: `/help#${g.id}`,
      metricKey: g.metricKeys[0],
      keywords: `${g.keywords} ${g.group.toLowerCase()}`,
    })
  );

  app.get<{ Querystring: { q?: string } }>('/api/search', async (request) => {
    const rawQ = (request.query.q ?? '').trim();
    const q = rawQ.toLowerCase();
    const matches = (text: string | null | undefined) =>
      !q || (text ?? '').toLowerCase().includes(q);

    const results: QuickFindItem[] = [];

    // 1) Settings & Destinations
    for (const item of QUICK_FIND_SETTINGS) {
      if (matches(item.title) || matches(item.subtitle)) {
        results.push(item);
      }
    }

    // 2) Metric Glossary entries
    for (const g of QUICK_FIND_GLOSSARY) {
      if (matches(g.title) || matches(g.subtitle) || matches(g.keywords)) {
        results.push({
          id: g.id,
          category: 'glossary',
          title: g.title,
          subtitle: g.subtitle,
          path: g.path,
          metricKey: g.metricKey,
          badge: 'Metric',
        });
      }
    }

    // 3) Custom Chart Presets (built-in + saved)
    let savedPresets: ChartPreset[] = [];
    const savedRaw = db.getSetting('chart_presets_json');
    if (savedRaw) {
      try {
        const parsed = JSON.parse(savedRaw);
        if (Array.isArray(parsed)) savedPresets = parsed;
      } catch {
        // ignore
      }
    }
    for (const p of [...BUILTIN_CHART_PRESETS, ...savedPresets]) {
      const sub = `${p.metrics.join(', ')} · ${p.range === 'all' ? 'All time' : `${p.range}d`}`;
      if (matches(p.name) || matches(sub)) {
        results.push({
          id: `preset_${p.id}`,
          category: 'preset',
          title: p.name,
          subtitle: sub,
          path: `/chart?preset=${encodeURIComponent(p.id)}`,
          badge: p.isBuiltIn ? 'Preset' : 'Saved Preset',
        });
      }
    }

    // 4) Workouts (title, route, notes, type) + Strength Exercises
    const allWorkouts = db.listWorkouts();
    const exerciseMap = new Map<string, { name: string; muscleGroup: string; count: number; lastDate: string }>();

    for (const w of allWorkouts) {
      if (w.isCroppedSubset) continue;
      for (const ex of w.strengthExercises) {
        const clean = ex.name.trim();
        if (!clean) continue;
        const key = clean.toLowerCase();
        const prev = exerciseMap.get(key);
        const dateStr = w.startedAt.slice(0, 10);
        if (!prev) {
          exerciseMap.set(key, { name: clean, muscleGroup: ex.muscleGroup, count: 1, lastDate: dateStr });
        } else {
          prev.count += 1;
          if (dateStr > prev.lastDate) prev.lastDate = dateStr;
        }
      }

      if (
        matches(w.title) ||
        matches(w.routeName) ||
        matches(w.notes) ||
        matches(w.workoutType) ||
        matches(w.startedAt.slice(0, 10))
      ) {
        const tssPart = w.tss != null ? `${Math.round(w.tss)} TSS` : `${Math.round(w.durationSec / 60)}m`;
        results.push({
          id: `workout_${w.id}`,
          category: 'workout',
          title: w.title,
          subtitle: `${w.startedAt.slice(0, 10)} · ${w.workoutType.replace('_', ' ')} · ${tssPart}${w.routeName ? ` · ${w.routeName}` : ''}`,
          path: `/workouts/${w.id}`,
          badge: w.workoutType === 'strength' ? 'Strength' : w.workoutType === 'hike' ? 'Hike' : 'Ride',
        });
      }
    }

    for (const ex of exerciseMap.values()) {
      if (matches(ex.name) || matches(ex.muscleGroup)) {
        results.push({
          id: `ex_${ex.name.toLowerCase().replace(/\s+/g, '_')}`,
          category: 'exercise',
          title: ex.name,
          subtitle: `${ex.muscleGroup.replace('_', ' ')} · ${ex.count} session${ex.count === 1 ? '' : 's'} (last ${ex.lastDate})`,
          path: '/cross-training',
          badge: 'Lift',
        });
      }
    }

    for (const ex of db.listCustomExercises()) {
      const key = ex.name.toLowerCase();
      if (!exerciseMap.has(key) && (matches(ex.name) || matches(ex.muscleGroup) || matches(ex.equipment))) {
        results.push({
          id: `custom_ex_${ex.id}`,
          category: 'exercise',
          title: ex.name,
          subtitle: `${ex.muscleGroup.replace('_', ' ')}${ex.equipment ? ` · ${ex.equipment}` : ''}${ex.isBodyweight ? ' · bodyweight' : ''}${ex.isUnilateral ? ' · per side' : ''}`,
          path: '/cross-training',
          badge: 'Custom Lift',
        });
      }
    }

    // Prioritize tighter title matches first and cap total items for crisp modal UX
    const scored = results
      .map((item) => {
        const tl = item.title.toLowerCase();
        const score = !q ? 1 : tl === q ? 4 : tl.startsWith(q) ? 3 : tl.includes(q) ? 2 : 1;
        return { item, score };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 24)
      .map((x) => x.item);

    return { query: rawQ, total: results.length, items: scored };
  });

  app.post<{
    Body: {
      query?: string;
      selectedCategory?: string | null;
      selectedTitle?: string | null;
      selectedPath?: string | null;
      resultCount?: number;
    };
  }>('/api/search/log', async (request, reply) => {
    const q = (request.body?.query ?? '').trim();
    if (!q && !request.body?.selectedTitle) {
      return reply.code(400).send({ error: 'query or selectedTitle is required' });
    }
    const entry = db.logQuickFindQuery({
      query: q || request.body?.selectedTitle || '',
      selectedCategory: request.body?.selectedCategory ?? null,
      selectedTitle: request.body?.selectedTitle ?? null,
      selectedPath: request.body?.selectedPath ?? null,
      resultCount: Number(request.body?.resultCount ?? 0),
    });
    return { entry };
  });

  app.get('/api/search/logs', async () => {
    return { logs: db.listQuickFindLogs(50) };
  });

  // ── Custom Exercises Library (First-Class Citizens) ───────────────────────
  app.get('/api/exercises', async () => {
    return { exercises: db.listCustomExercises() };
  });

  app.post<{
    Body: {
      name?: string;
      muscleGroup?: MuscleGroup;
      equipment?: string | null;
      isBodyweight?: boolean;
      isUnilateral?: boolean;
    };
  }>('/api/exercises', async (request, reply) => {
    const body = request.body ?? {};
    const name = (body.name ?? '').trim();
    if (!name) {
      return reply.code(400).send({ error: 'Exercise name is required.' });
    }
    const mg: MuscleGroup =
      body.muscleGroup === 'legs' ||
      body.muscleGroup === 'upper' ||
      body.muscleGroup === 'core' ||
      body.muscleGroup === 'full_body'
        ? body.muscleGroup
        : 'upper';
    const exercise = db.upsertCustomExercise({
      name,
      muscleGroup: mg,
      equipment: body.equipment ?? null,
      isBodyweight: Boolean(body.isBodyweight),
      isUnilateral: Boolean(body.isUnilateral),
    });
    return { exercise, exercises: db.listCustomExercises() };
  });

  // ── Custom Metric Chart: Full-Range Time Series Registry & Server-Side Presets ──
  app.get<{
    Querystring: { range?: string };
  }>('/api/analytics/series', async (request) => {
    const rawRange = request.query.range ?? '28';
    const range: ChartRangeOption =
      rawRange === '7' ||
      rawRange === '14' ||
      rawRange === '28' ||
      rawRange === '90' ||
      rawRange === '180' ||
      rawRange === 'all'
        ? rawRange
        : '28';

    const allWorkouts = db.listWorkouts();
    const utcToday = new Date().toISOString().slice(0, 10);
    const currentProfile = db.getProfileForDate(utcToday);
    const today = todayInTimezone(currentProfile.timezone);
    const pmcSeed = {
      typicalWeeklyTss: currentProfile.typicalWeeklyTss,
      priorBlockState: currentProfile.priorBlockState,
      timezone: currentProfile.timezone,
    };
    const pmcAll = computePmcSeries(allWorkouts, undefined, today, pmcSeed);
    const allWellness = db.listDailyWellness();
    const wellnessBaseline = computeWellnessBaseline(allWellness);

    return computeChartTimeSeries({
      allWorkouts,
      pmc: pmcAll,
      profile: currentProfile,
      profileSnapshots: db.listProfileSnapshots(),
      anchorChanges: db.listAnchorChanges(100),
      wellnessEntries: allWellness,
      wellnessBaseline,
      range,
      referenceDate: today,
    });
  });

  const readUserChartPresets = (): ChartPreset[] => {
    const raw = db.getSetting('chart_presets_json');
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as ChartPreset[]) : [];
    } catch {
      return [];
    }
  };

  app.get('/api/chart/presets', async () => {
    const userPresets = readUserChartPresets();
    return {
      presets: [...BUILTIN_CHART_PRESETS, ...userPresets],
    };
  });

  app.post<{
    Body: {
      name: string;
      metrics: ChartMetricId[];
      range?: ChartRangeOption;
      mode?: ChartScaleMode;
      rolling7d?: boolean;
    };
  }>('/api/chart/presets', async (request, reply) => {
    const body = request.body;
    const name = body?.name?.trim();
    if (!name || !Array.isArray(body.metrics) || body.metrics.length === 0) {
      return reply.code(400).send({ error: 'Preset name and at least one metric are required.' });
    }
    const existing = readUserChartPresets();
    const preset: ChartPreset = {
      id: `user_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name: name.slice(0, 48),
      metrics: Array.from(new Set(body.metrics)),
      range: body.range ?? '28',
      mode: body.mode === 'raw' ? 'raw' : 'normalized',
      rolling7d: Boolean(body.rolling7d),
      isBuiltIn: false,
    };
    const next = [...existing.filter((p) => p.name.toLowerCase() !== name.toLowerCase()), preset];
    db.setSetting('chart_presets_json', JSON.stringify(next));
    return {
      preset,
      presets: [...BUILTIN_CHART_PRESETS, ...next],
    };
  });

  app.delete<{ Params: { id: string } }>('/api/chart/presets/:id', async (request, reply) => {
    const { id } = request.params;
    const existing = readUserChartPresets();
    const next = existing.filter((p) => p.id !== id);
    if (next.length === existing.length) {
      return reply.code(404).send({ error: 'Custom preset not found' });
    }
    db.setSetting('chart_presets_json', JSON.stringify(next));
    return {
      deleted: true,
      presets: [...BUILTIN_CHART_PRESETS, ...next],
    };
  });

  app.get<{
    Querystring: { aStart: string; aEnd: string; bStart: string; bEnd: string };
  }>('/api/analytics/compare', async (request, reply) => {
    const { aStart, aEnd, bStart, bEnd } = request.query;
    if (!aStart || !aEnd || !bStart || !bEnd) {
      return reply.code(400).send({ error: 'aStart, aEnd, bStart, bEnd are required' });
    }
    const allWorkouts = db.listWorkouts();
    const currentProfile = db.getProfileForDate(new Date().toISOString().slice(0, 10));
    const comparison = computePeriodComparison(
      allWorkouts,
      { startDate: aStart, endDate: aEnd },
      { startDate: bStart, endDate: bEnd },
      {
        typicalWeeklyTss: currentProfile.typicalWeeklyTss,
        priorBlockState: currentProfile.priorBlockState,
      }
    );
    return { comparison };
  });

  const handleMapRides = async (request: {
    query: { startDate?: string; endDate?: string };
  }) => {
    const gpsWorkouts = db.listWorkouts({
      startDate: request.query.startDate,
      endDate: request.query.endDate,
      hasGpsOnly: true,
    });

    const routes = gpsWorkouts.map((w) => {
      const streams = db.getWorkoutStreams(w.id);
      const coordinates = streams ? extractSimplifiedPolyline(streams, 120) : [];
      return {
        workoutId: w.id,
        title: w.title,
        routeName: w.routeName,
        startedAt: w.startedAt,
        workoutType: w.workoutType,
        distanceM: w.distanceM,
        elevationGainM: w.elevationGainM,
        durationSec: w.durationSec,
        normalizedPower: w.normalizedPower,
        tss: w.tss,
        startLat: w.startLat,
        startLng: w.startLng,
        bounds: w.bounds,
        coordinates,
      };
    });

    return { routes };
  };

  app.get<{ Querystring: { startDate?: string; endDate?: string } }>(
    '/api/analytics/map',
    handleMapRides
  );
  app.get<{ Querystring: { startDate?: string; endDate?: string } }>(
    '/api/map/rides',
    handleMapRides
  );

  // ── Profile Snapshots & Recalculation ─────────────────────────────────────
  app.get('/api/profile', async () => {
    const snapshots = db.listProfileSnapshots();
    const today = new Date().toISOString().slice(0, 10);
    const current = db.getProfileForDate(today);
    const allWorkouts = db.listWorkouts();
    const eftpSuggestions = findEftpSuggestions(allWorkouts, current);
    const impliedProfile = computeImpliedProfileMetrics(allWorkouts, current);
    const realWorkouts = allWorkouts.filter((w) => !w.isDemo);
    const mmpPool = realWorkouts.length > 0 ? realWorkouts : allWorkouts;
    const allTimeMmp = mergeMmpCurves(mmpPool.map((w) => w.mmp));
    const wellnessBaseline = computeWellnessBaseline(db.listDailyWellness());
    const anchorChanges = db.listAnchorChanges(50);
    return {
      snapshots,
      current,
      eftpSuggestions,
      impliedProfile,
      allTimeMmp,
      wellnessBaseline,
      anchorChanges,
    };
  });

  app.post<{
    Body: CreateProfileInput & { recalculate?: boolean; anchorChangeReason?: string | null };
  }>('/api/profile', async (request, reply) => {
    const body = request.body;
    if (!body?.effectiveDate || !body.ftpWatts || !body.weightKg) {
      return reply
        .code(400)
        .send({ error: 'effectiveDate, ftpWatts, and weightKg are required' });
    }
    const prevProfile = db.getProfileForDate(body.effectiveDate);
    const birthYear =
      body.birthYear !== undefined && body.birthYear !== null && String(body.birthYear) !== ''
        ? Number(body.birthYear)
        : null;
    const sex =
      body.sex === 'male' || body.sex === 'female' || body.sex === 'other' ? body.sex : null;
    const lt1PowerWatts =
      body.lt1PowerWatts !== undefined &&
      body.lt1PowerWatts !== null &&
      String(body.lt1PowerWatts) !== '' &&
      Number.isFinite(Number(body.lt1PowerWatts)) &&
      Number(body.lt1PowerWatts) > 0
        ? Math.round(Number(body.lt1PowerWatts))
        : null;
    const lt1HrBpm =
      body.lt1HrBpm !== undefined &&
      body.lt1HrBpm !== null &&
      String(body.lt1HrBpm) !== '' &&
      Number.isFinite(Number(body.lt1HrBpm)) &&
      Number(body.lt1HrBpm) > 0
        ? Math.round(Number(body.lt1HrBpm))
        : null;
    const ftpSource = body.ftpSource === 'tested' ? 'tested' : 'estimated';
    const lthrSource = body.lthrSource === 'tested' ? 'tested' : 'estimated';
    const typicalWeeklyTss =
      body.typicalWeeklyTss !== undefined &&
      body.typicalWeeklyTss !== null &&
      String(body.typicalWeeklyTss) !== '' &&
      Number.isFinite(Number(body.typicalWeeklyTss)) &&
      Number(body.typicalWeeklyTss) > 0
        ? Math.round(Number(body.typicalWeeklyTss))
        : null;
    const priorBlockState =
      body.priorBlockState === 'hard_block' || body.priorBlockState === 'break'
        ? body.priorBlockState
        : 'normal';
    const sleepNeedHours =
      body.sleepNeedHours !== undefined &&
      body.sleepNeedHours !== null &&
      String(body.sleepNeedHours) !== '' &&
      Number.isFinite(Number(body.sleepNeedHours)) &&
      Number(body.sleepNeedHours) >= 5 &&
      Number(body.sleepNeedHours) <= 10
        ? Math.round(Number(body.sleepNeedHours) * 10) / 10
        : 7.5;
    const strideLengthM =
      body.strideLengthM !== undefined &&
      body.strideLengthM !== null &&
      String(body.strideLengthM) !== '' &&
      Number.isFinite(Number(body.strideLengthM)) &&
      Number(body.strideLengthM) >= 0.4 &&
      Number(body.strideLengthM) <= 1.2
        ? Math.round(Number(body.strideLengthM) * 100) / 100
        : 0.75;
    const timezone =
      typeof body.timezone === 'string' && body.timezone.trim().length > 0
        ? body.timezone.trim()
        : 'America/New_York';
    const schedulePattern = body.schedulePattern === 'stacked' ? 'stacked' : 'separate';

    const snapshot = db.createProfileSnapshot({
      effectiveDate: body.effectiveDate,
      ftpWatts: Number(body.ftpWatts),
      weightKg: Number(body.weightKg),
      maxHr: Number(body.maxHr || 188),
      restingHr: Number(body.restingHr || 54),
      lthr: Number(body.lthr || 170),
      birthYear: Number.isFinite(birthYear) ? birthYear : null,
      sex,
      lt1PowerWatts,
      lt1HrBpm,
      ftpSource,
      lthrSource,
      gradualIntensityGuard: Boolean(body.gradualIntensityGuard),
      medicalContextNote: body.medicalContextNote?.trim() || null,
      typicalWeeklyTss,
      priorBlockState,
      sleepNeedHours,
      strideLengthM,
      timezone,
      schedulePattern,
      powerZones: body.powerZones,
      hrZones: body.hrZones,
      notes: body.notes ?? null,
    });

    let recalculatedCount = 0;
    if (body.recalculate) {
      recalculatedCount = recalculateAllWorkouts(db);
    }

    // Record accurate old -> new anchor history (never copy-pasting old notes)
    const changeReason = body.anchorChangeReason?.trim() || null;
    const anchorDiffs: Array<{
      effectiveDate: string;
      field: string;
      oldValue: string | null;
      newValue: string;
      source: string;
      reason: string | null;
    }> = [];
    const checkDiff = (
      field: string,
      oldVal: number | null | undefined,
      newVal: number | null | undefined,
      unit: string,
      source: string
    ) => {
      if (oldVal === newVal) return;
      if (newVal == null) return;
      anchorDiffs.push({
        effectiveDate: snapshot.effectiveDate,
        field,
        oldValue: oldVal != null ? `${Math.round(oldVal)} ${unit}` : null,
        newValue: `${Math.round(newVal)} ${unit}`,
        source,
        reason: changeReason,
      });
    };
    checkDiff('FTP', prevProfile.ftpWatts, snapshot.ftpWatts, 'W', snapshot.ftpSource ?? 'estimated');
    checkDiff('LTHR', prevProfile.lthr, snapshot.lthr, 'bpm', snapshot.lthrSource ?? 'estimated');
    checkDiff('Max HR', prevProfile.maxHr, snapshot.maxHr, 'bpm', 'user');
    checkDiff('Resting HR', prevProfile.restingHr, snapshot.restingHr, 'bpm', 'user');
    checkDiff('LT1 Power', prevProfile.lt1PowerWatts, snapshot.lt1PowerWatts, 'W', 'talk_test');
    checkDiff('LT1 HR Cap', prevProfile.lt1HrBpm, snapshot.lt1HrBpm, 'bpm', 'talk_test');
    checkDiff('Typical Weekly TSS', prevProfile.typicalWeeklyTss, snapshot.typicalWeeklyTss, 'TSS', 'user');
    db.recordAnchorChanges(anchorDiffs);

    return { snapshot, recalculatedCount };
  });

  app.post<{
    Body: { applyHr?: boolean; effectiveDate?: string };
  }>('/api/profile/apply-implied', async (request, reply) => {
    const today = new Date().toISOString().slice(0, 10);
    const current = db.getProfileForDate(today);
    const allWorkouts = db.listWorkouts();
    const implied = computeImpliedProfileMetrics(allWorkouts, current);

    if (implied.impliedFtpWatts === null) {
      return reply
        .code(400)
        .send({ error: 'Not enough power data across rides to estimate implied eFTP.' });
    }

    // Update the current active snapshot's effectiveDate (e.g. 2020-01-01 when still on default)
    // so that existing historical rides are actually recalculated with the calibrated FTP.
    const targetEffectiveDate = request.body?.effectiveDate || current.effectiveDate;
    const applyHr = request.body?.applyHr === true;

    const snapshot = db.createProfileSnapshot({
      effectiveDate: targetEffectiveDate,
      ftpWatts: implied.impliedFtpWatts,
      weightKg: current.weightKg,
      maxHr: applyHr && implied.observedMaxHr ? implied.observedMaxHr : current.maxHr,
      restingHr: current.restingHr,
      lthr: applyHr && implied.suggestedLthr ? implied.suggestedLthr : current.lthr,
      birthYear: current.birthYear,
      sex: current.sex,
      lt1PowerWatts: current.lt1PowerWatts ?? null,
      lt1HrBpm: current.lt1HrBpm ?? null,
      ftpSource: 'estimated',
      lthrSource: applyHr && implied.suggestedLthr ? 'estimated' : current.lthrSource ?? 'estimated',
      gradualIntensityGuard: current.gradualIntensityGuard ?? false,
      medicalContextNote: current.medicalContextNote ?? null,
      typicalWeeklyTss: current.typicalWeeklyTss ?? null,
      priorBlockState: current.priorBlockState ?? 'normal',
      sleepNeedHours: current.sleepNeedHours ?? 7.5,
      strideLengthM: current.strideLengthM ?? 0.75,
      timezone: current.timezone ?? 'America/New_York',
      schedulePattern: current.schedulePattern ?? 'separate',
      powerZones: current.powerZones,
      hrZones: current.hrZones,
      notes: `Calibrated from ${implied.bestEstimate?.label ?? 'multi-duration'} implied eFTP (${implied.impliedFtpWatts} W)`,
    });

    const recalculatedCount = recalculateAllWorkouts(db);
    const updatedImplied = computeImpliedProfileMetrics(db.listWorkouts(), snapshot);

    return { snapshot, recalculatedCount, impliedProfile: updatedImplied };
  });

  app.delete<{ Params: { id: string } }>('/api/profile/:id', async (request, reply) => {
    const id = Number(request.params.id);
    if (!Number.isInteger(id)) {
      return reply.code(400).send({ error: 'Invalid profile snapshot ID' });
    }
    try {
      const deleted = db.deleteProfileSnapshot(id);
      if (!deleted) return reply.code(404).send({ error: 'Profile snapshot not found' });
      return { deleted: true };
    } catch (err) {
      return reply
        .code(400)
        .send({ error: err instanceof Error ? err.message : 'Cannot delete profile snapshot' });
    }
  });

  app.post('/api/profile/recalculate', async () => {
    const recalculatedCount = recalculateAllWorkouts(db);
    return { recalculatedCount };
  });

  // ── Data Safeguard: Backups & Portable Exports ────────────────────────────
  const listLocalBackups = () => {
    if (!backupsDir) return [];
    try {
      return readdirSync(backupsDir)
        .filter((f) => f.endsWith('.db'))
        .map((filename) => {
          const st = statSync(join(backupsDir, filename));
          return {
            filename,
            sizeBytes: st.size,
            createdAt: st.mtime.toISOString(),
          };
        })
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    } catch {
      return [];
    }
  };

  app.get('/api/backup/info', async () => {
    let rawFitCount = 0;
    if (rawFitsDir) {
      try {
        rawFitCount = readdirSync(rawFitsDir).filter((f) => f.toLowerCase().endsWith('.fit')).length;
      } catch {
        rawFitCount = 0;
      }
    }
    return {
      dbPath,
      rawFitsDir,
      backupsDir,
      rawFitCount,
      counts: db.countWorkouts(),
      snapshots: listLocalBackups(),
    };
  });

  app.post('/api/backup/snapshot', async (_request, reply) => {
    if (!backupsDir) {
      return reply.code(400).send({ error: 'Local backup directory is disabled for in-memory DB.' });
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filename = `velolab-${stamp}.db`;
    const dest = join(backupsDir, filename);
    db.createConsistentBackup(dest);
    const st = statSync(dest);
    return {
      created: {
        filename,
        sizeBytes: st.size,
        createdAt: st.mtime.toISOString(),
      },
      snapshots: listLocalBackups(),
    };
  });

  app.get('/api/backup/sqlite', async (_request, reply) => {
    const dateStamp = new Date().toISOString().slice(0, 10);
    const tmpFile = join(tmpdir(), `velolab-backup-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
    try {
      db.createConsistentBackup(tmpFile);
      const buf = readFileSync(tmpFile);
      reply.header('Content-Type', 'application/x-sqlite3');
      reply.header('Content-Disposition', `attachment; filename="velolab-backup-${dateStamp}.db"`);
      return reply.send(buf);
    } finally {
      try {
        unlinkSync(tmpFile);
      } catch {
        // ignore cleanup error
      }
    }
  });

  app.get<{ Querystring: { includeDemo?: string } }>('/api/backup/export.csv', async (request, reply) => {
    const includeDemo = request.query.includeDemo === 'true';
    const all = db.listWorkouts({ includeCropped: false });
    const rows = includeDemo ? all : all.filter((w) => !w.isDemo);

    const esc = (v: unknown): string => {
      if (v === null || v === undefined) return '';
      const s = String(v);
      if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
      return s;
    };

    const headers = [
      'Date',
      'Title',
      'Type',
      'Route',
      'Duration_sec',
      'Distance_km',
      'Elevation_m',
      'Avg_Power_W',
      'NP_W',
      'Max_Power_W',
      'IF',
      'TSS',
      'VI',
      'Work_kJ',
      'W_per_kg',
      'eFTP_W',
      'Avg_HR_bpm',
      'Max_HR_bpm',
      'EF',
      'Decoupling_pct',
      'Avg_Cadence_rpm',
      'Avg_Speed_kph',
      'Avg_Draft_pct',
      'RPE',
      'Notes',
    ];

    const lines = [headers.join(',')];
    for (const w of rows) {
      lines.push(
        [
          w.startedAt,
          w.title,
          w.workoutType,
          w.routeName ?? '',
          Math.round(w.durationSec),
          (w.distanceM / 1000).toFixed(2),
          Math.round(w.elevationGainM),
          w.avgPower ?? '',
          w.normalizedPower ?? '',
          w.maxPower ?? '',
          w.intensityFactor ?? '',
          w.tss ?? '',
          w.variabilityIndex ?? '',
          w.workKj ?? '',
          w.wPerKg ?? '',
          w.eftpWatts ?? '',
          w.avgHr ?? '',
          w.maxHr ?? '',
          w.efficiencyFactor ?? '',
          w.aerobicDecouplingPct ?? '',
          w.avgCadence ?? '',
          w.avgSpeedMps != null ? (w.avgSpeedMps * 3.6).toFixed(1) : '',
          w.draftStats.avgDraftPct ?? '',
          w.rpe ?? '',
          w.notes ?? '',
        ]
          .map(esc)
          .join(',')
      );
    }

    const dateStamp = new Date().toISOString().slice(0, 10);
    reply.header('Content-Type', 'text/csv; charset=utf-8');
    reply.header('Content-Disposition', `attachment; filename="velolab-workouts-${dateStamp}.csv"`);
    return reply.send(lines.join('\n'));
  });

  app.get('/api/backup/export.json', async (_request, reply) => {
    const dateStamp = new Date().toISOString().slice(0, 10);
    const workouts = db.listWorkouts({ includeCropped: true }).map((w) => ({
      ...w,
      laps: db.getWorkoutLaps(w.id),
    }));
    const payload = {
      exportedAt: new Date().toISOString(),
      version: 1,
      profileSnapshots: db.listProfileSnapshots(),
      workouts,
    };
    reply.header('Content-Type', 'application/json; charset=utf-8');
    reply.header('Content-Disposition', `attachment; filename="velolab-export-${dateStamp}.json"`);
    return reply.send(JSON.stringify(payload, null, 2));
  });

  // ── Built Frontend Static Serving & SPA Fallback (for LAN / Production) ───
  if (options.webDistDir && existsSync(join(options.webDistDir, 'index.html'))) {
    const distRoot = resolve(options.webDistDir);
    const indexHtmlPath = join(distRoot, 'index.html');
    const MIME_TYPES: Record<string, string> = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'application/javascript; charset=utf-8',
      '.mjs': 'application/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.svg': 'image/svg+xml',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.ico': 'image/x-icon',
      '.woff2': 'font/woff2',
      '.woff': 'font/woff',
      '.map': 'application/json',
    };

    app.get('/*', async (request, reply) => {
      const rawPath = (request.url.split('?')[0] || '/').replace(/^\/+/, '');
      if (rawPath.startsWith('api/')) {
        return reply.code(404).send({ error: 'API route not found' });
      }
      const candidate = resolve(distRoot, rawPath || 'index.html');
      const isInsideDist = candidate === distRoot || candidate.startsWith(`${distRoot}/`);
      if (isInsideDist && existsSync(candidate) && statSync(candidate).isFile()) {
        const ext = extname(candidate).toLowerCase();
        reply.header('Content-Type', MIME_TYPES[ext] ?? 'application/octet-stream');
        if (rawPath.startsWith('assets/')) {
          reply.header('Cache-Control', 'public, max-age=31536000, immutable');
        } else {
          reply.header('Cache-Control', 'no-cache');
        }
        return reply.send(readFileSync(candidate));
      }

      reply.header('Content-Type', 'text/html; charset=utf-8');
      reply.header('Cache-Control', 'no-cache');
      return reply.send(readFileSync(indexHtmlPath));
    });
  }

  return { app, db };
}
