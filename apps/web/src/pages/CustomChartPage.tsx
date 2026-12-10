import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { EChartsOption } from 'echarts';
import {
  ArrowLeft,
  Bookmark,
  LineChart,
  Loader2,
  Plus,
  Trash2,
} from 'lucide-react';
import type {
  ChartMetricId,
  ChartPreset,
  ChartRangeOption,
  ChartScaleMode,
  ChartSeriesResponse,
} from '@velolab/shared';
import { api } from '../api';
import { EChart } from '../components/EChart';
import { useApp } from '../context/AppContext';

const ALL_METRIC_IDS: ChartMetricId[] = [
  'load7d',
  'hrv',
  'sleep',
  'resources',
  'rhr',
  'dailyLoad',
  'ctl',
  'atl',
  'tsb',
  'nonActivitySteps',
  'steps',
  'weight',
  'ef',
  'decoupling',
];

const RANGE_OPTIONS: Array<{ value: ChartRangeOption; label: string }> = [
  { value: '7', label: '7d' },
  { value: '14', label: '14d' },
  { value: '28', label: '28d' },
  { value: '90', label: '90d' },
  { value: '180', label: '180d' },
  { value: 'all', label: 'All' },
];

function computeRolling7d(vals: (number | null)[]): (number | null)[] {
  return vals.map((_, i) => {
    let sum = 0;
    let cnt = 0;
    for (let j = Math.max(0, i - 6); j <= i; j++) {
      const v = vals[j];
      if (v != null && Number.isFinite(v)) {
        sum += v;
        cnt += 1;
      }
    }
    return cnt > 0 ? Math.round((sum / cnt) * 100) / 100 : null;
  });
}

function formatRawValue(val: number | null, unit: string): string {
  if (val == null || !Number.isFinite(val)) return '—';
  if (unit === 'steps') return `${Math.round(val).toLocaleString('en-US')}`;
  if (unit === 'W/bpm') return `${val.toFixed(2)} ${unit}`;
  if (unit === '%') return val < 0 ? `${val.toFixed(1)}% (no drift)` : `${val.toFixed(1)}%`;
  if (unit === 'hrs' || unit === 'kg') return `${val.toFixed(1)} ${unit}`;
  if (unit === '/100') return `${Math.round(val)}/100`;
  return `${Math.round(val * 10) / 10} ${unit}`;
}

