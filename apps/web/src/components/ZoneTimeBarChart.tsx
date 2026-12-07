import React, { useMemo, useState } from 'react';
import type { EChartsOption } from 'echarts';
import {
  DEFAULT_HR_ZONES,
  DEFAULT_POWER_ZONES,
  formatDuration,
  type ZoneDefinition,
  type ZoneDistributionEntry,
} from '@velolab/shared';
import { useApp } from '../context/AppContext';
import { EChart } from './EChart';
import { ChartInfoButton } from './ChartInfoButton';

interface ZoneTimeBarChartProps {
  powerZones: ZoneDistributionEntry[];
  hrZones: ZoneDistributionEntry[];
  ftpWatts?: number | null;
  lthr?: number | null;
  powerZoneDefs?: ZoneDefinition[];
  hrZoneDefs?: ZoneDefinition[];
  title?: string;
  subtitle?: string;
  heightClass?: string;
}

function buildRangeText(
  zoneNum: number,
  threshold: number | null | undefined,
  defs: ZoneDefinition[],
  unit: 'W' | 'bpm'
): string {
  if (!threshold || threshold <= 0) return '';
  const def = defs.find((d) => d.zone === zoneNum);
  if (!def) return '';
  const lo = Math.round(def.minPct * threshold);
  if (def.maxPct == null) return `${lo}+ ${unit}`;
  const hi = Math.round(def.maxPct * threshold);
  return `${lo}–${hi} ${unit}`;
}

