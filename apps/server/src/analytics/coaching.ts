import {
  DEFAULT_HR_ZONES,
  DEFAULT_POWER_ZONES,
  ageFromBirthYear,
  computeCleanStrengthStats,
  computeZoneRanges,
  estimateVo2Max,
  evaluateVo2Max,
  getAgeBracket,
  type AcuteLoadSummary,
  type CoachingInsight,
  type CoachingReport,
  type CoachingWeeklySummary,
  type DailyWellness,
  type PeriodSummary,
  type PmcPoint,
  type ProfileSnapshot,
  type WellnessBaseline,
  type WorkoutSummary,
} from '@velolab/shared';
import { computeAcuteLoadSummary } from './pmc.js';

function avg(nums: number[]): number | null {
  if (nums.length === 0) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

/**
 * Generates deterministic, physiology-grounded, Masters-aware coaching advice
 * ("How you're doing", "Do more of", "Do less of") from the selected timeline's rides
 * and optional overnight Sleep/HRV wellness baseline.
 */
export function computeCoachingReport(params: {
  periodWorkouts: WorkoutSummary[];
  allWorkouts: WorkoutSummary[];
  period: PeriodSummary;
  pmc: PmcPoint[];
  profile: ProfileSnapshot;
  wellnessEntries?: DailyWellness[];
  wellnessBaseline?: WellnessBaseline | null;
  acuteLoad?: AcuteLoadSummary | null;
}): CoachingReport {
  const {
    periodWorkouts,
    allWorkouts,
    period,
    pmc,
    profile,
    wellnessEntries = [],
    wellnessBaseline = null,
  } = params;
  const acuteLoad =
    params.acuteLoad ??
    computeAcuteLoadSummary({
      allWorkouts,
      pmc,
      profile,
      wellnessEntries,
      wellnessBaseline,
    });
  const age = ageFromBirthYear(profile.birthYear);
  const isMasters60 = age != null && age >= 60;
  const isMasters50 = age != null && age >= 50;
  const bracket = getAgeBracket(age);

  // Derive multi-day overnight recovery signals (avoiding single-night watch noise)
  const sleepAvg7d = wellnessBaseline?.sleepAvg7d ?? null;
  const hrvStatus = wellnessBaseline?.hrvStatus ?? 'unknown';
  const latestHrv = wellnessBaseline?.latestHrv ?? null;
  const hrvBandLow = wellnessBaseline?.hrvBandLow ?? null;
  const rhrElevated =
    wellnessBaseline?.latestRestingHr != null &&
    wellnessBaseline?.rhrAvg30d != null &&
    wellnessBaseline.latestRestingHr >= wellnessBaseline.rhrAvg30d + 3;

  const recentHrvEntries = [...wellnessEntries]
    .filter((w) => w.hrv != null)
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .slice(-3);
  const recentLowHrvDays =
    hrvBandLow != null
      ? recentHrvEntries.filter((w) => w.hrv! < hrvBandLow).length
      : 0;

  const sleepShort7d = sleepAvg7d != null && sleepAvg7d < 6.5;
  const sleepVeryShort7d = sleepAvg7d != null && sleepAvg7d < 6.2;
  const recoveryStrain =
    recentLowHrvDays >= 2 ||
    (hrvStatus === 'below' && (sleepShort7d || rhrElevated));

  const rides = periodWorkouts
    .filter((w) => !w.isCroppedSubset)
    .sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1));

  if (rides.length === 0) {
    return {
      headline: 'No rides in this date range yet',
      subheadline: 'Import .fit files or expand your date window to unlock personalized trend coaching.',
      ageBracketLabel: bracket.label,
      ridesAnalyzed: 0,
      insights: [],
    };
  }

  const insights: CoachingInsight[] = [];

  // 1) VO2 Max & Age-Graded Aerobic Ceiling (with explicit weight-goal leverage coaching)
  const best5mPeriod = period.mmp.find((m) => m.durationSec === 300)?.watts ?? null;
  const vo2 = estimateVo2Max({
    best5mWatts: best5mPeriod,
    ftpWatts: profile.ftpWatts,
    weightKg: profile.weightKg,
    maxHr: profile.maxHr,
    restingHr: profile.restingHr,
  });
  const vo2Rating = evaluateVo2Max(vo2?.value ?? null, age, profile.sex);
  if (vo2 && vo2Rating) {
    const prefix = vo2.isSubmaximalFloor ? '≥ ' : '';
    const goalWeightKg =
      profile.weightKg > 68 ? Math.round(profile.weightKg * 0.9 * 10) / 10 : null;
    const vo2AtGoalWt =
      goalWeightKg != null && (vo2.source === '5m_power' || vo2.source === 'ftp')
        ? estimateVo2Max({
            best5mWatts: best5mPeriod,
            ftpWatts: profile.ftpWatts,
            weightKg: goalWeightKg,
            maxHr: profile.maxHr,
            restingHr: profile.restingHr,
          })
        : null;
    const vo2WtGain =
      vo2AtGoalWt != null ? Math.round((vo2AtGoalWt.value - vo2.value) * 10) / 10 : null;
    const weightLeverageNote =
      vo2AtGoalWt != null && vo2WtGain != null && vo2WtGain >= 1.5
        ? ` Because VO2 max scales inversely with body weight (mL/kg/min), a 10% weight reduction alone — at your exact same power — would lift it from ${vo2.value.toFixed(1)} → ${vo2AtGoalWt.value.toFixed(1)} mL/kg/min (+${vo2WtGain.toFixed(1)}, often a bigger jump than power gains alone). Pair sustainable weight loss (~0.5 lb/wk) with strength training to protect lean muscle.`
        : '';

    insights.push({
      id: 'vo2_standing',
      category: 'how_youre_doing',
      tone: vo2Rating.tierLabel === 'Superior' || vo2Rating.tierLabel === 'Excellent' || vo2Rating.tierLabel === 'Good' ? 'positive' : 'focus',
      title: `VO2 Max: ${vo2Rating.tierLabel} for ${vo2Rating.ageGroupLabel}`,
      metricBadge: `${prefix}${vo2.value.toFixed(1)} mL/kg/min`,
      summary: `Your estimated cycling VO2 max is ${prefix}${vo2.value.toFixed(1)} mL/kg/min (${vo2Rating.tierLabel}, ${vo2Rating.percentileHint} for ${vo2Rating.ageGroupLabel}) across ${rides.length} ride${rides.length === 1 ? '' : 's'}.${vo2.isSubmaximalFloor ? ' Based on a submaximal 5-min best — treat as a floor (±10% vs lab).' : ''}`,
      action:
        (vo2.source === '5m_power'
          ? 'Keep 1 focused 3–5 minute climb or interval effort every 7–10 days (gradually built) to maintain or lift your aerobic ceiling.'
          : 'Include a controlled 5-minute climb on a future ride to sharpen this estimate from live 5-min power.') +
        weightLeverageNote,
    });
  }

  // 2) Aerobic Efficiency (EF) Trend & Systemic vs. Peripheral Fatigue Distinction
  const efRides = rides.filter((w) => w.efficiencyFactor != null && w.durationSec >= 1500);
  if (efRides.length >= 4) {
    const mid = Math.floor(efRides.length / 2);
    const earlySlice = efRides.slice(0, mid);
    const lateSlice = efRides.slice(mid);
    const earlyEf = avg(earlySlice.map((w) => w.efficiencyFactor!));
    const lateEf = avg(lateSlice.map((w) => w.efficiencyFactor!));
    const earlyIf = avg(
      earlySlice.map((w) => w.intensityFactor).filter((v): v is number => v != null)
    );
    const lateIf = avg(
      lateSlice.map((w) => w.intensityFactor).filter((v): v is number => v != null)
    );
    // Only compare raw EF across halves when average ride intensity is comparable (±0.08 IF),
    // because lower-watt Zone 2 rides mathematically have lower NP/AvgHR due to resting HR.
    const intensityComparable =
      earlyIf == null || lateIf == null || Math.abs(lateIf - earlyIf) <= 0.08;
    if (intensityComparable && earlyEf != null && lateEf != null && earlyEf > 0) {
      const pctChange = ((lateEf - earlyEf) / earlyEf) * 100;
      if (pctChange >= 2.5) {
        insights.push({
          id: 'ef_rising',
          category: 'how_youre_doing',
          tone: 'positive',
          title: 'Aerobic Efficiency (EF) Is Climbing',
          metricBadge: `+${pctChange.toFixed(1)}% EF (${efRides.length} rides)`,
          summary: `Your watts-per-heartbeat improved from ${earlyEf.toFixed(2)} to ${lateEf.toFixed(2)} across ${efRides.length} rides — a classic sign of a stronger aerobic engine.`,
          action: 'Keep stacking steady Zone 2 endurance rides; your cardiovascular system is adapting well.',
        });
      } else if (pctChange <= -3.5) {
        const hasWellness = wellnessBaseline != null && wellnessBaseline.daysCount >= 3;
        const fatigueTypeNote =
          recoveryStrain || sleepShort7d
            ? ` Systemic overnight markers (${[
                sleepAvg7d != null ? `${sleepAvg7d.toFixed(1)}h 7d sleep` : null,
                hrvStatus === 'below' && latestHrv != null ? `HRV ${Math.round(latestHrv)} ms` : null,
              ]
                .filter(Boolean)
                .join(' · ')}) also point toward systemic recovery debt.`
            : hasWellness
              ? ` Because your overnight Sleep/HRV/RHR look calm, this looks like peripheral/muscular training fatigue or indoor heat rather than systemic under-recovery.`
              : ' This often signals accumulated muscular fatigue, indoor heat, or dehydration.';
        insights.push({
          id: 'ef_dipping',
          category: 'do_less',
          tone: 'caution',
          title:
            hasWellness && !recoveryStrain && !sleepShort7d
              ? 'Peripheral Fatigue or Heat — EF Dipping'
              : 'Aerobic Efficiency Slightly Dipping',
          metricBadge: `${pctChange.toFixed(1)}% EF (${efRides.length} rides)`,
          summary: `Recent rides averaged ${lateEf.toFixed(2)} W/bpm vs. ${earlyEf.toFixed(2)} earlier (${efRides.length} rides analyzed).${fatigueTypeNote}`,
          action:
            'Ease intensity for 2–3 days, maximize indoor fan cooling & electrolytes, and let leg muscles freshen up before pushing hard again.',
        });
      }
    }
  }

  const aerobicHrCeiling = profile.lt1HrBpm ?? Math.round((profile.maxHr || 170) * 0.75);
  const isLowHrSettlingRide = (w: WorkoutSummary): boolean => {
    if (w.aerobicDecouplingPct == null || w.aerobicDecouplingPct <= 5) return false;
    if (w.firstHalf?.avgHr == null || w.secondHalf?.avgHr == null) return false;
    const deltaBpm = Math.round(w.secondHalf.avgHr - w.firstHalf.avgHr);
    return w.secondHalf.avgHr <= aerobicHrCeiling && deltaBpm <= 8;
  };
  const decRides = rides.filter(
    (w) => w.aerobicDecouplingPct != null && w.durationSec >= 2400 && !isLowHrSettlingRide(w)
  );
  const avgDec = avg(decRides.map((w) => w.aerobicDecouplingPct!));
  const avgDriftBpm = avg(
    decRides
      .filter((w) => w.firstHalf?.avgHr != null && w.secondHalf?.avgHr != null)
      .map((w) => w.secondHalf!.avgHr! - w.firstHalf!.avgHr!)
  );
  if (avgDec != null) {
    const bpmText =
      avgDriftBpm != null
        ? `${avgDriftBpm >= 0 ? '+' : ''}${Math.round(avgDriftBpm)} bpm, `
        : '';
    if (avgDec < 5) {
      insights.push({
        id: 'decoupling_strong',
        category: 'how_youre_doing',
        tone: 'positive',
        title: 'Strong Aerobic Durability (<5% Drift)',
        metricBadge: `${bpmText}${avgDec.toFixed(1)}% Pa:Hr`,
        summary: `Your heart rate stayed tightly coupled to power from start to finish on longer rides (${decRides.length} ride${decRides.length === 1 ? '' : 's'} analyzed).`,
        action: 'You have mastered this ride duration — you can comfortably extend your weekly long ride by 10–15 minutes.',
      });
    } else if (avgDec > 7.5 && decRides.length >= 2) {
      insights.push({
        id: 'decoupling_high',
        category: 'do_less',
        tone: 'caution',
        title: 'Noticeable Late-Ride Cardiac Drift',
        metricBadge: `${bpmText}${avgDec.toFixed(1)}% Pa:Hr`,
        summary: `Heart rate drifted noticeably in the second half across ${decRides.length} longer rides (avg ${bpmText}${avgDec.toFixed(1)}% decoupling).`,
        action: 'Check indoor fan airflow, hydration/electrolytes, and residual leg fatigue before reading this as a fitness dip.',
      });
    }
  }

  // 3) Intensity Distribution (explicitly labeled by power) + Power-vs-HR Zone Misalignment
  const totalPowerSec = period.powerZones.reduce((s, z) => s + z.seconds, 0);
  const totalHrSec = period.hrZones.reduce((s, z) => s + z.seconds, 0);
  if (totalPowerSec >= 900) {
    const z12Pct =
      (((period.powerZones[0]?.seconds ?? 0) + (period.powerZones[1]?.seconds ?? 0)) /
        totalPowerSec) *
      100;
    const z3Pct = ((period.powerZones[2]?.seconds ?? 0) / totalPowerSec) * 100;
    const z4PlusPct =
      (period.powerZones.slice(3).reduce((s, z) => s + z.seconds, 0) / totalPowerSec) * 100;

    if (totalHrSec >= 900) {
      const z12HrPct =
        (((period.hrZones[0]?.seconds ?? 0) + (period.hrZones[1]?.seconds ?? 0)) / totalHrSec) *
        100;
      const hrZoneRanges = computeZoneRanges(
        profile.lthr,
        profile.hrZones && profile.hrZones.length >= 2 ? profile.hrZones : DEFAULT_HR_ZONES
      );
      const hrZ2Ceiling = hrZoneRanges[1]?.maxVal ?? Math.round(profile.lthr * 0.89);
      const hrAlignedToLt1 =
        profile.lt1HrBpm != null && hrZ2Ceiling <= profile.lt1HrBpm + 3;

      if (z12HrPct - z12Pct >= 25) {
        if (hrAlignedToLt1) {
          insights.push({
            id: 'zone_aligned_tempo_at_z2_hr',
            category: 'how_youre_doing',
            tone: 'focus',
            title: 'HR Zones Aligned to LT1 — Gap Reflects Tempo Pacing',
            metricBadge: `HR Z2 ≤${hrZ2Ceiling} vs LT1 ${profile.lt1HrBpm} bpm`,
            summary: `Your HR Z2 ceiling (${hrZ2Ceiling} bpm) now aligns with your Talk-Test LT1 (${profile.lt1HrBpm} bpm). The remaining gap (${z12Pct.toFixed(0)}% Z1–2 by power vs ${z12HrPct.toFixed(0)}% by HR across ${rides.length} rides) reflects riding tempo watts at calm Z2 heart rates — strong cardiac efficiency relative to muscular aerobic base.`,
            action:
              'Keep pacing easy rides by power ceiling (≤ LT1 W) rather than chasing HR up.',
          });
        } else {
          insights.push({
            id: 'zone_misalignment_hr_high',
            category: 'do_less',
            tone: 'focus',
            title: 'HR Zones Shifted High vs. Power Zones',
            metricBadge: `${z12Pct.toFixed(0)}% Z1–2 power vs ${z12HrPct.toFixed(0)}% HR`,
            summary: `Across ${rides.length} ride${rides.length === 1 ? '' : 's'}, ${z12HrPct.toFixed(0)}% of time was in Z1–Z2 by HR vs. only ${z12Pct.toFixed(0)}% by power. This usually means LTHR (${profile.lthr} bpm) is overestimated and your cardiac fitness outpaces muscular oxidative capacity.`,
            action:
              'Anchor Zone 2 by power ceiling and set your Talk-Test LT1 HR cap in Profile Settings → Anchor Audit so you do not drift into tempo chasing an HR floor.',
          });
        }
      } else if (z12Pct - z12HrPct >= 25) {
        insights.push({
          id: 'zone_misalignment_hr_low',
          category: 'do_less',
          tone: 'focus',
          title: 'Heart Rate Running High vs. Power Zones',
          metricBadge: `${z12Pct.toFixed(0)}% Z1–2 power vs ${z12HrPct.toFixed(0)}% HR`,
          summary: `Across ${rides.length} ride${rides.length === 1 ? '' : 's'}, HR spent noticeably more time above Z2 than power did — often caused by indoor heat, dehydration, fatigue, or a conservative LTHR.`,
          action:
            'Boost fan cooling and hydration first; if HR stays elevated on fresh cool rides, review your LTHR & LT1 anchors in Profile Settings.',
        });
      }
    }

    if (z3Pct >= 28 && z4PlusPct < 10) {
      insights.push({
        id: 'grey_zone_creep',
        category: 'do_less',
        tone: 'caution',
        title: 'Less "Grey Zone" Tempo (Z3 by Power)',
        metricBadge: `${z3Pct.toFixed(0)}% in Z3 (by power)`,
        summary: `You spent ${z3Pct.toFixed(0)}% of your time in Zone 3 Tempo by power (${rides.length} rides). Too much middle-gear riding adds fatigue without the full aerobic benefit of easy Z2 or the ceiling boost of Z4/Z5.`,
        action: 'Polarize your week: keep easy days genuinely conversational in Z2, and save your legs for 1 crisp Z4/Z5 session.',
      });
    } else if (z12Pct >= 68 && z4PlusPct >= 5) {
      insights.push({
        id: 'polarized_great',
        category: 'how_youre_doing',
        tone: 'positive',
        title: 'Well-Balanced Polarized Intensity',
        metricBadge: `${z12Pct.toFixed(0)}% Z1–Z2 · ${z4PlusPct.toFixed(0)}% Z4+ (power)`,
        summary: `Your power distribution across ${rides.length} rides closely follows the proven 80/20 endurance model — plenty of aerobic base paired with purposeful hard work.`,
        action: 'Stay the course! This ratio maximizes fitness gains while keeping recovery debt manageable.',
      });
    }

    if (z12Pct < 55) {
      const pZones = computeZoneRanges(
        profile.ftpWatts,
        profile.powerZones && profile.powerZones.length >= 2 ? profile.powerZones : DEFAULT_POWER_ZONES
      );
      const z2 = pZones[1];
      const ceilingW = profile.lt1PowerWatts ?? z2.maxVal;

      // Credit meaningful Z1-Z2 improvement from the latest ride
      let prevZ12Pct: number | null = null;
      if (rides.length >= 2) {
        const priorRides = rides.slice(0, -1);
        let priorTot = 0;
        let priorZ12 = 0;
        for (const pr of priorRides) {
          for (const z of pr.powerZones) {
            priorTot += z.seconds;
            if (z.zone <= 2) priorZ12 += z.seconds;
          }
        }
        if (priorTot >= 900) {
          prevZ12Pct = (priorZ12 / priorTot) * 100;
        }
      }
      const improvedSignificantly = prevZ12Pct != null && z12Pct - prevZ12Pct >= 4;

      insights.push({
        id: 'more_z2_base',
        category: improvedSignificantly ? 'how_youre_doing' : 'do_more',
        tone: improvedSignificantly ? 'positive' : 'focus',
        title: improvedSignificantly
          ? 'Zone 2 Aerobic Share Rising — Keep Going'
          : 'More Pure Zone 2 Aerobic Base',
        metricBadge: improvedSignificantly
          ? `${z12Pct.toFixed(0)}% Z1–Z2 (up from ${prevZ12Pct!.toFixed(0)}%)`
          : `${z12Pct.toFixed(0)}% in Z1–Z2 (by power)`,
        summary: improvedSignificantly
          ? `Nice progress: Z1–Z2 time by power climbed from ${prevZ12Pct!.toFixed(0)}% to ${z12Pct.toFixed(0)}% after your latest ride (${rides.length} rides). Keep stacking disciplined aerobic rides toward a 65%+ base.`
          : `Only ${z12Pct.toFixed(0)}% of your riding time was in Z1–Z2 by power (${rides.length} rides). Building mitochondria and capillary density happens best below your LT1 aerobic ceiling.`,
        action: `Aim for 1–2 relaxed rides per week staying below ${ceilingW} W (${z2.minVal}–${ceilingW} W) at 80–90 rpm${profile.lt1HrBpm ? ` with HR cap ≤ ${profile.lt1HrBpm} bpm` : ''}.`,
      });
    }

    if (z4PlusPct < 4 && rides.length >= 2) {
      insights.push({
        id: 'more_vo2_pop',
        category: 'do_more',
        tone: 'focus',
        title: isMasters50 ? 'Add 1 Short High-Intensity Touch / 7–10 Days' : 'More Threshold / VO2 Stimulus',
        metricBadge: `${z4PlusPct.toFixed(1)}% in Z4+ (by power)`,
        summary: isMasters50
          ? `Only ${z4PlusPct.toFixed(1)}% of your time was above threshold by power (${rides.length} rides). For ${bracket.label} cyclists, VO2 max declines fastest without an occasional controlled high-intensity spark.`
          : `Very little time spent in Z4–Z7 by power (${z4PlusPct.toFixed(1)}%). Your aerobic base is ready for a small dose of intensity.`,
        action: 'Every 7–10 days when fresh, include 4×3 min controlled climbs after a full warm-up (building intensity gradually).',
      });
    }
  }

  // 4) Fatigue, Form (TSB), Agreement Rule & Acute Load Intelligence
  const latestPmc = pmc[pmc.length - 1] ?? null;
  if (latestPmc) {
    const tsbLimit = isMasters60 ? -20 : -30;
    const isPmcWarmingUp = latestPmc.isCalibrating;

    if (acuteLoad.agreementState === 'systemic_critical') {
      insights.push({
        id: 'fatigue_high',
        category: 'do_less',
        tone: 'caution',
        title: 'Systemic Fatigue — Rest Needed',
        metricBadge: `${Math.round(acuteLoad.tss7d)} TSS (${acuteLoad.loadRatio7d.toFixed(2)}×) · Wellness Low`,
        summary: acuteLoad.agreementDetail,
        action: 'Take 1–2 rest days or a gentle 30-min Z1 spin so your body absorbs the recent work.',
      });
    } else if (latestPmc.tsb < tsbLimit) {
      if (isPmcWarmingUp) {
        const rangeLabel = latestPmc.tsbRange
          ? ` (${latestPmc.tsbRange[0].toFixed(0)} to ${latestPmc.tsbRange[1].toFixed(0)})`
          : '';
        insights.push({
          id: 'pmc_calibrating',
          category: 'do_more',
          tone: 'focus',
          title: 'PMC Baseline Still Calibrating',
          metricBadge: `TSB ${latestPmc.tsb.toFixed(1)}${rangeLabel} · ${Math.round(latestPmc.pmcConfidence * 100)}% real`,
          summary: `Form (TSB ${latestPmc.tsb.toFixed(1)}) is still calibrating from your typical-week prior (${Math.round(latestPmc.pmcConfidence * 100)}% real-data weight). Form zones activate at 60% real weight.`,
          action:
            'Guide recovery by 7-day load ratio, overnight HRV/RHR, sleep, and how your legs feel until PMC finishes calibrating.',
        });
      } else {
        // Agreement Rule: TSB alone NEVER implies systemic critical fatigue when wellness is calm
        insights.push({
          id: 'fatigue_peripheral',
          category: 'do_less',
          tone: 'focus',
          title: 'Peripheral Load — Keep It Aerobic',
          metricBadge: `TSB ${latestPmc.tsb.toFixed(1)} · Wellness Calm`,
          summary: `Your Form (TSB ${latestPmc.tsb.toFixed(1)}) shows accumulated training load, but overnight sleep, HRV, and RHR remain calm. This points to peripheral/muscular fatigue rather than systemic overload.`,
          action: 'Keep rides aerobic (Zone 2) or take an easy spin until legs feel snappy again.',
        });
      }
    } else if (!isPmcWarmingUp && latestPmc.tsb >= 5 && latestPmc.tsb <= 25 && allWorkouts.length >= 5) {
      if (recoveryStrain || (hrvStatus === 'below' && sleepShort7d)) {
        insights.push({
          id: 'form_fresh_mixed',
          category: 'do_less',
          tone: 'focus',
          title: 'Training Load Light — Check How You Feel',
          metricBadge: `TSB +${latestPmc.tsb.toFixed(1)} · Recovery Dip`,
          summary: `Your training Form (TSB +${latestPmc.tsb.toFixed(1)}) looks rested on paper, but recent overnight signals (${[
            sleepAvg7d != null ? `${sleepAvg7d.toFixed(1)}h 7d sleep` : null,
            latestHrv != null ? `HRV ${Math.round(latestHrv)} ms` : null,
          ]
            .filter(Boolean)
            .join(' · ')}) are below baseline.`,
          action: 'Start with a 10–15 min warm-up: if legs and HR feel snappy, proceed; if you feel flat, keep today easy Zone 2.',
        });
      } else {
        insights.push({
          id: 'form_fresh',
          category: 'how_youre_doing',
          tone: 'positive',
          title: 'Fresh & Primed for a Strong Effort',
          metricBadge: `TSB +${latestPmc.tsb.toFixed(1)}`,
          summary: 'Your fatigue has cleared while fitness remains intact — an ideal readiness window.',
          action: 'Great time for a fast Biketerra group ride, a target climb PR, or a hard 12–20 min effort.',
        });
      }
    }
  }

  // 4b) Multi-Day Overnight Sleep & HRV Recovery Trend (only with >= 3 synced days)
  if (wellnessBaseline && wellnessBaseline.daysCount >= 3) {
    if (recoveryStrain || (sleepVeryShort7d && (hrvStatus === 'below' || rhrElevated))) {
      const badgeParts = [
        sleepAvg7d != null ? `${sleepAvg7d.toFixed(1)}h 7d` : null,
        latestHrv != null ? `HRV ${Math.round(latestHrv)} ms` : null,
      ].filter(Boolean);
      insights.push({
        id: 'wellness_recovery_strain',
        category: 'do_less',
        tone: 'caution',
        title: 'Overnight Recovery Signals Trending Low',
        metricBadge: badgeParts.join(' · ') || 'Recovery Watch',
        summary: `Multi-day overnight markers show signs of strain${
          sleepAvg7d != null ? ` (${sleepAvg7d.toFixed(1)}h 7-day sleep avg` : ''
        }${
          latestHrv != null
            ? `${sleepAvg7d != null ? ', ' : ' ('}HRV ${Math.round(latestHrv)} ms`
            : ''
        }${
          rhrElevated && wellnessBaseline.latestRestingHr != null
            ? `, RHR ${Math.round(wellnessBaseline.latestRestingHr)} bpm`
            : ''
        }${sleepAvg7d != null || latestHrv != null ? ')' : ''}.`,
        action:
          'If you also feel sluggish or notice elevated HR/RPE on the bike, favor easy Zone 2 or rest; if you feel sharp and your watch simply missed split sleep, trust how you feel.',
      });
    } else if (sleepVeryShort7d) {
      insights.push({
        id: 'wellness_sleep_short',
        category: 'do_more',
        tone: 'focus',
        title: 'Watch Logged Shorter 7-Day Sleep',
        metricBadge: `${sleepAvg7d!.toFixed(1)}h 7d avg`,
        summary: `Your watch averaged ${sleepAvg7d!.toFixed(1)} hours/night over the past week, though overnight HRV has stayed steady.`,
        action:
          'If you feel well-rested and the watch simply undercounted split nights, no worry — otherwise adding 30–45 minutes of sleep helps Masters aerobic adaptation and weight goals.',
      });
    } else if (
      sleepAvg7d != null &&
      sleepAvg7d >= 7.0 &&
      (hrvStatus === 'normal' || hrvStatus === 'above') &&
      !rhrElevated
    ) {
      insights.push({
        id: 'wellness_recovery_strong',
        category: 'how_youre_doing',
        tone: 'positive',
        title: 'Strong Overnight Sleep & HRV Recovery',
        metricBadge: `${sleepAvg7d.toFixed(1)}h 7d${latestHrv != null ? ` · ${Math.round(latestHrv)} ms` : ''}`,
        summary: `Your 7-day sleep average (${sleepAvg7d.toFixed(1)}h) and overnight HRV (${
          hrvStatus === 'above' ? 'above normal baseline' : 'steady inside baseline'
        }) show your body is absorbing training well.`,
        action: 'Great recovery foundation — stay consistent with your current sleep routine as you build Zone 2 volume.',
      });
    }
  }

  // Check back-to-back hard days for Masters 55+
  if (isMasters50 && rides.length >= 2) {
    let consecutiveHard = 0;
    for (let i = 1; i < rides.length; i++) {
      const prev = rides[i - 1];
      const curr = rides[i];
      const diffDays =
        (new Date(curr.startedAt.slice(0, 10)).getTime() -
          new Date(prev.startedAt.slice(0, 10)).getTime()) /
        86400000;
      const prevHard = (prev.intensityFactor ?? 0) >= 0.85 || (prev.tss ?? 0) >= 90;
      const currHard = (curr.intensityFactor ?? 0) >= 0.85 || (curr.tss ?? 0) >= 90;
      if (diffDays <= 1 && prevHard && currHard) consecutiveHard++;
    }
    if (consecutiveHard > 0) {
      insights.push({
        id: 'masters_spacing',
        category: 'do_less',
        tone: 'caution',
        title: 'Avoid Back-to-Back Hard Days',
        metricBadge: `${consecutiveHard}× stacked`,
        summary: `You stacked hard sessions (IF ≥ 0.85 or TSS ≥ 90) on consecutive days. For ${bracket.label} athletes, 48 hours between hard days yields bigger gains.`,
        action: 'Alternate hard rides with an easy Z1/Z2 spin or full rest day.',
      });
    }
  }

  // 4c) Dense 7-day Load Spike, Monotony & Ramp Check (works with limited history, incl. strength)
  if (acuteLoad.loadRatioStatus !== 'normal' || acuteLoad.monotonyRisk || acuteLoad.rampCaution) {
    const badgeParts = [
      `${Math.round(acuteLoad.tss7d)} TSS (${acuteLoad.loadRatio7d.toFixed(2)}×)`,
      acuteLoad.monotonyRisk ? `Monotony ${acuteLoad.monotony7d.toFixed(1)}` : null,
    ].filter(Boolean);
    insights.push({
      id: 'dense_load_week',
      category: 'do_less',
      tone: acuteLoad.loadRatioStatus === 'jeopardy' ? 'caution' : 'focus',
      title:
        acuteLoad.loadRatioStatus === 'jeopardy'
          ? 'High 7-Day Load Jeopardy (>1.5× Typical)'
          : acuteLoad.monotonyRisk
            ? 'High Training Monotony & Strain'
            : 'Dense 7-Day Load Spike',
      metricBadge: badgeParts.join(' · '),
      summary: `${acuteLoad.agreementDetail}${acuteLoad.rampReason ? ` ${acuteLoad.rampReason}.` : ''}`,
      action:
        'Follow this block with 1–2 full rest days or gentle Zone 2 spins (rest days also lower Foster monotony and protect adaptation).',
    });
  }

  // 5) Cadence & Pacing Smoothness
  const cadRides = rides.filter((w) => w.avgCadence != null && w.avgCadence > 0);
  const avgCad = avg(cadRides.map((w) => w.avgCadence!));
  if (avgCad != null && avgCad < 75) {
    insights.push({
      id: 'cadence_low',
      category: 'do_more',
      tone: 'focus',
      title: 'Spin Slightly Lighter Gears on Zone 2 Rides',
      metricBadge: `${Math.round(avgCad)} rpm avg (${cadRides.length} rides)`,
      summary: `Your average cadence (${Math.round(avgCad)} rpm) is on the low-torque side, placing extra strain on leg muscles and knees. Higher cadence shifts load onto your cardiovascular system (your strength) and off muscular endurance.`,
      action: 'Shift 1–2 gears easier on Zone 2 rides to sit around 80–90 rpm on flats and 75–85 rpm on climbs.',
    });
  }

  const enduranceRides = rides.filter(
    (w) => w.workoutType === 'endurance' && w.variabilityIndex != null
  );
  const avgEnduranceVi = avg(enduranceRides.map((w) => w.variabilityIndex!));
  if (avgEnduranceVi != null && avgEnduranceVi > 1.15) {
    insights.push({
      id: 'pacing_surgy',
      category: 'do_less',
      tone: 'focus',
      title: 'Less Surging on Endurance Rides',
      metricBadge: `VI ${avgEnduranceVi.toFixed(2)}`,
      summary: `Your endurance rides averaged a Variability Index of ${avgEnduranceVi.toFixed(2)}, meaning lots of power spikes and coasting.`,
      action: 'Feather short rollers instead of sprinting over them — smoother power saves glycogen and improves aerobic adaptation.',
    });
  }

  // 5b) Cross-Training Awareness (Strength classification, leg-gap >10d, rep-range nudge)
  const strengthSessions = rides.filter((w) => w.workoutType === 'strength');
  const hikeSessions = rides.filter((w) => w.workoutType === 'hike');
  if (strengthSessions.length > 0 || hikeSessions.length > 0) {
    const legSessions = strengthSessions.filter((w) =>
      w.strengthExercises.some((ex) => ex.muscleGroup === 'legs' || ex.muscleGroup === 'full_body')
    );
    insights.push({
      id: 'cross_training_balance',
      category: 'how_youre_doing',
      tone: 'positive',
      title: 'Strong Multi-Modal Longevity Mix',
      metricBadge: `${strengthSessions.length} gym · ${hikeSessions.length} hike`,
      summary: `You paired your cycling with ${strengthSessions.length} strength session${strengthSessions.length === 1 ? '' : 's'} and ${hikeSessions.length} hike${hikeSessions.length === 1 ? '' : 's'} in this window — ideal for preserving muscle mass, bone density, and joint health.`,
      action:
        legSessions.length > 0
          ? 'Keep leg-strength days separated by ≥48h from hard rides so you lift fresh and ride fresh.'
          : 'Log your exercises in the Cross-Training tab to track strength progression alongside cycling.',
    });

    // Check >10-day gap since last logged leg session (when exercises have been tagged)
    const allStrength = allWorkouts
      .filter((w) => !w.isCroppedSubset && w.workoutType === 'strength')
      .sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1));
    const latestActivityDate = rides[rides.length - 1]?.startedAt.slice(0, 10) ?? period.endDate;
    const latestLegSession = [...allStrength]
      .reverse()
      .find((w) =>
        w.strengthExercises.some((ex) => ex.muscleGroup === 'legs' || ex.muscleGroup === 'full_body')
      );
    const anyTaggedExercises = allStrength.some((w) => w.strengthExercises.length > 0);
    if (anyTaggedExercises) {
      const daysSinceLegs = latestLegSession
        ? Math.round(
            (new Date(`${latestActivityDate}T00:00:00Z`).getTime() -
              new Date(`${latestLegSession.startedAt.slice(0, 10)}T00:00:00Z`).getTime()) /
              86400000
          )
        : 99;
      if (daysSinceLegs > 10) {
        insights.push({
          id: 'strength_leg_gap',
          category: 'do_more',
          tone: 'focus',
          title: 'Schedule a Fresh Lower-Body Strength Session',
          metricBadge: latestLegSession ? `${daysSinceLegs}d since legs` : 'No legs logged',
          summary: latestLegSession
            ? `It has been ${daysSinceLegs} days since your last logged lower-body session. Regular weekly leg work protects cycling economy, climbing torque, and bone density.`
            : 'No lower-body exercises logged yet across your strength sessions.',
          action:
            'Add 1 fresh leg session (squat/press, hip hinge, split squats, calves) separated by ≥48h from hard rides.',
        });
      }

      // Check if recent logged strength sets are predominantly light/high-rep (12–20+ reps),
      // strictly excluding implausible/flagged sets (e.g., >50 reps typos)
      const recentReps: number[] = [];
      let excludedFlaggedCount = 0;
      for (const s of strengthSessions.slice(-4)) {
        const clean = computeCleanStrengthStats(s.strengthExercises, {
          bodyweightKg: s.weightUsedKg > 0 ? s.weightUsedKg : profile.weightKg,
        });
        recentReps.push(...clean.cleanRepsList);
        excludedFlaggedCount += clean.flaggedSets.length;
      }
      const avgReps = avg(recentReps);
      if (recentReps.length >= 4 && avgReps != null && avgReps >= 12) {
        insights.push({
          id: 'strength_rep_range_nudge',
          category: 'do_more',
          tone: 'focus',
          title: 'Nudge Main Lifts Toward 6–10 Controlled Reps',
          metricBadge: `Avg ${avgReps.toFixed(0)} reps/set`,
          summary: `Your recent logged sets averaged ${avgReps.toFixed(1)} reps (endurance/hypertrophy range${
            excludedFlaggedCount > 0
              ? `; ${excludedFlaggedCount} implausible set${excludedFlaggedCount === 1 ? '' : 's'} excluded`
              : ''
          }). Slightly heavier, shorter sets (6–10 controlled reps) deliver stronger gains in cycling economy and bone density.`,
          action:
            'Gradually add a little weight on compound lifts to sit around 6–10 reps with 2 reps in reserve (RPE 7–8) and steady breathing (no breath-holding).',
        });
      }
    }
  }

  // 6) Consistency / Early History encouragement
  if (rides.length < 5) {
    insights.push({
      id: 'more_consistency',
      category: 'do_more',
      tone: 'focus',
      title: 'Keep Logging Rides to Sharpen Trends',
      metricBadge: `${rides.length} ride${rides.length === 1 ? '' : 's'} logged`,
      summary: `You have ${rides.length} ride${rides.length === 1 ? '' : 's'} in this window. Aiming for 3–4 rides/week (even 40–60 min each) unlocks reliable EF, PMC, and VO2 max trend lines.`,
      action: 'Drop in your `.fit` files after each ride and tag your RPE (1–10) in the Workout Journal.',
    });
  }

  // Build concise 7-day Weekly Executive Summary
  const latestRefDate =
    rides[rides.length - 1]?.startedAt.slice(0, 10) ?? period.endDate;
  const refTs = new Date(`${latestRefDate}T00:00:00Z`).getTime();
  const last7All = allWorkouts.filter((w) => {
    if (w.isCroppedSubset) return false;
    const diff = (refTs - new Date(`${w.startedAt.slice(0, 10)}T00:00:00Z`).getTime()) / 86400000;
    return diff >= 0 && diff <= 7;
  });
  const last7Rides = last7All.filter((w) => w.workoutType !== 'strength' && w.workoutType !== 'hike');
  const last7Strength = last7All.filter((w) => w.workoutType === 'strength');
  const tss7d = Math.round(last7All.reduce((s, w) => s + (w.tss ?? 0), 0));
  const z2Hours7d =
    Math.round(
      (last7Rides.reduce(
        (s, w) => s + (w.powerZones.find((z) => z.zone === 2)?.seconds ?? 0),
        0
      ) /
        3600) *
        10
    ) / 10;

  const firstCaution = insights.find((i) => i.tone === 'caution');
  const firstFocus = insights.find((i) => i.category === 'do_more');
  const priority = firstCaution
    ? `${firstCaution.title}: ${firstCaution.action}`
    : firstFocus
      ? `${firstFocus.title}: ${firstFocus.action}`
      : 'Stay steady with 2–3 conversational Zone 2 rides, 2 spaced strength sessions, and 2 full rest days.';

  // Plain-language Weekly Summary Narrative (E7): load vs plan, power zones, strength, wellness, priority
  const last7TotalPowerSec = last7Rides.reduce(
    (sum, r) => sum + r.powerZones.reduce((s, z) => s + z.seconds, 0),
    0
  );
  const last7Z12Pct =
    last7TotalPowerSec > 0
      ? Math.round(
          (last7Rides.reduce(
            (sum, r) =>
              sum +
              r.powerZones
                .filter((z) => z.zone <= 2)
                .reduce((s, z) => s + z.seconds, 0),
            0
          ) /
            last7TotalPowerSec) *
            100
        )
      : null;
  const last7LegCount = last7Strength.filter((s) =>
    s.strengthExercises.some((e) => e.muscleGroup === 'legs' || e.muscleGroup === 'full_body')
  ).length;
  const loadSentence = `Over the last 7 days you logged ${Math.round(acuteLoad.tss7d)} TSS (${acuteLoad.loadRatio7d.toFixed(2)}× your ${Math.round(acuteLoad.typicalWeeklyTss)} TSS typical week) across ${last7Rides.length} ride${last7Rides.length === 1 ? '' : 's'} and ${last7Strength.length} strength session${last7Strength.length === 1 ? '' : 's'}.`;
  const zoneSentence =
    last7Z12Pct != null
      ? ` Power distribution was ${last7Z12Pct}% in Z1–Z2 (${z2Hours7d.toFixed(1)}h Z2 by power).`
      : '';
  const strengthSentence =
    last7Strength.length > 0
      ? ` Strength coverage included ${last7LegCount} lower-body session${last7LegCount === 1 ? '' : 's'}.`
      : ' No gym sessions were logged this week.';
  const wellnessSentence =
    sleepAvg7d != null || hrvStatus !== 'unknown'
      ? ` Overnight recovery averaged ${sleepAvg7d != null ? `${sleepAvg7d.toFixed(1)}h sleep` : 'synced sleep'} with HRV ${hrvStatus === 'above' ? 'above baseline' : hrvStatus === 'normal' ? 'in baseline' : hrvStatus === 'below' ? 'below baseline' : 'calibrating'}.`
      : '';
  const narrative = `${loadSentence}${zoneSentence}${strengthSentence}${wellnessSentence} Next-week priority: ${priority}`;

  const weeklySummary: CoachingWeeklySummary = {
    windowLabel: `Last 7 days (through ${latestRefDate})`,
    tss7d,
    z2Hours7d,
    rideCount7d: last7Rides.length,
    strengthCount7d: last7Strength.length,
    sleepAvg7d,
    hrvStatus,
    priority,
    narrative,
  };

  // Build concise headline
  const positives = insights.filter((i) => i.category === 'how_youre_doing').length;
  const cautions = insights.filter((i) => i.tone === 'caution').length;
  const headline =
    cautions > 0
      ? 'Solid momentum — a couple of smart tweaks will boost recovery & gains'
      : positives > 0
        ? 'Trending well — strong aerobic foundation with clear next levers'
        : 'Building your baseline — keep stacking consistent rides';

  const subheadline = `Tailored for ${bracket.label} across ${rides.length} ride${rides.length === 1 ? '' : 's'} (${period.startDate} → ${period.endDate})`;

  return {
    headline,
    subheadline,
    ageBracketLabel: bracket.label,
    ridesAnalyzed: rides.length,
    weeklySummary,
    insights,
  };
}
