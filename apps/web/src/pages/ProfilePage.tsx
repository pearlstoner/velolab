import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  Award,
  CheckCircle2,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  HardDrive,
  Heart,
  History,
  Loader2,
  Moon,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  User,
  Zap,
} from 'lucide-react';
import {
  DEFAULT_HR_ZONES,
  DEFAULT_POWER_ZONES,
  ageFromBirthYear,
  convertWeight,
  estimateVo2Max,
  evaluateFullPowerProfile,
  evaluateVo2Max,
  formatWatts,
  formatWeight,
  getAgeBracket,
  lbToKg,
  weightUnit,
  type AnchorSource,
  type IntervalsSyncConfig,
  type MmpPoint,
  type PriorBlockState,
  type ProfileSnapshot,
  type QuickFindLogEntry,
  type RiderSex,
  type ZoneDefinition,
} from '@velolab/shared';
import { api, type BackupInfoResponse, type ProfileResponse } from '../api';
import { useApp } from '../context/AppContext';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatShortDate(iso: string): string {
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export const ProfilePage: React.FC = () => {
  const { units, dataVersion, refreshData } = useApp();

  const [data, setData] = useState<ProfileResponse | null>(null);
  const [backupInfo, setBackupInfo] = useState<BackupInfoResponse | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [intervalsCfg, setIntervalsCfg] = useState<IntervalsSyncConfig | null>(null);
  const [intervalsAthleteId, setIntervalsAthleteId] = useState('');
  const [intervalsApiKey, setIntervalsApiKey] = useState('');
  const [intervalsBusy, setIntervalsBusy] = useState(false);
  const [intervalsMsg, setIntervalsMsg] = useState<string | null>(null);
  const [intervalsErr, setIntervalsErr] = useState<string | null>(null);
  const [quickFindLogs, setQuickFindLogs] = useState<QuickFindLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Editor form state
  const [effectiveDate, setEffectiveDate] = useState('2020-01-01');
  const [ftpWatts, setFtpWatts] = useState('250');
  const [weightInput, setWeightInput] = useState('75');
  const [maxHr, setMaxHr] = useState('188');
  const [restingHr, setRestingHr] = useState('54');
  const [lthr, setLthr] = useState('170');
  const [birthYear, setBirthYear] = useState('');
  const [sex, setSex] = useState<RiderSex | ''>('');
  const [lt1PowerWatts, setLt1PowerWatts] = useState('');
  const [lt1HrBpm, setLt1HrBpm] = useState('');
  const [ftpSource, setFtpSource] = useState<AnchorSource>('estimated');
  const [lthrSource, setLthrSource] = useState<AnchorSource>('estimated');
  const [gradualIntensityGuard, setGradualIntensityGuard] = useState(false);
  const [medicalContextNote, setMedicalContextNote] = useState('');
  const [typicalWeeklyTss, setTypicalWeeklyTss] = useState('');
  const [priorBlockState, setPriorBlockState] = useState<PriorBlockState>('normal');
  const [sleepNeedHours, setSleepNeedHours] = useState('7.5');
  const [strideLengthM, setStrideLengthM] = useState('0.75');
  const [timezone, setTimezone] = useState('America/New_York');
  const [notes, setNotes] = useState('');
  const [anchorChangeReason, setAnchorChangeReason] = useState('');
  const [medicalPromptDismissed, setMedicalPromptDismissed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('velolab_medical_prompt_dismissed') === '1';
    } catch {
      return false;
    }
  });
  const dismissMedicalPrompt = () => {
    setMedicalPromptDismissed(true);
    try {
      window.localStorage.setItem('velolab_medical_prompt_dismissed', '1');
    } catch {
      // ignore
    }
  };
  const [powerZones, setPowerZones] = useState<ZoneDefinition[]>(DEFAULT_POWER_ZONES);
  const [hrZones, setHrZones] = useState<ZoneDefinition[]>(DEFAULT_HR_ZONES);
  const [recalcOnSave, setRecalcOnSave] = useState(true);
  const [profileTab, setProfileTab] = useState<'thresholds' | 'sync' | 'history'>('thresholds');

  const loadSnapshotIntoForm = (snap: ProfileSnapshot, currentUnits = units) => {
    setEffectiveDate(snap.effectiveDate);
    setFtpWatts(String(Math.round(snap.ftpWatts)));
    setWeightInput(convertWeight(snap.weightKg, currentUnits).toFixed(1));
    setMaxHr(String(Math.round(snap.maxHr)));
    setRestingHr(String(Math.round(snap.restingHr)));
    setLthr(String(Math.round(snap.lthr)));
    setBirthYear(snap.birthYear != null ? String(snap.birthYear) : '');
    setSex(snap.sex ?? '');
    setLt1PowerWatts(snap.lt1PowerWatts != null ? String(Math.round(snap.lt1PowerWatts)) : '');
    setLt1HrBpm(snap.lt1HrBpm != null ? String(Math.round(snap.lt1HrBpm)) : '');
    setFtpSource(snap.ftpSource === 'tested' ? 'tested' : 'estimated');
    setLthrSource(snap.lthrSource === 'tested' ? 'tested' : 'estimated');
    setGradualIntensityGuard(Boolean(snap.gradualIntensityGuard));
    setMedicalContextNote(snap.medicalContextNote ?? '');
    setTypicalWeeklyTss(snap.typicalWeeklyTss != null ? String(Math.round(snap.typicalWeeklyTss)) : '');
    setPriorBlockState(snap.priorBlockState ?? 'normal');
    setSleepNeedHours(snap.sleepNeedHours != null ? String(snap.sleepNeedHours) : '7.5');
    setStrideLengthM(snap.strideLengthM != null ? String(snap.strideLengthM) : '0.75');
    setTimezone(snap.timezone ?? 'America/New_York');
    setNotes(snap.notes ?? '');
    setPowerZones(snap.powerZones.length > 0 ? snap.powerZones : DEFAULT_POWER_ZONES);
    setHrZones(snap.hrZones.length > 0 ? snap.hrZones : DEFAULT_HR_ZONES);
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    Promise.all([
      api.getProfile(),
      api.getBackupInfo(),
      api.getIntervalsConfig(),
      api.getQuickFindLogs().catch(() => ({ logs: [] })),
    ])
      .then(([res, bInfo, iCfg, qfRes]) => {
        if (cancelled) return;
        setData(res);
        setBackupInfo(bInfo);
        setIntervalsCfg(iCfg);
        setQuickFindLogs(qfRes.logs);
        if (iCfg.athleteId) setIntervalsAthleteId(iCfg.athleteId);
        loadSnapshotIntoForm(res.current, units);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Failed to load profile');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataVersion]);

  // Keep weight input synced when global Metric/Imperial toggle changes
  useEffect(() => {
    if (!data) return;
    const match = data.snapshots.find((s) => s.effectiveDate === effectiveDate) ?? data.current;
    setWeightInput(convertWeight(match.weightKg, units).toFixed(1));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [units]);

  const parsedWeightKg = useMemo(() => {
    const num = Number(weightInput);
    if (!Number.isFinite(num) || num <= 0) return data?.current.weightKg ?? 75;
    return units === 'imperial' ? lbToKg(num) : num;
  }, [weightInput, units, data]);

  const parsedFtp = useMemo(() => {
    const num = Number(ftpWatts);
    return Number.isFinite(num) && num > 0 ? num : (data?.current.ftpWatts ?? 250);
  }, [ftpWatts, data]);

  const parsedLthr = useMemo(() => {
    const num = Number(lthr);
    return Number.isFinite(num) && num > 0 ? num : (data?.current.lthr ?? 170);
  }, [lthr, data]);

  const parsedMaxHr = useMemo(() => {
    const num = Number(maxHr);
    return Number.isFinite(num) && num > 0 ? num : (data?.current.maxHr ?? 188);
  }, [maxHr, data]);

  const estimatedLthrFromMax = useMemo(
    () => Math.round(parsedMaxHr * 0.88),
    [parsedMaxHr]
  );

  const lthrTooHigh = parsedLthr >= parsedMaxHr || parsedLthr > Math.round(parsedMaxHr * 0.95);

  const parsedAge = useMemo(() => {
    const yr = birthYear.trim() ? Number(birthYear) : null;
    return ageFromBirthYear(yr);
  }, [birthYear]);

  const parsedSex: RiderSex | null = sex === '' ? null : sex;

  const powerProfile = useMemo(() => {
    const mmp: MmpPoint[] = data?.allTimeMmp ?? [];
    return evaluateFullPowerProfile(mmp, parsedFtp, parsedWeightKg, parsedAge, parsedSex);
  }, [data, parsedFtp, parsedWeightKg, parsedAge, parsedSex]);

  const vo2Estimate = useMemo(() => {
    const best5m = data?.allTimeMmp.find((p) => p.durationSec === 300)?.watts ?? null;
    return estimateVo2Max({
      best5mWatts: best5m,
      ftpWatts: parsedFtp,
      weightKg: parsedWeightKg,
      maxHr: parsedMaxHr,
      restingHr: Number(restingHr) || null,
    });
  }, [data, parsedFtp, parsedWeightKg, parsedMaxHr, restingHr]);

  const vo2Rating = useMemo(
    () => evaluateVo2Max(vo2Estimate?.value ?? null, parsedAge, parsedSex),
    [vo2Estimate, parsedAge, parsedSex]
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await api.saveProfile({
        effectiveDate,
        ftpWatts: Math.round(parsedFtp),
        weightKg: Math.round(parsedWeightKg * 10) / 10,
        maxHr: Math.round(Number(maxHr) || 188),
        restingHr: Math.round(Number(restingHr) || 54),
        lthr: Math.round(Number(lthr) || 170),
        birthYear: birthYear.trim() ? Math.round(Number(birthYear)) : null,
        sex: parsedSex,
        lt1PowerWatts: lt1PowerWatts.trim() ? Math.round(Number(lt1PowerWatts)) : null,
        lt1HrBpm: lt1HrBpm.trim() ? Math.round(Number(lt1HrBpm)) : null,
        ftpSource,
        lthrSource,
        gradualIntensityGuard,
        medicalContextNote: medicalContextNote.trim() || null,
        typicalWeeklyTss: typicalWeeklyTss.trim() ? Math.round(Number(typicalWeeklyTss)) : null,
        priorBlockState,
        sleepNeedHours: sleepNeedHours.trim() ? Number(sleepNeedHours) : 7.5,
        strideLengthM: strideLengthM.trim() ? Number(strideLengthM) : 0.75,
        timezone: timezone.trim() || 'America/New_York',
        powerZones,
        hrZones,
        notes: notes.trim() || null,
        anchorChangeReason: anchorChangeReason.trim() || null,
        recalculate: recalcOnSave,
      });
      setAnchorChangeReason('');
      setStatusMsg(
        recalcOnSave
          ? `Saved profile (${res.snapshot.effectiveDate}) and recalculated ${res.recalculatedCount} ride${res.recalculatedCount === 1 ? '' : 's'}.`
          : `Saved profile snapshot for ${res.snapshot.effectiveDate}.`
      );
      refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save profile');
    } finally {
      setBusy(false);
    }
  };

  const handleApplyImplied = async (applyHr: boolean) => {
    setBusy(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await api.applyImpliedProfile({ applyHr });
      setStatusMsg(
        `Applied Implied eFTP (${Math.round(res.snapshot.ftpWatts)} W${
          applyHr ? `, Max HR ${res.snapshot.maxHr} / LTHR ${res.snapshot.lthr} bpm` : ''
        }) and recalculated ${res.recalculatedCount} ride${res.recalculatedCount === 1 ? '' : 's'}!`
      );
      refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply implied eFTP');
    } finally {
      setBusy(false);
    }
  };

  const handleRecalculateAll = async () => {
    setBusy(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await api.recalculateWorkouts();
      setStatusMsg(
        `Recalculated ${res.recalculatedCount} ride${res.recalculatedCount === 1 ? '' : 's'} against historical profile snapshots.`
      );
      refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to recalculate rides');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSnapshot = async (snap: ProfileSnapshot) => {
    if (!window.confirm(`Delete profile snapshot from ${snap.effectiveDate}?`)) return;
    setBusy(true);
    setError(null);
    setStatusMsg(null);
    try {
      await api.deleteProfileSnapshot(snap.id);
      setStatusMsg(`Deleted snapshot ${snap.effectiveDate}.`);
      refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete snapshot');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateLocalSnapshot = async () => {
    setBackupBusy(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await api.createBackupSnapshot();
      setBackupInfo((prev) => (prev ? { ...prev, snapshots: res.snapshots } : prev));
      setStatusMsg(
        `Created local backup snapshot ${res.created.filename} (${(res.created.sizeBytes / 1024).toFixed(0)} KB).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create local backup snapshot');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleNewSnapshot = () => {
    setEffectiveDate(todayIso());
    setNotes('');
  };

  const updateZonePct = (
    setter: React.Dispatch<React.SetStateAction<ZoneDefinition[]>>,
    index: number,
    field: 'minPct' | 'maxPct',
    pctInt: string
  ) => {
    const val = pctInt.trim() === '' ? null : Number(pctInt) / 100;
    setter((prev) =>
      prev.map((z, idx) => {
        if (idx !== index) return z;
        if (field === 'minPct') {
          return { ...z, minPct: val !== null && Number.isFinite(val) ? Math.max(0, val) : 0 };
        }
        return {
          ...z,
          maxPct: val !== null && Number.isFinite(val) ? Math.max(0, val) : null,
        };
      })
    );
  };

  if (loading && !data) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 text-slate-500 dark:text-slate-400">
        <Loader2 className="h-8 w-8 animate-spin text-orange-500" />
        <p className="text-sm font-medium">Loading rider profile &amp; benchmarks…</p>
      </div>
    );
  }

  const implied = data?.impliedProfile;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Rider Profile &amp; Physiology
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Calibrate FTP, heart rate thresholds, age-graded Masters benchmarks, and historical snapshots.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleNewSnapshot}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-orange-500/50 hover:text-orange-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:text-orange-400"
          >
            <Plus className="h-3.5 w-3.5" />
            New Dated Snapshot
          </button>
          <button
            type="button"
            onClick={handleRecalculateAll}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-cyan-500/50 hover:text-cyan-600 disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:text-cyan-400"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
            Recalculate All Rides
          </button>
        </div>
      </div>

      {/* 3-Tab Switcher: Thresholds & Zones · Sync & Backups · History */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-2 dark:border-slate-800">
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          {(
            [
              { id: 'thresholds', label: 'Thresholds & Zones' },
              { id: 'sync', label: 'Sync & Backups' },
              { id: 'history', label: `History (${data?.snapshots.length ?? 0})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setProfileTab(item.id)}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                profileTab === item.id
                  ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <span className="text-[11px] text-slate-400">
          {profileTab === 'thresholds'
            ? 'FTP, HR thresholds, LT1 talk-test anchors & training zones'
            : profileTab === 'sync'
              ? 'Intervals.icu sleep/HRV sync & local SQLite/CSV backups'
              : 'Dated profile snapshots & quick-find search log'}
        </span>
      </div>

      {/* Alerts */}
      {error && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs font-medium text-red-700 dark:text-red-300">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}
      {statusMsg && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs font-medium text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {statusMsg}
        </div>
      )}

      {/* TAB 1: Thresholds & Zones */}
      {profileTab === 'thresholds' && (
      <>
      {/* Top Row: Auto-Implied eFTP Card + Masters Age-Graded Power Profile */}
      <section id="physiology" className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Implied eFTP & Observed HR */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80 lg:col-span-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-500/12 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-orange-600 dark:text-orange-400">
                <Sparkles className="h-3 w-3" />
                No Formal FTP Test Needed
              </span>
              <h2 className="mt-2 text-base font-bold text-slate-900 dark:text-white">
                Auto-Implied eFTP &amp; Observed HR
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Estimated from your best sustained efforts across{' '}
                {implied?.ridesAnalyzed ?? 0}{' '}
                {implied?.usedRealRidesOnly ? 'real' : 'recorded'} ride
                {implied?.ridesAnalyzed === 1 ? '' : 's'}
              </p>
            </div>
            {implied?.impliedFtpWatts != null && (
              <div className="text-right">
                <div className="text-3xl font-extrabold tracking-tight tabular-nums text-orange-500">
                  {implied.impliedFtpWatts} W
                </div>
                {implied.deltaWatts != null && (
                  <div
                    className={`text-xs font-bold tabular-nums ${
                      implied.deltaWatts > 0
                        ? 'text-emerald-500'
                        : implied.deltaWatts < 0
                          ? 'text-amber-500'
                          : 'text-slate-400'
                    }`}
                  >
                    {implied.deltaWatts > 0 ? '+' : ''}
                    {implied.deltaWatts} W vs. set {implied.currentFtpWatts} W
                  </div>
                )}
              </div>
            )}
          </div>

          {implied?.impliedFtpWatts != null ? (
            <>
              {implied.bestEstimate && (
                <div className="mt-4 rounded-xl border border-slate-200/80 bg-slate-50/80 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="font-semibold text-slate-700 dark:text-slate-200">
                    Anchor effort: Best {implied.bestEstimate.label} ({implied.bestEstimate.peakWatts}{' '}
                    W × {Math.round(implied.bestEstimate.factor * 100)}% ={' '}
                    <span className="text-orange-500">{implied.bestEstimate.impliedFtpWatts} W</span>)
                  </div>
                  <div className="mt-0.5 text-slate-500 dark:text-slate-400">
                    From{' '}
                    <Link
                      to={`/workouts/${implied.bestEstimate.workoutId}`}
                      className="font-semibold text-orange-600 hover:underline dark:text-orange-400"
                    >
                      {implied.bestEstimate.workoutTitle}
                    </Link>{' '}
                    on {formatShortDate(implied.bestEstimate.achievedAt)}
                  </div>
                </div>
              )}

              {/* Multi-duration breakdown */}
              {implied.estimates.length > 0 && (
                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {implied.estimates.map((est) => {
                    const isBest = implied.bestEstimate?.durationSec === est.durationSec;
                    return (
                      <div
                        key={est.durationSec}
                        className={`rounded-xl border p-2.5 text-xs ${
                          isBest
                            ? 'border-orange-500/50 bg-orange-500/8'
                            : 'border-slate-200/70 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/40'
                        }`}
                      >
                        <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          <span>Best {est.label}</span>
                          <span>×{est.factor.toFixed(2)}</span>
                        </div>
                        <div className="mt-1 flex items-baseline justify-between tabular-nums">
                          <span className="font-bold text-slate-900 dark:text-white">
                            {est.impliedFtpWatts} W
                          </span>
                          <span className="text-[11px] text-slate-500">({est.peakWatts} W)</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Observed HR row */}
              {(implied.observedMaxHr != null || implied.suggestedLthr != null) && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/20 bg-rose-500/5 px-3.5 py-2.5 text-xs">
                  <div className="flex items-center gap-2 text-rose-700 dark:text-rose-300">
                    <Heart className="h-4 w-4 text-rose-500" />
                    <span>
                      Observed Max HR:{' '}
                      <strong className="tabular-nums">
                        {implied.observedMaxHr != null ? `${implied.observedMaxHr} bpm` : '—'}
                      </strong>
                    </span>
                    <span className="text-slate-400">·</span>
                    <span>
                      Suggested LTHR:{' '}
                      <strong className="tabular-nums">
                        {implied.suggestedLthr != null ? `${implied.suggestedLthr} bpm` : '—'}
                      </strong>
                    </span>
                  </div>
                </div>
              )}

              {/* One-click Apply buttons */}
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleApplyImplied(false)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-4 py-2 text-xs font-bold text-white shadow-sm shadow-orange-500/25 transition hover:bg-orange-600 disabled:opacity-50"
                >
                  <Zap className="h-3.5 w-3.5" />
                  Use Implied eFTP ({implied.impliedFtpWatts} W) &amp; Recalculate
                </button>
                {implied.observedMaxHr != null && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleApplyImplied(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-rose-500/50 hover:text-rose-600 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:text-rose-400"
                  >
                    <Heart className="h-3.5 w-3.5 text-rose-500" />
                    Apply eFTP + Observed HR
                  </button>
                )}
              </div>
              <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                Recalculating updates IF, TSS, power zones, and automatically re-classifies ride types
                (preserving any rides you manually categorized).
              </p>
            </>
          ) : (
            <div className="mt-4 rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
              Import at least one ride (≥ 5 minutes) with power data to compute your automatic implied
              eFTP and observed heart-rate thresholds.
            </div>
          )}
        </div>

        {/* Masters Age-Graded Power Profile */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80 lg:col-span-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-cyan-500/12 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-cyan-700 dark:text-cyan-300">
                  <Award className="h-3 w-3" />
                  {powerProfile.bracket.label}
                  {parsedSex ? ` · ${parsedSex.charAt(0).toUpperCase() + parsedSex.slice(1)}` : ''}
                </span>
                {powerProfile.overallTier && (
                  <span
                    className="rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                    style={{
                      backgroundColor: `${powerProfile.overallTier.color}22`,
                      color: powerProfile.overallTier.color,
                    }}
                  >
                    {powerProfile.overallTier.shortLabel}
                  </span>
                )}
              </div>
              <h2 className="mt-2 text-base font-bold text-slate-900 dark:text-white">
                Age-Graded Power Profile
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {parsedAge != null
                  ? `Benchmarked against ${powerProfile.bracket.label} cyclists (age ${parsedAge})`
                  : 'Set your Birth Year & Sex below for Masters age-graded benchmarks'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {vo2Estimate && (
                <div className="rounded-xl border border-purple-500/25 bg-purple-500/8 px-3 py-2 text-right">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-purple-600 dark:text-purple-300">
                    Est. VO2 Max
                  </div>
                  <div className="text-sm font-extrabold tabular-nums text-purple-600 dark:text-purple-300">
                    {vo2Estimate.value.toFixed(1)}{' '}
                    <span className="text-[10px] font-normal">mL/kg/min</span>
                  </div>
                  {vo2Rating && (
                    <div
                      className="text-[10px] font-bold"
                      style={{ color: vo2Rating.color }}
                    >
                      {vo2Rating.tierLabel} ({vo2Rating.ageGroupLabel})
                    </div>
                  )}
                </div>
              )}
              {powerProfile.ageGradedFtpEquivalentWPerKg != null && parsedAge != null && parsedAge >= 35 && (
                <div className="rounded-xl border border-slate-200/80 bg-slate-50 px-3 py-2 text-right dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Age-Graded Equiv.
                  </div>
                  <div className="text-sm font-extrabold tabular-nums text-cyan-600 dark:text-cyan-400">
                    {powerProfile.ageGradedFtpEquivalentWPerKg.toFixed(2)} W/kg
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="mt-4 space-y-3">
            {powerProfile.entries.map((entry) => (
              <div key={entry.key} className="space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-800 dark:text-slate-100">
                      {entry.label}
                    </span>
                    {entry.tier && (
                      <span
                        className="rounded-md px-1.5 py-0.5 text-[10px] font-bold"
                        style={{
                          backgroundColor: `${entry.tier.color}22`,
                          color: entry.tier.color,
                        }}
                      >
                        {entry.tier.shortLabel}
                        {entry.estimatedPercentile != null ? ` · ~${entry.estimatedPercentile}th pct` : ''}
                      </span>
                    )}
                  </div>
                  <div className="tabular-nums text-slate-600 dark:text-slate-300">
                    {entry.wPerKg != null ? (
                      <>
                        <strong className="text-slate-900 dark:text-white">
                          {entry.wPerKg.toFixed(2)} W/kg
                        </strong>{' '}
                        <span className="text-slate-400">({formatWatts(entry.watts)})</span>
                      </>
                    ) : (
                      <span className="text-slate-400">No effort yet</span>
                    )}
                  </div>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${entry.barPct}%`,
                      backgroundColor: entry.tier?.color ?? '#64748b',
                    }}
                  />
                </div>
                {entry.nextTierLabel && entry.nextTierWPerKg != null && (
                  <div className="flex justify-end text-[10px] text-slate-400">
                    Next tier ({entry.nextTierLabel}): {entry.nextTierWPerKg.toFixed(2)} W/kg
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Main Profile Snapshot Form + Editable Zones */}
      <form onSubmit={handleSave} className="space-y-6">
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <User className="h-4 w-4 text-orange-500" />
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Profile Snapshot Settings
              </h2>
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Current W/kg:{' '}
              <strong className="tabular-nums text-slate-900 dark:text-white">
                {parsedWeightKg > 0 ? (parsedFtp / parsedWeightKg).toFixed(2) : '—'} W/kg
              </strong>
              {parsedAge != null && (
                <>
                  {' '}
                  · <span className="text-cyan-500">{getAgeBracket(parsedAge).label}</span>
                </>
              )}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Effective Date
              </span>
              <input
                type="date"
                required
                value={effectiveDate}
                onChange={(e) => setEffectiveDate(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </label>

            <label className="block">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  FTP (Watts)
                </span>
                <select
                  value={ftpSource}
                  onChange={(e) => setFtpSource(e.target.value as AnchorSource)}
                  className="rounded-md border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  title="FTP Anchor Confidence"
                >
                  <option value="estimated">Estimated</option>
                  <option value="tested">Tested</option>
                </select>
              </div>
              <input
                type="number"
                min={50}
                max={600}
                required
                value={ftpWatts}
                onChange={(e) => setFtpWatts(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <span className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400">
                Functional Threshold Power — sustainable ~1-hr power; anchors power zones &amp; TSS.
              </span>
            </label>

            <label className="block">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Weight ({weightUnit(units)})
              </span>
              <input
                type="number"
                step="0.1"
                min={30}
                max={400}
                required
                value={weightInput}
                onChange={(e) => setWeightInput(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </label>

            <label className="block">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Birth Year (for Masters Grading)
              </span>
              <input
                type="number"
                min={1920}
                max={2015}
                placeholder="e.g. 1958"
                value={birthYear}
                onChange={(e) => setBirthYear(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </label>

            <label className="block">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Sex (Benchmarks &amp; hrTSS)
              </span>
              <select
                value={sex}
                onChange={(e) => setSex(e.target.value as RiderSex | '')}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                <option value="">Unspecified</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
                <option value="other">Other</option>
              </select>
            </label>

            <label className="block">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Max HR (bpm)
              </span>
              <input
                type="number"
                min={100}
                max={230}
                required
                value={maxHr}
                onChange={(e) => setMaxHr(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <span className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400">
                Highest heart rate reached during an all-out effort.
              </span>
            </label>

            <label className="block">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  LTHR (bpm)
                </span>
                <div className="flex items-center gap-1.5">
                  <select
                    value={lthrSource}
                    onChange={(e) => setLthrSource(e.target.value as AnchorSource)}
                    className="rounded-md border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                    title="LTHR Anchor Confidence"
                  >
                    <option value="estimated">Estimated</option>
                    <option value="tested">Tested</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      setLthr(String(estimatedLthrFromMax));
                      setLthrSource('estimated');
                    }}
                    className="text-[10px] font-semibold text-orange-600 hover:underline dark:text-orange-400"
                  >
                    ~88% ({estimatedLthrFromMax})
                  </button>
                </div>
              </div>
              <input
                type="number"
                min={90}
                max={215}
                required
                value={lthr}
                onChange={(e) => setLthr(e.target.value)}
                className={`mt-1 w-full rounded-xl border px-3 py-2 text-sm tabular-nums text-slate-900 dark:bg-slate-950 dark:text-white ${
                  lthrTooHigh
                    ? 'border-amber-500 bg-amber-500/10'
                    : 'border-slate-300 bg-slate-50 dark:border-slate-700'
                }`}
              />
              <span className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400">
                Lactate Threshold HR — hardest steady HR for ~45–60 min (sets Friel HR zones).
              </span>
            </label>

            <label className="block">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Awake Resting HR (bpm)
              </span>
              <input
                type="number"
                min={30}
                max={110}
                required
                value={restingHr}
                onChange={(e) => setRestingHr(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <span className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400">
                Awake seated resting HR (distinct from overnight sleep HR of{' '}
                {data?.wellnessBaseline?.rhrAvg30d != null
                  ? `~${Math.round(data.wellnessBaseline.rhrAvg30d)} bpm`
                  : '45–51 bpm'}
                ); used for hrTSS.
              </span>
            </label>
          </div>

          {/* One-time optional Medical / Gradual-Build Context Prompt (E4 — dismissible without penalty) */}
          {!medicalContextNote.trim() && !gradualIntensityGuard && !medicalPromptDismissed && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/90 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/60">
              <span className="text-slate-600 dark:text-slate-300">
                <strong className="text-slate-900 dark:text-white">Optional setup:</strong>{' '}
                You can leave medical context blank or add a personal note below. Masters 65+ maximal sessions default to sensible gradual-build warm-ups either way.
              </span>
              <button
                type="button"
                onClick={dismissMedicalPrompt}
                className="shrink-0 rounded-lg border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:text-slate-900 dark:border-slate-700 dark:text-slate-300"
              >
                Got it
              </button>
            </div>
          )}

          {/* Talk-Test LT1 Anchors & Medical/Safety Context */}
          <div className="mt-4 grid grid-cols-1 gap-4 rounded-xl border border-cyan-500/25 bg-cyan-500/[0.04] p-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Talk-Test LT1 Power Ceiling (W)
              </span>
              <input
                type="number"
                min={50}
                max={450}
                placeholder="e.g. 120"
                value={lt1PowerWatts}
                onChange={(e) => setLt1PowerWatts(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <span className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400">
                Power where speech turns breathy — anchors your Zone 2 power ceiling.
              </span>
            </label>

            <label className="block">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Talk-Test LT1 HR Cap (bpm)
              </span>
              <input
                type="number"
                min={80}
                max={190}
                placeholder="e.g. 125"
                value={lt1HrBpm}
                onChange={(e) => setLt1HrBpm(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <span className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400">
                HR upper cap for Zone 2 (no floor — staying below this is always fine).
              </span>
            </label>

            <div className="sm:col-span-2 flex flex-col justify-between gap-2">
              <label className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={gradualIntensityGuard}
                  onChange={(e) => setGradualIntensityGuard(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-orange-500 focus:ring-orange-500"
                />
                <span>
                  <strong className="font-semibold text-slate-900 dark:text-white">
                    Gradual Intensity &amp; Cardiac Safety Guard
                  </strong>{' '}
                  — requires thorough progressive warm-ups, controlled strength breathing, stop
                  criteria, and cardiologist-awareness notes on vigorous prescriptions.
                </span>
              </label>
              <input
                type="text"
                placeholder="Optional medical/training context note (stored strictly locally)"
                value={medicalContextNote}
                onChange={(e) => setMedicalContextNote(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>

            <label className="block">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Typical Weekly TSS (PMC Prior)
              </span>
              <input
                type="number"
                min={50}
                max={1200}
                placeholder="e.g. 300 (default)"
                value={typicalWeeklyTss}
                onChange={(e) => setTypicalWeeklyTss(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <span className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400">
                Seeds cold-start CTL (weekly ÷ 7) and anchors your 7-day load ratio. Decays naturally over 42 real days.
              </span>
            </label>

            <label className="block">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                State Entering History (ATL Seed)
              </span>
              <select
                value={priorBlockState}
                onChange={(e) => setPriorBlockState(e.target.value as PriorBlockState)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                <option value="normal">Steady / Normal (ATL = 1.0× CTL)</option>
                <option value="hard_block">Coming off Hard Block (ATL = 1.3× CTL)</option>
                <option value="break">Returning from Break (ATL = 0.5× CTL)</option>
              </select>
              <span className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400">
                Adjusts Day-1 acute fatigue prior so early TSB reflects how fresh or loaded you started.
              </span>
            </label>

            <label className="block">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Personal Sleep Need (hrs)
              </span>
              <input
                type="number"
                step="0.1"
                min={5}
                max={10}
                value={sleepNeedHours}
                onChange={(e) => setSleepNeedHours(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <span className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400">
                Anchors the Morning Resources sleep curve &amp; steep cliff below need.
              </span>
            </label>

            <label className="block">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Timezone &amp; Hike Stride (m)
              </span>
              <div className="mt-1 flex gap-2">
                <input
                  type="text"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  placeholder="America/New_York"
                  className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
                <input
                  type="number"
                  step="0.01"
                  min={0.4}
                  max={1.2}
                  value={strideLengthM}
                  onChange={(e) => setStrideLengthM(e.target.value)}
                  className="w-20 rounded-xl border border-slate-300 bg-white px-2 py-2 text-xs tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  title="Walking/hiking stride length in meters"
                />
              </div>
              <span className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400">
                Canonical local timezone for daily scores &amp; stride length for hike step deduplication.
              </span>
            </label>
          </div>

          {/* Anchor Audit Summary Table */}
          {data?.current && (
            <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  Anchor Audit (Active Physiology Anchors)
                </h3>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Effective {data.current.effectiveDate}
                </span>
              </div>
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200/80 text-[10px] font-semibold uppercase text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="py-1.5 pr-3">Anchor</th>
                    <th className="px-2 py-1.5">Value</th>
                    <th className="px-2 py-1.5">Source / Status</th>
                    <th className="py-1.5 pl-2">Confidence</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/60 tabular-nums dark:divide-slate-800/70">
                  <tr>
                    <td className="py-1.5 pr-3 font-semibold text-slate-800 dark:text-slate-200">FTP</td>
                    <td className="px-2 py-1.5 font-bold">{Math.round(data.current.ftpWatts)} W</td>
                    <td className="px-2 py-1.5 text-slate-500 dark:text-slate-400">
                      {data.current.ftpSource === 'tested' ? 'Directly tested' : 'Estimated / implied'}
                    </td>
                    <td className="py-1.5 pl-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          data.current.ftpSource === 'tested'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {data.current.ftpSource === 'tested' ? 'Tested' : 'Estimated'}
                      </span>
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5 pr-3 font-semibold text-slate-800 dark:text-slate-200">LTHR</td>
                    <td className="px-2 py-1.5 font-bold">{Math.round(data.current.lthr)} bpm</td>
                    <td className="px-2 py-1.5 text-slate-500 dark:text-slate-400">
                      {data.current.lthrSource === 'tested' ? 'Directly tested' : 'Estimated from Max HR'}
                    </td>
                    <td className="py-1.5 pl-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          data.current.lthrSource === 'tested'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {data.current.lthrSource === 'tested' ? 'Tested' : 'Estimated'}
                      </span>
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5 pr-3 font-semibold text-slate-800 dark:text-slate-200">
                      LT1 (Talk Test)
                    </td>
                    <td className="px-2 py-1.5 font-bold">
                      {data.current.lt1PowerWatts != null || data.current.lt1HrBpm != null
                        ? [
                            data.current.lt1PowerWatts != null ? `${data.current.lt1PowerWatts} W` : null,
                            data.current.lt1HrBpm != null ? `≤ ${data.current.lt1HrBpm} bpm` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')
                        : 'Not set (using Z2 defaults)'}
                    </td>
                    <td className="px-2 py-1.5 text-slate-500 dark:text-slate-400">
                      Breathy-speech threshold
                    </td>
                    <td className="py-1.5 pl-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          data.current.lt1PowerWatts != null || data.current.lt1HrBpm != null
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                        }`}
                      >
                        {data.current.lt1PowerWatts != null || data.current.lt1HrBpm != null
                          ? 'Anchored'
                          : 'Unset'}
                      </span>
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5 pr-3 font-semibold text-slate-800 dark:text-slate-200">
                      Awake RHR vs. Overnight HR
                    </td>
                    <td className="px-2 py-1.5 font-bold">
                      {Math.round(data.current.restingHr)} bpm awake
                      {data.wellnessBaseline?.rhrAvg30d != null
                        ? ` · ${Math.round(data.wellnessBaseline.rhrAvg30d)} bpm overnight (30d)`
                        : ''}
                    </td>
                    <td className="px-2 py-1.5 text-slate-500 dark:text-slate-400">
                      Profile (hrTSS) vs. Intervals.icu (readiness)
                    </td>
                    <td className="py-1.5 pl-2">
                      <span className="rounded-full bg-cyan-500/15 px-2 py-0.5 text-[10px] font-bold text-cyan-700 dark:text-cyan-300">
                        Separated
                      </span>
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5 pr-3 font-semibold text-slate-800 dark:text-slate-200">Weight</td>
                    <td className="px-2 py-1.5 font-bold">{formatWeight(data.current.weightKg, units)}</td>
                    <td className="px-2 py-1.5 text-slate-500 dark:text-slate-400">Profile snapshot</td>
                    <td className="py-1.5 pl-2">
                      <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                        Active
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>

              {/* Accurate Anchor Change History Log (E5) */}
              {data.anchorChanges && data.anchorChanges.length > 0 && (
                <div className="mt-4 border-t border-slate-200/80 pt-3 dark:border-slate-800">
                  <div className="mb-1.5 text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Anchor Change History
                  </div>
                  <table className="w-full text-left text-[11px]">
                    <thead>
                      <tr className="border-b border-slate-200/70 text-[10px] font-semibold uppercase text-slate-400 dark:border-slate-800">
                        <th className="py-1 pr-2">Date</th>
                        <th className="px-2 py-1">Anchor</th>
                        <th className="px-2 py-1">Change</th>
                        <th className="px-2 py-1">Source</th>
                        <th className="py-1 pl-2">Reason</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/50 tabular-nums dark:divide-slate-800/60">
                      {data.anchorChanges.slice(0, 12).map((ch) => (
                        <tr key={ch.id}>
                          <td className="py-1 pr-2 font-mono text-slate-500">{ch.effectiveDate}</td>
                          <td className="px-2 py-1 font-semibold text-slate-800 dark:text-slate-200">
                            {ch.field}
                          </td>
                          <td className="px-2 py-1">
                            <span className="text-slate-400">{ch.oldValue ?? '—'}</span> →{' '}
                            <strong className="text-slate-900 dark:text-white">{ch.newValue}</strong>
                          </td>
                          <td className="px-2 py-1 text-slate-500">{ch.source}</td>
                          <td className="py-1 pl-2 text-slate-600 dark:text-slate-300">
                            {ch.reason ?? '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {lthrTooHigh && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-200">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                <span>
                  <strong>LTHR ({Math.round(parsedLthr)} bpm) is too close to or above your Max HR ({Math.round(parsedMaxHr)} bpm).</strong>{' '}
                  LTHR is typically 85–90% of Max HR — leaving it this high pushes your Zone 2–5 cutoffs way too high.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setLthr(String(estimatedLthrFromMax))}
                className="shrink-0 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 transition hover:bg-amber-400"
              >
                Set LTHR to {estimatedLthrFromMax} bpm
              </button>
            </div>
          )}

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Snapshot Notes
              </span>
              <input
                type="text"
                placeholder="e.g., Calibrated after winter base block"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Reason for Anchor Change (optional — logged per change)
              </span>
              <input
                type="text"
                placeholder="e.g., Talk-test check on Z2 ride"
                value={anchorChangeReason}
                onChange={(e) => setAnchorChangeReason(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </label>
          </div>

          {/* Save bar */}
          <div className="mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-slate-200/80 pt-4 dark:border-slate-800">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={recalcOnSave}
                onChange={(e) => setRecalcOnSave(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-orange-500"
              />
              Recalculate all rides &amp; re-classify workout types on save
            </label>

            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-xl bg-orange-500 px-5 py-2.5 text-xs font-bold text-white shadow-sm shadow-orange-500/25 transition hover:bg-orange-600 disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Save Profile Snapshot
            </button>
          </div>
        </section>

        {/* Editable Power & HR Zones */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Coggan 7-Zone Power */}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-orange-500" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Power Zones (% of {Math.round(parsedFtp)} W FTP)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPowerZones(DEFAULT_POWER_ZONES)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-orange-500"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </button>
            </div>
            <div className="space-y-2">
              {powerZones.map((z, idx) => (
                <div
                  key={z.zone}
                  className="grid grid-cols-12 items-center gap-2 rounded-xl border border-slate-200/60 bg-slate-50/60 px-3 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-950/40"
                >
                  <div className="col-span-5 flex items-center gap-2 truncate font-semibold text-slate-800 dark:text-slate-100">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: z.color }}
                    />
                    <span>
                      {z.shortName} · {z.name}
                    </span>
                  </div>
                  <div className="col-span-4 flex items-center gap-1">
                    <input
                      type="number"
                      value={Math.round(z.minPct * 100)}
                      onChange={(e) => updateZonePct(setPowerZones, idx, 'minPct', e.target.value)}
                      className="w-14 rounded-lg border border-slate-300 bg-white px-1.5 py-0.5 text-right tabular-nums dark:border-slate-700 dark:bg-slate-900"
                    />
                    <span className="text-slate-400">–</span>
                    {z.maxPct !== null ? (
                      <input
                        type="number"
                        value={Math.round(z.maxPct * 100)}
                        onChange={(e) => updateZonePct(setPowerZones, idx, 'maxPct', e.target.value)}
                        className="w-14 rounded-lg border border-slate-300 bg-white px-1.5 py-0.5 text-right tabular-nums dark:border-slate-700 dark:bg-slate-900"
                      />
                    ) : (
                      <span className="w-14 text-center text-slate-400">∞</span>
                    )}
                    <span className="text-[10px] text-slate-400">%</span>
                  </div>
                  <div className="col-span-3 text-right font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
                    {Math.round(z.minPct * parsedFtp)}
                    {z.maxPct !== null ? `–${Math.round(z.maxPct * parsedFtp)} W` : '+ W'}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Friel 5-Zone HR */}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Heart className="h-4 w-4 text-rose-500" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Heart Rate Zones (% of {Math.round(parsedLthr)} bpm LTHR)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setHrZones(DEFAULT_HR_ZONES)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-rose-500"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </button>
            </div>
            <div className="space-y-2">
              {hrZones.map((z, idx) => (
                <div
                  key={z.zone}
                  className="grid grid-cols-12 items-center gap-2 rounded-xl border border-slate-200/60 bg-slate-50/60 px-3 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-950/40"
                >
                  <div className="col-span-5 flex items-center gap-2 truncate font-semibold text-slate-800 dark:text-slate-100">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: z.color }}
                    />
                    <span>
                      {z.shortName} · {z.name}
                    </span>
                  </div>
                  <div className="col-span-4 flex items-center gap-1">
                    <input
                      type="number"
                      value={Math.round(z.minPct * 100)}
                      onChange={(e) => updateZonePct(setHrZones, idx, 'minPct', e.target.value)}
                      className="w-14 rounded-lg border border-slate-300 bg-white px-1.5 py-0.5 text-right tabular-nums dark:border-slate-700 dark:bg-slate-900"
                    />
                    <span className="text-slate-400">–</span>
                    {z.maxPct !== null ? (
                      <input
                        type="number"
                        value={Math.round(z.maxPct * 100)}
                        onChange={(e) => updateZonePct(setHrZones, idx, 'maxPct', e.target.value)}
                        className="w-14 rounded-lg border border-slate-300 bg-white px-1.5 py-0.5 text-right tabular-nums dark:border-slate-700 dark:bg-slate-900"
                      />
                    ) : (
                      <span className="w-14 text-center text-slate-400">∞</span>
                    )}
                    <span className="text-[10px] text-slate-400">%</span>
                  </div>
                  <div className="col-span-3 text-right font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
                    {Math.round(z.minPct * parsedLthr)}
                    {z.maxPct !== null ? `–${Math.round(z.maxPct * parsedLthr)} bpm` : '+ bpm'}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </form>
      </>
      )}

      {/* TAB 3: Historical Profile Snapshots */}
      {profileTab === 'history' && (
      <section className="rounded-2xl border border-slate-200/80 bg-white shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
        <div className="flex items-center gap-2 border-b border-slate-200/80 px-5 py-4 dark:border-slate-800">
          <History className="h-4 w-4 text-orange-500" />
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Historical Profile Snapshots ({data?.snapshots.length ?? 0})
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <th className="px-5 py-2.5">Effective Date</th>
                <th className="px-3 py-2.5 text-right">FTP</th>
                <th className="px-3 py-2.5 text-right">Weight</th>
                <th className="px-3 py-2.5 text-right">W/kg</th>
                <th className="px-3 py-2.5 text-right">Max / LTHR / Rest</th>
                <th className="px-3 py-2.5">Age / Sex</th>
                <th className="px-3 py-2.5">Notes</th>
                <th className="px-5 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800/70">
              {(data?.snapshots ?? []).map((snap) => {
                const snapAge = ageFromBirthYear(snap.birthYear);
                return (
                  <tr key={snap.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-5 py-2.5 font-semibold text-slate-900 dark:text-white">
                      {snap.effectiveDate}
                      {snap.id === data?.current.id && (
                        <span className="ml-2 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                          Active
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-bold text-orange-600 dark:text-orange-400">
                      {Math.round(snap.ftpWatts)} W
                    </td>
                    <td className="px-3 py-2.5 text-right text-slate-700 dark:text-slate-200">
                      {formatWeight(snap.weightKg, units)}
                    </td>
                    <td className="px-3 py-2.5 text-right text-slate-700 dark:text-slate-200">
                      {(snap.ftpWatts / snap.weightKg).toFixed(2)}
                    </td>
                    <td className="px-3 py-2.5 text-right text-rose-500">
                      {snap.maxHr} / {snap.lthr} / {snap.restingHr}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300">
                      {snapAge != null ? `${snapAge}y` : '—'}
                      {snap.sex ? ` · ${snap.sex}` : ''}
                    </td>
                    <td className="max-w-xs truncate px-3 py-2.5 text-slate-500 dark:text-slate-400">
                      {snap.notes || '—'}
                    </td>
                    <td className="px-5 py-2.5 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => loadSnapshotIntoForm(snap)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-orange-500/50 hover:text-orange-600 dark:border-slate-700 dark:text-slate-200"
                        >
                          Edit
                        </button>
                        {(data?.snapshots.length ?? 0) > 1 && (
                          <button
                            type="button"
                            onClick={() => handleDeleteSnapshot(snap)}
                            className="rounded-lg p-1 text-slate-400 hover:bg-red-500/10 hover:text-red-500"
                            title="Delete snapshot"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      )}

      {/* TAB 2: Sync & Backups */}
      {profileTab === 'sync' && (
      <>
      {/* Data Safeguard & Backups */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-emerald-500" />
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Data Safeguard &amp; Portable Backups
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Your entire riding history lives locally in SQLite + archived original{' '}
              <code className="rounded bg-slate-100 px-1 py-0.5 dark:bg-slate-800">.fit</code> files.
              Download a full consistent backup anytime or save local snapshots.
            </p>
          </div>

          <button
            type="button"
            disabled={backupBusy}
            onClick={handleCreateLocalSnapshot}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-500 disabled:opacity-50"
          >
            {backupBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <HardDrive className="h-3.5 w-3.5" />
            )}
            Create Local Snapshot Now
          </button>
        </div>

        {/* One-Click Download Cards */}
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
          <a
            href="/api/backup/sqlite"
            download
            className="group flex items-start gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 transition hover:border-orange-500/50 hover:bg-orange-500/5 dark:border-slate-800 dark:bg-slate-950/50"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-orange-500/15 text-orange-500">
              <Database className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between text-xs font-bold text-slate-900 group-hover:text-orange-500 dark:text-white">
                <span>Full SQLite Backup (.db)</span>
                <Download className="h-3.5 w-3.5" />
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Complete self-contained database (all 1Hz telemetry, journal notes, laps &amp; profiles).
              </p>
            </div>
          </a>

          <a
            href="/api/backup/export.csv"
            download
            className="group flex items-start gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 transition hover:border-emerald-500/50 hover:bg-emerald-500/5 dark:border-slate-800 dark:bg-slate-950/50"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-500">
              <FileSpreadsheet className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between text-xs font-bold text-slate-900 group-hover:text-emerald-500 dark:text-white">
                <span>Workouts Spreadsheet (.csv)</span>
                <Download className="h-3.5 w-3.5" />
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Every ride summary, power/HR/draft metrics, RPE, and notes for Excel or LibreOffice.
              </p>
            </div>
          </a>

          <a
            href="/api/backup/export.json"
            download
            className="group flex items-start gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 transition hover:border-cyan-500/50 hover:bg-cyan-500/5 dark:border-slate-800 dark:bg-slate-950/50"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cyan-500/15 text-cyan-500">
              <FileText className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between text-xs font-bold text-slate-900 group-hover:text-cyan-500 dark:text-white">
                <span>Portable Archive (.json)</span>
                <Download className="h-3.5 w-3.5" />
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Human-readable JSON of all profile snapshots, workouts, and lap splits.
              </p>
            </div>
          </a>
        </div>

        {/* Local Storage Paths & Saved Snapshots */}
        {backupInfo && (
          <div className="mt-4 grid grid-cols-1 gap-4 border-t border-slate-200/80 pt-4 text-xs dark:border-slate-800 lg:grid-cols-2">
            <div className="space-y-1.5 text-slate-600 dark:text-slate-300">
              <div className="font-bold text-slate-800 dark:text-slate-100">
                Local Storage Locations (for rsync / Borg / Syncthing / USB)
              </div>
              <div>
                <span className="text-slate-500">SQLite DB:</span>{' '}
                <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] dark:bg-slate-800">
                  {backupInfo.dbPath}
                </code>
              </div>
              {backupInfo.rawFitsDir && (
                <div>
                  <span className="text-slate-500">
                    Archived Raw .FIT Files ({backupInfo.rawFitCount}):
                  </span>{' '}
                  <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] dark:bg-slate-800">
                    {backupInfo.rawFitsDir}
                  </code>
                </div>
              )}
              {backupInfo.backupsDir && (
                <div>
                  <span className="text-slate-500">Local Snapshots Folder:</span>{' '}
                  <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] dark:bg-slate-800">
                    {backupInfo.backupsDir}
                  </code>
                </div>
              )}
            </div>

            <div>
              <div className="font-bold text-slate-800 dark:text-slate-100">
                Saved Local Snapshots ({backupInfo.snapshots.length})
              </div>
              {backupInfo.snapshots.length === 0 ? (
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  No local snapshots yet — click &ldquo;Create Local Snapshot Now&rdquo; to save one.
                </p>
              ) : (
                <ul className="mt-1.5 max-h-32 space-y-1 overflow-y-auto">
                  {backupInfo.snapshots.slice(0, 8).map((s) => (
                    <li
                      key={s.filename}
                      className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1 text-[11px] tabular-nums dark:bg-slate-950/60"
                    >
                      <span className="font-mono text-slate-700 dark:text-slate-200">
                        {s.filename}
                      </span>
                      <span className="text-slate-500">
                        {(s.sizeBytes / 1024).toFixed(0)} KB
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Intervals.icu Sleep & Overnight HRV Sync */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-500">
              <Moon className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Intervals.icu Sleep &amp; Overnight HRV Sync
                </h2>
                {intervalsCfg?.hasApiKey && (
                  <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                    Connected · {intervalsCfg.syncedDaysCount} days synced
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Pulls your Suunto Vertical 2 overnight sleep, HRV (rMSSD), and resting HR directly from Intervals.icu into your local database. Credentials stay strictly on your machine.
              </p>
            </div>
          </div>
          <div className="text-right text-[11px] text-slate-400">
            {intervalsCfg?.lastSyncedAt && (
              <div>Last synced {new Date(intervalsCfg.lastSyncedAt).toLocaleString()}</div>
            )}
            <div className="mt-0.5 text-[10px] text-slate-500">
              Flow: Suunto → Intervals.icu → VeloLab
              {data?.wellnessBaseline?.latestDate
                ? ` · Latest day: ${data.wellnessBaseline.latestDate}`
                : ''}
            </div>
          </div>
        </div>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setIntervalsBusy(true);
            setIntervalsErr(null);
            setIntervalsMsg(null);
            try {
              const res = await api.syncIntervalsWellness({
                athleteId: intervalsAthleteId.trim() || undefined,
                apiKey: intervalsApiKey.trim() || undefined,
                days: 180,
              });
              setIntervalsApiKey('');
              const freshCfg = await api.getIntervalsConfig();
              setIntervalsCfg(freshCfg);
              setIntervalsMsg(
                `Synced ${res.syncedCount} wellness day${res.syncedCount === 1 ? '' : 's'} (${res.totalDays} total in VeloLab)${
                  res.baseline.latestHrv != null
                    ? ` · Latest HRV ${Math.round(res.baseline.latestHrv)} ms`
                    : ''
                }${
                  res.baseline.latestSleepHours != null
                    ? ` · Sleep ${res.baseline.latestSleepHours.toFixed(1)}h`
                    : ''
                }.`
              );
              refreshData();
            } catch (err) {
              setIntervalsErr(err instanceof Error ? err.message : 'Sync failed');
            } finally {
              setIntervalsBusy(false);
            }
          }}
          className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3"
        >
          <label className="block">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Intervals.icu Athlete ID
            </span>
            <input
              type="text"
              placeholder="e.g. i123456"
              value={intervalsAthleteId}
              onChange={(e) => setIntervalsAthleteId(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>

          <label className="block">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              API Key {intervalsCfg?.hasApiKey ? '(saved — leave blank to keep)' : ''}
            </span>
            <input
              type="password"
              placeholder={intervalsCfg?.hasApiKey ? '••••••••••••••••' : 'Paste Developer API Key'}
              value={intervalsApiKey}
              onChange={(e) => setIntervalsApiKey(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>

          <div className="flex items-end gap-2">
            <button
              type="submit"
              disabled={intervalsBusy || (!intervalsAthleteId.trim() && !intervalsCfg?.athleteId)}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-indigo-500 disabled:opacity-50"
            >
              {intervalsBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              {intervalsCfg?.hasApiKey ? 'Sync Wellness Now' : 'Save & Sync Wellness'}
            </button>
            {intervalsCfg?.hasApiKey && (
              <button
                type="button"
                disabled={intervalsBusy}
                onClick={async () => {
                  if (!window.confirm('Disconnect Intervals.icu credentials? (Synced history stays in VeloLab.)')) return;
                  const freshCfg = await api.saveIntervalsConfig({ disconnect: true });
                  setIntervalsCfg(freshCfg);
                  setIntervalsAthleteId('');
                  setIntervalsApiKey('');
                  setIntervalsMsg('Disconnected Intervals.icu credentials.');
                }}
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-500 hover:border-red-500/50 hover:text-red-500 dark:border-slate-700 dark:text-slate-400"
              >
                Disconnect
              </button>
            )}
          </div>
        </form>

        {intervalsMsg && (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {intervalsMsg}
          </div>
        )}
        {intervalsErr && (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-700 dark:text-red-300">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {intervalsErr}
          </div>
        )}
      </section>
      </>
      )}

      {/* Quick-Find Local Search Log (shown in History tab) */}
      {profileTab === 'history' && (
      <section id="quickfind-log" className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Quick-Find (⌘K) Usage Log
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Recent local searches — stored only in your SQLite DB to show what you reach for most.
            </p>
          </div>
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            {quickFindLogs.length} logged
          </span>
        </div>
        {quickFindLogs.length === 0 ? (
          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
            Press <kbd className="rounded border border-slate-300 px-1 py-0.2 text-[10px] font-bold dark:border-slate-700">⌘K</kbd> or{' '}
            <kbd className="rounded border border-slate-300 px-1 py-0.2 text-[10px] font-bold dark:border-slate-700">Ctrl+K</kbd> anywhere to jump to workouts, lifts, metrics, or settings.
          </p>
        ) : (
          <div className="mt-3 max-h-56 overflow-y-auto divide-y divide-slate-200/70 rounded-xl border border-slate-200/80 dark:divide-slate-800 dark:border-slate-800">
            {quickFindLogs.slice(0, 20).map((log) => (
              <div
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="font-bold text-slate-900 dark:text-white">
                    &ldquo;{log.query}&rdquo;
                  </span>
                  {log.selectedTitle && (
                    <span className="truncate text-slate-500 dark:text-slate-400">
                      → {log.selectedTitle}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 text-[10px] text-slate-500 dark:text-slate-400">
                  {log.selectedCategory && (
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 font-bold uppercase dark:bg-slate-800">
                      {log.selectedCategory}
                    </span>
                  )}
                  <span className="tabular-nums">{log.createdAt.slice(0, 16)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      )}
    </div>
  );
};
