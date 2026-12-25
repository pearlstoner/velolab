import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { EChartsOption } from 'echarts';
import {
  Activity,
  Check,
  CheckCircle2,
  Copy,
  Flame,
  HeartPulse,
  Loader2,
  RefreshCw,
  Scale,
  Settings2,
  Smartphone,
  Sparkles,
  Upload,
  AlertCircle,
} from 'lucide-react';
import {
  kgToLb,
  lbToKg,
  type CalorieStance,
  type ProteinHitStatus,
  type WeightFuelSummary,
  type WeightPhase,
} from '@velolab/shared';
import { api } from '../api';
import { EChart } from '../components/EChart';
import { useApp } from '../context/AppContext';

const CM_PER_INCH = 2.54;

function fmtWeight(kg: number, units: 'metric' | 'imperial', digits = 1): string {
  return units === 'imperial'
    ? `${kgToLb(kg).toFixed(digits)} lb`
    : `${kg.toFixed(digits)} kg`;
}

function fmtWaist(cm: number, units: 'metric' | 'imperial'): string {
  return units === 'imperial'
    ? `${(cm / CM_PER_INCH).toFixed(1)}"`
    : `${cm.toFixed(1)} cm`;
}

export const WeightPage: React.FC = () => {
  const { units, theme, dataVersion, refreshData } = useApp();
  const isDark = theme === 'dark';

  const [data, setData] = useState<WeightFuelSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Sync state
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);

  // 5-second Check-In state
  const [stance, setStance] = useState<CalorieStance | null>(null);
  const [proteinHit, setProteinHit] = useState<ProteinHitStatus | null>(null);
  const [kcalInput, setKcalInput] = useState('');
  const [proteinInput, setProteinInput] = useState('');
  const [weightInput, setWeightInput] = useState('');
  const [waistInput, setWaistInput] = useState('');
  const [savingCheckin, setSavingCheckin] = useState(false);
  const [checkinSavedMsg, setCheckinSavedMsg] = useState<string | null>(null);

  // Target / Checkpoint inline editor
  const [editingTargets, setEditingTargets] = useState(false);
  const [checkpointInput, setCheckpointInput] = useState('');
  const [targetInput, setTargetInput] = useState('');
  const [heightInput, setHeightInput] = useState('');
  const [savingTargets, setSavingTargets] = useState(false);

  // Live Weekly Pace Slider (in display units: lb/wk or kg/wk)
  const [draftRateDisp, setDraftRateDisp] = useState<number | null>(null);
  const [savingRate, setSavingRate] = useState(false);

  // CSV Import state
  const [importingCsv, setImportingCsv] = useState(false);
  const [csvMsg, setCsvMsg] = useState<string | null>(null);
  const [csvErr, setCsvErr] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Health Connect Webhook config state
  const [hcConfig, setHcConfig] = useState<{
    token: string;
    headerName: string;
    path: string;
    lastReceivedAt: string | null;
    lastSummary: string | null;
    lastSample: string | null;
    totalRecords: number;
  } | null>(null);
  const [copiedField, setCopiedField] = useState<'url' | 'token' | null>(null);

  const copyText = (text: string, field: 'url' | 'token') => {
    void navigator.clipboard?.writeText(text);
    setCopiedField(field);
    window.setTimeout(() => setCopiedField((prev) => (prev === field ? null : prev)), 2000);
  };

  const hydrateForm = (summary: WeightFuelSummary) => {
    const t = summary.todayEntry;
    setStance(t.calorieStance);
    setProteinHit(t.proteinHit);
    setKcalInput(t.kcalConsumed != null ? String(Math.round(t.kcalConsumed)) : '');
    setProteinInput(t.proteinG != null ? String(Math.round(t.proteinG)) : '');
    setWeightInput(
      t.weightKg != null
        ? units === 'imperial'
          ? kgToLb(t.weightKg).toFixed(1)
          : t.weightKg.toFixed(1)
        : ''
    );
    setWaistInput(
      t.waistCm != null
        ? units === 'imperial'
          ? (t.waistCm / CM_PER_INCH).toFixed(1)
          : t.waistCm.toFixed(1)
        : ''
    );
    setCheckpointInput(
      units === 'imperial'
        ? kgToLb(summary.checkpointWeightKg).toFixed(1)
        : summary.checkpointWeightKg.toFixed(1)
    );
    setTargetInput(
      units === 'imperial'
        ? kgToLb(summary.targetWeightKg).toFixed(1)
        : summary.targetWeightKg.toFixed(1)
    );
    setHeightInput(
      units === 'imperial'
        ? (summary.heightCm / CM_PER_INCH).toFixed(1)
        : summary.heightCm.toFixed(1)
    );
    const rateDisp =
      units === 'imperial'
        ? Math.round(kgToLb(summary.targetRateKgPerWeek) * 20) / 20
        : Math.round(summary.targetRateKgPerWeek * 20) / 20;
    setDraftRateDisp(rateDisp);
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .getWeightFuel()
      .then((res) => {
        if (cancelled) return;
        setData(res);
        hydrateForm(res);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load Weight & Fuel');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    api
      .getHealthConnectWebhookConfig()
      .then((cfg) => {
        if (!cancelled) setHcConfig(cfg);
      })
      .catch(() => {
        // non-fatal
      });
    return () => {
      cancelled = true;
    };
  }, [dataVersion, units]);

  const handlePhaseChange = async (phase: WeightPhase) => {
    if (!data || data.phase === phase) return;
    try {
      const res = await api.saveWeightFuelSettings({ phase });
      setData(res.summary);
      hydrateForm(res.summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update phase');
    }
  };

  const commitRateDisp = async (nextDisp: number) => {
    setDraftRateDisp(nextDisp);
    setSavingRate(true);
    setError(null);
    try {
      const rateKgPerWeek = units === 'imperial' ? lbToKg(nextDisp) : nextDisp;
      const res = await api.saveWeightFuelSettings({ targetRateKgPerWeek: rateKgPerWeek });
      setData(res.summary);
      hydrateForm(res.summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update weekly pace');
    } finally {
      setSavingRate(false);
    }
  };

  const handleSyncIntervals = async () => {
    setSyncing(true);
    setSyncMsg(null);
    setError(null);
    try {
      const res = await api.syncIntervalsActivities({ days: 30, includeWellness: true });
      const parts: string[] = [];
      if (res.wellnessSyncedCount > 0) parts.push(`${res.wellnessSyncedCount} wellness days`);
      if (res.importedCount > 0) parts.push(`${res.importedCount} new workout${res.importedCount === 1 ? '' : 's'}`);
      setSyncMsg(
        parts.length > 0
          ? `Synced ${parts.join(' and ')} from Intervals.icu.`
          : 'Up to date with Intervals.icu.'
      );
      refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Intervals.icu sync failed');
    } finally {
      setSyncing(false);
    }
  };

  const handleSaveCheckin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCheckin(true);
    setCheckinSavedMsg(null);
    setError(null);
    try {
      const parsedWeight = weightInput.trim() ? Number(weightInput) : null;
      const parsedWaist = waistInput.trim() ? Number(waistInput) : null;
      const parsedKcal = kcalInput.trim() ? Number(kcalInput) : null;
      const parsedProtein = proteinInput.trim() ? Number(proteinInput) : null;

      const weightKg =
        parsedWeight != null && Number.isFinite(parsedWeight)
          ? units === 'imperial'
            ? lbToKg(parsedWeight)
            : parsedWeight
          : undefined;
      const waistCm =
        parsedWaist != null && Number.isFinite(parsedWaist)
          ? units === 'imperial'
            ? parsedWaist * CM_PER_INCH
            : parsedWaist
          : undefined;

      const res = await api.saveWeightFuelCheckin({
        calorieStance: stance,
        proteinHit,
        kcalConsumed: parsedKcal != null && Number.isFinite(parsedKcal) ? parsedKcal : undefined,
        proteinG: parsedProtein != null && Number.isFinite(parsedProtein) ? parsedProtein : undefined,
        weightKg,
        waistCm,
      });
      setData(res.summary);
      hydrateForm(res.summary);
      setCheckinSavedMsg('Saved for today.');
      refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save check-in');
    } finally {
      setSavingCheckin(false);
    }
  };

  const addBallparkMeal = (kcal: number) => {
    const current = Number(kcalInput) || 0;
    setKcalInput(String(Math.round(current + kcal)));
  };

  const handleSaveTargets = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingTargets(true);
    setError(null);
    try {
      const cp = Number(checkpointInput);
      const tg = Number(targetInput);
      const ht = Number(heightInput);
      const res = await api.saveWeightFuelSettings({
        checkpointWeightKg: Number.isFinite(cp) && cp > 0 ? (units === 'imperial' ? lbToKg(cp) : cp) : undefined,
        targetWeightKg: Number.isFinite(tg) && tg > 0 ? (units === 'imperial' ? lbToKg(tg) : tg) : undefined,
        heightCm: Number.isFinite(ht) && ht > 0 ? (units === 'imperial' ? ht * CM_PER_INCH : ht) : undefined,
      });
      setData(res.summary);
      hydrateForm(res.summary);
      setEditingTargets(false);
      refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save targets');
    } finally {
      setSavingTargets(false);
    }
  };

  const processCsvFile = async (file: File) => {
    setImportingCsv(true);
    setCsvMsg(null);
    setCsvErr(null);
    try {
      const text = await file.text();
      const res = await api.importNutritionCsv(text);
      setData(res.summary);
      hydrateForm(res.summary);
      const label =
        res.source === 'cronometer'
          ? 'Cronometer'
          : res.source === 'macrofactor'
            ? 'MacroFactor'
            : 'CSV';
      setCsvMsg(`Imported ${res.importedCount} day${res.importedCount === 1 ? '' : 's'} from ${label}.`);
      refreshData();
    } catch (err) {
      setCsvErr(err instanceof Error ? err.message : 'Failed to import CSV');
    } finally {
      setImportingCsv(false);
    }
  };

  const chartOption = useMemo<EChartsOption>(() => {
    if (!data) return {};
    const toDisp = (kg: number | null) =>
      kg == null ? null : Number((units === 'imperial' ? kgToLb(kg) : kg).toFixed(1));

    const dates = data.series.map((p) => p.date);
    const scaleDots = data.series.map((p) => toDisp(p.weightKg));
    const trendLine = data.series.map((p) => toDisp(p.trendWeightKg));
    const bandLow = toDisp(data.maintenanceBandKg[0]) ?? 0;
    const bandHigh = toDisp(data.maintenanceBandKg[1]) ?? 0;
    const unitLabel = units === 'imperial' ? 'lb' : 'kg';

    const allVals = [
      ...scaleDots.filter((v): v is number => v !== null),
      ...trendLine.filter((v): v is number => v !== null),
      bandLow,
      bandHigh,
    ];
    const minVal = allVals.length > 0 ? Math.floor(Math.min(...allVals) - 2) : 150;
    const maxVal = allVals.length > 0 ? Math.ceil(Math.max(...allVals) + 2) : 200;

    return {
      backgroundColor: 'transparent',
      grid: { left: 48, right: 20, top: 24, bottom: 32 },
      tooltip: {
        trigger: 'axis',
        backgroundColor: isDark ? '#0f172a' : '#ffffff',
        borderColor: isDark ? '#334155' : '#e2e8f0',
        textStyle: { color: isDark ? '#f1f5f9' : '#0f172a', fontSize: 12 },
        axisPointer: {
          type: 'line',
          lineStyle: { color: isDark ? '#64748b' : '#94a3b8', type: 'dashed' },
        },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [];
          if (list.length === 0) return '';
          const idx = (list[0] as { dataIndex?: number }).dataIndex ?? 0;
          const pt = data.series[idx];
          if (!pt) return '';
          const lines = [`<div style="font-weight:700;margin-bottom:4px">${pt.date}</div>`];
          if (pt.trendWeightKg != null) {
            lines.push(`<div>7-Day Trend: <b>${fmtWeight(pt.trendWeightKg, units)}</b></div>`);
          }
          if (pt.weightKg != null) {
            lines.push(`<div>Scale Weigh-In: <b>${fmtWeight(pt.weightKg, units)}</b></div>`);
          }
          if (pt.kcalConsumed != null) {
            lines.push(
              `<div>Food Logged: <b>${Math.round(pt.kcalConsumed).toLocaleString()} kcal</b>${
                pt.proteinG != null ? ` · ${Math.round(pt.proteinG)}g protein` : ''
              }</div>`
            );
          }
          if (pt.workoutKcal > 0) {
            lines.push(`<div>Workout Burn: <b>+${pt.workoutKcal} kcal</b></div>`);
          }
          return lines.join('');
        },
      },
      xAxis: {
        type: 'category',
        data: dates,
        axisLine: { lineStyle: { color: isDark ? '#334155' : '#cbd5e1' } },
        axisLabel: {
          color: isDark ? '#94a3b8' : '#64748b',
          fontSize: 11,
          formatter: (val: string) => val.slice(5),
        },
      },
      yAxis: {
        type: 'value',
        min: minVal,
        max: maxVal,
        splitLine: { lineStyle: { color: isDark ? '#1e293b' : '#f1f5f9' } },
        axisLabel: {
          color: isDark ? '#94a3b8' : '#64748b',
          fontSize: 11,
          formatter: `{value} ${unitLabel}`,
        },
      },
      series: [
        {
          name: '7-Day Trend',
          type: 'line',
          smooth: 0.3,
          showSymbol: false,
          connectNulls: true,
          data: trendLine,
          lineStyle: { color: '#f97316', width: 3 },
          itemStyle: { color: '#f97316' },
          markArea: {
            silent: true,
            itemStyle: {
              color: isDark ? 'rgba(16, 185, 129, 0.14)' : 'rgba(16, 185, 129, 0.12)',
            },
            label: {
              show: true,
              position: 'insideTopRight',
              color: isDark ? '#34d399' : '#059669',
              fontSize: 11,
              fontWeight: 600,
              formatter: `Target Band (${bandLow}–${bandHigh} ${unitLabel})`,
            },
            data: [[{ yAxis: bandLow }, { yAxis: bandHigh }]],
          },
        },
        {
          name: 'Daily Scale',
          type: 'scatter',
          symbolSize: 6,
          data: scaleDots,
          itemStyle: {
            color: isDark ? 'rgba(148, 163, 184, 0.55)' : 'rgba(100, 116, 139, 0.45)',
          },
        },
      ],
    };
  }, [data, units, isDark]);

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-500">
        <Loader2 className="mr-2 h-5 w-5 animate-spin text-orange-500" />
        Loading weight &amp; fueling telemetry…
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300">
        {error || 'Could not load Weight & Fuel summary.'}
      </div>
    );
  }

  const m = data.metabolism;
  const activeRateDisp =
    draftRateDisp ??
    (units === 'imperial'
      ? Math.round(kgToLb(data.targetRateKgPerWeek) * 20) / 20
      : Math.round(data.targetRateKgPerWeek * 20) / 20);
  const activeRateKg = units === 'imperial' ? lbToKg(activeRateDisp) : activeRateDisp;
  const liveDailyDeltaKcal = Math.round((activeRateKg * 7716) / 7);
  const liveCalorieTargetKcal = Math.max(
    1300,
    Math.round(m.maintenanceCalorieTargetKcal + liveDailyDeltaKcal)
  );
  const rateUnit = units === 'imperial' ? 'lb/wk' : 'kg/wk';
  const rateSliderMin = units === 'imperial' ? -1.5 : -0.7;
  const rateSliderMax = units === 'imperial' ? 0.5 : 0.25;
  const rateSliderStep = units === 'imperial' ? 0.25 : 0.05;
  const ratePresets =
    units === 'imperial'
      ? [
          { val: -1.0, label: '-1.0 lb/wk' },
          { val: -0.5, label: '-0.5 lb/wk' },
          { val: 0, label: '0 Maintain' },
          { val: 0.25, label: '+0.25 lb/wk' },
        ]
      : [
          { val: -0.5, label: '-0.5 kg/wk' },
          { val: -0.25, label: '-0.25 kg/wk' },
          { val: 0, label: '0 Maintain' },
          { val: 0.15, label: '+0.15 kg/wk' },
        ];
  const activePaceLabel =
    Math.abs(activeRateDisp) < 0.02
      ? `Maintain (0 ${rateUnit})`
      : activeRateDisp < 0
        ? `Lose ${Math.abs(activeRateDisp).toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1')} ${rateUnit}`
        : `Gain +${activeRateDisp.toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1')} ${rateUnit}`;
  const isSteepCut = activeRateKg < -0.46; // steeper than ~1.0 lb/wk

  const weeklyRateDisp =
    data.weeklyRateKg != null
      ? units === 'imperial'
        ? `${data.weeklyRateKg > 0 ? '+' : ''}${kgToLb(data.weeklyRateKg).toFixed(2)} lb/wk`
        : `${data.weeklyRateKg > 0 ? '+' : ''}${data.weeklyRateKg.toFixed(2)} kg/wk`
      : 'Gathering trend';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Weight &amp; Fuel
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Smooth 7-day trend, adaptive metabolism, and target-weight protein floor — single days are weather, 2–4 week trends are climate.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Phase Switcher */}
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
            {(
              [
                { id: 'lose', label: 'Lose' },
                { id: 'maintain', label: 'Maintain' },
                { id: 'build', label: 'Build' },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => handlePhaseChange(p.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  data.phase === p.id
                    ? 'bg-orange-500 text-white shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleSyncIntervals}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 shadow-2xs transition hover:border-orange-400 hover:text-orange-600 disabled:opacity-60 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-orange-500 dark:hover:text-orange-400"
          >
            {syncing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            Sync Intervals.icu
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}
      {syncMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {syncMsg}
        </div>
      )}

      {/* Block 1: Today's Energy Budget & 5-Second Check-In */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Today's Fuel Budget + Adaptive Metabolism */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Flame className="h-4 w-4 text-orange-500" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Today&apos;s Fuel Target
              </h2>
            </div>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                m.mode === 'adaptive'
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
              }`}
            >
              <Sparkles className="h-3 w-3" />
              {m.mode === 'adaptive'
                ? 'Adaptive Metabolism Active'
                : `Calibrating (${m.loggedIntakeDays21d}/10 intake days)`}
            </span>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-xl bg-slate-50 p-4 dark:bg-slate-950/60">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Daily Calorie Target ({activePaceLabel})
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                  {liveCalorieTargetKcal.toLocaleString()}
                </span>
                <span className="text-xs font-semibold text-slate-500">kcal</span>
                {liveDailyDeltaKcal !== 0 && (
                  <span
                    className={`text-xs font-bold ${
                      liveDailyDeltaKcal < 0
                        ? 'text-orange-600 dark:text-orange-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    ({liveDailyDeltaKcal > 0 ? '+' : ''}
                    {liveDailyDeltaKcal}/day)
                  </span>
                )}
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                Maintenance today:{' '}
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  {m.maintenanceCalorieTargetKcal.toLocaleString()} kcal
                </span>
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 p-4 dark:bg-slate-950/60">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Daily Protein Floor
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-3xl font-extrabold tracking-tight text-emerald-600 dark:text-emerald-400">
                  {m.dailyProteinTargetG}
                </span>
                <span className="text-xs font-semibold text-slate-500">g / day</span>
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                Anchored to target weight ({fmtWeight(data.targetWeightKg, units, 0)}) · protects muscle while cutting
              </div>
            </div>
          </div>

          {/* Interactive Weekly Pace Slider */}
          <div className="mt-4 rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/40">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-slate-800 dark:text-slate-200">
                Target Weekly Pace
              </span>
              <span className="font-bold text-orange-600 dark:text-orange-400">
                {activePaceLabel}
                {savingRate ? ' · saving…' : ''}
              </span>
            </div>
            <input
              type="range"
              min={rateSliderMin}
              max={rateSliderMax}
              step={rateSliderStep}
              value={activeRateDisp}
              onChange={(e) => setDraftRateDisp(Number(e.target.value))}
              onMouseUp={(e) => void commitRateDisp(Number((e.target as HTMLInputElement).value))}
              onTouchEnd={(e) => void commitRateDisp(Number((e.target as HTMLInputElement).value))}
              onKeyUp={(e) => void commitRateDisp(Number((e.target as HTMLInputElement).value))}
              aria-label="Target weekly weight pace"
              className="mt-2 h-2 w-full cursor-pointer appearance-none rounded-lg bg-slate-200 accent-orange-500 dark:bg-slate-800"
            />
            <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {ratePresets.map((p) => {
                  const active = Math.abs(activeRateDisp - p.val) < 0.03;
                  return (
                    <button
                      key={p.val}
                      type="button"
                      onClick={() => void commitRateDisp(p.val)}
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold transition ${
                        active
                          ? 'border-orange-500 bg-orange-500/15 text-orange-600 dark:text-orange-400'
                          : 'border-slate-200 text-slate-600 hover:border-orange-400 hover:text-orange-600 dark:border-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
              {isSteepCut && (
                <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                  Steeper than 1 lb/wk — keep protein high &amp; watch lifts
                </span>
              )}
            </div>
          </div>

          {/* Transparent Burn Breakdown */}
          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <span className="rounded-lg border border-slate-200 px-2.5 py-1 dark:border-slate-800">
              Baseline burn: <strong>{m.nonExerciseBaselineKcal.toLocaleString()}</strong> kcal
            </span>
            <span className="text-slate-400">+</span>
            <span className="rounded-lg border border-slate-200 px-2.5 py-1 dark:border-slate-800">
              Today&apos;s workouts: <strong>+{m.todayWorkoutKcal.toLocaleString()}</strong> kcal
            </span>
            <span className="text-slate-400">=</span>
            <span className="rounded-lg bg-orange-500/10 px-2.5 py-1 font-semibold text-orange-700 dark:text-orange-300">
              Est. burn: {m.todayEstimatedBurnKcal.toLocaleString()} kcal
            </span>
          </div>

          {/* Provenance / Adaptive Basis */}
          <div className="mt-4 rounded-xl border border-slate-200/70 bg-slate-50/70 px-3.5 py-2.5 text-xs text-slate-600 dark:border-slate-800/80 dark:bg-slate-950/40 dark:text-slate-300">
            <div className="font-semibold text-slate-800 dark:text-slate-200">
              How this number is calculated
            </div>
            <p className="mt-0.5 leading-relaxed">{m.basis}</p>
            {m.predictedWeightDeltaKg != null && m.actualWeightDeltaKg != null && (
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                21-day check: Formula predicted{' '}
                <strong>
                  {m.predictedWeightDeltaKg > 0 ? '+' : ''}
                  {fmtWeight(m.predictedWeightDeltaKg, units)}
                </strong>
                ; your 7-day trend moved{' '}
                <strong>
                  {m.actualWeightDeltaKg > 0 ? '+' : ''}
                  {fmtWeight(m.actualWeightDeltaKg, units)}
                </strong>
                .
              </p>
            )}
          </div>
        </div>

        {/* Right: 5-Second Daily Check-In */}
        <form
          onSubmit={handleSaveCheckin}
          className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900 lg:col-span-5"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Today&apos;s 5-Second Check-In
            </h2>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">{data.asOfDate}</span>
          </div>

          {/* Stance & Protein Hit */}
          <div className="mt-3.5 space-y-3">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Calorie Stance
              </label>
              <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'deficit', label: 'Deficit' },
                    { id: 'maintenance', label: 'Maintain' },
                    { id: 'surplus', label: 'Surplus' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setStance(stance === opt.id ? null : opt.id)}
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                      stance === opt.id
                        ? 'border-orange-500 bg-orange-500/12 text-orange-600 dark:text-orange-400'
                        : 'border-slate-200 text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Protein Floor ({m.dailyProteinTargetG}g)
              </label>
              <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'hit', label: 'Hit' },
                    { id: 'close', label: 'Close' },
                    { id: 'low', label: 'Low' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setProteinHit(proteinHit === opt.id ? null : opt.id)}
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                      proteinHit === opt.id
                        ? 'border-emerald-500 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                        : 'border-slate-200 text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Optional Exact Numbers + Ballpark Dinner Helper */}
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Calories (kcal)
                </label>
                <input
                  type="number"
                  min={0}
                  max={10000}
                  step={10}
                  value={kcalInput}
                  onChange={(e) => setKcalInput(e.target.value)}
                  placeholder={`e.g. ${m.todayCalorieTargetKcal}`}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 outline-none focus:border-orange-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Protein (g)
                </label>
                <input
                  type="number"
                  min={0}
                  max={400}
                  step={1}
                  value={proteinInput}
                  onChange={(e) => setProteinInput(e.target.value)}
                  placeholder={`e.g. ${m.dailyProteinTargetG}`}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 outline-none focus:border-orange-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">Add home dinner:</span>
              {[
                { label: '+500 Light', kcal: 500 },
                { label: '+750 Normal', kcal: 750 },
                { label: '+1,000 Hearty', kcal: 1000 },
              ].map((b) => (
                <button
                  key={b.kcal}
                  type="button"
                  onClick={() => addBallparkMeal(b.kcal)}
                  className="rounded-md border border-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-600 hover:border-orange-400 hover:text-orange-600 dark:border-slate-700 dark:text-slate-300"
                >
                  {b.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Morning Weigh-In ({units === 'imperial' ? 'lb' : 'kg'})
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={weightInput}
                  onChange={(e) => setWeightInput(e.target.value)}
                  placeholder={fmtWeight(data.currentWeightKg, units)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 outline-none focus:border-orange-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Waist ({units === 'imperial' ? 'in' : 'cm'}, optional)
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={waistInput}
                  onChange={(e) => setWaistInput(e.target.value)}
                  placeholder={
                    data.latestWaistCm != null ? fmtWaist(data.latestWaistCm, units) : 'e.g. 34.5'
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 outline-none focus:border-orange-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                {checkinSavedMsg ?? ''}
              </span>
              <button
                type="submit"
                disabled={savingCheckin}
                className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-orange-600 disabled:opacity-60"
              >
                {savingCheckin && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Save Check-In
              </button>
            </div>
          </div>
        </form>
      </div>

      {/* Block 1B: Today's Macros, Fat Quality & Heart-Health Breakdown */}
      {(() => {
        const t = data.todayEntry;
        const hasAnyNutrition =
          t.kcalConsumed != null ||
          t.proteinG != null ||
          t.carbsG != null ||
          t.fatG != null ||
          t.fiberG != null ||
          t.saturatedFatG != null;

        const protKcal = (t.proteinG ?? 0) * 4;
        const carbKcal = (t.carbsG ?? 0) * 4;
        const fatKcal = (t.fatG ?? 0) * 9;
        const macroKcalSum = protKcal + carbKcal + fatKcal;
        const denomKcal = macroKcalSum > 0 ? macroKcalSum : t.kcalConsumed ?? 0;

        const protPct = denomKcal > 0 ? Math.round((protKcal / denomKcal) * 100) : 0;
        const carbPct = denomKcal > 0 ? Math.round((carbKcal / denomKcal) * 100) : 0;
        const fatPct = denomKcal > 0 ? Math.max(0, 100 - protPct - carbPct) : 0;

        const satKcal = (t.saturatedFatG ?? 0) * 9;
        const satPct = denomKcal > 0 && t.saturatedFatG != null ? (satKcal / denomKcal) * 100 : null;
        const unsatG = (t.monounsaturatedFatG ?? 0) + (t.polyunsaturatedFatG ?? 0);
        const unsatToSat =
          t.saturatedFatG != null && t.saturatedFatG > 0 && unsatG > 0
            ? unsatG / t.saturatedFatG
            : null;
        const fiberPct = t.fiberG != null ? Math.min(100, Math.round((t.fiberG / 35) * 100)) : 0;

        return (
          <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <HeartPulse className="h-4 w-4 text-rose-500" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Today&apos;s Macros, Fat Quality &amp; Electrolytes
                </h2>
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {t.nutritionSource === 'health_connect'
                  ? 'Synced from Cronometer via Health Connect'
                  : t.nutritionSource
                    ? `Source: ${t.nutritionSource}`
                    : 'Awaiting today’s nutrition sync'}
              </span>
            </div>

            {!hasAnyNutrition ? (
              <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                Once Cronometer syncs today&apos;s meals via Health Connect, your calorie split (carbs / protein / fat), saturated vs. mono &amp; poly fats, fiber, and electrolytes will appear here automatically.
              </p>
            ) : (
              <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-3">
                {/* Col 1: Calorie Split (Carbs / Protein / Fat) + Fiber */}
                <div className="rounded-xl bg-slate-50 p-4 dark:bg-slate-950/60">
                  <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <span>Calories by Macro</span>
                    <span className="font-bold text-slate-700 dark:text-slate-200">
                      {t.kcalConsumed != null ? `${Math.round(t.kcalConsumed).toLocaleString()} kcal` : '—'}
                    </span>
                  </div>

                  {/* Stacked bar */}
                  <div className="mt-2.5 flex h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                    {carbPct > 0 && (
                      <div
                        style={{ width: `${carbPct}%` }}
                        className="bg-sky-500"
                        title={`Carbs: ${carbPct}%`}
                      />
                    )}
                    {protPct > 0 && (
                      <div
                        style={{ width: `${protPct}%` }}
                        className="bg-emerald-500"
                        title={`Protein: ${protPct}%`}
                      />
                    )}
                    {fatPct > 0 && (
                      <div
                        style={{ width: `${fatPct}%` }}
                        className="bg-amber-500"
                        title={`Fat: ${fatPct}%`}
                      />
                    )}
                  </div>

                  <div className="mt-3 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                        <span className="h-2 w-2 rounded-full bg-sky-500" />
                        Carbs
                      </span>
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {t.carbsG != null ? `${t.carbsG.toFixed(0)}g` : '—'}{' '}
                        <span className="font-normal text-slate-500">
                          · {Math.round(carbKcal)} kcal ({carbPct}%)
                        </span>
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                        <span className="h-2 w-2 rounded-full bg-emerald-500" />
                        Protein
                      </span>
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {t.proteinG != null ? `${t.proteinG.toFixed(0)}g` : '—'}{' '}
                        <span className="font-normal text-slate-500">
                          · {Math.round(protKcal)} kcal ({protPct}%)
                        </span>
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                        <span className="h-2 w-2 rounded-full bg-amber-500" />
                        Fat
                      </span>
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {t.fatG != null ? `${t.fatG.toFixed(0)}g` : '—'}{' '}
                        <span className="font-normal text-slate-500">
                          · {Math.round(fatKcal)} kcal ({fatPct}%)
                        </span>
                      </span>
                    </div>
                  </div>

                  {/* Fiber */}
                  <div className="mt-3.5 border-t border-slate-200/70 pt-3 dark:border-slate-800">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        Dietary Fiber
                      </span>
                      <span className="font-bold text-emerald-600 dark:text-emerald-400">
                        {t.fiberG != null ? `${t.fiberG.toFixed(1)} g` : '—'}{' '}
                        <span className="font-normal text-slate-500">/ 35 g target</span>
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                      <div
                        style={{ width: `${fiberPct}%` }}
                        className="h-full rounded-full bg-emerald-500 transition-all"
                      />
                    </div>
                  </div>
                </div>

                {/* Col 2: Fat Quality & Lipids (Heart Health) */}
                <div className="rounded-xl bg-slate-50 p-4 dark:bg-slate-950/60">
                  <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <span>Fat Quality &amp; Lipids</span>
                    {satPct != null && (
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          satPct < 6
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : satPct <= 10
                              ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                              : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        Sat Fat {satPct.toFixed(1)}% kcal
                      </span>
                    )}
                  </div>

                  <div className="mt-3 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-300">
                        Saturated Fat <span className="text-[11px] text-slate-400">(goal &lt;6% kcal)</span>
                      </span>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {t.saturatedFatG != null ? `${t.saturatedFatG.toFixed(1)} g` : '—'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-300">Monounsaturated (MUFA)</span>
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                        {t.monounsaturatedFatG != null ? `${t.monounsaturatedFatG.toFixed(1)} g` : '—'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-300">Polyunsaturated (PUFA)</span>
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                        {t.polyunsaturatedFatG != null ? `${t.polyunsaturatedFatG.toFixed(1)} g` : '—'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-300">Trans Fat</span>
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {t.transFatG != null ? `${t.transFatG.toFixed(1)} g` : '0.0 g'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-300">Dietary Cholesterol</span>
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {t.cholesterolMg != null ? `${Math.round(t.cholesterolMg)} mg` : '—'}
                      </span>
                    </div>
                  </div>

                  {unsatToSat != null && (
                    <div className="mt-3 border-t border-slate-200/70 pt-2.5 text-[11px] text-slate-600 dark:border-slate-800 dark:text-slate-400">
                      Unsaturated : Saturated ratio:{' '}
                      <strong
                        className={
                          unsatToSat >= 2
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }
                      >
                        {unsatToSat.toFixed(1)} : 1
                      </strong>{' '}
                      <span className="text-slate-400">(target ≥ 2:1)</span>
                    </div>
                  )}
                </div>

                {/* Col 3: Electrolytes (BP & Cycling HR) */}
                <div className="rounded-xl bg-slate-50 p-4 dark:bg-slate-950/60">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Electrolytes (BP &amp; Ride HR)
                  </div>

                  <div className="mt-3 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-300">Sodium</span>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {t.sodiumMg != null ? `${Math.round(t.sodiumMg).toLocaleString()} mg` : '—'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-300">Potassium</span>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {t.potassiumMg != null ? `${Math.round(t.potassiumMg).toLocaleString()} mg` : '—'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-300">Magnesium</span>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {t.magnesiumMg != null ? `${Math.round(t.magnesiumMg).toLocaleString()} mg` : '—'}
                      </span>
                    </div>
                  </div>

                  {t.sodiumMg != null && t.sodiumMg > 0 && t.potassiumMg != null && t.potassiumMg > 0 && (
                    <div className="mt-3.5 border-t border-slate-200/70 pt-2.5 text-[11px] text-slate-600 dark:border-slate-800 dark:text-slate-400">
                      Potassium : Sodium ratio:{' '}
                      <strong
                        className={
                          t.potassiumMg / t.sodiumMg >= 1.5
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }
                      >
                        {(t.potassiumMg / t.sodiumMg).toFixed(1)} : 1
                      </strong>{' '}
                      <span className="text-slate-400">(higher K:Na supports BP)</span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Supportive Solutions Strip (actionable, pescatarian / heart-healthy swaps whenever a ratio is off) */}
            {hasAnyNutrition &&
              (() => {
                const loggedEnoughForDay = (t.kcalConsumed ?? 0) >= 900;
                const tips: Array<{ label: string; suggestion: string }> = [];

                if ((satPct != null && satPct >= 6) || (unsatToSat != null && unsatToSat < 2)) {
                  tips.push({
                    label: 'Fat balance',
                    suggestion:
                      'Shift tomorrow toward unsaturated fats: trade cheese/processed snacks for extra-virgin olive oil, walnuts, avocado, ground flax/chia, or fatty fish (sardines, salmon, mackerel) to bring saturated fat under 6% and lift your Unsat:Sat ratio above 2:1.',
                  });
                }

                const kNaRatio =
                  t.sodiumMg != null && t.sodiumMg > 0 && t.potassiumMg != null && t.potassiumMg > 0
                    ? t.potassiumMg / t.sodiumMg
                    : null;
                if ((kNaRatio != null && kNaRatio < 1.5) || (t.sodiumMg != null && t.sodiumMg > 2500)) {
                  tips.push({
                    label: 'Potassium : Sodium',
                    suggestion:
                      'Counterbalance today’s sodium with potassium-rich foods — avocado, spinach, lentils/beans, sweet potato, banana, or low-sodium tomato juice — plus extra water so blood pressure and tomorrow’s ride HR stay steady.',
                  });
                }

                if (loggedEnoughForDay && t.magnesiumMg != null && t.magnesiumMg < 320) {
                  tips.push({
                    label: 'Magnesium',
                    suggestion:
                      `Currently ${Math.round(t.magnesiumMg)} mg (target ~400 mg). An ounce of pumpkin seeds (~150 mg), a handful of almonds, black beans, edamame, or a magnesium glycinate cap before bed supports overnight HRV and muscle recovery.`,
                  });
                }

                if (loggedEnoughForDay && t.fiberG != null && t.fiberG < 28) {
                  tips.push({
                    label: 'Soluble fiber',
                    suggestion:
                      `At ${t.fiberG.toFixed(0)} g so far (goal 35 g). Oats, lentils, chia/flax, or an apple with skin add soluble fiber that binds bile acids and helps keep LDL-C low.`,
                  });
                }

                if (tips.length === 0) {
                  return (
                    <div className="mt-4 rounded-xl border border-emerald-200/70 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300">
                      <strong>Heart-healthy balance looks great today</strong> — saturated fat, fiber, and electrolyte ratios are right where they support low LDL-C and steady ride HR.
                    </div>
                  );
                }

                return (
                  <div className="mt-4 rounded-xl border border-slate-200/80 bg-slate-50/80 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/50">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                      How to bring today&apos;s ratios into balance
                    </div>
                    <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      {tips.map((tip) => (
                        <li key={tip.label}>
                          <strong className="text-slate-900 dark:text-white">{tip.label}:</strong>{' '}
                          {tip.suggestion}
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })()}
          </div>
        );
      })()}

      {/* Block 2: Anti-Yo-Yo Weight Trend Chart */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Scale className="h-4 w-4 text-orange-500" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Weight Trend &amp; Maintenance Band
              </h2>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
              <span>
                7-day trend:{' '}
                <strong className="text-slate-900 dark:text-white">
                  {fmtWeight(data.trendWeightKg, units)}
                </strong>
              </span>
              <span>
                Rate: <strong className="text-slate-900 dark:text-white">{weeklyRateDisp}</strong>
              </span>
              <span>
                Checkpoint:{' '}
                <strong className="text-emerald-600 dark:text-emerald-400">
                  {fmtWeight(data.checkpointWeightKg, units, 0)}
                </strong>
              </span>
              <span>
                Goal:{' '}
                <strong className="text-slate-900 dark:text-white">
                  {fmtWeight(data.targetWeightKg, units, 0)}
                </strong>
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setEditingTargets((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 transition hover:border-slate-300 dark:border-slate-700 dark:text-slate-300"
          >
            <Settings2 className="h-3.5 w-3.5" />
            {editingTargets ? 'Close Targets' : 'Edit Targets'}
          </button>
        </div>

        {editingTargets && (
          <form
            onSubmit={handleSaveTargets}
            className="mt-4 flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60"
          >
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Next Checkpoint ({units === 'imperial' ? 'lb' : 'kg'})
              </label>
              <input
                type="number"
                step="0.5"
                value={checkpointInput}
                onChange={(e) => setCheckpointInput(e.target.value)}
                className="mt-1 w-28 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Goal Weight ({units === 'imperial' ? 'lb' : 'kg'})
              </label>
              <input
                type="number"
                step="0.5"
                value={targetInput}
                onChange={(e) => setTargetInput(e.target.value)}
                className="mt-1 w-28 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Height ({units === 'imperial' ? 'in' : 'cm'})
              </label>
              <input
                type="number"
                step="0.5"
                value={heightInput}
                onChange={(e) => setHeightInput(e.target.value)}
                className="mt-1 w-24 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
            <button
              type="submit"
              disabled={savingTargets}
              className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-white dark:text-slate-900"
            >
              {savingTargets ? 'Saving…' : 'Apply'}
            </button>
          </form>
        )}

        <div className="mt-3">
          <EChart option={chartOption} className="h-[320px] w-full" />
        </div>
      </div>

      {/* Block 3: 4-Signal Ideal Weight Check + Cronometer / MacroFactor CSV Drop */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: 4-Signal Ideal Weight Check */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-orange-500" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Ideal Weight Check (4 Signals)
            </h2>
          </div>

          <div className="mt-3 rounded-xl bg-slate-50 px-4 py-3 dark:bg-slate-950/60">
            <div className="text-sm font-bold text-slate-900 dark:text-white">
              {data.coachingHeadline}
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {data.coachingDetail}
            </p>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {[
              {
                title: `Waist (< ${fmtWaist(data.waistTargetCm, units)})`,
                ok: data.fourSignals.waistOk,
                label: data.fourSignals.waistLabel,
              },
              {
                title: 'Compound Lifts',
                ok: data.fourSignals.liftsOk,
                label: data.fourSignals.liftsLabel,
              },
              {
                title: 'W/kg & VO2',
                ok: data.fourSignals.powerOk,
                label: data.fourSignals.powerLabel,
              },
              {
                title: 'Energy & Feel',
                ok: data.fourSignals.feelOk,
                label: data.fourSignals.feelLabel,
              },
            ].map((sig) => (
              <div
                key={sig.title}
                className="rounded-xl border border-slate-200/80 p-3 dark:border-slate-800"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    {sig.title}
                  </span>
                  <span
                    className={`h-2.5 w-2.5 rounded-full ${
                      sig.ok === true
                        ? 'bg-emerald-500'
                        : sig.ok === false
                          ? 'bg-amber-500'
                          : 'bg-slate-300 dark:bg-slate-600'
                    }`}
                  />
                </div>
                <div className="mt-1 text-xs text-slate-600 dark:text-slate-400">{sig.label}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Right: Pixel HC Webhook Auto-Sync + CSV Fallback */}
        <div className="space-y-4 lg:col-span-5">
          {/* Pixel Auto-Sync (HC Webhook) */}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Smartphone className="h-4 w-4 text-orange-500" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Pixel Auto-Sync (HC Webhook)
                </h2>
              </div>
              {hcConfig?.lastReceivedAt ? (
                <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                  Connected
                </span>
              ) : (
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                  Ready
                </span>
              )}
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Cronometer → Health Connect → <strong>HC Webhook</strong> pushes daily calories, protein, carbs, fat, fiber, and electrolytes automatically.
            </p>

            {hcConfig && (
              <div className="mt-3 space-y-2 text-xs">
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Webhook URL
                  </div>
                  <div className="mt-1 flex items-center gap-1.5">
                    <code className="flex-1 truncate rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200">
                      {`${window.location.origin}${hcConfig.path}`}
                    </code>
                    <button
                      type="button"
                      onClick={() => copyText(`${window.location.origin}${hcConfig.path}`, 'url')}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:border-orange-400 hover:text-orange-600 dark:border-slate-700 dark:text-slate-300"
                    >
                      {copiedField === 'url' ? (
                        <Check className="h-3.5 w-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedField === 'url' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>

                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Custom Header: <code>{hcConfig.headerName}</code>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5">
                    <code className="flex-1 truncate rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200">
                      {hcConfig.token}
                    </code>
                    <button
                      type="button"
                      onClick={() => copyText(hcConfig.token, 'token')}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:border-orange-400 hover:text-orange-600 dark:border-slate-700 dark:text-slate-300"
                    >
                      {copiedField === 'token' ? (
                        <Check className="h-3.5 w-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedField === 'token' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>

                {hcConfig.lastReceivedAt && (
                  <div className="pt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Last sync: <strong>{hcConfig.lastSummary}</strong> ({hcConfig.lastReceivedAt.slice(0, 16).replace('T', ' ')} UTC)
                  </div>
                )}
                {hcConfig.lastSample && (
                  <details className="pt-1">
                    <summary className="cursor-pointer text-[11px] font-semibold text-slate-500 hover:text-orange-500 dark:text-slate-400">
                      Inspect last webhook payload
                    </summary>
                    <pre className="mt-1.5 max-h-48 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-2 text-[10px] leading-snug text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                      {hcConfig.lastSample}
                    </pre>
                  </details>
                )}
              </div>
            )}
          </div>

          {/* Cronometer / MacroFactor CSV Fallback */}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2">
              <Upload className="h-4 w-4 text-orange-500" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Import Food Log CSV (Optional)
              </h2>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Backfill history anytime by dropping a <strong>Cronometer</strong> (<code>dailysummary.csv</code>) or{' '}
              <strong>MacroFactor</strong> CSV export.
            </p>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                const file = e.dataTransfer.files?.[0];
                if (file) void processCsvFile(file);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`mt-3 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-5 text-center transition ${
                dragActive
                  ? 'border-orange-500 bg-orange-500/5'
                  : 'border-slate-300 hover:border-orange-400 dark:border-slate-700 dark:hover:border-orange-500'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void processCsvFile(file);
                  e.target.value = '';
                }}
              />
              {importingCsv ? (
                <Loader2 className="h-5 w-5 animate-spin text-orange-500" />
              ) : (
                <Upload className="h-5 w-5 text-slate-400" />
              )}
              <div className="mt-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                {importingCsv ? 'Importing nutrition history…' : 'Drop CSV here or click to choose'}
              </div>
            </div>

            {csvMsg && (
              <div className="mt-2.5 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                {csvMsg}
              </div>
            )}
            {csvErr && (
              <div className="mt-2.5 rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
                {csvErr}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
