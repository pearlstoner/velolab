import React, { useMemo, useState } from 'react';
import {
  ageFromBirthYear,
  convertWeight,
  estimateVo2Max,
  evaluatePowerProfileEntry,
  evaluateVo2Max,
  getAgeBracket,
  getScaledThresholds,
  weightUnit,
  type MmpPoint,
  type PowerProfileDurationKey,
  type ProfileSnapshot,
  type UnitSystem,
} from '@velolab/shared';

interface BellCurveCardData {
  key: string;
  title: string;
  valueLabel: string;
  subValueLabel: string;
  tierLabel: string;
  tierColor: string;
  percentileLabel: string;
  nextTierHint: string | null;
  weightLeverageHint?: string | null;
  /** Normalized z-score in [-2.5, +2.5] positioning the rider on the bell curve */
  zScore: number;
  /** Distribution parameters so every hovered bar displays its exact physical value */
  meanVal: number;
  sdVal: number;
  userVal: number;
  weightKg: number;
  kind: 'wkg' | 'vo2';
  lowLabel: string;
  midLabel: string;
  highLabel: string;
}

const BIN_COUNT = 21;
const Z_MIN = -2.5;
const Z_MAX = 2.5;

function gaussian(z: number): number {
  return Math.exp(-0.5 * z * z);
}

