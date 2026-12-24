import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookmarkPlus, Check, Plus, Trash2, X } from 'lucide-react';
import {
  computeCleanStrengthStats,
  convertWeight,
  effectiveSetLoadKg,
  lbToKg,
  weightUnit,
  type CustomExercise,
  type MuscleGroup,
  type StrengthExercise,
  type StrengthSetDetail,
  type UnitSystem,
} from '@velolab/shared';
import { api } from '../api';

const EQUIPMENT_OPTIONS = [
  { value: '', label: 'Equipment…' },
  { value: 'barbell', label: 'Barbell' },
  { value: 'dumbbell', label: 'Dumbbell' },
  { value: 'cable', label: 'Cable' },
  { value: 'machine', label: 'Machine' },
  { value: 'bodyweight', label: 'Bodyweight' },
  { value: 'kettlebell', label: 'Kettlebell' },
  { value: 'band', label: 'Band' },
] as const;

export const MUSCLE_GROUP_LABELS: Record<MuscleGroup, string> = {
  legs: 'Legs',
  upper: 'Upper Body',
  core: 'Core',
  full_body: 'Full Body',
};

export const MUSCLE_GROUP_COLORS: Record<MuscleGroup, string> = {
  legs: '#f97316',
  upper: '#3b82f6',
  core: '#10b981',
  full_body: '#a855f7',
};

export const EXERCISE_PRESETS: ReadonlyArray<{ name: string; muscleGroup: MuscleGroup }> = [
  // Upper Body
  { name: 'Lat Pulldown', muscleGroup: 'upper' },
  { name: 'Pull-Ups (Bodyweight)', muscleGroup: 'upper' },
  { name: 'Low Row (Cable)', muscleGroup: 'upper' },
  { name: 'Barbell Bench Press (Flat)', muscleGroup: 'upper' },
  { name: 'Incline Barbell Bench Press', muscleGroup: 'upper' },
  { name: 'Dumbbell Bench Press (Flat)', muscleGroup: 'upper' },
  { name: 'Incline Dumbbell Press', muscleGroup: 'upper' },
  { name: 'Dumbbell Shoulder Press', muscleGroup: 'upper' },
  { name: 'Dumbbell Lateral Raises', muscleGroup: 'upper' },
  { name: 'Cable Reverse Flies', muscleGroup: 'upper' },
  { name: 'Cable Chest Flies', muscleGroup: 'upper' },
  { name: 'Face Pulls', muscleGroup: 'upper' },
  { name: 'Dumbbell Bicep Curls', muscleGroup: 'upper' },
  { name: 'Tricep Rope Pushdowns', muscleGroup: 'upper' },
  { name: 'Tricep Bar Pushdowns', muscleGroup: 'upper' },
  { name: 'Dips (Bodyweight)', muscleGroup: 'upper' },
  { name: 'Push-Ups (Bodyweight)', muscleGroup: 'upper' },
  // Legs
  { name: 'Goblet Squat', muscleGroup: 'legs' },
  { name: 'Barbell Back Squat', muscleGroup: 'legs' },
  { name: 'Leg Press', muscleGroup: 'legs' },
  { name: 'Romanian Deadlift (RDL)', muscleGroup: 'legs' },
  { name: 'Bulgarian Split Squat', muscleGroup: 'legs' },
  { name: 'Dumbbell Lunges', muscleGroup: 'legs' },
  { name: 'Leg Curl', muscleGroup: 'legs' },
  { name: 'Leg Extension', muscleGroup: 'legs' },
  { name: 'Calf Raises', muscleGroup: 'legs' },
  { name: 'Hip Thrust', muscleGroup: 'legs' },
  // Core & Full Body
  { name: 'Plank', muscleGroup: 'core' },
  { name: 'Side Plank', muscleGroup: 'core' },
  { name: 'Hanging Leg Raises', muscleGroup: 'core' },
  { name: 'Cable Woodchoppers', muscleGroup: 'core' },
  { name: 'Deadlift', muscleGroup: 'full_body' },
  { name: 'Kettlebell Swings', muscleGroup: 'full_body' },
  { name: "Farmer's Carry", muscleGroup: 'full_body' },
];

const PRESET_MUSCLE_MAP = new Map<string, MuscleGroup>(
  EXERCISE_PRESETS.map((p) => [p.name.toLowerCase(), p.muscleGroup])
);

