import { createHash } from 'node:crypto';
import { Decoder, Stream } from '@garmin/fitsdk';
import type {
  ProfileSnapshot,
  WorkoutLap,
  WorkoutStreams,
  WorkoutType,
} from '@velolab/shared';
import { computeWorkoutAnalytics } from '../analytics/metrics.js';
import type { NewWorkoutInput } from '../db/database.js';

const SEMICIRCLES_TO_DEGREES = 180 / 2 ** 31;

export interface ParsedFitFile {
  fileHash: string;
  startedAt: string;
  endedAt: string;
  defaultTitle: string;
  routeName: string | null;
  detectedSport: 'cycling' | 'strength' | 'hike';
  calories: number | null;
  streams: WorkoutStreams;
  laps: WorkoutLap[];
  detectedDeveloperFields: string[];
}

function toNumber(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  return null;
}

function toTimestampMs(v: unknown): number | null {
  if (v instanceof Date && Number.isFinite(v.getTime())) return v.getTime();
  if (typeof v === 'number' && Number.isFinite(v)) {
    // FIT epoch is 1989-12-31T00:00:00Z (631065600 seconds after Unix epoch)
    if (v < 2_000_000_000) return (v + 631065600) * 1000;
    return v;
  }
  return null;
}

function parseLeftRightBalance(raw: unknown): number | null {
  const n = toNumber(raw);
  if (n === null) return null;
  // FIT left_right_balance encodes right-side flag in bit 7 (0x80) and % in bits 0..6
  if (n > 100 && n <= 255) {
    const pct = n & 0x7f;
    return pct >= 0 && pct <= 100 ? pct : null;
  }
  return n >= 0 && n <= 100 ? n : null;
}

function classifyDeveloperField(
  name: string
): 'draft' | 'power2' | 'coreTemp' | 'lrBalance' | null {
  const norm = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (norm.includes('draft')) return 'draft';
  if (norm === 'power2' || norm.includes('secondarypower') || norm.includes('dualpower')) {
    return 'power2';
  }
  if (norm.includes('coretemp') || norm === 'corebodytemperature') return 'coreTemp';
  if (norm.includes('lrbalance') || norm.includes('leftrightbalance')) return 'lrBalance';
  return null;
}

function deriveTitleFromFilename(filename: string | null, startedAt: string): string {
  if (filename) {
    const base = filename
      .replace(/\.fit$/i, '')
      .replace(/[_-]+/g, ' ')
      .trim();
    if (base.length > 0 && !/^\d{6,}$/.test(base)) {
      return base.charAt(0).toUpperCase() + base.slice(1);
    }
  }
  const hour = new Date(startedAt).getUTCHours();
  const timeOfDay =
    hour < 11 ? 'Morning' : hour < 15 ? 'Midday' : hour < 19 ? 'Afternoon' : 'Evening';
  return `${timeOfDay} Virtual Ride`;
}

export function inferWorkoutType(
  intensityFactor: number | null,
  variabilityIndex: number | null,
  elevationGainM: number,
  distanceM: number,
  avgDraftPct: number | null
): WorkoutType {
  const climbRatio = distanceM > 0 ? elevationGainM / distanceM : 0;
  if (climbRatio >= 0.025 && elevationGainM >= 400) return 'climbing';
  if (intensityFactor !== null) {
    if (intensityFactor < 0.62) return 'recovery';
    if (intensityFactor >= 0.92 && (variabilityIndex ?? 1) >= 1.08) return 'race';
    if (avgDraftPct !== null && avgDraftPct >= 20 && intensityFactor >= 0.85) return 'race';
    if (intensityFactor >= 1.02) return 'vo2max';
    if (intensityFactor >= 0.92) return 'threshold';
    if (intensityFactor >= 0.84) return 'sweet_spot';
    if (intensityFactor >= 0.76) return 'tempo';
  }
  return 'endurance';
}

/**
 * Parses a binary .fit buffer using the official @garmin/fitsdk Decoder,
 * extracting standard 1Hz telemetry plus Biketerra developer fields
 * (draft %, secondary power2, L/R balance, CORE body temperature).
 */
