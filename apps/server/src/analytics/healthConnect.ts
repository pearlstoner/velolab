import { createHash } from 'node:crypto';
import { toLocalIsoDate } from './dates.js';

export interface ParsedHcNutritionRecord {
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
}

export interface ParsedHcWeightRecord {
  localDate: string;
  weightKg: number;
  timestamp: string;
}

export interface ParsedHcWebhookPayload {
  nutrition: ParsedHcNutritionRecord[];
  weights: ParsedHcWeightRecord[];
}

function asObj(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

/**
 * Extracts a numeric value from flat numbers or nested Health Connect unit objects
 * (e.g. 450, "450", { inKilocalories: 450 }, { inGrams: 30.5 }, { value: 12 }).
 */
function readNum(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  }
  const obj = asObj(raw);
  if (!obj) return null;
  for (const k of [
    'inKilocalories',
    'in_kilocalories',
    'inCalories',
    'in_calories',
    'inGrams',
    'in_grams',
    'inMilligrams',
    'in_milligrams',
    'inKilograms',
    'in_kilograms',
    'inPounds',
    'in_pounds',
    'kcal',
    'grams',
    'milligrams',
    'value',
    'amount',
  ]) {
    const v = obj[k];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
  }
  return null;
}

function readFirstNum(obj: Record<string, unknown>, keys: string[]): number | null {
  for (const k of keys) {
    if (k in obj && obj[k] != null) {
      const n = readNum(obj[k]);
      if (n !== null) return n;
    }
  }
  return null;
}

/**
 * Reads a mineral value and normalizes to milligrams (mg).
 * Health Connect's NutritionRecord stores sodium/potassium/magnesium as Mass
 * (often serialized as `sodium_g` in grams or `sodium_mg` in milligrams).
 */
function readMineralMg(
  obj: Record<string, unknown>,
  mgKeys: string[],
  gKeys: string[]
): number {
  const mg = readFirstNum(obj, mgKeys);
  if (mg !== null) return Math.max(0, mg);

  for (const k of gKeys) {
    if (k in obj && obj[k] != null) {
      const raw = obj[k];
      const nested = asObj(raw);
      if (nested) {
        const mgNested =
          typeof nested.inMilligrams === 'number' && Number.isFinite(nested.inMilligrams)
            ? nested.inMilligrams
            : typeof nested.in_milligrams === 'number' && Number.isFinite(nested.in_milligrams)
              ? nested.in_milligrams
              : null;
        if (mgNested !== null) return Math.max(0, mgNested);
      }
      const g = readNum(raw);
      if (g !== null) return Math.max(0, g * 1000);
    }
  }
  return 0;
}

function extractIsoTimestamp(obj: Record<string, unknown>): string | null {
  for (const k of ['start_time', 'startTime', 'time', 'timestamp', 'date', 'end_time', 'endTime']) {
    const v = obj[k];
    if (typeof v === 'string' && v.trim().length >= 10) {
      return v.trim();
    }
  }
  return null;
}

function toSafeLocalDate(ts: string, timezone: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(ts)) return ts;
  // Cronometer writes untimed food logs to Health Connect as exact UTC midnight
  // (e.g. "2026-12-24T00:00:00Z" or "2026-12-24T00:00:00.000Z"). Treat exact UTC
  // midnight as a calendar-date sentinel so US timezones don't shift it to yesterday.
  if (/^\d{4}-\d{2}-\d{2}T00:00:00(?:\.000)?Z$/i.test(ts)) {
    return ts.slice(0, 10);
  }
  const parsed = new Date(ts);
  if (Number.isNaN(parsed.getTime())) return toLocalIsoDate(new Date().toISOString(), timezone);
  return toLocalIsoDate(parsed.toISOString(), timezone);
}

/**
 * Parses payloads from `mcnaveen/health-connect-webhook` (HC Webhook for Android)
 * as well as compatible Health Connect JSON webhook forwarders.
 */