/** Normalizes any StrengthExercise (legacy straight sets or per-set details) into individual sets */
export function getExerciseSets(ex: StrengthExercise): StrengthSetDetail[] {
  if (ex.setDetails && ex.setDetails.length > 0) {
    return ex.setDetails;
  }
  const count = Math.max(1, ex.sets || 1);
  return Array.from({ length: count }, () => ({
    reps: ex.reps || 10,
    weightKg: ex.weightKg,
  }));
}

export function computeExerciseVolumeKg(ex: StrengthExercise, bodyweightKg?: number | null): number {
  return computeCleanStrengthStats([ex], { bodyweightKg }).totalCleanVolumeKg;
}

export function computeTotalVolumeKg(exercises: StrengthExercise[], bodyweightKg?: number | null): number {
  return computeCleanStrengthStats(exercises, { bodyweightKg }).totalCleanVolumeKg;
}

export function countTotalSets(exercises: StrengthExercise[]): number {
  return exercises.reduce((sum, ex) => sum + getExerciseSets(ex).length, 0);
}

export function formatExerciseSetsSummary(ex: StrengthExercise, units: UnitSystem): string {
  const list = getExerciseSets(ex);
  const u = weightUnit(units);
  const bwDisplay =
    ex.isBodyweight && ex.bodyweightKg != null && ex.bodyweightKg > 0
      ? Math.round(convertWeight(ex.bodyweightKg, units))
      : null;
  const base = list
    .map((s) => {
      if (ex.isBodyweight) {
        const added =
          s.weightKg != null && s.weightKg > 0
            ? `+${Math.round(convertWeight(s.weightKg, units) * 10) / 10}`
            : '';
        return `${s.reps}×BW${bwDisplay != null ? `(${bwDisplay})` : ''}${added}`;
      }
      if (s.weightKg == null) return `${s.reps}×BW`;
      const w = Math.round(convertWeight(s.weightKg, units) * 10) / 10;
      return `${s.reps}×${w}`;
    })
    .join(' · ');
  const needsUnit = !ex.isBodyweight && list.some((s) => s.weightKg != null);
  return `${base}${needsUnit ? ` ${u}` : ''}${ex.isUnilateral ? ' (per side)' : ''}`;
}

function syncSummaryFields(ex: StrengthExercise, nextSets: StrengthSetDetail[]): StrengthExercise {
  const first = nextSets[0] ?? { reps: 10, weightKg: null };
  return {
    ...ex,
    sets: nextSets.length,
    reps: first.reps,
    weightKg: first.weightKg,
    setDetails: nextSets,
  };
}

interface StrengthExerciseEditorProps {
  exercises: StrengthExercise[];
  onChange: (next: StrengthExercise[]) => void;
  units: UnitSystem;
  /** Current profile body weight in kg — used as honest default for bodyweight exercises */
  profileWeightKg?: number | null;
}

