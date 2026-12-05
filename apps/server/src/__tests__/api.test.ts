import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Encoder, Profile } from '@garmin/fitsdk';
import type { FastifyInstance } from 'fastify';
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

  beforeEach(async () => {
    const built = await buildServer({ dbPath: ':memory:', rawFitsDir: null });
    app = built.app;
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
  });
});
