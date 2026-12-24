import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type * as echarts from 'echarts';
import type { EChartsOption } from 'echarts';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Crosshair,
  Edit3,
  Layers,
  Loader2,
  MapPin,
  Mountain,
  Save,
  Trash2,
  Wind,
  X,
} from 'lucide-react';
import {
  WORKOUT_TYPES,
  ageFromBirthYear,
  convertElevation,
  convertWeight,
  elevationUnit,
  estimateVo2Max,
  estimateWorkoutCalories,
  evaluateVo2Max,
  formatBpm,
  formatClockDuration,
  formatDistance,
  formatDuration,
  formatElevation,
  formatKj,
  formatPace,
  formatPercent,
  formatRpm,
  formatSpeed,
  formatWatts,
  weightUnit,
  type LoadOverrideSource,
  type MmpPoint,
  type MonodCpModel,
  type PersonalRecord,
  type ProfileSnapshot,
  type RideCpMetrics,
  type RideReport,
  type SegmentAnalytics,
  type StrengthExercise,
  type StrengthVolumeLoadEstimate,
  type WorkoutLap,
  type WorkoutLoadSuggestion,
  type WorkoutStreams,
  type WorkoutSummary,
  type WorkoutType,
} from '@velolab/shared';
import { api } from '../api';
import { ChartInfoButton } from '../components/ChartInfoButton';
import { EChart } from '../components/EChart';
import { MetricCard } from '../components/MetricCard';
import { RideReportPanel } from '../components/RideReportPanel';
import {
  MUSCLE_GROUP_COLORS,
  MUSCLE_GROUP_LABELS,
  StrengthExerciseEditor,
  computeExerciseVolumeKg,
  computeTotalVolumeKg,
  countTotalSets,
  formatExerciseSetsSummary,
} from '../components/StrengthExerciseEditor';
import { WorkoutRouteMap } from '../components/WorkoutRouteMap';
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

const RPE_DESCRIPTIONS: Record<number, string> = {
  1: 'Very Easy',
  2: 'Easy',
  3: 'Light',
  4: 'Moderate-',
  5: 'Moderate',
  6: 'Moderate+',
  7: 'Hard',
  8: 'Very Hard',
  9: 'Severe',
  10: 'Maximal',
};