export const StrengthExerciseEditor: React.FC<StrengthExerciseEditorProps> = ({
  exercises,
  onChange,
  units,
  profileWeightKg: propProfileWeightKg,
}) => {
  const [customExercises, setCustomExercises] = useState<CustomExercise[]>([]);
  const [fetchedWeightKg, setFetchedWeightKg] = useState<number | null>(null);
  const [savedToastName, setSavedToastName] = useState<string | null>(null);
  const nameInputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const pendingFocusIdx = useRef<number | null>(null);

  useEffect(() => {
    if (pendingFocusIdx.current != null) {
      const target = nameInputRefs.current[pendingFocusIdx.current];
      if (target) {
        target.focus();
        target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      pendingFocusIdx.current = null;
    }
  }, [exercises.length]);

  useEffect(() => {
    let cancelled = false;
    api
      .listCustomExercises()
      .then((res) => {
        if (!cancelled) setCustomExercises(res.exercises);
      })
      .catch(() => {});
    if (propProfileWeightKg == null) {
      api
        .getProfile()
        .then((res) => {
          if (!cancelled && res.current.weightKg > 0) setFetchedWeightKg(res.current.weightKg);
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [propProfileWeightKg]);

  const activeBodyweightKg = propProfileWeightKg ?? fetchedWeightKg;

  const customByName = useMemo(() => {
    const m = new Map<string, CustomExercise>();
    for (const c of customExercises) m.set(c.name.toLowerCase(), c);
    return m;
  }, [customExercises]);

  const allSuggestions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const c of customExercises) {
      const k = c.name.toLowerCase();
      if (!seen.has(k)) {
        seen.add(k);
        list.push(c.name);
      }
    }
    for (const p of EXERCISE_PRESETS) {
      const k = p.name.toLowerCase();
      if (!seen.has(k)) {
        seen.add(k);
        list.push(p.name);
      }
    }
    return list;
  }, [customExercises]);

  const handleSaveCustom = async (ex: StrengthExercise) => {
    const clean = ex.name.trim();
    if (!clean) return;
    try {
      const res = await api.saveCustomExercise({
        name: clean,
        muscleGroup: ex.muscleGroup,
        equipment: ex.equipment ?? null,
        isBodyweight: Boolean(ex.isBodyweight),
        isUnilateral: Boolean(ex.isUnilateral),
      });
      setCustomExercises(res.exercises);
      setSavedToastName(clean);
      setTimeout(() => setSavedToastName((prev) => (prev === clean ? null : prev)), 2500);
    } catch {
      // ignore
    }
  };
  const addExercise = (afterIdx?: number) => {
    const insertAt =
      afterIdx != null && afterIdx >= 0 && afterIdx < exercises.length
        ? afterIdx + 1
        : exercises.length;
    const prevEx =
      afterIdx != null && exercises[afterIdx]
        ? exercises[afterIdx]
        : exercises[exercises.length - 1];
    const nextItem: StrengthExercise = {
      name: '',
      muscleGroup: prevEx?.muscleGroup ?? 'upper',
      sets: 3,
      reps: 10,
      weightKg: null,
      setDetails: [
        { reps: 12, weightKg: null },
        { reps: 10, weightKg: null },
        { reps: 8, weightKg: null },
      ],
    };
    const nextList = [
      ...exercises.slice(0, insertAt),
      nextItem,
      ...exercises.slice(insertAt),
    ];
    pendingFocusIdx.current = insertAt;
    onChange(nextList);
  };

  const updateExercise = (idx: number, patch: Partial<StrengthExercise>) => {
    onChange(exercises.map((ex, i) => (i === idx ? { ...ex, ...patch } : ex)));
  };

  const removeExercise = (idx: number) => {
    onChange(exercises.filter((_, i) => i !== idx));
  };

  const updateSet = (exIdx: number, setIdx: number, patch: Partial<StrengthSetDetail>) => {
    const ex = exercises[exIdx];
    const currentSets = getExerciseSets(ex);
    const nextSets = currentSets.map((s, i) => (i === setIdx ? { ...s, ...patch } : s));
    onChange(exercises.map((item, i) => (i === exIdx ? syncSummaryFields(item, nextSets) : item)));
  };

  const addSet = (exIdx: number) => {
    const ex = exercises[exIdx];
    const currentSets = getExerciseSets(ex);
    const last = currentSets[currentSets.length - 1] ?? { reps: 10, weightKg: null };
    const nextSets = [...currentSets, { ...last }];
    onChange(exercises.map((item, i) => (i === exIdx ? syncSummaryFields(item, nextSets) : item)));
  };

  const removeSet = (exIdx: number, setIdx: number) => {
    const ex = exercises[exIdx];
    const currentSets = getExerciseSets(ex);
    if (currentSets.length <= 1) return;
    const nextSets = currentSets.filter((_, i) => i !== setIdx);
    onChange(exercises.map((item, i) => (i === exIdx ? syncSummaryFields(item, nextSets) : item)));
  };

  const totalVolKg = computeCleanStrengthStats(exercises, activeBodyweightKg).totalCleanVolumeKg;
  const displayVol = Math.round(convertWeight(totalVolKg, units)).toLocaleString('en-US');

  return (
    <div className="space-y-3">
      <datalist id="velolab-exercise-presets">
        {allSuggestions.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
          Exercises ({exercises.length})
          {totalVolKg > 0 && (
            <span className="ml-2 font-normal text-slate-400">
              · Total volume:{' '}
              <strong className="tabular-nums text-slate-700 dark:text-slate-200">
                {displayVol} {weightUnit(units)}
              </strong>
            </span>
          )}
        </span>
        <button
          type="button"
          onClick={() => addExercise()}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 transition hover:border-orange-500/50 hover:text-orange-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Exercise
        </button>
      </div>

      {exercises.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 px-4 py-4 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
          No exercises added yet — click &ldquo;Add Exercise&rdquo; to log per-set reps &amp; weights (e.g. Set 1: 12×100, Set 2: 11×110, Set 3: 8×120).
        </div>
      ) : (
        <div className="space-y-3">
          {exercises.map((ex, exIdx) => {
            const setList = getExerciseSets(ex);
            const exVolKg = computeCleanStrengthStats([ex], activeBodyweightKg).totalCleanVolumeKg;
            const trimmedName = ex.name.trim();
            const isKnownExercise =
              !trimmedName ||
              PRESET_MUSCLE_MAP.has(trimmedName.toLowerCase()) ||
              customByName.has(trimmedName.toLowerCase());
            const bwKg = ex.bodyweightKg ?? activeBodyweightKg;
            const bwDisplayLabel =
              bwKg != null && bwKg > 0
                ? `${Math.round(convertWeight(bwKg, units))} ${weightUnit(units)}`
                : 'Profile BW';
            return (
              <div
                key={exIdx}
                className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/50"
              >
                {/* Exercise Header */}
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-200/80 text-[10px] font-extrabold tabular-nums text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {exIdx + 1}
                  </span>
                  <input
                    ref={(el) => {
                      nameInputRefs.current[exIdx] = el;
                    }}
                    type="text"
                    list="velolab-exercise-presets"
                    placeholder="Exercise (e.g. Lat Pulldown, Goblet Squat, or custom)"
                    value={ex.name}
                    onChange={(e) => {
                      const val = e.target.value;
                      const key = val.trim().toLowerCase();
                      const matchedCustom = customByName.get(key);
                      const matchedGroup = matchedCustom?.muscleGroup ?? PRESET_MUSCLE_MAP.get(key);
                      const looksBodyweight =
                        matchedCustom?.isBodyweight ?? /\(bodyweight\)|pull-?up|push-?up|dip/i.test(val);
                      updateExercise(exIdx, {
                        name: val,
                        ...(matchedGroup ? { muscleGroup: matchedGroup } : {}),
                        ...(matchedCustom?.equipment ? { equipment: matchedCustom.equipment } : {}),
                        ...(matchedCustom ? { isUnilateral: matchedCustom.isUnilateral } : {}),
                        ...(looksBodyweight && !ex.isBodyweight
                          ? { isBodyweight: true, bodyweightKg: activeBodyweightKg ?? null }
                          : {}),
                      });
                    }}
                    className="min-w-[180px] flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                  <select
                    value={ex.muscleGroup}
                    onChange={(e) =>
                      updateExercise(exIdx, { muscleGroup: e.target.value as MuscleGroup })
                    }
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  >
                    <option value="legs">Legs</option>
                    <option value="upper">Upper Body</option>
                    <option value="core">Core</option>
                    <option value="full_body">Full Body</option>
                  </select>
                  <select
                    value={ex.equipment ?? ''}
                    onChange={(e) =>
                      updateExercise(exIdx, { equipment: e.target.value || null })
                    }
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    title="Equipment"
                  >
                    {EQUIPMENT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  {!isKnownExercise && (
                    <button
                      type="button"
                      onClick={() => void handleSaveCustom(ex)}
                      className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-2 py-1 text-[11px] font-bold text-cyan-700 transition hover:bg-cyan-500/20 dark:text-cyan-300"
                      title="Save as custom exercise in your library"
                    >
                      <BookmarkPlus className="h-3.5 w-3.5" />
                      Save Custom
                    </button>
                  )}
                  {savedToastName === trimmedName && trimmedName !== '' && (
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                      <Check className="h-3 w-3" /> Saved
                    </span>
                  )}
                  {exVolKg > 0 && (
                    <span className="tabular-nums text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      {Math.round(convertWeight(exVolKg, units)).toLocaleString('en-US')}{' '}
                      {weightUnit(units)}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => addExercise(exIdx)}
                    className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-500 transition hover:border-orange-500/50 hover:text-orange-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:text-orange-400"
                    title="Insert another exercise right below this one"
                  >
                    <Plus className="h-3 w-3" />
                    Below
                  </button>
                  <button
                    type="button"
                    onClick={() => removeExercise(exIdx)}
                    className="rounded-lg p-1 text-slate-400 hover:bg-red-500/10 hover:text-red-500"
                    title="Remove exercise"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Honest Modifiers: Bodyweight (defaults to current Profile weight) & Unilateral (Per side) */}
                <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      const nextBw = !ex.isBodyweight;
                      updateExercise(exIdx, {
                        isBodyweight: nextBw,
                        bodyweightKg: nextBw ? (ex.bodyweightKg ?? activeBodyweightKg ?? null) : null,
                        equipment: nextBw ? (ex.equipment || 'bodyweight') : ex.equipment,
                      });
                    }}
                    className={`rounded-md px-2 py-0.5 font-bold transition ${
                      ex.isBodyweight
                        ? 'bg-emerald-500/15 text-emerald-700 ring-1 ring-emerald-500/40 dark:text-emerald-300'
                        : 'border border-slate-200 bg-white text-slate-500 hover:text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
                    }`}
                    title="Full bodyweight by convention (load = profile bodyweight + added load)"
                  >
                    {ex.isBodyweight ? `Bodyweight (${bwDisplayLabel}) + added` : 'Bodyweight'}
                  </button>
                  <button
                    type="button"
                    onClick={() => updateExercise(exIdx, { isUnilateral: !ex.isUnilateral })}
                    className={`rounded-md px-2 py-0.5 font-bold transition ${
                      ex.isUnilateral
                        ? 'bg-cyan-500/15 text-cyan-700 ring-1 ring-cyan-500/40 dark:text-cyan-300'
                        : 'border border-slate-200 bg-white text-slate-500 hover:text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
                    }`}
                    title="Log reps & weight per side (volume counts both sides)"
                  >
                    {ex.isUnilateral ? 'Per side (×2 volume)' : 'Per side'}
                  </button>
                </div>

                {/* Per-Set Rows */}
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  {setList.map((s, setIdx) => {
                    const displayWeight =
                      s.weightKg != null
                        ? String(Math.round(convertWeight(s.weightKg, units) * 10) / 10)
                        : '';
                    const effKg = effectiveSetLoadKg(ex, s, activeBodyweightKg);
                    return (
                      <div
                        key={setIdx}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 dark:border-slate-800 dark:bg-slate-900"
                        title={
                          ex.isBodyweight && effKg != null
                            ? `Effective load: ${Math.round(convertWeight(effKg, units) * 10) / 10} ${weightUnit(units)}`
                            : undefined
                        }
                      >
                        <span className="text-[10px] font-bold uppercase text-slate-400">
                          S{setIdx + 1}
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={50}
                          value={s.reps}
                          onChange={(e) =>
                            updateSet(exIdx, setIdx, {
                              reps: Math.min(50, Math.max(1, Math.round(Number(e.target.value) || 1))),
                            })
                          }
                          className="w-11 rounded border border-slate-200 bg-slate-50 px-1 py-0.5 text-center tabular-nums dark:border-slate-700 dark:bg-slate-950"
                          title={ex.isUnilateral ? 'Reps per side (1–50)' : 'Reps (1–50)'}
                        />
                        <span className="text-slate-400">{ex.isBodyweight ? '× +' : '×'}</span>
                        <input
                          type="number"
                          step="0.5"
                          min={0}
                          max={units === 'imperial' ? 1000 : 500}
                          placeholder={ex.isBodyweight ? '0' : 'wt'}
                          value={displayWeight}
                          onChange={(e) => {
                            const raw = e.target.value.trim();
                            if (raw === '') {
                              updateSet(exIdx, setIdx, { weightKg: null });
                              return;
                            }
                            const num = Number(raw);
                            if (Number.isFinite(num) && num >= 0) {
                              const kg = Math.min(500, units === 'imperial' ? lbToKg(num) : num);
                              updateSet(exIdx, setIdx, {
                                weightKg: Math.round(kg * 100) / 100,
                              });
                            }
                          }}
                          className="w-14 rounded border border-slate-200 bg-slate-50 px-1 py-0.5 text-right tabular-nums dark:border-slate-700 dark:bg-slate-950"
                          title={
                            ex.isBodyweight
                              ? `Added load (${weightUnit(units)}) on top of ${bwDisplayLabel}`
                              : `Weight (${weightUnit(units)})`
                          }
                        />
                        <span className="text-[10px] text-slate-400">{weightUnit(units)}</span>
                        {setList.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeSet(exIdx, setIdx)}
                            className="ml-0.5 text-slate-400 hover:text-red-500"
                            title="Remove set"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => addSet(exIdx)}
                    className="inline-flex items-center gap-0.5 rounded-lg border border-dashed border-slate-300 px-2 py-1 text-[11px] font-semibold text-slate-500 hover:border-orange-500/60 hover:text-orange-500 dark:border-slate-700 dark:text-slate-400"
                  >
                    <Plus className="h-3 w-3" />
                    Set
                  </button>
                </div>
              </div>
            );
          })}

          {/* Always-reachable bottom Add Next Exercise button — zero scrolling back up */}
          <button
            type="button"
            onClick={() => addExercise()}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-slate-300 bg-white/60 py-2.5 text-xs font-bold text-slate-600 transition hover:border-orange-500/60 hover:bg-orange-500/[0.05] hover:text-orange-600 dark:border-slate-700 dark:bg-slate-900/50 dark:text-slate-300 dark:hover:border-orange-500/60 dark:hover:text-orange-400"
          >
            <Plus className="h-4 w-4" />
            Add Exercise #{exercises.length + 1}
          </button>
        </div>
      )}
    </div>
  );
};
