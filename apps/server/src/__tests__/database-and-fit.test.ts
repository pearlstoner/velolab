import { describe, expect, it } from 'vitest';
import { Encoder, Profile } from '@garmin/fitsdk';
import { VeloDatabase } from '../db/database.js';
import { createEmptyStreams, decodeStreams, encodeStreams } from '../db/streams.js';
import { buildWorkoutFromParsedFit, parseFitBuffer } from '../fit/parser.js';
import { seedDemoSeason } from '../demo/generator.js';

const DEG_TO_SEMICIRCLES = 2 ** 31 / 180;

function createSyntheticBiketerraFit(): Uint8Array {
  const devDataIdMesg = {
    developerDataIndex: 0,
    applicationId: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
    applicationVersion: 100,
  };

  const draftFieldDesc = {
    developerDataIndex: 0,
    fieldDefinitionNumber: 0,
    fitBaseTypeId: 2, // uint8
    fieldName: 'draft_percent',
    units: '%',
    nativeMesgNum: Profile.MesgNum.RECORD,
  };

  const power2FieldDesc = {
    developerDataIndex: 0,
    fieldDefinitionNumber: 1,
    fitBaseTypeId: 132, // uint16
    fieldName: 'power2',
    units: 'watts',
    nativeMesgNum: Profile.MesgNum.RECORD,
  };

  const encoder = new Encoder();
  const emit = (mesgNum: number, data: Record<string, unknown>) => {
    encoder.onMesg(mesgNum, data as never);
  };
  encoder.addDeveloperField(0, devDataIdMesg, draftFieldDesc);
  encoder.addDeveloperField(1, devDataIdMesg, power2FieldDesc);

  const startDate = new Date('2026-10-15T14:00:00Z');

  emit(Profile.MesgNum.FILE_ID, {
    type: 'activity',
    manufacturer: 'development',
    product: 1,
    timeCreated: startDate,
    serialNumber: 12345,
  });

  emit(Profile.MesgNum.DEVELOPER_DATA_ID, devDataIdMesg);
  emit(Profile.MesgNum.FIELD_DESCRIPTION, draftFieldDesc);
  emit(Profile.MesgNum.FIELD_DESCRIPTION, power2FieldDesc);

  const totalSec = 180; // 3 minutes of 1Hz data
  for (let i = 0; i < totalSec; i++) {
    const ts = new Date(startDate.getTime() + i * 1000);
    const latDeg = 45.0554 + i * 0.0001;
    const lngDeg = 6.0308 + i * 0.00008;
    emit(Profile.MesgNum.RECORD, {
      timestamp: ts,
      positionLat: Math.round(latDeg * DEG_TO_SEMICIRCLES),
      positionLong: Math.round(lngDeg * DEG_TO_SEMICIRCLES),
      altitude: 750 + i * 0.4,
      distance: i * 8.5,
      speed: 8.5,
      power: 240 + (i % 20),
      heartRate: 152 + Math.floor(i / 30),
      cadence: 87,
      developerFields: {
        0: i < 90 ? 24 : 4, // draft_percent
        1: 237 + (i % 20), // power2
      },
    });
  }

  emit(Profile.MesgNum.LAP, {
    timestamp: new Date(startDate.getTime() + totalSec * 1000),
    startTime: startDate,
    totalElapsedTime: totalSec,
    totalTimerTime: totalSec,
    totalDistance: totalSec * 8.5,
    avgPower: 249,
    maxPower: 259,
    avgHeartRate: 154,
    maxHeartRate: 158,
    avgCadence: 87,
  });

  emit(Profile.MesgNum.SESSION, {
    timestamp: new Date(startDate.getTime() + totalSec * 1000),
    startTime: startDate,
    totalElapsedTime: totalSec,
    totalTimerTime: totalSec,
    totalDistance: totalSec * 8.5,
    sport: 'cycling',
    subSport: 'virtualActivity',
    totalCalories: 46,
  });

  emit(Profile.MesgNum.ACTIVITY, {
    timestamp: new Date(startDate.getTime() + totalSec * 1000),
    numSessions: 1,
    totalTimerTime: totalSec,
  });

  return encoder.close();
}