export function parseHealthConnectWebhookPayload(
  payload: unknown,
  timezone = 'America/New_York'
): ParsedHcWebhookPayload {
  const root = asObj(payload);
  if (!root) return { nutrition: [], weights: [] };

  // Support both top-level `{ nutrition: [...] }` and nested `{ data: { nutrition: [...] } }`
  const dataContainer = asObj(root.data) ?? root;
  const rawNutrition = Array.isArray(dataContainer.nutrition)
    ? dataContainer.nutrition
    : Array.isArray(root.nutrition)
      ? root.nutrition
      : [];

  const nutrition: ParsedHcNutritionRecord[] = [];
  for (const item of rawNutrition) {
    const rec = asObj(item);
    if (!rec) continue;

    const ts = extractIsoTimestamp(rec);
    if (!ts) continue;
    const localDate = toSafeLocalDate(ts, timezone);

    const kcal = Math.max(
      0,
      readFirstNum(rec, ['energy_kcal', 'energyKcal', 'calories', 'kcal', 'energy']) ?? 0
    );
    const proteinG = Math.max(
      0,
      readFirstNum(rec, ['protein_g', 'proteinGrams', 'protein']) ?? 0
    );
    const carbsG = Math.max(
      0,
      readFirstNum(rec, [
        'total_carbohydrate_g',
        'total_carbohydrate',
        'totalCarbohydrateGrams',
        'totalCarbohydrate',
        'carbs_g',
        'carbohydrates_g',
        'carbs',
      ]) ?? 0
    );
    const fatG = Math.max(
      0,
      readFirstNum(rec, ['total_fat_g', 'total_fat', 'totalFatGrams', 'totalFat', 'fat_g', 'fat']) ?? 0
    );
    const fiberG = Math.max(
      0,
      readFirstNum(rec, [
        'dietary_fiber_g',
        'dietary_fiber',
        'dietaryFiberGrams',
        'dietaryFiber',
        'fiber_g',
        'fiber',
      ]) ?? 0
    );
    const saturatedFatG = Math.max(
      0,
      readFirstNum(rec, [
        'saturated_fat_g',
        'saturated_fat',
        'saturatedFatGrams',
        'saturatedFat',
      ]) ?? 0
    );
    const monounsaturatedFatG = Math.max(
      0,
      readFirstNum(rec, [
        'monounsaturated_fat_g',
        'monounsaturated_fat',
        'monounsaturatedFatGrams',
        'monounsaturatedFat',
      ]) ?? 0
    );
    const polyunsaturatedFatG = Math.max(
      0,
      readFirstNum(rec, [
        'polyunsaturated_fat_g',
        'polyunsaturated_fat',
        'polyunsaturatedFatGrams',
        'polyunsaturatedFat',
      ]) ?? 0
    );
    const transFatG = Math.max(
      0,
      readFirstNum(rec, ['trans_fat_g', 'trans_fat', 'transFatGrams', 'transFat']) ?? 0
    );
    const cholesterolMg = readMineralMg(
      rec,
      ['cholesterol_mg', 'cholesterolMg'],
      ['cholesterol_g', 'cholesterolGrams', 'cholesterol']
    );

    const sodiumMg = readMineralMg(
      rec,
      ['sodium_mg', 'sodiumMg'],
      ['sodium_g', 'sodiumGrams', 'sodium']
    );
    const potassiumMg = readMineralMg(
      rec,
      ['potassium_mg', 'potassiumMg'],
      ['potassium_g', 'potassiumGrams', 'potassium']
    );
    const magnesiumMg = readMineralMg(
      rec,
      ['magnesium_mg', 'magnesiumMg'],
      ['magnesium_g', 'magnesiumGrams', 'magnesium']
    );

    // Skip completely empty records (e.g. water-only or blank entries)
    if (kcal === 0 && proteinG === 0 && carbsG === 0 && fatG === 0 && sodiumMg === 0) {
      continue;
    }

    const meta = asObj(rec.metadata);
    const dataOrigin =
      (typeof meta?.data_origin === 'string' && meta.data_origin) ||
      (typeof meta?.dataOrigin === 'string' && meta.dataOrigin) ||
      (typeof rec.data_origin === 'string' && rec.data_origin) ||
      'health_connect';

    const mealName =
      typeof rec.name === 'string' && rec.name.trim().length > 0 ? rec.name.trim() : null;

    const rawId =
      (typeof meta?.id === 'string' && meta.id.trim()) ||
      (typeof rec.id === 'string' && rec.id.trim()) ||
      null;

    const recordId =
      rawId ||
      `hc_${createHash('sha256')
        .update(`${ts}|${dataOrigin}|${mealName ?? ''}|${kcal}|${proteinG}|${carbsG}|${fatG}`)
        .digest('hex')
        .slice(0, 24)}`;

    nutrition.push({
      recordId,
      localDate,
      dataOrigin,
      mealName,
      kcal: Math.round(kcal * 10) / 10,
      proteinG: Math.round(proteinG * 10) / 10,
      carbsG: Math.round(carbsG * 10) / 10,
      fatG: Math.round(fatG * 10) / 10,
      fiberG: Math.round(fiberG * 10) / 10,
      saturatedFatG: Math.round(saturatedFatG * 10) / 10,
      monounsaturatedFatG: Math.round(monounsaturatedFatG * 10) / 10,
      polyunsaturatedFatG: Math.round(polyunsaturatedFatG * 10) / 10,
      transFatG: Math.round(transFatG * 10) / 10,
      cholesterolMg: Math.round(cholesterolMg),
      sodiumMg: Math.round(sodiumMg),
      potassiumMg: Math.round(potassiumMg),
      magnesiumMg: Math.round(magnesiumMg),
    });
  }

  const rawWeights = Array.isArray(dataContainer.weight)
    ? dataContainer.weight
    : Array.isArray(dataContainer.weights)
      ? dataContainer.weights
      : Array.isArray(root.weight)
        ? root.weight
        : [];

  const weights: ParsedHcWeightRecord[] = [];
  for (const item of rawWeights) {
    const rec = asObj(item);
    if (!rec) continue;
    const ts = extractIsoTimestamp(rec);
    if (!ts) continue;

    let weightKg = readFirstNum(rec, ['weight_kg', 'weightKg', 'kilograms', 'kg', 'weight']);
    if (weightKg === null) {
      const lb = readFirstNum(rec, ['weight_lb', 'weightLb', 'pounds', 'lb']);
      if (lb !== null) weightKg = lb * 0.45359237;
    }
    if (weightKg === null || weightKg < 35 || weightKg > 250) continue;

    weights.push({
      localDate: toSafeLocalDate(ts, timezone),
      weightKg: Math.round(weightKg * 10) / 10,
      timestamp: ts,
    });
  }

  return { nutrition, weights };
}