export function parseFitBuffer(
  buffer: Buffer | Uint8Array,
  sourceFilename: string | null = null
): ParsedFitFile {
  const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const fileHash = createHash('sha256').update(bytes).digest('hex');

  const stream = Stream.fromBuffer(bytes);
  if (!Decoder.isFIT(stream)) {
    throw new Error('File is not a valid Garmin FIT binary file.');
  }

  const decoder = new Decoder(stream);
  const devFieldKindByKey = new Map<string | number, 'draft' | 'power2' | 'coreTemp' | 'lrBalance'>();
  const detectedDeveloperFields = new Set<string>();

  const { messages, errors } = decoder.read({
    expandSubFields: true,
    expandComponents: true,
    applyScaleAndOffset: true,
    convertTypesToStrings: true,
    convertDateTimesToDates: true,
    fieldDescriptionListener: (key, _devIdMesg, fieldDesc) => {
      const rawName = Array.isArray(fieldDesc.fieldName)
        ? fieldDesc.fieldName[0]
        : fieldDesc.fieldName;
      if (typeof rawName === 'string' && rawName.trim().length > 0) {
        detectedDeveloperFields.add(rawName.trim());
        const kind = classifyDeveloperField(rawName);
        if (kind) {
          devFieldKindByKey.set(key, kind);
          devFieldKindByKey.set(String(key), kind);
          devFieldKindByKey.set(rawName, kind);
        }
      }
    },
  });

  if (errors.length > 0 && (!messages.recordMesgs || messages.recordMesgs.length === 0)) {
    throw new Error(`FIT decoding failed: ${errors[0].message}`);
  }

  // Also inspect fieldDescriptionMesgs in case listener keys differed
  const fieldDescs = (messages.fieldDescriptionMesgs ?? []) as Array<Record<string, unknown>>;
  for (const fd of fieldDescs) {
    const rawName = Array.isArray(fd.fieldName) ? fd.fieldName[0] : fd.fieldName;
    if (typeof rawName === 'string') {
      detectedDeveloperFields.add(rawName.trim());
      const kind = classifyDeveloperField(rawName);
      if (kind) {
        devFieldKindByKey.set(rawName, kind);
        if (fd.fieldDefinitionNumber !== undefined) {
          devFieldKindByKey.set(String(fd.fieldDefinitionNumber), kind);
        }
      }
    }
  }

  const records = (messages.recordMesgs ?? []) as Array<Record<string, unknown>>;
  if (records.length === 0) {
    throw new Error('FIT file contains no telemetry record messages.');
  }

  const sessions = (messages.sessionMesgs ?? []) as Array<Record<string, unknown>>;
  const session = sessions[0] ?? {};

  // Determine start timestamp
  let startMs = toTimestampMs(session.startTime);
  for (const rec of records) {
    const t = toTimestampMs(rec.timestamp);
    if (t !== null) {
      if (startMs === null || t < startMs) startMs = t;
      break;
    }
  }
  if (startMs === null) {
    startMs = Date.now();
  }

  const elapsedSec: number[] = [];
  const power: (number | null)[] = [];
  const power2: (number | null)[] = [];
  const hr: (number | null)[] = [];
  const cadence: (number | null)[] = [];
  const speedMps: (number | null)[] = [];
  const altitudeM: (number | null)[] = [];
  const gradePct: (number | null)[] = [];
  const distanceM: (number | null)[] = [];
  const lat: (number | null)[] = [];
  const lng: (number | null)[] = [];
  const draftPct: (number | null)[] = [];
  const lrBalance: (number | null)[] = [];
  const coreTempC: (number | null)[] = [];

  let endMs = startMs;

  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    const tMs = toTimestampMs(rec.timestamp);
    const sec = tMs !== null ? Math.max(0, (tMs - startMs) / 1000) : i;
    if (tMs !== null && tMs > endMs) endMs = tMs;

    elapsedSec.push(sec);
    power.push(toNumber(rec.power));
    hr.push(toNumber(rec.heartRate));
    cadence.push(toNumber(rec.cadence));

    const spd = toNumber(rec.enhancedSpeed) ?? toNumber(rec.speed);
    speedMps.push(spd);

    const alt = toNumber(rec.enhancedAltitude) ?? toNumber(rec.altitude);
    altitudeM.push(alt);

    gradePct.push(toNumber(rec.grade));
    distanceM.push(toNumber(rec.distance));

    const rawLat = toNumber(rec.positionLat);
    const rawLng = toNumber(rec.positionLong);
    if (rawLat !== null && rawLng !== null) {
      const degLat = Math.abs(rawLat) > 180 ? rawLat * SEMICIRCLES_TO_DEGREES : rawLat;
      const degLng = Math.abs(rawLng) > 180 ? rawLng * SEMICIRCLES_TO_DEGREES : rawLng;
      if (
        degLat >= -90 &&
        degLat <= 90 &&
        degLng >= -180 &&
        degLng <= 180 &&
        !(Math.abs(degLat) < 1e-6 && Math.abs(degLng) < 1e-6)
      ) {
        lat.push(degLat);
        lng.push(degLng);
      } else {
        lat.push(null);
        lng.push(null);
      }
    } else {
      lat.push(null);
      lng.push(null);
    }

    let recDraft: number | null = null;
    let recPower2: number | null = null;
    let recCoreTemp: number | null = null;
    let recLr = parseLeftRightBalance(rec.leftRightBalance);

    const devFields = rec.developerFields as Record<string, unknown> | undefined;
    if (devFields && typeof devFields === 'object') {
      for (const [k, val] of Object.entries(devFields)) {
        const kind = devFieldKindByKey.get(k) ?? devFieldKindByKey.get(Number(k)) ?? classifyDeveloperField(k);
        const num = toNumber(val);
        if (num === null) continue;
        if (kind === 'draft') recDraft = num;
        else if (kind === 'power2') recPower2 = num;
        else if (kind === 'coreTemp') recCoreTemp = num;
        else if (kind === 'lrBalance' && recLr === null) recLr = num;
      }
    }

    // Also check direct custom properties in case decoder expanded developer fields onto record
    for (const [k, val] of Object.entries(rec)) {
      if (k === 'developerFields' || k === 'power' || k === 'leftRightBalance') continue;
      const kind = classifyDeveloperField(k);
      if (!kind) continue;
      const num = toNumber(val);
      if (num === null) continue;
      if (kind === 'draft' && recDraft === null) recDraft = num;
      else if (kind === 'power2' && recPower2 === null) recPower2 = num;
      else if (kind === 'coreTemp' && recCoreTemp === null) recCoreTemp = num;
    }

    draftPct.push(recDraft);
    power2.push(recPower2);
    lrBalance.push(recLr);
    coreTempC.push(recCoreTemp);
  }

  // Derive smooth grade % from altitude + distance if FIT did not include record.grade
  const hasExplicitGrade = gradePct.some((g) => g !== null);
  if (!hasExplicitGrade) {
    const windowPts = 5;
    for (let i = 0; i < elapsedSec.length; i++) {
      const i0 = Math.max(0, i - windowPts);
      const i1 = Math.min(elapsedSec.length - 1, i + windowPts);
      const a0 = altitudeM[i0];
      const a1 = altitudeM[i1];
      const d0 = distanceM[i0];
      const d1 = distanceM[i1];
      if (a0 !== null && a1 !== null && d0 !== null && d1 !== null && d1 - d0 >= 5) {
        const g = ((a1 - a0) / (d1 - d0)) * 100;
        gradePct[i] = Math.round(Math.max(-35, Math.min(35, g)) * 10) / 10;
      }
    }
  }

  // Extract laps
  const rawLaps = (messages.lapMesgs ?? []) as Array<Record<string, unknown>>;
  const laps: WorkoutLap[] = rawLaps.map((lap, idx) => {
    const lapStartMs = toTimestampMs(lap.startTime) ?? startMs;
    const dur =
      toNumber(lap.totalTimerTime) ??
      toNumber(lap.totalElapsedTime) ??
      0;
    const lapStartSec = Math.max(0, Math.round((lapStartMs - startMs) / 1000));
    return {
      lapIndex: idx + 1,
      startSec: lapStartSec,
      endSec: lapStartSec + Math.round(dur),
      durationSec: Math.round(dur),
      distanceM: toNumber(lap.totalDistance) ?? 0,
      avgPower: toNumber(lap.avgPower),
      normalizedPower: toNumber(lap.normalizedPower),
      maxPower: toNumber(lap.maxPower),
      avgHr: toNumber(lap.avgHeartRate),
      maxHr: toNumber(lap.maxHeartRate),
      avgCadence: toNumber(lap.avgCadence),
      avgSpeedMps: toNumber(lap.enhancedAvgSpeed) ?? toNumber(lap.avgSpeed),
      elevationGainM: toNumber(lap.totalAscent),
      avgDraftPct: null,
    };
  });

  const startedAt = new Date(startMs).toISOString();
  const endedAt = new Date(Math.max(endMs, startMs + elapsedSec.length * 1000)).toISOString();

  const courseMesgs = (messages.courseMesgs ?? []) as Array<Record<string, unknown>>;
  const routeName =
    (typeof courseMesgs[0]?.name === 'string' && courseMesgs[0].name.trim()) ||
    (typeof session.sportProfileName === 'string' && session.sportProfileName.trim()) ||
    null;

  const sportRaw = `${String(session.sport ?? '')} ${String(session.subSport ?? '')}`.toLowerCase();
  const detectedSport: 'cycling' | 'strength' | 'hike' =
    sportRaw.includes('strength') ||
    sportRaw.includes('training') ||
    sportRaw.includes('fitness_equipment') ||
    sportRaw.includes('weight') ||
    sportRaw.includes('gym')
      ? 'strength'
      : sportRaw.includes('hik') || sportRaw.includes('walk') || sportRaw.includes('trek')
        ? 'hike'
        : 'cycling';

  return {
    fileHash,
    startedAt,
    endedAt,
    defaultTitle: routeName ?? deriveTitleFromFilename(sourceFilename, startedAt),
    routeName,
    detectedSport,
    calories: toNumber(session.totalCalories),
    streams: {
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
    },
    laps,
    detectedDeveloperFields: Array.from(detectedDeveloperFields),
  };
}

