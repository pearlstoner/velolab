import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Calendar,
  ChevronRight,
  Clock,
  Copy,
  Dumbbell,
  FileUp,
  Footprints,
  Heart,
  Loader2,
  MapPin,
  Mountain,
  Plus,
  Save,
  X,
} from 'lucide-react';
import {
  FEET_PER_METER,
  METERS_PER_KM,
  METERS_PER_MILE,
  computeCleanStrengthStats,
  convertWeight,
  distanceUnit,
  elevationUnit,
  estimateWorkoutCalories,
  formatBpm,
  formatDistance,
  formatDuration,
  formatElevation,
  formatPace,
  isPlausibleStrengthSet,
  weightUnit,
  type StrengthExercise,
  type WorkoutSummary,
} from '@velolab/shared';
import { api } from '../api';
import {
  MUSCLE_GROUP_COLORS,
  MUSCLE_GROUP_LABELS,
  StrengthExerciseEditor,
  computeTotalVolumeKg,
} from '../components/StrengthExerciseEditor';
import { useApp } from '../context/AppContext';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatShortDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export const CrossTrainingPage: React.FC = () => {
  const { units, dataVersion, refreshData, setImportModalOpen } = useApp();

  const [sessions, setSessions] = useState<WorkoutSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'strength' | 'hike'>('all');

  // Quick-log form state
  const [showLogForm, setShowLogForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [logType, setLogType] = useState<'strength' | 'hike'>('strength');
  const [date, setDate] = useState(todayIso());
  const [title, setTitle] = useState('');
  const [durationMin, setDurationMin] = useState('45');
  const [rpe, setRpe] = useState<number>(6);
  const [avgHr, setAvgHr] = useState('');
  const [distanceInput, setDistanceInput] = useState('');
  const [elevationInput, setElevationInput] = useState('');
  const [routeName, setRouteName] = useState('');
  const [notes, setNotes] = useState('');
  const [exercises, setExercises] = useState<StrengthExercise[]>([]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .listWorkouts({})
      .then((res) => {
        if (cancelled) return;
        const ct = res.workouts.filter(
          (w) => w.workoutType === 'strength' || w.workoutType === 'hike'
        );
        setSessions(ct);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Failed to load cross-training sessions');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [dataVersion]);

  const strengthSessions = useMemo(
    () => sessions.filter((s) => s.workoutType === 'strength'),
    [sessions]
  );
  const hikeSessions = useMemo(
    () => sessions.filter((s) => s.workoutType === 'hike'),
    [sessions]
  );

  const visibleSessions = useMemo(() => {
    if (filter === 'strength') return strengthSessions;
    if (filter === 'hike') return hikeSessions;
    return sessions;
  }, [filter, sessions, strengthSessions, hikeSessions]);

  const totalVolumeKg = useMemo(
    () => strengthSessions.reduce((sum, s) => sum + computeTotalVolumeKg(s.strengthExercises), 0),
    [strengthSessions]
  );
  const totalHikeDistM = useMemo(
    () => hikeSessions.reduce((sum, s) => sum + s.distanceM, 0),
    [hikeSessions]
  );
  const totalHikeClimbM = useMemo(
    () => hikeSessions.reduce((sum, s) => sum + s.elevationGainM, 0),
    [hikeSessions]
  );

  const lastGymWithExercises = useMemo(
    () => strengthSessions.find((s) => s.strengthExercises.length > 0) ?? null,
    [strengthSessions]
  );

  // Per-lift top-set progression across all logged strength sessions
  const liftProgression = useMemo(() => {
    const byLift = new Map<
      string,
      {
        name: string;
        muscleGroup: StrengthExercise['muscleGroup'];
        sessions: Array<{ date: string; weightKg: number | null; reps: number; e1rmKg: number | null }>;
      }
    >();

    const chrono = [...strengthSessions].sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1));
    for (const s of chrono) {
      const date = s.startedAt.slice(0, 10);
      for (const ex of s.strengthExercises) {
        const cleanName = ex.name.trim();
        if (!cleanName) continue;
        const key = cleanName.toLowerCase();
        const sets = (
          ex.setDetails && ex.setDetails.length > 0
            ? ex.setDetails
            : [{ reps: ex.reps, weightKg: ex.weightKg }]
        ).filter((st) => isPlausibleStrengthSet(st.reps, st.weightKg).valid);
        if (sets.length === 0) continue;

        // Top set: highest weight (then highest reps)
        let top = sets[0];
        for (const st of sets) {
          const stW = st.weightKg ?? 0;
          const topW = top.weightKg ?? 0;
          if (stW > topW || (stW === topW && st.reps > top.reps)) {
            top = st;
          }
        }
        const e1rmKg =
          top.weightKg != null && top.weightKg > 0
            ? top.weightKg * (1 + top.reps / 30)
            : null;

        const entry = byLift.get(key) ?? {
          name: cleanName,
          muscleGroup: ex.muscleGroup,
          sessions: [],
        };
        entry.sessions.push({ date, weightKg: top.weightKg, reps: top.reps, e1rmKg });
        byLift.set(key, entry);
      }
    }

    return Array.from(byLift.values())
      .map((item) => {
        const first = item.sessions[0];
        const latest = item.sessions[item.sessions.length - 1];
        let best = item.sessions[0];
        for (const st of item.sessions) {
          if ((st.e1rmKg ?? 0) > (best.e1rmKg ?? 0) || (best.e1rmKg == null && st.reps > best.reps)) {
            best = st;
          }
        }
        const weightDeltaKg =
          item.sessions.length >= 2 && latest.weightKg != null && first.weightKg != null
            ? latest.weightKg - first.weightKg
            : null;
        return {
          ...item,
          latest,
          best,
          sessionCount: item.sessions.length,
          weightDeltaKg,
        };
      })
      .sort((a, b) => b.sessionCount - a.sessionCount || a.name.localeCompare(b.name));
  }, [strengthSessions]);

  const handleCopyLastGym = () => {
    if (!lastGymWithExercises) return;
    setExercises(lastGymWithExercises.strengthExercises.map((ex) => ({ ...ex })));
    if (!title.trim()) setTitle(lastGymWithExercises.title);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const distNum = Number(distanceInput);
      const distanceM =
        logType === 'hike' && Number.isFinite(distNum) && distNum > 0
          ? distNum * (units === 'imperial' ? METERS_PER_MILE : METERS_PER_KM)
          : 0;
      const elevNum = Number(elevationInput);
      const elevationGainM =
        logType === 'hike' && Number.isFinite(elevNum) && elevNum > 0
          ? units === 'imperial'
            ? elevNum / FEET_PER_METER
            : elevNum
          : 0;

      const cleanedExercises =
        logType === 'strength'
          ? exercises.filter((ex) => ex.name.trim().length > 0)
          : [];

      await api.createManualWorkout({
        date,
        title: title.trim() || (logType === 'strength' ? 'Strength Session' : 'Woods Hike'),
        workoutType: logType,
        durationMin: Math.max(5, Number(durationMin) || 45),
        distanceM,
        elevationGainM,
        avgHr: avgHr.trim() ? Number(avgHr) : null,
        rpe,
        routeName: routeName.trim() || null,
        notes: notes.trim() || null,
        strengthExercises: cleanedExercises,
      });

      setShowLogForm(false);
      setTitle('');
      setNotes('');
      setDistanceInput('');
      setElevationInput('');
      setAvgHr('');
      setRouteName('');
      setExercises([]);
      refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save session');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            <Dumbbell className="h-6 w-6 text-pink-500" />
            Strength &amp; Hiking
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Import Suunto Vertical 2 <code className="rounded bg-slate-100 px-1 py-0.5 dark:bg-slate-800">.fit</code> gym &amp; trail files or log sessions directly — keeps your cycling dashboard clean while feeding recovery &amp; Trend Coach.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-orange-500/50 hover:text-orange-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
          >
            <FileUp className="h-3.5 w-3.5" />
            Import Suunto .FIT
          </button>
          <button
            type="button"
            onClick={() => setShowLogForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-4 py-2 text-xs font-bold text-white shadow-sm shadow-orange-500/25 transition hover:bg-orange-600"
          >
            {showLogForm ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            {showLogForm ? 'Close Form' : 'Log Gym / Hike'}
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-600 dark:text-red-300">
          <AlertTriangle className="h-4 w-4" />
          {error}
        </div>
      )}

      {/* Clean 4-Card Summary Strip */}
      <section className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
          <div className="text-[11px] font-bold uppercase tracking-wider text-pink-500">
            Gym Sessions
          </div>
          <div className="mt-1 text-2xl font-extrabold tabular-nums text-slate-900 dark:text-white">
            {strengthSessions.length}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {formatDuration(strengthSessions.reduce((s, w) => s + w.durationSec, 0))} total
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
          <div className="text-[11px] font-bold uppercase tracking-wider text-orange-500">
            Volume Lifted
          </div>
          <div className="mt-1 text-2xl font-extrabold tabular-nums text-slate-900 dark:text-white">
            {totalVolumeKg > 0
              ? `${Math.round(convertWeight(totalVolumeKg, units)).toLocaleString('en-US')} ${weightUnit(units)}`
              : '—'}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Sets × reps × weight
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
          <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-500">
            Hikes Logged
          </div>
          <div className="mt-1 text-2xl font-extrabold tabular-nums text-slate-900 dark:text-white">
            {hikeSessions.length}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {formatDuration(hikeSessions.reduce((s, w) => s + w.durationSec, 0))} on trails
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
          <div className="text-[11px] font-bold uppercase tracking-wider text-cyan-500">
            Trail Distance &amp; Climb
          </div>
          <div className="mt-1 text-2xl font-extrabold tabular-nums text-slate-900 dark:text-white">
            {totalHikeDistM > 0 ? formatDistance(totalHikeDistM, units) : '—'}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {totalHikeClimbM > 0 ? `${formatElevation(totalHikeClimbM, units)} climbed` : 'Import GPS .fit for trail maps'}
          </div>
        </div>
      </section>

      {/* Quick-Log Form */}
      {showLogForm && (
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-orange-500/35 bg-white p-5 shadow-xs dark:bg-slate-900/90"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 text-xs dark:border-slate-800 dark:bg-slate-950">
              <button
                type="button"
                onClick={() => setLogType('strength')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold transition ${
                  logType === 'strength'
                    ? 'bg-white text-pink-600 shadow-xs dark:bg-slate-800 dark:text-pink-400'
                    : 'text-slate-500'
                }`}
              >
                <Dumbbell className="h-3.5 w-3.5" />
                Strength / Gym
              </button>
              <button
                type="button"
                onClick={() => setLogType('hike')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold transition ${
                  logType === 'hike'
                    ? 'bg-white text-emerald-600 shadow-xs dark:bg-slate-800 dark:text-emerald-400'
                    : 'text-slate-500'
                }`}
              >
                <Footprints className="h-3.5 w-3.5" />
                Woods Hike
              </button>
            </div>

            {logType === 'strength' && lastGymWithExercises && (
              <button
                type="button"
                onClick={handleCopyLastGym}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-orange-500/50 hover:text-orange-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <Copy className="h-3.5 w-3.5" />
                Copy Last Gym Session
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Date</span>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </label>

            <label className="block sm:col-span-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Session Title
              </span>
              <input
                type="text"
                placeholder={logType === 'strength' ? 'e.g. Leg Day — Squats & RDLs' : 'e.g. Morning Woods Hike'}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </label>

            <label className="block">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Duration (min)
              </span>
              <input
                type="number"
                min={5}
                max={600}
                required
                value={durationMin}
                onChange={(e) => setDurationMin(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </label>

            <label className="block">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Effort RPE (1–10)
              </span>
              <input
                type="number"
                min={1}
                max={10}
                value={rpe}
                onChange={(e) => setRpe(Math.min(10, Math.max(1, Number(e.target.value) || 6)))}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </label>

            <label className="block">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Avg HR (optional bpm)
              </span>
              <input
                type="number"
                min={50}
                max={200}
                placeholder="e.g. 108"
                value={avgHr}
                onChange={(e) => setAvgHr(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </label>

            {logType === 'hike' && (
              <>
                <label className="block">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Distance ({distanceUnit(units)})
                  </span>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    placeholder="e.g. 3.2"
                    value={distanceInput}
                    onChange={(e) => setDistanceInput(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm tabular-nums dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Elevation Gain ({elevationUnit(units)})
                  </span>
                  <input
                    type="number"
                    min={0}
                    placeholder="e.g. 420"
                    value={elevationInput}
                    onChange={(e) => setElevationInput(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm tabular-nums dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
              </>
            )}
          </div>

          {logType === 'strength' && (
            <div className="mt-4">
              <StrengthExerciseEditor
                exercises={exercises}
                onChange={setExercises}
                units={units}
              />
            </div>
          )}

          <div className="mt-4">
            <label className="block">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Notes</span>
              <textarea
                rows={2}
                placeholder="How did your legs, joints, or energy feel?"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </label>
          </div>

          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowLogForm(false)}
              className="rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-orange-600 disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              Save Session
            </button>
          </div>
        </form>
      )}

      {/* Per-Lift Top-Set Progression */}
      {liftProgression.length > 0 && (
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Strength Lift Progression (Top Sets)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Tracks your heaviest working set per exercise · Target 6–10 controlled reps (RPE 7–8, steady breathing) for cycling economy
              </p>
            </div>
            <span className="rounded-full bg-pink-500/12 px-2.5 py-0.5 text-[11px] font-bold text-pink-600 dark:text-pink-300">
              {liftProgression.length} tracked lift{liftProgression.length === 1 ? '' : 's'}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {liftProgression.slice(0, 9).map((lift) => {
              const u = weightUnit(units);
              const fmtSet = (wKg: number | null, reps: number) =>
                wKg != null && wKg > 0
                  ? `${Math.round(convertWeight(wKg, units) * 10) / 10} ${u} × ${reps}`
                  : `BW × ${reps}`;
              const deltaDisplay =
                lift.weightDeltaKg != null && Math.abs(lift.weightDeltaKg) >= 0.2
                  ? `${lift.weightDeltaKg > 0 ? '+' : ''}${
                      Math.round(convertWeight(lift.weightDeltaKg, units) * 10) / 10
                    } ${u}`
                  : null;
              const isStrengthRange = lift.latest.reps >= 5 && lift.latest.reps <= 10;

              return (
                <div
                  key={lift.name}
                  className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/50"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate text-xs font-bold text-slate-900 dark:text-white">
                        {lift.name}
                      </h3>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                        <span className="capitalize">{lift.muscleGroup.replace('_', ' ')}</span>
                        <span>·</span>
                        <span>
                          {lift.sessionCount} session{lift.sessionCount === 1 ? '' : 's'}
                        </span>
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        isStrengthRange
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {isStrengthRange ? 'Strength 6–10' : `${lift.latest.reps} reps`}
                    </span>
                  </div>

                  <div className="mt-2.5 flex items-baseline justify-between gap-2 tabular-nums">
                    <div>
                      <div className="text-[10px] font-semibold uppercase text-slate-400">
                        Latest Top Set
                      </div>
                      <div className="text-sm font-extrabold text-slate-900 dark:text-white">
                        {fmtSet(lift.latest.weightKg, lift.latest.reps)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[10px] font-semibold uppercase text-slate-400">Best</div>
                      <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                        {fmtSet(lift.best.weightKg, lift.best.reps)}
                      </div>
                    </div>
                  </div>
                  {deltaDisplay && (
                    <div
                      className={`mt-1.5 text-[11px] font-bold tabular-nums ${
                        lift.weightDeltaKg! > 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {deltaDisplay} vs first logged session
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Session Feed */}
      <section className="rounded-2xl border border-slate-200/80 bg-white shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 px-5 py-4 dark:border-slate-800">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Cross-Training History ({visibleSessions.length})
          </h2>
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 text-xs dark:border-slate-800 dark:bg-slate-950">
            {[
              { id: 'all' as const, label: 'All' },
              { id: 'strength' as const, label: `Strength (${strengthSessions.length})` },
              { id: 'hike' as const, label: `Hikes (${hikeSessions.length})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`rounded-lg px-3 py-1 font-semibold transition ${
                  filter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-500'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-6 w-6 animate-spin text-orange-500" />
          </div>
        ) : visibleSessions.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <Dumbbell className="mx-auto h-8 w-8 text-slate-400" />
            <h3 className="mt-3 text-sm font-bold text-slate-900 dark:text-white">
              No strength or hike sessions logged yet
            </h3>
            <p className="mx-auto mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
              Drop a Suunto Vertical 2 <code className="rounded bg-slate-100 px-1 py-0.5 dark:bg-slate-800">.fit</code> gym or trail file anywhere onto the window, or click <strong>Log Gym / Hike</strong> above.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {visibleSessions.map((s) => {
              const isStrength = s.workoutType === 'strength';
              const cleanStrength = isStrength
                ? computeCleanStrengthStats(s.strengthExercises, { bodyweightKg: s.weightUsedKg })
                : null;
              const volKg = cleanStrength?.totalCleanVolumeKg ?? 0;
              const flaggedCount = cleanStrength?.flaggedSets.length ?? 0;
              const calEst = estimateWorkoutCalories(s);
              const muscleGroups = Array.from(
                new Set(s.strengthExercises.map((ex) => ex.muscleGroup))
              );
              return (
                <Link
                  key={s.id}
                  to={`/workouts/${s.id}`}
                  className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 transition hover:bg-slate-50 dark:hover:bg-slate-800/40"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          isStrength
                            ? 'bg-pink-500/15 text-pink-600 dark:text-pink-300'
                            : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                        }`}
                      >
                        {isStrength ? (
                          <Dumbbell className="h-3 w-3" />
                        ) : (
                          <Footprints className="h-3 w-3" />
                        )}
                        {isStrength ? 'Strength' : 'Hike'}
                      </span>
                      {flaggedCount > 0 && (
                        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                          {flaggedCount} flagged set{flaggedCount === 1 ? '' : 's'} excluded · Click to fix
                        </span>
                      )}
                      <span className="truncate text-sm font-bold text-slate-900 dark:text-white">
                        {s.title}
                      </span>
                      {muscleGroups.map((mg) => (
                        <span
                          key={mg}
                          className="rounded-md px-1.5 py-0.5 text-[10px] font-bold"
                          style={{
                            backgroundColor: `${MUSCLE_GROUP_COLORS[mg]}22`,
                            color: MUSCLE_GROUP_COLORS[mg],
                          }}
                        >
                          {MUSCLE_GROUP_LABELS[mg]}
                        </span>
                      ))}
                      {s.hasGps && (
                        <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-emerald-500">
                          <MapPin className="h-3 w-3" />
                          GPS Trail
                        </span>
                      )}
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3.5 w-3.5" />
                        {formatShortDate(s.startedAt)}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5" />
                        {formatDuration(s.loadOverrideDurationSec ?? s.durationSec)}
                        {s.loadOverrideDurationSec != null && (
                          <span className="text-[11px] text-slate-400">
                            (rec {formatDuration(s.durationSec)})
                          </span>
                        )}
                      </span>
                      {calEst.kcal != null && (
                        <span className="font-semibold text-orange-600 dark:text-orange-400">
                          ~{calEst.kcal.toLocaleString('en-US')} kcal
                        </span>
                      )}
                      {isStrength ? (
                        <>
                          {s.strengthExercises.length > 0 && (
                            <span>{s.strengthExercises.length} exercises</span>
                          )}
                          {volKg > 0 && (
                            <span className="font-semibold text-slate-700 dark:text-slate-200">
                              {Math.round(convertWeight(volKg, units)).toLocaleString('en-US')}{' '}
                              {weightUnit(units)} lifted
                            </span>
                          )}
                        </>
                      ) : (
                        <>
                          {s.distanceM > 0 && <span>{formatDistance(s.distanceM, units)}</span>}
                          {s.elevationGainM > 0 && (
                            <span className="inline-flex items-center gap-1">
                              <Mountain className="h-3.5 w-3.5" />
                              {formatElevation(s.elevationGainM, units)}
                            </span>
                          )}
                          {s.avgSpeedMps != null && (
                            <span>Pace {formatPace(s.avgSpeedMps, units)}</span>
                          )}
                        </>
                      )}
                      {s.avgHr != null && (
                        <span className="inline-flex items-center gap-1 text-rose-500">
                          <Heart className="h-3.5 w-3.5" />
                          {formatBpm(s.avgHr)}
                        </span>
                      )}
                      {s.loadOverrideTss != null ? (
                        <span
                          className="font-semibold text-cyan-700 dark:text-cyan-300"
                          title={s.loadOverrideReason ?? undefined}
                        >
                          {Math.round(s.loadOverrideTss)} TSS (corrected — recorded{' '}
                          {s.tss != null ? Math.round(s.tss) : 0})
                        </span>
                      ) : (
                        s.tss != null && <span>{Math.round(s.tss)} TSS</span>
                      )}
                      {s.rpe != null && <span>RPE {s.rpe}/10</span>}
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
