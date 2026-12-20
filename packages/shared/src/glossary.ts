import type {
  AcuteLoadSummary,
  GoalsSummary,
  MorningResourcesSummary,
  NextWorkoutRecommendation,
  PeriodSummary,
  PmcPoint,
  ProfileSnapshot,
  UnitSystem,
  WellnessBaseline,
} from './types.js';
import { formatWeight } from './units.js';

export type GlossaryGroup =
  | 'Readiness & Recovery'
  | 'Training Load & PMC'
  | 'Ride & Aerobic Physiology'
  | 'Thresholds & Capacity'
  | 'Planning & Goals';

export interface GlossaryLiveContext {
  profile: ProfileSnapshot | null;
  wellnessBaseline: WellnessBaseline | null;
  resources: MorningResourcesSummary | null;
  acuteLoad: AcuteLoadSummary | null;
  period: PeriodSummary | null;
  latestPmc: PmcPoint | null;
  nextWorkout: NextWorkoutRecommendation | null;
  goals: GoalsSummary | null;
  units: UnitSystem;
}

export interface GlossaryEntry {
  id: string;
  group: GlossaryGroup;
  title: string;
  shortLabel: string;
  keywords: string;
  /** Optional MetricKey values from MetricCard/Explainer that map to this glossary entry */
  metricKeys: string[];
  whatItIs: string;
  howCalculated: (ctx: GlossaryLiveContext) => string;
  whatsNormalForYou: (ctx: GlossaryLiveContext) => string;
  relatedIds: string[];
  whenToDistrust: string;
}

export interface TutorialScreen {
  step: number;
  id: string;
  title: string;
  subtitle: string;
  readTime: string;
  summary: string;
  liveHighlight: (ctx: GlossaryLiveContext) => string;
  whatToLookFor: string[];
  whenToOverride: string;
  relatedGlossaryIds: string[];
}

function fmtOpt(val: number | null | undefined, suffix = '', decimals = 1): string {
  if (val == null || !Number.isFinite(val)) return 'not set yet';
  return `${decimals === 0 ? Math.round(val) : val.toFixed(decimals)}${suffix}`;
}