/**
 * Builds a complete NewWorkoutInput ready for database insertion from a parsed FIT file
 * and its dated physiological profile snapshot.
 */
export function buildWorkoutFromParsedFit(
  parsed: ParsedFitFile,
  profile: ProfileSnapshot,
  options: {
    sourceFilename?: string | null;
    isDemo?: boolean;
    titleOverride?: string;
    workoutTypeOverride?: WorkoutType;
    rpe?: number | null;
    notes?: string | null;
    isCroppedSubset?: boolean;
    parentWorkoutId?: number | null;
  } = {}
): NewWorkoutInput {
  const analytics = computeWorkoutAnalytics(parsed.streams, profile);
  const calories =
    parsed.calories ??
    (analytics.workKj !== null ? Math.round(analytics.workKj) : null);

  const workoutType =
    options.workoutTypeOverride ??
    (parsed.detectedSport === 'strength'
      ? 'strength'
      : parsed.detectedSport === 'hike'
        ? 'hike'
        : inferWorkoutType(
            analytics.intensityFactor,
            analytics.variabilityIndex,
            analytics.elevationGainM,
            analytics.distanceM,
            analytics.draftStats.avgDraftPct
          ));

  return {
    fileHash: parsed.fileHash,
    sourceFilename: options.sourceFilename ?? null,
    startedAt: parsed.startedAt,
    endedAt: parsed.endedAt,
    title: options.titleOverride ?? parsed.defaultTitle,
    workoutType,
    workoutTypeManual: options.workoutTypeOverride !== undefined,
    rpe: options.rpe ?? null,
    notes: options.notes ?? null,
    isDemo: options.isDemo ?? false,
    routeName: parsed.routeName,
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
    calories,
    hasPower2: analytics.hasPower2,
    hasLrBalance: analytics.hasLrBalance,
    hasCoreTemp: analytics.hasCoreTemp,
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
    isCroppedSubset: options.isCroppedSubset ?? false,
    parentWorkoutId: options.parentWorkoutId ?? null,
    strengthExercises: [],
  };
}
