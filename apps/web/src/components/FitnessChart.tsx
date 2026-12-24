import React, { useMemo, useState } from 'react';
import type { EChartsOption } from 'echarts';
import type { PmcPoint } from '@velolab/shared';
import { EChart } from './EChart';

interface FitnessChartProps {
  pmc: PmcPoint[];
  theme: 'dark' | 'light';
  typicalWeeklyTss?: number | null;
  typicalWeeklyTssIsEstimate?: boolean;
  observedWeeklyTss?: number | null;
  onSyncSeedToObserved?: (observedWeekly: number) => void;
}

interface ComputedPoint {
  date: string;
  tss: number;
  ctl: number;
  atl: number;
  tsb: number;
  zoneLabel: string;
  zoneColor: string;
}

function classifyForm(tsb: number): { label: string; color: string } {
  if (tsb > 25) return { label: 'Transition', color: '#f59e0b' };
  if (tsb >= 5) return { label: 'Fresh', color: '#38bdf8' };
  if (tsb >= -10) return { label: 'Grey Zone', color: '#94a3b8' };
  if (tsb >= -30) return { label: 'Optimal Training Zone', color: '#22c55e' };
  return { label: 'High Risk', color: '#ef4444' };
}

function formatShortDate(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

/**
 * Intervals.icu-inspired split Fitness/Fatigue + Form (TSB) chart:
 * - Top grid: clean Fitness (CTL, blue) & Fatigue (ATL, purple) lines
 * - Bottom grid: Form (TSB) with shaded horizontal zone bands, piecewise color-coded line,
 *   and right-hand zone labels lined up directly with each band
 * - Right-hand live readout panel + plain-English 3-line caption underneath
 * - Toggle between Seeded Prior and From-0 (Intervals.icu style) so CTL seed math is always transparent
 */
export const FitnessChart: React.FC<FitnessChartProps> = ({
  pmc,
  theme,
  typicalWeeklyTss,
  typicalWeeklyTssIsEstimate,
  observedWeeklyTss,
  onSyncSeedToObserved,
}) => {
  const [mode, setMode] = useState<'seeded' | 'from_zero'>('seeded');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const points = useMemo<ComputedPoint[]>(() => {
    if (pmc.length === 0) return [];
    if (mode === 'seeded') {
      return pmc.map((p) => {
        const z = classifyForm(p.tsb);
        return {
          date: p.date,
          tss: p.tss,
          ctl: p.ctl,
          atl: p.atl,
          tsb: p.tsb,
          zoneLabel: z.label,
          zoneColor: z.color,
        };
      });
    }
    // Pure unseeded EMA starting from 0 (matches Intervals.icu's cold-start build curve)
    let ctl = 0;
    let atl = 0;
    return pmc.map((p) => {
      const tsb = round1(ctl - atl);
      ctl = ctl + (p.tss - ctl) / 42;
      atl = atl + (p.tss - atl) / 7;
      const z = classifyForm(tsb);
      return {
        date: p.date,
        tss: p.tss,
        ctl: round1(ctl),
        atl: round1(atl),
        tsb,
        zoneLabel: z.label,
        zoneColor: z.color,
      };
    });
  }, [pmc, mode]);

  const activePoint =
    hoverIdx != null && points[hoverIdx]
      ? points[hoverIdx]
      : points[points.length - 1] ?? null;

  const isDark = theme === 'dark';
  const axisLabelColor = isDark ? '#94a3b8' : '#64748b';
  const splitLineColor = isDark ? 'rgba(148,163,184,0.12)' : 'rgba(100,116,139,0.15)';
  const tooltipBg = isDark ? 'rgba(15, 23, 42, 0.96)' : 'rgba(255, 255, 255, 0.98)';
  const tooltipText = isDark ? '#f8fafc' : '#0f172a';
  const tooltipBorder = isDark ? '#334155' : '#cbd5e1';

  const formBounds = useMemo(() => {
    if (points.length === 0) return { min: -45, max: 32 };
    let minVal = -40;
    let maxVal = 30;
    for (const p of points) {
      if (p.tsb < minVal) minVal = Math.floor((p.tsb - 5) / 10) * 10;
      if (p.tsb > maxVal) maxVal = Math.ceil((p.tsb + 5) / 10) * 10;
    }
    return { min: Math.min(-45, minVal), max: Math.max(32, maxVal) };
  }, [points]);

  const option = useMemo<EChartsOption>(() => {
    const dates = points.map((p) => p.date);
    return {
      animation: true,
      animationDuration: 250,
      axisPointer: {
        link: [{ xAxisIndex: 'all' }],
        lineStyle: {
          color: isDark ? 'rgba(226,232,240,0.45)' : 'rgba(71,85,105,0.45)',
          width: 1,
        },
      },
      tooltip: {
        trigger: 'axis',
        backgroundColor: tooltipBg,
        borderColor: tooltipBorder,
        textStyle: { color: tooltipText, fontSize: 12 },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [];
          const idx = (list[0] as { dataIndex?: number } | undefined)?.dataIndex;
          if (idx == null || !points[idx]) return '';
          const pt = points[idx];
          return `
            <div style="font-weight:700;margin-bottom:4px;">${formatShortDate(pt.date)}</div>
            <div style="color:#38bdf8;">Fitness (CTL): <strong>${pt.ctl.toFixed(1)}</strong></div>
            <div style="color:#c084fc;">Fatigue (ATL): <strong>${pt.atl.toFixed(1)}</strong></div>
            <div style="color:${pt.zoneColor};">Form (TSB): <strong>${pt.tsb > 0 ? '+' : ''}${pt.tsb.toFixed(1)}</strong> · ${pt.zoneLabel}</div>
            ${pt.tss > 0 ? `<div style="margin-top:3px;opacity:0.8;">Daily Load: <strong>${Math.round(pt.tss)} TSS</strong></div>` : ''}
          `;
        },
      },
      grid: [
        { left: 46, right: 16, top: 14, height: '52%' },
        { left: 46, right: 16, top: '71%', height: '21%' },
      ],
      xAxis: [
        {
          type: 'category',
          gridIndex: 0,
          data: dates,
          boundaryGap: false,
          axisLine: { lineStyle: { color: splitLineColor } },
          axisTick: { show: false },
          axisLabel: { show: false },
        },
        {
          type: 'category',
          gridIndex: 1,
          data: dates,
          boundaryGap: false,
          axisLine: { lineStyle: { color: splitLineColor } },
          axisLabel: {
            color: axisLabelColor,
            fontSize: 10,
            formatter: (v: string) => {
              const d = new Date(`${v}T12:00:00Z`);
              return Number.isNaN(d.getTime())
                ? v.slice(5)
                : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
            },
          },
        },
      ],
      yAxis: [
        {
          type: 'value',
          gridIndex: 0,
          name: 'Load / day',
          nameTextStyle: { color: axisLabelColor, fontSize: 10, padding: [0, 0, 0, 8] },
          axisLabel: { color: axisLabelColor, fontSize: 10 },
          splitLine: { lineStyle: { color: splitLineColor } },
        },
        {
          type: 'value',
          gridIndex: 1,
          name: 'Form',
          nameTextStyle: { color: axisLabelColor, fontSize: 10, padding: [0, 0, 0, 4] },
          min: formBounds.min,
          max: formBounds.max,
          axisLabel: { color: axisLabelColor, fontSize: 10 },
          splitLine: { lineStyle: { color: splitLineColor } },
        },
      ],
      visualMap: [
        {
          show: false,
          seriesIndex: 2,
          dimension: 1,
          pieces: [
            { gt: 25, color: '#f59e0b' },
            { gt: 5, lte: 25, color: '#38bdf8' },
            { gt: -10, lte: 5, color: '#94a3b8' },
            { gt: -30, lte: -10, color: '#22c55e' },
            { lte: -30, color: '#ef4444' },
          ],
        },
      ],
      series: [
        {
          name: 'Fitness (CTL)',
          type: 'line',
          xAxisIndex: 0,
          yAxisIndex: 0,
          showSymbol: false,
          smooth: 0.25,
          lineStyle: { color: '#38bdf8', width: 2.2 },
          areaStyle: {
            color: {
              type: 'linear',
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: 'rgba(56, 189, 248, 0.22)' },
                { offset: 1, color: 'rgba(56, 189, 248, 0.01)' },
              ],
            },
          },
          data: points.map((p) => p.ctl),
        },
        {
          name: 'Fatigue (ATL)',
          type: 'line',
          xAxisIndex: 0,
          yAxisIndex: 0,
          showSymbol: false,
          smooth: 0.25,
          lineStyle: { color: '#c084fc', width: 1.8 },
          data: points.map((p) => p.atl),
        },
        {
          name: 'Form (TSB)',
          type: 'line',
          xAxisIndex: 1,
          yAxisIndex: 1,
          showSymbol: false,
          smooth: 0.2,
          lineStyle: { width: 2.2 },
          data: points.map((p) => p.tsb),
          markArea: {
            silent: true,
            data: [
              [
                { yAxis: 25, itemStyle: { color: 'rgba(245, 158, 11, 0.14)' } },
                { yAxis: formBounds.max },
              ],
              [
                { yAxis: 5, itemStyle: { color: 'rgba(56, 189, 248, 0.14)' } },
                { yAxis: 25 },
              ],
              [
                { yAxis: -10, itemStyle: { color: 'rgba(148, 163, 184, 0.12)' } },
                { yAxis: 5 },
              ],
              [
                { yAxis: -30, itemStyle: { color: 'rgba(34, 197, 94, 0.14)' } },
                { yAxis: -10 },
              ],
              [
                { yAxis: formBounds.min, itemStyle: { color: 'rgba(239, 68, 68, 0.16)' } },
                { yAxis: -30 },
              ],
            ],
          },
        },
      ],
    };
  }, [points, isDark, axisLabelColor, splitLineColor, tooltipBg, tooltipBorder, tooltipText, formBounds]);

  const seedGapDetected =
    mode === 'seeded' &&
    typicalWeeklyTss != null &&
    observedWeeklyTss != null &&
    typicalWeeklyTss - observedWeeklyTss >= 25;

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
      {/* Header & Mode Toggle */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Fitness, Fatigue &amp; Form (PMC)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Includes cycling + strength load ·{' '}
            {mode === 'seeded'
              ? `Seeded prior: ${typicalWeeklyTss ?? 300} TSS/wk${typicalWeeklyTssIsEstimate ? ' (auto)' : ' (profile)'}`
              : 'Unseeded from 0 (matches Intervals.icu build curve)'}
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-0.5 text-xs dark:border-slate-800 dark:bg-slate-950">
          <button
            type="button"
            onClick={() => setMode('seeded')}
            className={`rounded-lg px-2.5 py-1 font-semibold transition ${
              mode === 'seeded'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            Seeded Prior
          </button>
          <button
            type="button"
            onClick={() => setMode('from_zero')}
            className={`rounded-lg px-2.5 py-1 font-semibold transition ${
              mode === 'from_zero'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            From 0 (Intervals view)
          </button>
        </div>
      </div>

      {/* Honest provenance note when saved prior is higher than observed weekly TSS (e.g., after an FTP bump) */}
      {seedGapDetected && observedWeeklyTss != null && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-950 dark:text-amber-200">
          <span>
            <strong>Why Fitness looks flat/dipping:</strong> your Profile prior is set to{' '}
            <strong>{Math.round(typicalWeeklyTss!)} TSS/wk</strong>, while your observed average is{' '}
            <strong>~{Math.round(observedWeeklyTss)} TSS/wk</strong> (which drops when FTP rises).
            Switch to <em>From 0</em> to see your raw build curve, or match your prior to observed.
          </span>
          {onSyncSeedToObserved && (
            <button
              type="button"
              onClick={() => onSyncSeedToObserved(Math.round(observedWeeklyTss))}
              className="shrink-0 rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-amber-400"
            >
              Match Prior to {Math.round(observedWeeklyTss)} TSS/wk
            </button>
          )}
        </div>
      )}

      {/* Split Chart + Intervals-style Right-Hand Live Readout & Zone Legend */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1fr_132px]">
        <div
          onMouseLeave={() => setHoverIdx(null)}
          className="min-w-0"
        >
          <EChart
            option={option}
            className="h-[380px] w-full"
            onEvents={{
              updateAxisPointer: (evt: unknown) => {
                const info = evt as { axesInfo?: Array<{ value?: number }> };
                const idx = info?.axesInfo?.[0]?.value;
                if (typeof idx === 'number' && idx >= 0 && idx < points.length) {
                  setHoverIdx(idx);
                }
              },
            }}
          />
        </div>

        {/* Right-hand column: top readout + bottom Form zone labels */}
        <div className="flex flex-row justify-between gap-3 rounded-xl border border-slate-200/70 bg-slate-50/70 p-3 text-center lg:flex-col lg:justify-between dark:border-slate-800 dark:bg-slate-950/60">
          {activePoint ? (
            <div className="space-y-2 lg:pt-2">
              <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                {formatShortDate(activePoint.date)}
              </div>
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Fitness
                </div>
                <div className="text-lg font-extrabold tabular-nums text-sky-500">
                  {Math.round(activePoint.ctl)}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Fatigue
                </div>
                <div className="text-lg font-extrabold tabular-nums text-purple-400">
                  {Math.round(activePoint.atl)}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Form
                </div>
                <div
                  className="text-lg font-extrabold tabular-nums"
                  style={{ color: activePoint.zoneColor }}
                >
                  {activePoint.tsb > 0 ? '+' : ''}
                  {Math.round(activePoint.tsb)}
                </div>
                <div
                  className="mt-0.5 text-[10px] font-bold leading-tight"
                  style={{ color: activePoint.zoneColor }}
                >
                  {activePoint.zoneLabel}
                </div>
              </div>
            </div>
          ) : (
            <div className="text-xs text-slate-400">No data</div>
          )}

          {/* Stacked Form Zone Labels matching the bottom chart bands */}
          <div className="flex flex-col justify-center gap-1 border-slate-200/70 pl-3 text-left text-[11px] font-bold lg:border-t lg:pl-0 lg:pt-2.5 dark:border-slate-800">
            <span className="text-amber-500">Transition (&gt;+25)</span>
            <span className="text-sky-400">Fresh (+5 to +25)</span>
            <span className="text-slate-400">Grey (-10 to +5)</span>
            <span className="text-emerald-500">Optimal (-30 to -10)</span>
            <span className="text-rose-500">High Risk (&lt;-30)</span>
          </div>
        </div>
      </div>

      {/* Plain-English 3-Line Caption (Intervals.icu style) */}
      <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
        <strong className="text-sky-500">The blue line shows Fitness (CTL)</strong> — a 42-day
        weighted average of your daily load.{' '}
        <strong className="text-purple-400">The purple line shows Fatigue (ATL)</strong> — a 7-day
        average. Your <strong>Form (TSB)</strong> is Fitness minus Fatigue: in the{' '}
        <strong className="text-emerald-500">Optimal zone</strong> you are building fitness; when{' '}
        <strong className="text-sky-400">Fresh</strong> you are rested for hard efforts; avoid
        camping in <strong className="text-rose-500">High Risk</strong> without recovery days.
      </p>
    </section>
  );
};