export const GLOSSARY_ENTRIES: GlossaryEntry[] = [
  {
    id: 'resources',
    group: 'Readiness & Recovery',
    title: 'Morning Resources (0–100)',
    shortLabel: 'Resources',
    keywords: 'resources readiness capacity cap weakest link morning score',
    metricKeys: ['resources'],
    whatItIs:
      'Your daily physiological capacity on a 0–100 positive scale (higher = more capacity to absorb training). Instead of letting one strong signal hide a bad one, weakest-link caps hold the score down whenever a single recovery pillar is compromised.',
    howCalculated: (ctx) => {
      const need = ctx.profile?.sleepNeedHours ?? 7.5;
      const hrvBand =
        ctx.wellnessBaseline?.hrvBandLow != null && ctx.wellnessBaseline?.hrvBandHigh != null
          ? `${Math.round(ctx.wellnessBaseline.hrvBandLow)}–${Math.round(ctx.wellnessBaseline.hrvBandHigh)} ms`
          : 'your 30-day HRV band';
      return `Weighted blend of Sleep (35%, vs ${need.toFixed(1)}h need), Overnight HRV (30%, vs ${hrvBand}), Overnight RHR (15%, vs 30d median), and Recent Load (20%, yesterday's TSS + A:C ratio + non-activity steps). Hard caps override the average: <6h sleep caps at 39; any pillar <40 caps at 49; a jeopardy flag caps at 59; any pillar 40–59 caps at 69.`;
    },
    whatsNormalForYou: (ctx) => {
      const r = ctx.resources;
      if (!r) return 'Sync sleep & HRV from Intervals.icu to populate Morning Resources.';
      const avgPart = r.avg7d != null ? ` · 7-day avg ${r.avg7d}` : '';
      const capPart =
        r.capsApplied.length > 0 ? ` · Active cap: ${r.capsApplied[0].reason}` : ' · No active caps';
      return `Today: ${r.score}/100 (${r.bandLabel})${avgPart}${capPart}. Target 65+ on build days and 80+ before maximal intensity.`;
    },
    relatedIds: ['sleep', 'hrv', 'rhr', 'recent_load', 'dose_scaling'],
    whenToDistrust:
      'If your watch missed part of a split-sleep night, or if your legs feel leaden from heavy lifting while systemic markers (sleep/HRV/RHR) still look green. Always trust how your legs feel over a single watch score.',
  },
  {
    id: 'sleep',
    group: 'Readiness & Recovery',
    title: 'Sleep Duration & Need',
    shortLabel: 'Sleep',
    keywords: 'sleep hours need cpap split night watch',
    metricKeys: ['sleep'],
    whatItIs:
      'Total sleep duration from last night compared against your personal nightly sleep need. Sleep is the single highest-weight input (35%) to Morning Resources because poor sleep impairs recovery, glucose handling, and cardiac stability.',
    howCalculated: (ctx) => {
      const need = ctx.profile?.sleepNeedHours ?? 7.5;
      return `Last night's total sleep hours divided by your personal sleep need (${need.toFixed(1)}h in Profile). Meeting ≥100% of need scores near 100; dropping below 6.0 hours triggers the 6h cliff cap (Resources ≤ 39).`;
    },
    whatsNormalForYou: (ctx) => {
      const wb = ctx.wellnessBaseline;
      if (!wb || wb.latestSleepHours == null) {
        return 'No sleep synced yet. Connect Intervals.icu in Profile to track nightly sleep.';
      }
      const night = wb.latestSleepNightLabel ? ` (${wb.latestSleepNightLabel})` : '';
      const avg7 = wb.sleepAvg7d != null ? ` · 7-day avg ${wb.sleepAvg7d.toFixed(1)}h` : '';
      return `Last night${night}: ${wb.latestSleepHours.toFixed(1)}h via ${wb.latestSleepSource ?? 'Intervals.icu'}${avg7}.`;
    },
    relatedIds: ['resources', 'hrv', 'rhr'],
    whenToDistrust:
      'Watches frequently under-count split nights (waking briefly in the middle of the night) or misread quiet reading in bed as sleep. Cross-check against CPAP mask-on time or how rested you actually feel on waking.',
  },
  {
    id: 'hrv',
    group: 'Readiness & Recovery',
    title: 'Overnight HRV (rMSSD)',
    shortLabel: 'Overnight HRV',
    keywords: 'hrv rmssd autonomic baseline band recovery',
    metricKeys: ['hrv'],
    whatItIs:
      'Heart Rate Variability (rMSSD, in milliseconds) measured during sleep. It reflects parasympathetic (rest-and-digest) nervous system tone — not fitness level in isolation, and only meaningful against your own rolling personal band.',
    howCalculated: (ctx) => {
      const low = ctx.wellnessBaseline?.hrvBandLow;
      const high = ctx.wellnessBaseline?.hrvBandHigh;
      const avg = ctx.wellnessBaseline?.hrvAvg30d;
      return low != null && high != null
        ? `Compared against your 30-day rolling mean ± 1 SD (mean ${fmtOpt(avg, ' ms', 1)}, normal band ${Math.round(low)}–${Math.round(high)} ms). Multi-day dips below band signal systemic stress; >20% below band triggers a jeopardy flag.`
        : 'Compared against your 30-day rolling mean ± 1 standard deviation once at least 3 nights are synced.';
    },
    whatsNormalForYou: (ctx) => {
      const wb = ctx.wellnessBaseline;
      if (!wb || wb.latestHrv == null) return 'No overnight HRV synced yet.';
      const band =
        wb.hrvBandLow != null && wb.hrvBandHigh != null
          ? `personal band ${Math.round(wb.hrvBandLow)}–${Math.round(wb.hrvBandHigh)} ms`
          : 'building 30d band';
      return `Latest: ${Math.round(wb.latestHrv)} ms (${wb.hrvStatus}) vs ${band}.`;
    },
    relatedIds: ['resources', 'rhr', 'sleep'],
    whenToDistrust:
      'A single-night dip after a late meal, alcohol, or warm bedroom is noise — look for 2+ consecutive low nights. Also remember HRV measures systemic nervous-system state, NOT local leg muscle soreness.',
  },
  {
    id: 'rhr',
    group: 'Readiness & Recovery',
    title: 'Overnight RHR vs Awake RHR',
    shortLabel: 'Overnight RHR',
    keywords: 'rhr resting heart rate overnight awake bradycardia',
    metricKeys: ['rhr', 'avg_hr'],
    whatItIs:
      'Two intentionally separate numbers: Overnight RHR (from your watch during sleep) tracks daily readiness and illness/stress; Awake RHR (stored in Profile) anchors heart-rate reserve for hrTSS calculations.',
    howCalculated: (ctx) => {
      const awake = ctx.profile?.restingHr ?? 58;
      const med = ctx.wellnessBaseline?.rhrAvg30d;
      return `Overnight RHR is compared to your 30-day overnight baseline (${med != null ? `${Math.round(med)} bpm` : 'building'}). Jumping +3 bpm above baseline softens readiness; +5 bpm triggers a systemic jeopardy flag. Awake RHR (${Math.round(awake)} bpm in Profile) is kept separate so overnight dips do not distort hrTSS.`;
    },
    whatsNormalForYou: (ctx) => {
      const wb = ctx.wellnessBaseline;
      const awake = ctx.profile?.restingHr;
      const ov = wb?.latestRestingHr != null ? `${Math.round(wb.latestRestingHr)} bpm overnight` : 'no overnight RHR yet';
      const med = wb?.rhrAvg30d != null ? ` (30d avg ${Math.round(wb.rhrAvg30d)} bpm)` : '';
      return `Latest: ${ov}${med}${awake != null ? ` · Profile awake RHR ${Math.round(awake)} bpm` : ''}.`;
    },
    relatedIds: ['resources', 'hrv', 'sleep'],
    whenToDistrust:
      'Dehydration after a warm indoor ride, alcohol, or early viral illness can bump overnight RHR by 3–6 bpm even when you felt fine the evening before — treat a +5 bpm spike as an early warning, not a training target.',
  },
  {
    id: 'recent_load',
    group: 'Readiness & Recovery',
    title: 'Recent Load & Non-Activity Steps',
    shortLabel: 'Recent Load',
    keywords: 'recent load steps hike dedup penalty yesterday tss',
    metricKeys: ['recent_load'],
    whatItIs:
      'The 20% load pillar inside Morning Resources. It combines yesterday’s training TSS, your Acute:Chronic workload ratio, and yesterday’s non-activity walking steps (with logged hike steps subtracted so hikes are never double-counted).',
    howCalculated: (ctx) => {
      const stride = ctx.profile?.strideLengthM ?? 0.75;
      return `Starts at 100 and deducts for yesterday's ride/gym TSS, A:C ratio spikes (>1.3 / >1.5), and non-activity steps above your personal median (hike steps estimated from hike distance ÷ ${stride.toFixed(2)} m stride or FIT steps and subtracted first).`;
    },
    whatsNormalForYou: (ctx) => {
      const comp = ctx.resources?.components.find((c) => c.key === 'load');
      if (!comp) return 'Load pillar updates daily as workouts and steps sync.';
      return `Today: ${comp.score ?? '—'}/100 (${comp.valueLabel} · ${comp.context}).`;
    },
    relatedIds: ['resources', 'acwr', 'atl', 'hard_day_density'],
    whenToDistrust:
      'Heavy lower-body strength sessions produce low cycling-style TSS (~10–20) even when they leave your quads sore for 48–72 hours. If your legs feel heavy after lifting, trust your legs over a high Load score.',
  },
  {
    id: 'ctl',
    group: 'Training Load & PMC',
    title: 'Fitness (CTL · 42-Day)',
    shortLabel: 'Fitness (CTL)',
    keywords: 'ctl chronic training load fitness 42 day pmc',
    metricKeys: ['ctl'],
    whatItIs:
      'Chronic Training Load — a 42-day exponentially weighted moving average of daily TSS. Think of it as your rolling training volume / durability base, not a direct measure of top-end speed.',
    howCalculated: (ctx) => {
      const weekly = ctx.profile?.typicalWeeklyTss;
      return `CTL_today = CTL_yesterday + (TSS_today − CTL_yesterday) / 42. Seeded at start of history using your typical weekly TSS (${weekly != null ? `${Math.round(weekly)} TSS/wk` : 'estimated from recent riding'}) so early weeks don't start artificially at zero.`;
    },
    whatsNormalForYou: (ctx) => {
      const ctl = ctx.latestPmc?.ctl ?? ctx.period?.endCtl;
      const conf = ctx.latestPmc?.pmcConfidence;
      return `Current CTL: ${fmtOpt(ctl, '', 1)}${conf != null && conf < 0.85 ? ` (${Math.round(conf * 100)}% real-data confidence — still calibrating)` : ''}. Safe ramp rate is ≤ 5–8 CTL pts/week.`;
    },
    relatedIds: ['atl', 'tsb', 'acwr', 'np_if_tss'],
    whenToDistrust:
      'During the first 3–6 weeks of logging in a new app (PMC calibrating), CTL reflects your seed estimate more than 42 real days. Also, CTL rises from volume alone — junk-mile tempo raises CTL without making you healthier.',
  },
  {
    id: 'atl',
    group: 'Training Load & PMC',
    title: 'Fatigue (ATL · 7-Day)',
    shortLabel: 'Fatigue (ATL)',
    keywords: 'atl acute training load fatigue 7 day pmc',
    metricKeys: ['atl'],
    whatItIs:
      'Acute Training Load — a 7-day exponentially weighted average of daily TSS capturing your recent training stress over the last week.',
    howCalculated: () =>
      'ATL_today = ATL_yesterday + (TSS_today − ATL_yesterday) / 7. Spikes quickly after big back-to-back rides and drops fast with 2–3 easy or rest days.',
    whatsNormalForYou: (ctx) => {
      const atl = ctx.latestPmc?.atl ?? ctx.period?.endAtl;
      const load7d = ctx.acuteLoad?.tss7d;
      return `Current ATL: ${fmtOpt(atl, '', 1)}${load7d != null ? ` · Rolling 7-day total: ${Math.round(load7d)} TSS` : ''}.`;
    },
    relatedIds: ['ctl', 'tsb', 'acwr', 'strain'],
    whenToDistrust:
      'ATL treats 90 TSS of steady Z2 the same as 90 TSS of brutal VO2 intervals, and under-weights heavy gym leg sessions. Always pair ATL with Morning Resources and leg feel.',
  },
  {
    id: 'tsb',
    group: 'Training Load & PMC',
    title: 'Form (TSB · CTL − ATL)',
    shortLabel: 'Form (TSB)',
    keywords: 'tsb form training stress balance freshness',
    metricKeys: ['tsb'],
    whatItIs:
      'Training Stress Balance (yesterday’s Fitness minus yesterday’s Fatigue). Negative TSB means you are absorbing a training block; positive TSB means you are freshening up.',
    howCalculated: () =>
      'TSB_today = CTL_yesterday − ATL_yesterday. During PMC calibration (<6 weeks of real logs), VeloLab displays a confidence range instead of pretending a single decimal is exact.',
    whatsNormalForYou: (ctx) => {
      const pmc = ctx.latestPmc;
      if (!pmc) return 'Log rides to track Form (TSB).';
      if (pmc.isCalibrating && pmc.tsbRange) {
        return `Calibrating range: ${pmc.tsbRange[0].toFixed(0)} to ${pmc.tsbRange[1].toFixed(0)} (${Math.round((pmc.pmcConfidence ?? 0) * 100)}% real-data confidence).`;
      }
      return `Current TSB: ${pmc.tsb > 0 ? '+' : ''}${pmc.tsb.toFixed(1)} (${pmc.formZone.replace('_', ' ')}). Masters sweet spot during build weeks is roughly −15 to +5.`;
    },
    relatedIds: ['ctl', 'atl', 'resources', 'acwr'],
    whenToDistrust:
      'TSB alone can NEVER prove systemic fatigue — VeloLab’s Agreement Rule requires overnight markers (HRV/sleep/RHR) to agree before calling systemic jeopardy. In early weeks, treat TSB as a rough range only.',
  },
  {
    id: 'acwr',
    group: 'Training Load & PMC',
    title: 'Acute:Chronic Load Ratio (ACWR)',
    shortLabel: 'Load Ratio',
    keywords: 'acwr acute chronic workload ratio spike injury',
    metricKeys: ['acwr'],
    whatItIs:
      'Your 7-day Fatigue (ATL) divided by your 42-day Fitness (CTL). It tracks how fast your recent workload is jumping relative to what your body is conditioned for.',
    howCalculated: () =>
      'ACWR = ATL / CTL (computed once CTL ≥ 10). Sweet spot: 0.8–1.3. Caution: 1.3–1.5. Above 1.5 triggers a workload-spike flag in Morning Resources.',
    whatsNormalForYou: (ctx) => {
      const acwr = ctx.latestPmc?.acwr;
      return acwr != null
        ? `Current A:C ratio: ${acwr.toFixed(2)} (target 0.8–1.3 during build weeks).`
        : 'Waiting for CTL ≥ 10 to compute a reliable A:C ratio.';
    },
    relatedIds: ['ctl', 'atl', 'recent_load', 'strain'],
    whenToDistrust:
      'When your denominator (CTL) is still low or calibrating, a single normal 100-TSS ride can spike ACWR above 1.5 artificially. Check rolling 7-day TSS alongside ACWR.',
  },
  {
    id: 'monotony',
    group: 'Training Load & PMC',
    title: 'Training Monotony',
    shortLabel: 'Monotony',
    keywords: 'monotony foster variability polarization same every day',
    metricKeys: ['monotony'],
    whatItIs:
      'Foster’s measure of how repetitive your daily training loads are over the last 7 days. Riding the exact same moderate load every single day produces high monotony; mixing true easy/rest days with distinct harder days keeps monotony low.',
    howCalculated: () =>
      'Monotony = 7-day mean daily TSS ÷ 7-day standard deviation of daily TSS. Values < 1.5 show healthy day-to-day contrast; > 2.0 signals repetitive "grey zone" loading.',
    whatsNormalForYou: (ctx) => {
      const m = ctx.acuteLoad?.monotony7d;
      return m != null
        ? `Current 7-day monotony: ${m.toFixed(2)} (healthy target < 1.5; caution > 2.0).`
        : 'Needs a full 7-day window with varied sessions.';
    },
    relatedIds: ['strain', 'hard_day_density', 'atl'],
    whenToDistrust:
      'If you take 5 rest days and do 2 identical light rides, monotony can look odd because standard deviation is tiny — always read Monotony alongside Strain (total weekly TSS × Monotony).',
  },
  {
    id: 'strain',
    group: 'Training Load & PMC',
    title: 'Weekly Strain',
    shortLabel: 'Strain',
    keywords: 'strain foster monotony weekly load overtraining',
    metricKeys: ['strain'],
    whatItIs:
      'Foster’s Strain combines how MUCH you trained this week with how REPETITIVE it was. High volume + zero rest days drives high strain; the same volume spaced with true rest days keeps strain manageable.',
    howCalculated: () => 'Strain = Rolling 7-day TSS × 7-day Monotony.',
    whatsNormalForYou: (ctx) => {
      const s = ctx.acuteLoad?.strain7d;
      const tss = ctx.acuteLoad?.tss7d;
      return s != null
        ? `Current 7-day strain: ${Math.round(s)} (from ${Math.round(tss ?? 0)} TSS × ${fmtOpt(ctx.acuteLoad?.monotony7d, '', 2)} monotony).`
        : 'Computed automatically once 7 days of workouts are logged.';
    },
    relatedIds: ['monotony', 'atl', 'hard_day_density'],
    whenToDistrust:
      'Strain is most meaningful compared against your own past 4–8 weeks rather than an arbitrary threshold. A sudden jump in Strain during a week of short sleep is the real red flag.',
  },
  {
    id: 'hard_day_density',
    group: 'Training Load & PMC',
    title: 'Hard-Day Density',
    shortLabel: 'Hard-Day Density',
    keywords: 'hard day density spacing masters 10 day intensity',
    metricKeys: ['hard_day_density'],
    whatItIs:
      'How many hard sessions (IF ≥ 0.85, TSS ≥ 85, Threshold/VO2/Race, or heavy legs) you stacked into the last 7 days. For Masters 60+ athletes, hard-day spacing is often more protective than total weekly hours.',
    howCalculated: () =>
      'Count of hard sessions in the rolling 7-day window. Masters 60+ rhythm targets ~1 quality ride every 10 days plus 1–2 spaced strength sessions with ≥48h between hard rides and leg lifting.',
    whatsNormalForYou: (ctx) => {
      const d = ctx.acuteLoad?.hardDays7d;
      const since = ctx.nextWorkout?.weeklyPlan?.daysSinceLastIntensity;
      return `Hard days in last 7d: ${d ?? 0}${since != null ? ` · Last hard ride ${since}d ago` : ''}. Target ≤ 2 hard days per 7d.`;
    },
    relatedIds: ['monotony', 'strain', 'recent_load', 'dose_scaling'],
    whenToDistrust:
      'An uncalibrated FTP set too low will misclassify comfortable Zone 2 rides as "hard" (IF ≥ 0.85). Keep FTP/LT1 realistic so hard-day counts reflect real strain.',
  },
  {
    id: 'decoupling',
    group: 'Ride & Aerobic Physiology',
    title: 'Aerobic Decoupling (Pa:Hr Drift)',
    shortLabel: 'Decoupling',
    keywords: 'decoupling drift pahr cardiac drift aerobic durability',
    metricKeys: ['aerobic_decoupling'],
    whatItIs:
      'How much your heart rate drifted upward relative to power between the first half and second half of a steady aerobic ride. Low drift (≤ 5%) is a classic marker of strong aerobic durability.',
    howCalculated: () =>
      'Decoupling % = ((EF_first_half − EF_second_half) / EF_first_half) × 100, where EF = Normalized Power / Avg HR. Negative values mean no upward drift (second half was actually more efficient).',
    whatsNormalForYou: (ctx) => {
      const avgDec = ctx.period?.avgDecouplingPct;
      return avgDec != null
        ? `Period average decoupling: ${avgDec.toFixed(1)}% (target ≤ 5% on steady 60–90 min Zone 2 rides).`
        : 'Log steady rides ≥ 40 min with power and HR to track decoupling.';
    },
    relatedIds: ['ef', 'lt1', 'np_if_tss'],
    whenToDistrust:
      'Decoupling ONLY works on steady-state rides! Interval sessions, steep climbs, variable drafting, cadence swings, or an overheated indoor room without a strong fan will make decoupling meaningless.',
  },
  {
    id: 'ef',
    group: 'Ride & Aerobic Physiology',
    title: 'Efficiency Factor (EF)',
    shortLabel: 'Efficiency (EF)',
    keywords: 'ef efficiency factor watts per heartbeat aerobic engine',
    metricKeys: ['efficiency_factor'],
    whatItIs:
      'Watts produced per heartbeat (Normalized Power ÷ Average HR). Over weeks of Zone 2 riding at the same intensity, a rising EF means your heart is delivering the same watts with fewer beats.',
    howCalculated: () =>
      'EF = Normalized Power (W) ÷ Average Heart Rate (bpm). VeloLab only compares EF across rides of matched intensity (±0.08 IF) so Zone 2 rides are never falsely compared to threshold rides.',
    whatsNormalForYou: (ctx) => {
      const ef = ctx.period?.avgEfficiencyFactor;
      return ef != null
        ? `Period average EF: ${ef.toFixed(2)} W/bpm. Compare like-for-like Zone 2 rides over 4–8 weeks.`
        : 'Log rides with power and HR to build your EF baseline.';
    },
    relatedIds: ['decoupling', 'lt1', 'np_if_tss'],
    whenToDistrust:
      'Never compare raw EF between a Zone 2 ride (IF 0.72) and a Threshold ride (IF 0.95) — resting HR mathematically makes lower-watt rides show a lower EF even when your fitness is identical.',
  },
  {
    id: 'np_if_tss',
    group: 'Ride & Aerobic Physiology',
    title: 'NP, Intensity Factor (IF) & TSS',
    shortLabel: 'NP / IF / TSS',
    keywords: 'np normalized power if intensity factor tss training stress score',
    metricKeys: ['normalized_power', 'intensity_factor', 'tss'],
    whatItIs:
      'The three core power-load metrics: Normalized Power (NP) estimates the true physiological cost of variable riding; Intensity Factor (IF = NP / FTP) scales how hard the ride was; TSS combines duration and IF² into a single load score.',
    howCalculated: (ctx) => {
      const ftp = ctx.profile?.ftpWatts ? Math.round(ctx.profile.ftpWatts) : 150;
      return `NP = 4th-root average of 30s rolling power. IF = NP / FTP (${ftp} W). TSS = (sec × NP × IF) / (FTP × 3600) × 100. One full hour at FTP = 100 TSS.`;
    },
    whatsNormalForYou: (ctx) => {
      const p = ctx.period;
      if (!p) return 'Import rides to see NP, IF, and TSS.';
      return `Period avg NP: ${fmtOpt(p.avgNormalizedPower, ' W', 0)} · Avg IF: ${fmtOpt(p.avgIntensityFactor, '', 2)} · Total TSS: ${Math.round(p.totalTss)}.`;
    },
    relatedIds: ['eftp', 'ctl', 'atl', 'srpe_load'],
    whenToDistrust:
      'If your FTP in Profile is off by 15–20 W, both IF and TSS will be systematically skewed (because TSS scales with IF²). Also, TSS does not capture heat stress or gym muscle damage.',
  },
  {
    id: 'cp_wprime',
    group: 'Thresholds & Capacity',
    title: "Critical Power (CP), W′ & W′bal",
    shortLabel: "CP / W′",
    keywords: 'cp critical power wprime wbal bikescore monod anaerobic tank',
    metricKeys: ['cp_wprime', 'bikescore'],
    whatItIs:
      "Critical Power (CP) is your sustainable aerobic ceiling; W′ (in kJ) is your finite anaerobic battery above CP; W′bal tracks how much of that battery remains second-by-second during a ride.",
    howCalculated: (ctx) => {
      const ftp = ctx.profile?.ftpWatts ? Math.round(ctx.profile.ftpWatts) : 150;
      return `Fitted via Monod's P(t) = CP + W′/t across your best sustained efforts (falls back to FTP ${ftp} W when maximal short efforts aren't present). BikeScore = (xPower / CP)² × hours × 100.`;
    },
    whatsNormalForYou: (ctx) => {
      const ftp = ctx.profile?.ftpWatts;
      return `Anchored near your FTP (${fmtOpt(ftp, ' W', 0)}). Marked "indicative" until your log includes true maximal efforts across both 3–5 min and 12–20 min durations.`;
    },
    relatedIds: ['eftp', 'np_if_tss', 'vo2max'],
    whenToDistrust:
      "If all your rides are steady Zone 2 or Tempo without maximal 3–5 min efforts, the Monod curve cannot accurately measure W′ — treat CP/W′ and W′bal as indicative only.",
  },
  {
    id: 'lt1',
    group: 'Thresholds & Capacity',
    title: 'LT1 Aerobic Threshold (Talk Test)',
    shortLabel: 'LT1 (Talk Test)',
    keywords: 'lt1 talk test aerobic threshold zone 2 ceiling cap',
    metricKeys: ['lt1'],
    whatItIs:
      'Your first lactate turnpoint — the upper ceiling of pure Zone 2 aerobic riding, where breathing shifts from easy full-sentence conversation to slightly breathy. VeloLab uses LT1 as a CEILING (never a floor) on Zone 2 rides.',
    howCalculated: (ctx) => {
      const p = ctx.profile?.lt1PowerWatts;
      const hr = ctx.profile?.lt1HrBpm;
      const lthr = ctx.profile?.lthr;
      return `Directly anchored from your Talk Test in Profile: ${p != null ? `${Math.round(p)} W` : 'not set'} power ceiling and ${hr != null ? `≤ ${Math.round(hr)} bpm` : 'not set'} HR cap${lthr ? ` (LTHR set to ${Math.round(lthr)} bpm)` : ''}.`;
    },
    whatsNormalForYou: (ctx) => {
      const p = ctx.profile?.lt1PowerWatts;
      const hr = ctx.profile?.lt1HrBpm;
      return p != null || hr != null
        ? `Your live Zone 2 ceiling: ${p != null ? `≤ ${Math.round(p)} W` : 'power unset'} · ${hr != null ? `≤ ${Math.round(hr)} bpm` : 'HR unset'}.`
        : 'Not set yet — enter your Talk-Test HR and watts in Profile Settings.';
    },
    relatedIds: ['eftp', 'ef', 'decoupling'],
    whenToDistrust:
      'Indoor heat, caffeine, or residual fatigue can push HR 5–8 bpm higher at the same watts. If HR approaches your LT1 cap early on an easy ride, lower watts slightly rather than pushing through.',
  },
  {
    id: 'eftp',
    group: 'Thresholds & Capacity',
    title: 'FTP & Implied eFTP',
    shortLabel: 'FTP / eFTP',
    keywords: 'ftp eftp implied functional threshold power submaximal',
    metricKeys: ['ftp', 'eftp'],
    whatItIs:
      'Functional Threshold Power (FTP) is roughly your maximal steady 45–60 minute power and anchors all 7 power zones. Implied eFTP estimates FTP from your best sustained 8–60 min efforts without requiring a brutal formal test.',
    howCalculated: (ctx) => {
      const ftp = ctx.profile?.ftpWatts ? Math.round(ctx.profile.ftpWatts) : 150;
      const src = ctx.profile?.ftpSource ?? 'estimated';
      return `Active Profile FTP: ${ftp} W (${src}). Multi-duration eFTP checks best 8m (×0.90), 12m (×0.92), 20m (×0.95), 30m (×0.97), and 60m (×1.00) across your rides.`;
    },
    whatsNormalForYou: (ctx) => {
      const ftp = ctx.profile?.ftpWatts;
      const wkg = ctx.goals?.currentWPerKg;
      return `Active FTP: ${fmtOpt(ftp, ' W', 0)}${wkg ? ` (${wkg.toFixed(2)} W/kg)` : ''}.`;
    },
    relatedIds: ['w_per_kg', 'lt1', 'cp_wprime', 'np_if_tss'],
    whenToDistrust:
      'Per-ride eFTP on an easy Zone 2 ride (e.g., 107 W on a 110 W Z2 spin) is SUBMAXIMAL and NOT comparable to your true FTP — it only reflects how hard you rode that day, not a drop in fitness!',
  },
  {
    id: 'vo2max',
    group: 'Thresholds & Capacity',
    title: 'VO2max Estimate',
    shortLabel: 'VO2max',
    keywords: 'vo2 vo2max aerobic ceiling longevity masters percentile',
    metricKeys: ['vo2max'],
    whatItIs:
      'Estimated maximal oxygen uptake (mL/kg/min) — one of the strongest independent predictors of cardiovascular longevity. VeloLab grades your estimate against your age and sex bracket (ACSM / FRIEND norms), not 25-year-old racers.',
    howCalculated: (ctx) => {
      const wt = ctx.profile?.weightKg;
      const ftp = ctx.profile?.ftpWatts;
      return `Estimated from your best 5-minute power (or FTP ${fmtOpt(ftp, ' W', 0)} ÷ weight ${wt ? formatWeight(wt, ctx.units) : '—'}) using cycling oxygen-cost equations. Marked with a floor symbol (≥) when no all-out 5-min effort is in the log.`;
    },
    whatsNormalForYou: () =>
      'Check Profile → Masters Physiology for your current estimate and age-bracket percentile. For men 65–69, ~25–28 mL/kg/min is population average and 32+ is Good–Excellent.',
    relatedIds: ['eftp', 'w_per_kg', 'cp_wprime'],
    whenToDistrust:
      'Without a true maximal 5-minute effort, cycling VO2max is a conservative FLOOR (your real ceiling is likely higher). Lab gas-exchange testing or a clinical stress test is the only direct measurement.',
  },
  {
    id: 'compliance',
    group: 'Planning & Goals',
    title: 'Plan Compliance & Execution Grade',
    shortLabel: 'Compliance',
    keywords: 'compliance execution grade target on target hot',
    metricKeys: ['compliance'],
    whatItIs:
      'Measures whether the workout you actually rode matched Today’s Plan (staying under LT1 power and HR ceilings on Zone 2 days, or hitting target zones on quality days).',
    howCalculated: () =>
      'Compares your completed ride’s NP, avg HR, cardiac drift, and cadence against Today’s Plan targets. Graded On Target, Mostly On Target, or Slightly Hot — and feeds back into tomorrow’s load adjustment.',
    whatsNormalForYou: () =>
      'Aim for On Target on ≥ 80% of Zone 2 rides. Consistently riding Zone 2 "Slightly Hot" (drifting into Z3 tempo) is the most common reason Masters riders feel flat.',
    relatedIds: ['dose_scaling', 'lt1', 'decoupling'],
    whenToDistrust:
      'A short group ride or hilly outdoor route may trigger a "Slightly Hot" flag from brief climbs even if your overall effort felt controlled. Use your RPE and next-morning legs as the tie-breaker.',
  },
  {
    id: 'dose_scaling',
    group: 'Planning & Goals',
    title: 'Resources Dose Scaling',
    shortLabel: 'Dose Scaling',
    keywords: 'dose scaling resources band today plan adaptation',
    metricKeys: ['dose_scaling'],
    whatItIs:
      'Automatically adjusts the duration and intensity of Today’s Plan based on your Morning Resources band — keeping training productive on Good/High mornings and protecting you on Moderate/Low mornings.',
    howCalculated: () =>
      'High (80–100): full planned session. Good (65–79): standard aerobic/strength dose. Moderate (50–64): trim duration ~15–25% and cap strictly at Zone 2. Low/Very Low (<50): easy spin or full rest.',
    whatsNormalForYou: (ctx) => {
      const r = ctx.resources;
      const plan = ctx.nextWorkout?.cycling;
      return r && plan
        ? `Today: Resources ${r.score} (${r.bandLabel}) → ${plan.title} (${plan.durationLabel}).`
        : 'Updates automatically each morning when wellness data syncs.';
    },
    relatedIds: ['resources', 'compliance', 'hard_day_density'],
    whenToDistrust:
      'If Resources is high because sleep/HRV were great, but your legs are genuinely sore from lifting, use the morning legs check-in — subjective leg feel overrides the automated score.',
  },
  {
    id: 'srpe_load',
    group: 'Planning & Goals',
    title: 'Session-RPE Load (sRPE × Duration)',
    shortLabel: 'sRPE Load',
    keywords: 'srpe session rpe load subjective strength hike cycling',
    metricKeys: ['srpe_load'],
    whatItIs:
      'A universal internal-load metric (Foster’s sRPE) that works across cycling, strength training, and hikes alike — capturing how hard a session actually felt to your body, not just what a power meter saw.',
    howCalculated: () =>
      'sRPE Load = Session RPE (1–10) × Duration in minutes (e.g., a 45-min leg workout at RPE 7 = 315 AU). Complements TSS especially well for strength sessions where power meters do not apply.',
    whatsNormalForYou: () =>
      'Tag RPE (1–10) right after uploading a FIT file or logging a gym session so VeloLab can compare internal feel against external watts.',
    relatedIds: ['np_if_tss', 'recent_load', 'compliance'],
    whenToDistrust:
      'Rating RPE immediately after a brutal final climb can inflate the whole ride’s score — rate the overall session 10–20 minutes after finishing.',
  },
  {
    id: 'w_per_kg',
    group: 'Planning & Goals',
    title: 'Power-to-Weight (W/kg)',
    shortLabel: 'W/kg',
    keywords: 'wkg w/kg power to weight goals decomposition watts kilos',
    metricKeys: ['w_per_kg'],
    whatItIs:
      'Your FTP divided by body weight — the headline metric uniting your Fitter (watts) and Lighter (body weight) goals. VeloLab decomposes W/kg changes into watts gained vs. weight lost.',
    howCalculated: (ctx) => {
      const ftp = ctx.profile?.ftpWatts ? Math.round(ctx.profile.ftpWatts) : 150;
      const wt = ctx.profile?.weightKg;
      return `W/kg = FTP (${ftp} W) ÷ Weight (${wt ? `${wt.toFixed(1)} kg / ${formatWeight(wt, ctx.units)}` : '—'}). Paired with a ~1.6 g/kg daily protein target so weight loss protects lean muscle.`;
    },
    whatsNormalForYou: (ctx) => {
      const g = ctx.goals;
      if (!g) return 'Set FTP and weight in Profile to track W/kg.';
      return `Current: ${g.currentWPerKg.toFixed(2)} W/kg (${formatWeight(g.currentWeightKg, ctx.units)}, daily protein target ~${g.dailyProteinTargetGrams} g/day).`;
    },
    relatedIds: ['eftp', 'vo2max', 'cp_wprime'],
    whenToDistrust:
      'Losing weight faster than ~0.5 kg/wk (1.1 lb/wk) can temporarily bump W/kg while quietly costing muscle mass and bone density. Always check weight-loss rate and strength top sets alongside W/kg.',
  },
];

