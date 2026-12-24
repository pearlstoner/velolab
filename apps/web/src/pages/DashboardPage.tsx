import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { EChartsOption } from 'echarts';
import {
  AlertTriangle,
  Award,
  Check,
  ChevronRight,
  Database,
  FileUp,
  Flame,
  LineChart,
  Loader2,
  Mountain,
  Search,
  Sparkles,
  Timer,
  Trash2,
  TrendingUp,
  Wind,
  Zap,
} from 'lucide-react';
import {
  DEFAULT_POWER_ZONES,
  WORKOUT_TYPES,
  ageFromBirthYear,
  estimateVo2Max,
  estimateWorkoutCalories,
  evaluateVo2Max,
  formatDistance,
  formatDuration,
  formatElevation,
  formatKj,
  formatPercent,
  formatWatts,
  type ChartMetricId,
  type PersonalRecord,
  type WorkoutSummary,
  type WorkoutType,
} from '@velolab/shared';
import { api, type HealthResponse, type OverviewResponse } from '../api';
import { AgeGroupBellCurves } from '../components/AgeGroupBellCurves';
import { ChartInfoButton } from '../components/ChartInfoButton';
import {
  ChartSeriesToggleBar,
  type ChartSeriesToggleItem,
} from '../components/ChartSeriesToggleBar';
import { CoachingInsightsPanel } from '../components/CoachingInsightsPanel';
import { EChart } from '../components/EChart';
import { FitnessChart } from '../components/FitnessChart';
import { GoalsPanel } from '../components/GoalsPanel';
import { MetricCard } from '../components/MetricCard';
import { NextWorkoutPanel } from '../components/NextWorkoutPanel';
import { ResourcesPanel } from '../components/ResourcesPanel';
import { ZoneTimeBarChart } from '../components/ZoneTimeBarChart';
import { useApp } from '../context/AppContext';

const WORKOUT_TYPE_LABELS: Record<WorkoutType, string> = {
  endurance: 'Endurance',
  tempo: 'Tempo',
  sweet_spot: 'Sweet Spot',
  threshold: 'Threshold',
  vo2max: 'VO2 Max',
  race: 'Race',
  recovery: 'Recovery',
  climbing: 'Climbing',
  strength: 'Strength',
  hike: 'Hike',
  other: 'Other',
};

const WORKOUT_TYPE_COLORS: Record<WorkoutType, string> = {
  endurance: '#3b82f6',
  tempo: '#10b981',
  sweet_spot: '#eab308',
  threshold: '#f59e0b',
  vo2max: '#f97316',
  race: '#ef4444',
  recovery: '#64748b',
  climbing: '#a855f7',
  strength: '#ec4899',
  hike: '#16a34a',
  other: '#94a3b8',
};

function getFormBadge(
  tsb: number | null,
  isCalibrating = false,
  pmcConfidence?: number
): { text: string; color: string } | undefined {
  if (tsb == null) return undefined;
  if (isCalibrating) {
    const pct = pmcConfidence != null ? Math.round(pmcConfidence * 100) : null;
    return {
      text: pct != null ? `Calibrating (${pct}%)` : 'Calibrating',
      color: '#64748b',
    };
  }
  if (tsb < -30) return { text: 'High Risk', color: '#ef4444' };
  if (tsb < -10) return { text: 'Optimal Build', color: '#10b981' };
  if (tsb < 5) return { text: 'Grey Zone', color: '#94a3b8' };
  if (tsb <= 25) return { text: 'Fresh / Race', color: '#3b82f6' };
  return { text: 'Transition', color: '#f59e0b' };
}

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

const DEFAULT_PMC_VIS: Record<string, boolean> = {
  tss: true,
  ctl: true,
  atl: true,
  tsb: true,
  hrv: false,
  sleep: false,
};

const DEFAULT_MMP_VIS: Record<string, boolean> = {
  period: true,
  allTime: true,
  monod: true,
};

const DEFAULT_WEEKLY_VIS: Record<string, boolean> = {
  zones: true,
  ef: true,
};

const DEFAULT_DECOUPLING_VIS: Record<string, boolean> = {
  drift: true,
  target5: true,
  eftp: true,
};

const DEFAULT_VO2_VIS: Record<string, boolean> = {
  peak42: true,
  perRide: true,
  bands: true,
};

const DEFAULT_WELLNESS_VIS: Record<string, boolean> = {
  sleep: true,
  hrv: true,
  hrvBand: true,
  rhr: false,
  tss: false,
  tsb: false,
};

const PMC_TOGGLE_ITEMS: ChartSeriesToggleItem[] = [
  { key: 'ctl', label: 'Fitness (CTL)', color: '#38bdf8' },
  { key: 'atl', label: 'Fatigue (ATL)', color: '#f43f5e' },
  { key: 'tsb', label: 'Form (TSB)', color: '#10b981', variant: 'dashed' },
  { key: 'tss', label: 'Daily TSS', color: '#94a3b8' },
  { key: 'hrv', label: 'Overnight HRV (ms)', color: '#a855f7', variant: 'dashed' },
  { key: 'sleep', label: 'Sleep (hrs)', color: '#6366f1', variant: 'dashed' },
];

const WEEKLY_TOGGLE_ITEMS: ChartSeriesToggleItem[] = [
  { key: 'zones', label: 'Power Zones (Z1–Z7)', color: '#3b82f6' },
  { key: 'ef', label: 'Efficiency Factor (EF)', color: '#22d3ee' },
];

const DECOUPLING_TOGGLE_ITEMS: ChartSeriesToggleItem[] = [
  { key: 'drift', label: 'Aerobic Drift %', color: '#10b981' },
  { key: 'target5', label: '5% Target', color: '#10b981', variant: 'dashed' },
  { key: 'eftp', label: 'Ride eFTP (W)', color: '#f97316' },
];

const VO2_TOGGLE_ITEMS: ChartSeriesToggleItem[] = [
  { key: 'peak42', label: '42d Peak VO2', color: '#a855f7' },
  { key: 'perRide', label: 'Per-Ride Est.', color: '#38bdf8' },
  { key: 'bands', label: 'Age-Group Tiers', color: '#10b981', variant: 'dashed' },
];

const WELLNESS_TOGGLE_ITEMS: ChartSeriesToggleItem[] = [
  { key: 'sleep', label: 'Sleep (hrs)', color: '#6366f1' },
  { key: 'hrv', label: 'Overnight HRV', color: '#10b981' },
  { key: 'hrvBand', label: '30d HRV Band', color: '#10b981', variant: 'band' },
  { key: 'rhr', label: 'Overnight RHR', color: '#f43f5e', variant: 'dashed' },
  { key: 'tss', label: 'Daily TSS', color: '#f97316' },
  { key: 'tsb', label: 'Form (TSB)', color: '#06b6d4', variant: 'dashed' },
];

function isVisCustomized(curr: Record<string, boolean>, def: Record<string, boolean>): boolean {
  return Object.keys(def).some((k) => Boolean(curr[k]) !== Boolean(def[k]));
}

const CHART_SELECT_STORAGE_KEY = 'velolab_chart_selected_metrics';
const DEFAULT_CHART_SELECTION: ChartMetricId[] = ['load7d', 'hrv', 'sleep'];