describe('Stream binary codec', () => {
  it('round-trips 1Hz streams with sub-meter GPS precision and null preservation', () => {
    const s = createEmptyStreams(5);
    s.elapsedSec = [0, 1, 2, 3, 4];
    s.power = [200, 215, null, 240, 260];
    s.hr = [140, 142, 143, 145, null];
    s.lat = [45.055412, 45.055512, null, 45.055712, 45.055812];
    s.lng = [6.030811, 6.030911, null, 6.031111, 6.031211];
    s.draftPct = [18.5, 22.0, 25.5, 0, null];

    const blob = encodeStreams(s);
    const decoded = decodeStreams(blob);

    expect(decoded.elapsedSec).toEqual([0, 1, 2, 3, 4]);
    expect(decoded.power).toEqual([200, 215, null, 240, 260]);
    expect(decoded.hr).toEqual([140, 142, 143, 145, null]);
    expect(decoded.lat[0]).toBeCloseTo(45.055412, 6);
    expect(decoded.lat[2]).toBeNull();
    expect(decoded.lng[4]).toBeCloseTo(6.031211, 6);
    expect(decoded.draftPct[0]).toBeCloseTo(18.5, 2);
    expect(decoded.coreTempC.every((v) => v === null)).toBe(true);
  });
});

describe('FIT parser & Biketerra developer fields', () => {
  it('parses a binary Biketerra FIT file including GPS, laps, draft_percent, and power2', () => {
    const fitBytes = createSyntheticBiketerraFit();
    const parsed = parseFitBuffer(fitBytes, 'biketerra_alpe_dhuez.fit');

    expect(parsed.streams.elapsedSec).toHaveLength(180);
    expect(parsed.streams.power[0]).toBe(240);
    expect(parsed.streams.lat[0]).toBeCloseTo(45.0554, 4);
    expect(parsed.streams.lng[0]).toBeCloseTo(6.0308, 4);
    expect(parsed.streams.draftPct[0]).toBe(24);
    expect(parsed.streams.draftPct[120]).toBe(4);
    expect(parsed.streams.power2[0]).toBe(237);
    expect(parsed.laps).toHaveLength(1);
    expect(parsed.detectedDeveloperFields).toContain('draft_percent');
    expect(parsed.detectedDeveloperFields).toContain('power2');

    const db = new VeloDatabase(':memory:');
    try {
      const profile = db.getProfileForDate(parsed.startedAt);
      const input = buildWorkoutFromParsedFit(parsed, profile, {
        sourceFilename: 'biketerra_alpe_dhuez.fit',
      });
      const saved = db.insertWorkout(input, parsed.streams, parsed.laps);

      expect(saved.hasGps).toBe(true);
      expect(saved.hasPower2).toBe(true);
      expect(saved.draftStats.hasDraft).toBe(true);
      expect(saved.draftStats.avgDraftPct).toBeCloseTo(14, 0);
      expect(saved.avgPower).toBeCloseTo(249.5, 0);

      // Overlap detection for Biketerra cropped exports
      const overlaps = db.findOverlappingWorkouts(
        '2026-10-15T14:00:30Z',
        '2026-10-15T14:02:00Z'
      );
      expect(overlaps).toHaveLength(1);
      expect(overlaps[0].id).toBe(saved.id);
    } finally {
      db.close();
    }
  });
});

describe('Database & Demo Season Generator', () => {
  it('resolves dated profile snapshots accurately', () => {
    const db = new VeloDatabase(':memory:');
    try {
      db.createProfileSnapshot({
        effectiveDate: '2026-01-01',
        ftpWatts: 240,
        weightKg: 78,
        maxHr: 190,
        restingHr: 55,
        lthr: 168,
      });
      db.createProfileSnapshot({
        effectiveDate: '2026-06-01',
        ftpWatts: 270,
        weightKg: 74,
        maxHr: 190,
        restingHr: 52,
        lthr: 172,
      });

      expect(db.getProfileForDate('2026-03-15').ftpWatts).toBe(240);
      expect(db.getProfileForDate('2026-06-01').ftpWatts).toBe(270);
      expect(db.getProfileForDate('2026-08-20').ftpWatts).toBe(270);
    } finally {
      db.close();
    }
  });

  it('seeds a realistic 60-day Biketerra demo season cleanly and idempotently', () => {
    const db = new VeloDatabase(':memory:');
    try {
      const rides = seedDemoSeason(db, new Date('2026-12-05T12:00:00Z'));
      expect(rides.length).toBeGreaterThanOrEqual(25);

      const withGps = rides.filter((r) => r.hasGps);
      expect(withGps.length).toBe(rides.length);

      const withDraft = rides.filter((r) => r.draftStats.hasDraft && (r.draftStats.avgDraftPct ?? 0) > 5);
      expect(withDraft.length).toBeGreaterThanOrEqual(8);

      // Breakthrough Alpe d'Huez ride should yield eFTP > 255 W
      const breakthrough = rides.find((r) => r.title.includes('Breakthrough'));
      expect(breakthrough?.eftpWatts).toBeGreaterThan(255);

      // Re-seeding replaces demo rides cleanly
      const reseeded = seedDemoSeason(db, new Date('2026-12-05T12:00:00Z'));
      expect(db.countWorkouts().demo).toBe(reseeded.length);
    } finally {
      db.close();
    }
  });
});
