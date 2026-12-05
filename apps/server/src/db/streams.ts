import { deflateSync, inflateSync } from 'node:zlib';
import type { WorkoutStreams } from '@velolab/shared';

const MAGIC = 0x564c5354; // 'VLST'
const VERSION = 1;

interface ChannelSpec {
  bit: number;
  key: keyof WorkoutStreams;
  isFloat64: boolean;
}

const CHANNELS: readonly ChannelSpec[] = [
  { bit: 0, key: 'elapsedSec', isFloat64: true },
  { bit: 1, key: 'power', isFloat64: false },
  { bit: 2, key: 'power2', isFloat64: false },
  { bit: 3, key: 'hr', isFloat64: false },
  { bit: 4, key: 'cadence', isFloat64: false },
  { bit: 5, key: 'speedMps', isFloat64: false },
  { bit: 6, key: 'altitudeM', isFloat64: false },
  { bit: 7, key: 'gradePct', isFloat64: false },
  { bit: 8, key: 'distanceM', isFloat64: false },
  { bit: 9, key: 'lat', isFloat64: true },
  { bit: 10, key: 'lng', isFloat64: true },
  { bit: 11, key: 'draftPct', isFloat64: false },
  { bit: 12, key: 'lrBalance', isFloat64: false },
  { bit: 13, key: 'coreTempC', isFloat64: false },
] as const;

function hasAnyValue(arr: (number | null)[] | undefined): boolean {
  if (!arr || arr.length === 0) return false;
  for (let i = 0; i < arr.length; i++) {
    if (arr[i] !== null && arr[i] !== undefined && Number.isFinite(arr[i] as number)) {
      return true;
    }
  }
  return false;
}

export function createEmptyStreams(length = 0): WorkoutStreams {
  const nulls = () => new Array<number | null>(length).fill(null);
  return {
    elapsedSec: new Array<number>(length).fill(0),
    power: nulls(),
    power2: nulls(),
    hr: nulls(),
    cadence: nulls(),
    speedMps: nulls(),
    altitudeM: nulls(),
    gradePct: nulls(),
    distanceM: nulls(),
    lat: nulls(),
    lng: nulls(),
    draftPct: nulls(),
    lrBalance: nulls(),
    coreTempC: nulls(),
  };
}

/**
 * Packs 1Hz WorkoutStreams into a compact deflated binary BLOB for SQLite storage.
 * Only channels containing at least one numeric value are written.
 */
export function encodeStreams(streams: WorkoutStreams): Uint8Array {
  const n = streams.elapsedSec.length;
  let mask = 0;
  let byteLength = 12; // 4 magic + 2 version + 2 mask + 4 count

  for (const ch of CHANNELS) {
    const arr = streams[ch.key] as (number | null)[];
    if (ch.bit === 0 || hasAnyValue(arr)) {
      mask |= 1 << ch.bit;
      byteLength += n * (ch.isFloat64 ? 8 : 4);
    }
  }

  const raw = Buffer.allocUnsafe(byteLength);
  raw.writeUInt32LE(MAGIC, 0);
  raw.writeUInt16LE(VERSION, 4);
  raw.writeUInt16LE(mask, 6);
  raw.writeUInt32LE(n, 8);

  let offset = 12;
  for (const ch of CHANNELS) {
    if ((mask & (1 << ch.bit)) === 0) continue;
    const arr = streams[ch.key] as (number | null)[];
    if (ch.isFloat64) {
      for (let i = 0; i < n; i++) {
        const v = arr[i];
        raw.writeDoubleLE(v === null || v === undefined ? Number.NaN : v, offset);
        offset += 8;
      }
    } else {
      for (let i = 0; i < n; i++) {
        const v = arr[i];
        raw.writeFloatLE(v === null || v === undefined ? Number.NaN : v, offset);
        offset += 4;
      }
    }
  }

  const compressed = deflateSync(raw, { level: 6 });
  return new Uint8Array(compressed.buffer, compressed.byteOffset, compressed.byteLength);
}

/**
 * Unpacks a deflated binary BLOB back into canonical WorkoutStreams.
 */
export function decodeStreams(blob: Uint8Array): WorkoutStreams {
  const raw = inflateSync(Buffer.from(blob.buffer, blob.byteOffset, blob.byteLength));
  const magic = raw.readUInt32LE(0);
  if (magic !== MAGIC) {
    throw new Error(`Invalid stream blob magic: 0x${magic.toString(16)}`);
  }
  const version = raw.readUInt16LE(4);
  if (version !== VERSION) {
    throw new Error(`Unsupported stream blob version: ${version}`);
  }
  const mask = raw.readUInt16LE(6);
  const n = raw.readUInt32LE(8);
  const streams = createEmptyStreams(n);

  let offset = 12;
  for (const ch of CHANNELS) {
    if ((mask & (1 << ch.bit)) === 0) continue;
    if (ch.key === 'elapsedSec') {
      for (let i = 0; i < n; i++) {
        streams.elapsedSec[i] = raw.readDoubleLE(offset);
        offset += 8;
      }
    } else if (ch.isFloat64) {
      const target = streams[ch.key] as (number | null)[];
      for (let i = 0; i < n; i++) {
        const v = raw.readDoubleLE(offset);
        target[i] = Number.isNaN(v) ? null : v;
        offset += 8;
      }
    } else {
      const target = streams[ch.key] as (number | null)[];
      for (let i = 0; i < n; i++) {
        const v = raw.readFloatLE(offset);
        target[i] = Number.isNaN(v) ? null : Math.round(v * 1000) / 1000;
        offset += 4;
      }
    }
  }

  return streams;
}
