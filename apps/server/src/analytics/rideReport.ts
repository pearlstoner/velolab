import {
  DEFAULT_HR_ZONES,
  DEFAULT_POWER_ZONES,
  ageFromBirthYear,
  computeCleanStrengthStats,
  computeZoneRanges,
  estimateVo2Max,
  evaluateVo2Max,
  getAgeBracket,
  type DailyWellness,
  type MonodCpModel,
  type PersonalRecord,
  type PmcPoint,
  type ProfileSnapshot,
  type RideCpMetrics,
  type RideExecutionGrade,
  type RideExecutionItem,
  type RideReport,
  type RideReportItem,
  type RideReportMetricChip,
  type UnitSystem,
  type WellnessBaseline,
  type WorkoutSummary,
} from '@velolab/shared';

function avg(nums: number[]): number | null {
  if (nums.length === 0) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

function round(n: number, decimals = 1): number {
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
}

function formatMin(sec: number): string {
  const m = Math.round(sec / 60);
  if (m >= 60) {
    const h = Math.floor(m / 60);
    const rem = m % 60;
    return rem > 0 ? `${h}h ${rem}m` : `${h}h`;
  }
  return `${m}m`;
}

/**
 * Generates a rich, deterministic, Masters-aware performance & journey report
 * for ANY selected workout (old or new, cycling, strength, or hike) using
 * everything in the database: full ride history, PMC readiness entering the
 * ride, 1st vs 2nd half splits, zones, CP/W'bal, HRR 60s, and PRs.
 */
export function computeRideReport(params: {
  workout: WorkoutSummary;
  allWorkouts: WorkoutSummary[];
  profile: ProfileSnapshot;
  pmc: PmcPoint[];
  prs: PersonalRecord[];
  cpModel: MonodCpModel;
  cpMetrics: RideCpMetrics | null;
  dayWellness?: DailyWellness | null;
  wellnessBaseline?: WellnessBaseline | null;
  units?: UnitSystem;
}): RideReport {
  const {
    workout,
    allWorkouts,
    profile,
    pmc,
    prs,
    cpModel,
    cpMetrics,
    dayWellness,
    wellnessBaseline,
    units = 'imperial',
  } = params;
  const age = ageFromBirthYear(profile.birthYear);
  const isMasters60 = age != null && age >= 60;
  const bracket = getAgeBracket(age);

  const isStrength = workout.workoutType === 'strength';
  const isHike = workout.workoutType === 'hike';

  // Chronological list of comparable non-cropped activities
  const sameSportAll = allWorkouts
    .filter((w) => {
      if (w.isCroppedSubset) return false;
      if (isStrength) return w.workoutType === 'strength';
      if (isHike) return w.workoutType === 'hike';
      return w.workoutType !== 'strength' && w.workoutType !== 'hike';
    })
    .sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1));

  const idxInSport = sameSportAll.findIndex((w) => w.id === workout.id);
  const rideNumber = idxInSport >= 0 ? idxInSport + 1 : sameSportAll.length;
  const totalRidesInLog = Math.max(1, sameSportAll.length);
  const priorRides =
    idxInSport > 0 ? sameSportAll.slice(0, idxInSport) : sameSportAll.filter((w) => w.id !== workout.id);

  // Readiness entering this workout from PMC
  const workoutDate = workout.startedAt.slice(0, 10);
  const pmcDay = pmc.find((p) => p.date === workoutDate) ?? null;
  let readinessSummary: string | null = null;
  if (pmcDay) {
    const formDesc =
      pmcDay.tsb >= 5
        ? 'fresh and well-rested'
        : pmcDay.tsb >= -10
          ? 'balanced and ready to absorb work'
          : pmcDay.tsb >= -25
            ? 'carrying productive training fatigue'
            : 'deeply fatigued';
    readinessSummary = `Entered this session with CTL ${pmcDay.ctl.toFixed(1)}, ATL ${pmcDay.atl.toFixed(1)}, and Form (TSB) ${pmcDay.tsb >= 0 ? '+' : ''}${pmcDay.tsb.toFixed(1)} (${formDesc}).`;
  }

  // Enrich readiness with that morning's Suunto / Intervals.icu Sleep & Overnight HRV
  if (dayWellness) {
    const wParts: string[] = [];
    if (dayWellness.sleepSecs != null && dayWellness.sleepSecs > 0) {
      const hrs = (dayWellness.sleepSecs / 3600).toFixed(1);
      wParts.push(
        `Sleep ${hrs}h${dayWellness.sleepScore != null ? ` (Score ${Math.round(dayWellness.sleepScore)})` : ''}`
      );
    }
    if (dayWellness.hrv != null) {
      const bandNote =
        wellnessBaseline?.hrvBandLow != null && wellnessBaseline?.hrvBandHigh != null
          ? dayWellness.hrv < wellnessBaseline.hrvBandLow
            ? ` — below normal ${Math.round(wellnessBaseline.hrvBandLow)}–${Math.round(wellnessBaseline.hrvBandHigh)} ms`
            : dayWellness.hrv > wellnessBaseline.hrvBandHigh
              ? ` — above normal ${Math.round(wellnessBaseline.hrvBandLow)}–${Math.round(wellnessBaseline.hrvBandHigh)} ms`
              : ` — inside normal band`
          : '';
      wParts.push(`Overnight HRV ${Math.round(dayWellness.hrv)} ms${bandNote}`);
    }
    if (dayWellness.restingHr != null) {
      wParts.push(`Overnight HR ${Math.round(dayWellness.restingHr)} bpm`);
    }
    if (wParts.length > 0) {
      const morningStr = `That morning: ${wParts.join(' · ')}.`;
      readinessSummary = readinessSummary ? `${readinessSummary} ${morningStr}` : morningStr;
    }
  }

  const chips: RideReportMetricChip[] = [];
  const strengths: RideReportItem[] = [];
  const improvements: RideReportItem[] = [];

  // Factor morning sleep/HRV stress directly into coaching if notable
  if (dayWellness) {
    const sleepHrs = dayWellness.sleepSecs != null ? dayWellness.sleepSecs / 3600 : null;
    const hrvLow =
      dayWellness.hrv != null &&
      wellnessBaseline?.hrvBandLow != null &&
      dayWellness.hrv < wellnessBaseline.hrvBandLow;
    if (sleepHrs != null && sleepHrs < 6.0) {
      improvements.push({
        title: `Watch Logged Short Sleep (${sleepHrs.toFixed(1)} hrs)`,
        badge: 'Supporting Context',
        detail: `Your watch recorded under 6 hours of sleep before this session. If you also felt flat or noticed higher HR/RPE, recovery debt may have contributed; if you felt sharp and the watch simply missed part of a split night, trust how you felt.`,
      });
    } else if (hrvLow) {
      improvements.push({
        title: `Overnight HRV Below Normal Band (${Math.round(dayWellness.hrv!)} ms)`,
        badge: `Normal ${Math.round(wellnessBaseline!.hrvBandLow!)}–${Math.round(wellnessBaseline!.hrvBandHigh!)} ms`,
        detail: `Overnight HRV dipped below your 30-day normal band that morning. Single-day dips can be noise, but if HRV stays low for 2–3+ mornings alongside sluggishness or elevated resting HR, favor easy Zone 2 or rest.`,
      });
    } else if (sleepHrs != null && sleepHrs >= 7.2 && dayWellness.hrv != null) {
      strengths.push({
        title: `Solid Overnight Recovery Signals (${sleepHrs.toFixed(1)}h Sleep · ${Math.round(dayWellness.hrv)} ms HRV)`,
        badge: 'Favorable Baseline',
        detail: `Objective sleep duration and overnight parasympathetic tone (HRV) were both in a favorable range entering this workout.`,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 1) STRENGTH SESSION REPORT
  // ---------------------------------------------------------------------------
  if (isStrength) {
    const cleanStats = computeCleanStrengthStats(workout.strengthExercises, {
      bodyweightKg: workout.weightUsedKg > 0 ? workout.weightUsedKg : profile.weightKg,
    });
    const totalSets = cleanStats.totalCleanSets;
    const totalVolKg = cleanStats.totalCleanVolumeKg;

    const priorVols = priorRides
      .map(
        (r) =>
          computeCleanStrengthStats(r.strengthExercises, {
            bodyweightKg: r.weightUsedKg > 0 ? r.weightUsedKg : profile.weightKg,
          }).totalCleanVolumeKg
      )
      .filter((v) => v > 0);
    const avgPriorVol = avg(priorVols);

    if (cleanStats.flaggedSets.length > 0) {
      const sample = cleanStats.flaggedSets[0];
      improvements.push({
        title: `Data Check: ${cleanStats.flaggedSets.length} Flagged Set${cleanStats.flaggedSets.length === 1 ? '' : 's'} Excluded`,
        badge: 'Edit to Fix',
        detail: `${sample.exerciseName} set #${sample.setIndex} (${sample.reason}) was excluded from volume and rep averages so it doesn't distort your stats. Click Edit Exercises below to correct it.`,
      });
    }

    if (totalVolKg > 0) {
      const pctDiff =
        avgPriorVol && avgPriorVol > 0 ? ((totalVolKg - avgPriorVol) / avgPriorVol) * 100 : null;
      const volDisplay =
        units === 'imperial'
          ? `${Math.round(totalVolKg * 2.20462).toLocaleString()} lb`
          : `${Math.round(totalVolKg).toLocaleString()} kg`;
      chips.push({
        label: 'Volume Lifted',
        value: volDisplay,
        deltaText: pctDiff != null ? `${pctDiff >= 0 ? '+' : ''}${pctDiff.toFixed(0)}% vs prior` : undefined,
        tone: pctDiff == null || pctDiff >= -5 ? 'positive' : 'neutral',
      });
    }
    if (workout.avgHr != null) {
      chips.push({
        label: 'Avg / Max HR',
        value: `${Math.round(workout.avgHr)} / ${workout.maxHr != null ? Math.round(workout.maxHr) : '—'} bpm`,
        tone: 'neutral',
      });
    }
    if (cpMetrics?.hrr60) {
      chips.push({
        label: 'HR Recovery (60s)',
        value: `-${cpMetrics.hrr60.dropBpm} bpm`,
        tone: cpMetrics.hrr60.dropBpm >= 20 ? 'positive' : 'neutral',
      });
    }

    if (workout.strengthExercises.length > 0) {
      strengths.push({
        title: `Structured Resistance Work Logged (${workout.strengthExercises.length} exercises, ${totalSets} sets)`,
        badge: formatMin(workout.durationSec),
        detail: isMasters60
          ? `For ${bracket.label} athletes, 2×/week strength work directly preserves bone density, fast-twitch muscle fibers, and climbing torque on the bike.`
          : 'Consistent strength training builds neuromuscular power and injury resilience alongside cycling volume.',
      });
    } else {
      improvements.push({
        title: 'Log Your Exercises & Sets',
        detail: 'Use "Add Exercises" below to record weights and reps so VeloLab can track progressive overload across your strength sessions.',
      });
    }

    if (cpMetrics?.hrr60 && cpMetrics.hrr60.dropBpm >= 20) {
      strengths.push({
        title: `Healthy Autonomic Recovery (-${cpMetrics.hrr60.dropBpm} bpm in 60s)`,
        detail: `Your heart rate dropped from ${cpMetrics.hrr60.peakHr} to ${cpMetrics.hrr60.recoveryHr} bpm within one minute between sets — a strong sign of cardiovascular recovery.`,
      });
    }

    improvements.push({
      title: 'Pair With Easy Zone 2 Spinning Within 24h',
      detail: 'Follow strength work with a light 30–45 minute Zone 2 spin or full rest day so legs recover cleanly without stacking hard intervals on sore muscles.',
    });

    return {
      headline: `Strength Session #${rideNumber} · ${formatMin(workout.durationSec)}${totalSets > 0 ? ` · ${totalSets} Sets` : ''}`,
      journeyContext: `Session #${rideNumber} of ${totalRidesInLog} strength workout${totalRidesInLog === 1 ? '' : 's'} in your log.`,
      rideNumber,
      totalRidesInLog,
      readinessSummary,
      chips,
      strengths,
      improvements,
      nextStep: 'Keep aiming for 2 strength sessions per week, adding 1–2 reps or +5 lb on your main compound lifts once all sets feel controlled.',
    };
  }

  // ---------------------------------------------------------------------------
  // 2) HIKE REPORT
  // ---------------------------------------------------------------------------
  if (isHike) {
    if (workout.avgHr != null) {
      chips.push({
        label: 'Avg HR',
        value: `${Math.round(workout.avgHr)} bpm`,
        deltaText: `${Math.round((workout.avgHr / workout.lthrUsed) * 100)}% LTHR`,
        tone: workout.avgHr <= workout.lthrUsed * 0.89 ? 'positive' : 'neutral',
      });
    }
    if (workout.tss != null) {
      chips.push({
        label: 'hrTSS Load',
        value: String(Math.round(workout.tss)),
        tone: 'neutral',
      });
    }
    if (cpMetrics?.hrr60) {
      chips.push({
        label: 'HR Recovery (60s)',
        value: `-${cpMetrics.hrr60.dropBpm} bpm`,
        tone: cpMetrics.hrr60.dropBpm >= 20 ? 'positive' : 'neutral',
      });
    }

    strengths.push({
      title: 'Weight-Bearing Aerobic Cross-Training',
      badge: formatMin(workout.durationSec),
      detail: `Hiking adds low-impact aerobic base and bone-loading stimulus that complements cycling without repetitive saddle stress.`,
    });
    const hrZones = computeZoneRanges(
      workout.lthrUsed,
      profile.hrZones && profile.hrZones.length >= 2 ? profile.hrZones : DEFAULT_HR_ZONES
    );
    const z2HrCap = profile.lt1HrBpm ?? hrZones[1].maxVal ?? Math.round(workout.lthrUsed * 0.89);
    improvements.push({
      title: 'Keep Uphill HR Under Your Aerobic Cap',
      detail: `On steeper grades, shorten your stride to keep heart rate at or below your aerobic ceiling (≤ ${z2HrCap} bpm) for maximum endurance benefit.`,
    });

    return {
      headline: `Hike #${rideNumber} · ${formatMin(workout.durationSec)}`,
      journeyContext: `Activity #${rideNumber} of ${totalRidesInLog} hike${totalRidesInLog === 1 ? '' : 's'} in your log.`,
      rideNumber,
      totalRidesInLog,
      readinessSummary,
      chips,
      strengths,
      improvements,
      nextStep: 'Use hikes as active aerobic base days between cycling workouts — they count directly toward your weekly aerobic volume and PMC fitness.',
    };
  }

  // ---------------------------------------------------------------------------
  // 3) CYCLING RIDE REPORT (FULL PHYSIOLOGY + HISTORICAL JOURNEY CONTEXT)
  // ---------------------------------------------------------------------------
  // Intensity-matched prior EF baseline (raw NP/AvgHR is mathematically lower at lower watts
  // due to non-zero resting HR, so only compare rides within ±0.08 IF)
  const matchedPriorEfs = priorRides
    .filter((r) => {
      if (r.efficiencyFactor == null) return false;
      if (workout.intensityFactor != null && r.intensityFactor != null) {
        return Math.abs(r.intensityFactor - workout.intensityFactor) <= 0.08;
      }
      return true;
    })
    .map((r) => r.efficiencyFactor!);
  const avgPriorEf = matchedPriorEfs.length >= 2 ? avg(matchedPriorEfs) : null;
  const priorNps = priorRides.map((r) => r.normalizedPower).filter((v): v is number => v != null);
  const avgPriorNp = avg(priorNps);
  const priorTsses = priorRides.map((r) => r.tss).filter((v): v is number => v != null);
  const avgPriorTss = avg(priorTsses);

  // Zone 2 time & % of ride
  const totalPowerZoneSec = workout.powerZones.reduce((s, z) => s + z.seconds, 0);
  const z1Sec = workout.powerZones.find((z) => z.zone === 1)?.seconds ?? 0;
  const z2Sec = workout.powerZones.find((z) => z.zone === 2)?.seconds ?? 0;
  const z3Sec = workout.powerZones.find((z) => z.zone === 3)?.seconds ?? 0;
  const z4PlusSec = workout.powerZones
    .filter((z) => z.zone >= 4)
    .reduce((s, z) => s + z.seconds, 0);
  const z2Pct = totalPowerZoneSec > 0 ? (z2Sec / totalPowerZoneSec) * 100 : null;
  const easyPct = totalPowerZoneSec > 0 ? ((z1Sec + z2Sec) / totalPowerZoneSec) * 100 : null;
  const z3Pct = totalPowerZoneSec > 0 ? (z3Sec / totalPowerZoneSec) * 100 : null;

  // Quick Comparison Chips
  if (workout.efficiencyFactor != null) {
    const efDeltaPct =
      avgPriorEf && avgPriorEf > 0
        ? ((workout.efficiencyFactor - avgPriorEf) / avgPriorEf) * 100
        : null;
    chips.push({
      label: 'Efficiency (EF)',
      value: workout.efficiencyFactor.toFixed(2),
      deltaText:
        efDeltaPct != null
          ? `${efDeltaPct >= 0 ? '+' : ''}${efDeltaPct.toFixed(1)}% vs similar IF`
          : workout.intensityFactor != null && workout.intensityFactor < 0.78
            ? 'New Z2 EF baseline'
            : 'Baseline ride',
      tone: efDeltaPct == null ? 'neutral' : efDeltaPct >= 1.5 ? 'positive' : efDeltaPct <= -3 ? 'caution' : 'neutral',
    });
  }

  // Compute steady-state HR delta & low-HR settling guard (prevents percentage trap at low HR)
  const hrDeltaBpm =
    workout.firstHalf?.avgHr != null && workout.secondHalf?.avgHr != null
      ? Math.round(workout.secondHalf.avgHr - workout.firstHalf.avgHr)
      : null;
  const aerobicHrCeilingForDrift =
    profile.lt1HrBpm ?? Math.round((profile.maxHr || 170) * 0.75);
  const isLowHrSettling =
    workout.aerobicDecouplingPct != null &&
    workout.aerobicDecouplingPct > 5 &&
    workout.secondHalf?.avgHr != null &&
    workout.secondHalf.avgHr <= aerobicHrCeilingForDrift &&
    hrDeltaBpm != null &&
    hrDeltaBpm <= 8;
  const formatDriftLabel = (pct: number): string => {
    if (hrDeltaBpm == null) return `${pct.toFixed(1)}%`;
    const sign = hrDeltaBpm > 0 ? '+' : '';
    return `${sign}${hrDeltaBpm} bpm, ${pct.toFixed(1)}%`;
  };

  if (workout.aerobicDecouplingPct != null) {
    const notSteady =
      (workout.variabilityIndex != null && workout.variabilityIndex > 1.06) ||
      workout.durationSec < 1800;
    chips.push({
      label: 'Cardiac Drift',
      value: formatDriftLabel(workout.aerobicDecouplingPct),
      deltaText: notSteady
        ? 'Not steady — pacing varied'
        : workout.aerobicDecouplingPct < 0
          ? 'No upward drift'
          : isLowHrSettling
            ? 'Low-HR settling'
            : workout.aerobicDecouplingPct <= 5
              ? 'Strong coupling'
              : workout.aerobicDecouplingPct <= 8
                ? 'Moderate drift'
                : 'High drift',
      tone: notSteady
        ? 'neutral'
        : isLowHrSettling
          ? 'neutral'
          : workout.aerobicDecouplingPct <= 5
            ? 'positive'
            : workout.aerobicDecouplingPct <= 8
              ? 'neutral'
              : 'caution',
    });
  }

  if (workout.firstHalf?.avgPower != null && workout.secondHalf?.avgPower != null && workout.firstHalf.avgPower > 0) {
    const splitPct =
      ((workout.secondHalf.avgPower - workout.firstHalf.avgPower) / workout.firstHalf.avgPower) *
      100;
    const splitLabel =
      splitPct >= 2 ? 'Negative split' : splitPct <= -4 ? 'Faded 2nd half' : 'Even pacing';
    chips.push({
      label: '1st vs 2nd Half',
      value: `${Math.round(workout.firstHalf.avgPower)} → ${Math.round(workout.secondHalf.avgPower)} W`,
      deltaText: `${splitLabel} (${splitPct >= 0 ? '+' : ''}${splitPct.toFixed(1)}%)`,
      tone: splitPct >= -3 ? 'positive' : 'caution',
    });
  }

  if (z2Pct != null) {
    chips.push({
      label: 'Zone 2 Time',
      value: `${formatMin(z2Sec)} (${z2Pct.toFixed(0)}%)`,
      deltaText: easyPct != null ? `Z1+Z2: ${easyPct.toFixed(0)}%` : undefined,
      tone: z2Pct >= 45 ? 'positive' : 'neutral',
    });
  }

  if (cpMetrics?.minWBalPct != null) {
    chips.push({
      label: "W'bal Min",
      value: `${cpMetrics.minWBalPct.toFixed(0)}%`,
      deltaText:
        cpMetrics.minWBalPct >= 85
          ? 'Aerobic steady'
          : cpMetrics.minWBalPct >= 50
            ? 'Controlled surges'
            : 'Deep match burn',
      tone: cpMetrics.minWBalPct >= 50 ? 'positive' : 'caution',
    });
  }

  if (cpMetrics?.hrr60) {
    chips.push({
      label: 'HR Recovery (60s)',
      value: `-${cpMetrics.hrr60.dropBpm} bpm`,
      deltaText: `${cpMetrics.hrr60.peakHr} → ${cpMetrics.hrr60.recoveryHr} bpm`,
      tone: cpMetrics.hrr60.dropBpm >= 20 ? 'positive' : cpMetrics.hrr60.dropBpm >= 12 ? 'neutral' : 'caution',
    });
  }

  // ---- STRENGTHS (What Went Well) ----
  if (prs.length > 0) {
    const prSummary = prs
      .slice(0, 3)
      .map((p) => `${p.label} (${Math.round(p.value)} ${p.unit})`)
      .join(', ');
    strengths.push({
      title: `Set ${prs.length} All-Time Personal Record${prs.length === 1 ? '' : 's'}`,
      badge: 'PR Breakthrough',
      detail: `New bests on this ride: ${prSummary}. That directly pushes your power-duration curve upward.`,
    });
  }

  if (workout.efficiencyFactor != null && avgPriorEf != null && avgPriorEf > 0) {
    const pct = ((workout.efficiencyFactor - avgPriorEf) / avgPriorEf) * 100;
    if (pct >= 2) {
      strengths.push({
        title: `Higher Aerobic Efficiency Than Your Baseline (+${pct.toFixed(1)}%)`,
        badge: `EF ${workout.efficiencyFactor.toFixed(2)}`,
        detail: `You produced more watts per heartbeat than your prior ${matchedPriorEfs.length} similar-intensity rides (${avgPriorEf.toFixed(2)}) — a direct sign your aerobic engine is adapting.`,
      });
    } else if (pct <= -4) {
      improvements.push({
        title: `Efficiency Factor Dipped Below Baseline (${pct.toFixed(1)}%)`,
        badge: `EF ${workout.efficiencyFactor.toFixed(2)} vs ${avgPriorEf.toFixed(2)}`,
        detail: `Heart rate ran slightly higher for the watts produced compared to ${matchedPriorEfs.length} similar-intensity prior rides. Common causes: residual fatigue, indoor heat/cooling, dehydration, or starting too fast.`,
      });
    }
  }

  if (workout.aerobicDecouplingPct != null) {
    const pZonesForDrift = computeZoneRanges(
      workout.ftpUsed,
      profile.powerZones && profile.powerZones.length >= 2 ? profile.powerZones : DEFAULT_POWER_ZONES
    );
    const driftCeilingW =
      profile.lt1PowerWatts ?? pZonesForDrift[1].maxVal ?? Math.round(workout.ftpUsed * 0.75);
    const driftDisplay = formatDriftLabel(workout.aerobicDecouplingPct);

    if (isLowHrSettling) {
      strengths.push({
        title: `Low-HR Settling (${driftDisplay})`,
        badge: `2nd Half ${Math.round(workout.secondHalf!.avgHr!)} bpm`,
        detail: `Second-half HR stayed comfortably inside your aerobic ceiling (≤ ${aerobicHrCeilingForDrift} bpm). At low heart rates, a small ${hrDeltaBpm! >= 0 ? '+' : ''}${hrDeltaBpm} bpm rise looks larger as a percentage and reflects normal indoor settling rather than aerobic breakdown.`,
      });
    } else if (workout.aerobicDecouplingPct <= 5.5) {
      strengths.push({
        title: `Solid Aerobic Coupling (${driftDisplay})`,
        badge: workout.aerobicDecouplingPct <= 5 ? '≤ 5% Target' : 'At Target (~5%)',
        detail: `Your power-to-heart-rate ratio stayed tightly coupled from first half to second half (excluding the opening 10-min warm-up on ≥40 min rides) — proof you stayed comfortably within your aerobic durability for ${formatMin(workout.durationSec)}.`,
      });
    } else {
      const alreadyPacedEasy =
        workout.normalizedPower != null && workout.normalizedPower <= driftCeilingW + 2;
      const steadyPower =
        workout.variabilityIndex != null && workout.variabilityIndex <= 1.06;
      const detail = alreadyPacedEasy || steadyPower
        ? `Your power stayed steady (${
            workout.normalizedPower != null ? `NP ${Math.round(workout.normalizedPower)} W` : 'even pacing'
          }), so ${driftDisplay} second-half HR rise points primarily to indoor heat/fan cooling, hydration, or residual leg fatigue rather than starting too fast.`
        : `Heart rate crept upward relative to power in the second half (${driftDisplay}). Next time on a similar ride, ease the opening 15 minutes below ${driftCeilingW} W, boost indoor fan cooling, and sip water/electrolytes every 10–15 minutes.`;
      improvements.push({
        title: `Second-Half Cardiac Drift (${driftDisplay})`,
        badge: 'Target ≤ 5%',
        detail,
      });
    }
  }

  // Pacing / Split analysis
  if (workout.firstHalf?.avgPower != null && workout.secondHalf?.avgPower != null && workout.firstHalf.avgPower > 0) {
    const splitPct =
      ((workout.secondHalf.avgPower - workout.firstHalf.avgPower) / workout.firstHalf.avgPower) *
      100;
    if (splitPct >= 2) {
      strengths.push({
        title: `Strong Negative Split (+${splitPct.toFixed(1)}% Stronger Second Half)`,
        badge: `${Math.round(workout.firstHalf.avgPower)} → ${Math.round(workout.secondHalf.avgPower)} W`,
        detail: 'You paced the opening half patiently and finished stronger — textbook endurance discipline.',
      });
    } else if (splitPct <= -6) {
      improvements.push({
        title: `Ease Into the First Half (${Math.abs(splitPct).toFixed(0)}% Power Fade)`,
        badge: `${Math.round(workout.firstHalf.avgPower)} → ${Math.round(workout.secondHalf.avgPower)} W`,
        detail: `You started ${Math.round(workout.firstHalf.avgPower - workout.secondHalf.avgPower)} W hotter than you finished. Opening 5–10 W easier lets you hold steadier watts and lower HR all the way to the finish.`,
      });
    } else if (workout.variabilityIndex != null && workout.variabilityIndex <= 1.06) {
      strengths.push({
        title: `Smooth, Even Pacing (VI ${workout.variabilityIndex.toFixed(2)})`,
        detail: `Very low power surges — ideal for building aerobic mitochondria without burning anaerobic matches.`,
      });
    }
  }

  // Heart rate ceiling / Zone 2 guidance
  const hrZ2Cap = Math.round(workout.lthrUsed * 0.89);
  if (workout.avgHr != null && workout.avgHr > hrZ2Cap && (workout.workoutType === 'endurance' || workout.workoutType === 'recovery' || (workout.intensityFactor != null && workout.intensityFactor < 0.80))) {
    const z2WattsLow = Math.round(workout.ftpUsed * 0.58);
    const z2WattsHigh = Math.round(workout.ftpUsed * 0.72);
    improvements.push({
      title: `Keep Easy-Ride Heart Rate Under ~${hrZ2Cap} bpm`,
      badge: `Avg HR ${Math.round(workout.avgHr)} bpm`,
      detail: `Your average HR crept above your Zone 2 aerobic cap (~${hrZ2Cap} bpm). Even if ${z2WattsLow}–${z2WattsHigh} W feels "too slow" at first, riding there for 45–60 min is what teaches your heart to pump more watts at lower bpm.`,
    });
  } else if (z2Pct != null && z2Pct >= 50) {
    strengths.push({
      title: `Great Zone 2 Aerobic Base Discipline (${z2Pct.toFixed(0)}% in Z2)`,
      badge: formatMin(z2Sec),
      detail: `Spending ${formatMin(z2Sec)} in Zone 2 builds capillary density and fat oxidation without digging a deep recovery hole.`,
    });
  }

  // Gray-zone Tempo check
  if (z3Pct != null && z3Pct >= 35 && workout.workoutType !== 'tempo' && workout.workoutType !== 'sweet_spot') {
    improvements.push({
      title: `Watch the Tempo "Gray Zone" (${z3Pct.toFixed(0)}% in Z3)`,
      detail: `A large chunk of this ride landed in Zone 3 (${Math.round(workout.ftpUsed * 0.76)}–${Math.round(workout.ftpUsed * 0.90)} W). Polarizing more — easier Z2 on base days, sharper Z4/Z5 on hard days — typically delivers faster gains with less fatigue.`,
    });
  }

  // Cadence check
  if (workout.avgCadence != null) {
    if (workout.avgCadence < 74) {
      improvements.push({
        title: `Spin a Slightly Lighter Gear (${Math.round(workout.avgCadence)} rpm)`,
        detail: `Grinding below 75 rpm puts extra muscular torque on knees and quads. Shifting 1–2 gears easier toward 80–88 rpm reduces leg fatigue and helps keep power smooth.`,
      });
    } else if (workout.avgCadence >= 80 && workout.avgCadence <= 95) {
      strengths.push({
        title: `Efficient Pedaling Cadence (${Math.round(workout.avgCadence)} rpm)`,
        detail: 'Sitting right in the 80–95 rpm sweet spot balances muscular torque and cardiovascular efficiency.',
      });
    }
  }

  // W'bal & BikeScore check
  if (cpMetrics?.minWBalPct != null && cpMetrics.minWBalPct < 40) {
    improvements.push({
      title: `Deep Anaerobic Tank Burn (W'bal Min ${cpMetrics.minWBalPct.toFixed(0)}%)`,
      detail: `You drained over ${(100 - cpMetrics.minWBalPct).toFixed(0)}% of your ${(cpModel.wPrimeJoules / 1000).toFixed(1)} kJ anaerobic reserve above ${cpModel.cpWatts} W CP. Give yourself an easy spin or rest day before your next hard session.`,
    });
  }

  // HRR 60s check
  if (cpMetrics?.hrr60) {
    if (cpMetrics.hrr60.dropBpm >= 25) {
      strengths.push({
        title: `Fast 60-Second Heart-Rate Recovery (-${cpMetrics.hrr60.dropBpm} bpm)`,
        badge: `${cpMetrics.hrr60.peakHr} → ${cpMetrics.hrr60.recoveryHr} bpm`,
        detail: 'A ≥ 25 bpm drop in the first minute after a peak effort reflects strong parasympathetic fitness and solid cardiovascular recovery.',
      });
    } else if (cpMetrics.hrr60.dropBpm < 15) {
      improvements.push({
        title: `Add a 5-Minute Easy Cooldown Spin (HRR60: -${cpMetrics.hrr60.dropBpm} bpm)`,
        detail: 'HR dropped slowly after your peak effort — either you stayed steady right to the finish (no big surge to recover from) or you were carrying heat/fatigue. Spinning lightly for 3–5 minutes after hard efforts gives a clean HRR60 benchmark.',
      });
    }
  }

  // VO2 Max standing for this ride (if 5m power exists)
  const best5m = workout.mmp.find((m) => m.durationSec === 300)?.watts ?? null;
  const rideVo2 = estimateVo2Max({
    best5mWatts: best5m,
    ftpWatts: workout.ftpUsed,
    weightKg: workout.weightUsedKg,
    maxHr: profile.maxHr,
    restingHr: profile.restingHr,
  });
  const rideVo2Rating = evaluateVo2Max(rideVo2?.value ?? null, age, profile.sex);
  if (rideVo2 && rideVo2Rating && rideVo2.source === '5m_power' && strengths.length < 3) {
    strengths.push({
      title: `5-Min Aerobic Power Rates "${rideVo2Rating.tierLabel}" (${rideVo2.value.toFixed(1)} mL/kg/min)`,
      badge: rideVo2Rating.ageGroupLabel,
      detail: `Your best 5-minute output (${Math.round(best5m!)} W) puts your estimated VO2 max in the ${rideVo2Rating.tierLabel} tier (${rideVo2Rating.percentileHint}) for ${rideVo2Rating.ageGroupLabel}.`,
    });
  }

  // Ensure at least 1 strength and 1 improvement so every ride gets balanced coaching
  if (strengths.length === 0) {
    strengths.push({
      title: `Consistent Aerobic Deposit (${formatMin(workout.durationSec)})`,
      badge: workout.tss != null ? `${Math.round(workout.tss)} TSS` : undefined,
      detail: `Every steady ride adds to your 42-day CTL base and gives VeloLab cleaner data to refine your eFTP and CP/W' curve.`,
    });
  }
  if (improvements.length === 0) {
    improvements.push({
      title: 'Gradually Extend Aerobic Duration',
      detail: `Because your pacing and cardiac coupling looked clean here, try adding 10–15 minutes at the same steady Zone 2 effort next week to keep building endurance.`,
    });
  }

  // Build Headline & Journey Context
  const tssVal = workout.tss != null ? Math.round(workout.tss) : null;
  const ifVal = workout.intensityFactor;
  const rideFlavor =
    ifVal == null
      ? 'Cycling Session'
      : ifVal < 0.65
        ? 'Light Recovery & Base Ride'
        : ifVal < 0.78
          ? 'Aerobic Endurance Builder'
          : ifVal < 0.88
            ? 'Tempo / Sweet Spot Work'
            : 'High-Intensity Threshold / VO2 Effort';

  const headline = `${rideFlavor} · ${formatMin(workout.durationSec)}${tssVal != null ? ` · ${tssVal} TSS` : ''}`;

  const journeyParts: string[] = [
    `Ride #${rideNumber} of ${totalRidesInLog} in your cycling log`,
  ];
  if (avgPriorNp != null && workout.normalizedPower != null) {
    const npDiff = Math.round(workout.normalizedPower - avgPriorNp);
    journeyParts.push(
      `NP ${Math.round(workout.normalizedPower)} W (${npDiff >= 0 ? '+' : ''}${npDiff} W vs prior avg)`
    );
  }
  if (avgPriorTss != null && workout.tss != null) {
    const tssDiff = Math.round(workout.tss - avgPriorTss);
    journeyParts.push(
      `stress ${tssDiff >= 0 ? '+' : ''}${tssDiff} TSS vs prior avg`
    );
  }
  if (z4PlusSec >= 180) {
    journeyParts.push(`${formatMin(z4PlusSec)} spent at Threshold+ (Z4–Z7)`);
  }
  const journeyContext = `${journeyParts.join(' · ')}.`;

  // Execution vs. Target Grading (anchored to profile LT1 / power & HR zones)
  const pZones = computeZoneRanges(
    workout.ftpUsed,
    profile.powerZones && profile.powerZones.length >= 3 ? profile.powerZones : DEFAULT_POWER_ZONES
  );
  const hZones = computeZoneRanges(
    workout.lthrUsed,
    profile.hrZones && profile.hrZones.length >= 4 ? profile.hrZones : DEFAULT_HR_ZONES
  );
  const lt1PowerCap = profile.lt1PowerWatts ?? pZones[1].maxVal ?? Math.round(workout.ftpUsed * 0.75);
  const lt1HrCap = profile.lt1HrBpm ?? hZones[1].maxVal ?? Math.round(workout.lthrUsed * 0.89);
  const z1HrCap = hZones[0].maxVal ?? Math.round(workout.lthrUsed * 0.81);

  const execChecks: RideExecutionItem[] = [];
  const isEnduranceIntent =
    workout.workoutType === 'endurance' || workout.workoutType === 'recovery';

  if (isEnduranceIntent) {
    if (workout.avgHr != null) {
      const hrOk = workout.avgHr <= lt1HrCap;
      execChecks.push({
        label: `HR Cap (≤ ${lt1HrCap} bpm)`,
        status: hrOk ? 'pass' : 'warn',
        detail: hrOk
          ? `Avg HR ${Math.round(workout.avgHr)} bpm stayed under your aerobic cap.`
          : `Avg HR ${Math.round(workout.avgHr)} bpm crept above your ${lt1HrCap} bpm cap.`,
      });
    }
    if (workout.normalizedPower != null) {
      const pOk = workout.normalizedPower <= lt1PowerCap + 3;
      execChecks.push({
        label: `Power Ceiling (≤ ${lt1PowerCap} W)`,
        status: pOk ? 'pass' : 'warn',
        detail: pOk
          ? `NP ${Math.round(workout.normalizedPower)} W held cleanly inside aerobic base.`
          : `NP ${Math.round(workout.normalizedPower)} W drifted above your ${lt1PowerCap} W ceiling into tempo.`,
      });
    }
    if (workout.avgCadence != null && workout.avgCadence > 0) {
      const cadOk = workout.avgCadence >= 78;
      execChecks.push({
        label: 'Cadence (≥ 78 rpm, goal 80–90)',
        status: cadOk ? 'pass' : 'warn',
        detail: cadOk
          ? `Smooth ${Math.round(workout.avgCadence)} rpm kept muscular torque low.`
          : `Avg ${Math.round(workout.avgCadence)} rpm — try 1 gear easier next time.`,
      });
    }
  } else {
    if (workout.variabilityIndex != null) {
      const viOk = workout.variabilityIndex <= 1.1;
      execChecks.push({
        label: 'Pacing Smoothness',
        status: viOk ? 'pass' : 'warn',
        detail: viOk
          ? `VI ${workout.variabilityIndex.toFixed(2)} — steady, controlled power output.`
          : `VI ${workout.variabilityIndex.toFixed(2)} — power was surgy; smooth out rollers.`,
      });
    }
    if (workout.aerobicDecouplingPct != null) {
      const driftOk = workout.aerobicDecouplingPct <= 5.5 || isLowHrSettling;
      const driftDisplay = formatDriftLabel(workout.aerobicDecouplingPct);
      execChecks.push({
        label: 'Cardiac Drift (≤ 5%)',
        status: driftOk ? 'pass' : 'warn',
        detail: isLowHrSettling
          ? `${driftDisplay} — low-HR settling inside aerobic ceiling.`
          : driftOk
            ? `${driftDisplay} — strong aerobic durability.`
            : `${driftDisplay} — boost fan cooling & hydration.`,
      });
    }
    if (workout.avgHr != null) {
      const tempCap = hZones[3].maxVal ?? workout.lthrUsed;
      const hrControlled = workout.avgHr <= tempCap;
      execChecks.push({
        label: `HR Control (≤ ${tempCap} bpm)`,
        status: hrControlled ? 'pass' : 'warn',
        detail: hrControlled
          ? `Avg HR ${Math.round(workout.avgHr)} bpm stayed controlled below threshold.`
          : `Avg HR ${Math.round(workout.avgHr)} bpm spent sustained time above threshold.`,
      });
    }
  }

  const warnCount = execChecks.filter((c) => c.status === 'warn').length;
  const executionGrade: RideExecutionGrade | null =
    execChecks.length > 0
      ? {
          intendedSession: isEnduranceIntent ? 'Aerobic Zone 2 / Base' : rideFlavor,
          overallLabel:
            warnCount === 0
              ? 'On Target'
              : warnCount === 1
                ? 'Mostly On Target'
                : 'Slightly Hot',
          overallTone: warnCount === 0 ? 'positive' : warnCount === 1 ? 'focus' : 'caution',
          checks: execChecks,
        }
      : null;

  // Concrete Next-Ride Suggestion (sourced from active profile zones & LT1 anchors)
  let nextStep: string;
  if (tssVal != null && tssVal >= 85) {
    nextStep = isMasters60
      ? `This was a solid ${tssVal}-TSS effort — take a full rest day or 30–40m Easy Spin tomorrow (< ${pZones[0].maxVal} W, HR cap ≤ ${z1HrCap} bpm) to absorb the fitness.`
      : `Solid ${tssVal}-TSS stimulus — follow up with an easy Zone 2 recovery spin or rest day before your next hard session.`;
  } else if (z2Pct != null && z2Pct >= 45) {
    nextStep = `Great aerobic base deposit. Next ride, either stack another 50–70m steady Z2 session (power ≤ ${lt1PowerCap} W, HR cap ≤ ${lt1HrCap} bpm) or schedule a controlled Tempo/Sweet Spot touch when fresh.`;
  } else {
    nextStep = `Next ride, aim for a calm 50–65m Zone 2 ride at ${pZones[1].minVal}–${lt1PowerCap} W (HR cap ≤ ${lt1HrCap} bpm, 80–90 rpm) to build weekly Zone 2 hours and lift Efficiency Factor.`;
  }

  return {
    headline,
    journeyContext,
    rideNumber,
    totalRidesInLog,
    readinessSummary,
    executionGrade,
    chips: chips.slice(0, 6),
    strengths: strengths.slice(0, 4),
    improvements: improvements.slice(0, 4),
    nextStep,
  };
}
