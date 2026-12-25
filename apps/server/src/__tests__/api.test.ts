import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Encoder, Profile } from '@garmin/fitsdk';
import type { FastifyInstance } from 'fastify';
import type { VeloDatabase } from '../db/database.js';
import { buildServer } from '../server.js';

function makeFitFile(startIso: string, durationSec: number, powerWatts: number): Buffer {
  const encoder = new Encoder();
  const emit = (mesgNum: number, data: Record<string, unknown>) => {
    encoder.onMesg(mesgNum, data as never);
  };
  const startDate = new Date(startIso);
  emit(Profile.MesgNum.FILE_ID, {
    type: 'activity',
    manufacturer: 'development',
    product: 1,
    timeCreated: startDate,
    serialNumber: 99,
  });

  for (let i = 0; i < durationSec; i++) {
    emit(Profile.MesgNum.RECORD, {
      timestamp: new Date(startDate.getTime() + i * 1000),
      power: powerWatts,
      heartRate: 155,
      cadence: 88,
      speed: 9.0,
      distance: i * 9.0,
      altitude: 100 + i * 0.1,
    });
  }

  emit(Profile.MesgNum.SESSION, {
    timestamp: new Date(startDate.getTime() + durationSec * 1000),
    startTime: startDate,
    totalElapsedTime: durationSec,
    totalTimerTime: durationSec,
    totalDistance: durationSec * 9.0,
    sport: 'cycling',
  });

  return Buffer.from(encoder.close());
}