/** Approximate standard normal CDF -> percentile in [1, 99] */
function zToPercentile(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const p =
    d *
    t *
    (0.3193815 +
      t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  const cdf = z > 0 ? 1 - p : p;
  return Math.max(1, Math.min(99, Math.round(cdf * 100)));
}

function formatPercentile(pct: number): string {
  if (pct >= 55) return `Top ${100 - pct}%`;
  return `${pct}th pct`;
}

function buildPowerBellCard(params: {
  key: PowerProfileDurationKey;
  title: string;
  watts: number | null;
  weightKg: number;
  age: number | null;
  sex: ProfileSnapshot['sex'];
}): BellCurveCardData | null {
  const { key, title, watts, weightKg, age, sex } = params;
  if (watts == null || watts <= 0 || weightKg <= 0) return null;

  const wPerKg = watts / weightKg;
  const evalRes = evaluatePowerProfileEntry(key, watts, weightKg, age, sex);
  const thresholds =
    evalRes.thresholds.length >= 6 ? evalRes.thresholds : getScaledThresholds(key, age, sex);
  const mean = (thresholds[2] + thresholds[3]) / 2;
  const sd = Math.max(0.25, (thresholds[5] - thresholds[2]) / 1.55);
  const zScore = Math.max(Z_MIN, Math.min(Z_MAX, (wPerKg - mean) / sd));
  const pct = evalRes.estimatedPercentile ?? zToPercentile(zScore);

  const nextTierHint =
    evalRes.nextTierLabel && evalRes.nextTierWPerKg != null
      ? `+${Math.max(0.01, evalRes.nextTierWPerKg - wPerKg).toFixed(2)} W/kg (${Math.max(
          1,
          Math.round((evalRes.nextTierWPerKg - wPerKg) * weightKg)
        )} W) to ${evalRes.nextTierLabel}`
      : 'Top tier reached';

  return {
    key,
    title,
    valueLabel: `${wPerKg.toFixed(2)} W/kg`,
    subValueLabel: `${Math.round(watts)} W`,
    tierLabel: evalRes.tier?.shortLabel ?? '—',
    tierColor: evalRes.tier?.color ?? '#64748b',
    percentileLabel: formatPercentile(pct),
    nextTierHint,
    zScore,
    meanVal: mean,
    sdVal: sd,
    userVal: wPerKg,
    weightKg,
    kind: 'wkg',
    lowLabel: `${Math.max(0.5, mean - 2 * sd).toFixed(1)}`,
    midLabel: `${mean.toFixed(1)}`,
    highLabel: `${(mean + 2 * sd).toFixed(1)}`,
  };
}

export const AgeGroupBellCurves: React.FC<{
  profile: ProfileSnapshot;
  allTimeMmp: MmpPoint[];
  targetWeightKg?: number | null;
  units?: UnitSystem;
}> = ({ profile, allTimeMmp, targetWeightKg = null, units = 'imperial' }) => {
  const [hoveredBinByCard, setHoveredBinByCard] = useState<Record<string, number | null>>({});
  const age = ageFromBirthYear(profile.birthYear);
  const bracket = getAgeBracket(age);

  const cards = useMemo<BellCurveCardData[]>(() => {
    const out: BellCurveCardData[] = [];
    const findMmp = (sec: number) => allTimeMmp.find((p) => p.durationSec === sec)?.watts ?? null;

    const specs: Array<{ key: PowerProfileDurationKey; title: string; watts: number | null }> = [
      { key: 'ftp', title: 'FTP', watts: profile.ftpWatts },
      { key: '5m', title: '5-Min Aerobic Power', watts: findMmp(300) },
      { key: '1m', title: '1-Min Anaerobic', watts: findMmp(60) },
      { key: '5s', title: '5-Sec Sprint', watts: findMmp(5) },
    ];

    for (const s of specs) {
      const card = buildPowerBellCard({
        key: s.key,
        title: s.title,
        watts: s.watts,
        weightKg: profile.weightKg,
        age,
        sex: profile.sex,
      });
      if (card) out.push(card);
    }

    // Estimated VO2 Max bell curve + explicit weight-goal leverage calculation
    const best5m = findMmp(300);
    const vo2 = estimateVo2Max({
      best5mWatts: best5m,
      ftpWatts: profile.ftpWatts,
      weightKg: profile.weightKg,
      maxHr: profile.maxHr,
      restingHr: profile.restingHr,
    });
    const vo2Rating = evaluateVo2Max(vo2?.value ?? null, age, profile.sex);
    if (vo2 && vo2Rating) {
      // ACSM age-bracket median & spread (mL/kg/min)
      const tierCenterZ: Record<string, number> = {
        'Very Poor': -1.6,
        Poor: -0.9,
        Fair: -0.25,
        Good: 0.45,
        Excellent: 1.15,
        Superior: 1.85,
      };
      const baseZ = tierCenterZ[vo2Rating.tierLabel] ?? 0;
      const zScore = Math.max(Z_MIN, Math.min(Z_MAX, baseZ));
      const sdVo2 = 6.0;
      const meanVo2 = vo2.value - zScore * sdVo2;
      const pct = zToPercentile(zScore);
      const tierColor =
        vo2Rating.tierLabel === 'Superior'
          ? '#a855f7'
          : vo2Rating.tierLabel === 'Excellent'
            ? '#10b981'
            : vo2Rating.tierLabel === 'Good'
              ? '#06b6d4'
              : vo2Rating.tierLabel === 'Fair'
                ? '#f59e0b'
                : '#94a3b8';

      // Compute VO2 max gain from reaching target weight (or 10% weight loss) at identical power
      const effectiveGoalKg =
        targetWeightKg != null && targetWeightKg > 40 && targetWeightKg < profile.weightKg - 1
          ? targetWeightKg
          : profile.weightKg > 68
            ? Math.round(profile.weightKg * 0.9 * 10) / 10
            : null;
      let weightLeverageHint: string | null = null;
      if (effectiveGoalKg != null) {
        const vo2AtGoal = estimateVo2Max({
          best5mWatts: best5m,
          ftpWatts: profile.ftpWatts,
          weightKg: effectiveGoalKg,
          maxHr: profile.maxHr,
          restingHr: profile.restingHr,
        });
        if (vo2AtGoal && vo2AtGoal.value - vo2.value >= 1.0) {
          const delta = vo2AtGoal.value - vo2.value;
          const goalDisp = Math.round(convertWeight(effectiveGoalKg, units));
          const goalRating = evaluateVo2Max(vo2AtGoal.value, age, profile.sex);
          weightLeverageHint = `Weight-goal leverage: reaching ${goalDisp} ${weightUnit(units)} at the exact same power lifts VO2 max to ~${vo2AtGoal.value.toFixed(1)} (+${delta.toFixed(1)} mL/kg/min${
            goalRating && goalRating.tierLabel !== vo2Rating.tierLabel
              ? ` → ${goalRating.tierLabel}`
              : ''
          }).`;
        }
      }

      out.push({
        key: 'vo2',
        title: 'Estimated VO2 Max',
        valueLabel: `${vo2.isSubmaximalFloor ? '≥ ' : ''}${vo2.value.toFixed(1)}`,
        subValueLabel: 'mL/kg/min',
        tierLabel: vo2Rating.tierLabel,
        tierColor,
        percentileLabel: formatPercentile(pct),
        nextTierHint: vo2.isSubmaximalFloor
          ? 'Floor from submaximal 5m best — rises when you push 5m hard'
          : `ACSM ${vo2Rating.ageGroupLabel} norms`,
        weightLeverageHint,
        zScore,
        meanVal: meanVo2,
        sdVal: sdVo2,
        userVal: vo2.value,
        weightKg: profile.weightKg,
        kind: 'vo2',
        lowLabel: `${Math.max(18, Math.round(meanVo2 - 2 * sdVo2))}`,
        midLabel: `${Math.round(meanVo2)}`,
        highLabel: `${Math.round(meanVo2 + 2 * sdVo2)}`,
      });
    }

    return out;
  }, [profile, allTimeMmp, age, targetWeightKg, units]);

  if (cards.length === 0) return null;

  const sexLabel =
    profile.sex === 'female' ? 'Women' : profile.sex === 'male' ? 'Men' : 'Riders';

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Age-Group Standing · {sexLabel} {bracket.label}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Hover any bar to inspect the exact value &amp; percentile across the bell curve (Coggan
            Masters &amp; ACSM norms).
          </p>
        </div>
        <span className="rounded-full bg-cyan-500/12 px-3 py-1 text-[11px] font-bold text-cyan-700 dark:text-cyan-300">
          {age != null ? `Age ${age} · ` : ''}
          {bracket.label}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((card) => {
          const userBin = Math.max(
            0,
            Math.min(
              BIN_COUNT - 1,
              Math.round(((card.zScore - Z_MIN) / (Z_MAX - Z_MIN)) * (BIN_COUNT - 1))
            )
          );
          const hoveredBin = hoveredBinByCard[card.key] ?? null;

          // Compute live readout for the hovered bar
          let hoverReadout: { main: string; delta: string; pct: string } | null = null;
          if (hoveredBin != null) {
            const z = Z_MIN + (hoveredBin / (BIN_COUNT - 1)) * (Z_MAX - Z_MIN);
            const barVal = Math.max(0.2, card.meanVal + z * card.sdVal);
            const barPct = zToPercentile(z);
            const diff = barVal - card.userVal;
            if (card.kind === 'wkg') {
              const barWatts = Math.round(barVal * card.weightKg);
              const diffW = Math.round(diff * card.weightKg);
              hoverReadout = {
                main: `${barVal.toFixed(2)} W/kg (${barWatts} W)`,
                pct: formatPercentile(barPct),
                delta:
                  hoveredBin === userBin
                    ? 'You are here'
                    : `${diff >= 0 ? '+' : ''}${diff.toFixed(2)} W/kg (${diffW >= 0 ? '+' : ''}${diffW} W)`,
              };
            } else {
              hoverReadout = {
                main: `${barVal.toFixed(1)} mL/kg/min`,
                pct: formatPercentile(barPct),
                delta:
                  hoveredBin === userBin
                    ? 'You are here'
                    : `${diff >= 0 ? '+' : ''}${diff.toFixed(1)} vs you`,
              };
            }
          }

          return (
            <div
              key={card.key}
              className="flex flex-col justify-between rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    {card.title}
                  </div>
                  <div className="mt-0.5 flex items-baseline gap-1.5">
                    <span className="text-lg font-extrabold tabular-nums text-slate-900 dark:text-white">
                      {card.valueLabel}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      {card.subValueLabel}
                    </span>
                  </div>
                </div>
                <div className="text-right">
                  <span
                    className="inline-block rounded-full px-2 py-0.5 text-[10px] font-extrabold text-white"
                    style={{ backgroundColor: card.tierColor }}
                  >
                    {card.tierLabel}
                  </span>
                  <div className="mt-0.5 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                    {card.percentileLabel}
                  </div>
                </div>
              </div>

              {/* Interactive Hover Bar Readout Strip */}
              <div className="mt-2 min-h-[20px] text-[11px]">
                {hoverReadout ? (
                  <div className="flex flex-wrap items-center justify-between gap-1 rounded-md bg-slate-200/70 px-2 py-0.5 tabular-nums text-slate-800 dark:bg-slate-800/80 dark:text-slate-100">
                    <span className="font-bold">{hoverReadout.main}</span>
                    <span className="text-[10px] font-semibold opacity-80">
                      {hoverReadout.pct} · {hoverReadout.delta}
                    </span>
                  </div>
                ) : (
                  <span className="text-[10px] text-slate-400">
                    Hover bars to inspect values
                  </span>
                )}
              </div>

              {/* 21-bin Gaussian Bell Curve Histogram with vertical hover hairline */}
              <div
                className="mt-4"
                onMouseLeave={() =>
                  setHoveredBinByCard((prev) => ({ ...prev, [card.key]: null }))
                }
              >
                <div className="relative flex h-16 items-end gap-[3px]">
                  {Array.from({ length: BIN_COUNT }, (_, idx) => {
                    const z = Z_MIN + (idx / (BIN_COUNT - 1)) * (Z_MAX - Z_MIN);
                    const hPct = Math.max(8, Math.round(gaussian(z) * 100));
                    const isUser = idx === userBin;
                    const isHovered = idx === hoveredBin;
                    const isBelowUser = idx < userBin;
                    return (
                      <div
                        key={idx}
                        onMouseEnter={() =>
                          setHoveredBinByCard((prev) => ({ ...prev, [card.key]: idx }))
                        }
                        className="relative flex h-full flex-1 cursor-crosshair flex-col items-center justify-end"
                      >
                        {/* Vertical hover hairline */}
                        {isHovered && (
                          <div className="pointer-events-none absolute inset-y-0 left-1/2 z-10 w-[1.5px] -translate-x-1/2 bg-slate-900/70 dark:bg-white/80" />
                        )}
                        {isUser && (
                          <span
                            className="absolute -top-4 z-20 whitespace-nowrap rounded px-1 text-[9px] font-extrabold uppercase tracking-wider text-white shadow-xs"
                            style={{ backgroundColor: card.tierColor }}
                          >
                            You
                          </span>
                        )}
                        <div
                          className="w-full rounded-t-xs transition-all"
                          style={{
                            height: `${hPct}%`,
                            backgroundColor: isUser
                              ? card.tierColor
                              : isHovered
                                ? '#f97316'
                                : isBelowUser
                                  ? `${card.tierColor}55`
                                  : 'rgba(148, 163, 184, 0.25)',
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
                <div className="mt-1.5 flex justify-between text-[10px] tabular-nums text-slate-400">
                  <span>{card.lowLabel}</span>
                  <span>{card.midLabel}</span>
                  <span>{card.highLabel}</span>
                </div>
              </div>

              {card.weightLeverageHint && (
                <div className="mt-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-medium leading-snug text-emerald-900 dark:text-emerald-200">
                  {card.weightLeverageHint}
                </div>
              )}

              {card.nextTierHint && (
                <div className="mt-2 border-t border-slate-200/70 pt-2 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  {card.nextTierHint}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
};
