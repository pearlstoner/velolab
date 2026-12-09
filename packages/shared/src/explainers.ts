import { evaluatePowerProfileEntry, evaluateVo2Max, getAgeBracket } from './benchmarks.js';
import type {
  MetricBenchmarkBand,
  MetricExplainerContext,
  MetricExplainerDefinition,
  MetricKey,
  UnitSystem,
} from './types.js';
import {
  formatDistance,
  formatDuration,
  formatElevation,
  formatSpeed,
  formatWeight,
} from './units.js';

function r(val: number | null | undefined, digits = 0): string {
  if (val == null || !Number.isFinite(val)) return '?';
  return val.toFixed(digits);
}

export const METRIC_EXPLAINERS: Record<MetricKey, MetricExplainerDefinition> = {
  normalized_power: {
    key: 'normalized_power',
    title: 'Normalized Power (NP)',
    shortLabel: 'NP',
    category: 'power',
    shortTooltip:
      'Physiologically weighted average power that accounts for hard surges and coasting.',
    whatItMeasures:
      'Estimates the steady-state wattage you could have held for the same physiological cost as a variable ride. Surges above threshold tax glycogen and muscles nonlinearly (4th-power weighting).',
    whyItMatters:
      'Two rides with the same 200 W average can feel wildly different: steady Zone 2 vs. punchy climbs and sprints. NP captures the true metabolic toll and anchors IF and TSS.',
    formulaText: 'NP = ( mean( rolling30sAvg(Power)⁴ ) )^(1/4)',
    benchmarks: [
      { label: 'Recovery (<55% FTP)', min: 0, max: 0.55, color: '#64748b', summary: 'Easy spin for blood flow' },
      { label: 'Endurance (55–75%)', min: 0.55, max: 0.75, color: '#3b82f6', summary: 'Aerobic base building' },
      { label: 'Tempo / SS (75–90%)', min: 0.75, max: 0.9, color: '#10b981', summary: 'Sustained muscular endurance' },
      { label: 'Threshold+ (>90%)', min: 0.9, max: null, color: '#f59e0b', summary: 'High physiological strain' },
    ],
    buildLiveFormula: (ctx) => {
      if (ctx.normalizedPower == null) return null;
      const avgPart =
        ctx.avgPower != null
          ? ` vs. ${r(ctx.avgPower)} W raw avg (surges added +${r(ctx.normalizedPower - ctx.avgPower)} W)`
          : '';
      const ftpPart =
        ctx.ftpWatts != null && ctx.ftpWatts > 0
          ? ` = ${r((ctx.normalizedPower / ctx.ftpWatts) * 100, 1)}% of ${r(ctx.ftpWatts)} W FTP`
          : '';
      return `NP = ${r(ctx.normalizedPower)} W${ftpPart}${avgPart}`;
    },
    getCoachingTakeaway: (value, ctx) => {
      if (value == null) return 'Requires a power stream to compute.';
      if (ctx.avgPower != null && value - ctx.avgPower > 20) {
        return 'Big gap between NP and Average Power — this was a punchy, surged ride. Expect more leg fatigue than average watts alone suggest.';
      }
      return 'Steady power delivery — your NP closely tracks your average watts, signaling smooth pacing.';
    },
  },

  avg_power: {
    key: 'avg_power',
    title: 'Average Power',
    shortLabel: 'Avg Power',
    category: 'power',
    shortTooltip: 'Arithmetic mean of power output (in watts) across the ride.',
    whatItMeasures:
      'Pure mechanical output averaged across every second of the workout (including coasting/zeros). Directly proportional to total mechanical work done (kJ).',
    whyItMatters:
      'Essential for understanding true energy burn (1 kJ of mechanical work ≈ 1 kcal burned) and comparing steady-state time trials or climbs.',
    formulaText: 'Avg Power = Σ(Power_i) / N',
    benchmarks: [
      { label: 'Easy (<150 W)', min: 0, max: 150, color: '#64748b', summary: 'Light mechanical output' },
      { label: 'Moderate (150–220 W)', min: 150, max: 220, color: '#3b82f6', summary: 'Solid aerobic work' },
      { label: 'Strong (220–280 W)', min: 220, max: 280, color: '#10b981', summary: 'High sustained output' },
      { label: 'Elite (280+ W)', min: 280, max: null, color: '#f59e0b', summary: 'Very high raw wattage' },
    ],
    buildLiveFormula: (ctx) => {
      if (ctx.avgPower == null) return null;
      if (ctx.workKj != null && ctx.durationSec != null && ctx.durationSec > 0) {
        return `${r(ctx.workKj)} kJ × 1000 / ${Math.round(ctx.durationSec)} s = ${r(ctx.avgPower)} W`;
      }
      return `Mean Power = ${r(ctx.avgPower)} W`;
    },
    getCoachingTakeaway: (value) => {
      if (value == null) return 'No power meter data present in this workout.';
      return `You averaged ${Math.round(value)} W. Compare this alongside Normalized Power and W/kg to judge pacing and climbing impact.`;
    },
  },

  intensity_factor: {
    key: 'intensity_factor',
    title: 'Intensity Factor (IF)',
    shortLabel: 'IF',
    category: 'power',
    shortTooltip: 'Ratio of Normalized Power to your FTP — measures how hard the ride was relative to your threshold.',
    whatItMeasures:
      'Expresses ride intensity as a fraction of your Functional Threshold Power (1.00 = all-out 1-hour threshold effort).',
    whyItMatters:
      'Lets you instantly classify a ride’s intensity regardless of absolute watts or changes in your FTP over the season.',
    formulaText: 'IF = Normalized Power / FTP',
    benchmarks: [
      { label: 'Recovery (<0.70)', min: 0, max: 0.7, color: '#64748b', summary: 'Active recovery / easy spin' },
      { label: 'Endurance (0.70–0.80)', min: 0.7, max: 0.8, color: '#3b82f6', summary: 'Long aerobic / Z2 ride' },
      { label: 'Tempo / Race (0.80–0.92)', min: 0.8, max: 0.92, color: '#10b981', summary: 'Hard group ride or Sweet Spot' },
      { label: 'Threshold / TT (0.92+)', min: 0.92, max: null, color: '#ef4444', summary: 'All-out race or 40–60 min TT' },
    ],
    buildLiveFormula: (ctx) => {
      if (ctx.normalizedPower == null || ctx.ftpWatts == null || ctx.ftpWatts <= 0) return null;
      return `${r(ctx.normalizedPower)} W / ${r(ctx.ftpWatts)} W FTP = ${r(ctx.normalizedPower / ctx.ftpWatts, 2)}`;
    },
    getCoachingTakeaway: (value) => {
      if (value == null) return 'Requires power and FTP to compute.';
      if (value < 0.72) return 'Controlled aerobic intensity — great for recovery or low-stress base volume.';
      if (value < 0.85) return 'Solid endurance-to-tempo effort; sustainable for multi-hour rides with proper fueling.';
      if (value <= 1.0) return 'High-intensity session near threshold — schedule easy recovery within the next 24–48 hours.';
      return 'IF above 1.00 for a sustained effort can indicate your FTP may actually be higher than currently set!';
    },
  },

  tss: {
    key: 'tss',
    title: 'Training Stress Score (TSS)',
    shortLabel: 'TSS',
    category: 'load',
    shortTooltip: 'Total training load combining both duration and intensity (100 TSS = 1 hour all-out at FTP).',
    whatItMeasures:
      'Quantifies the total physiological dose of a ride. A 1-hour ride at 100% FTP equals exactly 100 TSS; a 2-hour easy Zone 2 ride is typically ~90–110 TSS.',
    whyItMatters:
      'TSS is the direct input to your Performance Management Chart (CTL Fitness, ATL Fatigue, and TSB Form), helping you build load steadily without burning out.',
    formulaText: 'TSS = (Duration_s × NP × IF) / (FTP × 3600) × 100',
    benchmarks: [
      { label: 'Low (<100)', min: 0, max: 100, color: '#3b82f6', summary: 'Recovery usually complete by next day' },
      { label: 'Medium (100–200)', min: 100, max: 200, color: '#10b981', summary: 'Some residual fatigue next day' },
      { label: 'High (200–300)', min: 200, max: 300, color: '#f59e0b', summary: 'Residual fatigue for 2+ days' },
      { label: 'Epic (300+)', min: 300, max: null, color: '#ef4444', summary: 'Deep fatigue; multi-day recovery needed' },
    ],
    buildLiveFormula: (ctx) => {
      if (ctx.tss == null) return null;
      if (ctx.tssSource === 'hr') {
        return `Estimated via hrTSS from Heart Rate & LTHR (${r(ctx.lthr)} bpm) = ${r(ctx.tss)} TSS`;
      }
      if (
        ctx.durationSec != null &&
        ctx.normalizedPower != null &&
        ctx.intensityFactor != null &&
        ctx.ftpWatts != null
      ) {
        return `(${Math.round(ctx.durationSec)}s × ${r(ctx.normalizedPower)}W × ${r(ctx.intensityFactor, 2)}) / (${r(ctx.ftpWatts)}W × 3600) × 100 = ${r(ctx.tss, 1)} TSS`;
      }
      return `TSS = ${r(ctx.tss, 1)}`;
    },
    getCoachingTakeaway: (value, ctx) => {
      if (value == null) return 'Add power or heart-rate data to compute training stress.';
      const mastersNote =
        ctx.age != null && ctx.age >= 60
          ? ` For ${getAgeBracket(ctx.age).label}, prioritize 48h recovery spacing between high-stress days (120+ TSS) and protein/sleep support.`
          : ctx.age != null && ctx.age >= 50
            ? ` For ${getAgeBracket(ctx.age).label}, pair big TSS sessions with an easy Z1/Z2 day to maximize adaptation.`
            : '';
      if (value < 80) return `Light training dose — easily repeatable day-to-day.${mastersNote}`;
      if (value < 150) return `Productive stimulus that builds fitness without excessive recovery debt.${mastersNote}`;
      if (value < 250) return `Big training day — prioritize carbs, protein, and sleep tonight.${mastersNote}`;
      return `Monster load! Pair this with an easy spin or rest day so your body actually absorbs the fitness gain.${mastersNote}`;
    },
  },

  variability_index: {
    key: 'variability_index',
    title: 'Variability Index (VI)',
    shortLabel: 'VI',
    category: 'pacing',
    shortTooltip: 'Measures how smooth vs. spiky your power output was (1.00 = perfectly steady).',
    whatItMeasures:
      'Divides Normalized Power by Average Power. Steady time trials and ergonomic trainer rides score 1.00–1.05; criteriums, sprints, and virtual pack races score 1.15–1.30+.',
    whyItMatters:
      'High VI burns glycogen faster and increases fatigue for the same average speed. Lowering VI on climbs and endurance rides saves huge energy.',
    formulaText: 'VI = Normalized Power / Average Power',
    benchmarks: [
      { label: 'Metronomic (1.00–1.05)', min: 1.0, max: 1.05, color: '#10b981', summary: 'TT / steady climb / ERG-like pacing' },
      { label: 'Rolling (1.05–1.12)', min: 1.05, max: 1.12, color: '#3b82f6', summary: 'Normal rolling terrain or structured intervals' },
      { label: 'Variable (1.12–1.20)', min: 1.12, max: 1.2, color: '#f59e0b', summary: 'Surgy group ride or punchy hills' },
      { label: 'Stochastic (1.20+)', min: 1.2, max: null, color: '#ef4444', summary: 'Hard race / repeated sprints & coasting' },
    ],
    buildLiveFormula: (ctx) => {
      if (ctx.normalizedPower == null || ctx.avgPower == null || ctx.avgPower <= 0) return null;
      return `${r(ctx.normalizedPower)} W NP / ${r(ctx.avgPower)} W Avg = ${r(ctx.normalizedPower / ctx.avgPower, 2)}`;
    },
    getCoachingTakeaway: (value) => {
      if (value == null) return 'Requires power data.';
      if (value <= 1.06) return 'Super smooth pacing — ideal for maximizing speed per watt on steady climbs and endurance rides.';
      if (value <= 1.14) return 'Moderate variability, typical of rolling Biketerra routes or interval sessions.';
      return 'Very punchy effort! If this was meant to be an endurance ride, try softening surges on short hills.';
    },
  },

  work_kj: {
    key: 'work_kj',
    title: 'Mechanical Work (kJ)',
    shortLabel: 'Work',
    category: 'power',
    shortTooltip: 'Total mechanical energy produced at the pedals — roughly 1:1 with total kcal burned.',
    whatItMeasures:
      'Exact kilojoules of mechanical work measured by your power meter. Because human cycling efficiency is ~22–25% and 1 kcal = 4.184 kJ, kJ nearly equals total calories burned!',
    whyItMatters:
      'Far more accurate than heart-rate calorie estimates. Great for dialing in on-bike carb fueling (e.g., aiming to replace 40–60% of kJ/hr on rides over 90 min).',
    formulaText: 'Work (kJ) = Σ(Power_i × Δt_i) / 1000',
    benchmarks: [
      { label: 'Light (<500 kJ)', min: 0, max: 500, color: '#64748b', summary: 'Short or easy ride' },
      { label: 'Moderate (500–1200 kJ)', min: 500, max: 1200, color: '#3b82f6', summary: 'Standard 1–2h workout' },
      { label: 'High (1200–2500 kJ)', min: 1200, max: 2500, color: '#10b981', summary: 'Big endurance or hard race' },
      { label: 'Huge (2500+ kJ)', min: 2500, max: null, color: '#f59e0b', summary: 'Major fueling & recovery day' },
    ],
    buildLiveFormula: (ctx) => {
      if (ctx.avgPower == null || ctx.durationSec == null) return null;
      const kj = (ctx.avgPower * ctx.durationSec) / 1000;
      return `${r(ctx.avgPower)} W × ${Math.round(ctx.durationSec)} s / 1000 = ${r(kj)} kJ (≈ ${r(kj)} kcal)`;
    },
    getCoachingTakeaway: (value) => {
      if (value == null) return 'Requires power data.';
      if (value >= 1200) return `At ~${Math.round(value)} kcal burned, make sure you refuel glycogen promptly after this ride.`;
      return `~${Math.round(value)} kcal of energy expenditure directly measured from your power stream.`;
    },
  },

  w_per_kg: {
    key: 'w_per_kg',
    title: 'Power-to-Weight (W/kg)',
    shortLabel: 'W/kg',
    category: 'power',
    shortTooltip: 'Watts produced per kilogram of rider weight — the #1 predictor of climbing speed.',
    whatItMeasures:
      'Normalizes power output by body mass. On gradients above 5%, gravity dominates aerodynamic drag, making W/kg the primary driver of speed.',
    whyItMatters:
      'Essential for virtual climbs (Alpe d’Huez, Ventoux, Stelvio) and comparing fitness across weight changes over a season.',
    formulaText: 'W/kg = Power (W) / Weight (kg)',
    benchmarks: [
      { label: 'Recreational (<2.5)', min: 0, max: 2.5, color: '#64748b', summary: 'Building foundational fitness' },
      { label: 'Strong Amateur (2.5–3.5)', min: 2.5, max: 3.5, color: '#3b82f6', summary: 'Solid club / fondos pace' },
      { label: 'Competitive (3.5–4.5)', min: 3.5, max: 4.5, color: '#10b981', summary: 'Fast racer / Cat 2–3 level' },
      { label: 'Elite (4.5+)', min: 4.5, max: null, color: '#f59e0b', summary: 'Top amateur / pro territory' },
    ],
    buildLiveFormula: (ctx, units) => {
      const watts = ctx.normalizedPower ?? ctx.avgPower;
      if (watts == null || ctx.weightKg == null || ctx.weightKg <= 0) return null;
      const displayWeight =
        units === 'imperial'
          ? `${r(ctx.weightKg, 1)} kg (${formatWeight(ctx.weightKg, 'imperial')})`
          : `${r(ctx.weightKg, 1)} kg`;
      return `${r(watts)} W / ${displayWeight} = ${r(watts / ctx.weightKg, 2)} W/kg`;
    },
    getCoachingTakeaway: (value, ctx) => {
      if (value == null) return 'Requires power and rider weight.';
      if (ctx.age != null && ctx.age >= 35) {
        const bracket = getAgeBracket(ctx.age);
        const evalRes = evaluatePowerProfileEntry(
          'ftp',
          ctx.normalizedPower ?? ctx.avgPower ?? null,
          ctx.weightKg ?? null,
          ctx.age,
          ctx.sex
        );
        if (evalRes.tier && evalRes.estimatedPercentile != null) {
          return `${value.toFixed(2)} W/kg — graded against ${bracket.label}, that sits in the "${evalRes.tier.label}" tier (~${evalRes.estimatedPercentile}th percentile for your age bracket).`;
        }
      }
      return `${value.toFixed(2)} W/kg for this ride. Improving FTP raises both flat speed and climbing W/kg simultaneously.`;
    },
  },

  eftp: {
    key: 'eftp',
    title: 'Estimated FTP (eFTP)',
    shortLabel: 'eFTP',
    category: 'power',
    shortTooltip: 'Automatic FTP estimate derived from your best sustained 20-minute power effort.',
    whatItMeasures:
      'Estimates your Functional Threshold Power from your maximal 20-minute mean power using the standard 95% conversion factor (requires rides ≥ 20 min).',
    whyItMatters:
      'Automatically spots breakthroughs during races or hard climbs without needing a formal FTP test, keeping your training zones accurate.',
    formulaText: 'eFTP = Best_20min_Power × 0.95',
    benchmarks: [
      { label: 'Below Current FTP', min: 0, max: 0.95, color: '#64748b', summary: 'Sub-maximal ride (normal for endurance)' },
      { label: 'Near Current FTP', min: 0.95, max: 1.0, color: '#3b82f6', summary: 'Confirms current threshold' },
      { label: 'Breakthrough! (>100%)', min: 1.0, max: null, color: '#10b981', summary: 'Consider updating your profile FTP' },
    ],
    buildLiveFormula: (ctx) => {
      if (ctx.best20mPower == null) return null;
      return `${r(ctx.best20mPower)} W (20m peak) × 0.95 = ${r(ctx.best20mPower * 0.95)} W eFTP`;
    },
    getCoachingTakeaway: (value, ctx) => {
      if (value == null) return 'Ride must be at least 20 minutes with power data to estimate eFTP.';
      if (ctx.ftpWatts != null && value > ctx.ftpWatts + 3) {
        return `Breakthrough detected! Your ride eFTP (${Math.round(value)} W) beats your set FTP (${Math.round(ctx.ftpWatts)} W) — consider logging a new profile snapshot.`;
      }
      return `Ride eFTP of ${Math.round(value)} W. Only all-out 20+ minute efforts are expected to match or exceed your true FTP.`;
    },
  },

  avg_hr: {
    key: 'avg_hr',
    title: 'Average Heart Rate',
    shortLabel: 'Avg HR',
    category: 'cardio',
    shortTooltip: 'Mean cardiovascular response in beats per minute across the workout.',
    whatItMeasures:
      'Reflects internal cardiovascular strain. Unlike power (external work), HR responds to heat, hydration, caffeine, fatigue, and aerobic fitness.',
    whyItMatters:
      'Comparing HR against Power (via Efficiency Factor and Decoupling) reveals whether your body is adapting well or fighting fatigue/heat.',
    formulaText: 'Avg HR = Σ(HR_i) / N',
    benchmarks: [
      { label: 'Easy (<81% LTHR)', min: 0, max: 0.81, color: '#64748b', summary: 'Low cardiac load' },
      { label: 'Aerobic (81–89%)', min: 0.81, max: 0.89, color: '#3b82f6', summary: 'Sweet spot for mitochondrial growth' },
      { label: 'Tempo (89–94%)', min: 0.89, max: 0.94, color: '#10b981', summary: 'Sustained aerobic strain' },
      { label: 'Threshold+ (94%+)', min: 0.94, max: null, color: '#ef4444', summary: 'High cardiovascular demand' },
    ],
    buildLiveFormula: (ctx) => {
      if (ctx.avgHr == null) return null;
      const lthrPart =
        ctx.lthr != null && ctx.lthr > 0
          ? ` (${r((ctx.avgHr / ctx.lthr) * 100, 1)}% of ${r(ctx.lthr)} bpm LTHR)`
          : '';
      const maxPart = ctx.maxHr != null ? `, Peak ${r(ctx.maxHr)} bpm` : '';
      return `Avg HR = ${r(ctx.avgHr)} bpm${lthrPart}${maxPart}`;
    },
    getCoachingTakeaway: (value, ctx) => {
      if (value == null) return 'No heart rate monitor data recorded in this FIT file.';
      if (ctx.lthr != null && value / ctx.lthr > 0.95) {
        return 'Very high average cardiac load — ensure good indoor fan cooling and hydration.';
      }
      return 'Watch how your HR trends relative to power across weeks — lower HR at the same watts is classic aerobic improvement.';
    },
  },

  efficiency_factor: {
    key: 'efficiency_factor',
    title: 'Efficiency Factor (EF)',
    shortLabel: 'EF',
    category: 'cardio',
    shortTooltip: 'Watts produced per heartbeat (NP ÷ Avg HR) — tracks aerobic engine efficiency over time.',
    whatItMeasures:
      'Compares external output (Normalized Power) to internal cost (Average Heart Rate). Rising EF across similar rides proves you are producing more watts per beat.',
    whyItMatters:
      'Often improves weeks before FTP rises! It is one of the cleanest long-term indicators of aerobic base fitness.',
    formulaText: 'EF = Normalized Power / Average HR',
    benchmarks: [
      { label: 'Building (<1.2)', min: 0, max: 1.2, color: '#64748b', summary: 'Early base or high-heat indoor session' },
      { label: 'Solid (1.2–1.6)', min: 1.2, max: 1.6, color: '#3b82f6', summary: 'Healthy club-level aerobic efficiency' },
      { label: 'Strong (1.6–2.0)', min: 1.6, max: 2.0, color: '#10b981', summary: 'High-output aerobic engine' },
      { label: 'Elite (2.0+)', min: 2.0, max: null, color: '#f59e0b', summary: 'Exceptional watts per heartbeat' },
    ],
    buildLiveFormula: (ctx) => {
      if (ctx.normalizedPower == null || ctx.avgHr == null || ctx.avgHr <= 0) return null;
      return `${r(ctx.normalizedPower)} W NP / ${r(ctx.avgHr)} bpm = ${r(ctx.normalizedPower / ctx.avgHr, 2)} W/bpm`;
    },
    getCoachingTakeaway: (value) => {
      if (value == null) return 'Requires both power and heart rate data.';
      return `EF of ${value.toFixed(2)} W/bpm. Track this across steady Z2/Z3 rides over 30–90 days — an upward slope means your aerobic base is growing.`;
    },
  },

  aerobic_decoupling: {
    key: 'aerobic_decoupling',
    title: 'Aerobic Decoupling (Pa:Hr)',
    shortLabel: 'Decoupling',
    category: 'cardio',
    shortTooltip: 'Cardiac drift from the 1st half to the 2nd half of the ride (<5% means strong aerobic endurance).',
    whatItMeasures:
      'Measures how much your Efficiency Factor (NP/HR) drops in the second half of a ride compared to the first half. Positive values mean HR drifted up or power faded.',
    whyItMatters:
      'On steady endurance rides (60+ min), decoupling under 5% signals you have mastered that duration/intensity and are ready to extend duration or step up intensity.',
    formulaText: 'Pa:Hr (%) = ((EF_1stHalf − EF_2ndHalf) / EF_1stHalf) × 100',
    benchmarks: [
      { label: 'Coupled (<5%)', min: -10, max: 5, color: '#10b981', summary: 'Strong aerobic durability' },
      { label: 'Moderate Drift (5–8%)', min: 5, max: 8, color: '#f59e0b', summary: 'Mild fatigue, heat, or hydration drift' },
      { label: 'High Drift (>8%)', min: 8, max: null, color: '#ef4444', summary: 'Significant cardiac drift / fading endurance' },
    ],
    buildLiveFormula: (ctx) => {
      if (ctx.efFirstHalf == null || ctx.efSecondHalf == null || ctx.efFirstHalf <= 0) return null;
      const pct = ((ctx.efFirstHalf - ctx.efSecondHalf) / ctx.efFirstHalf) * 100;
      return `((${r(ctx.efFirstHalf, 2)} − ${r(ctx.efSecondHalf, 2)}) / ${r(ctx.efFirstHalf, 2)}) × 100 = ${r(pct, 1)}%`;
    },
    getCoachingTakeaway: (value) => {
      if (value == null) return 'Requires power + HR on a ride of at least 20 minutes.';
      if (value < 5) return 'Rock-solid aerobic coupling (<5%)! Your cardiovascular system stayed stable from start to finish.';
      if (value < 8) return 'Mild cardiac drift — check indoor cooling, fan airflow, and fluid/carb intake in the second half.';
      return 'Noticeable decoupling (>8%). Common on hard races, long climbs, or indoor rides when overheating or under-fueled.';
    },
  },

  avg_draft_pct: {
    key: 'avg_draft_pct',
    title: 'Draft % (Biketerra)',
    shortLabel: 'Draft',
    category: 'pacing',
    shortTooltip: 'Aerodynamic drag reduction saved by riding in a virtual slipstream on Biketerra.',
    whatItMeasures:
      'Biketerra logs real-time aerodynamic drafting percentage when riding behind other cyclists or pacer bots. Higher draft % lets you hold pack speed for fewer watts.',
    whyItMatters:
      'Explains why a fast group ride felt easier (or why you held a faster speed at the same wattage) and helps sharpen pack positioning skills.',
    formulaText: 'Avg Draft % = mean(Draft_i) across ride',
    benchmarks: [
      { label: 'Solo (<5%)', min: 0, max: 5, color: '#64748b', summary: 'Mostly solo in the wind' },
      { label: 'Light Pack (5–15%)', min: 5, max: 15, color: '#3b82f6', summary: 'Occasional wheel-sucking' },
      { label: 'Strong Draft (15–30%)', min: 15, max: 30, color: '#10b981', summary: 'Efficient group/pacer riding' },
      { label: 'Peloton Pro (30%+)', min: 30, max: null, color: '#a855f7', summary: 'Deep in the slipstream' },
    ],
    buildLiveFormula: (ctx) => {
      if (ctx.value == null) return null;
      const timePart =
        ctx.draftingPctOfRide != null ? ` · Drafting ${r(ctx.draftingPctOfRide, 0)}% of ride` : '';
      const powerPart =
        ctx.avgPowerDrafting != null && ctx.avgPowerSolo != null
          ? ` (${r(ctx.avgPowerDrafting)} W in draft vs. ${r(ctx.avgPowerSolo)} W solo)`
          : '';
      return `Avg Draft = ${r(ctx.value, 1)}%${timePart}${powerPart}`;
    },
    getCoachingTakeaway: (value) => {
      if (value == null) return 'No Biketerra draft stream detected in this FIT file (solo or non-Biketerra ride).';
      if (value < 5) return 'Almost entirely solo in the wind — every bit of speed came straight from your legs.';
      return `You averaged ${value.toFixed(1)}% draft savings! Great slipstream efficiency — compare drafting vs. solo wattage to see how much energy the pack saved you.`;
    },
  },

  ctl: {
    key: 'ctl',
    title: 'Fitness (CTL)',
    shortLabel: 'Fitness (CTL)',
    category: 'load',
    shortTooltip: 'Chronic Training Load — 42-day exponentially weighted average of daily TSS.',
    whatItMeasures:
      'Models your long-term aerobic fitness base built over the past ~6 weeks. Higher CTL means your body is adapted to handle bigger weekly training loads.',
    whyItMatters:
      'Aim for a sustainable ramp rate of +3 to +7 CTL points per week during build blocks to avoid overtraining.',
    formulaText: 'CTL_today = CTL_yesterday + (TSS_today − CTL_yesterday) / 42',
    benchmarks: [
      { label: 'Base (<35)', min: 0, max: 35, color: '#64748b', summary: 'Recreational / returning from break' },
      { label: 'Fit (35–60)', min: 35, max: 60, color: '#3b82f6', summary: 'Consistent 5–8 hr/wk cyclist' },
      { label: 'Strong (60–90)', min: 60, max: 90, color: '#10b981', summary: 'Dedicated racer / high volume' },
      { label: 'Peak (90+)', min: 90, max: null, color: '#f59e0b', summary: 'Elite endurance load' },
    ],
    buildLiveFormula: (ctx) => {
      if (ctx.ctl == null) return null;
      return `42-day EWMA Fitness = ${r(ctx.ctl, 1)} TSS/day`;
    },
    getCoachingTakeaway: (value, ctx) => {
      if (value == null) return 'Import rides to compute your Fitness (CTL) curve.';
      if (ctx.age != null && ctx.age >= 60) {
        return `Your chronic training load is ${value.toFixed(1)} TSS/day. For ${getAgeBracket(ctx.age).label} cyclists, a gentle ramp of +2 to +4 CTL/week with a recovery week every 3rd week builds durable fitness without overreaching.`;
      }
      return `Your chronic training load is ${value.toFixed(1)} TSS/day. Consistency beats hero weeks — aim for smooth, steady progression.`;
    },
  },

  atl: {
    key: 'atl',
    title: 'Fatigue (ATL)',
    shortLabel: 'Fatigue (ATL)',
    category: 'load',
    shortTooltip: 'Acute Training Load — 7-day exponentially weighted average of daily TSS.',
    whatItMeasures:
      'Captures short-term fatigue accumulated over the past week. Responds rapidly to big rides and drops quickly during recovery days.',
    whyItMatters:
      'Compare ATL against CTL (via TSB Form) to know whether you are absorbing a productive overload or risking burnout.',
    formulaText: 'ATL_today = ATL_yesterday + (TSS_today − ATL_yesterday) / 7',
    benchmarks: [
      { label: 'Light (<40)', min: 0, max: 40, color: '#3b82f6', summary: 'Low acute fatigue' },
      { label: 'Moderate (40–75)', min: 40, max: 75, color: '#10b981', summary: 'Normal training fatigue' },
      { label: 'Heavy (75–110)', min: 75, max: 110, color: '#f59e0b', summary: 'Hard overload block' },
      { label: 'Very High (110+)', min: 110, max: null, color: '#ef4444', summary: 'Deep acute fatigue; recovery soon' },
    ],
    buildLiveFormula: (ctx) => {
      if (ctx.atl == null) return null;
      return `7-day EWMA Fatigue = ${r(ctx.atl, 1)} TSS/day`;
    },
    getCoachingTakeaway: (value, ctx) => {
      if (value == null) return 'Import rides to compute Fatigue (ATL).';
      if (ctx.ctl != null && value > ctx.ctl * 1.4) {
        return 'Acute fatigue is running well above your chronic base — plan an easy recovery day soon to lock in adaptations.';
      }
      return 'Short-term fatigue is well-matched to your underlying fitness base.';
    },
  },

  tsb: {
    key: 'tsb',
    title: 'Form (TSB)',
    shortLabel: 'Form (TSB)',
    category: 'load',
    shortTooltip: 'Training Stress Balance (Fitness − Fatigue) — shows readiness to race vs. productive training overload.',
    whatItMeasures:
      'The difference between long-term Fitness (CTL) and short-term Fatigue (ATL). Negative values mean you are actively building load; slightly positive values mean you are peaked and fresh.',
    whyItMatters:
      'Guides daily training decisions: train hard in the Optimal zone (−10 to −30), taper into Fresh (+5 to +25) for A-races or FTP tests, and avoid lingering below −30.',
    formulaText: 'TSB_today = CTL_yesterday − ATL_yesterday',
    benchmarks: [
      { label: 'High Risk (<-30)', min: null, max: -30, color: '#ef4444', summary: 'Overreaching — schedule recovery' },
      { label: 'Optimal Build (-30 to -10)', min: -30, max: -10, color: '#10b981', summary: 'Productive fitness-building zone' },
      { label: 'Gray Zone (-10 to +5)', min: -10, max: 5, color: '#94a3b8', summary: 'Maintenance / transitioning' },
      { label: 'Fresh / Race Ready (+5 to +25)', min: 5, max: 25, color: '#3b82f6', summary: 'Tapered & primed for peak efforts' },
      { label: 'Transition (>+25)', min: 25, max: null, color: '#f59e0b', summary: 'Very rested; risk of detraining if prolonged' },
    ],
    buildLiveFormula: (ctx) => {
      if (ctx.ctl == null || ctx.atl == null || ctx.tsb == null) return null;
      return `${r(ctx.ctl, 1)} CTL − ${r(ctx.atl, 1)} ATL ≈ ${ctx.tsb >= 0 ? '+' : ''}${r(ctx.tsb, 1)} TSB`;
    },
    getCoachingTakeaway: (value, ctx) => {
      if (value == null) return 'Import rides to track Training Stress Balance.';
      const mastersTip =
        ctx.age != null && ctx.age >= 60
          ? ` (${getAgeBracket(ctx.age).label} riders typically thrive keeping TSB above −20 during build blocks.)`
          : '';
      if (value < -30) return `High fatigue alert (< −30)! Take 1–2 recovery days so you don’t dig into overtraining.${mastersTip}`;
      if (value <= -10) return `You’re right in the Optimal Build zone (−10 to −30) — great sweet spot for steady fitness growth.${mastersTip}`;
      if (value <= 5) return `Balanced / Gray Zone — ready for either a solid workout or tapering further toward a peak test.${mastersTip}`;
      if (value <= 25) return `Fresh & race-ready (+5 to +25)! Ideal window for an FTP test, virtual race, or PR climb attempt.${mastersTip}`;
      return `Very fresh (> +25) — great after a recovery week, and time to ramp training back up.${mastersTip}`;
    },
  },

  avg_cadence: {
    key: 'avg_cadence',
    title: 'Average Cadence',
    shortLabel: 'Cadence',
    category: 'ride',
    shortTooltip: 'Average pedaling speed in revolutions per minute (non-zero pedaling time).',
    whatItMeasures:
      'Tracks how fast you spin the cranks while pedaling. Higher cadence shifts work slightly toward the cardiovascular system; lower cadence loads muscular torque.',
    whyItMatters:
      'Most cyclists self-select 80–95 rpm on flats and 70–85 rpm on steep climbs. Watching cadence fade late in a climb is an early sign of muscular fatigue.',
    formulaText: 'Avg Cadence = mean(Cadence_i where Cadence_i > 0)',
    benchmarks: [
      { label: 'Low Torque (<75 rpm)', min: 0, max: 75, color: '#f59e0b', summary: 'High muscular force / steep climbing' },
      { label: 'Sweet Spot (75–95 rpm)', min: 75, max: 95, color: '#10b981', summary: 'Efficient all-around cadence' },
      { label: 'High Spin (95+ rpm)', min: 95, max: null, color: '#3b82f6', summary: 'Fast leg speed / aerobic spin' },
    ],
    buildLiveFormula: (ctx) => {
      if (ctx.value == null) return null;
      return `Active Pedaling Mean = ${r(ctx.value)} rpm`;
    },
    getCoachingTakeaway: (value) => {
      if (value == null) return 'No cadence data recorded in this workout.';
      if (value < 75) return 'Low average cadence — great for torque work or steep climbs, though spinning a lighter gear can save your legs on long rides.';
      if (value <= 95) return 'Right in the classic 75–95 rpm efficiency window.';
      return 'High leg speed — smooth neuromuscular spin.';
    },
  },

  avg_speed: {
    key: 'avg_speed',
    title: 'Average Speed',
    shortLabel: 'Avg Speed',
    category: 'ride',
    shortTooltip: 'Average virtual speed across the workout, dynamically converted to km/h or mph.',
    whatItMeasures:
      'On Biketerra, virtual speed is computed from your wattage, rider weight, road gradient, and aerodynamic drafting.',
    whyItMatters:
      'Great for gauging pacing on specific routes and seeing the real speed payoff of drafting or higher W/kg on climbs.',
    formulaText: 'Avg Speed = Total Distance / Moving Time',
    benchmarks: [
      { label: 'Climbing / Easy', min: 0, max: 24, color: '#64748b', summary: 'Hilly route or easy spin' },
      { label: 'Endurance Pace', min: 24, max: 32, color: '#3b82f6', summary: 'Steady solo rolling pace' },
      { label: 'Fast Group / Race', min: 32, max: null, color: '#10b981', summary: 'Fast flats or peloton draft' },
    ],
    buildLiveFormula: (ctx, units) => {
      if (ctx.distanceM == null || ctx.durationSec == null || ctx.durationSec <= 0) return null;
      return `${formatDistance(ctx.distanceM, units)} / ${formatDuration(ctx.durationSec)} = ${formatSpeed(ctx.distanceM / ctx.durationSec, units)}`;
    },
    getCoachingTakeaway: () =>
      'Remember that elevation and drafting dramatically swing speed — always pair speed with Power and Elevation Gain.',
  },

  elevation_gain: {
    key: 'elevation_gain',
    title: 'Elevation Gain',
    shortLabel: 'Elevation',
    category: 'ride',
    shortTooltip: 'Total vertical ascent climbed along the virtual route.',
    whatItMeasures:
      'Cumulative positive elevation change across the workout (smoothed slightly to filter barometric/GPS micro-jitter).',
    whyItMatters:
      'Tracks climbing volume across weeks and helps contextualize slower average speeds or lower cadences.',
    formulaText: 'Elevation Gain = Σ max(0, Alt_i − Alt_{i−1})',
    benchmarks: [
      { label: 'Flat (<1,000 ft / 300 m)', min: 0, max: 300, color: '#64748b', summary: 'Flat / gently rolling' },
      { label: 'Hilly (1,000–3,300 ft / 300–1000 m)', min: 300, max: 1000, color: '#3b82f6', summary: 'Rolling climbs' },
      { label: 'Mountain (3,300+ ft / 1000+ m)', min: 1000, max: null, color: '#f59e0b', summary: 'Major alpine climbing day' },
    ],
    buildLiveFormula: (ctx, units) => {
      if (ctx.elevationGainM == null) return null;
      const distPart =
        ctx.distanceM != null && ctx.distanceM > 0
          ? ` (${((ctx.elevationGainM / ctx.distanceM) * 100).toFixed(1)}% avg climb-to-distance)`
          : '';
      return `Total Ascent = ${formatElevation(ctx.elevationGainM, units)}${distPart}`;
    },
    getCoachingTakeaway: () =>
      'Climbing builds sustained threshold strength — check W/kg and Power Zone distribution on big vertical days.',
  },

  vo2max: {
    key: 'vo2max',
    title: 'Estimated VO2 Max',
    shortLabel: 'VO2 Max',
    category: 'cardio',
    shortTooltip:
      'Maximum rate of oxygen your body can use during intense exercise (mL/kg/min) — the gold-standard longevity & aerobic ceiling metric.',
    whatItMeasures:
      'Estimates your maximal aerobic oxygen uptake in milliliters of O₂ per kilogram of body weight per minute. In cycling, your best sustained 5-minute power (W/kg) strongly correlates with lab-tested VO2 max.',
    whyItMatters:
      'VO2 max sets the ceiling of your aerobic engine and is one of the strongest physiological predictors of long-term cardiovascular health and endurance performance across every age decade.',
    formulaText: 'VO2max ≈ 10.8 × (Best_5min_Power / Weight_kg) + 7.0',
    benchmarks: [
      { label: 'Fair (<30)', min: 0, max: 30, color: '#64748b', summary: 'Foundational aerobic capacity' },
      { label: 'Good (30–40)', min: 30, max: 40, color: '#3b82f6', summary: 'Healthy active adult / strong Masters base' },
      { label: 'Excellent (40–52)', min: 40, max: 52, color: '#10b981', summary: 'Fit endurance cyclist / top Masters tier' },
      { label: 'Superior (52+)', min: 52, max: null, color: '#a855f7', summary: 'High-performance aerobic ceiling' },
    ],
    buildLiveFormula: (ctx, units) => {
      if (ctx.value == null) return null;
      const wtLabel =
        ctx.weightKg != null
          ? units === 'imperial'
            ? `${formatWeight(ctx.weightKg, 'imperial')} (${r(ctx.weightKg, 1)} kg)`
            : `${r(ctx.weightKg, 1)} kg`
          : '';
      if (ctx.vo2MaxSource === '5m_power' && ctx.best5mPower != null && ctx.weightKg && ctx.weightKg > 0) {
        const wkg = ctx.best5mPower / ctx.weightKg;
        return `10.8 × (${r(ctx.best5mPower)} W / ${wtLabel} = ${r(wkg, 2)} W/kg) + 7.0 = ${r(ctx.value, 1)} mL/kg/min`;
      }
      if (ctx.vo2MaxSource === 'ftp' && ctx.ftpWatts != null && ctx.weightKg && ctx.weightKg > 0) {
        const mapW = ctx.ftpWatts / 0.8;
        return `10.8 × (${r(mapW)} W est. MAP / ${wtLabel}) + 7.0 = ${r(ctx.value, 1)} mL/kg/min`;
      }
      if (ctx.vo2MaxSource === 'hr_ratio' && ctx.maxHr != null && ctx.restingHr != null && ctx.restingHr > 0) {
        return `15.3 × (${r(ctx.maxHr)} MaxHR / ${r(ctx.restingHr)} Awake RHR) = ${r(ctx.value, 1)} mL/kg/min`;
      }
      return `Est. VO2 Max = ${r(ctx.value, 1)} mL/kg/min`;
    },
    getCoachingTakeaway: (value, ctx) => {
      if (value == null) return 'Record at least one 5-minute power effort (with rider weight set) to estimate cycling VO2 max.';
      const rating = evaluateVo2Max(value, ctx.age, ctx.sex);
      if (rating) {
        return `At ${value.toFixed(1)} mL/kg/min, you rate "${rating.tierLabel}" (${rating.percentileHint}) for ${rating.ageGroupLabel} (Cooper/FRIEND norms). Note: sub-maximal rides underestimate true VO2 max — a hard 5-minute climb or interval block gives the sharpest reading.`;
      }
      return `Estimated VO2 max of ${value.toFixed(1)} mL/kg/min. Set your Birth Year & Sex in Profile for age-graded longevity percentiles.`;
    },
  },

  bikescore: {
    key: 'bikescore',
    title: 'BikeScore (Skiba CP Stress)',
    shortLabel: 'BikeScore',
    category: 'load',
    shortTooltip:
      'Dr. Philip Skiba’s Critical Power stress score using exponentially weighted xPower — the CP-based sibling of Coggan TSS.',
    whatItMeasures:
      'Quantifies ride physiological load relative to your Critical Power (CP) instead of FTP, using xPower (25s exponential moving average, 4th-power weighted) to better track rapid metabolic responses.',
    whyItMatters:
      'Comparing BikeScore side-by-side with TSS reveals whether your FTP and Critical Power tell the same story — big divergences mean your CP or FTP needs calibration.',
    formulaText: 'BikeScore = (xPower / CP)² × Hours × 100',
    benchmarks: [
      { label: 'Low (<100)', min: 0, max: 100, color: '#3b82f6', summary: 'Easy / recoverable load' },
      { label: 'Medium (100–200)', min: 100, max: 200, color: '#10b981', summary: 'Solid aerobic stimulus' },
      { label: 'High (200–300)', min: 200, max: 300, color: '#f59e0b', summary: 'Multi-day recovery load' },
      { label: 'Epic (300+)', min: 300, max: null, color: '#ef4444', summary: 'Deep metabolic fatigue' },
    ],
    buildLiveFormula: (ctx) => {
      if (ctx.xPower == null || ctx.cpWatts == null || ctx.cpWatts <= 0 || ctx.durationSec == null) {
        return null;
      }
      const hrs = ctx.durationSec / 3600;
      return `(${r(ctx.xPower)} W xPower / ${r(ctx.cpWatts)} W CP)² × ${hrs.toFixed(2)} hr × 100 = ${r(ctx.value, 1)}`;
    },
    getCoachingTakeaway: (value, ctx) => {
      if (value == null) return 'Requires 1Hz power data to compute xPower and BikeScore.';
      const tssDiff = ctx.tss != null ? Math.round(value - ctx.tss) : null;
      const diffNote =
        tssDiff != null && Math.abs(tssDiff) >= 5
          ? ` BikeScore is ${tssDiff > 0 ? `+${tssDiff}` : tssDiff} vs. Coggan TSS (${Math.round(ctx.tss!)}), reflecting the difference between your CP (${Math.round(ctx.cpWatts ?? 0)} W) and FTP.`
          : ' Closely tracks your Coggan TSS, confirming consistent CP & FTP calibration.';
      return `BikeScore of ${Math.round(value)}.${diffNote}`;
    },
  },

  w_prime_bal: {
    key: 'w_prime_bal',
    title: "W'bal (Anaerobic Battery)",
    shortLabel: "W'bal",
    category: 'pacing',
    shortTooltip:
      'Minimum remaining anaerobic energy reserve (W′) during the ride — shows how deeply you burned your matches above Critical Power.',
    whatItMeasures:
      'Tracks your finite anaerobic energy tank (W′, in kJ) second-by-second using Skiba’s differential model: every watt above CP drains the tank; easing below CP exponentially recharges it.',
    whyItMatters:
      'Explains why legs suddenly "blow up" on a steep climb even when average power looks modest — hitting <20% W′bal means you emptied your anaerobic matches.',
    formulaText: "Drain (P > CP): W'bal − (P − CP)·Δt  |  Recharge: τ = 546·e^(−0.01·D_CP) + 316",
    benchmarks: [
      { label: 'Full Tank (80–100%)', min: 80, max: null, color: '#10b981', summary: 'Purely aerobic / steady ride' },
      { label: 'Moderate Dip (50–80%)', min: 50, max: 80, color: '#3b82f6', summary: 'Controlled surges or climbs' },
      { label: 'Deep Dig (20–50%)', min: 20, max: 50, color: '#f59e0b', summary: 'Hard threshold / VO2 efforts' },
      { label: 'Empty (<20%)', min: 0, max: 20, color: '#ef4444', summary: 'Near-maximal anaerobic depletion' },
    ],
    buildLiveFormula: (ctx) => {
      if (ctx.minWBalPct == null || ctx.wPrimeKj == null || ctx.cpWatts == null) return null;
      return `Min W'bal = ${r(ctx.minWBalPct, 0)}% of ${r(ctx.wPrimeKj, 1)} kJ tank (CP = ${r(ctx.cpWatts)} W)`;
    },
    getCoachingTakeaway: (value) => {
      if (value == null) return 'Requires 1Hz power data to simulate W′bal.';
      if (value >= 80) return 'You stayed solidly aerobic — plenty of matches left in the tank!';
      if (value >= 50) return 'Controlled anaerobic efforts — you burned a few matches and recharged smoothly.';
      if (value >= 20) return 'Deep anaerobic dig — check the W′bal trace on the 1Hz chart to see which climb or kick drained the tank.';
      return 'Near-total W′ depletion (<20%)! That was a true maximal effort — prioritize recovery before your next hard session.';
    },
  },

  acwr: {
    key: 'acwr',
    title: 'Acute:Chronic Workload Ratio (ACWR)',
    shortLabel: 'ACWR',
    category: 'load',
    shortTooltip:
      'Ratio of 7-day Fatigue (ATL) to 42-day Fitness (CTL) — tracks whether your recent load spike is safe or injury-prone.',
    whatItMeasures:
      'Divides acute 7-day load (ATL) by chronic 42-day load (CTL). Values between 0.8 and 1.3 represent the proven "sweet spot" for progressive adaptation without overtraining.',
    whyItMatters:
      'Sports-injury research (Gabbett et al.) shows that spiking ACWR above 1.5 sharply raises the risk of soft-tissue injury, illness, and burnout.',
    formulaText: 'ACWR = ATL (7-day) / CTL (42-day)',
    benchmarks: [
      { label: 'Undertraining (<0.8)', min: 0, max: 0.8, color: '#64748b', summary: 'Deload / recovery week or detraining' },
      { label: 'Sweet Spot (0.8–1.3)', min: 0.8, max: 1.3, color: '#10b981', summary: 'Optimal progressive fitness building' },
      { label: 'Caution (1.3–1.5)', min: 1.3, max: 1.5, color: '#f59e0b', summary: 'Steep overload — monitor sleep & HRV' },
      { label: 'High Risk (1.5+)', min: 1.5, max: null, color: '#ef4444', summary: 'Elevated injury & overreaching risk' },
    ],
    buildLiveFormula: (ctx) => {
      if (ctx.atl == null || ctx.ctl == null || ctx.ctl <= 0) return null;
      return `${r(ctx.atl, 1)} ATL / ${r(ctx.ctl, 1)} CTL = ${r(ctx.atl / ctx.ctl, 2)}`;
    },
    getCoachingTakeaway: (value, ctx) => {
      if (value == null) return 'Requires at least ~10 CTL of ride history (2–3 weeks) for a meaningful ratio.';
      const mastersCap = ctx.age != null && ctx.age >= 60 ? 1.3 : 1.5;
      if (value < 0.8) return 'Low acute-to-chronic ratio — normal during a recovery week, or a cue to build steady volume.';
      if (value <= mastersCap) return 'Right inside the sweet spot! Your short-term load is well-supported by your chronic fitness base.';
      if (value <= 1.5) return 'Moderately elevated load spike — keep your next 1–2 rides in easy Zone 2 and watch morning HRV.';
      return 'ACWR above 1.5 signals a sharp training spike — back off for 2–3 days to protect joints and lock in fitness.';
    },
  },

  ctl_ramp: {
    key: 'ctl_ramp',
    title: 'CTL Ramp Rate (Weekly Fitness Climb)',
    shortLabel: 'Ramp Rate',
    category: 'load',
    shortTooltip:
      'How many CTL points your 42-day Fitness gained (or lost) over the past 7 days.',
    whatItMeasures:
      'Measures the slope of your Fitness curve (CTL_today − CTL_7_days_ago). Sustainable build blocks typically climb +3 to +7 pts/week (+2 to +4 for Masters 60+).',
    whyItMatters:
      'Climbing faster than +8 pts/week for consecutive weeks is one of the earliest warning signs of impending fatigue or burnout.',
    formulaText: 'Ramp Rate = CTL_today − CTL_(today − 7d)',
    benchmarks: [
      { label: 'Deload (<0)', min: null, max: 0, color: '#64748b', summary: 'Tapering or recovery week' },
      { label: 'Steady Build (0–5)', min: 0, max: 5, color: '#10b981', summary: 'Sustainable aerobic progression' },
      { label: 'Aggressive (5–8)', min: 5, max: 8, color: '#f59e0b', summary: 'Fast build — plan a recovery week soon' },
      { label: 'Too Steep (8+)', min: 8, max: null, color: '#ef4444', summary: 'Overreaching risk — ease back' },
    ],
    buildLiveFormula: (ctx) => {
      if (ctx.ctlRampRate == null) return null;
      return `7-Day CTL Change = ${ctx.ctlRampRate >= 0 ? '+' : ''}${r(ctx.ctlRampRate, 1)} pts/wk`;
    },
    getCoachingTakeaway: (value, ctx) => {
      if (value == null) return 'Log at least 7 days of training to measure weekly CTL ramp rate.';
      const mastersLimit = ctx.age != null && ctx.age >= 60 ? 5 : 8;
      if (value < 0) return 'Negative ramp — great during a planned recovery week or taper.';
      if (value <= mastersLimit) return 'Healthy, sustainable weekly fitness climb.';
      return `Ramping at +${value.toFixed(1)} pts/wk is aggressive${ctx.age != null && ctx.age >= 60 ? ' for Masters 60+' : ''} — schedule an easy week every 3rd week so adaptation catches up.`;
    },
  },

  hrr_60s: {
    key: 'hrr_60s',
    title: 'Heart-Rate Recovery (HRR 60s)',
    shortLabel: 'HRR 60s',
    category: 'cardio',
    shortTooltip:
      'How many beats per minute your heart rate drops in the first 60 seconds after your hardest effort.',
    whatItMeasures:
      'Scans the 1Hz heart-rate trace for your largest 60-second recovery drop after an elevated effort (e.g., easing into a cool-down or cresting a climb).',
    whyItMatters:
      'Fast 1-minute HR recovery reflects strong parasympathetic ("vagal") reactivation — one of the strongest clinical markers of cardiovascular fitness and longevity.',
    formulaText: 'HRR_60s = Peak_HR(t) − HR(t + 60s)',
    benchmarks: [
      { label: 'Slow (<12 bpm)', min: 0, max: 12, color: '#ef4444', summary: 'Fatigued, overheated, or no cool-down recorded' },
      { label: 'Fair (12–20 bpm)', min: 12, max: 20, color: '#f59e0b', summary: 'Normal baseline recovery' },
      { label: 'Good (20–30 bpm)', min: 20, max: 30, color: '#3b82f6', summary: 'Healthy aerobic vagal tone' },
      { label: 'Strong (30+ bpm)', min: 30, max: null, color: '#10b981', summary: 'Fast, resilient cardiovascular recovery' },
    ],
    buildLiveFormula: (ctx) => {
      if (ctx.hrrPeakHr == null || ctx.hrrRecoveryHr == null) return null;
      return `${r(ctx.hrrPeakHr)} bpm → ${r(ctx.hrrRecoveryHr)} bpm in 60s = −${r(ctx.hrrPeakHr - ctx.hrrRecoveryHr)} bpm`;
    },
    getCoachingTakeaway: (value) => {
      if (value == null) return 'Requires a 1Hz HR stream with at least 60s of recovery after a hard effort (add a 3–5 min spin-down!).';
      if (value >= 30) return `−${Math.round(value)} bpm in 60 seconds is strong parasympathetic recovery — a great sign of heart fitness and freshness.`;
      if (value >= 20) return `−${Math.round(value)} bpm in 60 seconds — solid, healthy recovery rate.`;
      return `−${Math.round(value)} bpm in 60s. Note: if you stopped recording immediately at the finish without a 3–5 min easy spin-down, HRR will look artificially small.`;
    },
  },

  recovery_time: {
    key: 'recovery_time',
    title: 'Transparent Recovery Time',
    shortLabel: 'Recovery',
    category: 'load',
    shortTooltip:
      'Exact rest days/hours until your Form (TSB = CTL − ATL) returns to 0, showing the exact PMC decay math.',
    whatItMeasures:
      'Projects your current CTL (42-day decay) and ATL (7-day decay) forward with 0 TSS rest days until ATL falls back down to CTL (TSB ≥ 0).',
    whyItMatters:
      'Unlike black-box watch "recovery timers," this shows you the exact mathematical working from your own TSS, CTL, and ATL — and reminds you to cross-check with morning HRV and leg-lifting days.',
    formulaText: 'Simulate 0 TSS/day: CTL_{d+1} = CTL_d·(41/42), ATL_{d+1} = ATL_d·(6/7) until CTL ≥ ATL',
    benchmarks: [
      { label: 'Ready Now (0h)', min: 0, max: 1, color: '#10b981', summary: 'Form (TSB) is already ≥ 0' },
      { label: 'Light Recovery (1–24h)', min: 1, max: 25, color: '#3b82f6', summary: 'Fresh by tomorrow' },
      { label: 'Moderate (24–72h)', min: 25, max: 73, color: '#f59e0b', summary: '1–3 easy days to clear fatigue' },
      { label: 'Deep Fatigue (72h+)', min: 73, max: null, color: '#ef4444', summary: 'Multi-day recovery block recommended' },
    ],
    buildLiveFormula: (ctx) => ctx.recoveryFormula ?? null,
    getCoachingTakeaway: (value) => {
      if (value == null) return 'Import rides to compute recovery time.';
      if (value <= 0) return 'Your Form (TSB) is already at or above zero — ready for a quality session (cross-check with sleep & HRV!).';
      if (value <= 24) return 'Light residual fatigue — an easy Zone 2 spin or rest day puts you back at neutral Form by tomorrow.';
      if (value <= 72) return `~${Math.round(value)} hours (~${(value / 24).toFixed(1)} days) of rest to reach neutral Form. Great window for a woods hike or gentle Zone 2 flush.`;
      return `Deep accumulated load (~${(value / 24).toFixed(1)} days to neutral Form) — take 2–3 easy days so your body absorbs the training.`;
    },
  },

  calories: {
    key: 'calories',
    title: 'Active Energy & Fueling (kcal)',
    shortLabel: 'Calories',
    category: 'ride',
    shortTooltip:
      'Weight-management-honest active calorie burn — exact 1:1 from power kJ on the bike, and resistance-corrected HR + lifts in the gym.',
    whatItMeasures:
      'Total active kilocalories (kcal) expended during the session, burn rate (kcal/hr), and (for cycling) estimated fat vs. carbohydrate fuel mix from Intensity Factor.',
    whyItMatters:
      'Power-meter cycling calories (1 kJ ≈ 1 kcal) are accurate within ~5–10%. In contrast, watches routinely overestimate strength-training calories by 20–40%, which can sabotage weight-loss goals if you eat those calories back.',
    formulaText:
      'Cycling: 1 kJ ≈ 1 kcal (23.9% efficiency)  |  Strength: 55% Keytel HR (×0.82) + 45% ACSM Lifts METs  |  Hike: Keytel (2005)',
    benchmarks: [
      { label: 'Light (<250 kcal)', min: 0, max: 250, color: '#64748b', summary: 'Short spin, mobility, or light gym work' },
      { label: 'Moderate (250–500 kcal)', min: 250, max: 500, color: '#3b82f6', summary: 'Solid 45–60m Z2 ride or full strength session' },
      { label: 'Substantial (500–900 kcal)', min: 500, max: 900, color: '#10b981', summary: 'Long endurance ride or steep hike' },
      { label: 'Big Fuel Day (900+ kcal)', min: 900, max: null, color: '#f97316', summary: 'High energy demand — refuel carbs & protein' },
    ],
    buildLiveFormula: (ctx) => ctx.caloriesFormula ?? (ctx.value != null ? `Active energy ≈ ${Math.round(ctx.value)} kcal` : null),
    getCoachingTakeaway: (value, ctx) => {
      if (value == null) return 'Requires power, heart rate, or device calorie data.';
      const watchNote =
        ctx.deviceCalories != null && Math.abs(ctx.deviceCalories - value) >= 20
          ? ` (Watch reported ${ctx.deviceCalories} kcal — VeloLab's estimate is ${
              value < ctx.deviceCalories ? 'more conservative to avoid over-counting' : 'adjusted for your profile'
            }.)`
          : '';
      const fuelNote =
        ctx.fatPct != null && ctx.carbPct != null
          ? ` Estimated fuel mix: ~${ctx.fatPct}% fat / ${ctx.carbPct}% carbs.`
          : '';
      const proteinTip =
        ctx.age != null && ctx.age >= 55
          ? ' For fat loss while protecting muscle, aim for 25–35g protein post-workout and avoid eating back 100% of active kcal.'
          : ' When targeting weight loss, avoid eating back 100% of active kcal; focus on lean protein and hydration post-workout.';
      return `Burned ~${Math.round(value)} active kcal${
        ctx.kcalPerHour ? ` (${Math.round(ctx.kcalPerHour)} kcal/hr)` : ''
      }.${fuelNote}${watchNote}${proteinTip}`;
    },
  },

  hrv: {
    key: 'hrv',
    title: 'Overnight HRV (rMSSD)',
    shortLabel: 'HRV',
    category: 'cardio',
    shortTooltip:
      'Overnight heart-rate variability (rMSSD, ms) — a supporting indicator of autonomic (parasympathetic) recovery alongside how you feel.',
    whatItMeasures:
      'Root mean square of successive beat-to-beat interval differences (rMSSD) during sleep, driven by your vagus nerve (parasympathetic / "rest-and-digest" system). A healthy heart is not a rigid metronome — higher beat-to-beat variability reflects stronger autonomic adaptability.',
    whyItMatters:
      'Workout load (TSS/PMC) only tracks external mechanical work. Multi-day HRV trends (compared against your 30-day baseline) add an objective check on cardiovascular resilience, aerobic adaptation, and systemic recovery — always best interpreted alongside subjective feel and overnight resting HR.',
    formulaText: 'Personal Baseline Band = 30-day Rolling Mean ± 1 SD (ms)',
    benchmarks: [
      { label: 'Below Baseline', min: 0, max: 30, color: '#f59e0b', summary: 'Extra systemic stress — watch for 2–3+ morning dips' },
      { label: 'In Baseline', min: 30, max: 60, color: '#10b981', summary: 'Steady, balanced day-to-day readiness' },
      { label: 'Well Recovered', min: 60, max: null, color: '#3b82f6', summary: 'Strong vagal recovery & positive aerobic adaptation' },
    ],
    buildLiveFormula: (ctx) => {
      if (ctx.value == null) return null;
      if (ctx.hrvBandLow != null && ctx.hrvBandHigh != null) {
        return `Latest ${Math.round(ctx.value)} ms vs. your 30-day baseline ${Math.round(ctx.hrvBandLow)}–${Math.round(ctx.hrvBandHigh)} ms (avg ${Math.round(ctx.hrvAvg30d ?? ctx.value)} ms)`;
      }
      return `Latest overnight HRV: ${Math.round(ctx.value)} ms`;
    },
    getCoachingTakeaway: (value, ctx) => {
      if (value == null) return 'Connect Intervals.icu in Profile Settings to sync overnight HRV from your Suunto watch.';
      if (ctx.hrvBandLow != null && value < ctx.hrvBandLow) {
        return `At ${Math.round(value)} ms, HRV is below your 30-day baseline (${Math.round(ctx.hrvBandLow)}–${Math.round(ctx.hrvBandHigh ?? value)} ms). A single morning dip is often noise; if it stays below baseline for 2–3+ mornings AND you feel flat or overnight resting HR jumps +5 bpm, favor easy Zone 2 or rest.`;
      }
      if (ctx.hrvBandHigh != null && value > ctx.hrvBandHigh) {
        return `At ${Math.round(value)} ms, HRV is above your 30-day baseline — a positive sign of strong parasympathetic (vagal) recovery and cardiovascular resilience. Sustained upward drift over weeks alongside a steady or lower resting HR indicates your aerobic engine is adapting well; paired with feeling rested, you have a clear green light.`;
      }
      return `At ${Math.round(value)} ms, HRV sits comfortably inside your 30-day baseline${
        ctx.hrvBandLow != null && ctx.hrvBandHigh != null
          ? ` (${Math.round(ctx.hrvBandLow)}–${Math.round(ctx.hrvBandHigh)} ms)`
          : ''
      } — consistent with steady, balanced recovery.`;
    },
  },

  sleep: {
    key: 'sleep',
    title: 'Overnight Sleep Duration',
    shortLabel: 'Sleep',
    category: 'load',
    shortTooltip:
      'Watch-estimated overnight sleep duration (hours) — useful for spotting multi-day sleep debt, though how you actually feel always comes first.',
    whatItMeasures:
      'Total sleep time estimated by wrist accelerometry and heart rate (plus the watch’s proprietary score for reference). Wrist watches estimate duration reasonably well unless split by awakenings, whereas "sleep scores" are rough approximations.',
    whyItMatters:
      'Chronic sleep restriction (< 6.5 hrs over multiple nights) impairs glycogen restoration, elevates resting HR, and blunts aerobic adaptation. Use the 7-day trend as a supporting cue — never let a watch score override how rested you actually feel.',
    formulaText: 'Sleep Hours = sleepSecs ÷ 3600  (7-day rolling mean tracked)',
    benchmarks: [
      { label: 'Short (<6.0h)', min: 0, max: 6.0, color: '#ef4444', summary: 'Watch logged short sleep — cross-check with how you feel' },
      { label: 'Moderate (6.0–7.0h)', min: 6.0, max: 7.0, color: '#f59e0b', summary: 'Borderline if repeated over several nights' },
      { label: 'Solid (7.0–8.5h)', min: 7.0, max: 8.5, color: '#10b981', summary: 'Supports aerobic adaptation & recovery' },
      { label: 'Extended (8.5h+)', min: 8.5, max: null, color: '#3b82f6', summary: 'Extra restorative sleep' },
    ],
    buildLiveFormula: (ctx) => {
      if (ctx.value == null) return null;
      const parts = [`Watch logged: ${ctx.value.toFixed(1)} hrs`];
      if (ctx.sleepAvg7d != null) parts.push(`7-day avg ${ctx.sleepAvg7d.toFixed(1)} hrs`);
      if (ctx.sleepScore != null) parts.push(`Watch score ${Math.round(ctx.sleepScore)} (est.)`);
      return parts.join(' · ');
    },
    getCoachingTakeaway: (value, ctx) => {
      if (value == null) return 'Connect Intervals.icu in Profile Settings to sync overnight sleep from Suunto.';
      if (value < 6.0) {
        return `Watch logged ${value.toFixed(1)} hrs — if you actually feel tired or sluggish, keep today’s ride easy (Zone 2) or rest. If the watch simply missed part of a split night and you feel sharp, trust how you feel.`;
      }
      if (value < 7.0) {
        return `Watch logged ${value.toFixed(1)} hrs${ctx.sleepAvg7d != null ? ` (7d avg ${ctx.sleepAvg7d.toFixed(1)}h)` : ''}. One 6–7h night rarely hurts performance on its own; focus on keeping your 7-day average near 7–8 hours.`;
      }
      return `Watch logged ${value.toFixed(1)} hrs${ctx.sleepAvg7d != null ? ` (7d avg ${ctx.sleepAvg7d.toFixed(1)}h)` : ''} — solid objective sleep duration to support recovery.`;
    },
  },
};

export function getMetricExplainer(key: MetricKey): MetricExplainerDefinition {
  return METRIC_EXPLAINERS[key];
}

export function findBenchmarkBand(
  key: MetricKey,
  value: number | null
): MetricBenchmarkBand | null {
  if (value == null || !Number.isFinite(value)) return null;
  const def = METRIC_EXPLAINERS[key];
  for (const band of def.benchmarks) {
    const aboveMin = band.min === null || value >= band.min;
    const belowMax = band.max === null || value < band.max;
    if (aboveMin && belowMax) return band;
  }
  return def.benchmarks[def.benchmarks.length - 1] ?? null;
}