export const WorkoutPreviewPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { units, theme, refreshData } = useApp();

  const [workout, setWorkout] = useState<WorkoutSummary | null>(null);
  const [allWorkoutsList, setAllWorkoutsList] = useState<WorkoutSummary[]>([]);
  const [profile, setProfile] = useState<ProfileSnapshot | null>(null);
  const [laps, setLaps] = useState<WorkoutLap[]>([]);
  const [prs, setPrs] = useState<PersonalRecord[]>([]);
  const [allTimeMmp, setAllTimeMmp] = useState<MmpPoint[]>([]);
  const [cpModel, setCpModel] = useState<MonodCpModel | null>(null);
  const [cpMetrics, setCpMetrics] = useState<RideCpMetrics | null>(null);
  const [rideReport, setRideReport] = useState<RideReport | null>(null);
  const [wBalPct, setWBalPct] = useState<Array<number | null>>([]);
  const [streams, setStreams] = useState<WorkoutStreams | null>(null);
  const [pointMeta, setPointMeta] = useState<{ shown: number; total: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Stream channel toggles
  const [showPower, setShowPower] = useState(true);
  const [showHr, setShowHr] = useState(true);
  const [showElevation, setShowElevation] = useState(true);
  const [showDraft, setShowDraft] = useState(true);
  const [showWBal, setShowWBal] = useState(false);
  const [showCadence, setShowCadence] = useState(false);

  // MapLibre <-> ECharts cursor sync + Brush-to-Inspect
  const chartInstanceRef = useRef<echarts.ECharts | null>(null);
  const [cursorIndex, setCursorIndex] = useState<number | null>(null);
  const [brushMode, setBrushMode] = useState(false);
  const [brushIndexRange, setBrushIndexRange] = useState<[number, number] | null>(null);
  const [segmentStats, setSegmentStats] = useState<SegmentAnalytics | null>(null);
  const [segmentLoading, setSegmentLoading] = useState(false);

  // Editable Workout Journal state
  const [editingJournal, setEditingJournal] = useState(false);
  const [savingJournal, setSavingJournal] = useState(false);
  const [journalSavedToast, setJournalSavedToast] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftType, setDraftType] = useState<WorkoutType>('endurance');
  const [draftRouteName, setDraftRouteName] = useState('');
  const [draftRpe, setDraftRpe] = useState<number | null>(null);
  const [draftNotes, setDraftNotes] = useState('');
  const [editingExercises, setEditingExercises] = useState(false);
  const [draftExercises, setDraftExercises] = useState<StrengthExercise[]>([]);
  const [savingExercises, setSavingExercises] = useState(false);

  // Non-destructive Load Correction state (Feature 1 & 2)
  const [volumeEstimate, setVolumeEstimate] = useState<StrengthVolumeLoadEstimate | null>(null);
  const [loadSuggestion, setLoadSuggestion] = useState<WorkoutLoadSuggestion | null>(null);
  const [editingLoad, setEditingLoad] = useState(false);
  const [showCorrectionReason, setShowCorrectionReason] = useState(false);
  const [draftLoadTss, setDraftLoadTss] = useState('');
  const [draftLoadDurationMin, setDraftLoadDurationMin] = useState('');
  const [draftLoadSource, setDraftLoadSource] = useState<LoadOverrideSource>('manual');
  const [draftLoadReason, setDraftLoadReason] = useState('');
  const [helperRpe, setHelperRpe] = useState<number | null>(null);
  const [manualTssMode, setManualTssMode] = useState(false);
  const [savingLoad, setSavingLoad] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'summary' | 'charts' | 'journal'>('summary');

  useEffect(() => {
    const workoutId = Number(id);
    if (!Number.isFinite(workoutId) || workoutId <= 0) {
      setError('Invalid workout ID');
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setBrushIndexRange(null);
    setSegmentStats(null);
    setCursorIndex(null);

    Promise.all([
      api.getWorkout(workoutId, units),
      api.getWorkoutStreams(workoutId, 2400),
      api.listWorkouts({}),
    ])
      .then(([detail, streamRes, listRes]) => {
        if (cancelled) return;
        setWorkout(detail.workout);
        setAllWorkoutsList(listRes.workouts);
        setProfile(detail.profile);
        setLaps(detail.laps);
        setPrs(detail.prs);
        setAllTimeMmp(detail.allTimeMmp);
        setCpModel(detail.cpModel ?? streamRes.cpModel ?? null);
        setCpMetrics(detail.cpMetrics ?? streamRes.cpMetrics ?? null);
        setRideReport(detail.rideReport ?? null);
        setWBalPct(streamRes.wBalPct ?? []);
        const minWBal = detail.cpMetrics?.minWBalPct ?? streamRes.cpMetrics?.minWBalPct ?? null;
        setShowWBal(minWBal != null && minWBal < 98);
        setStreams(streamRes.streams);
        setPointMeta({
          shown: streamRes.pointCount,
          total: streamRes.originalPointCount,
        });
        setDraftTitle(detail.workout.title);
        setDraftType(detail.workout.workoutType);
        setDraftRouteName(detail.workout.routeName ?? '');
        setDraftRpe(detail.workout.rpe);
        setDraftNotes(detail.workout.notes ?? '');
        setDraftExercises(detail.workout.strengthExercises ?? []);
        setVolumeEstimate(detail.volumeEstimate ?? null);
        setLoadSuggestion(detail.loadSuggestion ?? null);
        setDraftLoadTss(
          detail.workout.loadOverrideTss != null ? String(detail.workout.loadOverrideTss) : ''
        );
        setDraftLoadDurationMin(
          detail.workout.loadOverrideDurationSec != null
            ? String(Math.round(detail.workout.loadOverrideDurationSec / 60))
            : ''
        );
        setDraftLoadSource(detail.workout.loadOverrideSource ?? 'manual');
        setDraftLoadReason(detail.workout.loadOverrideReason ?? '');
        setHelperRpe(detail.workout.rpe);
        setManualTssMode(detail.workout.loadOverrideSource === 'manual' && detail.workout.loadOverrideTss != null);
        setEditingLoad(false);
        setLoadError(null);
        setActiveTab('summary');
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Failed to load workout');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [id, units]);

  // Toggle ECharts horizontal brush cursor when brushMode changes
  useEffect(() => {
    const chart = chartInstanceRef.current;
    if (!chart) return;
    chart.dispatchAction({
      type: 'takeGlobalCursor',
      key: 'brush',
      brushOption: {
        brushType: brushMode ? 'lineX' : false,
        brushMode: 'single',
      },
    });
  }, [brushMode]);

  const clearBrush = useCallback(() => {
    setBrushIndexRange(null);
    setSegmentStats(null);
    chartInstanceRef.current?.dispatchAction({
      type: 'brush',
      areas: [],
    });
  }, []);

  const handleDelete = async () => {
    if (!workout) return;
    if (!window.confirm(`Delete "${workout.title}"? This cannot be undone.`)) return;
    await api.deleteWorkout(workout.id);
    refreshData();
    navigate('/');
  };

  const handleRefreshSuggestion = async (nextDurationMin?: number | null, nextRpe?: number | null) => {
    if (!workout) return;
    try {
      const res = await api.getWorkoutLoadSuggestion(workout.id, {
        durationMin: nextDurationMin,
        rpe: nextRpe,
        units,
      });
      setLoadSuggestion(res.suggestion);
    } catch {
      // Ignore transient suggestion refresh errors
    }
  };

  const handleSaveLoadCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workout) return;
    setLoadError(null);
    const resolvedTss = manualTssMode
      ? Number(draftLoadTss)
      : loadSuggestion?.suggestedTss != null
        ? Math.round(loadSuggestion.suggestedTss * 10) / 10
        : Number(draftLoadTss);
    if (!Number.isFinite(resolvedTss) || resolvedTss < 0 || resolvedTss > 600) {
      setLoadError('Select how hard the session felt (RPE) so VeloLab can calculate the load, or enter TSS manually.');
      return;
    }
    const durMin = draftLoadDurationMin.trim() ? Number(draftLoadDurationMin) : null;
    if (durMin !== null && (!Number.isFinite(durMin) || durMin < 1 || durMin > 1440)) {
      setLoadError('Actual duration must be between 1 and 1,440 minutes.');
      return;
    }
    if (!draftLoadReason.trim()) {
      setLoadError('Please include a brief reason for the correction.');
      return;
    }
    const resolvedSource: LoadOverrideSource = manualTssMode
      ? 'manual'
      : (loadSuggestion?.source ?? draftLoadSource);
    setSavingLoad(true);
    try {
      const res = await api.saveWorkoutLoadOverride(workout.id, {
        loadOverrideTss: resolvedTss,
        loadOverrideDurationSec: durMin != null ? Math.round(durMin * 60) : null,
        loadOverrideSource: resolvedSource,
        loadOverrideReason: draftLoadReason.trim(),
      });
      setWorkout(res.workout);
      setEditingLoad(false);
      setShowCorrectionReason(true);
      refreshData();
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to save corrected load');
    } finally {
      setSavingLoad(false);
    }
  };

  const handleRemoveLoadCorrection = async () => {
    if (!workout) return;
    setSavingLoad(true);
    setLoadError(null);
    try {
      const res = await api.clearWorkoutLoadOverride(workout.id);
      setWorkout(res.workout);
      setDraftLoadTss('');
      setDraftLoadDurationMin('');
      setDraftLoadReason('');
      setDraftLoadSource('manual');
      setEditingLoad(false);
      setShowCorrectionReason(false);
      refreshData();
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to remove correction');
    } finally {
      setSavingLoad(false);
    }
  };

  const handleDismissHrWarning = async () => {
    if (!workout) return;
    setSavingLoad(true);
    try {
      const res = await api.dismissWorkoutHrWarning(workout.id, true);
      setWorkout(res.workout);
      setVolumeEstimate((prev) =>
        prev ? { ...prev, hrLooksTruncated: false, hrWarning: null } : null
      );
      refreshData();
    } finally {
      setSavingLoad(false);
    }
  };

  const handleSaveJournal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workout) return;
    setSavingJournal(true);
    try {
      const payload: {
        title: string;
        workoutType?: WorkoutType;
        routeName: string | null;
        rpe: number | null;
        notes: string | null;
      } = {
        title: draftTitle.trim() || workout.title,
        routeName: draftRouteName.trim() || null,
        rpe: draftRpe,
        notes: draftNotes.trim() || null,
      };
      if (draftType !== workout.workoutType || workout.workoutTypeManual) {
        payload.workoutType = draftType;
      }
      const res = await api.updateWorkoutJournal(workout.id, payload);
      setWorkout(res.workout);
      setEditingJournal(false);
      setJournalSavedToast(true);
      setTimeout(() => setJournalSavedToast(false), 2500);
      refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save journal');
    } finally {
      setSavingJournal(false);
    }
  };

  const handleSaveExercises = async (returnToList = false) => {
    if (!workout) return;
    setSavingExercises(true);
    try {
      const cleaned = draftExercises.filter((ex) => ex.name.trim().length > 0);
      const res = await api.updateWorkoutJournal(workout.id, {
        strengthExercises: cleaned,
      });
      setWorkout(res.workout);
      setDraftExercises(res.workout.strengthExercises);
      setEditingExercises(false);
      setJournalSavedToast(true);
      setTimeout(() => setJournalSavedToast(false), 2500);
      refreshData();
      if (returnToList) {
        navigate('/cross-training');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save exercises');
    } finally {
      setSavingExercises(false);
    }
  };

  // ECharts event listeners for cursor sync & Brush-to-Inspect
  const telemetryEvents = useMemo(() => {
    return {
      updateAxisPointer: (params: unknown) => {
        const p = params as { axesInfo?: Array<{ value?: number }> };
        const val = p.axesInfo?.[0]?.value;
        if (typeof val === 'number' && Number.isFinite(val)) {
          setCursorIndex(Math.round(val));
        }
      },
      globalout: () => {
        setCursorIndex(null);
      },
      brushEnd: (params: unknown) => {
        if (!workout || !streams) return;
        const p = params as {
          areas?: Array<{ coordRange?: [number, number] }>;
        };
        const range = p.areas?.[0]?.coordRange;
        if (!range || range.length < 2) return;
        const i0 = Math.max(0, Math.min(streams.elapsedSec.length - 1, Math.round(range[0])));
        const i1 = Math.max(0, Math.min(streams.elapsedSec.length - 1, Math.round(range[1])));
        if (Math.abs(i1 - i0) < 2) return;
        const lo = Math.min(i0, i1);
        const hi = Math.max(i0, i1);
        setBrushIndexRange([lo, hi]);
        const startSec = streams.elapsedSec[lo];
        const endSec = streams.elapsedSec[hi];
        setSegmentLoading(true);
        api
          .inspectWorkoutSegment(workout.id, startSec, endSec)
          .then((res) => setSegmentStats(res.segment))
          .catch(() => setSegmentStats(null))
          .finally(() => setSegmentLoading(false));
      },
    };
  }, [workout, streams]);

  const isDark = theme === 'dark';
  const textColor = isDark ? '#94a3b8' : '#475569';
  const splitLineColor = isDark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.08)';
  const tooltipBg = isDark ? '#0f172a' : '#ffffff';
  const tooltipBorder = isDark ? '#334155' : '#e2e8f0';
  const tooltipText = isDark ? '#f8fafc' : '#0f172a';

  // Main 1Hz Telemetry EChart
  const telemetryOption = useMemo<EChartsOption>(() => {
    if (!streams) return {};
    const times = streams.elapsedSec.map((s) => formatClockDuration(s));
    const hasDraft = streams.draftPct.some((v) => v != null && v > 0);
    const elevData = streams.altitudeM.map((m) =>
      m != null ? Math.round(convertElevation(m, units)) : null
    );

    const series: EChartsOption['series'] = [];

    if (showElevation) {
      series.push({
        name: `Elevation (${elevationUnit(units)})`,
        type: 'line',
        yAxisIndex: 2,
        showSymbol: false,
        smooth: true,
        itemStyle: { color: isDark ? '#64748b' : '#94a3b8' },
        lineStyle: { width: 1.5, color: isDark ? '#64748b' : '#94a3b8' },
        areaStyle: { color: isDark ? 'rgba(100,116,139,0.22)' : 'rgba(148,163,184,0.25)' },
        data: elevData,
      });
    }

    if (showPower) {
      series.push({
        name: 'Power (W)',
        type: 'line',
        yAxisIndex: 0,
        showSymbol: false,
        itemStyle: { color: '#f97316' },
        lineStyle: { width: 1.5, color: '#f97316' },
        data: streams.power,
      });
    }

    if (showHr) {
      series.push({
        name: 'Heart Rate (bpm)',
        type: 'line',
        yAxisIndex: 1,
        showSymbol: false,
        smooth: true,
        itemStyle: { color: '#f43f5e' },
        lineStyle: { width: 1.8, color: '#f43f5e' },
        data: streams.hr,
      });
    }

    if (showDraft && hasDraft) {
      series.push({
        name: 'Draft (%)',
        type: 'line',
        yAxisIndex: 3,
        showSymbol: false,
        smooth: true,
        itemStyle: { color: '#22d3ee' },
        lineStyle: { width: 1.5, color: '#22d3ee' },
        areaStyle: { color: 'rgba(34,211,238,0.14)' },
        data: streams.draftPct.map((d) => (d != null ? Number(d.toFixed(1)) : null)),
      });
    }

    if (showWBal && wBalPct.length > 0) {
      series.push({
        name: "W'bal (%)",
        type: 'line',
        yAxisIndex: 3,
        showSymbol: false,
        smooth: true,
        itemStyle: { color: '#8b5cf6' },
        lineStyle: { width: 1.8, color: '#8b5cf6' },
        areaStyle: { color: 'rgba(139,92,246,0.14)' },
        data: wBalPct,
      });
    }

    if (showCadence) {
      series.push({
        name: 'Cadence (rpm)',
        type: 'line',
        yAxisIndex: 1,
        showSymbol: false,
        itemStyle: { color: '#a855f7' },
        lineStyle: { width: 1.2, type: 'dotted', color: '#a855f7' },
        data: streams.cadence,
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
      brush: {
        xAxisIndex: 0,
        brushLink: 'all',
        toolbox: ['lineX', 'clear'],
        outOfBrush: { colorAlpha: 0.35 },
        brushStyle: {
          borderWidth: 1.5,
          color: 'rgba(34, 211, 238, 0.18)',
          borderColor: '#22d3ee',
        },
      },
      toolbox: {
        show: false,
      },
      legend: {
        type: 'scroll',
        top: 0,
        textStyle: { color: textColor, fontSize: 11 },
      },
      grid: { left: 52, right: 56, top: 48, bottom: 56 },
      dataZoom: [
        { type: 'inside', disabled: brushMode },
        {
          type: 'slider',
          height: 22,
          bottom: 8,
          borderColor: 'transparent',
          backgroundColor: isDark ? 'rgba(30,41,59,0.5)' : 'rgba(226,232,240,0.6)',
          fillerColor: 'rgba(249,115,22,0.2)',
          handleStyle: { color: '#f97316' },
          textStyle: { color: textColor, fontSize: 10 },
        },
      ],
      xAxis: {
        type: 'category',
        data: times,
        axisLine: { lineStyle: { color: splitLineColor } },
        axisLabel: { color: textColor, fontSize: 11 },
      },
      yAxis: [
        {
          type: 'value',
          name: 'Watts',
          nameTextStyle: { color: '#f97316', fontSize: 10 },
          splitLine: { lineStyle: { color: splitLineColor } },
          axisLabel: { color: textColor, fontSize: 11 },
        },
        {
          type: 'value',
          name: 'HR / RPM',
          min: 50,
          nameTextStyle: { color: '#f43f5e', fontSize: 10 },
          splitLine: { show: false },
          axisLabel: { color: textColor, fontSize: 11 },
        },
        {
          type: 'value',
          show: false,
          scale: true,
        },
        {
          type: 'value',
          show: false,
          min: 0,
          max: 100,
        },
      ],
      series,
    };
  }, [
    streams,
    units,
    showPower,
    showHr,
    showElevation,
    showDraft,
    showWBal,
    showCadence,
    wBalPct,
    brushMode,
    isDark,
    textColor,
    splitLineColor,
    tooltipBg,
    tooltipBorder,
    tooltipText,
  ]);

  // Ride MMP vs All-Time MMP
  const mmpOption = useMemo<EChartsOption>(() => {
    if (!workout) return {};
    const labels = (allTimeMmp.length >= workout.mmp.length ? allTimeMmp : workout.mmp).map(
      (p) => p.label
    );
    const rideMap = new Map(workout.mmp.map((p) => [p.label, p.watts]));
    const allMap = new Map(allTimeMmp.map((p) => [p.label, p.watts]));
    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        backgroundColor: tooltipBg,
        borderColor: tooltipBorder,
        textStyle: { color: tooltipText, fontSize: 12 },
      },
      legend: { top: 0, textStyle: { color: textColor, fontSize: 11 } },
      grid: { left: 46, right: 16, top: 34, bottom: 26 },
      xAxis: {
        type: 'category',
        data: labels,
        axisLine: { lineStyle: { color: splitLineColor } },
        axisLabel: { color: textColor, fontSize: 11 },
      },
      yAxis: {
        type: 'value',
        name: 'Watts',
        nameTextStyle: { color: textColor, fontSize: 10 },
        splitLine: { lineStyle: { color: splitLineColor } },
        axisLabel: { color: textColor, fontSize: 11 },
      },
      series: [
        {
          name: 'This Ride',
          type: 'line',
          smooth: 0.25,
          itemStyle: { color: '#f97316' },
          lineStyle: { width: 2.5, color: '#f97316' },
          data: labels.map((l) => (rideMap.has(l) ? Math.round(rideMap.get(l)!) : null)),
        },
        {
          name: 'All-Time Best',
          type: 'line',
          smooth: 0.25,
          itemStyle: { color: '#94a3b8' },
          lineStyle: { width: 1.8, type: 'dashed', color: '#94a3b8' },
          data: labels.map((l) => (allMap.has(l) ? Math.round(allMap.get(l)!) : null)),
        },
      ],
    };
  }, [workout, allTimeMmp, textColor, splitLineColor, tooltipBg, tooltipBorder, tooltipText]);

  if (loading) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 text-slate-500 dark:text-slate-400">
        <Loader2 className="h-8 w-8 animate-spin text-orange-500" />
        <p className="text-sm font-medium">Loading 1Hz workout telemetry…</p>
      </div>
    );
  }

  if (error || !workout) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-red-500/30 bg-red-500/10 p-6 text-center">
        <AlertTriangle className="mx-auto h-8 w-8 text-red-500" />
        <h2 className="mt-2 text-lg font-bold text-slate-900 dark:text-white">
          Workout not found
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
          {error ?? 'This activity may have been deleted.'}
        </p>
        <Link
          to="/"
          className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-4 py-2 text-xs font-bold text-white hover:bg-orange-600"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Dashboard
        </Link>
      </div>
    );
  }

  const best20m = workout.mmp.find((p) => p.durationSec === 1200)?.watts ?? null;
  const best5m = workout.mmp.find((p) => p.durationSec === 300)?.watts ?? null;
  const riderAge = ageFromBirthYear(profile?.birthYear);
  const riderSex = profile?.sex ?? null;
  const rideVo2 = estimateVo2Max({
    best5mWatts: best5m,
    ftpWatts: workout.ftpUsed,
    weightKg: workout.weightUsedKg,
    maxHr: profile?.maxHr ?? workout.maxHr,
    restingHr: profile?.restingHr ?? null,
  });
  const rideVo2Rating = evaluateVo2Max(rideVo2?.value ?? null, riderAge, riderSex);
  const calorieEst = estimateWorkoutCalories(workout, profile);
  const typeColor = WORKOUT_TYPE_COLORS[workout.workoutType] ?? '#94a3b8';

  // Quick switcher: allWorkoutsList is sorted newest-first
  const currentListIdx = allWorkoutsList.findIndex((w) => w.id === workout.id);
  const newerWorkout = currentListIdx > 0 ? allWorkoutsList[currentListIdx - 1] : null;
  const olderWorkout =
    currentListIdx >= 0 && currentListIdx < allWorkoutsList.length - 1
      ? allWorkoutsList[currentListIdx + 1]
      : null;

  return (
    <div className="space-y-6">
      {/* Fast Workout Switcher Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-slate-200/80 bg-white/90 px-4 py-2.5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
        <Link
          to={
            workout.workoutType === 'strength' || workout.workoutType === 'hike'
              ? '/cross-training'
              : '/'
          }
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 transition hover:text-orange-500 dark:text-slate-300 dark:hover:text-orange-400"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          {workout.workoutType === 'strength' || workout.workoutType === 'hike'
            ? 'Strength & Hikes'
            : 'Dashboard'}
        </Link>

        {allWorkoutsList.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={!olderWorkout}
              onClick={() => olderWorkout && navigate(`/workouts/${olderWorkout.id}`)}
              title={olderWorkout ? `Older: ${olderWorkout.title}` : 'Oldest workout'}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-orange-500/50 hover:text-orange-600 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:text-orange-400"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Older
            </button>

            <select
              aria-label="Switch workout"
              value={workout.id}
              onChange={(e) => {
                const nextId = Number(e.target.value);
                if (Number.isFinite(nextId) && nextId !== workout.id) {
                  navigate(`/workouts/${nextId}`);
                }
              }}
              className="max-w-[260px] truncate rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 focus:border-orange-500 focus:outline-hidden dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 sm:max-w-[360px]"
            >
              {allWorkoutsList.map((w) => {
                const dateLabel = new Date(w.startedAt).toLocaleDateString('en-US', {
                  month: 'short',
                  day: 'numeric',
                });
                const tssLabel = w.tss != null ? ` · ${Math.round(w.tss)} TSS` : '';
                return (
                  <option key={w.id} value={w.id}>
                    {dateLabel} · {w.title} ({formatDuration(w.durationSec)}
                    {tssLabel})
                  </option>
                );
              })}
            </select>

            <button
              type="button"
              disabled={!newerWorkout}
              onClick={() => newerWorkout && navigate(`/workouts/${newerWorkout.id}`)}
              title={newerWorkout ? `Newer: ${newerWorkout.title}` : 'Newest workout'}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-orange-500/50 hover:text-orange-600 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:text-orange-400"
            >
              Newer
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              {workout.title}
            </h1>
            <span
              className="rounded-full px-2.5 py-0.5 text-xs font-bold"
              style={{ backgroundColor: `${typeColor}22`, color: typeColor }}
            >
              {WORKOUT_TYPE_LABELS[workout.workoutType]}
              {workout.workoutTypeManual ? ' · Manual' : ''}
            </span>
            {workout.rpe != null && (
              <span className="rounded-full bg-orange-500/15 px-2.5 py-0.5 text-xs font-bold text-orange-600 dark:text-orange-300">
                RPE {workout.rpe}/10 ({RPE_DESCRIPTIONS[workout.rpe] ?? ''})
              </span>
            )}
            {workout.isDemo && (
              <span className="rounded-full bg-slate-200 px-2.5 py-0.5 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                Demo Ride
              </span>
            )}
            {workout.isCroppedSubset && (
              <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-semibold text-amber-600 dark:text-amber-300">
                Cropped Subset
              </span>
            )}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1">
              <Calendar className="h-3.5 w-3.5" />
              {new Date(workout.startedAt).toLocaleString('en-US', {
                weekday: 'short',
                month: 'short',
                day: 'numeric',
                year: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
              })}
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" />
              {workout.loadOverrideDurationSec != null ? (
                <>
                  <strong className="font-semibold text-slate-800 dark:text-slate-100">
                    {formatDuration(workout.loadOverrideDurationSec)}
                  </strong>
                  <span className="text-slate-400">
                    (corrected — recorded {formatDuration(workout.durationSec)})
                  </span>
                </>
              ) : (
                formatDuration(workout.durationSec)
              )}
            </span>
            <span>{formatDistance(workout.distanceM, units)}</span>
            <span className="inline-flex items-center gap-1">
              <Mountain className="h-3.5 w-3.5" />
              {formatElevation(workout.elevationGainM, units)}
            </span>
            {calorieEst.kcal != null && (
              <span className="font-semibold text-orange-600 dark:text-orange-400">
                {calorieEst.kcal.toLocaleString('en-US')} kcal
              </span>
            )}
            {workout.routeName && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5 text-orange-500" />
                {workout.routeName}
              </span>
            )}
          </div>

          {workout.notes && !editingJournal && (
            <p className="mt-2.5 max-w-3xl rounded-xl border border-slate-200/70 bg-slate-50/70 px-3.5 py-2 text-xs leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300">
              {workout.notes}
            </p>
          )}

          {prs.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {prs.map((pr) => (
                <span
                  key={pr.key}
                  className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-bold text-amber-600 dark:text-amber-300"
                >
                  <Award className="h-3.5 w-3.5" />
                  All-Time PR: {pr.label} ({Math.round(pr.value)} {pr.unit})
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {journalSavedToast && (
            <span className="inline-flex items-center gap-1 rounded-xl bg-emerald-500/15 px-3 py-1.5 text-xs font-bold text-emerald-600 dark:text-emerald-300">
              <Check className="h-3.5 w-3.5" />
              Journal saved
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              setActiveTab('journal');
              setEditingLoad(true);
            }}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
              editingLoad || workout.loadOverrideTss != null
                ? 'border-amber-500 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                : 'border-slate-200 bg-white text-slate-700 hover:border-amber-500/50 hover:text-amber-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200'
            }`}
          >
            <Edit3 className="h-3.5 w-3.5" />
            {workout.loadOverrideTss != null ? 'Corrected Load' : 'Correct Load'}
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('journal');
              setEditingJournal(true);
            }}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
              editingJournal
                ? 'border-orange-500 bg-orange-500/10 text-orange-600 dark:text-orange-400'
                : 'border-slate-200 bg-white text-slate-700 hover:border-orange-500/50 hover:text-orange-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200'
            }`}
          >
            <Edit3 className="h-3.5 w-3.5" />
            Edit Journal
          </button>
          <button
            onClick={handleDelete}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 transition hover:border-red-500/50 hover:bg-red-500/10 hover:text-red-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:text-red-400"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete Ride
          </button>
        </div>
      </div>

      {/* Missing/Truncated HR Diagnostic Banner (Feature 2) */}
      {workout.loadOverrideTss == null && volumeEstimate?.hrLooksTruncated && (
        <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-4 text-xs text-amber-950 dark:text-amber-200">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 font-bold">
                <AlertTriangle className="h-4 w-4 text-amber-500" />
                {volumeEstimate.hrWarning}
              </div>
              <p className="text-[11px] opacity-90">{volumeEstimate.basis}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={savingLoad}
                onClick={() => void handleDismissHrWarning()}
                className="rounded-xl border border-amber-500/40 bg-white/70 px-3 py-1.5 text-xs font-semibold text-amber-900 transition hover:bg-white dark:bg-slate-900/60 dark:text-amber-200"
              >
                HR was complete — dismiss
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('journal');
                  setEditingLoad(true);
                }}
                className="rounded-xl bg-amber-500 px-3 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-amber-400"
              >
                Correct Load
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Active Corrected Load Provenance Banner (Feature 1) */}
      {workout.loadOverrideTss != null && (
        <div className="rounded-2xl border border-cyan-500/35 bg-cyan-500/10 px-4 py-3 text-xs text-cyan-950 dark:text-cyan-100">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold">
                Corrected load: {Math.round(workout.loadOverrideTss)} TSS (corrected — recorded{' '}
                {workout.tss != null ? Math.round(workout.tss) : 0})
              </span>
              {workout.loadOverrideDurationSec != null && (
                <span className="text-[11px] opacity-85">
                  · Duration {Math.round(workout.loadOverrideDurationSec / 60)} min (recorded{' '}
                  {Math.round(workout.durationSec / 60)} min)
                </span>
              )}
              <button
                type="button"
                onClick={() => setShowCorrectionReason((v) => !v)}
                className="rounded-md border border-cyan-500/40 bg-white/70 px-2 py-0.5 text-[11px] font-semibold text-cyan-800 hover:bg-white dark:bg-slate-900/60 dark:text-cyan-200"
              >
                {showCorrectionReason ? 'Hide reason' : 'Why corrected?'}
              </button>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setEditingLoad((v) => !v)}
                className="text-[11px] font-semibold text-cyan-700 hover:underline dark:text-cyan-300"
              >
                Edit
              </button>
              <button
                type="button"
                disabled={savingLoad}
                onClick={() => void handleRemoveLoadCorrection()}
                className="text-[11px] font-semibold text-rose-600 hover:underline dark:text-rose-400"
              >
                Remove correction
              </button>
            </div>
          </div>
          {showCorrectionReason && (
            <div className="mt-2 border-t border-cyan-500/20 pt-2 text-[11px] opacity-90">
              <p>
                <strong>Reason:</strong> {workout.loadOverrideReason}
              </p>
              <p className="mt-0.5 opacity-75">
                Source: {workout.loadOverrideSource === 'session_rpe'
                  ? 'Session-RPE estimate'
                  : workout.loadOverrideSource === 'volume_estimate'
                    ? 'Documented exercise volume'
                    : 'Manual entry'}
                {workout.loadOverrideAt
                  ? ` · Saved ${new Date(workout.loadOverrideAt).toLocaleString('en-US', {
                      month: 'short',
                      day: 'numeric',
                      hour: 'numeric',
                      minute: '2-digit',
                    })}`
                  : ''}
                {' · '}Original FIT/recorded values preserved.
              </p>
            </div>
          )}
        </div>
      )}

      {/* 3-Tab Bar: Summary · Charts & Telemetry · Journal & Load */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-2 dark:border-slate-800">
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          {(
            [
              { id: 'summary', label: 'Summary' },
              {
                id: 'charts',
                label: workout.workoutType === 'strength' ? 'HR & Telemetry' : 'Charts & Telemetry',
              },
              { id: 'journal', label: 'Journal & Load' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setActiveTab(t.id);
                if (t.id === 'journal') {
                  setEditingJournal(true);
                  setEditingLoad(true);
                }
              }}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                activeTab === t.id
                  ? 'bg-orange-500/12 text-orange-600 dark:text-orange-400'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <span className="text-[11px] text-slate-400">
          {activeTab === 'summary'
            ? 'Key numbers & coaching summary'
            : activeTab === 'charts'
              ? '1Hz stream, route map, zones & laps'
              : 'Notes, RPE & non-destructive load correction'}
        </span>
      </div>

      {/* Editable Corrected Load Panel (Feature 1 — works for any workout, never overwrites source) */}
      {(editingLoad || activeTab === 'journal') && (
        <form
          onSubmit={handleSaveLoadCorrection}
          className="rounded-2xl border border-amber-500/35 bg-white p-5 shadow-xs dark:bg-slate-900/90"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Corrected Load (Non-Destructive)
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Original recorded values ({workout.tss != null ? `${Math.round(workout.tss)} TSS` : '0 TSS'},{' '}
                {Math.round(workout.durationSec / 60)} min) are never overwritten. Removing the correction restores them exactly.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setEditingLoad(false)}
              className="rounded-lg p-1 text-slate-400 hover:text-slate-600"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Human-first inputs: tell VeloLab what you actually know (duration + effort), and it calculates TSS */}
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  How long was the real session? (minutes)
                </span>
                <input
                  type="number"
                  min={1}
                  max={1440}
                  placeholder={`Recorded: ${Math.round(workout.durationSec / 60)} min`}
                  value={draftLoadDurationMin}
                  onChange={(e) => {
                    setDraftLoadDurationMin(e.target.value);
                    const val = Number(e.target.value);
                    if (Number.isFinite(val) && val >= 5) {
                      void handleRefreshSuggestion(val, helperRpe);
                    }
                  }}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
                <span className="mt-1 block text-[11px] text-slate-400">
                  Leave blank if the recorded {Math.round(workout.durationSec / 60)} min is already right.
                </span>
              </label>

              <div>
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  How hard did it feel? (RPE 1–10)
                </span>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {[3, 4, 5, 6, 7, 8, 9].map((r) => (
                    <button
                      key={r}
                      type="button"
                      title={RPE_DESCRIPTIONS[r]}
                      onClick={() => {
                        setHelperRpe(r);
                        setManualTssMode(false);
                        const dur = draftLoadDurationMin.trim() ? Number(draftLoadDurationMin) : null;
                        void handleRefreshSuggestion(dur, r);
                      }}
                      className={`h-8 w-8 rounded-lg text-xs font-bold tabular-nums transition ${
                        helperRpe === r
                          ? 'bg-orange-500 text-white shadow-xs'
                          : 'border border-slate-300 bg-slate-50 text-slate-700 hover:border-orange-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                  {helperRpe != null && (
                    <span className="self-center pl-1 text-xs font-semibold text-orange-500">
                      {RPE_DESCRIPTIONS[helperRpe]}
                    </span>
                  )}
                </div>
                {loadSuggestion?.rpeWarning && (
                  <p className="mt-1 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                    {loadSuggestion.rpeWarning}
                  </p>
                )}
              </div>
            </div>

            {/* Live Calculated Load Preview */}
            <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/[0.06] p-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-cyan-700 dark:text-cyan-300">
                    Calculated Load
                  </div>
                  <div className="mt-0.5 flex items-baseline gap-2">
                    <span className="text-xl font-extrabold tabular-nums text-slate-900 dark:text-white">
                      {manualTssMode && draftLoadTss.trim()
                        ? `${Math.round(Number(draftLoadTss))} TSS`
                        : loadSuggestion?.suggestedTss != null
                          ? `~${Math.round(loadSuggestion.suggestedTss)} TSS`
                          : 'Pick effort (RPE) above'}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      (recorded: {workout.tss != null ? `${Math.round(workout.tss)} TSS` : '0 TSS'})
                    </span>
                  </div>
                  {loadSuggestion && !manualTssMode && (
                    <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                      {loadSuggestion.basis}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (!manualTssMode && loadSuggestion?.suggestedTss != null && !draftLoadTss.trim()) {
                      setDraftLoadTss(String(Math.round(loadSuggestion.suggestedTss)));
                    }
                    setManualTssMode((v) => !v);
                  }}
                  className="text-[11px] font-semibold text-cyan-700 hover:underline dark:text-cyan-300"
                >
                  {manualTssMode ? 'Use calculated load' : 'Enter TSS manually instead'}
                </button>
              </div>

              {manualTssMode && (
                <div className="mt-3 border-t border-cyan-500/20 pt-3">
                  <label className="block max-w-xs">
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Manual TSS
                    </span>
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      max={600}
                      required
                      placeholder="e.g. 30"
                      value={draftLoadTss}
                      onChange={(e) => {
                        setDraftLoadTss(e.target.value);
                        setDraftLoadSource('manual');
                      }}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                  </label>
                </div>
              )}
            </div>

            <label className="block">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Why is this corrected? *
              </span>
              <input
                type="text"
                required
                placeholder="e.g. HR missing first 20 min — deadlifts/squats not recorded"
                value={draftLoadReason}
                onChange={(e) => setDraftLoadReason(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </label>
          </div>

          {loadError && (
            <p className="mt-2.5 text-xs font-semibold text-rose-600 dark:text-rose-400">
              {loadError}
            </p>
          )}

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              {workout.loadOverrideTss != null && (
                <button
                  type="button"
                  disabled={savingLoad}
                  onClick={() => void handleRemoveLoadCorrection()}
                  className="rounded-xl border border-rose-500/40 px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
                >
                  Remove correction &amp; restore recorded
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setEditingLoad(false)}
                className="rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingLoad}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-amber-400 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                {savingLoad
                  ? 'Saving…'
                  : manualTssMode && draftLoadTss.trim()
                    ? `Save Corrected Load (${Math.round(Number(draftLoadTss))} TSS)`
                    : loadSuggestion?.suggestedTss != null
                      ? `Save Corrected Load (~${Math.round(loadSuggestion.suggestedTss)} TSS)`
                      : 'Save Corrected Load'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Editable Workout Journal Panel */}
      {(editingJournal || activeTab === 'journal') && (
        <form
          onSubmit={handleSaveJournal}
          className="rounded-2xl border border-orange-500/35 bg-white p-5 shadow-xs dark:bg-slate-900/90"
        >
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Workout Journal &amp; Classification
            </h2>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Manually changing Ride Type locks it from auto-reclassification on profile updates.
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <label className="block">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Ride Title
              </span>
              <input
                type="text"
                required
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </label>

            <label className="block">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Workout Type
              </span>
              <select
                value={draftType}
                onChange={(e) => setDraftType(e.target.value as WorkoutType)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                {WORKOUT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {WORKOUT_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Route / World Name
              </span>
              <input
                type="text"
                placeholder="e.g. Alpe d'Huez, Biketerra Loop"
                value={draftRouteName}
                onChange={(e) => setDraftRouteName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </label>
          </div>

          {/* RPE 1-10 Selector */}
          <div className="mt-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Perceived Exertion (RPE 1–10)
              </span>
              {draftRpe != null && (
                <button
                  type="button"
                  onClick={() => setDraftRpe(null)}
                  className="text-[11px] font-semibold text-slate-400 hover:text-slate-600"
                >
                  Clear RPE
                </button>
              )}
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((val) => {
                const active = draftRpe === val;
                return (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setDraftRpe(val)}
                    title={RPE_DESCRIPTIONS[val]}
                    className={`h-8 w-9 rounded-lg text-xs font-bold tabular-nums transition ${
                      active
                        ? 'bg-orange-500 text-white shadow-xs'
                        : 'border border-slate-200 bg-slate-50 text-slate-600 hover:border-orange-500/50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                    }`}
                  >
                    {val}
                  </button>
                );
              })}
              {draftRpe != null && (
                <span className="self-center pl-2 text-xs font-semibold text-orange-500">
                  {RPE_DESCRIPTIONS[draftRpe]}
                </span>
              )}
            </div>
          </div>

          <div className="mt-4">
            <label className="block">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Ride Notes
              </span>
              <textarea
                rows={3}
                placeholder="How did your legs, breathing, fueling, or pacing feel?"
                value={draftNotes}
                onChange={(e) => setDraftNotes(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </label>
          </div>

          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditingJournal(false)}
              className="rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingJournal}
              className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-orange-600 disabled:opacity-50"
            >
              {savingJournal ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              Save Journal
            </button>
          </div>
        </form>
      )}

      {/* Explainable KPI Grid — Sport-Aware (Strength / Hike / Cycling) */}
      {activeTab === 'summary' && (
      <>
      {workout.workoutType === 'strength' ? (
        <section className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
            <div className="text-[11px] font-bold uppercase tracking-wider text-pink-500">Duration</div>
            <div className="mt-1 text-2xl font-extrabold tabular-nums text-slate-900 dark:text-white">
              {formatDuration(workout.durationSec)}
            </div>
            <div className="mt-0.5 text-xs text-slate-500">
              {workout.rpe != null ? `RPE ${workout.rpe}/10` : 'Strength session'}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
            <div className="text-[11px] font-bold uppercase tracking-wider text-orange-500">Volume Lifted</div>
            <div className="mt-1 text-2xl font-extrabold tabular-nums text-slate-900 dark:text-white">
              {computeTotalVolumeKg(workout.strengthExercises, profile?.weightKg ?? workout.weightUsedKg) > 0
                ? `${Math.round(convertWeight(computeTotalVolumeKg(workout.strengthExercises, profile?.weightKg ?? workout.weightUsedKg), units)).toLocaleString('en-US')} ${weightUnit(units)}`
                : '—'}
            </div>
            <div className="mt-0.5 text-xs text-slate-500">
              {workout.strengthExercises.length} exercise{workout.strengthExercises.length === 1 ? '' : 's'} ·{' '}
              {countTotalSets(workout.strengthExercises)} sets
            </div>
          </div>
          <MetricCard
            metricKey="avg_hr"
            label="Heart Rate"
            value={formatBpm(workout.avgHr)}
            sublabel={workout.maxHr != null ? `Max ${formatBpm(workout.maxHr)}` : 'Suunto HR'}
            accentColor="#f43f5e"
            context={{
              value: workout.avgHr,
              avgHr: workout.avgHr,
              maxHr: workout.maxHr,
              lthr: workout.lthrUsed,
              age: riderAge,
              sex: riderSex,
            }}
          />
          <MetricCard
            metricKey="tss"
            label={workout.loadOverrideTss != null ? 'Corrected Load' : 'Training Stress'}
            value={
              workout.loadOverrideTss != null
                ? `${Math.round(workout.loadOverrideTss)} TSS`
                : volumeEstimate?.hrLooksTruncated
                  ? `~${Math.round(volumeEstimate.estimatedTss)} TSS`
                  : workout.tss != null
                    ? String(Math.round(workout.tss))
                    : '—'
            }
            sublabel={
              workout.loadOverrideTss != null
                ? `corrected — recorded ${workout.tss != null ? Math.round(workout.tss) : 0}`
                : volumeEstimate?.hrLooksTruncated
                  ? `from exercises — recorded ${workout.tss != null ? Math.round(workout.tss) : 0}`
                  : workout.tssSource === 'hr'
                    ? 'hrTSS (Suunto HR)'
                    : 'Session-RPE Est.'
            }
            accentColor="#f59e0b"
            context={{
              value: workout.loadOverrideTss ?? workout.tss,
              tss: workout.loadOverrideTss ?? workout.tss,
              tssSource: workout.tssSource,
              durationSec: workout.loadOverrideDurationSec ?? workout.durationSec,
              lthr: workout.lthrUsed,
              age: riderAge,
              sex: riderSex,
            }}
          />
        </section>
      ) : workout.workoutType === 'hike' ? (
        <section className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
            <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-500">Distance &amp; Pace</div>
            <div className="mt-1 text-2xl font-extrabold tabular-nums text-slate-900 dark:text-white">
              {formatDistance(workout.distanceM, units)}
            </div>
            <div className="mt-0.5 text-xs text-slate-500">
              {workout.avgSpeedMps != null ? `Pace ${formatPace(workout.avgSpeedMps, units)}` : formatDuration(workout.durationSec)}
            </div>
          </div>
          <MetricCard
            metricKey="elevation_gain"
            label="Elevation Gain"
            value={formatElevation(workout.elevationGainM, units)}
            sublabel={formatDuration(workout.durationSec)}
            accentColor="#16a34a"
            context={{
              value: workout.elevationGainM,
              elevationGainM: workout.elevationGainM,
              distanceM: workout.distanceM,
            }}
          />
          <MetricCard
            metricKey="avg_hr"
            label="Heart Rate"
            value={formatBpm(workout.avgHr)}
            sublabel={workout.maxHr != null ? `Max ${formatBpm(workout.maxHr)}` : undefined}
            accentColor="#f43f5e"
            context={{
              value: workout.avgHr,
              avgHr: workout.avgHr,
              maxHr: workout.maxHr,
              lthr: workout.lthrUsed,
              age: riderAge,
              sex: riderSex,
            }}
          />
          <MetricCard
            metricKey="tss"
            label={workout.loadOverrideTss != null ? 'Corrected Load' : 'Training Stress'}
            value={
              workout.loadOverrideTss != null
                ? `${Math.round(workout.loadOverrideTss)} TSS`
                : volumeEstimate?.hrLooksTruncated
                  ? `~${Math.round(volumeEstimate.estimatedTss)} TSS`
                  : workout.tss != null
                    ? String(Math.round(workout.tss))
                    : '—'
            }
            sublabel={
              workout.loadOverrideTss != null
                ? `corrected — recorded ${workout.tss != null ? Math.round(workout.tss) : 0}`
                : volumeEstimate?.hrLooksTruncated
                  ? `from exercises — recorded ${workout.tss != null ? Math.round(workout.tss) : 0}`
                  : workout.tssSource === 'hr'
                    ? 'hrTSS (Suunto HR)'
                    : 'Session-RPE Est.'
            }
            accentColor="#f59e0b"
            context={{
              value: workout.loadOverrideTss ?? workout.tss,
              tss: workout.loadOverrideTss ?? workout.tss,
              tssSource: workout.tssSource,
              durationSec: workout.loadOverrideDurationSec ?? workout.durationSec,
              lthr: workout.lthrUsed,
              age: riderAge,
              sex: riderSex,
            }}
          />
        </section>
      ) : (
      <section className="grid grid-cols-2 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          metricKey="normalized_power"
          label="Normalized Power"
          value={formatWatts(workout.normalizedPower)}
          sublabel={
            workout.avgPower != null
              ? `Avg ${formatWatts(workout.avgPower)} · VI ${workout.variabilityIndex?.toFixed(2) ?? '—'}`
              : undefined
          }
          accentColor="#f97316"
          context={{
            value: workout.normalizedPower,
            normalizedPower: workout.normalizedPower,
            avgPower: workout.avgPower,
            ftpWatts: workout.ftpUsed,
            age: riderAge,
            sex: riderSex,
          }}
        />
        <MetricCard
          metricKey="tss"
          label={workout.loadOverrideTss != null ? 'Corrected Load' : 'TSS'}
          value={
            workout.loadOverrideTss != null
              ? `${Math.round(workout.loadOverrideTss)} TSS`
              : workout.tss != null
                ? String(Math.round(workout.tss))
                : '—'
          }
          sublabel={
            workout.loadOverrideTss != null
              ? `corrected — recorded ${workout.tss != null ? Math.round(workout.tss) : 0}`
              : workout.intensityFactor != null
                ? `IF ${workout.intensityFactor.toFixed(2)} · ${workout.tssSource.toUpperCase()}`
                : undefined
          }
          accentColor="#f59e0b"
          context={{
            value: workout.loadOverrideTss ?? workout.tss,
            tss: workout.loadOverrideTss ?? workout.tss,
            tssSource: workout.tssSource,
            durationSec: workout.loadOverrideDurationSec ?? workout.durationSec,
            normalizedPower: workout.normalizedPower,
            intensityFactor: workout.intensityFactor,
            ftpWatts: workout.ftpUsed,
            age: riderAge,
            sex: riderSex,
          }}
        />
        <MetricCard
          metricKey="avg_hr"
          label="Heart Rate"
          value={formatBpm(workout.avgHr)}
          sublabel={workout.maxHr != null ? `Max ${formatBpm(workout.maxHr)}` : undefined}
          accentColor="#f43f5e"
          context={{
            value: workout.avgHr,
            avgHr: workout.avgHr,
            maxHr: workout.maxHr,
            lthr: workout.lthrUsed,
            age: riderAge,
            sex: riderSex,
          }}
        />
        <MetricCard
          metricKey="efficiency_factor"
          label="Efficiency Factor"
          value={workout.efficiencyFactor != null ? workout.efficiencyFactor.toFixed(2) : '—'}
          sublabel={
            workout.aerobicDecouplingPct != null
              ? (() => {
                  const hrDelta =
                    workout.firstHalf?.avgHr != null && workout.secondHalf?.avgHr != null
                      ? Math.round(workout.secondHalf.avgHr - workout.firstHalf.avgHr)
                      : null;
                  const bpmStr =
                    hrDelta != null ? `${hrDelta > 0 ? '+' : ''}${hrDelta} bpm, ` : '';
                  return (workout.variabilityIndex != null && workout.variabilityIndex > 1.06) ||
                    workout.durationSec < 1800
                    ? `Drift ${bpmStr}${formatPercent(workout.aerobicDecouplingPct)} (not steady — pacing varied)`
                    : workout.aerobicDecouplingPct < 0
                      ? `Drift ${bpmStr}${formatPercent(workout.aerobicDecouplingPct)} (no drift)`
                      : `Drift ${bpmStr}${formatPercent(workout.aerobicDecouplingPct)}`;
                })()
              : 'NP ÷ Avg HR'
          }
          accentColor="#22d3ee"
          context={{
            value: workout.efficiencyFactor,
            normalizedPower: workout.normalizedPower,
            avgHr: workout.avgHr,
            age: riderAge,
            sex: riderSex,
          }}
        />
        <MetricCard
          metricKey="w_per_kg"
          label="Power-to-Weight"
          value={workout.wPerKg != null ? `${workout.wPerKg.toFixed(2)} W/kg` : '—'}
          sublabel={
            workout.eftpWatts != null
              ? (workout.intensityFactor ?? 0) < 0.85
                ? `Submaximal (eFTP not comparable) · ${formatKj(workout.workKj)}`
                : `Ride eFTP ${formatWatts(workout.eftpWatts)} · ${formatKj(workout.workKj)}`
              : formatKj(workout.workKj)
          }
          accentColor="#10b981"
          context={{
            value: workout.wPerKg,
            normalizedPower: workout.normalizedPower,
            avgPower: workout.avgPower,
            ftpWatts: workout.ftpUsed,
            weightKg: workout.weightUsedKg,
            best20mPower: best20m,
            age: riderAge,
            sex: riderSex,
          }}
        />
        <MetricCard
          metricKey="avg_cadence"
          label="Avg Cadence"
          value={formatRpm(workout.avgCadence)}
          sublabel={
            [
              workout.maxCadence != null ? `Max ${formatRpm(workout.maxCadence)}` : null,
              workout.avgSpeedMps != null ? formatSpeed(workout.avgSpeedMps, units) : null,
            ]
              .filter(Boolean)
              .join(' · ') || undefined
          }
          accentColor="#a855f7"
          context={{
            value: workout.avgCadence,
            age: riderAge,
            sex: riderSex,
          }}
        />
        {workout.draftStats.hasDraft ? (
          <MetricCard
            metricKey="avg_draft_pct"
            label="Biketerra Draft"
            value={formatPercent(workout.draftStats.avgDraftPct)}
            sublabel={
              workout.draftStats.draftingPctOfRide != null
                ? `In draft ${workout.draftStats.draftingPctOfRide.toFixed(0)}% of ride`
                : undefined
            }
            accentColor="#06b6d4"
            context={{
              value: workout.draftStats.avgDraftPct,
              draftingPctOfRide: workout.draftStats.draftingPctOfRide,
              avgPowerDrafting: workout.draftStats.avgPowerDrafting,
              avgPowerSolo: workout.draftStats.avgPowerSolo,
            }}
          />
        ) : (
          <MetricCard
            metricKey="avg_speed"
            label="Avg Speed"
            value={formatSpeed(workout.avgSpeedMps, units)}
            sublabel={
              workout.maxSpeedMps != null ? `Max ${formatSpeed(workout.maxSpeedMps, units)}` : undefined
            }
            context={{
              value: workout.avgSpeedMps,
              avgSpeedMps: workout.avgSpeedMps,
              distanceM: workout.distanceM,
              durationSec: workout.durationSec,
            }}
          />
        )}
        <MetricCard
          metricKey="vo2max"
          label="Est. VO2 Max"
          value={rideVo2 ? rideVo2.value.toFixed(1) : '—'}
          badge={
            rideVo2Rating
              ? { text: rideVo2Rating.tierLabel, color: rideVo2Rating.color }
              : undefined
          }
          sublabel={
            rideVo2
              ? `mL/kg/min · ${rideVo2.source === '5m_power' ? `5m ${rideVo2.best5mWatts} W` : rideVo2.sourceLabel}`
              : 'Needs 5m effort'
          }
          accentColor="#a855f7"
          context={{
            value: rideVo2?.value ?? null,
            best5mPower: rideVo2?.best5mWatts ?? null,
            vo2MaxSource: rideVo2?.source ?? null,
            ftpWatts: workout.ftpUsed,
            weightKg: workout.weightUsedKg,
            maxHr: profile?.maxHr ?? workout.maxHr,
            restingHr: profile?.restingHr ?? null,
            age: riderAge,
            sex: riderSex,
          }}
        />
      </section>
      )}

      {/* Energy & Fueling + CP / Skiba Science & Heart-Rate Recovery Strip */}
      {(calorieEst.kcal != null ||
        (cpMetrics &&
          (cpMetrics.bikeScore != null ||
            cpMetrics.minWBalPct != null ||
            cpMetrics.hrr60 != null))) && (
          <section className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            {calorieEst.kcal != null && (
              <MetricCard
                metricKey="calories"
                label="Energy & Fueling"
                value={`${calorieEst.kcal.toLocaleString('en-US')} kcal`}
                badge={{
                  text: calorieEst.sourceLabel,
                  color: calorieEst.source === 'power_kj' ? '#10b981' : '#f97316',
                }}
                sublabel={
                  [
                    calorieEst.kcalPerHour != null ? `${calorieEst.kcalPerHour} kcal/hr` : null,
                    calorieEst.fatPct != null && calorieEst.carbPct != null
                      ? `~${calorieEst.fatPct}% Fat / ${calorieEst.carbPct}% Carb`
                      : calorieEst.deviceCalories != null &&
                          Math.abs(calorieEst.deviceCalories - calorieEst.kcal) >= 20
                        ? `Watch: ${calorieEst.deviceCalories} kcal`
                        : null,
                  ]
                    .filter(Boolean)
                    .join(' · ') || undefined
                }
                accentColor="#f97316"
                context={{
                  value: calorieEst.kcal,
                  kcalPerHour: calorieEst.kcalPerHour,
                  fatPct: calorieEst.fatPct,
                  carbPct: calorieEst.carbPct,
                  deviceCalories: calorieEst.deviceCalories,
                  caloriesSource: calorieEst.source,
                  caloriesFormula: calorieEst.formulaText,
                  age: riderAge,
                  sex: riderSex,
                }}
              />
            )}
            {cpMetrics?.bikeScore != null && (
              <MetricCard
                metricKey="bikescore"
                label={
                  cpModel?.confidence === 'indicative'
                    ? 'BikeScore (Indicative)'
                    : 'BikeScore (Skiba)'
                }
                value={String(Math.round(cpMetrics.bikeScore))}
                sublabel={
                  cpMetrics.xPower != null && cpModel
                    ? `xPower ${Math.round(cpMetrics.xPower)} W · CP ${cpModel.cpWatts} W${
                        workout.tss != null ? ` (vs TSS ${Math.round(workout.tss)})` : ''
                      }`
                    : undefined
                }
                accentColor="#f97316"
                context={{
                  value: cpMetrics.bikeScore,
                  xPower: cpMetrics.xPower,
                  cpWatts: cpModel?.cpWatts ?? workout.ftpUsed,
                  tss: workout.tss,
                  durationSec: workout.durationSec,
                  age: riderAge,
                  sex: riderSex,
                }}
              />
            )}
            {cpMetrics?.minWBalPct != null && cpModel && (
              <MetricCard
                metricKey="w_prime_bal"
                label={
                  cpModel.confidence === 'indicative'
                    ? "W'bal Tank Min (Indicative)"
                    : "W'bal Tank Min"
                }
                value={`${cpMetrics.minWBalPct.toFixed(0)}%`}
                badge={
                  cpMetrics.minWBalPct < 30
                    ? { text: 'Deep Match Burn', color: '#f43f5e' }
                    : cpMetrics.minWBalPct < 70
                      ? { text: 'Hard Efforts', color: '#f59e0b' }
                      : { text: 'Aerobic Steady', color: '#10b981' }
                }
                sublabel={
                  cpMetrics.minWBalKj != null
                    ? `${cpMetrics.minWBalKj.toFixed(1)} / ${(cpModel.wPrimeJoules / 1000).toFixed(1)} kJ left${
                        cpMetrics.maxWPrimeDepletedKj != null && cpMetrics.maxWPrimeDepletedKj > 0.1
                          ? ` · Burned ${cpMetrics.maxWPrimeDepletedKj.toFixed(1)} kJ`
                          : ' · Stayed below CP'
                      }`
                    : undefined
                }
                accentColor="#8b5cf6"
                context={{
                  value: cpMetrics.minWBalPct,
                  minWBalPct: cpMetrics.minWBalPct,
                  cpWatts: cpModel.cpWatts,
                  wPrimeKj: Number((cpModel.wPrimeJoules / 1000).toFixed(1)),
                  age: riderAge,
                  sex: riderSex,
                }}
              />
            )}
            {cpMetrics?.hrr60 != null && (
              <MetricCard
                metricKey="hrr_60s"
                label="HR Recovery (60s)"
                value={`-${cpMetrics.hrr60.dropBpm} bpm`}
                badge={
                  cpMetrics.hrr60.dropBpm >= 30
                    ? { text: 'Strong', color: '#10b981' }
                    : cpMetrics.hrr60.dropBpm >= 20
                      ? { text: 'Good', color: '#3b82f6' }
                      : cpMetrics.hrr60.dropBpm >= 12
                        ? { text: 'Moderate', color: '#f59e0b' }
                        : { text: 'Low', color: '#f43f5e' }
                }
                sublabel={`${cpMetrics.hrr60.peakHr} → ${cpMetrics.hrr60.recoveryHr} bpm at ${formatClockDuration(cpMetrics.hrr60.peakAtSec)}`}
                accentColor="#ec4899"
                context={{
                  value: cpMetrics.hrr60.dropBpm,
                  hrrPeakHr: cpMetrics.hrr60.peakHr,
                  hrrRecoveryHr: cpMetrics.hrr60.recoveryHr,
                  age: riderAge,
                  sex: riderSex,
                }}
              />
            )}
          </section>
        )}

      {/* Per-Ride Performance & Journey Coaching Report */}
      <RideReportPanel report={rideReport} />

      {/* Strength Exercise Log (for Strength workouts) */}
      {workout.workoutType === 'strength' && (
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Strength Exercise Log
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Record exercises, weights ({weightUnit(units)}), sets &amp; reps alongside your Suunto heart rate data
              </p>
            </div>
            {!editingExercises ? (
              <button
                type="button"
                onClick={() => {
                  setDraftExercises(workout.strengthExercises ?? []);
                  setEditingExercises(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-orange-500/50 hover:text-orange-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
              >
                <Edit3 className="h-3.5 w-3.5" />
                {workout.strengthExercises.length > 0 ? 'Edit Exercises' : 'Add Exercises'}
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingExercises(false)}
                  className="rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={savingExercises}
                  onClick={() => handleSaveExercises(false)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-orange-600 disabled:opacity-50"
                >
                  {savingExercises ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  Save Exercises
                </button>
                <button
                  type="button"
                  disabled={savingExercises}
                  onClick={() => handleSaveExercises(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-orange-500/40 bg-orange-500/10 px-3 py-1.5 text-xs font-bold text-orange-600 hover:bg-orange-500 hover:text-white disabled:opacity-50 dark:text-orange-400"
                >
                  Save &amp; Back to List
                </button>
              </div>
            )}
          </div>

          {editingExercises ? (
            <div className="space-y-4">
              <StrengthExerciseEditor
                exercises={draftExercises}
                onChange={setDraftExercises}
                units={units}
              />
              <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200/80 pt-3 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingExercises(false)}
                  className="rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={savingExercises}
                  onClick={() => handleSaveExercises(false)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-4 py-1.5 text-xs font-bold text-white hover:bg-orange-600 disabled:opacity-50"
                >
                  {savingExercises ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  Save Exercises
                </button>
                <button
                  type="button"
                  disabled={savingExercises}
                  onClick={() => handleSaveExercises(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-orange-500/40 bg-orange-500/10 px-3.5 py-1.5 text-xs font-bold text-orange-600 hover:bg-orange-500 hover:text-white disabled:opacity-50 dark:text-orange-400"
                >
                  Save &amp; Back to List
                </button>
              </div>
            </div>
          ) : workout.strengthExercises.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 px-4 py-6 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
              No exercises logged yet — click <strong>Add Exercises</strong> to document weights, sets &amp; reps for this session.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="py-2 pr-4">Exercise</th>
                    <th className="px-3 py-2">Focus</th>
                    <th className="px-3 py-2">Sets (Reps × Weight)</th>
                    <th className="py-2 pl-3 text-right">Volume</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800/70">
                  {workout.strengthExercises.map((ex, idx) => {
                    const volKg = computeExerciseVolumeKg(ex);
                    return (
                      <tr key={idx}>
                        <td className="py-2.5 pr-4 font-semibold text-slate-900 dark:text-white">
                          {ex.name}
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className="rounded-md px-2 py-0.5 text-[10px] font-bold"
                            style={{
                              backgroundColor: `${MUSCLE_GROUP_COLORS[ex.muscleGroup]}22`,
                              color: MUSCLE_GROUP_COLORS[ex.muscleGroup],
                            }}
                          >
                            {MUSCLE_GROUP_LABELS[ex.muscleGroup]}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 font-medium text-slate-700 dark:text-slate-200">
                          {formatExerciseSetsSummary(ex, units)}
                        </td>
                        <td className="py-2.5 pl-3 text-right text-slate-500 dark:text-slate-400">
                          {volKg > 0
                            ? `${Math.round(convertWeight(volKg, units)).toLocaleString('en-US')} ${weightUnit(units)}`
                            : '—'}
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
      </>
      )}

      {/* Charts & Telemetry Tab: Route Map, 1Hz Chart, Zones, MMP & Laps */}
      {activeTab === 'charts' && (
      <>
      {/* Interactive Route Map (GPS Rides) */}
      {workout.hasGps && streams && (
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Interactive Route Map
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Hover over the 1Hz chart below to track your live position · Brushed segments highlight in cyan
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                Start
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-red-500" />
                Finish
              </span>
              {brushIndexRange && (
                <span className="inline-flex items-center gap-1 text-cyan-500">
                  <span className="h-2.5 w-2.5 rounded-full bg-cyan-400" />
                  Brushed Slice
                </span>
              )}
            </div>
          </div>
          <WorkoutRouteMap
            streams={streams}
            theme={theme}
            cursorIndex={cursorIndex}
            highlightRange={brushIndexRange}
            className="h-[320px] w-full"
          />
        </section>
      )}

      {/* 1Hz Interactive Telemetry Chart + Brush-to-Inspect (when 1Hz streams exist) */}
      {streams && streams.elapsedSec.length > 0 && (
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                1Hz Telemetry Explorer
              </h2>
              <ChartInfoButton
                title="1Hz Telemetry Explorer & W'bal"
                whatItShows="Second-by-second Power (orange), Heart Rate (red), Elevation (gray), Draft % (cyan), Cadence (purple dotted), and Skiba W'bal % (violet — your anaerobic tank remaining above Critical Power)."
                howToRead="Toggle channels with the pills on the right, zoom with your mouse wheel or bottom slider, or click 'Brush Segment' and drag across any climb/interval to inspect its exact power, HR, and grade."
                target="On steady Zone 2 rides, W'bal stays near 100% and HR tracks smoothly alongside power. On hard climbs/intervals, watch W'bal dip when power exceeds CP and recharge when you ease off."
              />
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {brushMode
                ? 'Drag horizontally across the chart to inspect any climb or interval'
                : 'Zoom & pan with mouse wheel or slider · Enable Brush Segment to inspect any slice'}
              {pointMeta
                ? ` · ${pointMeta.shown.toLocaleString()} / ${pointMeta.total.toLocaleString()} pts`
                : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => setBrushMode((b) => !b)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-bold transition ${
                brushMode
                  ? 'border-cyan-500 bg-cyan-500/15 text-cyan-600 dark:text-cyan-300'
                  : 'border-slate-300 bg-white text-slate-700 hover:border-cyan-500/50 hover:text-cyan-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
              }`}
            >
              <Crosshair className="h-3.5 w-3.5" />
              {brushMode ? 'Brushing Active' : 'Brush Segment'}
            </button>
            {brushIndexRange && (
              <button
                type="button"
                onClick={clearBrush}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2 py-1 font-semibold text-slate-500 hover:text-red-500 dark:border-slate-700 dark:text-slate-300"
              >
                <X className="h-3.5 w-3.5" />
                Clear
              </button>
            )}
            <span className="mx-1 hidden h-4 w-px bg-slate-200 dark:bg-slate-800 sm:inline-block" />
            {[
              { label: 'Power', active: showPower, set: setShowPower, color: '#f97316' },
              { label: 'HR', active: showHr, set: setShowHr, color: '#f43f5e' },
              { label: 'Elevation', active: showElevation, set: setShowElevation, color: '#64748b' },
              ...(workout.draftStats.hasDraft
                ? [{ label: 'Draft %', active: showDraft, set: setShowDraft, color: '#22d3ee' }]
                : []),
              ...(wBalPct.length > 0
                ? [{ label: "W'bal %", active: showWBal, set: setShowWBal, color: '#8b5cf6' }]
                : []),
              { label: 'Cadence', active: showCadence, set: setShowCadence, color: '#a855f7' },
            ].map((ch) => (
              <button
                key={ch.label}
                onClick={() => ch.set(!ch.active)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-semibold transition ${
                  ch.active
                    ? 'border-slate-300 bg-slate-100 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white'
                    : 'border-transparent text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300'
                }`}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: ch.active ? ch.color : '#64748b' }}
                />
                {ch.label}
              </button>
            ))}
          </div>
        </div>

        <EChart
          option={telemetryOption}
          className="h-[380px] w-full"
          onChartReady={(inst) => {
            chartInstanceRef.current = inst;
          }}
          onEvents={telemetryEvents}
        />

        {/* Brushed Segment Live Inspector Panel */}
        {(segmentLoading || segmentStats) && (
          <div className="mt-4 rounded-xl border border-cyan-500/35 bg-cyan-500/6 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-cyan-700 dark:text-cyan-300">
                <Crosshair className="h-4 w-4" />
                Brushed Segment Inspector
                {segmentStats && (
                  <span className="font-mono font-normal text-slate-500 dark:text-slate-400">
                    ({formatClockDuration(segmentStats.startSec)} →{' '}
                    {formatClockDuration(segmentStats.endSec)} ·{' '}
                    {formatDuration(segmentStats.durationSec)})
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={clearBrush}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              >
                Dismiss
              </button>
            </div>

            {segmentLoading ? (
              <div className="mt-3 flex items-center gap-2 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-cyan-500" />
                Computing 1Hz segment analytics…
              </div>
            ) : (
              segmentStats && (
                <div className="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4 lg:grid-cols-8">
                  <div className="rounded-lg bg-white/80 p-2.5 dark:bg-slate-900/80">
                    <div className="text-[10px] font-semibold uppercase text-slate-500">Avg / NP</div>
                    <div className="mt-0.5 font-bold tabular-nums text-orange-500">
                      {formatWatts(segmentStats.avgPower)} / {formatWatts(segmentStats.normalizedPower)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white/80 p-2.5 dark:bg-slate-900/80">
                    <div className="text-[10px] font-semibold uppercase text-slate-500">IF · W/kg</div>
                    <div className="mt-0.5 font-bold tabular-nums text-slate-900 dark:text-white">
                      {segmentStats.intensityFactor?.toFixed(2) ?? '—'} ·{' '}
                      {segmentStats.wPerKg != null ? `${segmentStats.wPerKg.toFixed(2)}` : '—'}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white/80 p-2.5 dark:bg-slate-900/80">
                    <div className="text-[10px] font-semibold uppercase text-slate-500">Avg / Max HR</div>
                    <div className="mt-0.5 font-bold tabular-nums text-rose-500">
                      {formatBpm(segmentStats.avgHr)} / {formatBpm(segmentStats.maxHr)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white/80 p-2.5 dark:bg-slate-900/80">
                    <div className="text-[10px] font-semibold uppercase text-slate-500">Distance</div>
                    <div className="mt-0.5 font-bold tabular-nums text-slate-900 dark:text-white">
                      {formatDistance(segmentStats.distanceM, units)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white/80 p-2.5 dark:bg-slate-900/80">
                    <div className="text-[10px] font-semibold uppercase text-slate-500">Climb · Grade</div>
                    <div className="mt-0.5 font-bold tabular-nums text-slate-900 dark:text-white">
                      {formatElevation(segmentStats.elevationGainM, units)}
                      {segmentStats.avgGradePct != null ? ` (${segmentStats.avgGradePct.toFixed(1)}%)` : ''}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white/80 p-2.5 dark:bg-slate-900/80">
                    <div className="text-[10px] font-semibold uppercase text-slate-500">Speed</div>
                    <div className="mt-0.5 font-bold tabular-nums text-slate-900 dark:text-white">
                      {formatSpeed(segmentStats.avgSpeedMps, units)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white/80 p-2.5 dark:bg-slate-900/80">
                    <div className="text-[10px] font-semibold uppercase text-slate-500">Cadence</div>
                    <div className="mt-0.5 font-bold tabular-nums text-purple-500">
                      {formatRpm(segmentStats.avgCadence)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white/80 p-2.5 dark:bg-slate-900/80">
                    <div className="text-[10px] font-semibold uppercase text-slate-500">
                      {segmentStats.avgDraftPct != null ? 'Avg Draft' : 'Eff. Factor'}
                    </div>
                    <div className="mt-0.5 font-bold tabular-nums text-cyan-500">
                      {segmentStats.avgDraftPct != null
                        ? formatPercent(segmentStats.avgDraftPct)
                        : segmentStats.efficiencyFactor?.toFixed(2) ?? '—'}
                    </div>
                  </div>
                </div>
              )
            )}
          </div>
        )}
      </section>
      )}

      {/* Dedicated Zone vs. Time Bar Charts (Power Z1–Z7 & HR Z1–Z5) */}
      {(workout.powerZones.some((z) => z.seconds > 0) ||
        workout.hrZones.some((z) => z.seconds > 0)) && (
        <ZoneTimeBarChart
          powerZones={workout.powerZones}
          hrZones={workout.hrZones}
          ftpWatts={workout.ftpUsed}
          lthr={workout.lthrUsed}
          powerZoneDefs={profile?.powerZones}
          hrZoneDefs={profile?.hrZones}
          title={
            workout.workoutType === 'strength' || workout.workoutType === 'hike'
              ? 'Time in Heart Rate Zone'
              : 'Time in Zone — This Ride'
          }
          subtitle={
            workout.workoutType === 'strength' || workout.workoutType === 'hike'
              ? `Heart Rate zone distribution (LTHR ${workout.lthrUsed} bpm)`
              : `Individual Power (FTP ${workout.ftpUsed} W) and Heart Rate (LTHR ${workout.lthrUsed} bpm) zones vs. time`
          }
        />
      )}

      {/* Ride MMP vs All-Time Best (cycling / power workouts only) */}
      {workout.mmp.length > 0 && (
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Ride Power Curve vs. All-Time Best
            </h2>
            <ChartInfoButton
              title="Ride Power Curve (MMP) vs. All-Time Best"
              whatItShows="Compares the highest average power you held on THIS ride across durations (5s to 60m+) against your dashed All-Time Best curve."
              howToRead="Wherever the orange line touches or exceeds the gray dashed line, you matched or broke an All-Time Personal Record for that duration."
              target="Steady endurance rides will sit comfortably below your all-time curve on the left (short sprints) and closer on the right (30–60m)."
            />
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Peak mean maximal watts across standard durations
          </p>
          <EChart option={mmpOption} className="mt-2 h-[260px] w-full" />
        </section>
      )}

      {/* Laps Table (if laps present) */}
      {laps.length > 0 && (
        <section className="rounded-2xl border border-slate-200/80 bg-white shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
          <div className="flex items-center gap-2 border-b border-slate-200/80 px-5 py-4 dark:border-slate-800">
            <Layers className="h-4 w-4 text-orange-500" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Laps &amp; Intervals ({laps.length})
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="px-5 py-2.5">Lap</th>
                  <th className="px-3 py-2.5 text-right">Duration</th>
                  <th className="px-3 py-2.5 text-right">Distance</th>
                  <th className="px-3 py-2.5 text-right">Avg Power</th>
                  <th className="px-3 py-2.5 text-right">NP</th>
                  <th className="px-3 py-2.5 text-right">Avg HR</th>
                  <th className="px-3 py-2.5 text-right">Cadence</th>
                  <th className="px-3 py-2.5 text-right">Speed</th>
                  {workout.draftStats.hasDraft && (
                    <th className="px-4 py-2.5 text-right">Draft</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800/70">
                {laps.map((lap) => (
                  <tr key={lap.lapIndex} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-5 py-2.5 font-semibold text-slate-900 dark:text-white">
                      Lap {lap.lapIndex}
                    </td>
                    <td className="px-3 py-2.5 text-right text-slate-700 dark:text-slate-200">
                      {formatClockDuration(lap.durationSec)}
                    </td>
                    <td className="px-3 py-2.5 text-right text-slate-700 dark:text-slate-200">
                      {formatDistance(lap.distanceM, units)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold text-orange-600 dark:text-orange-400">
                      {formatWatts(lap.avgPower)}
                    </td>
                    <td className="px-3 py-2.5 text-right text-slate-700 dark:text-slate-200">
                      {formatWatts(lap.normalizedPower)}
                    </td>
                    <td className="px-3 py-2.5 text-right text-rose-500">
                      {formatBpm(lap.avgHr)}
                    </td>
                    <td className="px-3 py-2.5 text-right text-slate-600 dark:text-slate-300">
                      {formatRpm(lap.avgCadence)}
                    </td>
                    <td className="px-3 py-2.5 text-right text-slate-600 dark:text-slate-300">
                      {formatSpeed(lap.avgSpeedMps, units)}
                    </td>
                    {workout.draftStats.hasDraft && (
                      <td className="px-4 py-2.5 text-right text-cyan-500">
                        {lap.avgDraftPct != null ? (
                          <span className="inline-flex items-center gap-0.5">
                            <Wind className="h-3 w-3" />
                            {lap.avgDraftPct.toFixed(0)}%
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      </>
      )}
    </div>
  );
};
