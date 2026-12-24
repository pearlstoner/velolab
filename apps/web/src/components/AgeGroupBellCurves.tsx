import React, { useMemo } from 'react';
import {
  ageFromBirthYear,
  estimateVo2Max,
  evaluatePowerProfileEntry,
  evaluateVo2Max,
  getAgeBracket,
  getScaledThresholds,
  type MmpPoint,
  type PowerProfileDurationKey,
  type ProfileSnapshot,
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
  /** Normalized z-score in [-2.6, +2.6] positioning the rider on the bell curve */
  zScore: number;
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
  return `${pct}th percentile`;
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
  const thresholds = evalRes.thresholds.length >= 6 ? evalRes.thresholds : getScaledThresholds(key, age, sex);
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
    lowLabel: `${thresholds[1].toFixed(1)}`,
    midLabel: `${mean.toFixed(1)}`,
    highLabel: `${thresholds[5].toFixed(1)}`,
  };
}

export const AgeGroupBellCurves: React.FC<{
  profile: ProfileSnapshot;
  allTimeMmp: MmpPoint[];
}> = ({ profile, allTimeMmp }) => {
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

    // Estimated VO2 Max bell curve
    const vo2 = estimateVo2Max({
      best5mWatts: findMmp(300),
      ftpWatts: profile.ftpWatts,
      weightKg: profile.weightKg,
      maxHr: profile.maxHr,
      restingHr: profile.restingHr,
    });
    const vo2Rating = evaluateVo2Max(vo2?.value ?? null, age, profile.sex);
    if (vo2 && vo2Rating) {
      // ACSM age-bracket median roughly at midpoint of Fair..Good; SD ~ 6.5 mL/kg/min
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
        zScore,
        lowLabel: 'Low',
        midLabel: 'Avg',
        highLabel: 'Superior',
      });
    }

    return out;
  }, [profile, allTimeMmp, age]);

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
            Where your power and aerobic ceiling sit on the age-graded bell curve for your bracket
            (Coggan Masters &amp; ACSM norms).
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

              {/* 21-bin Gaussian Bell Curve Histogram */}
              <div className="mt-4">
                <div className="flex h-16 items-end gap-[3px]">
                  {Array.from({ length: BIN_COUNT }, (_, idx) => {
                    const z = Z_MIN + (idx / (BIN_COUNT - 1)) * (Z_MAX - Z_MIN);
                    const hPct = Math.max(8, Math.round(gaussian(z) * 100));
                    const isUser = idx === userBin;
                    const isBelowUser = idx < userBin;
                    return (
                      <div
                        key={idx}
                        className="relative flex h-full flex-1 flex-col items-center justify-end"
                      >
                        {isUser && (
                          <span
                            className="absolute -top-4 whitespace-nowrap rounded px-1 text-[9px] font-extrabold uppercase tracking-wider text-white shadow-xs"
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

              {card.nextTierHint && (
                <div className="mt-2.5 border-t border-slate-200/70 pt-2 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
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
