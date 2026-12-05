import type { UnitSystem } from './types.js';

export const METERS_PER_KM = 1000;
export const METERS_PER_MILE = 1609.344;
export const FEET_PER_METER = 3.280839895;
export const LBS_PER_KG = 2.2046226218;

export function mToKm(meters: number): number {
  return meters / METERS_PER_KM;
}

export function mToMi(meters: number): number {
  return meters / METERS_PER_MILE;
}

export function convertDistance(meters: number, units: UnitSystem): number {
  return units === 'imperial' ? mToMi(meters) : mToKm(meters);
}

export function distanceUnit(units: UnitSystem): string {
  return units === 'imperial' ? 'mi' : 'km';
}

export function formatDistance(meters: number | null | undefined, units: UnitSystem, decimals = 1): string {
  if (meters == null || !Number.isFinite(meters)) return '—';
  return `${convertDistance(meters, units).toFixed(decimals)} ${distanceUnit(units)}`;
}

export function mpsToKph(mps: number): number {
  return mps * 3.6;
}

export function mpsToMph(mps: number): number {
  return mps * 2.2369362921;
}

export function convertSpeed(mps: number, units: UnitSystem): number {
  return units === 'imperial' ? mpsToMph(mps) : mpsToKph(mps);
}

export function speedUnit(units: UnitSystem): string {
  return units === 'imperial' ? 'mph' : 'km/h';
}

export function formatSpeed(mps: number | null | undefined, units: UnitSystem, decimals = 1): string {
  if (mps == null || !Number.isFinite(mps)) return '—';
  return `${convertSpeed(mps, units).toFixed(decimals)} ${speedUnit(units)}`;
}

/** Formats hiking/walking pace as min:sec per mi (imperial) or per km (metric) */
export function formatPace(mps: number | null | undefined, units: UnitSystem): string {
  if (mps == null || !Number.isFinite(mps) || mps <= 0.1) return '—';
  const metersPerUnit = units === 'imperial' ? METERS_PER_MILE : METERS_PER_KM;
  const secPerUnit = Math.round(metersPerUnit / mps);
  const mins = Math.floor(secPerUnit / 60);
  const secs = secPerUnit % 60;
  return `${mins}:${String(secs).padStart(2, '0')} /${distanceUnit(units)}`;
}

export function mToFt(meters: number): number {
  return meters * FEET_PER_METER;
}

export function convertElevation(meters: number, units: UnitSystem): number {
  return units === 'imperial' ? mToFt(meters) : meters;
}

export function elevationUnit(units: UnitSystem): string {
  return units === 'imperial' ? 'ft' : 'm';
}

export function formatElevation(meters: number | null | undefined, units: UnitSystem): string {
  if (meters == null || !Number.isFinite(meters)) return '—';
  return `${Math.round(convertElevation(meters, units)).toLocaleString('en-US')} ${elevationUnit(units)}`;
}

export function kgToLb(kg: number): number {
  return kg * LBS_PER_KG;
}

export function lbToKg(lb: number): number {
  return lb / LBS_PER_KG;
}

export function convertWeight(kg: number, units: UnitSystem): number {
  return units === 'imperial' ? kgToLb(kg) : kg;
}

export function weightUnit(units: UnitSystem): string {
  return units === 'imperial' ? 'lb' : 'kg';
}

export function formatWeight(kg: number | null | undefined, units: UnitSystem, decimals = 1): string {
  if (kg == null || !Number.isFinite(kg)) return '—';
  return `${convertWeight(kg, units).toFixed(decimals)} ${weightUnit(units)}`;
}

export function cToF(celsius: number): number {
  return (celsius * 9) / 5 + 32;
}

export function convertTemperature(celsius: number, units: UnitSystem): number {
  return units === 'imperial' ? cToF(celsius) : celsius;
}

export function temperatureUnit(units: UnitSystem): string {
  return units === 'imperial' ? '°F' : '°C';
}

export function formatTemperature(celsius: number | null | undefined, units: UnitSystem, decimals = 1): string {
  if (celsius == null || !Number.isFinite(celsius)) return '—';
  return `${convertTemperature(celsius, units).toFixed(decimals)}${temperatureUnit(units)}`;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return '—';
  const total = Math.round(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, '0')}m`;
  }
  if (mins > 0) {
    return `${mins}m ${String(secs).padStart(2, '0')}s`;
  }
  return `${secs}s`;
}

export function formatClockDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return '—';
  const total = Math.round(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatWatts(watts: number | null | undefined): string {
  if (watts == null || !Number.isFinite(watts)) return '—';
  return `${Math.round(watts)} W`;
}

export function formatWPerKg(wPerKg: number | null | undefined): string {
  if (wPerKg == null || !Number.isFinite(wPerKg)) return '—';
  return `${wPerKg.toFixed(2)} W/kg`;
}

export function formatPercent(pct: number | null | undefined, decimals = 1): string {
  if (pct == null || !Number.isFinite(pct)) return '—';
  return `${pct.toFixed(decimals)}%`;
}

export function formatBpm(bpm: number | null | undefined): string {
  if (bpm == null || !Number.isFinite(bpm)) return '—';
  return `${Math.round(bpm)} bpm`;
}

export function formatRpm(rpm: number | null | undefined): string {
  if (rpm == null || !Number.isFinite(rpm)) return '—';
  return `${Math.round(rpm)} rpm`;
}

export function formatKj(kj: number | null | undefined): string {
  if (kj == null || !Number.isFinite(kj)) return '—';
  return `${Math.round(kj).toLocaleString('en-US')} kJ`;
}
