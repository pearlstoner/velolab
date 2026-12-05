import type { ZoneDefinition } from './types.js';

/** Standard Coggan 7-Zone Power Model (% of FTP) */
export const DEFAULT_POWER_ZONES: ZoneDefinition[] = [
  { zone: 1, name: 'Active Recovery', shortName: 'Z1', minPct: 0, maxPct: 0.55, color: '#64748b' },
  { zone: 2, name: 'Endurance', shortName: 'Z2', minPct: 0.55, maxPct: 0.75, color: '#3b82f6' },
  { zone: 3, name: 'Tempo', shortName: 'Z3', minPct: 0.75, maxPct: 0.90, color: '#10b981' },
  { zone: 4, name: 'Lactate Threshold', shortName: 'Z4', minPct: 0.90, maxPct: 1.05, color: '#f59e0b' },
  { zone: 5, name: 'VO2 Max', shortName: 'Z5', minPct: 1.05, maxPct: 1.20, color: '#f97316' },
  { zone: 6, name: 'Anaerobic Capacity', shortName: 'Z6', minPct: 1.20, maxPct: 1.50, color: '#ef4444' },
  { zone: 7, name: 'Neuromuscular Power', shortName: 'Z7', minPct: 1.50, maxPct: null, color: '#a855f7' },
];

/** Standard Friel 5-Zone Heart Rate Model (% of LTHR) */
export const DEFAULT_HR_ZONES: ZoneDefinition[] = [
  { zone: 1, name: 'Recovery', shortName: 'Z1', minPct: 0, maxPct: 0.81, color: '#64748b' },
  { zone: 2, name: 'Aerobic', shortName: 'Z2', minPct: 0.81, maxPct: 0.89, color: '#3b82f6' },
  { zone: 3, name: 'Tempo', shortName: 'Z3', minPct: 0.89, maxPct: 0.94, color: '#10b981' },
  { zone: 4, name: 'Sub-Threshold', shortName: 'Z4', minPct: 0.94, maxPct: 1.00, color: '#f59e0b' },
  { zone: 5, name: 'Threshold & Above', shortName: 'Z5', minPct: 1.00, maxPct: null, color: '#ef4444' },
];

export function resolveZoneIndex(
  value: number,
  threshold: number,
  zones: ZoneDefinition[]
): number {
  if (threshold <= 0 || !Number.isFinite(value)) return 0;
  const ratio = value / threshold;
  for (let i = 0; i < zones.length; i++) {
    const z = zones[i];
    if (z.maxPct === null || ratio < z.maxPct) {
      return i;
    }
  }
  return zones.length - 1;
}

export function getPowerZone(
  watts: number,
  ftp: number,
  zones: ZoneDefinition[] = DEFAULT_POWER_ZONES
): ZoneDefinition {
  return zones[resolveZoneIndex(watts, ftp, zones)];
}

export function getHrZone(
  bpm: number,
  lthr: number,
  zones: ZoneDefinition[] = DEFAULT_HR_ZONES
): ZoneDefinition {
  return zones[resolveZoneIndex(bpm, lthr, zones)];
}

export interface ComputedZoneRange extends ZoneDefinition {
  minVal: number;
  maxVal: number | null;
}

export function computeZoneRanges(
  threshold: number,
  zones: ZoneDefinition[]
): ComputedZoneRange[] {
  return zones.map((z) => ({
    ...z,
    minVal: Math.round(z.minPct * threshold),
    maxVal: z.maxPct !== null ? Math.round(z.maxPct * threshold) : null,
  }));
}
