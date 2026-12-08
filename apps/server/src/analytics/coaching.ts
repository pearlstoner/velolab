import {
  ageFromBirthYear,
  estimateVo2Max,
  evaluateVo2Max,
  getAgeBracket,
  type CoachingInsight,
  type CoachingReport,
  type DailyWellness,
  type PeriodSummary,
  type PmcPoint,
  type ProfileSnapshot,
  type WellnessBaseline,
  type WorkoutSummary,
} from '@velolab/shared';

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

  // 1) VO2 Max & Age-Graded Aerobic Ceiling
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
    insights.push({
      id: 'vo2_standing',
      category: 'how_youre_doing',
      tone: vo2Rating.tierLabel === 'Superior' || vo2Rating.tierLabel === 'Excellent' || vo2Rating.tierLabel === 'Good' ? 'positive' : 'focus',
      title: `VO2 Max: ${vo2Rating.tierLabel} for ${vo2Rating.ageGroupLabel}`,
      metricBadge: `${vo2.value.toFixed(1)} mL/kg/min`,
      summary: `Your estimated cycling VO2 max sits in the ${vo2Rating.tierLabel} tier (${vo2Rating.percentileHint}) for ${vo2Rating.ageGroupLabel}.`,
      action:
        vo2.source === '5m_power'
          ? 'Keep 1 focused 3–5 minute climb or interval effort every 7–10 days to maintain or raise your aerobic ceiling.'
          : 'Include a hard 5-minute climb or effort on a future ride to sharpen this estimate from live 5-min power.',
    });
  }

  // 2) Aerobic Efficiency (EF) Trend & Cardiac Drift (Decoupling)
  const efRides = rides.filter((w) => w.efficiencyFactor != null);
  if (efRides.length >= 4) {
    const mid = Math.floor(efRides.length / 2);
    const earlyEf = avg(efRides.slice(0, mid).map((w) => w.efficiencyFactor!));
    const lateEf = avg(efRides.slice(mid).map((w) => w.efficiencyFactor!));
    if (earlyEf != null && lateEf != null && earlyEf > 0) {
      const pctChange = ((lateEf - earlyEf) / earlyEf) * 100;
      if (pctChange >= 2.5) {
        insights.push({
          id: 'ef_rising',
          category: 'how_youre_doing',
          tone: 'positive',
          title: 'Aerobic Efficiency (EF) Is Climbing',
          metricBadge: `+${pctChange.toFixed(1)}% EF`,
          summary: `Your watts-per-heartbeat improved from ${earlyEf.toFixed(2)} to ${lateEf.toFixed(2)} across this period — a classic sign of a stronger aerobic engine.`,
          action: 'Keep stacking steady Zone 2 endurance rides; your cardiovascular system is adapting well.',
        });
      } else if (pctChange <= -3.5) {
        const sleepHrvNote =
          recoveryStrain || sleepShort7d
            ? ` Recent overnight data (${[
                sleepAvg7d != null ? `${sleepAvg7d.toFixed(1)}h 7d sleep avg` : null,
                hrvStatus === 'below' && latestHrv != null ? `HRV ${Math.round(latestHrv)} ms` : null,
              ]
                .filter(Boolean)
                .join(' · ')}) also points toward accumulated recovery debt.`
            : '';
        insights.push({
          id: 'ef_dipping',
          category: 'do_less',
          tone: 'caution',
          title: 'Aerobic Efficiency Slightly Dipping',
          metricBadge: `${pctChange.toFixed(1)}% EF`,
          summary: `Recent rides averaged ${lateEf.toFixed(2)} W/bpm vs. ${earlyEf.toFixed(2)} earlier. This often signals accumulated fatigue, indoor heat, or dehydration.${sleepHrvNote}`,
          action: 'Back off intensity for 2–3 days, boost indoor fan cooling, and prioritize sleep before pushing hard again.',
        });
      }
    }
  }

  const decRides = rides.filter((w) => w.aerobicDecouplingPct != null && w.durationSec >= 2400);
  const avgDec = avg(decRides.map((w) => w.aerobicDecouplingPct!));
  if (avgDec != null) {
    if (avgDec < 5) {
      insights.push({
        id: 'decoupling_strong',
        category: 'how_youre_doing',
        tone: 'positive',
        title: 'Strong Aerobic Durability (<5% Drift)',
        metricBadge: `${avgDec.toFixed(1)}% Pa:Hr`,
        summary: `Your heart rate stayed tightly coupled to power from start to finish on longer rides (${decRides.length} ride${decRides.length === 1 ? '' : 's'} analyzed).`,
        action: 'You have mastered this ride duration — you can comfortably extend your weekly long ride by 10–15 minutes.',
      });
    } else if (avgDec > 7.5) {
      insights.push({
        id: 'decoupling_high',
        category: 'do_less',
        tone: 'caution',
        title: 'Noticeable Late-Ride Cardiac Drift',
        metricBadge: `${avgDec.toFixed(1)}% Pa:Hr`,
        summary: `Heart rate drifted noticeably in the second half of your rides (avg ${avgDec.toFixed(1)}% decoupling).`,
        action: 'Ease back slightly in the first half, add stronger indoor fan airflow, and drink electrolytes/carbs after 45 minutes.',
      });
    }
  }

  // 3) Intensity Distribution (Polarized Z1/Z2 vs. Z3 Grey Zone vs. Z4+ High Intensity)
  const totalPowerSec = period.powerZones.reduce((s, z) => s + z.seconds, 0);
  if (totalPowerSec >= 900) {
    const z12Pct =
      ((period.powerZones[0]?.seconds ?? 0) + (period.powerZones[1]?.seconds ?? 0)) /
      totalPowerSec *
      100;
    const z3Pct = ((period.powerZones[2]?.seconds ?? 0) / totalPowerSec) * 100;
    const z4PlusPct =
      period.powerZones.slice(3).reduce((s, z) => s + z.seconds, 0) / totalPowerSec * 100;

    if (z3Pct >= 28 && z4PlusPct < 10) {
      insights.push({
        id: 'grey_zone_creep',
        category: 'do_less',
        tone: 'caution',
        title: 'Less "Grey Zone" Tempo (Z3) Riding',
        metricBadge: `${z3Pct.toFixed(0)}% in Z3`,
        summary: `You spent ${z3Pct.toFixed(0)}% of your time in Zone 3 Tempo. Too much middle-gear riding adds fatigue without the full aerobic benefit of easy Z2 or the ceiling boost of Z4/Z5.`,
        action: 'Polarize your week: keep easy days genuinely conversational in Z2, and save your legs for 1 crisp Z4/Z5 session.',
      });
    } else if (z12Pct >= 68 && z4PlusPct >= 5) {
      insights.push({
        id: 'polarized_great',
        category: 'how_youre_doing',
        tone: 'positive',
        title: 'Well-Balanced Polarized Intensity',
        metricBadge: `${z12Pct.toFixed(0)}% Z1–Z2 · ${z4PlusPct.toFixed(0)}% Z4+`,
        summary: 'Your power distribution closely follows the proven 80/20 endurance model — plenty of aerobic base paired with purposeful hard work.',
        action: 'Stay the course! This ratio maximizes fitness gains while keeping recovery debt manageable.',
      });
    }

    if (z12Pct < 55) {
      insights.push({
        id: 'more_z2_base',
        category: 'do_more',
        tone: 'focus',
        title: 'More Pure Zone 2 Aerobic Base',
        metricBadge: `${z12Pct.toFixed(0)}% in Z1–Z2`,
        summary: `Only ${z12Pct.toFixed(0)}% of your riding time was in Z1–Z2. Building mitochondria and capillary density happens best at steady, comfortable Zone 2 intensity.`,
        action: `Aim for 1–2 relaxed rides per week holding ~55–75% FTP (${Math.round(profile.ftpWatts * 0.55)}–${Math.round(profile.ftpWatts * 0.75)} W) with steady cadence.`,
      });
    }

    if (z4PlusPct < 4 && rides.length >= 2) {
      insights.push({
        id: 'more_vo2_pop',
        category: 'do_more',
        tone: 'focus',
        title: isMasters50 ? 'Add 1 Short High-Intensity Touch / Week' : 'More Threshold / VO2 Stimulus',
        metricBadge: `${z4PlusPct.toFixed(1)}% in Z4+`,
        summary: isMasters50
          ? `Only ${z4PlusPct.toFixed(1)}% of your time was above threshold. For ${bracket.label} cyclists, VO2 max and fast-twitch fibers decline fastest without a brief weekly high-intensity spark.`
          : `Very little time spent in Z4–Z7 (${z4PlusPct.toFixed(1)}%). Your aerobic base is ready for a small dose of intensity.`,
        action: 'Once a week when fresh, include 4×3 min hard climbs/intervals or a few 20-second sprints with full recovery between.',
      });
    }
  }

  // 4) Fatigue, Form (TSB) & Masters Recovery Spacing
  const latestPmc = pmc[pmc.length - 1] ?? null;
  if (latestPmc) {
    const tsbLimit = isMasters60 ? -20 : -30;
    const nonCroppedAll = allWorkouts.filter((w) => !w.isCroppedSubset);
    let historySpanDays = 0;
    if (nonCroppedAll.length >= 2) {
      const timestamps = nonCroppedAll.map((w) =>
        new Date(w.startedAt.slice(0, 10)).getTime()
      );
      historySpanDays = Math.round(
        (Math.max(...timestamps) - Math.min(...timestamps)) / 86400000
      );
    }
    const isPmcWarmingUp = latestPmc.ctl < 15 || historySpanDays < 21;

    if (latestPmc.tsb < tsbLimit) {
      if (isPmcWarmingUp) {
        const wellnessNote =
          sleepAvg7d != null || latestHrv != null
            ? ` Your overnight signals (${[
                sleepAvg7d != null ? `${sleepAvg7d.toFixed(1)}h 7d sleep` : null,
                latestHrv != null ? `HRV ${Math.round(latestHrv)} ms` : null,
              ]
                .filter(Boolean)
                .join(' · ')}) are a more reliable recovery guide right now.`
            : '';
        insights.push({
          id: 'pmc_calibrating',
          category: 'do_more',
          tone: 'focus',
          title: 'PMC Baseline Still Calibrating',
          metricBadge: `CTL ${latestPmc.ctl.toFixed(1)} · TSB ${latestPmc.tsb.toFixed(1)}`,
          summary: `Form (TSB ${latestPmc.tsb.toFixed(1)}) looks artificially deep because Fitness (CTL) starts at 0 and takes 3–4 weeks of logged rides to catch up to your true baseline.${wellnessNote}`,
          action:
            'Keep logging rides and tag RPE in the Workout Journal; guide recovery by overnight HRV, sleep, and how your legs feel until CTL stabilizes.',
        });
      } else {
        const wellnessCorroboration =
          recoveryStrain || sleepShort7d
            ? ` Overnight wellness (${[
                sleepAvg7d != null ? `${sleepAvg7d.toFixed(1)}h 7d sleep` : null,
                hrvStatus === 'below' && latestHrv != null ? `HRV ${Math.round(latestHrv)} ms` : null,
              ]
                .filter(Boolean)
                .join(' · ')}) backs this up.`
            : '';
        insights.push({
          id: 'fatigue_high',
          category: 'do_less',
          tone: 'caution',
          title: 'Back Off — Fatigue Is Running High',
          metricBadge: `TSB ${latestPmc.tsb.toFixed(1)}`,
          summary:
            (isMasters60
              ? `Your Form (TSB ${latestPmc.tsb.toFixed(1)}) has dipped below the −20 guideline for ${bracket.label} riders. Deep fatigue blunts adaptation.`
              : `Your Form (TSB ${latestPmc.tsb.toFixed(1)}) is in the high-risk overreaching zone.`) +
            wellnessCorroboration,
          action: 'Take 1–2 rest days or a gentle 30-min Z1 spin so your body absorbs the recent work.',
        });
      }
    } else if (latestPmc.tsb >= 5 && latestPmc.tsb <= 25 && allWorkouts.length >= 5) {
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

  // 5) Cadence & Pacing Smoothness
  const cadRides = rides.filter((w) => w.avgCadence != null && w.avgCadence > 0);
  const avgCad = avg(cadRides.map((w) => w.avgCadence!));
  if (avgCad != null && avgCad < 75) {
    insights.push({
      id: 'cadence_low',
      category: 'do_more',
      tone: 'focus',
      title: 'Spin Slightly Lighter Gears',
      metricBadge: `${Math.round(avgCad)} rpm avg`,
      summary: `Your average cadence (${Math.round(avgCad)} rpm) is on the low-torque side, which places extra muscular and knee strain over longer climbs.`,
      action: 'Try shifting 1–2 gears easier to sit around 80–90 rpm on flats and 75–85 rpm on climbs.',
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

  // 5b) Cross-Training Awareness (Strength & Hiking)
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
          ? 'Keep sandwiching leg-strength days with gentle hikes or Zone 2 rides so your quads recover cleanly before hard efforts.'
          : 'Log your exercises in the Cross-Training tab to track strength progression alongside cycling.',
    });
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
    insights,
  };
}
