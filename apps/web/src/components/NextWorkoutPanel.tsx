import React from 'react';
import { Bike, Compass, Dumbbell, Heart, ShieldAlert, Timer, Zap } from 'lucide-react';
import type { NextSessionPrescription, NextWorkoutRecommendation } from '@velolab/shared';
import { ChartInfoButton } from './ChartInfoButton';

interface NextWorkoutPanelProps {
  recommendation: NextWorkoutRecommendation | null | undefined;
}

const INTENSITY_BADGE: Record<
  NextSessionPrescription['intensityTag'],
  { label: string; className: string }
> = {
  rest: {
    label: 'Rest Day',
    className: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
  },
  recovery: {
    label: 'Zone 1 Recovery',
    className: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  },
  endurance: {
    label: 'Zone 2 Base',
    className: 'bg-blue-500/15 text-blue-700 dark:text-blue-300',
  },
  tempo: {
    label: 'Tempo / Sweet Spot',
    className: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  },
  intensity: {
    label: 'VO2 / Intensity',
    className: 'bg-orange-500/15 text-orange-700 dark:text-orange-300',
  },
  strength: {
    label: 'Strength Focus',
    className: 'bg-pink-500/15 text-pink-700 dark:text-pink-300',
  },
  mobility: {
    label: 'Mobility / Hike',
    className: 'bg-teal-500/15 text-teal-700 dark:text-teal-300',
  },
};

const PrescriptionCard: React.FC<{ session: NextSessionPrescription }> = ({ session }) => {
  const isCycling = session.category === 'cycling';
  const badge = INTENSITY_BADGE[session.intensityTag];

  return (
    <div className="flex flex-col rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className={`flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider ${
            isCycling
              ? 'text-cyan-600 dark:text-cyan-400'
              : 'text-pink-600 dark:text-pink-400'
          }`}
        >
          {isCycling ? <Bike className="h-4 w-4" /> : <Dumbbell className="h-4 w-4" />}
          {isCycling ? 'Next Cycling Session' : 'Next Strength / Cross-Training'}
        </div>
        <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${badge.className}`}>
          {badge.label}
        </span>
      </div>

      <h3 className="mt-2 text-sm font-bold text-slate-900 dark:text-white">{session.title}</h3>
      <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
        {session.summary}
      </p>

      {/* Target chips */}
      <div className="mt-3 flex flex-wrap gap-2 text-[11px] font-semibold">
        <span className="inline-flex items-center gap-1 rounded-lg border border-slate-200/80 bg-white px-2.5 py-1 text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200">
          <Timer className="h-3.5 w-3.5 text-slate-400" />
          {session.durationLabel}
        </span>
        {session.targetPowerLabel && (
          <span className="inline-flex items-center gap-1 rounded-lg border border-orange-500/25 bg-orange-500/10 px-2.5 py-1 text-orange-700 dark:text-orange-300">
            <Zap className="h-3.5 w-3.5" />
            {session.targetPowerLabel}
          </span>
        )}
        {session.targetHrLabel && (
          <span className="inline-flex items-center gap-1 rounded-lg border border-rose-500/25 bg-rose-500/10 px-2.5 py-1 text-rose-700 dark:text-rose-300">
            <Heart className="h-3.5 w-3.5" />
            {session.targetHrLabel}
          </span>
        )}
      </div>

      {/* Focus tags */}
      {session.focusAreas.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {session.focusAreas.map((tag) => (
            <span
              key={tag}
              className="rounded-md bg-slate-200/70 px-2 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              {tag}
            </span>
          ))}
        </div>
      )}

      {/* Purpose & Failure Mode */}
      {(session.purpose || session.failureMode) && (
        <div className="mt-2.5 space-y-1 text-[11px] leading-relaxed">
          {session.purpose && (
            <p className="text-slate-700 dark:text-slate-200">
              <strong className="font-semibold text-slate-900 dark:text-white">Purpose:</strong>{' '}
              {session.purpose}
            </p>
          )}
          {session.failureMode && (
            <p className="text-slate-600 dark:text-slate-300">
              <strong className="font-semibold text-amber-700 dark:text-amber-400">Avoid:</strong>{' '}
              {session.failureMode}
            </p>
          )}
        </div>
      )}

      {/* Why bullets */}
      {session.reasons.length > 0 && (
        <ul className="mt-3 space-y-1 border-t border-slate-200/80 pt-2.5 text-[11px] leading-relaxed text-slate-600 dark:border-slate-800 dark:text-slate-300">
          {session.reasons.map((r, i) => (
            <li key={i} className="flex gap-1.5">
              <span className="mt-0.5 text-slate-400">•</span>
              <span>{r}</span>
            </li>
          ))}
        </ul>
      )}

      {/* Safety / Cooling Guardrail */}
      {session.safetyNote && (
        <div className="mt-2.5 flex items-start gap-1.5 rounded-lg border border-amber-500/25 bg-amber-500/[0.07] px-2.5 py-1.5 text-[11px] leading-relaxed text-amber-900 dark:text-amber-200">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
          <span>{session.safetyNote}</span>
        </div>
      )}

      {/* Feel check */}
      <p className="mt-2.5 rounded-lg bg-white/80 px-2.5 py-1.5 text-[11px] leading-relaxed text-slate-700 dark:bg-slate-900/80 dark:text-slate-300">
        <strong className="font-semibold text-slate-900 dark:text-white">Feel Check:</strong>{' '}
        {session.feelCheck}
      </p>
    </div>
  );
};

export const NextWorkoutPanel: React.FC<NextWorkoutPanelProps> = ({ recommendation }) => {
  if (!recommendation) return null;

  const readinessPillClass =
    recommendation.readinessTone === 'positive'
      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
      : recommendation.readinessTone === 'caution'
        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
        : 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300';

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-cyan-500/12 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-cyan-600 dark:text-cyan-400">
              <Compass className="h-3 w-3" />
              Recommended Next Session
            </span>
            <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${readinessPillClass}`}>
              {recommendation.readinessLabel}
            </span>
            {recommendation.pmcCalibrating && (
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                PMC Calibrating
                {recommendation.weeksToCalibratePmc
                  ? ` (~${recommendation.weeksToCalibratePmc} wk${recommendation.weeksToCalibratePmc === 1 ? '' : 's'} left)`
                  : ''}{' '}
                · Guided by HRV &amp; Spacing
              </span>
            )}
            <ChartInfoButton
              title="Recommended Next Session"
              whatItShows="Prescribes your next cycling ride and strength/cross-training focus using a deterministic rule engine over your last 7 days of training."
              howToRead="Combines hard-ride spacing (48h+ for Masters), PMC Form (with a cold-start warm-up guard), overnight Sleep/HRV/RHR trends, and logged gym muscle groups so cycling and strength complement each other."
              target="Use the Feel Check during your 10–15 minute warm-up: if legs and HR feel sluggish, drop down one intensity tier to easy Zone 2."
            />
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Based on your last {recommendation.lookbackDays} days of rides, strength muscle groups, and overnight recovery (as of {recommendation.asOfDate})
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <PrescriptionCard session={recommendation.cycling} />
        <PrescriptionCard session={recommendation.strength} />
      </div>
    </section>
  );
};