function buildMultipart(files: Array<{ name: string; content: Buffer }>): {
  body: Buffer;
  contentType: string;
} {
  const boundary = '----VeloLabTestBoundary';
  const chunks: Buffer[] = [];
  for (const f of files) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="${f.name}"\r\nContent-Type: application/octet-stream\r\n\r\n`
      )
    );
    chunks.push(f.content);
    chunks.push(Buffer.from('\r\n'));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return {
    body: Buffer.concat(chunks),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

describe('VeloLab HTTP API', () => {
  let app: FastifyInstance;
  let db: VeloDatabase;

  beforeEach(async () => {
    const built = await buildServer({ dbPath: ':memory:', rawFitsDir: null });
    app = built.app;
    db = built.db;
  });

  afterEach(async () => {
    await app.close();
  });

  it('handles health, demo season seed, analytics overview, map, compare, and demo reset', async () => {
    const health0 = await app.inject({ method: 'GET', url: '/api/health' });
    expect(health0.statusCode).toBe(200);
    expect(health0.json().hasDemo).toBe(false);

    const seedRes = await app.inject({ method: 'POST', url: '/api/demo/seed' });
    expect(seedRes.statusCode).toBe(200);
    expect(seedRes.json().seeded).toBeGreaterThanOrEqual(25);

    const overviewRes = await app.inject({ method: 'GET', url: '/api/analytics/overview' });
    expect(overviewRes.statusCode).toBe(200);
    const overview = overviewRes.json();
    expect(overview.period.rideCount).toBeGreaterThanOrEqual(25);
    expect(overview.pmc.length).toBeGreaterThan(30);
    expect(overview.weeklyTrend.length).toBeGreaterThan(5);
    expect(overview.eftpSuggestions.length).toBeGreaterThanOrEqual(1);
    expect(overview.coaching.ridesAnalyzed).toBeGreaterThanOrEqual(25);
    expect(overview.coaching.insights.length).toBeGreaterThanOrEqual(1);

    const mapRes = await app.inject({ method: 'GET', url: '/api/analytics/map' });
    expect(mapRes.statusCode).toBe(200);
    expect(mapRes.json().routes.length).toBeGreaterThanOrEqual(25);
    expect(mapRes.json().routes[0].coordinates.length).toBeGreaterThan(10);

    const clearRes = await app.inject({ method: 'DELETE', url: '/api/demo' });
    expect(clearRes.statusCode).toBe(200);
    expect(clearRes.json().counts.demo).toBe(0);
  });

  it('imports .fit files via multipart, detects duplicates & cropped subsets, updates journal, and recalculates profile', async () => {
    const fullFit = makeFitFile('2026-11-01T10:00:00Z', 300, 250);
    const croppedFit = makeFitFile('2026-11-01T10:01:00Z', 120, 260);

    // 1) Import full ride
    const mp1 = buildMultipart([{ name: 'morning_climb.fit', content: fullFit }]);
    const import1 = await app.inject({
      method: 'POST',
      url: '/api/import',
      payload: mp1.body,
      headers: { 'content-type': mp1.contentType },
    });
    expect(import1.statusCode).toBe(200);
    const res1 = import1.json();
    expect(res1.importedCount).toBe(1);
    const workoutId = res1.results[0].workout.id;

    // 2) Re-import same file -> duplicate
    const importDup = await app.inject({
      method: 'POST',
      url: '/api/import',
      payload: mp1.body,
      headers: { 'content-type': mp1.contentType },
    });
    expect(importDup.json().duplicateCount).toBe(1);

    // 3) Import cropped Biketerra subset -> flagged as isCroppedSubset
    const mpCrop = buildMultipart([{ name: 'morning_climb_segment.fit', content: croppedFit }]);
    const importCrop = await app.inject({
      method: 'POST',
      url: '/api/import',
      payload: mpCrop.body,
      headers: { 'content-type': mpCrop.contentType },
    });
    expect(importCrop.json().importedCount).toBe(1);
    expect(importCrop.json().results[0].isCroppedSubset).toBe(true);
    expect(importCrop.json().results[0].parentWorkoutId).toBe(workoutId);

    // 4) Update journal
    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/workouts/${workoutId}`,
      payload: { title: 'Epic Threshold Test', rpe: 8, notes: 'Felt super strong' },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().workout.title).toBe('Epic Threshold Test');
    expect(patchRes.json().workout.rpe).toBe(8);

    // 5) Segment inspector
    const segRes = await app.inject({
      method: 'GET',
      url: `/api/workouts/${workoutId}/segment?startSec=60&endSec=180`,
    });
    expect(segRes.statusCode).toBe(200);
    expect(segRes.json().segment.avgPower).toBe(250);

    // 6) Profile update + recalculate
    const profRes = await app.inject({
      method: 'POST',
      url: '/api/profile',
      payload: {
        effectiveDate: '2026-10-01',
        ftpWatts: 300,
        weightKg: 70,
        maxHr: 190,
        restingHr: 50,
        lthr: 172,
        recalculate: true,
      },
    });
    expect(profRes.statusCode).toBe(200);
    expect(profRes.json().recalculatedCount).toBe(2);

    const detailAfter = await app.inject({ method: 'GET', url: `/api/workouts/${workoutId}` });
    expect(detailAfter.json().workout.ftpUsed).toBe(300);
    expect(detailAfter.json().workout.intensityFactor).toBeCloseTo(250 / 300, 2);
    expect(detailAfter.json().cpModel).toBeDefined();
    expect(detailAfter.json().cpMetrics.bikeScore).toBeGreaterThan(0);
    expect(detailAfter.json().rideReport).toBeDefined();
    expect(detailAfter.json().rideReport.strengths.length).toBeGreaterThan(0);
    expect(detailAfter.json().rideReport.improvements.length).toBeGreaterThan(0);

    const overviewRes = await app.inject({ method: 'GET', url: '/api/analytics/overview?range=all' });
    expect(overviewRes.statusCode).toBe(200);
    const ov = overviewRes.json();
    expect(ov.cpModel.cpWatts).toBeGreaterThan(0);
    expect(ov.recovery).toBeDefined();
    expect(typeof ov.recovery.hoursToZeroTsb).toBe('number');
    expect(ov.recovery.hoursToZeroTsb).toBeLessThanOrEqual(72);
    expect(ov.weeklyTrend.length).toBeGreaterThan(0);
    expect(typeof ov.weeklyTrend[0].z2Hours).toBe('number');

    const streamCheck = await app.inject({ method: 'GET', url: `/api/workouts/${workoutId}/streams` });
    expect(streamCheck.statusCode).toBe(200);
    expect(Array.isArray(streamCheck.json().wBalPct)).toBe(true);
    expect(streamCheck.json().wBalPct.length).toBe(streamCheck.json().streams.elapsedSec.length);
  });

  it('computes lower-than-default implied eFTP, re-classifies auto workoutType, preserves manual workoutType, and saves age/sex', async () => {
    // 25-minute ride at 140 W on untouched default 250 W FTP -> initially misclassified as recovery (IF ~0.56)
    const ride1Fit = makeFitFile('2026-11-10T10:00:00Z', 1500, 140);
    const ride2Fit = makeFitFile('2026-11-11T10:00:00Z', 1500, 138);

    const mp = buildMultipart([
      { name: 'ride1.fit', content: ride1Fit },
      { name: 'ride2.fit', content: ride2Fit },
    ]);
    const imp = await app.inject({
      method: 'POST',
      url: '/api/import',
      payload: mp.body,
      headers: { 'content-type': mp.contentType },
    });
    expect(imp.statusCode).toBe(200);
    const id1 = imp.json().results[0].workout.id;
    const id2 = imp.json().results[1].workout.id;

    expect(imp.json().results[0].workout.workoutType).toBe('recovery');

    // Manually override ride2 to 'tempo' so recalculation must preserve it
    await app.inject({
      method: 'PATCH',
      url: `/api/workouts/${id2}`,
      payload: { workoutType: 'tempo' },
    });

    // Check impliedProfile detects lower-than-default eFTP (~133 W from 20m * 0.95)
    const profBefore = await app.inject({ method: 'GET', url: '/api/profile' });
    expect(profBefore.statusCode).toBe(200);
    const implied = profBefore.json().impliedProfile;
    expect(implied.impliedFtpWatts).toBe(133);
    expect(implied.deltaWatts).toBe(133 - 250);
    expect(implied.shouldSuggestCalibration).toBe(true);

    // One-click apply implied eFTP + recalculate
    const applyRes = await app.inject({
      method: 'POST',
      url: '/api/profile/apply-implied',
      payload: { applyHr: true },
    });
    expect(applyRes.statusCode).toBe(200);
    expect(applyRes.json().snapshot.ftpWatts).toBe(133);
    expect(applyRes.json().recalculatedCount).toBe(2);

    // Ride 1 (auto) should now be re-classified out of 'recovery'
    const r1After = (await app.inject({ method: 'GET', url: `/api/workouts/${id1}` })).json().workout;
    expect(r1After.workoutType).not.toBe('recovery');
    expect(r1After.ftpUsed).toBe(133);

    // Ride 2 (manual) should retain 'tempo'
    const r2After = (await app.inject({ method: 'GET', url: `/api/workouts/${id2}` })).json().workout;
    expect(r2After.workoutType).toBe('tempo');
    expect(r2After.workoutTypeManual).toBe(true);

    // Save birthYear & sex on profile
    const saveProfileRes = await app.inject({
      method: 'POST',
      url: '/api/profile',
      payload: {
        effectiveDate: '2020-01-01',
        ftpWatts: 135,
        weightKg: 76,
        maxHr: 162,
        restingHr: 54,
        lthr: 148,
        birthYear: 1958,
        sex: 'male',
        recalculate: false,
      },
    });
    expect(saveProfileRes.statusCode).toBe(200);
    expect(saveProfileRes.json().snapshot.birthYear).toBe(1958);
    expect(saveProfileRes.json().snapshot.sex).toBe('male');

    // POST /api/workouts/:id/segment and GET /api/map/rides
    const segPost = await app.inject({
      method: 'POST',
      url: `/api/workouts/${id1}/segment`,
      payload: { startSec: 100, endSec: 400 },
    });
    expect(segPost.statusCode).toBe(200);
    expect(segPost.json().segment.avgPower).toBe(140);

    const mapAlias = await app.inject({ method: 'GET', url: '/api/map/rides' });
    expect(mapAlias.statusCode).toBe(200);
    expect(Array.isArray(mapAlias.json().routes)).toBe(true);

    // Backup & Export endpoints
    const sqliteRes = await app.inject({ method: 'GET', url: '/api/backup/sqlite' });
    expect(sqliteRes.statusCode).toBe(200);
    expect(sqliteRes.rawPayload.subarray(0, 15).toString('utf8')).toBe('SQLite format 3');

    const csvRes = await app.inject({ method: 'GET', url: '/api/backup/export.csv' });
    expect(csvRes.statusCode).toBe(200);
    expect(csvRes.body).toContain('Date,Title,Type');
    expect(csvRes.body).toContain('Ride1');

    const jsonRes = await app.inject({ method: 'GET', url: '/api/backup/export.json' });
    expect(jsonRes.statusCode).toBe(200);
    expect(jsonRes.json().workouts.length).toBe(2);
    expect(jsonRes.json().profileSnapshots.length).toBeGreaterThanOrEqual(1);

    // Manual Strength session + exercise log persistence + recalculate preserves 'strength'
    const manualRes = await app.inject({
      method: 'POST',
      url: '/api/workouts/manual',
      payload: {
        date: '2026-11-12',
        title: 'Leg Day',
        workoutType: 'strength',
        durationMin: 45,
        rpe: 7,
        strengthExercises: [
          { name: 'Goblet Squat', muscleGroup: 'legs', sets: 3, reps: 10, weightKg: 24 },
        ],
      },
    });
    expect(manualRes.statusCode).toBe(200);
    const gymId = manualRes.json().workout.id;
    expect(manualRes.json().workout.workoutType).toBe('strength');
    expect(manualRes.json().workout.strengthExercises.length).toBe(1);

    await app.inject({ method: 'POST', url: '/api/profile/recalculate' });
    const gymAfter = (await app.inject({ method: 'GET', url: `/api/workouts/${gymId}` })).json().workout;
    expect(gymAfter.workoutType).toBe('strength');
    expect(gymAfter.strengthExercises[0].name).toBe('Goblet Squat');

    // Intervals.icu config & Daily Wellness endpoints
    const saveInt = await app.inject({
      method: 'POST',
      url: '/api/integrations/intervals',
      payload: { athleteId: 'i99999', apiKey: 'secret-test-key' },
    });
    expect(saveInt.statusCode).toBe(200);
    expect(saveInt.json().athleteId).toBe('i99999');
    expect(saveInt.json().hasApiKey).toBe(true);
    // API key must never be leaked back in plaintext
    expect(JSON.stringify(saveInt.json())).not.toContain('secret-test-key');

    const wellRes = await app.inject({ method: 'GET', url: '/api/wellness' });
    expect(wellRes.statusCode).toBe(200);
    expect(Array.isArray(wellRes.json().entries)).toBe(true);
    expect(wellRes.json().baseline).toBeDefined();
  });

  it('Round 3 §D: serves full-range backfilled chart time series and persists server-side chart presets', async () => {
    // Seed demo rides so PMC, load7d, ef, decoupling, and backfilled resources all have history
    await app.inject({ method: 'POST', url: '/api/demo/seed' });

    const seriesRes = await app.inject({ method: 'GET', url: '/api/analytics/series?range=90' });
    expect(seriesRes.statusCode).toBe(200);
    const body = seriesRes.json();
    expect(body.dates).toHaveLength(90);
    expect(body.series.load7d.values).toHaveLength(90);
    expect(body.series.resources.values).toHaveLength(90);
    expect(body.series.nonActivitySteps.values).toHaveLength(90);
    // Resources must be retroactively backfilled across historical days, not blank before today
    const nonNullResources = body.series.resources.values.filter((v: number | null) => v != null);
    expect(nonNullResources.length).toBeGreaterThan(30);
    expect(body.overlays).toBeDefined();
    expect(Array.isArray(body.overlays.hardDays)).toBe(true);

    // Server-side presets: built-ins exist, custom preset saves and deletes cleanly
    const listBefore = await app.inject({ method: 'GET', url: '/api/chart/presets' });
    expect(listBefore.statusCode).toBe(200);
    expect(listBefore.json().presets.some((p: { name: string }) => p.name === 'Jeopardy watch')).toBe(true);

    const saveRes = await app.inject({
      method: 'POST',
      url: '/api/chart/presets',
      payload: {
        name: 'My Peripheral Watch',
        metrics: ['load7d', 'hrv', 'sleep'],
        range: '28',
        mode: 'normalized',
        rolling7d: false,
      },
    });
    expect(saveRes.statusCode).toBe(200);
    const createdId = saveRes.json().preset.id;
    expect(saveRes.json().presets.some((p: { id: string }) => p.id === createdId)).toBe(true);

    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/chart/presets/${createdId}`,
    });
    expect(delRes.statusCode).toBe(200);
    expect(delRes.json().presets.some((p: { id: string }) => p.id === createdId)).toBe(false);
  });

  it('Round 3 §E5–E7: logs accurate old→new anchor changes, persists 1-tap morning legs feel, and generates weekly narrative', async () => {
    // 1) Initial profile has LTHR 170; update to 152 with reason -> accurate old/new logged
    const p1 = await app.inject({
      method: 'POST',
      url: '/api/profile',
      payload: {
        effectiveDate: '2026-12-01',
        ftpWatts: 153,
        weightKg: 83.5,
        maxHr: 170,
        restingHr: 58,
        lthr: 152,
        lthrSource: 'tested',
        anchorChangeReason: 'Field threshold test',
      },
    });
    expect(p1.statusCode).toBe(200);

    // Update LTHR 152 -> 150 with a new reason -> oldValue must be '152 bpm', not copy-pasted
    const p2 = await app.inject({
      method: 'POST',
      url: '/api/profile',
      payload: {
        effectiveDate: '2026-12-10',
        ftpWatts: 153,
        weightKg: 83.5,
        maxHr: 170,
        restingHr: 58,
        lthr: 150,
        lthrSource: 'estimated',
        anchorChangeReason: 'Adjusted after steady rides',
      },
    });
    expect(p2.statusCode).toBe(200);

    const profRes = await app.inject({ method: 'GET', url: '/api/profile' });
    expect(profRes.statusCode).toBe(200);
    const lthrChange = profRes
      .json()
      .anchorChanges.find(
        (c: { field: string; newValue: string }) => c.field === 'LTHR' && c.newValue === '150 bpm'
      );
    expect(lthrChange).toBeDefined();
    expect(lthrChange.oldValue).toBe('152 bpm');
    expect(lthrChange.reason).toBe('Adjusted after steady rides');

    // 2) 1-tap morning legs feel persists to daily_wellness and appears in overview twoOfThree
    const feelRes = await app.inject({
      method: 'POST',
      url: '/api/wellness/feel',
      payload: { feel: 'heavy' },
    });
    expect(feelRes.statusCode).toBe(200);
    expect(feelRes.json().feel).toBe('heavy');

    await app.inject({ method: 'POST', url: '/api/demo/seed' });
    const ovRes = await app.inject({ method: 'GET', url: '/api/analytics/overview' });
    expect(ovRes.statusCode).toBe(200);
    const ov = ovRes.json();
    expect(ov.nextWorkout.twoOfThree.morningFeel).toBe('heavy');
    expect(ov.nextWorkout.twoOfThree.firedSignals).toContain('heavy legs (morning check-in)');
    expect(ov.coaching.weeklySummary.narrative).toContain('Next-week priority:');

    // 3) Round 4 Slice 1: Quick-Find search, local query log, and wellness provenance
    const searchRes = await app.inject({ method: 'GET', url: '/api/search?q=hrv' });
    expect(searchRes.statusCode).toBe(200);
    const searchJson = searchRes.json();
    expect(searchJson.items.some((i: { id: string }) => i.id === 'g_hrv')).toBe(true);

    const logRes = await app.inject({
      method: 'POST',
      url: '/api/search/log',
      payload: {
        query: 'hrv',
        selectedCategory: 'glossary',
        selectedTitle: 'Overnight HRV (rMSSD)',
        selectedPath: '/',
        resultCount: searchJson.total,
      },
    });
    expect(logRes.statusCode).toBe(200);
    expect(logRes.json().entry.query).toBe('hrv');

    const logsRes = await app.inject({ method: 'GET', url: '/api/search/logs' });
    expect(logsRes.statusCode).toBe(200);
    expect(logsRes.json().logs.length).toBeGreaterThanOrEqual(1);
    expect(logsRes.json().logs[0].selectedTitle).toBe('Overnight HRV (rMSSD)');

    // Seed a wellness row and verify sleep night-span + source provenance
    db.upsertDailyWellness([
      {
        date: '2026-12-11',
        sleepSecs: 26280,
        sleepScore: 76,
        sleepQuality: null,
        hrv: 41,
        hrvSdnn: null,
        restingHr: 50,
        weightKg: 83.5,
        steps: 6400,
        readiness: null,
        source: 'intervals',
      },
    ]);
    const wellRes = await app.inject({ method: 'GET', url: '/api/wellness' });
    expect(wellRes.statusCode).toBe(200);
    const wb = wellRes.json().baseline;
    expect(wb.latestSleepNightLabel).toBe('Dec 10 → 11');
    expect(wb.latestSleepSource).toBe('Intervals.icu');

    // 4) Round 4 Slice 2: Full metric glossary & tutorial searchable via Quick-Find
    const monoSearch = await app.inject({ method: 'GET', url: '/api/search?q=monotony' });
    expect(monoSearch.statusCode).toBe(200);
    const monoHit = monoSearch.json().items.find((i: { id: string }) => i.id === 'g_monotony');
    expect(monoHit).toBeDefined();
    expect(monoHit.path).toBe('/help#monotony');

    const tutSearch = await app.inject({ method: 'GET', url: '/api/search?q=tutorial' });
    expect(tutSearch.statusCode).toBe(200);
    expect(tutSearch.json().items.some((i: { path: string }) => i.path === '/help?tab=tutorial')).toBe(true);

    // 5) Round 4 Slice 3: Dec 11 CPAP Sleep Override (non-destructive) + 2-tap check-in + Soreness Window
    const cpapRes = await app.inject({
      method: 'POST',
      url: '/api/wellness/sleep-override',
      payload: {
        date: '2026-12-11',
        hours: 8,
        minutes: 19,
        source: 'cpap',
        reason: 'Split night — CPAP 8h19',
      },
    });
    expect(cpapRes.statusCode).toBe(200);
    const cpapJson = cpapRes.json();
    expect(cpapJson.wellness.sleepSecs).toBe(26280); // original watch value preserved!
    expect(cpapJson.wellness.sleepOverrideSecs).toBe(8 * 3600 + 19 * 60);
    expect(cpapJson.baseline.latestSleepIsOverride).toBe(true);
    expect(cpapJson.baseline.latestSleepOriginalHours).toBe(7.3);
    expect(cpapJson.baseline.latestSleepHours).toBeCloseTo(8.32, 1);
    expect(cpapJson.resources.sleepOverride.source).toBe('cpap');
    expect(cpapJson.resources.components.find((c: { key: string }) => c.key === 'sleep').score).toBe(100);

    // Verify 2-tap check-in ('leaden' + 'flat') persists and triggers feel-wins override
    const checkInRes = await app.inject({
      method: 'POST',
      url: '/api/wellness/feel',
      payload: { date: '2026-12-11', feel: 'leaden', overall: 'flat' },
    });
    expect(checkInRes.statusCode).toBe(200);
    expect(checkInRes.json().feel).toBe('leaden');
    expect(checkInRes.json().overall).toBe('flat');

    // 6) Round 4 Slice 4: Custom exercises library + honest bodyweight/unilateral math + sRPE load series
    const exRes = await app.inject({
      method: 'POST',
      url: '/api/exercises',
      payload: {
        name: 'Single-Leg Step-Up',
        muscleGroup: 'legs',
        equipment: 'dumbbell',
        isBodyweight: true,
        isUnilateral: true,
      },
    });
    expect(exRes.statusCode).toBe(200);
    expect(exRes.json().exercise.name).toBe('Single-Leg Step-Up');
    expect(exRes.json().exercise.isBodyweight).toBe(true);
    expect(exRes.json().exercise.isUnilateral).toBe(true);

    // Searchable via Quick-Find immediately
    const exSearch = await app.inject({ method: 'GET', url: '/api/search?q=Step-Up' });
    expect(exSearch.statusCode).toBe(200);
    expect(exSearch.json().items.some((i: { title: string }) => i.title === 'Single-Leg Step-Up')).toBe(true);

    // Manual strength session with RPE=7, 45 min -> srpeLoad = 315 AU in /api/analytics/series
    const strRes = await app.inject({
      method: 'POST',
      url: '/api/workouts/manual',
      payload: {
        date: '2026-12-11',
        title: 'Honest Legs',
        workoutType: 'strength',
        durationMin: 45,
        rpe: 7,
        strengthExercises: [
          {
            name: 'Single-Leg Step-Up',
            muscleGroup: 'legs',
            sets: 3,
            reps: 10,
            weightKg: 10,
            isBodyweight: true,
            bodyweightKg: 83.5,
            isUnilateral: true,
            equipment: 'dumbbell',
          },
        ],
      },
    });
    expect(strRes.statusCode).toBe(200);

    const seriesRes = await app.inject({ method: 'GET', url: '/api/analytics/series?range=28' });
    expect(seriesRes.statusCode).toBe(200);
    const seriesJson = seriesRes.json();
    expect(seriesJson.series.srpeLoad).toBeDefined();
    const dec11Idx = seriesJson.dates.indexOf('2026-12-11');
    expect(dec11Idx).toBeGreaterThanOrEqual(0);
    expect(seriesJson.series.srpeLoad.values[dec11Idx]).toBeGreaterThanOrEqual(315);

    // 7) Round 4 Slice 6: Unified weekly weigh-in updates daily_wellness + active profile weight + goals
    const todayIso = new Date().toISOString().slice(0, 10);
    const wtRes = await app.inject({
      method: 'POST',
      url: '/api/wellness/weight',
      payload: { date: todayIso, weightKg: 82.8, targetWeightKg: 77.1 },
    });
    expect(wtRes.statusCode).toBe(200);
    expect(wtRes.json().wellness.weightKg).toBe(82.8);
    expect(wtRes.json().targetWeightKg).toBe(77.1);
    const ovAfterWt = (await app.inject({ method: 'GET', url: '/api/analytics/overview' })).json();
    expect(ovAfterWt.goals.currentWeightKg).toBe(82.8);
    expect(ovAfterWt.goals.targetWeightKg).toBe(77.1);
    expect(ovAfterWt.goals.weighInDue).toBe(false);
  });

  it('Feature 1 acceptance test: apply 30 TSS / 62 min load correction, verify PMC/acute load update, remove correction to restore exact original values', async () => {
    // Create a strength workout with recorded 8 TSS / 42 min (no exercises so recorded 8 TSS is baseline)
    const manualRes = await app.inject({
      method: 'POST',
      url: '/api/workouts/manual',
      payload: {
        date: '2026-12-17',
        title: 'Leg Day',
        workoutType: 'strength',
        durationMin: 42,
        avgHr: 90,
        rpe: 8,
      },
    });
    expect(manualRes.statusCode).toBe(200);
    const created = manualRes.json().workout;
    const origTss = created.tss;
    const origDurationSec = created.durationSec;

    // Baseline overview before correction
    const baseOv = (
      await app.inject({
        method: 'GET',
        url: '/api/analytics/overview?startDate=2026-12-14&endDate=2026-12-20',
      })
    ).json();
    const baseDec17Pmc = baseOv.pmc.find((p: { date: string }) => p.date === '2026-12-17');
    const baseDec20Pmc = baseOv.pmc.find((p: { date: string }) => p.date === '2026-12-20');

    // Apply 30 TSS / 62 min load correction
    const reason = 'HR missing first 20 min — deadlifts/squats not recorded';
    const overrideRes = await app.inject({
      method: 'PUT',
      url: `/api/workouts/${created.id}/load-override`,
      payload: {
        loadOverrideTss: 30,
        loadOverrideDurationSec: 62 * 60,
        loadOverrideSource: 'session_rpe',
        loadOverrideReason: reason,
      },
    });
    expect(overrideRes.statusCode).toBe(200);
    const overridden = overrideRes.json().workout;
    // Original recorded values MUST be preserved untouched
    expect(overridden.tss).toBe(origTss);
    expect(overridden.durationSec).toBe(origDurationSec);
    expect(overridden.loadOverrideTss).toBe(30);
    expect(overridden.loadOverrideDurationSec).toBe(3720);
    expect(overridden.loadOverrideReason).toBe(reason);
    expect(overridden.loadOverrideAt).toBeTruthy();

    // Overview / PMC / weekly trend update from the corrected load
    const corrOv = (
      await app.inject({
        method: 'GET',
        url: '/api/analytics/overview?startDate=2026-12-14&endDate=2026-12-20',
      })
    ).json();
    const corrDec17Pmc = corrOv.pmc.find((p: { date: string }) => p.date === '2026-12-17');
    const corrDec20Pmc = corrOv.pmc.find((p: { date: string }) => p.date === '2026-12-20');
    expect(corrDec17Pmc.tss).toBe(30);
    expect(corrDec20Pmc.atl).not.toBe(baseDec20Pmc.atl);

    // Check workout detail returns loadSuggestion
    const detailRes = await app.inject({
      method: 'GET',
      url: `/api/workouts/${created.id}?units=imperial`,
    });
    expect(detailRes.statusCode).toBe(200);
    expect(detailRes.json().loadSuggestion).toBeTruthy();

    // Remove correction -> original numbers restored exactly
    const clearRes = await app.inject({
      method: 'DELETE',
      url: `/api/workouts/${created.id}/load-override`,
    });
    expect(clearRes.statusCode).toBe(200);
    const cleared = clearRes.json().workout;
    expect(cleared.loadOverrideTss).toBeNull();
    expect(cleared.loadOverrideDurationSec).toBeNull();
    expect(cleared.loadOverrideReason).toBeNull();
    expect(cleared.tss).toBe(origTss);

    const restoredOv = (
      await app.inject({
        method: 'GET',
        url: '/api/analytics/overview?startDate=2026-12-14&endDate=2026-12-20',
      })
    ).json();
    const restoredDec17Pmc = restoredOv.pmc.find((p: { date: string }) => p.date === '2026-12-17');
    const restoredDec20Pmc = restoredOv.pmc.find((p: { date: string }) => p.date === '2026-12-20');
    expect(restoredDec17Pmc.tss).toBe(baseDec17Pmc.tss);
    expect(restoredDec20Pmc.atl).toBe(baseDec20Pmc.atl);

    // Check expanded morning check-in ('leaden' + 'rough')
    const feelRes = await app.inject({
      method: 'POST',
      url: '/api/wellness/feel',
      payload: { date: '2026-12-20', feel: 'leaden', overallFeel: 'rough' },
    });
    expect(feelRes.statusCode).toBe(200);
    expect(feelRes.json().feel).toBe('leaden');
    expect(feelRes.json().overallFeel).toBe('rough');
  });

  it('supports Weight & Fuel endpoints: settings, 5-second check-in, and Cronometer CSV import', async () => {
    const initRes = await app.inject({ method: 'GET', url: '/api/weight-fuel' });
    expect(initRes.statusCode).toBe(200);
    const initBody = initRes.json();
    expect(initBody.phase).toBe('lose');
    expect(initBody.metabolism.dailyProteinTargetG).toBeGreaterThan(100);

    // Update phase & checkpoint
    const setRes = await app.inject({
      method: 'POST',
      url: '/api/weight-fuel/settings',
      payload: {
        phase: 'maintain',
        checkpointWeightKg: 81.6,
        targetWeightKg: 77.1,
        heightCm: 177.8,
      },
    });
    expect(setRes.statusCode).toBe(200);
    expect(setRes.json().summary.phase).toBe('maintain');
    expect(setRes.json().summary.checkpointWeightKg).toBe(81.6);

    // Update target weekly pace slider (-1.0 lb/wk = -0.454 kg/wk -> -500 kcal/day)
    const paceRes = await app.inject({
      method: 'POST',
      url: '/api/weight-fuel/settings',
      payload: { targetRateKgPerWeek: -0.4536 },
    });
    expect(paceRes.statusCode).toBe(200);
    expect(paceRes.json().summary.phase).toBe('lose');
    expect(paceRes.json().summary.dailyCalorieDeltaKcal).toBe(-500);

    // Save 5-second check-in
    const checkinRes = await app.inject({
      method: 'POST',
      url: '/api/weight-fuel/checkin',
      payload: {
        date: '2026-12-24',
        weightKg: 84.5,
        waistCm: 88.0,
        kcalConsumed: 2050,
        proteinG: 125,
        calorieStance: 'deficit',
        proteinHit: 'hit',
      },
    });
    expect(checkinRes.statusCode).toBe(200);
    const ci = checkinRes.json();
    expect(ci.wellness.kcalConsumed).toBe(2050);
    expect(ci.wellness.proteinG).toBe(125);
    expect(ci.wellness.waistCm).toBe(88);

    // Import Cronometer CSV
    const csvText = [
      'Date,Energy (kcal),Protein (g),Carbs (g),Fat (g),Fiber (g),Sodium (mg),Potassium (mg),Magnesium (mg),Completed',
      '2026-12-22,1980,124,200,65,30,2200,3700,400,true',
      '2026-12-23,2110,130,215,68,32,2400,3900,410,true',
    ].join('\n');
    const csvRes = await app.inject({
      method: 'POST',
      url: '/api/weight-fuel/import-csv',
      payload: { csvText },
    });
    expect(csvRes.statusCode).toBe(200);
    const csvBody = csvRes.json();
    expect(csvBody.source).toBe('cronometer');
    expect(csvBody.importedCount).toBe(2);
    expect(csvBody.summary.metabolism.loggedIntakeDays21d).toBeGreaterThanOrEqual(2);
  });

  it('ingests Android Health Connect Webhook payloads idempotently without double-counting meals', async () => {
    const cfgRes = await app.inject({
      method: 'GET',
      url: '/api/webhooks/health-connect/config',
    });
    expect(cfgRes.statusCode).toBe(200);
    const { token } = cfgRes.json();
    expect(typeof token).toBe('string');
    expect(token.length).toBeGreaterThanOrEqual(16);

    // Rejects missing/bad token
    const unauth = await app.inject({
      method: 'POST',
      url: '/api/webhooks/health-connect',
      payload: { nutrition: [] },
    });
    expect(unauth.statusCode).toBe(401);

    // First sync: Breakfast + Lunch on 2026-12-24 (sodium/potassium/magnesium in grams)
    const payload = {
      timestamp: '2026-12-24T19:00:00Z',
      nutrition: [
        {
          start_time: '2026-12-24T13:30:00Z',
          energy_kcal: 520,
          protein_g: 38.5,
          total_carbohydrate_g: 48,
          total_fat_g: 16,
          dietary_fiber_g: 8,
          sodium_g: 0.65,
          potassium_g: 0.9,
          magnesium_g: 0.12,
          name: 'Breakfast',
          metadata: { id: 'hc-meal-1', data_origin: 'com.cronometer.android.gold' },
        },
        {
          start_time: '2026-12-24T18:00:00Z',
          energy_kcal: 680,
          protein_g: 46.5,
          total_carbohydrate_g: 62,
          total_fat_g: 22,
          dietary_fiber_g: 10,
          sodium_g: 0.85,
          potassium_g: 1.1,
          magnesium_g: 0.15,
          name: 'Lunch',
          metadata: { id: 'hc-meal-2', data_origin: 'com.cronometer.android.gold' },
        },
      ],
    };

    const first = await app.inject({
      method: 'POST',
      url: '/api/webhooks/health-connect',
      headers: { 'x-webhook-token': token },
      payload,
    });
    expect(first.statusCode).toBe(200);
    expect(first.json().nutritionRecordsProcessed).toBe(2);
    expect(first.json().datesUpdated).toEqual(['2026-12-24']);

    // Re-send exact same payload -> MUST NOT double count
    const second = await app.inject({
      method: 'POST',
      url: '/api/webhooks/health-connect',
      headers: { 'x-webhook-token': token },
      payload,
    });
    expect(second.statusCode).toBe(200);

    const wfRes = await app.inject({ method: 'GET', url: '/api/weight-fuel' });
    const dec24 = wfRes
      .json()
      .series.find((p: { date: string }) => p.date === '2026-12-24');
    expect(dec24.kcalConsumed).toBe(1200);
    expect(dec24.proteinG).toBe(85);
    expect(dec24.nutritionSource).toBe('health_connect');

    // Verify mineral conversion (0.65g + 0.85g = 1500 mg sodium)
    const wellRes = await app.inject({
      method: 'GET',
      url: '/api/wellness?startDate=2026-12-24&endDate=2026-12-24',
    });
    const entry = wellRes.json().entries[0];
    expect(entry.sodiumMg).toBe(1500);
    expect(entry.potassiumMg).toBe(2000);
    expect(entry.magnesiumMg).toBe(270);

    // Also supports nested snake_case Health Connect objects ({ in_kilocalories, in_grams })
    const nestedRes = await app.inject({
      method: 'POST',
      url: '/api/webhooks/health-connect',
      headers: { 'x-webhook-token': token },
      payload: {
        timestamp: '2026-12-23T19:00:00Z',
        nutrition: [
          {
            id: 'hc-nested-1',
            start_time: '2026-12-23T17:00:00Z',
            energy: { in_kilocalories: 610 },
            protein: { in_grams: 44.5 },
            total_carbohydrate: { in_grams: 55 },
            total_fat: { in_grams: 18 },
            dietary_fiber: { in_grams: 9 },
            saturated_fat: { in_grams: 2.5 },
            monounsaturated_fat: { in_grams: 9.0 },
            polyunsaturated_fat: { in_grams: 5.5 },
            trans_fat: { in_grams: 0 },
            cholesterol: { in_grams: 0.045 },
            sodium: { in_grams: 0.72 },
            name: 'Dinner',
          },
        ],
      },
    });
    expect(nestedRes.statusCode).toBe(200);
    expect(nestedRes.json().nutritionRecordsProcessed).toBe(1);
    const dec23Res = await app.inject({
      method: 'GET',
      url: '/api/wellness?startDate=2026-12-23&endDate=2026-12-23',
    });
    expect(dec23Res.json().entries[0].kcalConsumed).toBe(610);
    expect(dec23Res.json().entries[0].proteinG).toBe(44.5);
    expect(dec23Res.json().entries[0].saturatedFatG).toBe(2.5);
    expect(dec23Res.json().entries[0].monounsaturatedFatG).toBe(9);
    expect(dec23Res.json().entries[0].polyunsaturatedFatG).toBe(5.5);
    expect(dec23Res.json().entries[0].cholesterolMg).toBe(45);
    expect(dec23Res.json().entries[0].sodiumMg).toBe(720);

    // Cronometer untimed entries use exact UTC midnight (T00:00:00Z) -> must stay on 2026-12-24, NOT shift to Dec 23
    const midnightRes = await app.inject({
      method: 'POST',
      url: '/api/webhooks/health-connect',
      headers: { 'x-webhook-token': token },
      payload: {
        nutrition: [
          {
            id: 'hc-crono-midnight-1',
            start_time: '2026-12-24T00:00:00Z',
            energy_kcal: 310,
            protein_g: 22,
            name: 'Oatmeal',
          },
        ],
      },
    });
    expect(midnightRes.statusCode).toBe(200);
    expect(midnightRes.json().datesUpdated).toEqual(['2026-12-24']);
  });
});