export const ZoneTimeBarChart: React.FC<ZoneTimeBarChartProps> = ({
  powerZones,
  hrZones,
  ftpWatts,
  lthr,
  powerZoneDefs = DEFAULT_POWER_ZONES,
  hrZoneDefs = DEFAULT_HR_ZONES,
  title = 'Time in Zone (Zone vs. Time)',
  subtitle = 'Each power and heart-rate zone separated into its own bar',
  heightClass = 'h-[260px]',
}) => {
  const { theme } = useApp();
  const hasPower = powerZones.some((z) => z.seconds > 0);
  const hasHr = hrZones.some((z) => z.seconds > 0);

  const [viewMode, setViewMode] = useState<'both' | 'power' | 'hr'>(() => {
    if (hasPower && hasHr) return 'both';
    if (hasPower) return 'power';
    if (hasHr) return 'hr';
    return 'both';
  });

  const isDark = theme === 'dark';
  const textColor = isDark ? '#94a3b8' : '#475569';
  const splitLineColor = isDark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.08)';
  const tooltipBg = isDark ? '#0f172a' : '#ffffff';
  const tooltipBorder = isDark ? '#334155' : '#e2e8f0';
  const tooltipText = isDark ? '#f8fafc' : '#0f172a';

  const makeOption = (
    zones: ZoneDistributionEntry[],
    threshold: number | null | undefined,
    defs: ZoneDefinition[],
    unit: 'W' | 'bpm'
  ): EChartsOption => {
    const maxSec = zones.reduce((m, z) => Math.max(m, z.seconds), 0);
    const useHours = maxSec >= 7200;

    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        backgroundColor: tooltipBg,
        borderColor: tooltipBorder,
        textStyle: { color: tooltipText, fontSize: 12 },
        formatter: (params: unknown) => {
          const arr = Array.isArray(params) ? params : [params];
          const first = arr[0] as { dataIndex?: number } | undefined;
          const idx = first?.dataIndex ?? 0;
          const z = zones[idx];
          if (!z) return '';
          const range = buildRangeText(z.zone, threshold, defs, unit);
          return [
            `<div style="font-weight:700;margin-bottom:2px;">`,
            `<span style="display:inline-block;width:8px;height:8px;border-radius:999px;background:${z.color};margin-right:6px;"></span>`,
            `${z.shortName} · ${z.name}`,
            `</div>`,
            range ? `<div style="font-size:11px;opacity:0.75;margin-bottom:4px;">${range}</div>` : '',
            `<div style="font-variant-numeric:tabular-nums;">Time: <strong>${formatDuration(z.seconds)}</strong> (${z.pct.toFixed(1)}%)</div>`,
          ].join('');
        },
      },
      grid: { left: 52, right: 16, top: 28, bottom: 32 },
      xAxis: {
        type: 'category',
        data: zones.map((z) => z.shortName),
        axisLine: { lineStyle: { color: splitLineColor } },
        axisLabel: { color: textColor, fontSize: 11, fontWeight: 600 },
      },
      yAxis: {
        type: 'value',
        name: useHours ? 'Hours' : 'Minutes',
        nameTextStyle: { color: textColor, fontSize: 10 },
        splitLine: { lineStyle: { color: splitLineColor } },
        axisLabel: {
          color: textColor,
          fontSize: 11,
          formatter: (val: number) => (useHours ? `${val.toFixed(1)}h` : `${Math.round(val)}m`),
        },
      },
      series: [
        {
          type: 'bar',
          barMaxWidth: 44,
          label: {
            show: true,
            position: 'top',
            color: textColor,
            fontSize: 10,
            formatter: (p: { dataIndex: number }) => {
              const z = zones[p.dataIndex];
              if (!z || z.seconds <= 0) return '';
              return `${z.pct.toFixed(0)}%`;
            },
          },
          data: zones.map((z) => ({
            value: useHours ? Number((z.seconds / 3600).toFixed(2)) : Number((z.seconds / 60).toFixed(1)),
            itemStyle: {
              color: z.color,
              borderRadius: [6, 6, 0, 0],
            },
          })),
        },
      ],
    };
  };

  const powerOption = useMemo(
    () => makeOption(powerZones, ftpWatts, powerZoneDefs, 'W'),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [powerZones, ftpWatts, powerZoneDefs, isDark]
  );

  const hrOption = useMemo(
    () => makeOption(hrZones, lthr, hrZoneDefs, 'bpm'),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hrZones, lthr, hrZoneDefs, isDark]
  );

  const totalPowerSec = powerZones.reduce((s, z) => s + z.seconds, 0);
  const totalHrSec = hrZones.reduce((s, z) => s + z.seconds, 0);

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">{title}</h2>
            <ChartInfoButton
              title="Time in Zone (Power & Heart Rate)"
              whatItShows="Exact minutes/hours spent in each Coggan Power Zone (Z1–Z7 based on FTP) and Friel Heart Rate Zone (Z1–Z5 based on LTHR)."
              howToRead="Hover any bar to see the exact watt or bpm range and percentage of total time. Compare Power Z2 vs. HR Z2 — if HR sits a zone higher than Power, you may be warming up, fatigued, or overheating."
              target="For sustainable aerobic progress, keep ~75–80% of total weekly riding time in Z1–Z2 and save Z4–Z6 for dedicated hard efforts."
            />
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
        </div>

        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 text-xs dark:border-slate-800 dark:bg-slate-950">
          {[
            { id: 'both' as const, label: 'Side-by-Side' },
            { id: 'power' as const, label: 'Power (Z1–Z7)' },
            { id: 'hr' as const, label: 'Heart Rate (Z1–Z5)' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setViewMode(tab.id)}
              className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                viewMode === tab.id
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div
        className={`grid grid-cols-1 gap-6 ${viewMode === 'both' ? 'lg:grid-cols-2' : ''}`}
      >
        {(viewMode === 'both' || viewMode === 'power') && (
          <div>
            <div className="mb-1 flex items-center justify-between text-xs">
              <span className="font-bold text-slate-800 dark:text-slate-100">
                Power Zones {ftpWatts ? `(FTP ${Math.round(ftpWatts)} W)` : ''}
              </span>
              <span className="tabular-nums text-slate-500 dark:text-slate-400">
                Total: {formatDuration(totalPowerSec)}
              </span>
            </div>
            {hasPower ? (
              <EChart option={powerOption} className={`${heightClass} w-full`} />
            ) : (
              <div className="flex h-[200px] items-center justify-center rounded-xl border border-dashed border-slate-200 text-xs text-slate-400 dark:border-slate-800">
                No power zone data in this selection
              </div>
            )}
          </div>
        )}

        {(viewMode === 'both' || viewMode === 'hr') && (
          <div>
            <div className="mb-1 flex items-center justify-between text-xs">
              <span className="font-bold text-slate-800 dark:text-slate-100">
                Heart Rate Zones {lthr ? `(LTHR ${Math.round(lthr)} bpm)` : ''}
              </span>
              <span className="tabular-nums text-slate-500 dark:text-slate-400">
                Total: {formatDuration(totalHrSec)}
              </span>
            </div>
            {hasHr ? (
              <EChart option={hrOption} className={`${heightClass} w-full`} />
            ) : (
              <div className="flex h-[200px] items-center justify-center rounded-xl border border-dashed border-slate-200 text-xs text-slate-400 dark:border-slate-800">
                No heart rate zone data in this selection
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