export const CustomChartPage: React.FC = () => {
  const { theme, dataVersion } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();

  // Initialize from URL query params (bookmarkable + mobile back-button friendly)
  const [selectedMetrics, setSelectedMetrics] = useState<ChartMetricId[]>(() => {
    const raw = searchParams.get('metrics');
    if (raw) {
      const parsed = raw
        .split(',')
        .map((s) => s.trim())
        .filter((s): s is ChartMetricId => ALL_METRIC_IDS.includes(s as ChartMetricId));
      if (parsed.length > 0) return parsed;
    }
    try {
      const saved = window.localStorage.getItem('velolab_chart_selected_metrics');
      if (saved) {
        const arr = JSON.parse(saved);
        if (Array.isArray(arr) && arr.length > 0) return arr as ChartMetricId[];
      }
    } catch {
      // ignore
    }
    return ['load7d', 'hrv', 'sleep'];
  });

  const [range, setRange] = useState<ChartRangeOption>(() => {
    const r = searchParams.get('range');
    if (r === '7' || r === '14' || r === '28' || r === '90' || r === '180' || r === 'all') {
      return r;
    }
    try {
      const saved = window.localStorage.getItem('velolab_chart_range');
      if (
        saved === '7' ||
        saved === '14' ||
        saved === '28' ||
        saved === '90' ||
        saved === '180' ||
        saved === 'all'
      ) {
        return saved;
      }
    } catch {
      // ignore
    }
    return '28';
  });

  const [mode, setMode] = useState<ChartScaleMode>(() =>
    searchParams.get('mode') === 'raw' ? 'raw' : 'normalized'
  );
  const [rolling7d, setRolling7d] = useState<boolean>(
    () => searchParams.get('rolling7d') === '1'
  );

  // Overlays
  const [showBaselineBand, setShowBaselineBand] = useState(true);
  const [showHardLegMarkers, setShowHardLegMarkers] = useState(true);
  const [showAnchorMarkers, setShowAnchorMarkers] = useState(true);
  const [showJeopardyFlags, setShowJeopardyFlags] = useState(true);
  const [showCalibrating, setShowCalibrating] = useState(true);

  const [data, setData] = useState<ChartSeriesResponse | null>(null);
  const [presets, setPresets] = useState<ChartPreset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Tap-a-date raw readout index
  const [inspectedIdx, setInspectedIdx] = useState<number | null>(null);

  // Save preset form
  const [newPresetName, setNewPresetName] = useState('');
  const [savingPreset, setSavingPreset] = useState(false);

  // Keep URL + localStorage synced with current selection
  useEffect(() => {
    const next = new URLSearchParams();
    if (selectedMetrics.length > 0) next.set('metrics', selectedMetrics.join(','));
    next.set('range', range);
    next.set('mode', mode);
    if (rolling7d) next.set('rolling7d', '1');
    setSearchParams(next, { replace: true });
    try {
      window.localStorage.setItem('velolab_chart_selected_metrics', JSON.stringify(selectedMetrics));
      window.localStorage.setItem('velolab_chart_range', range);
    } catch {
      // ignore
    }
  }, [selectedMetrics, range, mode, rolling7d, setSearchParams]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    Promise.all([api.getChartSeries(range), api.getChartPresets()])
      .then(([seriesRes, presetsRes]) => {
        if (cancelled) return;
        setData(seriesRes);
        setPresets(presetsRes.presets);
        setInspectedIdx(seriesRes.dates.length > 0 ? seriesRes.dates.length - 1 : null);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Failed to load chart series');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [range, dataVersion]);

  const toggleMetric = (id: ChartMetricId) => {
    setSelectedMetrics((prev) =>
      prev.includes(id) ? prev.filter((m) => m !== id) : [...prev, id]
    );
  };

  const applyPreset = (p: ChartPreset) => {
    setSelectedMetrics(p.metrics);
    setRange(p.range);
    setMode(p.mode);
    setRolling7d(p.rolling7d);
  };

  const handleSavePreset = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newPresetName.trim();
    if (!name || selectedMetrics.length === 0) return;
    setSavingPreset(true);
    try {
      const res = await api.saveChartPreset({
        name,
        metrics: selectedMetrics,
        range,
        mode,
        rolling7d,
      });
      setPresets(res.presets);
      setNewPresetName('');
    } finally {
      setSavingPreset(false);
    }
  };

  const handleDeletePreset = async (id: string) => {
    const res = await api.deleteChartPreset(id);
    setPresets(res.presets);
  };

  const isDark = theme === 'dark';
  const textColor = isDark ? '#94a3b8' : '#475569';
  const splitLineColor = isDark ? 'rgba(148,163,184,0.14)' : 'rgba(15,23,42,0.08)';
  const tooltipBg = isDark ? '#0f172a' : '#ffffff';
  const tooltipBorder = isDark ? '#334155' : '#e2e8f0';
  const tooltipText = isDark ? '#f8fafc' : '#0f172a';

  const chartOption = useMemo<EChartsOption>(() => {
    if (!data || selectedMetrics.length === 0) return {};

    const dates = data.dates;
    const seriesList: NonNullable<EChartsOption['series']> = [];

    // Vertical marker lines (hard days, leg days, anchor changes, jeopardy days)
    const markLineData: Array<Record<string, unknown>> = [];
    if (showHardLegMarkers) {
      for (const d of data.overlays.legDays) {
        markLineData.push({
          xAxis: d,
          lineStyle: { color: '#ec4899', type: 'dotted', width: 1.5 },
          label: { show: true, formatter: 'Legs', color: '#ec4899', fontSize: 9, position: 'insideEndTop' },
        });
      }
      const legSet = new Set(data.overlays.legDays);
      for (const d of data.overlays.hardDays) {
        if (legSet.has(d)) continue;
        markLineData.push({
          xAxis: d,
          lineStyle: { color: '#f97316', type: 'dotted', width: 1.2 },
          label: { show: true, formatter: 'Hard', color: '#f97316', fontSize: 9, position: 'insideEndTop' },
        });
      }
    }
    if (showAnchorMarkers) {
      for (const a of data.overlays.anchorChanges) {
        markLineData.push({
          xAxis: a.date,
          lineStyle: { color: '#38bdf8', type: 'dashed', width: 1.5 },
          label: { show: true, formatter: 'Anchor', color: '#38bdf8', fontSize: 9, position: 'insideStartTop' },
        });
      }
    }
    if (showJeopardyFlags) {
      for (const j of data.overlays.jeopardyDays) {
        markLineData.push({
          xAxis: j.date,
          lineStyle: { color: '#ef4444', type: 'solid', width: 1.5 },
          label: { show: true, formatter: '⚠', color: '#ef4444', fontSize: 11, position: 'end' },
        });
      }
    }
    if (mode === 'normalized' && showBaselineBand) {
      markLineData.push({
        yAxis: 0,
        lineStyle: { color: isDark ? '#64748b' : '#94a3b8', type: 'dashed', width: 1.2 },
        label: { show: true, formatter: 'Baseline', color: textColor, fontSize: 10 },
      });
    }

    // Translucent shading for baseline band (±1σ in normalized mode) and calibrating range
    const markAreaData: Array<[Record<string, unknown>, Record<string, unknown>]> = [];
    if (showCalibrating && data.overlays.calibratingRange) {
      markAreaData.push([
        {
          xAxis: data.overlays.calibratingRange[0],
          itemStyle: {
            color: isDark ? 'rgba(148,163,184,0.08)' : 'rgba(148,163,184,0.12)',
          },
          label: {
            show: true,
            position: 'insideTopLeft',
            color: textColor,
            fontSize: 10,
            formatter: 'Calibrating',
          },
        },
        { xAxis: data.overlays.calibratingRange[1] },
      ]);
    }
    if (mode === 'normalized' && showBaselineBand) {
      markAreaData.push([
        {
          yAxis: -1,
          itemStyle: {
            color: isDark ? 'rgba(16,185,129,0.06)' : 'rgba(16,185,129,0.07)',
          },
        },
        { yAxis: 1 },
      ]);
    }

    const yAxes: NonNullable<EChartsOption['yAxis']> =
      mode === 'normalized'
        ? [
            {
              type: 'value',
              name: 'σ vs Baseline',
              nameTextStyle: { color: textColor, fontSize: 10 },
              splitLine: { lineStyle: { color: splitLineColor } },
              axisLabel: {
                color: textColor,
                fontSize: 11,
                formatter: (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)}σ`,
              },
            },
          ]
        : selectedMetrics.map((id, idx) => {
            const def = data.series[id];
            return {
              type: 'value',
              show: idx < 2,
              position: idx % 2 === 0 ? 'left' : 'right',
              name: `${def.label} (${def.unit})`,
              nameTextStyle: { color: def.color, fontSize: 10 },
              splitLine: { show: idx === 0, lineStyle: { color: splitLineColor } },
              axisLabel: { color: textColor, fontSize: 11 },
            };
          });

    selectedMetrics.forEach((id, idx) => {
      const def = data.series[id];
      const rawArr = rolling7d ? computeRolling7d(def.values) : def.values;
      const plotVals =
        mode === 'normalized'
          ? rawArr.map((v) => {
              if (v == null || def.baseline == null) return null;
              return Math.round(((v - def.baseline) / (def.normScale || 1)) * 100) / 100;
            })
          : rawArr;

      seriesList.push({
        name: def.label,
        type: 'line',
        yAxisIndex: mode === 'normalized' ? 0 : idx,
        smooth: true,
        connectNulls: true,
        symbolSize: 5,
        itemStyle: { color: def.color },
        lineStyle: { width: 2.25, color: def.color },
        data: plotVals,
        ...(idx === 0
          ? {
              markLine:
                markLineData.length > 0
                  ? { silent: true, symbol: 'none', data: markLineData }
                  : undefined,
              markArea:
                markAreaData.length > 0
                  ? { silent: true, data: markAreaData }
                  : undefined,
            }
          : {}),
      });
    });

    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        backgroundColor: tooltipBg,
        borderColor: tooltipBorder,
        textStyle: { color: tooltipText, fontSize: 12 },
        formatter: (params: unknown) => {
          const items = Array.isArray(params) ? params : [params];
          const first = items[0] as { dataIndex?: number; axisValue?: string } | undefined;
          if (!first || first.dataIndex == null) return '';
          const di = first.dataIndex;
          const dateStr = dates[di] ?? first.axisValue ?? '';
          const lines = [`<div style="font-weight:700;margin-bottom:4px">${dateStr}</div>`];
          for (const id of selectedMetrics) {
            const def = data.series[id];
            const rawVal = (rolling7d ? computeRolling7d(def.values) : def.values)[di];
            const note = !rolling7d ? def.pointNotes?.[di] : null;
            const noteStr = note
              ? ` <span style="color:#f59e0b;font-weight:600">[${note}]</span>`
              : '';
            const baseStr =
              def.baseline != null
                ? ` <span style="opacity:0.65">(base ${formatRawValue(def.baseline, def.unit)})</span>`
                : '';
            lines.push(
              `<div style="display:flex;align-items:center;gap:6px;margin:2px 0">` +
                `<span style="display:inline-block;width:8px;height:8px;border-radius:99px;background:${def.color}"></span>` +
                `<span>${def.label}:</span> <strong>${formatRawValue(rawVal, def.unit)}</strong>${noteStr}${baseStr}` +
                `</div>`
            );
          }
          const anch = data.overlays.anchorChanges.find((a) => a.date === dateStr);
          if (anch) {
            lines.push(
              `<div style="margin-top:4px;color:#38bdf8;font-weight:600">◆ ${anch.label}</div>`
            );
          }
          const jeop = data.overlays.jeopardyDays.find((j) => j.date === dateStr);
          if (jeop) {
            lines.push(
              `<div style="margin-top:4px;color:#ef4444;font-weight:600">⚠ ${jeop.reason}</div>`
            );
          }
          return lines.join('');
        },
      },
      grid: {
        left: 52,
        right: mode === 'raw' && selectedMetrics.length > 1 ? 52 : 20,
        top: 28,
        bottom: 48,
      },
      dataZoom: [
        { type: 'inside' },
        {
          type: 'slider',
          height: 18,
          bottom: 6,
          borderColor: 'transparent',
          backgroundColor: isDark ? 'rgba(30,41,59,0.5)' : 'rgba(226,232,240,0.6)',
          fillerColor: 'rgba(6,182,212,0.2)',
          handleStyle: { color: '#06b6d4' },
          textStyle: { color: textColor, fontSize: 10 },
        },
      ],
      xAxis: {
        type: 'category',
        data: dates,
        axisLine: { lineStyle: { color: splitLineColor } },
        axisLabel: { color: textColor, fontSize: 11 },
      },
      yAxis: yAxes,
      series: seriesList,
    };
  }, [
    data,
    selectedMetrics,
    mode,
    rolling7d,
    showBaselineBand,
    showHardLegMarkers,
    showAnchorMarkers,
    showJeopardyFlags,
    showCalibrating,
    isDark,
    textColor,
    splitLineColor,
    tooltipBg,
    tooltipBorder,
    tooltipText,
  ]);

  const inspectedDate =
    data && inspectedIdx != null && data.dates[inspectedIdx] ? data.dates[inspectedIdx] : null;

  return (
    <div className="space-y-4">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-cyan-500/50 hover:text-cyan-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Dashboard
          </Link>
          <div>
            <h1 className="flex items-center gap-2 text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
              <LineChart className="h-5 w-5 text-cyan-500" />
              Custom Metric Chart
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Compare any combination of load, recovery, and physiology series against personal baselines
            </p>
          </div>
        </div>

        {/* 1-Tap Timeline Range Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex rounded-xl border border-slate-200 bg-white p-0.5 dark:border-slate-800 dark:bg-slate-900">
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setRange(opt.value)}
                className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                  range === opt.value
                    ? 'bg-cyan-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Normalized vs Raw Toggle */}
          <div className="flex rounded-xl border border-slate-200 bg-white p-0.5 dark:border-slate-800 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setMode('normalized')}
              className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                mode === 'normalized'
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Normalized
            </button>
            <button
              type="button"
              onClick={() => setMode('raw')}
              className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                mode === 'raw'
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Raw
            </button>
          </div>

          {/* 7-Day Rolling Average Toggle */}
          <button
            type="button"
            onClick={() => setRolling7d((v) => !v)}
            className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
              rolling7d
                ? 'border-cyan-500 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                : 'border-slate-200 bg-white text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
            }`}
          >
            7d Avg
          </button>
        </div>
      </div>

      {/* Server-Side Saved Presets Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-white px-4 py-2.5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <Bookmark className="h-3.5 w-3.5 text-cyan-500" />
            Presets:
          </span>
          {presets.map((p) => (
            <div key={p.id} className="inline-flex items-center">
              <button
                type="button"
                onClick={() => applyPreset(p)}
                className="rounded-l-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 transition hover:border-cyan-500/50 hover:text-cyan-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                {p.name}
              </button>
              {!p.isBuiltIn ? (
                <button
                  type="button"
                  onClick={() => void handleDeletePreset(p.id)}
                  title={`Delete preset "${p.name}"`}
                  className="rounded-r-lg border border-l-0 border-slate-200 bg-slate-50 px-1.5 py-1 text-slate-400 hover:text-red-500 dark:border-slate-700 dark:bg-slate-950"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              ) : (
                <span className="rounded-r-lg border border-l-0 border-slate-200 bg-slate-50 px-1 py-1 text-[10px] text-slate-400 dark:border-slate-700 dark:bg-slate-950">
                  ★
                </span>
              )}
            </div>
          ))}
        </div>

        <form onSubmit={handleSavePreset} className="flex items-center gap-1.5">
          <input
            type="text"
            value={newPresetName}
            onChange={(e) => setNewPresetName(e.target.value)}
            placeholder="Save view as preset…"
            maxLength={48}
            className="w-40 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          />
          <button
            type="submit"
            disabled={savingPreset || !newPresetName.trim() || selectedMetrics.length === 0}
            className="inline-flex items-center gap-1 rounded-lg bg-cyan-600 px-2.5 py-1 text-xs font-bold text-white transition hover:bg-cyan-500 disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
            Save
          </button>
        </form>
      </div>

      {/* Registered Series Chips */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
        <div className="flex flex-wrap gap-1.5">
          {ALL_METRIC_IDS.map((id) => {
            const def = data?.series[id];
            const active = selectedMetrics.includes(id);
            const hasPoints = def ? def.values.some((v) => v != null) : true;
            return (
              <button
                key={id}
                type="button"
                onClick={() => toggleMetric(id)}
                disabled={!hasPoints && !active}
                title={def ? `${def.label} (${def.unit}) · ${def.source}` : id}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                  active
                    ? 'border-transparent text-white shadow-xs'
                    : hasPoints
                      ? 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200'
                      : 'cursor-not-allowed border-slate-200/60 bg-slate-50/40 text-slate-400 opacity-50 dark:border-slate-800 dark:bg-slate-950/30'
                }`}
                style={active ? { backgroundColor: def?.color ?? '#06b6d4' } : undefined}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: active ? '#ffffff' : (def?.color ?? '#94a3b8') }}
                />
                {def?.label ?? id}
              </button>
            );
          })}
        </div>

        {/* Overlay Toggles */}
        <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-slate-200/70 pt-2.5 text-[11px] dark:border-slate-800">
          <span className="font-bold uppercase tracking-wider text-slate-400">Overlays:</span>
          {[
            { label: 'Baseline Band', state: showBaselineBand, toggle: () => setShowBaselineBand((v) => !v) },
            { label: 'Hard & Leg Days', state: showHardLegMarkers, toggle: () => setShowHardLegMarkers((v) => !v) },
            { label: 'Anchor Changes', state: showAnchorMarkers, toggle: () => setShowAnchorMarkers((v) => !v) },
            { label: 'Jeopardy Flags', state: showJeopardyFlags, toggle: () => setShowJeopardyFlags((v) => !v) },
            { label: 'Calibrating Shading', state: showCalibrating, toggle: () => setShowCalibrating((v) => !v) },
          ].map((ov) => (
            <button
              key={ov.label}
              type="button"
              onClick={ov.toggle}
              className={`rounded-md px-2 py-0.5 font-semibold transition ${
                ov.state
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
              }`}
            >
              {ov.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Chart Card */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
        {loading && !data ? (
          <div className="flex h-[380px] flex-col items-center justify-center gap-2 text-slate-500">
            <Loader2 className="h-7 w-7 animate-spin text-cyan-500" />
            <span className="text-xs font-medium">Loading registered time series…</span>
          </div>
        ) : error ? (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-xs font-semibold text-red-600 dark:text-red-300">
            {error}
          </div>
        ) : selectedMetrics.length === 0 ? (
          <div className="flex h-[320px] items-center justify-center text-xs text-slate-500">
            Select at least one metric above to render the chart.
          </div>
        ) : (
          <EChart option={chartOption} className="h-[420px] w-full" />
        )}

        {/* Tap-a-Date Raw Value Readout Strip (especially helpful on mobile) */}
        {data && data.dates.length > 0 && inspectedDate && inspectedIdx != null && (
          <div className="mt-3 border-t border-slate-200/70 pt-3 dark:border-slate-800">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-slate-700 dark:text-slate-200">
                Raw Values on{' '}
                <span className="font-mono text-cyan-600 dark:text-cyan-400">{inspectedDate}</span>
              </span>
              <input
                type="range"
                min={0}
                max={data.dates.length - 1}
                value={inspectedIdx}
                onChange={(e) => setInspectedIdx(Number(e.target.value))}
                className="w-48 accent-cyan-500"
                aria-label="Inspect date slider"
              />
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
              {selectedMetrics.map((id) => {
                const def = data.series[id];
                const rawVal = def.values[inspectedIdx];
                const note = def.pointNotes?.[inspectedIdx];
                return (
                  <div
                    key={id}
                    className="rounded-xl border border-slate-200/70 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/50"
                  >
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: def.color }}
                      />
                      <span className="truncate">{def.label}</span>
                    </div>
                    <div className="mt-0.5 text-sm font-extrabold tabular-nums text-slate-900 dark:text-white">
                      {formatRawValue(rawVal, def.unit)}
                    </div>
                    {note && (
                      <div className="text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                        {note}
                      </div>
                    )}
                    {def.baseline != null && (
                      <div className="text-[10px] text-slate-400">
                        Baseline {formatRawValue(def.baseline, def.unit)}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
