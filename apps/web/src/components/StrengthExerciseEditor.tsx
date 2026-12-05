import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  convertWeight,
  lbToKg,
  weightUnit,
  type MuscleGroup,
  type StrengthExercise,
  type UnitSystem,
} from '@velolab/shared';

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

export function computeTotalVolumeKg(exercises: StrengthExercise[]): number {
  return exercises.reduce(
    (sum, ex) => sum + (ex.weightKg != null ? ex.weightKg * ex.sets * ex.reps : 0),
    0
  );
}

interface StrengthExerciseEditorProps {
  exercises: StrengthExercise[];
  onChange: (next: StrengthExercise[]) => void;
  units: UnitSystem;
}

export const StrengthExerciseEditor: React.FC<StrengthExerciseEditorProps> = ({
  exercises,
  onChange,
  units,
}) => {
  const addRow = () => {
    onChange([
      ...exercises,
      { name: '', muscleGroup: 'legs', sets: 3, reps: 10, weightKg: null },
    ]);
  };

  const updateRow = (idx: number, patch: Partial<StrengthExercise>) => {
    onChange(exercises.map((ex, i) => (i === idx ? { ...ex, ...patch } : ex)));
  };

  const removeRow = (idx: number) => {
    onChange(exercises.filter((_, i) => i !== idx));
  };

  const totalVolKg = computeTotalVolumeKg(exercises);
  const displayVol = Math.round(convertWeight(totalVolKg, units)).toLocaleString('en-US');

  return (
    <div className="space-y-2.5">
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
          onClick={addRow}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 transition hover:border-orange-500/50 hover:text-orange-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Exercise
        </button>
      </div>

      {exercises.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 px-4 py-4 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
          No exercises added yet — click &ldquo;Add Exercise&rdquo; to log weights, sets &amp; reps.
        </div>
      ) : (
        <div className="space-y-2">
          {exercises.map((ex, idx) => {
            const displayWeight =
              ex.weightKg != null ? String(Math.round(convertWeight(ex.weightKg, units) * 10) / 10) : '';
            return (
              <div
                key={idx}
                className="grid grid-cols-12 items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-2 text-xs dark:border-slate-800 dark:bg-slate-950/50"
              >
                <input
                  type="text"
                  placeholder="Exercise (e.g. Goblet Squat)"
                  value={ex.name}
                  onChange={(e) => updateRow(idx, { name: e.target.value })}
                  className="col-span-12 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white sm:col-span-4"
                />
                <select
                  value={ex.muscleGroup}
                  onChange={(e) => updateRow(idx, { muscleGroup: e.target.value as MuscleGroup })}
                  className="col-span-5 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white sm:col-span-2"
                >
                  <option value="legs">Legs</option>
                  <option value="upper">Upper</option>
                  <option value="core">Core</option>
                  <option value="full_body">Full Body</option>
                </select>
                <div className="col-span-3 flex items-center gap-1 sm:col-span-2">
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={ex.sets}
                    onChange={(e) => updateRow(idx, { sets: Math.max(1, Number(e.target.value) || 1) })}
                    className="w-12 rounded-lg border border-slate-300 bg-white px-1.5 py-1.5 text-center tabular-nums dark:border-slate-700 dark:bg-slate-900"
                    title="Sets"
                  />
                  <span className="text-slate-400">×</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={ex.reps}
                    onChange={(e) => updateRow(idx, { reps: Math.max(1, Number(e.target.value) || 1) })}
                    className="w-12 rounded-lg border border-slate-300 bg-white px-1.5 py-1.5 text-center tabular-nums dark:border-slate-700 dark:bg-slate-900"
                    title="Reps"
                  />
                </div>
                <div className="col-span-3 flex items-center gap-1 sm:col-span-3">
                  <input
                    type="number"
                    step="0.5"
                    min={0}
                    placeholder="BW"
                    value={displayWeight}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      if (raw === '') {
                        updateRow(idx, { weightKg: null });
                        return;
                      }
                      const num = Number(raw);
                      if (Number.isFinite(num) && num >= 0) {
                        const kg = units === 'imperial' ? lbToKg(num) : num;
                        updateRow(idx, { weightKg: Math.round(kg * 100) / 100 });
                      }
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-right tabular-nums dark:border-slate-700 dark:bg-slate-900"
                  />
                  <span className="text-[11px] text-slate-400">{weightUnit(units)}</span>
                </div>
                <div className="col-span-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => removeRow(idx)}
                    className="rounded-lg p-1 text-slate-400 hover:bg-red-500/10 hover:text-red-500"
                    title="Remove exercise"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
