import React, { useEffect, useMemo, useState } from 'react';
import type { EChartsOption } from 'echarts';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRightLeft,
  ArrowUpRight,
  Calendar,
  Loader2,
  Minus,
} from 'lucide-react';
import {
  formatDistance,
  formatDuration,
  formatElevation,
  formatPercent,
  formatWatts,
  type PeriodComparison,
} from '@velolab/shared';
import { api } from '../api';
import { EChart } from '../components/EChart';
import { useApp } from '../context/AppContext';

function isoDaysAgo(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

interface PresetSpec {
  id: string;
  label: string;
  getRanges: () => { aStart: string; aEnd: string; bStart: string; bEnd: string };
}

const COMPARE_PRESETS: PresetSpec[] = [
  {
    id: '30d',
    label: 'Last 30d vs Prior 30d',
    getRanges: () => ({
      aStart: isoDaysAgo(29),
      aEnd: isoDaysAgo(0),
      bStart: isoDaysAgo(59),
      bEnd: isoDaysAgo(30),
    }),
  },
  {
    id: '7d',
    label: 'Last 7d vs Prior 7d',
    getRanges: () => ({
      aStart: isoDaysAgo(6),
      aEnd: isoDaysAgo(0),
      bStart: isoDaysAgo(13),
      bEnd: isoDaysAgo(7),
    }),
  },
  {
    id: '90d',
    label: 'Last 90d vs Prior 90d',
    getRanges: () => ({
      aStart: isoDaysAgo(89),
      aEnd: isoDaysAgo(0),
      bStart: isoDaysAgo(179),
      bEnd: isoDaysAgo(90),
    }),
  },
  {
    id: 'month',
    label: 'This Month vs Last Month',
    getRanges: () => {
      const now = new Date();
      const y = now.getUTCFullYear();
      const m = now.getUTCMonth();
      const aStart = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
      const aEnd = now.toISOString().slice(0, 10);
      const bStart = new Date(Date.UTC(y, m - 1, 1)).toISOString().slice(0, 10);
      const bEnd = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
      return { aStart, aEnd, bStart, bEnd };
    },
  },
];

interface DeltaKpiProps {
  label: string;
  valA: string;
  valB: string;
  deltaText: string | null;
  positiveIsGood?: boolean;
  deltaNumeric: number | null;
}

const DeltaKpiCard: React.FC<DeltaKpiProps> = ({
  label,
  valA,
  valB,
  deltaText,
  positiveIsGood = true,
  deltaNumeric,
}) => {
  const isNeutral = deltaNumeric == null || Math.abs(deltaNumeric) < 0.001;
  const isGood =
    !isNeutral && (positiveIsGood ? deltaNumeric! > 0 : deltaNumeric! < 0);

  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          {label}
        </span>
        {deltaText && (
          <span
            className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
              isNeutral
                ? 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                : isGood
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
            }`}
          >
            {isNeutral ? (
              <Minus className="h-3 w-3" />
            ) : deltaNumeric! > 0 ? (
              <ArrowUpRight className="h-3 w-3" />
            ) : (
              <ArrowDownRight className="h-3 w-3" />
            )}
            {deltaText}
          </span>
        )}
      </div>
      <div className="mt-2 flex items-baseline justify-between gap-2 tabular-nums">
        <div>
          <div className="text-[10px] font-semibold uppercase text-orange-500">Period A</div>
          <div className="text-lg font-extrabold text-slate-900 dark:text-white">{valA}</div>
        </div>
        <div className="text-right">
          <div className="text-[10px] font-semibold uppercase text-cyan-500">Period B</div>
          <div className="text-sm font-bold text-slate-500 dark:text-slate-400">{valB}</div>
        </div>
      </div>
    </div>
  );
};

export const CompareLabPage: React.FC = () => {
  const { units, theme, dataVersion } = useApp();

  const initial = COMPARE_PRESETS[0].getRanges();
  const [activePreset, setActivePreset] = useState('30d');
  const [aStart, setAStart] = useState(initial.aStart);
  const [aEnd, setAEnd] = useState(initial.aEnd);
  const [bStart, setBStart] = useState(initial.bStart);
  const [bEnd, setBEnd] = useState(initial.bEnd);

  const [comparison, setComparison] = useState<PeriodComparison | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mmpMode, setMmpMode] = useState<'watts' | 'wkg'>('watts');

  useEffect(() => {
    if (!aStart || !aEnd || !bStart || !bEnd) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .comparePeriods({ aStart, aEnd, bStart, bEnd })
      .then((res) => {
        if (cancelled) return;
        setComparison(res.comparison);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Failed to compare periods');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [aStart, aEnd, bStart, bEnd, dataVersion]);

  const applyPreset = (preset: PresetSpec) => {
    const r = preset.getRanges();
    setActivePreset(preset.id);
    setAStart(r.aStart);
    setAEnd(r.aEnd);
    setBStart(r.bStart);
    setBEnd(r.bEnd);
  };

  const isDark = theme === 'dark';
  const textColor = isDark ? '#94a3b8' : '#475569';
  const splitLineColor = isDark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.08)';
  const tooltipBg = isDark ? '#0f172a' : '#ffffff';
  const tooltipBorder = isDark ? '#334155' : '#e2e8f0';
  const tooltipText = isDark ? '#f8fafc' : '#0f172a';

  // Overlaid MMP Curve Option
  const mmpOption = useMemo<EChartsOption>(() => {
    if (!comparison) return {};
    const pA = comparison.periodA.mmp;
    const pB = comparison.periodB.mmp;
    const labelOrder: Array<{ sec: number; label: string }> = [];
    const seen = new Set<number>();
    for (const pt of [...pA, ...pB]) {
      if (!seen.has(pt.durationSec)) {
        seen.add(pt.durationSec);
        labelOrder.push({ sec: pt.durationSec, label: pt.label });
      }
    }
    labelOrder.sort((x, y) => x.sec - y.sec);

    const mapA = new Map(pA.map((p) => [p.durationSec, p]));
    const mapB = new Map(pB.map((p) => [p.durationSec, p]));

    const val = (pt: { watts: number; wPerKg: number | null } | undefined) => {
      if (!pt) return null;
      return mmpMode === 'wkg' ? pt.wPerKg : Math.round(pt.watts);
    };

    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        backgroundColor: tooltipBg,
        borderColor: tooltipBorder,
        textStyle: { color: tooltipText, fontSize: 12 },
      },
      legend: { top: 0, textStyle: { color: textColor, fontSize: 11 } },
      grid: { left: 48, right: 20, top: 38, bottom: 28 },
      xAxis: {
        type: 'category',
        data: labelOrder.map((l) => l.label),
        axisLine: { lineStyle: { color: splitLineColor } },
        axisLabel: { color: textColor, fontSize: 11 },
      },
      yAxis: {
        type: 'value',
        name: mmpMode === 'wkg' ? 'W/kg' : 'Watts',
        nameTextStyle: { color: textColor, fontSize: 10 },
        splitLine: { lineStyle: { color: splitLineColor } },
        axisLabel: { color: textColor, fontSize: 11 },
      },
      series: [
        {
          name: `Period A (${aStart} → ${aEnd})`,
          type: 'line',
          smooth: 0.25,
          itemStyle: { color: '#f97316' },
          lineStyle: { width: 2.5, color: '#f97316' },
          data: labelOrder.map((l) => val(mapA.get(l.sec))),
        },
        {
          name: `Period B (${bStart} → ${bEnd})`,
          type: 'line',
          smooth: 0.25,
          itemStyle: { color: '#22d3ee' },
          lineStyle: { width: 2.2, type: 'dashed', color: '#22d3ee' },
          data: labelOrder.map((l) => val(mapB.get(l.sec))),
        },
      ],
    };
  }, [
    comparison,
    mmpMode,
    aStart,
    aEnd,
    bStart,
    bEnd,
    textColor,
    splitLineColor,
    tooltipBg,
    tooltipBorder,
    tooltipText,
  ]);

  // Power Zone Distribution Comparison
  const powerZoneOption = useMemo<EChartsOption>(() => {
    if (!comparison) return {};
    const zonesA = comparison.periodA.powerZones;
    const zonesB = comparison.periodB.powerZones;
    const labels = (zonesA.length > 0 ? zonesA : zonesB).map((z) => `${z.shortName}`);
    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        backgroundColor: tooltipBg,
        borderColor: tooltipBorder,
        textStyle: { color: tooltipText, fontSize: 12 },
      },
      legend: { top: 0, textStyle: { color: textColor, fontSize: 11 } },
      grid: { left: 44, right: 16, top: 36, bottom: 26 },
      xAxis: {
        type: 'category',
        data: labels,
        axisLine: { lineStyle: { color: splitLineColor } },
        axisLabel: { color: textColor, fontSize: 11 },
      },
      yAxis: {
        type: 'value',
        name: '% Time',
        nameTextStyle: { color: textColor, fontSize: 10 },
        splitLine: { lineStyle: { color: splitLineColor } },
        axisLabel: { color: textColor, fontSize: 11 },
      },
      series: [
        {
          name: 'Period A',
          type: 'bar',
          itemStyle: { color: '#f97316', borderRadius: [4, 4, 0, 0] },
          data: zonesA.map((z) => z.pct),
        },
        {
          name: 'Period B',
          type: 'bar',
          itemStyle: { color: '#22d3ee', borderRadius: [4, 4, 0, 0] },
          data: zonesB.map((z) => z.pct),
        },
      ],
    };
  }, [comparison, textColor, splitLineColor, tooltipBg, tooltipBorder, tooltipText]);

  // HR Zone Distribution Comparison
  const hrZoneOption = useMemo<EChartsOption>(() => {
    if (!comparison) return {};
    const zonesA = comparison.periodA.hrZones;
    const zonesB = comparison.periodB.hrZones;
    const labels = (zonesA.length > 0 ? zonesA : zonesB).map((z) => `${z.shortName}`);
    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        backgroundColor: tooltipBg,
        borderColor: tooltipBorder,
        textStyle: { color: tooltipText, fontSize: 12 },
      },
      legend: { top: 0, textStyle: { color: textColor, fontSize: 11 } },
      grid: { left: 44, right: 16, top: 36, bottom: 26 },
      xAxis: {
        type: 'category',
        data: labels,
        axisLine: { lineStyle: { color: splitLineColor } },
        axisLabel: { color: textColor, fontSize: 11 },
      },
      yAxis: {
        type: 'value',
        name: '% Time',
        nameTextStyle: { color: textColor, fontSize: 10 },
        splitLine: { lineStyle: { color: splitLineColor } },
        axisLabel: { color: textColor, fontSize: 11 },
      },
      series: [
        {
          name: 'Period A',
          type: 'bar',
          itemStyle: { color: '#f43f5e', borderRadius: [4, 4, 0, 0] },
          data: zonesA.map((z) => z.pct),
        },
        {
          name: 'Period B',
          type: 'bar',
          itemStyle: { color: '#94a3b8', borderRadius: [4, 4, 0, 0] },
          data: zonesB.map((z) => z.pct),
        },
      ],
    };
  }, [comparison, textColor, splitLineColor, tooltipBg, tooltipBorder, tooltipText]);

  const pA = comparison?.periodA;
  const pB = comparison?.periodB;
  const d = comparison?.deltas;

  return (
    <div className="space-y-6">
      {/* Header + Presets */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            <ArrowRightLeft className="h-6 w-6 text-orange-500" />
            Period Comparison Lab
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Compare volume, aerobic efficiency, power duration curves, and zone distributions across any two windows.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {COMPARE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => applyPreset(preset)}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                activePreset === preset.id
                  ? 'bg-orange-500 text-white shadow-xs'
                  : 'border border-slate-200 bg-white text-slate-600 hover:border-orange-500/50 hover:text-orange-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {/* Period Pickers */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-orange-500/35 bg-white p-4 shadow-xs dark:bg-slate-900/80">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-orange-500">
            <Calendar className="h-3.5 w-3.5" />
            Period A (Target / Recent)
          </div>
          <div className="mt-2.5 grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-[11px] font-medium text-slate-500">Start</span>
              <input
                type="date"
                value={aStart}
                onChange={(e) => {
                  setActivePreset('custom');
                  setAStart(e.target.value);
                }}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-medium text-slate-500">End</span>
              <input
                type="date"
                value={aEnd}
                onChange={(e) => {
                  setActivePreset('custom');
                  setAEnd(e.target.value);
                }}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </label>
          </div>
        </div>

        <div className="rounded-2xl border border-cyan-500/35 bg-white p-4 shadow-xs dark:bg-slate-900/80">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-cyan-500">
            <Calendar className="h-3.5 w-3.5" />
            Period B (Baseline)
          </div>
          <div className="mt-2.5 grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-[11px] font-medium text-slate-500">Start</span>
              <input
                type="date"
                value={bStart}
                onChange={(e) => {
                  setActivePreset('custom');
                  setBStart(e.target.value);
                }}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-medium text-slate-500">End</span>
              <input
                type="date"
                value={bEnd}
                onChange={(e) => {
                  setActivePreset('custom');
                  setBEnd(e.target.value);
                }}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </label>
          </div>
        </div>
      </section>

      {error && (
        <div className="flex items-center gap-2 rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-600 dark:text-red-300">
          <AlertTriangle className="h-4 w-4" />
          {error}
        </div>
      )}

      {loading && !comparison ? (
        <div className="flex min-h-[40vh] items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-orange-500" />
        </div>
      ) : (
        pA &&
        pB &&
        d && (
          <>
            {/* Delta KPI Grid */}
            <section className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
              <DeltaKpiCard
                label="Rides"
                valA={String(pA.rideCount)}
                valB={String(pB.rideCount)}
                deltaNumeric={d.rideCount}
                deltaText={`${d.rideCount > 0 ? '+' : ''}${d.rideCount}`}
              />
              <DeltaKpiCard
                label="Total TSS"
                valA={String(Math.round(pA.totalTss))}
                valB={String(Math.round(pB.totalTss))}
                deltaNumeric={d.tss}
                deltaText={`${d.tss > 0 ? '+' : ''}${Math.round(d.tss)}`}
              />
              <DeltaKpiCard
                label="Riding Time"
                valA={formatDuration(pA.totalDurationSec)}
                valB={formatDuration(pB.totalDurationSec)}
                deltaNumeric={d.durationSec}
                deltaText={`${d.durationSec >= 0 ? '+' : '-'}${formatDuration(Math.abs(d.durationSec))}`}
              />
              <DeltaKpiCard
                label="Distance"
                valA={formatDistance(pA.totalDistanceM, units)}
                valB={formatDistance(pB.totalDistanceM, units)}
                deltaNumeric={d.distanceM}
                deltaText={`${d.distanceM >= 0 ? '+' : '-'}${formatDistance(Math.abs(d.distanceM), units)}`}
              />
              <DeltaKpiCard
                label="Elevation Gain"
                valA={formatElevation(pA.totalElevationGainM, units)}
                valB={formatElevation(pB.totalElevationGainM, units)}
                deltaNumeric={d.elevationGainM}
                deltaText={`${d.elevationGainM >= 0 ? '+' : '-'}${formatElevation(Math.abs(d.elevationGainM), units)}`}
              />
              <DeltaKpiCard
                label="Peak eFTP"
                valA={formatWatts(pA.peakEftp)}
                valB={formatWatts(pB.peakEftp)}
                deltaNumeric={d.peakEftp}
                deltaText={
                  d.peakEftp != null
                    ? `${d.peakEftp > 0 ? '+' : ''}${Math.round(d.peakEftp)} W`
                    : null
                }
              />
              <DeltaKpiCard
                label="Avg Efficiency Factor"
                valA={pA.avgEfficiencyFactor != null ? pA.avgEfficiencyFactor.toFixed(2) : '—'}
                valB={pB.avgEfficiencyFactor != null ? pB.avgEfficiencyFactor.toFixed(2) : '—'}
                deltaNumeric={d.avgEfficiencyFactor}
                deltaText={
                  d.avgEfficiencyFactor != null
                    ? `${d.avgEfficiencyFactor > 0 ? '+' : ''}${d.avgEfficiencyFactor.toFixed(2)}`
                    : null
                }
              />
              <DeltaKpiCard
                label="Avg Decoupling (Pa:Hr)"
                valA={formatPercent(pA.avgDecouplingPct)}
                valB={formatPercent(pB.avgDecouplingPct)}
                deltaNumeric={d.avgDecouplingPct}
                positiveIsGood={false}
                deltaText={
                  d.avgDecouplingPct != null
                    ? `${d.avgDecouplingPct > 0 ? '+' : ''}${d.avgDecouplingPct.toFixed(1)}%`
                    : null
                }
              />
            </section>

            {/* Overlaid MMP Power Curve */}
            <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Overlaid Mean Maximal Power (MMP) Curves
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Peak power envelope across durations — Period A vs. Period B
                  </p>
                </div>
                <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 text-xs dark:border-slate-800 dark:bg-slate-950">
                  <button
                    type="button"
                    onClick={() => setMmpMode('watts')}
                    className={`rounded-lg px-2.5 py-1 font-semibold ${
                      mmpMode === 'watts'
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                        : 'text-slate-500'
                    }`}
                  >
                    Watts
                  </button>
                  <button
                    type="button"
                    onClick={() => setMmpMode('wkg')}
                    className={`rounded-lg px-2.5 py-1 font-semibold ${
                      mmpMode === 'wkg'
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                        : 'text-slate-500'
                    }`}
                  >
                    W/kg
                  </button>
                </div>
              </div>
              <EChart option={mmpOption} className="h-[300px] w-full" />
            </section>

            {/* Zone Distribution Comparisons */}
            <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Power Zone Distribution Comparison
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Percentage of total riding time in Coggan Zones Z1–Z7
                </p>
                <EChart option={powerZoneOption} className="mt-2 h-[260px] w-full" />
              </div>

              <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Heart Rate Zone Distribution Comparison
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Percentage of total riding time in Friel HR Zones Z1–Z5
                </p>
                <EChart option={hrZoneOption} className="mt-2 h-[260px] w-full" />
              </div>
            </section>
          </>
        )
      )}
    </div>
  );
};
