import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Dumbbell,
  FileUp,
  Loader2,
  Save,
  Scissors,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  formatDistance,
  formatDuration,
  formatWatts,
  type StrengthExercise,
  type UnitSystem,
  type WorkoutSummary,
} from '@velolab/shared';
import { api, type ImportResponse } from '../api';
import { useApp } from '../context/AppContext';
import { StrengthExerciseEditor } from './StrengthExerciseEditor';

const RPE_HINTS: Record<number, string> = {
  1: 'Very Easy',
  2: 'Easy',
  3: 'Light',
  4: 'Moderate',
  5: 'Steady',
  6: 'Somewhat Hard',
  7: 'Hard',
  8: 'Very Hard',
  9: 'Near Max',
  10: 'All-Out',
};

const PostImportCheckIn: React.FC<{
  workout: WorkoutSummary;
  units: UnitSystem;
  onSaved: () => void;
}> = ({ workout, units, onSaved }) => {
  const isStrength = workout.workoutType === 'strength';
  const [rpe, setRpe] = useState<number | null>(workout.rpe);
  const [notes, setNotes] = useState(workout.notes ?? '');
  const [showExercises, setShowExercises] = useState(isStrength);
  const [exercises, setExercises] = useState<StrengthExercise[]>(workout.strengthExercises ?? []);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    try {
      await api.updateWorkoutJournal(workout.id, {
        rpe,
        notes: notes.trim() || null,
        ...(isStrength
          ? {
              strengthExercises: exercises.filter((ex) => ex.name.trim().length > 0),
            }
          : {}),
      });
      setSaved(true);
      onSaved();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-3 rounded-xl border border-cyan-500/25 bg-white p-3 dark:border-cyan-500/20 dark:bg-slate-900/90">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-extrabold uppercase tracking-wider text-cyan-600 dark:text-cyan-400">
          Quick Check-In · How Did It Feel?
        </span>
        {saved && (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-300">
            <Check className="h-3 w-3" />
            Saved
          </span>
        )}
      </div>

      {/* 1-click RPE 1-10 */}
      <div className="mt-2">
        <div className="mb-1 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
          <span>RPE (Effort 1–10)</span>
          <span className="font-semibold text-slate-700 dark:text-slate-200">
            {rpe != null ? `${rpe}/10 — ${RPE_HINTS[rpe] ?? ''}` : 'Tap to tag'}
          </span>
        </div>
        <div className="grid grid-cols-10 gap-1">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((val) => {
            const active = rpe === val;
            return (
              <button
                key={val}
                type="button"
                onClick={() => {
                  setRpe(active ? null : val);
                  setSaved(false);
                }}
                title={`${val}/10 — ${RPE_HINTS[val]}`}
                className={`rounded-lg py-1 text-xs font-bold tabular-nums transition ${
                  active
                    ? 'bg-orange-500 text-white shadow-xs'
                    : 'border border-slate-200 bg-slate-50 text-slate-600 hover:border-orange-400 hover:text-orange-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                }`}
              >
                {val}
              </button>
            );
          })}
        </div>
      </div>

      {/* 1-line Feel / Notes */}
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={notes}
          onChange={(e) => {
            setNotes(e.target.value);
            setSaved(false);
          }}
          placeholder={
            isStrength
              ? 'Optional note (e.g. felt strong, steady breathing, knees felt good)'
              : 'Optional note (e.g. conversational throughout, fan on high, legs fresh)'
          }
          className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
        />
        {isStrength && (
          <button
            type="button"
            onClick={() => setShowExercises((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg border border-pink-500/30 bg-pink-500/10 px-2.5 py-1.5 text-[11px] font-bold text-pink-600 transition hover:bg-pink-500/20 dark:text-pink-300"
          >
            <Dumbbell className="h-3.5 w-3.5" />
            {showExercises ? 'Hide Lifts' : 'Log Lifts'}
          </button>
        )}
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="inline-flex items-center gap-1 rounded-lg bg-cyan-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-cyan-500 disabled:opacity-50"
        >
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          Save Check-In
        </button>
      </div>

      {/* Inline Strength Exercise Editor for gym .fit uploads */}
      {isStrength && showExercises && (
        <div className="mt-3 border-t border-slate-200/80 pt-3 dark:border-slate-800">
          <StrengthExerciseEditor
            exercises={exercises}
            onChange={(next) => {
              setExercises(next);
              setSaved(false);
            }}
            units={units}
          />
        </div>
      )}
    </div>
  );
};

export const ImportModal: React.FC = () => {
  const {
    importModalOpen,
    setImportModalOpen,
    pendingDropFiles,
    setPendingDropFiles,
    refreshData,
    units,
  } = useApp();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [response, setResponse] = useState<ImportResponse | null>(null);

  const close = useCallback(() => {
    if (uploading) return;
    setImportModalOpen(false);
    setError(null);
    setResponse(null);
    setIsDragging(false);
  }, [setImportModalOpen, uploading]);

  const handleFiles = useCallback(
    async (fileList: File[]) => {
      if (fileList.length === 0) return;
      setUploading(true);
      setError(null);
      setResponse(null);
      try {
        const res = await api.importFitFiles(fileList);
        setResponse(res);
        if (res.importedCount > 0) {
          refreshData();
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to import .FIT files');
      } finally {
        setUploading(false);
      }
    },
    [refreshData]
  );

  // Auto-process files dropped globally onto the window
  useEffect(() => {
    if (importModalOpen && pendingDropFiles.length > 0) {
      const files = [...pendingDropFiles];
      setPendingDropFiles([]);
      void handleFiles(files);
    }
  }, [importModalOpen, pendingDropFiles, setPendingDropFiles, handleFiles]);

  // Close on Escape
  useEffect(() => {
    if (!importModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [importModalOpen, close]);

  if (!importModalOpen) return null;

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer.files);
    void handleFiles(files);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs"
        onClick={close}
      />

      <div className="relative z-10 flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-500/15 text-orange-500">
              <FileUp className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Import .FIT Activities
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Single or bulk upload — Biketerra, Garmin, Wahoo, Zwift &amp; standard FIT files
              </p>
            </div>
          </div>
          <button
            onClick={close}
            disabled={uploading}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            aria-label="Close import modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {/* Dropzone */}
          <div
            onDragEnter={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              setIsDragging(false);
            }}
            onDrop={onDrop}
            onClick={() => !uploading && fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && !uploading) {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition ${
              isDragging
                ? 'border-orange-500 bg-orange-500/10'
                : 'border-slate-300 bg-slate-50/80 hover:border-orange-400 hover:bg-orange-500/5 dark:border-slate-700 dark:bg-slate-950/60 dark:hover:border-orange-500/70'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".fit,.FIT"
              multiple
              className="hidden"
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = '';
                void handleFiles(files);
              }}
            />

            {uploading ? (
              <>
                <Loader2 className="h-10 w-10 animate-spin text-orange-500" />
                <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
                  Parsing 1Hz telemetry &amp; computing analytics…
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Extracting power, HR, cadence, elevation, GPS &amp; Biketerra developer fields
                </p>
              </>
            ) : (
              <>
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-orange-500/15 text-orange-500">
                  <Upload className="h-6 w-6" />
                </div>
                <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
                  Drop one or more <span className="text-orange-500">.fit</span> files here, or click to browse
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Automatic SHA-256 duplicate detection, cropped-export flagging &amp; custom developer field parsing
                </p>
              </>
            )}
          </div>

          {/* Error banner */}
          {error && (
            <div className="flex items-start gap-3 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-600 dark:text-red-300">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
              <div>
                <div className="font-semibold">Import failed</div>
                <div className="mt-0.5 text-xs opacity-90">{error}</div>
              </div>
            </div>
          )}

          {/* Results Summary */}
          {response && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-3">
                  <div className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                    Imported
                  </div>
                  <div className="mt-0.5 text-2xl font-extrabold tabular-nums text-emerald-700 dark:text-emerald-300">
                    {response.importedCount}
                  </div>
                </div>
                <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-3">
                  <div className="text-xs font-medium text-amber-700 dark:text-amber-400">
                    Duplicates Skipped
                  </div>
                  <div className="mt-0.5 text-2xl font-extrabold tabular-nums text-amber-700 dark:text-amber-300">
                    {response.duplicateCount}
                  </div>
                </div>
                <div className="rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-3">
                  <div className="text-xs font-medium text-red-700 dark:text-red-400">
                    Errors
                  </div>
                  <div className="mt-0.5 text-2xl font-extrabold tabular-nums text-red-700 dark:text-red-300">
                    {response.errorCount}
                  </div>
                </div>
              </div>

              <div className="space-y-2.5">
                {response.results.map((item, idx) => (
                  <div
                    key={`${item.filename}-${idx}`}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-2.5">
                        {item.status === 'imported' && (
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                        )}
                        {item.status === 'duplicate' && (
                          <Copy className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                        )}
                        {item.status === 'error' && (
                          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-500" />
                        )}

                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                            {item.workout?.title ?? item.filename}
                          </div>
                          <div className="truncate text-xs text-slate-500 dark:text-slate-400">
                            {item.filename}
                            {item.status === 'duplicate' && ' — Exact file already in library'}
                            {item.status === 'error' && item.error ? ` — ${item.error}` : ''}
                          </div>

                          {item.workout && (
                            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums text-slate-600 dark:text-slate-300">
                              <span>{formatDuration(item.workout.durationSec)}</span>
                              <span>·</span>
                              <span>{formatDistance(item.workout.distanceM, units)}</span>
                              {item.workout.avgPower != null && (
                                <>
                                  <span>·</span>
                                  <span>{formatWatts(item.workout.avgPower)} avg</span>
                                </>
                              )}
                              {item.workout.tss != null && (
                                <>
                                  <span>·</span>
                                  <span>{Math.round(item.workout.tss)} TSS</span>
                                </>
                              )}
                            </div>
                          )}

                          {/* Special detections: cropped subset & developer fields */}
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {item.isCroppedSubset && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                                <Scissors className="h-3 w-3" />
                                Cropped subset of existing ride
                                {item.parentWorkoutId ? ` (#${item.parentWorkoutId})` : ''}
                              </span>
                            )}
                            {item.detectedDeveloperFields &&
                              item.detectedDeveloperFields.length > 0 && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-cyan-500/15 px-2 py-0.5 text-[11px] font-semibold text-cyan-700 dark:text-cyan-300">
                                  <Sparkles className="h-3 w-3" />
                                  Dev fields: {item.detectedDeveloperFields.join(', ')}
                                </span>
                              )}
                          </div>
                        </div>
                      </div>

                      {item.workout && (
                        <Link
                          to={`/workouts/${item.workout.id}`}
                          onClick={close}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-orange-500/15 px-2.5 py-1.5 text-xs font-semibold text-orange-600 transition hover:bg-orange-500 hover:text-white dark:text-orange-400 dark:hover:text-white"
                        >
                          Inspect
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      )}
                    </div>

                    {item.status === 'imported' && item.workout && (
                      <PostImportCheckIn
                        workout={item.workout}
                        units={units}
                        onSaved={refreshData}
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-6 py-3.5 dark:border-slate-800">
          <button
            onClick={close}
            disabled={uploading}
            className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
          >
            {response ? 'Done' : 'Close'}
          </button>
        </div>
      </div>
    </div>
  );
};