export const DashboardPage: React.FC<{
  trendsOnly?: boolean;
  section?: 'all' | 'load' | 'power';
}> = ({ trendsOnly = false, section = 'all' }) => {
  const showLoadSection = section === 'all' || section === 'load';
  const showPowerSection = section === 'all' || section === 'power';
  const [syncingWellnessTrend, setSyncingWellnessTrend] = useState(false);
  const navigate = useNavigate();
  const { dateRange, units, theme, dataVersion, refreshData, setImportModalOpen } = useApp();

  // Multi-select state for Custom Metric Chart (persisted; default 7d Load + HRV + Sleep)
  const [selectedChartMetrics, setSelectedChartMetrics] = useState<ChartMetricId[]>(() => {
    try {
      const raw = window.localStorage.getItem(CHART_SELECT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed as ChartMetricId[];
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_CHART_SELECTION;
  });

  const toggleChartMetric = (id: ChartMetricId) => {
    setSelectedChartMetrics((prev) => {
      const next = prev.includes(id) ? prev.filter((m) => m !== id) : [...prev, id];
      try {
        window.localStorage.setItem(CHART_SELECT_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const openCustomChart = () => {
    if (selectedChartMetrics.length === 0) return;
    let savedRange = '28';
    try {
      savedRange = window.localStorage.getItem('velolab_chart_range') || '28';
    } catch {
      // ignore
    }
    navigate(
      `/chart?metrics=${encodeURIComponent(selectedChartMetrics.join(','))}&range=${encodeURIComponent(savedRange)}&mode=normalized`
    );
  };

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [workouts, setWorkouts] = useState<WorkoutSummary[]>([]);
  const [prsByWorkoutId, setPrsByWorkoutId] = useState<Record<number, PersonalRecord[]>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Demo actions
  const [demoBusy, setDemoBusy] = useState(false);
  const [calibratingFtp, setCalibratingFtp] = useState(false);

  // One-time dismissible Typical Weekly TSS prior prompt (nags once, persisted in localStorage)
  const [typicalTssPromptDismissed, setTypicalTssPromptDismissed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('velolab_typical_tss_prompt_dismissed') === '1';
    } catch {
      return false;
    }
  });
  const [typicalTssInput, setTypicalTssInput] = useState('300');
  const [savingTypicalTss, setSavingTypicalTss] = useState(false);

  const dismissTypicalTssPrompt = () => {
    setTypicalTssPromptDismissed(true);
    try {
      window.localStorage.setItem('velolab_typical_tss_prompt_dismissed', '1');
    } catch {
      // ignore storage errors
    }
  };

  // Feed filters
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [workoutType, setWorkoutType] = useState<WorkoutType | ''>('');

  // MMP unit mode
  const [mmpMode, setMmpMode] = useState<'watts' | 'wkg'>('watts');

  // Optional chart element visibility toggles (for decluttering & comparison views)
  const [pmcVis, setPmcVis] = useState<Record<string, boolean>>(DEFAULT_PMC_VIS);
  const [mmpVis, setMmpVis] = useState<Record<string, boolean>>(DEFAULT_MMP_VIS);
  const [weeklyVis, setWeeklyVis] = useState<Record<string, boolean>>(DEFAULT_WEEKLY_VIS);
  const [decouplingVis, setDecouplingVis] = useState<Record<string, boolean>>(DEFAULT_DECOUPLING_VIS);
  const [vo2Vis, setVo2Vis] = useState<Record<string, boolean>>(DEFAULT_VO2_VIS);
  const [wellnessVis, setWellnessVis] = useState<Record<string, boolean>>(DEFAULT_WELLNESS_VIS);

  const toggleVis = (
    setter: React.Dispatch<React.SetStateAction<Record<string, boolean>>>,
    key: string
  ) => {
    setter((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 200);
    return () => clearTimeout(t);
  }, [search]);

  // Load health + overview
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    Promise.all([
      api.health(),
      api.getOverview({
        startDate: dateRange.startDate || undefined,
        endDate: dateRange.endDate || undefined,
      }),
    ])
      .then(([h, ov]) => {
        if (cancelled) return;
        setHealth(h);
        setOverview(ov);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Failed to load dashboard data');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [dateRange.startDate, dateRange.endDate, dataVersion]);

  // Load filtered workout feed
  useEffect(() => {
    let cancelled = false;
    api
      .listWorkouts({
        startDate: dateRange.startDate || undefined,
        endDate: dateRange.endDate || undefined,
        workoutType,
        search: debouncedSearch || undefined,
      })
      .then((res) => {
        if (cancelled) return;
        setWorkouts(res.workouts);
        setPrsByWorkoutId(res.prsByWorkoutId);
      })
      .catch(() => {
        // Handled by main error state if server is down
      });

    return () => {
      cancelled = true;
    };
  }, [dateRange.startDate, dateRange.endDate, workoutType, debouncedSearch, dataVersion]);

  const handleSeedDemo = async () => {
    setDemoBusy(true);
    try {
      await api.seedDemo();
      refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to seed demo season');
    } finally {
      setDemoBusy(false);
    }
  };

  const handleClearDemo = async () => {
    setDemoBusy(true);
    try {
      await api.clearDemo();
      refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clear demo data');
    } finally {
      setDemoBusy(false);
    }
  };

  const handleApplyImpliedFtp = async () => {
    setCalibratingFtp(true);
    try {
      await api.applyImpliedProfile({ applyHr: false });
      refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply implied eFTP');
    } finally {
      setCalibratingFtp(false);
    }
  };

  const handleDeleteWorkout = async (e: React.MouseEvent, id: number, title: string) => {
    e.preventDefault();
    e.stopPropagation();
    if (!window.confirm(`Delete "${title}"? This cannot be undone.`)) return;
    try {
      await api.deleteWorkout(id);
      refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete workout');
    }
  };

  const isDark = theme === 'dark';
  const textColor = isDark ? '#94a3b8' : '#475569';
  const splitLineColor = isDark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.08)';
  const tooltipBg = isDark ? '#0f172a' : '#ffffff';
  const tooltipBorder = isDark ? '#334155' : '#e2e8f0';
  const tooltipText = isDark ? '#f8fafc' : '#0f172a';

  // PMC ECharts Option (with optional Overnight HRV / Sleep wellness overlay & calibrating shading)
  const pmcOption = useMemo<EChartsOption>(() => {
    const pts = overview?.pmc ?? [];
    const wellnessByDate = new Map(
      (overview?.wellness?.entries ?? []).map((w) => [w.date, w])
    );
    const showLines = Boolean(pmcVis.ctl || pmcVis.atl || pmcVis.tsb);
    const showTss = Boolean(pmcVis.tss);
    const showHrv = Boolean(pmcVis.hrv);
    const showSleep = Boolean(pmcVis.sleep);
    const showWellnessRight = showHrv || showSleep;
    const series: NonNullable<EChartsOption['series']> = [];

    // Identify calibrating span for subtle translucent shading
    const firstCalIdx = pts.findIndex((p) => p.isCalibrating);
    let lastCalIdx = -1;
    for (let i = pts.length - 1; i >= 0; i--) {
      if (pts[i].isCalibrating) {
        lastCalIdx = i;
        break;
      }
    }
    const calMarkArea =
      firstCalIdx >= 0 && lastCalIdx >= firstCalIdx
        ? {
            silent: true,
            itemStyle: {
              color: isDark ? 'rgba(148,163,184,0.07)' : 'rgba(148,163,184,0.10)',
            },
            label: {
              show: true,
              position: 'insideTopLeft' as const,
              color: textColor,
              fontSize: 10,
              formatter: 'Calibrating (<60% real weight)',
            },
            data: [[{ xAxis: pts[firstCalIdx].date }, { xAxis: pts[lastCalIdx].date }]] as [
              [{ xAxis: string }, { xAxis: string }],
            ],
          }
        : undefined;

    if (showTss) {
      series.push({
        name: 'Daily TSS',
        type: 'bar',
        yAxisIndex: 1,
        barMaxWidth: 10,
        itemStyle: {
          color: isDark ? 'rgba(148,163,184,0.22)' : 'rgba(100,116,139,0.2)',
          borderRadius: [3, 3, 0, 0],
        },
        data: pts.map((p) => Math.round(p.tss)),
      });
    }
    if (pmcVis.ctl) {
      series.push({
        name: 'Fitness (CTL)',
        type: 'line',
        smooth: true,
        showSymbol: false,
        itemStyle: { color: '#38bdf8' },
        lineStyle: { width: 2.5, color: '#38bdf8' },
        areaStyle: {
          color: {
            type: 'linear',
            x: 0,
            y: 0,
            x2: 0,
            y2: 1,
            colorStops: [
              { offset: 0, color: 'rgba(56,189,248,0.25)' },
              { offset: 1, color: 'rgba(56,189,248,0.01)' },
            ],
          },
        },
        markArea: calMarkArea,
        data: pts.map((p) => Number(p.ctl.toFixed(1))),
      });
    }
    if (pmcVis.atl) {
      series.push({
        name: 'Fatigue (ATL)',
        type: 'line',
        smooth: true,
        showSymbol: false,
        itemStyle: { color: '#f43f5e' },
        lineStyle: { width: 2, color: '#f43f5e' },
        data: pts.map((p) => Number(p.atl.toFixed(1))),
      });
    }
    if (pmcVis.tsb) {
      series.push({
        name: 'Form (TSB)',
        type: 'line',
        smooth: true,
        showSymbol: false,
        itemStyle: { color: '#10b981' },
        lineStyle: { width: 2, type: 'dashed', color: '#10b981' },
        data: pts.map((p) => Number(p.tsb.toFixed(1))),
      });
    }
    if (showHrv) {
      series.push({
        name: 'Overnight HRV (ms)',
        type: 'line',
        yAxisIndex: 2,
        smooth: true,
        connectNulls: true,
        symbolSize: 4,
        itemStyle: { color: '#a855f7' },
        lineStyle: { width: 1.75, type: 'dashed', color: '#a855f7' },
        data: pts.map((p) => {
          const w = wellnessByDate.get(p.date);
          return w?.hrv != null ? Math.round(w.hrv) : null;
        }),
      });
    }
    if (showSleep) {
      series.push({
        name: 'Sleep (hrs)',
        type: 'line',
        yAxisIndex: 2,
        smooth: true,
        connectNulls: true,
        symbolSize: 4,
        itemStyle: { color: '#6366f1' },
        lineStyle: { width: 1.75, type: 'dotted', color: '#6366f1' },
        data: pts.map((p) => {
          const w = wellnessByDate.get(p.date);
          return w?.sleepSecs != null && w.sleepSecs > 0
            ? Number((w.sleepSecs / 3600).toFixed(1))
            : null;
        }),
      });
    }

    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        backgroundColor: tooltipBg,
        borderColor: tooltipBorder,
        textStyle: { color: tooltipText, fontSize: 12 },
      },
      grid: {
        left: showLines ? 46 : 16,
        right: showTss || showWellnessRight ? 52 : 16,
        top: 24,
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
          fillerColor: 'rgba(249,115,22,0.2)',
          handleStyle: { color: '#f97316' },
          textStyle: { color: textColor, fontSize: 10 },
        },
      ],
      xAxis: {
        type: 'category',
        data: pts.map((p) => p.date),
        axisLine: { lineStyle: { color: splitLineColor } },
        axisLabel: { color: textColor, fontSize: 11 },
      },
      yAxis: [
        {
          type: 'value',
          show: showLines,
          name: 'CTL / ATL / TSB',
          nameTextStyle: { color: textColor, fontSize: 10 },
          splitLine: { lineStyle: { color: splitLineColor } },
          axisLabel: { color: textColor, fontSize: 11 },
        },
        {
          type: 'value',
          show: showTss && !showWellnessRight,
          name: 'Daily TSS',
          nameTextStyle: { color: textColor, fontSize: 10 },
          splitLine: { show: !showLines, lineStyle: { color: splitLineColor } },
          axisLabel: { color: textColor, fontSize: 11 },
        },
        {
          type: 'value',
          show: showWellnessRight,
          position: 'right',
          name: showHrv && showSleep ? 'HRV / Sleep' : showHrv ? 'HRV (ms)' : 'Sleep (hrs)',
          nameTextStyle: { color: textColor, fontSize: 10 },
          splitLine: { show: false },
          axisLabel: { color: textColor, fontSize: 11 },
        },
      ],
      series,
    };
  }, [overview?.pmc, overview?.wellness?.entries, pmcVis, isDark, textColor, splitLineColor, tooltipBg, tooltipBorder, tooltipText]);

  // MMP Power Curve ECharts Option (with Monod-Scherrer CP + W'/t overlay)
  const mmpOption = useMemo<EChartsOption>(() => {
    const periodMmp = overview?.period.mmp ?? [];
    const allTimeMmp = overview?.allTimeMmp ?? [];
    const basePoints = allTimeMmp.length >= periodMmp.length ? allTimeMmp : periodMmp;
    const labels = basePoints.map((p) => p.label);
    const periodMap = new Map(periodMmp.map((p) => [p.label, p]));
    const allTimeMap = new Map(allTimeMmp.map((p) => [p.label, p]));
    const cpModel = overview?.cpModel ?? null;
    const weightKg = overview?.currentProfile.weightKg ?? 75;

    const val = (pt?: { watts: number; wPerKg: number | null }) => {
      if (!pt) return null;
      return mmpMode === 'wkg' ? (pt.wPerKg != null ? Number(pt.wPerKg.toFixed(2)) : null) : Math.round(pt.watts);
    };

    const monodData = cpModel
      ? basePoints.map((p) => {
          if (p.durationSec < 60) return null;
          const predictedW = cpModel.cpWatts + cpModel.wPrimeJoules / p.durationSec;
          return mmpMode === 'wkg' && weightKg > 0
            ? Number((predictedW / weightKg).toFixed(2))
            : Math.round(predictedW);
        })
      : [];

    const series: NonNullable<EChartsOption['series']> = [];

    if (mmpVis.period) {
      series.push({
        name: 'Selected Period',
        type: 'line',
        smooth: 0.25,
        symbolSize: 7,
        itemStyle: { color: '#f97316' },
        lineStyle: { width: 3, color: '#f97316' },
        areaStyle: {
          color: {
            type: 'linear',
            x: 0,
            y: 0,
            x2: 0,
            y2: 1,
            colorStops: [
              { offset: 0, color: 'rgba(249,115,22,0.28)' },
              { offset: 1, color: 'rgba(249,115,22,0.02)' },
            ],
          },
        },
        data: labels.map((l) => val(periodMap.get(l))),
      });
    }
    if (mmpVis.allTime) {
      series.push({
        name: 'All-Time Best',
        type: 'line',
        smooth: 0.25,
        symbolSize: 5,
        itemStyle: { color: '#94a3b8' },
        lineStyle: { width: 2, type: 'dashed', color: '#94a3b8' },
        data: labels.map((l) => val(allTimeMap.get(l))),
      });
    }
    if (mmpVis.monod && cpModel && monodData.some((v) => v != null)) {
      series.push({
        name: cpModel.source === 'monod_fit' ? "Monod CP + W'/t" : "CP/W' Model",
        type: 'line',
        smooth: 0.25,
        showSymbol: false,
        itemStyle: { color: '#8b5cf6' },
        lineStyle: { width: 2, type: 'dotted', color: '#8b5cf6' },
        data: monodData,
      });
    }

    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        backgroundColor: tooltipBg,
        borderColor: tooltipBorder,
        textStyle: { color: tooltipText, fontSize: 12 },
      },
      grid: { left: 48, right: 20, top: 20, bottom: 28 },
      xAxis: {
        type: 'category',
        data: labels,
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
      series,
    };
  }, [
    overview?.period.mmp,
    overview?.allTimeMmp,
    overview?.cpModel,
    overview?.currentProfile.weightKg,
    mmpMode,
    mmpVis,
    textColor,
    splitLineColor,
    tooltipBg,
    tooltipBorder,
    tooltipText,
  ]);

  // Weekly Zones & EF Trend Option
  const weeklyOption = useMemo<EChartsOption>(() => {
    const weeks = overview?.weeklyTrend ?? [];
    const showZones = Boolean(weeklyVis.zones);
    const showEf = Boolean(weeklyVis.ef);
    const zoneSeries = showZones
      ? DEFAULT_POWER_ZONES.map((z, idx) => ({
          name: z.shortName,
          type: 'bar' as const,
          stack: 'zones',
          barMaxWidth: 28,
          itemStyle: { color: z.color },
          data: weeks.map((w) => Number(((w.zoneSeconds[idx] ?? 0) / 3600).toFixed(2))),
        }))
      : [];

    const series: NonNullable<EChartsOption['series']> = [...zoneSeries];
    if (showEf) {
      series.push({
        name: 'Efficiency Factor',
        type: 'line',
        yAxisIndex: 1,
        smooth: true,
        symbolSize: 7,
        itemStyle: { color: '#22d3ee' },
        lineStyle: { width: 2.5, color: '#22d3ee' },
        data: weeks.map((w) => (w.avgEf != null ? Number(w.avgEf.toFixed(2)) : null)),
      });
    }

    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        backgroundColor: tooltipBg,
        borderColor: tooltipBorder,
        textStyle: { color: tooltipText, fontSize: 12 },
      },
      legend: showZones
        ? {
            top: 0,
            textStyle: { color: textColor, fontSize: 11 },
          }
        : undefined,
      grid: {
        left: showZones ? 46 : 16,
        right: showEf ? 48 : 16,
        top: showZones ? 38 : 20,
        bottom: 28,
      },
      xAxis: {
        type: 'category',
        data: weeks.map((w) => w.weekStart.slice(5)),
        axisLine: { lineStyle: { color: splitLineColor } },
        axisLabel: { color: textColor, fontSize: 11 },
      },
      yAxis: [
        {
          type: 'value',
          show: showZones,
          name: 'Hours',
          nameTextStyle: { color: textColor, fontSize: 10 },
          splitLine: { lineStyle: { color: splitLineColor } },
          axisLabel: { color: textColor, fontSize: 11 },
        },
        {
          type: 'value',
          show: showEf,
          name: 'Avg EF',
          min: (v) => Math.max(0.5, Number((v.min - 0.15).toFixed(2))),
          nameTextStyle: { color: textColor, fontSize: 10 },
          splitLine: { show: !showZones, lineStyle: { color: splitLineColor } },
          axisLabel: { color: '#22d3ee', fontSize: 11 },
        },
      ],
      series,
    };
  }, [overview?.weeklyTrend, weeklyVis, textColor, splitLineColor, tooltipBg, tooltipBorder, tooltipText]);

  // VO2 Max Trend Over Time (per-ride 5m power estimate + 42-day rolling peak + age-group reference bands)
  const vo2TrendPoints = useMemo(() => {
    const sorted = [...workouts]
      .filter((w) => !w.isCroppedSubset)
      .sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1));

    const pts: Array<{
      date: string;
      ts: number;
      title: string;
      best5mW: number;
      rideVo2: number;
      rollingPeakVo2: number;
    }> = [];

    for (const w of sorted) {
      const p5 = w.mmp.find((m) => m.durationSec === 300)?.watts ?? null;
      if (p5 == null || p5 <= 0 || w.weightUsedKg <= 0) continue;
      const est = estimateVo2Max({ best5mWatts: p5, weightKg: w.weightUsedKg });
      if (!est) continue;
      const ts = new Date(w.startedAt).getTime();
      const windowStart = ts - 42 * 86400 * 1000;
      let rollingPeak = est.value;
      for (const prev of pts) {
        if (prev.ts >= windowStart && prev.rideVo2 > rollingPeak) {
          rollingPeak = prev.rideVo2;
        }
      }
      pts.push({
        date: w.startedAt.slice(0, 10),
        ts,
        title: w.title,
        best5mW: Math.round(p5),
        rideVo2: est.value,
        rollingPeakVo2: rollingPeak,
      });
    }
    return pts;
  }, [workouts]);

  const vo2TrendOption = useMemo<EChartsOption>(() => {
    const profileSnap = overview?.currentProfile;
    const age = ageFromBirthYear(profileSnap?.birthYear);
    const refRating = evaluateVo2Max(35, age, profileSnap?.sex);
    const markLines =
      vo2Vis.bands && refRating
        ? [
            {
              yAxis: refRating.thresholds[1],
              name: `Good (${refRating.thresholds[1]})`,
              lineStyle: { color: '#3b82f6', type: 'dotted' as const, width: 1.2 },
              label: { formatter: `Good (${refRating.thresholds[1]})`, color: '#3b82f6', fontSize: 10 },
            },
            {
              yAxis: refRating.thresholds[2],
              name: `Excellent (${refRating.thresholds[2]})`,
              lineStyle: { color: '#10b981', type: 'dashed' as const, width: 1.2 },
              label: { formatter: `Excellent (${refRating.thresholds[2]})`, color: '#10b981', fontSize: 10 },
            },
            {
              yAxis: refRating.thresholds[3],
              name: `Superior (${refRating.thresholds[3]})`,
              lineStyle: { color: '#a855f7', type: 'dashed' as const, width: 1.2 },
              label: { formatter: `Superior (${refRating.thresholds[3]})`, color: '#a855f7', fontSize: 10 },
            },
          ]
        : [];

    const markLineObj =
      markLines.length > 0
        ? {
            symbol: ['none', 'none'] as [string, string],
            silent: true,
            data: markLines,
          }
        : undefined;

    const series: NonNullable<EChartsOption['series']> = [];
    if (vo2Vis.peak42) {
      series.push({
        name: '42-Day Peak VO2 Max',
        type: 'line',
        smooth: 0.25,
        symbolSize: 6,
        itemStyle: { color: '#a855f7' },
        lineStyle: { width: 2.5, color: '#a855f7' },
        areaStyle: { color: 'rgba(168, 85, 247, 0.12)' },
        data: vo2TrendPoints.map((p) => p.rollingPeakVo2),
        markLine: markLineObj,
      });
    }
    if (vo2Vis.perRide) {
      series.push({
        name: 'Per-Ride Est. VO2 Max',
        type: 'scatter',
        symbolSize: 8,
        itemStyle: { color: '#38bdf8', opacity: 0.85 },
        data: vo2TrendPoints.map((p) => p.rideVo2),
        markLine: !vo2Vis.peak42 ? markLineObj : undefined,
      });
    }

    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        backgroundColor: tooltipBg,
        borderColor: tooltipBorder,
        textStyle: { color: tooltipText, fontSize: 12 },
        formatter: (params: unknown) => {
          const arr = Array.isArray(params) ? params : [params];
          const idx = (arr[0] as { dataIndex?: number } | undefined)?.dataIndex ?? 0;
          const pt = vo2TrendPoints[idx];
          if (!pt) return '';
          return [
            `<div style="font-weight:700;margin-bottom:2px;">${pt.title}</div>`,
            `<div style="font-size:11px;opacity:0.75;margin-bottom:4px;">${pt.date} · Best 5m: ${pt.best5mW} W</div>`,
            vo2Vis.peak42
              ? `<div style="color:#a855f7;">42-Day Peak VO2 Max: <strong>${pt.rollingPeakVo2.toFixed(1)}</strong> mL/kg/min</div>`
              : '',
            vo2Vis.perRide
              ? `<div style="color:#38bdf8;">This Ride VO2 Max: <strong>${pt.rideVo2.toFixed(1)}</strong> mL/kg/min</div>`
              : '',
          ]
            .filter(Boolean)
            .join('');
        },
      },
      grid: { left: 48, right: vo2Vis.bands ? 86 : 20, top: 20, bottom: 30 },
      xAxis: {
        type: 'category',
        data: vo2TrendPoints.map((p) => p.date),
        axisLine: { lineStyle: { color: splitLineColor } },
        axisLabel: { color: textColor, fontSize: 11 },
      },
      yAxis: {
        type: 'value',
        name: 'mL/kg/min',
        scale: true,
        nameTextStyle: { color: textColor, fontSize: 10 },
        splitLine: { lineStyle: { color: splitLineColor } },
        axisLabel: { color: textColor, fontSize: 11 },
      },
      series,
    };
  }, [
    vo2TrendPoints,
    overview,
    vo2Vis,
    textColor,
    splitLineColor,
    tooltipBg,
    tooltipBorder,
    tooltipText,
  ]);

  const observedWeeklyTss = useMemo(() => {
    if (!overview?.pmc || overview.pmc.length < 7) return null;
    const total = overview.pmc.reduce((s, p) => s + p.tss, 0);
    return Math.round((total / overview.pmc.length) * 7);
  }, [overview?.pmc]);

  const handleSyncSeedToObserved = async (nextWeekly: number) => {
    if (!overview?.currentProfile) return;
    const p = overview.currentProfile;
    await api.saveProfile({
      effectiveDate: p.effectiveDate,
      ftpWatts: p.ftpWatts,
      weightKg: p.weightKg,
      maxHr: p.maxHr,
      restingHr: p.restingHr,
      lthr: p.lthr,
      birthYear: p.birthYear,
      sex: p.sex,
      lt1PowerWatts: p.lt1PowerWatts,
      lt1HrBpm: p.lt1HrBpm,
      ftpSource: p.ftpSource,
      lthrSource: p.lthrSource,
      gradualIntensityGuard: p.gradualIntensityGuard,
      medicalContextNote: p.medicalContextNote,
      typicalWeeklyTss: nextWeekly,
      priorBlockState: p.priorBlockState,
      sleepNeedHours: p.sleepNeedHours,
      strideLengthM: p.strideLengthM,
      timezone: p.timezone,
      schedulePattern: p.schedulePattern,
      powerZones: p.powerZones,
      hrZones: p.hrZones,
      notes: p.notes,
      recalculate: false,
    });
    refreshData();
  };

  const handleSyncIntervalsFromTrend = async () => {
    setSyncingWellnessTrend(true);
    try {
      await api.syncIntervalsWellness({ days: 45 });
      refreshData();
    } finally {
      setSyncingWellnessTrend(false);
    }
  };

  // Aerobic Decoupling (Pa:Hr) & 42-Day Rolling Peak eFTP Trend Over Time
  // Uses a 42-day rolling peak for eFTP so disciplined easy Zone 2 rides never drag the fitness line downward.
  const decouplingEftpPoints = useMemo(() => {
    const sorted = [...workouts]
      .filter(
        (w) =>
          !w.isCroppedSubset &&
          (w.aerobicDecouplingPct != null || w.eftpWatts != null)
      )
      .sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1));

    return sorted.map((w) => {
      const date = w.startedAt.slice(0, 10);
      const tMs = new Date(`${date}T00:00:00Z`).getTime();
      const windowStartMs = tMs - 42 * 86400000;
      let rollingPeakEftp: number | null = null;
      for (const other of sorted) {
        if (other.eftpWatts == null) continue;
        const oMs = new Date(`${other.startedAt.slice(0, 10)}T00:00:00Z`).getTime();
        if (oMs >= windowStartMs && oMs <= tMs) {
          const val = Math.round(other.eftpWatts);
          if (rollingPeakEftp === null || val > rollingPeakEftp) {
            rollingPeakEftp = val;
          }
        }
      }
      return {
        date,
        title: w.title,
        decoupling: w.aerobicDecouplingPct != null ? Number(w.aerobicDecouplingPct.toFixed(1)) : null,
        eftp: rollingPeakEftp,
        ef: w.efficiencyFactor != null ? Number(w.efficiencyFactor.toFixed(2)) : null,
      };
    });
  }, [workouts]);

  const decouplingEftpOption = useMemo<EChartsOption>(() => {
    const showDrift = Boolean(decouplingVis.drift);
    const showEftp = Boolean(decouplingVis.eftp);
    const series: NonNullable<EChartsOption['series']> = [];

    if (showDrift) {
      series.push({
        name: 'Aerobic Decoupling (%)',
        type: 'bar',
        barMaxWidth: 26,
        data: decouplingEftpPoints.map((p) =>
          p.decoupling != null
            ? {
                value: p.decoupling,
                itemStyle: {
                  color:
                    p.decoupling <= 5
                      ? 'rgba(16, 185, 129, 0.78)'
                      : p.decoupling <= 8
                        ? 'rgba(245, 158, 11, 0.78)'
                        : 'rgba(244, 63, 94, 0.78)',
                  borderRadius: [4, 4, 0, 0],
                },
              }
            : null
        ),
        markLine: decouplingVis.target5
          ? {
              symbol: ['none', 'none'],
              silent: true,
              data: [
                {
                  yAxis: 5,
                  name: '5% Coupled Target',
                  lineStyle: { color: '#10b981', type: 'dashed', width: 1.4 },
                  label: { formatter: '5% target', color: '#10b981', fontSize: 10 },
                },
              ],
            }
          : undefined,
      });
    }
    if (showEftp) {
      series.push({
        name: 'Ride eFTP (W)',
        type: 'line',
        yAxisIndex: 1,
        smooth: 0.25,
        symbolSize: 7,
        itemStyle: { color: '#f97316' },
        lineStyle: { width: 2.5, color: '#f97316' },
        data: decouplingEftpPoints.map((p) => p.eftp),
      });
    }

    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        backgroundColor: tooltipBg,
        borderColor: tooltipBorder,
        textStyle: { color: tooltipText, fontSize: 12 },
        formatter: (params: unknown) => {
          const arr = Array.isArray(params) ? params : [params];
          const idx = (arr[0] as { dataIndex?: number } | undefined)?.dataIndex ?? 0;
          const pt = decouplingEftpPoints[idx];
          if (!pt) return '';
          return [
            `<div style="font-weight:700;margin-bottom:2px;">${pt.title}</div>`,
            `<div style="font-size:11px;opacity:0.75;margin-bottom:4px;">${pt.date}${pt.ef != null ? ` · EF ${pt.ef}` : ''}</div>`,
            showDrift && pt.decoupling != null
              ? `<div style="color:${pt.decoupling <= 5 ? '#10b981' : pt.decoupling <= 8 ? '#f59e0b' : '#f43f5e'};">Aerobic Drift: <strong>${pt.decoupling.toFixed(1)}%</strong></div>`
              : '',
            showEftp && pt.eftp != null
              ? `<div style="color:#f97316;">Ride eFTP: <strong>${pt.eftp} W</strong></div>`
              : '',
          ]
            .filter(Boolean)
            .join('');
        },
      },
      grid: { left: showDrift ? 48 : 16, right: showEftp ? 54 : 16, top: 20, bottom: 30 },
      xAxis: {
        type: 'category',
        data: decouplingEftpPoints.map((p) => p.date),
        axisLine: { lineStyle: { color: splitLineColor } },
        axisLabel: { color: textColor, fontSize: 11 },
      },
      yAxis: [
        {
          type: 'value',
          show: showDrift,
          name: 'Drift %',
          nameTextStyle: { color: textColor, fontSize: 10 },
          splitLine: { lineStyle: { color: splitLineColor } },
          axisLabel: { color: textColor, fontSize: 11, formatter: '{value}%' },
        },
        {
          type: 'value',
          show: showEftp,
          name: 'eFTP (W)',
          scale: true,
          nameTextStyle: { color: '#f97316', fontSize: 10 },
          splitLine: { show: !showDrift, lineStyle: { color: splitLineColor } },
          axisLabel: { color: '#f97316', fontSize: 11 },
        },
      ],
      series,
    };
  }, [
    decouplingEftpPoints,
    decouplingVis,
    textColor,
    splitLineColor,
    tooltipBg,
    tooltipBorder,
    tooltipText,
  ]);

  // Sleep & Overnight HRV Trend (with optional RHR, Daily TSS & TSB comparison overlays)
  const wellnessEntries = useMemo(
    () =>
      (overview?.wellness?.entries ?? []).filter(
        (w) =>
          w.hrv != null ||
          (w.sleepSecs != null && w.sleepSecs > 0) ||
          w.restingHr != null
      ),
    [overview?.wellness?.entries]
  );

  const wellnessOption = useMemo<EChartsOption>(() => {
    const base = overview?.wellness?.baseline;
    const pmcByDate = new Map((overview?.pmc ?? []).map((p) => [p.date, p]));

    const showSleep = Boolean(wellnessVis.sleep);
    const showHrv = Boolean(wellnessVis.hrv);
    const showRhr = Boolean(wellnessVis.rhr);
    const showPhysAxis = showHrv || showRhr;
    const showTss = Boolean(wellnessVis.tss);
    const showTsb = Boolean(wellnessVis.tsb);
    const showLoadAxis = showTss || showTsb;

    const hrvMarkArea =
      showHrv && wellnessVis.hrvBand && base?.hrvBandLow != null && base?.hrvBandHigh != null
        ? {
            silent: true,
            itemStyle: { color: 'rgba(16, 185, 129, 0.11)' },
            data: [
              [
                {
                  name: `Normal HRV (${Math.round(base.hrvBandLow)}–${Math.round(base.hrvBandHigh)} ms)`,
                  yAxis: base.hrvBandLow,
                },
                { yAxis: base.hrvBandHigh },
              ] as [{ name: string; yAxis: number }, { yAxis: number }],
            ],
          }
        : undefined;

    const physAxisName =
      showHrv && showRhr ? 'HRV / RHR' : showRhr ? 'RHR (bpm)' : 'HRV (ms)';
    const loadAxisName =
      showTss && showTsb ? 'TSS / TSB' : showTsb ? 'Form (TSB)' : 'Daily TSS';

    const series: NonNullable<EChartsOption['series']> = [];

    if (showSleep) {
      series.push({
        name: 'Sleep (hrs)',
        type: 'bar',
        yAxisIndex: 0,
        barMaxWidth: 20,
        itemStyle: { color: 'rgba(99, 102, 241, 0.62)', borderRadius: [4, 4, 0, 0] },
        data: wellnessEntries.map((w) =>
          w.sleepSecs != null && w.sleepSecs > 0 ? Number((w.sleepSecs / 3600).toFixed(2)) : null
        ),
      });
    }
    if (showHrv) {
      series.push({
        name: 'Overnight HRV (ms)',
        type: 'line',
        yAxisIndex: 1,
        smooth: 0.25,
        symbolSize: 6,
        itemStyle: { color: '#10b981' },
        lineStyle: { width: 2.5, color: '#10b981' },
        data: wellnessEntries.map((w) => (w.hrv != null ? Number(w.hrv.toFixed(1)) : null)),
        markArea: hrvMarkArea,
      });
    }
    if (showRhr) {
      series.push({
        name: 'Overnight RHR (bpm)',
        type: 'line',
        yAxisIndex: 1,
        smooth: 0.25,
        symbolSize: 5,
        itemStyle: { color: '#f43f5e' },
        lineStyle: { width: 2, type: 'dashed', color: '#f43f5e' },
        data: wellnessEntries.map((w) => (w.restingHr != null ? Math.round(w.restingHr) : null)),
      });
    }
    if (showTss) {
      series.push({
        name: 'Daily TSS',
        type: 'bar',
        yAxisIndex: 2,
        barMaxWidth: 14,
        itemStyle: { color: 'rgba(249, 115, 22, 0.42)', borderRadius: [3, 3, 0, 0] },
        data: wellnessEntries.map((w) => {
          const p = pmcByDate.get(w.date);
          return p && p.tss > 0 ? Math.round(p.tss) : 0;
        }),
      });
    }
    if (showTsb) {
      series.push({
        name: 'Form (TSB)',
        type: 'line',
        yAxisIndex: 2,
        smooth: 0.25,
        symbolSize: 5,
        itemStyle: { color: '#06b6d4' },
        lineStyle: { width: 2, type: 'dashed', color: '#06b6d4' },
        data: wellnessEntries.map((w) => {
          const p = pmcByDate.get(w.date);
          return p != null ? Number(p.tsb.toFixed(1)) : null;
        }),
      });
    }

    const rightPadding =
      showPhysAxis && showLoadAxis ? 104 : showPhysAxis || showLoadAxis ? 54 : 16;

    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        backgroundColor: tooltipBg,
        borderColor: tooltipBorder,
        textStyle: { color: tooltipText, fontSize: 12 },
      },
      grid: { left: showSleep ? 48 : 16, right: rightPadding, top: 24, bottom: 30 },
      xAxis: {
        type: 'category',
        data: wellnessEntries.map((w) => w.date.slice(5)),
        axisLine: { lineStyle: { color: splitLineColor } },
        axisLabel: { color: textColor, fontSize: 11 },
      },
      yAxis: [
        {
          type: 'value',
          show: showSleep,
          name: 'Sleep (hrs)',
          min: 0,
          max: 11,
          nameTextStyle: { color: '#6366f1', fontSize: 10 },
          splitLine: { lineStyle: { color: splitLineColor } },
          axisLabel: { color: textColor, fontSize: 11, formatter: '{value}h' },
        },
        {
          type: 'value',
          show: showPhysAxis,
          position: 'right',
          name: physAxisName,
          scale: true,
          nameTextStyle: { color: showRhr && !showHrv ? '#f43f5e' : '#10b981', fontSize: 10 },
          splitLine: { show: !showSleep, lineStyle: { color: splitLineColor } },
          axisLabel: { color: showRhr && !showHrv ? '#f43f5e' : '#10b981', fontSize: 11 },
        },
        {
          type: 'value',
          show: showLoadAxis,
          position: 'right',
          offset: showPhysAxis ? 50 : 0,
          name: loadAxisName,
          scale: showTsb && !showTss,
          nameTextStyle: { color: showTsb && !showTss ? '#06b6d4' : '#f97316', fontSize: 10 },
          splitLine: { show: !showSleep && !showPhysAxis, lineStyle: { color: splitLineColor } },
          axisLabel: { color: showTsb && !showTss ? '#06b6d4' : '#f97316', fontSize: 11 },
        },
      ],
      series,
    };
  }, [
    wellnessEntries,
    overview?.wellness?.baseline,
    overview?.pmc,
    wellnessVis,
    textColor,
    splitLineColor,
    tooltipBg,
    tooltipBorder,
    tooltipText,
  ]);

  if (loading && !overview) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 text-slate-500 dark:text-slate-400">
        <Loader2 className="h-8 w-8 animate-spin text-orange-500" />
        <p className="text-sm font-medium">Loading VeloLab telemetry…</p>
      </div>
    );
  }

  if (error && !overview) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-red-500/30 bg-red-500/10 p-6 text-center">
        <AlertTriangle className="mx-auto h-8 w-8 text-red-500" />
        <h2 className="mt-2 text-lg font-bold text-slate-900 dark:text-white">
          Unable to connect to VeloLab API
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{error}</p>
        <button
          onClick={refreshData}
          className="mt-4 rounded-xl bg-orange-500 px-4 py-2 text-xs font-bold text-white hover:bg-orange-600"
        >
          Retry
        </button>
      </div>
    );
  }

  const totalCount = health?.counts.total ?? 0;

  // Empty-state onboarding when database has zero workouts
  if (totalCount === 0) {
    return (
      <div className="mx-auto max-w-3xl py-12">
        <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900/80 sm:p-12">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-orange-500 to-amber-500 text-white shadow-lg shadow-orange-500/25">
            <Zap className="h-8 w-8" />
          </div>
          <h1 className="mt-5 text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Welcome to VeloLab
          </h1>
          <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            Your local-first cycling analytics workbench for Biketerra, Garmin, Wahoo &amp; Zwift{' '}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs dark:bg-slate-800">.fit</code>{' '}
            files. Every metric is clickable for its live formula, benchmark scale, and coaching takeaway.
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <button
              onClick={() => setImportModalOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-orange-500 px-5 py-3 text-sm font-bold text-white shadow-md shadow-orange-500/25 transition hover:bg-orange-600"
            >
              <FileUp className="h-4 w-4" />
              Import .FIT Files
            </button>
            <button
              onClick={handleSeedDemo}
              disabled={demoBusy}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-bold text-slate-800 transition hover:border-orange-500/50 hover:text-orange-600 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:border-orange-500/50 dark:hover:text-orange-400"
            >
              {demoBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4 text-orange-500" />
              )}
              Load 60-Day Demo Season
            </button>
          </div>
          <p className="mt-4 text-xs text-slate-400">
            Tip: You can also drag and drop one or more .fit files anywhere onto this window.
          </p>
        </div>
      </div>
    );
  }

  const period = overview!.period;
  const profile = overview!.currentProfile;
  const riderAge = ageFromBirthYear(profile.birthYear);
  const impliedProfile = overview!.impliedProfile;
  const best5mPeriod = period.mmp.find((p) => p.durationSec === 300)?.watts ?? null;
  const best5mAllTime = overview!.allTimeMmp.find((p) => p.durationSec === 300)?.watts ?? null;
  const vo2Est = estimateVo2Max({
    best5mWatts: best5mPeriod ?? best5mAllTime,
    ftpWatts: profile.ftpWatts,
    weightKg: profile.weightKg,
    maxHr: profile.maxHr,
    restingHr: profile.restingHr,
  });
  const vo2Rating = evaluateVo2Max(vo2Est?.value ?? null, riderAge, profile.sex);
  const latestPmc = overview!.pmc.length > 0 ? overview!.pmc[overview!.pmc.length - 1] : null;
  const acuteLoad = overview!.acuteLoad ?? null;
  const recovery = overview!.recovery;
  const cpModel = overview!.cpModel;
  const wellnessBaseline = overview!.wellness?.baseline ?? null;
  const hasWellness =
    wellnessBaseline != null &&
    (wellnessBaseline.latestHrv != null || wellnessBaseline.latestSleepHours != null);

  // 28-day inline sparklines for top headline metrics
  const pmcLast28 = overview!.pmc.slice(-28);
  const spark28Tsb = pmcLast28.map((p) => p.tsb);
  const spark28Ctl = pmcLast28.map((p) => p.ctl);
  const spark28Atl = pmcLast28.map((p) => p.atl);
  const spark28Tss = pmcLast28.map((p) => p.tss);
  const wellnessLast28 = (overview!.wellness?.entries ?? []).slice(-28);
  const spark28Hrv = wellnessLast28.map((w) => w.hrv);
  const spark28Sleep = wellnessLast28.map((w) =>
    w.sleepSecs != null && w.sleepSecs > 0 ? Number((w.sleepSecs / 3600).toFixed(2)) : null
  );
  const weeklyRowsDesc = [...(overview?.weeklyTrend ?? [])].reverse();
  const currentWeekZ2Hours = weeklyRowsDesc[0]?.z2Hours ?? 0;
  const periodActiveKcal = workouts
    .filter((w) => !w.isCroppedSubset)
    .reduce((sum, w) => sum + (estimateWorkoutCalories(w, profile).kcal ?? 0), 0);

  const acwrBadge =
    latestPmc?.acwr == null
      ? undefined
      : latestPmc.acwr > 1.5
        ? { text: 'Injury Risk', color: '#f43f5e' }
        : latestPmc.acwr > 1.3
          ? { text: 'Caution', color: '#f59e0b' }
          : latestPmc.acwr >= 0.8
            ? { text: 'Sweet Spot', color: '#10b981' }
            : { text: 'Under-loaded', color: '#64748b' };

  const rampLimit = riderAge != null && riderAge >= 60 ? 5 : 8;
  const rampBadge =
    latestPmc?.ctlRampRate == null
      ? undefined
      : latestPmc.ctlRampRate > rampLimit
        ? { text: 'Fast Ramp', color: '#f59e0b' }
        : latestPmc.ctlRampRate >= 1
          ? { text: 'Building', color: '#10b981' }
          : latestPmc.ctlRampRate <= -3
            ? { text: 'Tapering', color: '#06b6d4' }
            : { text: 'Steady', color: '#64748b' };

  const recoveryBadge =
    !recovery
      ? undefined
      : recovery.status === 'fresh'
        ? { text: 'Ready', color: '#10b981' }
        : recovery.status === 'recovering'
          ? { text: 'Recovering', color: '#f59e0b' }
          : { text: 'Deep Load', color: '#f43f5e' };

  return (
    <div className="space-y-6">
      {/* Demo Season Banner */}
      {health?.hasDemo && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-cyan-500/25 bg-cyan-500/8 px-4 py-3 text-xs">
          <div className="flex items-center gap-2.5 text-cyan-900 dark:text-cyan-200">
            <Database className="h-4 w-4 shrink-0 text-cyan-500" />
            <span>
              <strong>Demo Season Active</strong> — {health.counts.demo} simulated rides
              {health.counts.real > 0 ? ` + ${health.counts.real} real imported rides` : ''}. Drop your own{' '}
              <code className="rounded bg-cyan-500/15 px-1 py-0.5">.fit</code> files anytime or clear demo data when ready.
            </span>
          </div>
          <button
            onClick={handleClearDemo}
            disabled={demoBusy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/30 bg-white/80 px-3 py-1 font-semibold text-cyan-800 transition hover:bg-red-500 hover:text-white disabled:opacity-50 dark:bg-slate-900/80 dark:text-cyan-300 dark:hover:border-red-500 dark:hover:bg-red-500 dark:hover:text-white"
          >
            {demoBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
            Clear Demo Data
          </button>
        </div>
      )}

      {/* Auto-Implied eFTP Calibration / Breakthrough Alert */}
      {impliedProfile?.shouldSuggestCalibration && impliedProfile.impliedFtpWatts != null && (
        <div
          className={`flex flex-wrap items-center justify-between gap-4 rounded-2xl border px-5 py-4 ${
            (impliedProfile.deltaWatts ?? 0) >= 0
              ? 'border-emerald-500/35 bg-gradient-to-r from-emerald-500/12 via-emerald-500/5 to-orange-500/10'
              : 'border-amber-500/35 bg-gradient-to-r from-amber-500/12 via-amber-500/5 to-orange-500/10'
          }`}
        >
          <div className="flex items-start gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                (impliedProfile.deltaWatts ?? 0) >= 0
                  ? 'bg-emerald-500/20 text-emerald-500'
                  : 'bg-amber-500/20 text-amber-500'
              }`}
            >
              <TrendingUp className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-slate-900 dark:text-white">
                  {(impliedProfile.deltaWatts ?? 0) >= 0
                    ? `eFTP Breakthrough Detected: ${impliedProfile.impliedFtpWatts} W`
                    : `Calibrate FTP to Your Real Rides: ${impliedProfile.impliedFtpWatts} W`}
                </span>
                {impliedProfile.deltaWatts != null && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${
                      impliedProfile.deltaWatts >= 0
                        ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                        : 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {impliedProfile.deltaWatts > 0 ? '+' : ''}
                    {impliedProfile.deltaWatts} W vs {impliedProfile.currentFtpWatts} W set FTP
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                {impliedProfile.bestEstimate
                  ? `Derived from your best ${impliedProfile.bestEstimate.label} (${impliedProfile.bestEstimate.peakWatts} W) during "${impliedProfile.bestEstimate.workoutTitle}" on ${formatShortDate(impliedProfile.bestEstimate.achievedAt)}. `
                  : ''}
                Applying updates TSS, zones, and ride classifications automatically.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleApplyImpliedFtp}
              disabled={calibratingFtp}
              className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-orange-600 disabled:opacity-50"
            >
              {calibratingFtp ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Zap className="h-3.5 w-3.5" />
              )}
              Use Implied eFTP ({impliedProfile.impliedFtpWatts} W) &amp; Recalculate
            </button>
            <Link
              to="/profile"
              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white/80 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-orange-500/50 hover:text-orange-600 dark:border-slate-700 dark:bg-slate-900/80 dark:text-slate-200"
            >
              Profile Settings
              <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      )}

      {/* ── 1) TODAY'S DECISION: PRESCRIPTION, READINESS & DAILY HEADLINE METRICS ── */}
      {!trendsOnly && (
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-sm font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Today&apos;s Readiness &amp; Prescription · Click any metric for formula &amp; context
          </h1>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums text-slate-500 dark:text-slate-400">
            <button
              type="button"
              onClick={openCustomChart}
              disabled={selectedChartMetrics.length === 0}
              className="inline-flex items-center gap-1.5 rounded-full bg-cyan-600 px-3 py-1 text-xs font-bold text-white shadow-xs transition hover:bg-cyan-500 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500 dark:disabled:bg-slate-800 dark:disabled:text-slate-500"
              title="Open full-page Custom Metric Chart for your selected tiles"
            >
              <LineChart className="h-3.5 w-3.5" />
              Chart ({selectedChartMetrics.length})
            </button>
            <a
              href="#workout-feed"
              className="inline-flex items-center gap-1 rounded-full bg-orange-500/10 px-2.5 py-0.5 font-semibold text-orange-600 transition hover:bg-orange-500/20 dark:text-orange-400"
              title="Jump straight to your Workout Feed"
            >
              <Flame className="h-3.5 w-3.5 text-orange-500" />
              <strong>{period.rideCount}</strong> rides ↓
            </a>
            <span className="inline-flex items-center gap-1">
              <Timer className="h-3.5 w-3.5 text-cyan-500" />
              <strong className="text-slate-800 dark:text-slate-200">
                {formatDuration(period.totalDurationSec)}
              </strong>
            </span>
            <span>
              <strong className="text-slate-800 dark:text-slate-200">
                {formatDistance(period.totalDistanceM, units)}
              </strong>
            </span>
            <span className="inline-flex items-center gap-1">
              <Mountain className="h-3.5 w-3.5 text-purple-400" />
              <strong className="text-slate-800 dark:text-slate-200">
                {formatElevation(period.totalElevationGainM, units)}
              </strong>
            </span>
            {periodActiveKcal > 0 && (
              <span>
                <strong className="text-orange-600 dark:text-orange-400">
                  {periodActiveKcal.toLocaleString('en-US')} kcal
                </strong>
              </span>
            )}
          </div>
        </div>

        {/* One-time dismissible Typical Weekly TSS Prior Prompt (nags once, never weekly) */}
        {profile.typicalWeeklyTss == null && !typicalTssPromptDismissed && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-slate-50/90 px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-900/80">
            <div className="min-w-0 flex-1">
              <span className="font-bold text-slate-900 dark:text-white">
                Seed your PMC prior (one-time):
              </span>{' '}
              <span className="text-slate-600 dark:text-slate-300">
                What&apos;s your typical weekly TSS (rides + strength)? We&apos;re estimating 300 until you set it.
              </span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={50}
                max={1200}
                value={typicalTssInput}
                onChange={(e) => setTypicalTssInput(e.target.value)}
                className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                aria-label="Typical weekly TSS"
              />
              <button
                type="button"
                disabled={savingTypicalTss}
                onClick={async () => {
                  const val = Math.round(Number(typicalTssInput));
                  if (!Number.isFinite(val) || val < 50) return;
                  setSavingTypicalTss(true);
                  try {
                    await api.saveProfile({
                      effectiveDate: profile.effectiveDate,
                      ftpWatts: profile.ftpWatts,
                      weightKg: profile.weightKg,
                      maxHr: profile.maxHr,
                      restingHr: profile.restingHr,
                      lthr: profile.lthr,
                      birthYear: profile.birthYear,
                      sex: profile.sex,
                      lt1PowerWatts: profile.lt1PowerWatts ?? null,
                      lt1HrBpm: profile.lt1HrBpm ?? null,
                      ftpSource: profile.ftpSource ?? 'estimated',
                      lthrSource: profile.lthrSource ?? 'estimated',
                      gradualIntensityGuard: profile.gradualIntensityGuard ?? false,
                      medicalContextNote: profile.medicalContextNote ?? null,
                      typicalWeeklyTss: val,
                      priorBlockState: profile.priorBlockState ?? 'normal',
                      powerZones: profile.powerZones,
                      hrZones: profile.hrZones,
                      notes: profile.notes,
                      recalculate: false,
                    });
                    dismissTypicalTssPrompt();
                    refreshData();
                  } finally {
                    setSavingTypicalTss(false);
                  }
                }}
                className="rounded-lg bg-cyan-600 px-3 py-1 text-xs font-bold text-white transition hover:bg-cyan-500 disabled:opacity-50"
              >
                {savingTypicalTss ? 'Saving…' : 'Save'}
              </button>
              <button
                type="button"
                onClick={dismissTypicalTssPrompt}
                className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
              >
                Skip (use 300)
              </button>
            </div>
          </div>
        )}

        {/* Morning Resources Score (0-100 positive framing with weakest-link caps & projection) */}
        <ResourcesPanel
          resources={overview?.resources}
          lastSyncedAt={wellnessBaseline?.lastSyncedAt}
          onSyncComplete={refreshData}
          chartSelected={selectedChartMetrics.includes('resources')}
          onToggleChartSelect={() => toggleChartMetric('resources')}
        />

        {/* Dynamic Next Workout Recommendation (Cycling + Strength/Cross-Training) */}
        <NextWorkoutPanel
          recommendation={overview?.nextWorkout}
          currentProfile={overview?.currentProfile}
          onProfileUpdated={refreshData}
        />

        {/* Daily-Decision Headline Metrics (every tile carries 28d sparkline + baseline + confidence) */}
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <MetricCard
            metricKey="tsb"
            label="Form (TSB)"
            value={
              period.endTsb != null
                ? latestPmc?.isCalibrating && latestPmc.tsbRange
                  ? `${latestPmc.tsbRange[0] > 0 ? '+' : ''}${latestPmc.tsbRange[0].toFixed(0)} to ${latestPmc.tsbRange[1] > 0 ? '+' : ''}${latestPmc.tsbRange[1].toFixed(0)}`
                  : `${period.endTsb > 0 ? '+' : ''}${period.endTsb.toFixed(1)}`
                : '—'
            }
            badge={getFormBadge(
              period.endTsb,
              latestPmc?.isCalibrating ?? false,
              latestPmc?.pmcConfidence
            )}
            sublabel={
              latestPmc?.isCalibrating && period.endTsb != null
                ? `Est. ${period.endTsb > 0 ? '+' : ''}${period.endTsb.toFixed(1)} · CTL ${period.endCtl?.toFixed(1) ?? '—'} / ATL ${period.endAtl?.toFixed(1) ?? '—'}`
                : `CTL ${period.endCtl?.toFixed(1) ?? '—'} − ATL ${period.endAtl?.toFixed(1) ?? '—'}`
            }
            accentColor={latestPmc?.isCalibrating ? '#64748b' : undefined}
            sparkline={{
              values: spark28Tsb,
              color: latestPmc?.isCalibrating ? '#64748b' : '#10b981',
              baseline: 0,
              label: '28d',
            }}
            chartSelected={selectedChartMetrics.includes('tsb')}
            onToggleChartSelect={() => toggleChartMetric('tsb')}
            context={{
              value: period.endTsb,
              ctl: period.endCtl,
              atl: period.endAtl,
              tsb: period.endTsb,
              age: riderAge,
              sex: profile.sex,
            }}
          />

          <MetricCard
            metricKey="ctl"
            label="Fitness (CTL)"
            value={period.endCtl != null ? period.endCtl.toFixed(1) : '—'}
            badge={
              latestPmc?.isCalibrating
                ? { text: `${Math.round(latestPmc.pmcConfidence * 100)}% real`, color: '#64748b' }
                : rampBadge
            }
            sublabel={
              acuteLoad
                ? `Prior ${acuteLoad.ctlSeed.toFixed(0)} · ATL ${period.endAtl?.toFixed(1) ?? '—'}`
                : '42-day chronic load'
            }
            accentColor="#38bdf8"
            sparkline={{
              values: spark28Ctl,
              color: '#38bdf8',
              baseline: acuteLoad?.ctlSeed ?? null,
              label: '28d',
            }}
            chartSelected={selectedChartMetrics.includes('ctl')}
            onToggleChartSelect={() => toggleChartMetric('ctl')}
            context={{
              value: period.endCtl,
              ctl: period.endCtl,
              atl: period.endAtl,
              tsb: period.endTsb,
              age: riderAge,
              sex: profile.sex,
            }}
          />

          {hasWellness && wellnessBaseline ? (
            <>
              <MetricCard
                metricKey="hrv"
                label="Overnight HRV"
                value={
                  wellnessBaseline.latestHrv != null
                    ? `${Math.round(wellnessBaseline.latestHrv)} ms`
                    : '—'
                }
                badge={
                  wellnessBaseline.hrvStatus === 'normal'
                    ? { text: 'In Baseline', color: '#10b981' }
                    : wellnessBaseline.hrvStatus === 'above'
                      ? { text: 'Well Recovered', color: '#3b82f6' }
                      : wellnessBaseline.hrvStatus === 'below'
                        ? { text: 'Below Baseline', color: '#f59e0b' }
                        : undefined
                }
                sublabel={
                  wellnessBaseline.hrvBandLow != null && wellnessBaseline.hrvBandHigh != null
                    ? `${wellnessBaseline.latestHrvDate ?? wellnessBaseline.latestDate ?? ''} · ${wellnessBaseline.latestHrvSource ?? 'Intervals.icu'} · Band ${Math.round(wellnessBaseline.hrvBandLow)}–${Math.round(wellnessBaseline.hrvBandHigh)} ms · RHR ${
                        wellnessBaseline.latestRestingHr != null
                          ? `${Math.round(wellnessBaseline.latestRestingHr)} bpm`
                          : '—'
                      }`
                    : `${wellnessBaseline.latestHrvDate ?? wellnessBaseline.latestDate ?? ''} · ${wellnessBaseline.latestHrvSource ?? 'Intervals.icu'}`
                }
                accentColor="#10b981"
                sparkline={{
                  values: spark28Hrv,
                  color: '#10b981',
                  baseline: wellnessBaseline.hrvAvg30d,
                  label: '28d',
                }}
                chartSelected={selectedChartMetrics.includes('hrv')}
                onToggleChartSelect={() => toggleChartMetric('hrv')}
                context={{
                  value: wellnessBaseline.latestHrv,
                  hrvBandLow: wellnessBaseline.hrvBandLow,
                  hrvBandHigh: wellnessBaseline.hrvBandHigh,
                  hrvAvg30d: wellnessBaseline.hrvAvg30d,
                  age: riderAge,
                  sex: profile.sex,
                }}
              />
              <MetricCard
                metricKey="sleep"
                label="Last Night's Sleep"
                value={
                  wellnessBaseline.latestSleepHours != null
                    ? `${wellnessBaseline.latestSleepHours.toFixed(1)} hrs`
                    : '—'
                }
                badge={
                  wellnessBaseline.sleepAvg7d != null
                    ? {
                        text: `7d ${wellnessBaseline.sleepAvg7d.toFixed(1)}h`,
                        color:
                          wellnessBaseline.sleepAvg7d >= 7.0
                            ? '#10b981'
                            : wellnessBaseline.sleepAvg7d >= 6.2
                              ? '#3b82f6'
                              : '#f59e0b',
                      }
                    : undefined
                }
                sublabel={
                  wellnessBaseline.latestSleepNightLabel
                    ? `Last night (${wellnessBaseline.latestSleepNightLabel}) · ${wellnessBaseline.latestSleepSource ?? 'Intervals.icu'}`
                    : wellnessBaseline.latestDate
                      ? `${wellnessBaseline.latestDate} · ${wellnessBaseline.latestSleepSource ?? 'Intervals.icu'}`
                      : 'Synced via Intervals.icu'
                }
                accentColor="#6366f1"
                gauge={
                  wellnessBaseline.latestSleepHours != null
                    ? {
                        pct: Math.min(
                          100,
                          Math.round(
                            (wellnessBaseline.latestSleepHours / (profile.sleepNeedHours ?? 7.5)) *
                              100
                          )
                        ),
                        color:
                          wellnessBaseline.latestSleepHours >= (profile.sleepNeedHours ?? 7.5) * 0.95
                            ? '#10b981'
                            : wellnessBaseline.latestSleepHours >= 6.0
                              ? '#06b6d4'
                              : '#f59e0b',
                        centerLabel: `${Math.min(
                          100,
                          Math.round(
                            (wellnessBaseline.latestSleepHours / (profile.sleepNeedHours ?? 7.5)) *
                              100
                          )
                        )}%`,
                      }
                    : undefined
                }
                sparkline={{
                  values: spark28Sleep,
                  color: '#6366f1',
                  baseline: 7.5,
                  label: '28d',
                }}
                chartSelected={selectedChartMetrics.includes('sleep')}
                onToggleChartSelect={() => toggleChartMetric('sleep')}
                context={{
                  value: wellnessBaseline.latestSleepHours,
                  sleepScore: wellnessBaseline.latestSleepScore,
                  sleepAvg7d: wellnessBaseline.sleepAvg7d,
                  age: riderAge,
                  sex: profile.sex,
                }}
              />
            </>
          ) : (
            <>
              <MetricCard
                metricKey="atl"
                label="Fatigue (ATL)"
                value={period.endAtl != null ? period.endAtl.toFixed(1) : '—'}
                sublabel="7-day acute load"
                accentColor="#f43f5e"
                sparkline={{
                  values: spark28Atl,
                  color: '#f43f5e',
                  baseline: acuteLoad?.atlSeed ?? null,
                  label: '28d',
                }}
                chartSelected={selectedChartMetrics.includes('atl')}
                onToggleChartSelect={() => toggleChartMetric('atl')}
                context={{
                  value: period.endAtl,
                  ctl: period.endCtl,
                  atl: period.endAtl,
                  tsb: period.endTsb,
                  age: riderAge,
                  sex: profile.sex,
                }}
              />
              <MetricCard
                metricKey="tss"
                label="7-Day Load"
                value={acuteLoad ? `${Math.round(acuteLoad.tss7d)}` : Math.round(period.totalTss).toLocaleString('en-US')}
                sublabel={
                  acuteLoad
                    ? `${acuteLoad.loadRatio7d.toFixed(2)}× typical (${Math.round(acuteLoad.typicalWeeklyTss)} TSS)`
                    : `${period.rideCount} rides in range`
                }
                accentColor="#f97316"
                sparkline={{
                  values: spark28Tss,
                  color: '#f97316',
                  label: '28d',
                }}
                chartSelected={selectedChartMetrics.includes('load7d')}
                onToggleChartSelect={() => toggleChartMetric('load7d')}
                context={{
                  value: acuteLoad?.tss7d ?? period.totalTss,
                  tss: acuteLoad?.tss7d ?? period.totalTss,
                  durationSec: period.totalDurationSec,
                  normalizedPower: period.avgNormalizedPower,
                  intensityFactor: period.avgIntensityFactor,
                  ftpWatts: profile.ftpWatts,
                  age: riderAge,
                  sex: profile.sex,
                }}
              />
            </>
          )}
        </div>

        {/* Acute Load & Agreement Rule Strip (works reliably even while PMC is calibrating) */}
        {acuteLoad && (
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <div
              className={`rounded-2xl border bg-white p-3.5 shadow-xs dark:bg-slate-900/80 ${
                selectedChartMetrics.includes('load7d')
                  ? 'border-cyan-500/70 ring-2 ring-cyan-500/20 dark:border-cyan-400/70'
                  : 'border-slate-200/80 dark:border-slate-800/90'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => toggleChartMetric('load7d')}
                    aria-pressed={selectedChartMetrics.includes('load7d')}
                    title="Select 7-Day Load for Custom Chart"
                    className={`flex h-4 w-4 items-center justify-center rounded border transition ${
                      selectedChartMetrics.includes('load7d')
                        ? 'border-cyan-500 bg-cyan-500 text-white'
                        : 'border-slate-300 bg-slate-50 text-transparent hover:border-cyan-400 dark:border-slate-700 dark:bg-slate-950'
                    }`}
                  >
                    <Check className="h-2.5 w-2.5 stroke-[3]" />
                  </button>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    7-Day Load Ratio
                  </span>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    acuteLoad.loadRatioStatus === 'jeopardy'
                      ? 'bg-red-500/15 text-red-600 dark:text-red-400'
                      : acuteLoad.loadRatioStatus === 'spike'
                        ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                        : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {acuteLoad.loadRatioStatus === 'jeopardy'
                    ? 'Jeopardy (>1.5×)'
                    : acuteLoad.loadRatioStatus === 'spike'
                      ? 'Spike (>1.25×)'
                      : 'In Range'}
                </span>
              </div>
              <div className="mt-1.5 text-xl font-extrabold tabular-nums text-slate-900 dark:text-white">
                {acuteLoad.loadRatio7d.toFixed(2)}×
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                {Math.round(acuteLoad.tss7d)} TSS (rides + gym) ÷ {Math.round(acuteLoad.typicalWeeklyTss)} typical
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Foster Monotony &amp; Strain
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    acuteLoad.monotonyRisk
                      ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                      : 'bg-slate-500/15 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {acuteLoad.monotonyRisk ? 'Overreach Risk' : 'Varied'}
                </span>
              </div>
              <div className="mt-1.5 text-xl font-extrabold tabular-nums text-slate-900 dark:text-white">
                {acuteLoad.monotony7d.toFixed(2)}{' '}
                <span className="text-xs font-semibold text-slate-400">
                  · Strain {Math.round(acuteLoad.strain7d)}
                </span>
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Rest days lower monotony (flag &gt; 2.0 with high load)
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Hard-Day Density
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    acuteLoad.spacingViolations14d > 0
                      ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                      : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {acuteLoad.spacingViolations14d > 0
                    ? `${acuteLoad.spacingViolations14d}× <48h`
                    : 'Well Spaced'}
                </span>
              </div>
              <div className="mt-1.5 text-xl font-extrabold tabular-nums text-slate-900 dark:text-white">
                {acuteLoad.hardDays7d} <span className="text-xs font-semibold text-slate-400">/ 7d</span>{' '}
                · {acuteLoad.hardDays14d} <span className="text-xs font-semibold text-slate-400">/ 14d</span>
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Quality rides, TSS ≥ 90 &amp; leg strength
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Load × Wellness Check
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    acuteLoad.agreementState === 'systemic_critical'
                      ? 'bg-red-500/15 text-red-600 dark:text-red-400'
                      : acuteLoad.agreementState === 'peripheral_load'
                        ? 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400'
                        : acuteLoad.agreementState === 'caution_mixed'
                          ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                          : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {acuteLoad.agreementState === 'systemic_critical'
                    ? 'Systemic'
                    : acuteLoad.agreementState === 'peripheral_load'
                      ? 'Peripheral'
                      : acuteLoad.agreementState === 'caution_mixed'
                        ? 'Watch'
                        : 'Aligned'}
                </span>
              </div>
              <div className="mt-1.5 truncate text-sm font-extrabold text-slate-900 dark:text-white">
                {acuteLoad.agreementLabel}
              </div>
              <div className="mt-0.5 line-clamp-2 text-[11px] text-slate-500 dark:text-slate-400">
                {acuteLoad.agreementDetail}
              </div>
            </div>
          </div>
        )}
      </section>
      )}

      {/* ── 2) INTERVALS-STYLE SPLIT FITNESS, FATIGUE & FORM (PMC) ── */}
      {showLoadSection && (
        <FitnessChart
          pmc={overview?.pmc ?? []}
          workouts={workouts}
          prsByWorkoutId={overview?.prsByWorkoutId ?? {}}
          theme={theme}
          typicalWeeklyTss={acuteLoad?.typicalWeeklyTss ?? profile.typicalWeeklyTss}
          typicalWeeklyTssIsEstimate={acuteLoad?.typicalWeeklyTssIsEstimate}
          observedWeeklyTss={observedWeeklyTss}
          onSyncSeedToObserved={(val) => void handleSyncSeedToObserved(val)}
        />
      )}

      {/* ── 3) PERSONAL TREND COACH INSIGHTS (shown only in full view; Trends has dedicated Goals & Coaching tab) ── */}
      {!trendsOnly && <CoachingInsightsPanel report={overview?.coaching} />}

      {/* ── 4) AGE-GROUP BELL CURVES & PERIOD PHYSIOLOGY ── */}
      {showPowerSection && (
        <AgeGroupBellCurves
          profile={profile}
          allTimeMmp={overview?.allTimeMmp ?? []}
          targetWeightKg={overview?.goals?.targetWeightKg ?? null}
          units={units}
        />
      )}

      {showPowerSection && (
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Deep Analytics · Period Physiology, Zones, Power Curve &amp; Goals
          </h2>
        </div>

        {/* Period Summary & Load Intelligence Strip */}
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <MetricCard
            metricKey="tss"
            label="Period TSS"
            value={Math.round(period.totalTss).toLocaleString('en-US')}
            sublabel={
              period.rideCount > 0
                ? `${Math.round(period.totalTss / period.rideCount)} avg / ride · ${formatKj(period.totalWorkKj)}`
                : 'No rides in range'
            }
            accentColor="#f97316"
            context={{
              value: period.totalTss,
              tss: period.totalTss,
              durationSec: period.totalDurationSec,
              normalizedPower: period.avgNormalizedPower,
              intensityFactor: period.avgIntensityFactor,
              ftpWatts: profile.ftpWatts,
              age: riderAge,
              sex: profile.sex,
            }}
          />
          <MetricCard
            metricKey="eftp"
            label="Peak eFTP"
            value={period.peakEftp != null ? formatWatts(period.peakEftp) : '—'}
            sublabel={
              period.peakEftp != null
                ? `${(period.peakEftp / profile.weightKg).toFixed(2)} W/kg · FTP ${profile.ftpWatts} W`
                : `Current FTP ${profile.ftpWatts} W`
            }
            accentColor="#10b981"
            context={{
              value: period.peakEftp,
              ftpWatts: profile.ftpWatts,
              weightKg: profile.weightKg,
              best20mPower: period.peakEftp != null ? period.peakEftp / 0.95 : null,
            }}
          />
          <MetricCard
            metricKey="efficiency_factor"
            label="Avg EF"
            value={
              period.avgEfficiencyFactor != null
                ? period.avgEfficiencyFactor.toFixed(2)
                : '—'
            }
            sublabel={
              period.avgDecouplingPct != null
                ? period.avgDecouplingPct < 0
                  ? `Decoupling ${formatPercent(period.avgDecouplingPct)} (no drift)`
                  : `Decoupling ${formatPercent(period.avgDecouplingPct)}`
                : 'NP ÷ Avg HR'
            }
            accentColor="#22d3ee"
            context={{
              value: period.avgEfficiencyFactor,
              normalizedPower: period.avgNormalizedPower,
              avgHr: period.avgHr,
            }}
          />
          <MetricCard
            metricKey="vo2max"
            label="Est. VO2 Max"
            value={
              vo2Est
                ? `${vo2Est.isSubmaximalFloor ? '≥ ' : ''}${vo2Est.value.toFixed(1)}`
                : '—'
            }
            badge={
              vo2Rating
                ? { text: vo2Rating.tierLabel, color: vo2Rating.color }
                : undefined
            }
            sublabel={
              vo2Est
                ? `mL/kg/min · ${
                    vo2Est.source === '5m_power'
                      ? `${vo2Est.isSubmaximalFloor ? 'Submax floor · ' : ''}5m ${vo2Est.best5mWatts} W`
                      : vo2Est.sourceLabel
                  }`
                : 'Needs 5m power'
            }
            accentColor="#a855f7"
            context={{
              value: vo2Est?.value ?? null,
              best5mPower: vo2Est?.best5mWatts ?? null,
              vo2MaxSource: vo2Est?.source ?? null,
              ftpWatts: profile.ftpWatts,
              weightKg: profile.weightKg,
              maxHr: profile.maxHr,
              restingHr: profile.restingHr,
              age: riderAge,
              sex: profile.sex,
            }}
          />
        </div>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <MetricCard
            metricKey="acwr"
            label="ACWR (ATL ÷ CTL)"
            value={latestPmc?.acwr != null ? latestPmc.acwr.toFixed(2) : '—'}
            badge={acwrBadge}
            sublabel={
              latestPmc?.acwr != null
                ? 'Sweet spot 0.80–1.30 · Risk > 1.50'
                : 'Needs CTL ≥ 10 for stable ratio'
            }
            accentColor="#06b6d4"
            context={{
              value: latestPmc?.acwr ?? null,
              acwr: latestPmc?.acwr ?? null,
              ctl: latestPmc?.ctl ?? null,
              atl: latestPmc?.atl ?? null,
              age: riderAge,
              sex: profile.sex,
            }}
          />
          <MetricCard
            metricKey="ctl_ramp"
            label="CTL Ramp Rate"
            value={
              latestPmc?.ctlRampRate != null
                ? `${latestPmc.ctlRampRate > 0 ? '+' : ''}${latestPmc.ctlRampRate.toFixed(1)}`
                : '—'
            }
            badge={rampBadge}
            sublabel={`pts / wk (7-day ΔCTL · Cap ≤ ${rampLimit})`}
            accentColor="#3b82f6"
            context={{
              value: latestPmc?.ctlRampRate ?? null,
              ctlRampRate: latestPmc?.ctlRampRate ?? null,
              ctl: latestPmc?.ctl ?? null,
              age: riderAge,
              sex: profile.sex,
            }}
          />
          <MetricCard
            metricKey="recovery_time"
            label="Recovery Estimate"
            value={
              !recovery
                ? '—'
                : recovery.hoursToZeroTsb === 0
                  ? 'Fresh (0h)'
                  : `~${recovery.hoursToZeroTsb}h`
            }
            badge={recoveryBadge}
            sublabel={
              !recovery
                ? 'Needs PMC history'
                : recovery.hoursToZeroTsb === 0
                  ? `TSB ${recovery.currentTsb >= 0 ? '+' : ''}${recovery.currentTsb.toFixed(1)} · Ready to train`
                  : latestPmc?.isCalibrating || recovery.currentCtl < 15
                    ? `Acute ride recovery · click ? for math`
                    : `~${recovery.daysToZeroTsb.toFixed(1)}d to TSB ≥ 0 (click ? for math)`
            }
            accentColor="#10b981"
            context={{
              value: recovery?.hoursToZeroTsb ?? null,
              recoveryHours: recovery?.hoursToZeroTsb ?? null,
              recoveryFormula: recovery?.formulaSummary ?? null,
              ctl: recovery?.currentCtl ?? null,
              atl: recovery?.currentAtl ?? null,
              tsb: recovery?.currentTsb ?? null,
              age: riderAge,
              sex: profile.sex,
            }}
          />
          <MetricCard
            metricKey="w_prime_bal"
            label="Critical Power & W'"
            value={`${cpModel.cpWatts} W`}
            badge={
              cpModel.source === 'monod_fit'
                ? { text: `Monod R² ${cpModel.rSquared?.toFixed(2) ?? ''}`, color: '#8b5cf6' }
                : { text: 'FTP Fallback', color: '#64748b' }
            }
            sublabel={`W' ${(cpModel.wPrimeJoules / 1000).toFixed(1)} kJ tank · ${
              cpModel.source === 'monod_fit' ? `${cpModel.pointsUsed} MMP pts` : 'Needs max efforts'
            }`}
            accentColor="#8b5cf6"
            context={{
              value: 100,
              cpWatts: cpModel.cpWatts,
              wPrimeKj: Number((cpModel.wPrimeJoules / 1000).toFixed(1)),
              ftpWatts: profile.ftpWatts,
              age: riderAge,
              sex: profile.sex,
            }}
          />
        </div>
      </section>
      )}

      {/* Goals: Stronger · Fitter · Lighter (shown only in full view; Trends has dedicated Goals & Coaching tab) */}
      {!trendsOnly && <GoalsPanel goals={overview?.goals} units={units} />}

      {/* Dedicated Zone vs. Time Bar Charts (Power Z1–Z7 & HR Z1–Z5) */}
      {showPowerSection && (
      <ZoneTimeBarChart
        powerZones={period.powerZones}
        hrZones={period.hrZones}
        ftpWatts={profile.ftpWatts}
        lthr={profile.lthr}
        powerZoneDefs={profile.powerZones}
        hrZoneDefs={profile.hrZones}
        title="Time in Zone — Selected Timeline"
        subtitle={`Zone vs. Time breakdown across ${period.rideCount} ride${period.rideCount === 1 ? '' : 's'} (${period.startDate} → ${period.endDate})`}
      />
      )}

      {/* MMP Power Curve */}
      {showPowerSection && (
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Mean Maximal Power (MMP) &amp; Monod CP Fit
                </h2>
                <ChartInfoButton
                  title="Mean Maximal Power (MMP) & Monod CP Fit"
                  whatItShows="Your highest average power at every duration from 5 seconds to 3 hours, overlaid with the purple dotted Monod–Scherrer hyperbolic model: P(t) = CP + W′/t."
                  howToRead="Left side = sprint & anaerobic punch; middle (3m–20m) = VO2 max and threshold; right side = endurance durability. CP is your sustainable aerobic ceiling; W′ (kJ) is your finite anaerobic 'matchbook' above CP."
                  target="Include an occasional maximal 3–5m climb and 12–20m effort so the Monod curve locks onto your true CP & W′ instead of falling back to FTP."
                />
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                5s–3h peak curve · CP {cpModel.cpWatts} W, W&apos; {(cpModel.wPrimeJoules / 1000).toFixed(1)} kJ (
                {cpModel.source === 'monod_fit'
                  ? `Monod R² ${cpModel.rSquared?.toFixed(2)}${cpModel.confidence === 'indicative' ? ' · Indicative' : ''}`
                  : 'FTP fallback · Indicative'}
                )
              </p>
            </div>
            <div className="flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs dark:border-slate-700 dark:bg-slate-950">
              <button
                onClick={() => setMmpMode('watts')}
                className={`rounded-md px-2 py-0.5 font-semibold transition ${
                  mmpMode === 'watts'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Watts
              </button>
              <button
                onClick={() => setMmpMode('wkg')}
                className={`rounded-md px-2 py-0.5 font-semibold transition ${
                  mmpMode === 'wkg'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                W/kg
              </button>
            </div>
          </div>
          <ChartSeriesToggleBar
            items={[
              { key: 'period', label: 'Selected Period', color: '#f97316' },
              { key: 'allTime', label: 'All-Time Best', color: '#94a3b8', variant: 'dashed' },
              {
                key: 'monod',
                label: cpModel.source === 'monod_fit' ? "Monod CP + W'/t" : "CP/W' Model",
                color: '#8b5cf6',
                variant: 'dashed',
              },
            ]}
            visible={mmpVis}
            onToggle={(key) => toggleVis(setMmpVis, key)}
            onReset={() => setMmpVis(DEFAULT_MMP_VIS)}
            isCustomized={isVisCustomized(mmpVis, DEFAULT_MMP_VIS)}
            className="mb-2"
          />
          <EChart option={mmpOption} className="h-[320px] w-full" />
        </div>
      </section>
      )}

      {/* Weekly Zones, EF Trend & Weekly Totals Dashboard */}
      {showLoadSection && (
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Weekly Totals, Zone 2 Hours &amp; Aerobic Efficiency
              </h2>
              <ChartInfoButton
                title="Weekly Totals, Zone 2 Hours & EF"
                whatItShows="Stacks your weekly riding hours by Coggan Power Zone (Z1–Z7), overlays weekly average Efficiency Factor (cyan line), and summarizes weekly Zone 2 hours, TSS, distance, climbing, drift, and peak eFTP below."
                howToRead="Tall blue bars (Z2) with a gradually rising cyan EF line mean your aerobic engine is getting stronger at the same heart rate."
                target="Aim for 70–80% of weekly cycling time in easy Z1/Z2, steadily building weekly Zone 2 hours before adding more intensity."
              />
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Hours per week in Coggan Z1–Z7 overlaid with weekly average Efficiency Factor (EF)
            </p>
          </div>
          {weeklyRowsDesc.length > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-500/15 px-3 py-1 text-xs font-bold text-blue-600 dark:text-blue-300">
              Latest Week Z2: {currentWeekZ2Hours.toFixed(2)} hrs
            </span>
          )}
        </div>
        <ChartSeriesToggleBar
          items={WEEKLY_TOGGLE_ITEMS}
          visible={weeklyVis}
          onToggle={(key) => toggleVis(setWeeklyVis, key)}
          onReset={() => setWeeklyVis(DEFAULT_WEEKLY_VIS)}
          isCustomized={isVisCustomized(weeklyVis, DEFAULT_WEEKLY_VIS)}
          className="mb-2"
        />
        <EChart option={weeklyOption} className="h-[280px] w-full" />

        {weeklyRowsDesc.length > 0 && (
          <div className="mt-4 overflow-x-auto border-t border-slate-200/80 pt-4 dark:border-slate-800">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="py-2 pr-3">Week Of</th>
                  <th className="px-2.5 py-2 text-right">Rides</th>
                  <th className="px-2.5 py-2 text-right">Total Time</th>
                  <th className="px-2.5 py-2 text-right text-blue-600 dark:text-blue-400">Zone 2</th>
                  <th className="px-2.5 py-2 text-right">TSS</th>
                  <th className="px-2.5 py-2 text-right">kcal</th>
                  <th className="px-2.5 py-2 text-right">Distance</th>
                  <th className="px-2.5 py-2 text-right">Climb</th>
                  <th className="px-2.5 py-2 text-right">Avg EF</th>
                  <th className="px-2.5 py-2 text-right">Avg Drift</th>
                  <th className="py-2 pl-2.5 text-right">Peak eFTP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800/70">
                {weeklyRowsDesc.slice(0, 12).map((w) => (
                  <tr
                    key={w.weekStart}
                    className="transition hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                  >
                    <td className="py-2 pr-3 font-semibold text-slate-900 dark:text-white">
                      {w.weekStart}
                    </td>
                    <td className="px-2.5 py-2 text-right text-slate-600 dark:text-slate-300">
                      {w.rideCount}
                    </td>
                    <td className="px-2.5 py-2 text-right font-medium text-slate-800 dark:text-slate-200">
                      {formatDuration(w.durationSec)}
                    </td>
                    <td className="px-2.5 py-2 text-right">
                      <span className="inline-block rounded-md bg-blue-500/15 px-2 py-0.5 font-bold text-blue-600 dark:text-blue-300">
                        {w.z2Hours.toFixed(2)}h
                      </span>
                    </td>
                    <td className="px-2.5 py-2 text-right font-bold text-orange-600 dark:text-orange-400">
                      {Math.round(w.tss)}
                    </td>
                    <td className="px-2.5 py-2 text-right font-semibold text-slate-700 dark:text-slate-200">
                      {w.totalKcal > 0 ? w.totalKcal.toLocaleString('en-US') : '—'}
                    </td>
                    <td className="px-2.5 py-2 text-right text-slate-600 dark:text-slate-300">
                      {formatDistance(w.distanceM, units)}
                    </td>
                    <td className="px-2.5 py-2 text-right text-slate-600 dark:text-slate-300">
                      {formatElevation(w.elevationGainM, units)}
                    </td>
                    <td className="px-2.5 py-2 text-right font-medium text-cyan-600 dark:text-cyan-400">
                      {w.avgEf != null ? w.avgEf.toFixed(2) : '—'}
                    </td>
                    <td className="px-2.5 py-2 text-right">
                      {w.avgDecoupling != null ? (
                        <span
                          className={
                            w.avgDecoupling <= 5
                              ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                              : w.avgDecoupling <= 8
                                ? 'font-semibold text-amber-600 dark:text-amber-400'
                                : 'font-semibold text-rose-600 dark:text-rose-400'
                          }
                        >
                          {formatPercent(w.avgDecoupling)}
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-2 pl-2.5 text-right font-semibold text-emerald-600 dark:text-emerald-400">
                      {w.peakEftp != null ? formatWatts(w.peakEftp) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      )}

      {/* Aerobic Decoupling & eFTP Trend + Estimated VO2 Max Trend */}
      {showPowerSection && (decouplingEftpPoints.length > 0 || vo2TrendPoints.length > 0) && (
        <section
          className={`grid grid-cols-1 gap-6 ${
            decouplingEftpPoints.length > 0 && vo2TrendPoints.length > 0 ? 'lg:grid-cols-2' : ''
          }`}
        >
          {decouplingEftpPoints.length > 0 && (
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                      Aerobic Decoupling (Pa:Hr) &amp; eFTP Trend
                    </h2>
                    <ChartInfoButton
                      title="Aerobic Decoupling (Pa:Hr) & eFTP Trend"
                      whatItShows="Compares first-half vs. second-half Efficiency Factor on each ride (bars, % cardiac drift) alongside your per-ride estimated FTP (orange line)."
                      howToRead="Lower bars mean your heart rate stayed steadier for the same watts in the second half. Green bars (≤ 5%) indicate strong aerobic endurance; amber/red bars mean HR drifted upward from fatigue, heat, or starting too fast."
                      target="Keep steady endurance rides ≤ 5% decoupling while watching the orange eFTP line trend upward over months."
                    />
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Cardiac drift per ride (&le; 5% green = strong aerobic base) overlaid with ride eFTP (W)
                  </p>
                </div>
              </div>
              <ChartSeriesToggleBar
                items={DECOUPLING_TOGGLE_ITEMS}
                visible={decouplingVis}
                onToggle={(key) => toggleVis(setDecouplingVis, key)}
                onReset={() => setDecouplingVis(DEFAULT_DECOUPLING_VIS)}
                isCustomized={isVisCustomized(decouplingVis, DEFAULT_DECOUPLING_VIS)}
                className="mb-2"
              />
              <EChart option={decouplingEftpOption} className="h-[260px] w-full" />
            </div>
          )}

          {vo2TrendPoints.length > 0 && (
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                      Estimated VO2 Max Trend Over Time
                    </h2>
                    <ChartInfoButton
                      title="Estimated VO2 Max Trend Over Time"
                      whatItShows="Plots your 42-day rolling peak estimated cycling VO2 max (purple line, mL/kg/min) derived from your best 5-minute power, alongside individual ride estimates (blue dots) and age- & sex-graded reference lines."
                      howToRead="Easy Zone 2 rides naturally produce lower blue dots because you aren't riding all-out for 5 minutes — the purple 42-day peak line tracks your true aerobic ceiling."
                      target="Maintain or gradually lift the purple line with consistent Zone 2 volume plus one brisk 3–5 minute effort every 7–10 days."
                    />
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    42-day rolling peak aerobic ceiling (purple) vs. per-ride 5-min power estimates (blue)
                    {vo2Rating ? ` · ${vo2Rating.ageGroupLabel}` : ''}
                  </p>
                </div>
                {vo2Rating && vo2Est && (
                  <span
                    className="rounded-full px-2.5 py-0.5 text-xs font-bold"
                    style={{
                      backgroundColor: `${vo2Rating.color}22`,
                      color: vo2Rating.color,
                    }}
                  >
                    {vo2Est.value.toFixed(1)} ({vo2Rating.tierLabel})
                  </span>
                )}
              </div>
              <ChartSeriesToggleBar
                items={VO2_TOGGLE_ITEMS}
                visible={vo2Vis}
                onToggle={(key) => toggleVis(setVo2Vis, key)}
                onReset={() => setVo2Vis(DEFAULT_VO2_VIS)}
                isCustomized={isVisCustomized(vo2Vis, DEFAULT_VO2_VIS)}
                className="mb-2"
              />
              <EChart option={vo2TrendOption} className="h-[260px] w-full" />
            </div>
          )}
        </section>
      )}

      {/* Sleep & Overnight HRV Trend (when synced from Intervals.icu) */}
      {showLoadSection && wellnessEntries.length > 0 && (
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Overnight Sleep &amp; HRV Recovery Trend
                </h2>
                <ChartInfoButton
                  title="Overnight Sleep & HRV Recovery Trend"
                  whatItShows="Plots watch-estimated sleep duration (indigo bars, hours) alongside overnight HRV rMSSD (green line, ms) and your shaded personal 30-day baseline band. Use the toggles below to overlay Overnight RHR, Daily TSS, or Form (TSB), or hide elements to declutter."
                  howToRead="Sitting inside or above your 30-day shaded baseline reflects strong parasympathetic (vagal) recovery. Overlaying Daily TSS or Form (TSB) reveals how hard rides affect your next-morning HRV, RHR, and sleep — and how quickly you rebound."
                  target="Watch for steady 7-day sleep averages (~7–8h) and HRV trending steady or gently upward alongside a calm resting HR."
                />
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Suunto wellness synced via Intervals.icu · Toggle overlays to compare Sleep &amp; HRV against RHR, Daily TSS, or Form (TSB)
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={syncingWellnessTrend}
                onClick={() => void handleSyncIntervalsFromTrend()}
                className="rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-bold text-white transition hover:bg-indigo-500 disabled:opacity-50"
              >
                {syncingWellnessTrend ? 'Syncing…' : 'Sync Intervals.icu'}
              </button>
              <Link
                to="/profile"
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-600 transition hover:border-indigo-500/50 hover:text-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
              >
                Sync Settings
              </Link>
            </div>
          </div>
          <ChartSeriesToggleBar
            items={WELLNESS_TOGGLE_ITEMS}
            visible={wellnessVis}
            onToggle={(key) => toggleVis(setWellnessVis, key)}
            onReset={() => setWellnessVis(DEFAULT_WELLNESS_VIS)}
            isCustomized={isVisCustomized(wellnessVis, DEFAULT_WELLNESS_VIS)}
            className="mb-2"
          />
          <EChart option={wellnessOption} className="h-[260px] w-full" />

          {/* Recovery vs. On-Bike Performance Comparison */}
          {overview?.wellness?.performanceComparison &&
            overview.wellness.performanceComparison.pairedRideCount > 0 && (
              <div className="mt-4 border-t border-slate-200/80 pt-4 dark:border-slate-800">
                {overview.wellness.performanceComparison.ready ? (
                  <div>
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                        Morning Recovery vs. On-Bike Output
                      </h3>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        {overview.wellness.performanceComparison.pairedRideCount} rides paired with morning wellness
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      {(
                        [
                          {
                            title: 'Well-Rested Mornings',
                            subtitle: 'Sleep ≥ 6.5h & HRV in/above baseline',
                            accent:
                              'border-emerald-500/25 bg-emerald-500/[0.05] dark:border-emerald-500/20 dark:bg-emerald-500/[0.06]',
                            badgeClass:
                              'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
                            bucket: overview.wellness.performanceComparison.wellRested,
                          },
                          {
                            title: 'Shorter Sleep / Lower HRV Mornings',
                            subtitle: 'Sleep < 6.5h or HRV below baseline',
                            accent:
                              'border-amber-500/25 bg-amber-500/[0.05] dark:border-amber-500/20 dark:bg-amber-500/[0.06]',
                            badgeClass: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
                            bucket: overview.wellness.performanceComparison.lowerRecovery,
                          },
                        ] as const
                      ).map((group) => (
                        <div
                          key={group.title}
                          className={`rounded-xl border p-3 ${group.accent}`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <div>
                              <div className="text-xs font-bold text-slate-900 dark:text-white">
                                {group.title}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {group.subtitle}
                              </div>
                            </div>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${group.badgeClass}`}
                            >
                              {group.bucket.rideCount} rides
                            </span>
                          </div>
                          <div className="mt-2.5 grid grid-cols-3 gap-2 text-center tabular-nums">
                            <div className="rounded-lg bg-white/75 px-2 py-1.5 dark:bg-slate-900/70">
                              <div className="text-[10px] font-semibold uppercase text-slate-500 dark:text-slate-400">
                                Avg EF
                              </div>
                              <div className="text-sm font-bold text-slate-900 dark:text-white">
                                {group.bucket.avgEf != null ? group.bucket.avgEf.toFixed(2) : '—'}
                              </div>
                            </div>
                            <div className="rounded-lg bg-white/75 px-2 py-1.5 dark:bg-slate-900/70">
                              <div className="text-[10px] font-semibold uppercase text-slate-500 dark:text-slate-400">
                                Avg Drift
                              </div>
                              <div className="text-sm font-bold text-slate-900 dark:text-white">
                                {group.bucket.avgDecouplingPct != null
                                  ? group.bucket.avgDecouplingPct < 0
                                    ? `${group.bucket.avgDecouplingPct.toFixed(1)}% (no drift)`
                                    : `${group.bucket.avgDecouplingPct.toFixed(1)}%`
                                  : '—'}
                              </div>
                            </div>
                            <div className="rounded-lg bg-white/75 px-2 py-1.5 dark:bg-slate-900/70">
                              <div className="text-[10px] font-semibold uppercase text-slate-500 dark:text-slate-400">
                                Avg RPE
                              </div>
                              <div className="text-sm font-bold text-slate-900 dark:text-white">
                                {group.bucket.avgRpe != null ? `${group.bucket.avgRpe.toFixed(1)}/10` : '—'}
                              </div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                    {overview.wellness.performanceComparison.takeaway && (
                      <p className="mt-2.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                        <strong className="font-semibold text-slate-800 dark:text-slate-100">
                          Takeaway:
                        </strong>{' '}
                        {overview.wellness.performanceComparison.takeaway}
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    <strong className="font-semibold text-slate-700 dark:text-slate-300">
                      Morning Recovery vs. On-Bike Output:
                    </strong>{' '}
                    {overview.wellness.performanceComparison.pairedRideCount} paired ride
                    {overview.wellness.performanceComparison.pairedRideCount === 1 ? '' : 's'} in
                    this window — once you have at least 2 rides after well-rested mornings and 2
                    after shorter-sleep/lower-HRV mornings, VeloLab will compare your Avg EF,
                    Cardiac Drift, and RPE side by side.
                  </p>
                )}
              </div>
            )}
        </section>
      )}

      {/* Searchable / Filterable Workout Feed */}
      {!trendsOnly && (
      <section
        id="workout-feed"
        className="scroll-mt-20 rounded-2xl border border-slate-200/80 bg-white shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 px-5 py-4 dark:border-slate-800">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Workout Feed
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {workouts.length} {workouts.length === 1 ? 'activity' : 'activities'} matching current filters · Click any ride to inspect 1Hz telemetry
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search rides or routes…"
                className="w-52 rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-orange-500 focus:outline-hidden dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>

            <select
              value={workoutType}
              onChange={(e) => setWorkoutType(e.target.value as WorkoutType | '')}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-orange-500 focus:outline-hidden dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              <option value="">All Types</option>
              {WORKOUT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {WORKOUT_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </div>
        </div>

        {workouts.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-500 dark:text-slate-400">
            No workouts match your current date range or filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="px-5 py-3">Ride</th>
                  <th className="px-3 py-3">Type</th>
                  <th className="px-3 py-3 text-right">Duration</th>
                  <th className="px-3 py-3 text-right">Distance</th>
                  <th className="px-3 py-3 text-right">Elev</th>
                  <th className="px-3 py-3 text-right">Avg / NP</th>
                  <th className="px-3 py-3 text-right">HR</th>
                  <th className="px-3 py-3 text-right">TSS</th>
                  <th className="px-3 py-3 text-right">Draft</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {workouts.map((w) => {
                  const prs = prsByWorkoutId[w.id] ?? [];
                  const typeColor = WORKOUT_TYPE_COLORS[w.workoutType];
                  return (
                    <tr
                      key={w.id}
                      className="group transition hover:bg-slate-50/90 dark:hover:bg-slate-800/40"
                    >
                      <td className="px-5 py-3.5">
                        <Link to={`/workouts/${w.id}`} className="block">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-slate-900 group-hover:text-orange-500 dark:text-white dark:group-hover:text-orange-400">
                              {w.title}
                            </span>
                            {w.isDemo && (
                              <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                                Demo
                              </span>
                            )}
                            {w.isCroppedSubset && (
                              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-amber-600 dark:text-amber-400">
                                Cropped
                              </span>
                            )}
                            {prs.slice(0, 2).map((pr) => (
                              <span
                                key={pr.key}
                                title={`All-Time PR: ${pr.label} (${pr.value} ${pr.unit})`}
                                className="inline-flex items-center gap-0.5 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-600 dark:text-amber-300"
                              >
                                <Award className="h-3 w-3" />
                                {pr.label}
                              </span>
                            ))}
                            {prs.length > 2 && (
                              <span className="text-[10px] font-semibold text-amber-500">
                                +{prs.length - 2} PRs
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            {formatShortDate(w.startedAt)}
                            {w.routeName ? ` · ${w.routeName}` : ''}
                          </div>
                        </Link>
                      </td>
                      <td className="px-3 py-3.5">
                        <span
                          className="inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold"
                          style={{ backgroundColor: `${typeColor}20`, color: typeColor }}
                        >
                          {WORKOUT_TYPE_LABELS[w.workoutType]}
                        </span>
                      </td>
                      <td className="px-3 py-3.5 text-right text-xs font-medium tabular-nums text-slate-700 dark:text-slate-200">
                        {formatDuration(w.durationSec)}
                      </td>
                      <td className="px-3 py-3.5 text-right text-xs font-medium tabular-nums text-slate-700 dark:text-slate-200">
                        {formatDistance(w.distanceM, units)}
                      </td>
                      <td className="px-3 py-3.5 text-right text-xs tabular-nums text-slate-600 dark:text-slate-300">
                        {formatElevation(w.elevationGainM, units)}
                      </td>
                      <td className="px-3 py-3.5 text-right text-xs tabular-nums">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {w.avgPower != null ? `${Math.round(w.avgPower)} W` : '—'}
                        </span>
                        {w.normalizedPower != null && (
                          <span className="ml-1 text-slate-400">
                            / {Math.round(w.normalizedPower)}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3.5 text-right text-xs tabular-nums text-rose-500 dark:text-rose-400">
                        {w.avgHr != null ? `${Math.round(w.avgHr)} bpm` : '—'}
                      </td>
                      <td className="px-3 py-3.5 text-right text-xs font-bold tabular-nums text-orange-600 dark:text-orange-400">
                        {w.loadOverrideTss != null ? (
                          <span
                            className="text-cyan-700 dark:text-cyan-300"
                            title={`Corrected load (recorded ${w.tss != null ? Math.round(w.tss) : 0} TSS): ${w.loadOverrideReason ?? ''}`}
                          >
                            {Math.round(w.loadOverrideTss)}
                            <span className="ml-1 text-[10px] font-medium text-slate-400">
                              (rec {w.tss != null ? Math.round(w.tss) : 0})
                            </span>
                          </span>
                        ) : w.tss != null ? (
                          Math.round(w.tss)
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-3 py-3.5 text-right text-xs tabular-nums text-cyan-600 dark:text-cyan-400">
                        {w.draftStats.hasDraft && w.draftStats.avgDraftPct != null ? (
                          <span className="inline-flex items-center gap-0.5">
                            <Wind className="h-3 w-3" />
                            {w.draftStats.avgDraftPct.toFixed(0)}%
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <Link
                            to={`/workouts/${w.id}`}
                            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-orange-500/15 hover:text-orange-500"
                            title="Inspect telemetry"
                          >
                            <ChevronRight className="h-4 w-4" />
                          </Link>
                          <button
                            onClick={(e) => handleDeleteWorkout(e, w.id, w.title)}
                            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-red-500/15 hover:text-red-500"
                            title="Delete ride"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      )}
    </div>
  );
};