export function findGlossaryIdForMetricKey(metricKey: string): string {
  const match = GLOSSARY_ENTRIES.find(
    (g) => g.id === metricKey || g.metricKeys.includes(metricKey)
  );
  return match?.id ?? 'resources';
}

export const TUTORIAL_SCREENS: TutorialScreen[] = [
  {
    step: 1,
    id: 'tut_resources',
    title: '1. Start with Morning Resources',
    subtitle: 'Check your 0–100 capacity and its binding constraint before looking at anything else.',
    readTime: '2 min',
    summary:
      'Morning Resources answers one question: how much training stress can your body absorb today? It blends Sleep (35%), Overnight HRV (30%), Overnight RHR (15%), and Recent Load (20%), then applies weakest-link caps so one great number never hides a bad night.',
    liveHighlight: (ctx) => {
      const r = ctx.resources;
      if (!r) return 'Sync Intervals.icu to see your live Morning Resources score here.';
      const cap = r.capsApplied[0]?.reason ?? 'no active weakest-link cap';
      return `Right now: ${r.score}/100 (${r.bandLabel}) — ${cap}.`;
    },
    whatToLookFor: [
      'Check the provenance line under Sleep ("Last night (Dec 11 → 12) · Intervals.icu") so you know the data is actually from last night.',
      'Look at any amber cap pill first — that is your binding constraint today.',
      'Hit Sync in the header if your watch finished uploading after VeloLab last checked.',
    ],
    whenToOverride:
      'If your watch missed half of a split night, or if your legs feel leaden after lifting while systemic markers look green, trust your body and log your morning feel.',
    relatedGlossaryIds: ['resources', 'sleep', 'hrv', 'rhr', 'recent_load'],
  },
  {
    step: 2,
    id: 'tut_plan',
    title: "2. Read Today's Plan",
    subtitle: 'One clear cycling focus + one strength focus, dose-scaled to your Resources band.',
    readTime: '2 min',
    summary:
      "Today's Plan translates Morning Resources, your 7-day load, hard-day spacing (10-day Masters cadence), and leg-strength recency into a concrete session with exact power and HR ceilings.",
    liveHighlight: (ctx) => {
      const c = ctx.nextWorkout?.cycling;
      const s = ctx.nextWorkout?.strength;
      if (!c) return "Log a ride or sync wellness to generate Today's Plan.";
      return `Today's cycling focus: ${c.title} (${c.durationLabel}). Strength focus: ${s?.title ?? '—'}.`;
    },
    whatToLookFor: [
      'Zone 2 prescriptions use a POWER ceiling and an HR CAP (never an HR floor) — do not chase HR upward into Tempo.',
      'Check the 7-day rhythm strip to see where your next Quality day, Long Z2, Fresh Legs, and Full Rest days sit.',
      'Use the Feel Check cue during your first 10 minutes on the bike.',
    ],
    whenToOverride:
      'If legs feel heavy after 10 minutes of warm-up or HR climbs faster than usual at Z2 watts, drop down one tier to an easy spin or rest.',
    relatedGlossaryIds: ['dose_scaling', 'lt1', 'hard_day_density'],
  },
  {
    step: 3,
    id: 'tut_execution',
    title: '3. Execute the Session Cleanly',
    subtitle: 'Steady watts, strong cooling, talk-test check, and an easy cool-down.',
    readTime: '2 min',
    summary:
      'Execution quality matters more than heroic numbers. On Zone 2 days, stay conversational below your LT1 ceiling; on quality days, warm up gradually and respect cardiac stop criteria; in the gym, use 6–10 controlled reps with steady exhalation.',
    liveHighlight: (ctx) => {
      const p = ctx.profile?.lt1PowerWatts;
      const hr = ctx.profile?.lt1HrBpm;
      return `Your live aerobic guardrails: ${p != null ? `≤ ${Math.round(p)} W` : 'set LT1 W'} · ${hr != null ? `≤ ${Math.round(hr)} bpm` : 'set LT1 HR'} · 80–90 rpm smooth cadence.`;
    },
    whatToLookFor: [
      'Run a strong fan and drink electrolytes on indoor rides > 45 min — indoor heat drives artificial cardiac drift.',
      'Save your Biketerra ride first, then spin easy for 5 min before stepping off to avoid post-ride blood-pressure drops.',
      'Tag RPE (1–10) right after uploading so VeloLab captures how it actually felt.',
    ],
    whenToOverride:
      'Stop immediately for chest pressure, radiating pain, disproportionate breathlessness, or dizziness — no workout target ever overrides safety.',
    relatedGlossaryIds: ['lt1', 'decoupling', 'ef', 'srpe_load'],
  },
  {
    step: 4,
    id: 'tut_compliance',
    title: '4. Review Execution & Compliance',
    subtitle: 'See if the ride matched the plan — and why a number might be lying to you.',
    readTime: '2 min',
    summary:
      'After you upload a ride, the Ride Report grades execution against your intended targets (power ceiling, HR cap, cardiac drift, cadence) and compares Efficiency Factor only against intensity-matched prior rides.',
    liveHighlight: (ctx) => {
      const ef = ctx.period?.avgEfficiencyFactor;
      const dec = ctx.period?.avgDecouplingPct;
      return `Recent ride averages: EF ${fmtOpt(ef, ' W/bpm', 2)} · Decoupling ${fmtOpt(dec, '%', 1)}.`;
    },
    whatToLookFor: [
      'Ignore submaximal per-ride eFTP on easy Zone 2 rides — it only reflects your easy pacing, not a loss of FTP.',
      'Check whether decoupling was on a steady ride; hilly or variable-cadence rides make decoupling noisy.',
      'Look for any flagged strength set warnings (e.g. accidental rep typos) so your volume stats stay honest.',
    ],
    whenToOverride:
      'A single warm-room ride with 6% drift is a cooling clue, not a fitness regression. Look for trends across 3–4 matched rides.',
    relatedGlossaryIds: ['compliance', 'eftp', 'ef', 'decoupling'],
  },
  {
    step: 5,
    id: 'tut_weekly',
    title: '5. Zoom Out to Weekly Summary & Goals',
    subtitle: 'Daily decisions build the week; weekly trends prove whether the plan is working.',
    readTime: '2 min',
    summary:
      'Once a week, check the Weekly Check-In narrative and Goals panel: total TSS, Zone 2 hours by power, strength/leg coverage, sleep/HRV baseline, W/kg decomposition, and one clear priority for next week.',
    liveHighlight: (ctx) => {
      const g = ctx.goals;
      return g
        ? `Current Goals snapshot: ${g.currentWPerKg.toFixed(2)} W/kg · ${formatWeight(g.currentWeightKg, ctx.units)} · Protein target ~${g.dailyProteinTargetGrams} g/day.`
        : 'Log rides, strength sessions, and periodic weigh-ins to populate your Weekly Summary.';
    },
    whatToLookFor: [
      'Are Zone 2 hours by power trending up without crowding out your 1–2 weekly rest days?',
      'Did you log at least 1 fresh lower-body strength session this week?',
      'Is weight trending slowly (~0.5 lb / 0.25 kg per week) while hitting ~1.6 g/kg protein so muscle stays intact?',
    ],
    whenToOverride:
      'Every 4th build week (or whenever multi-day HRV + sleep dip together), take a deliberate ~50% TSS deload week — that is when the adaptation actually locks in.',
    relatedGlossaryIds: ['ctl', 'tsb', 'w_per_kg', 'vo2max'],
  },
];
