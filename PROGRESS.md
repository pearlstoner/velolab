# VeloLab — Project Progress & Session Handoff

## Environment & Deployment
- **Repo Path:** `/var/mnt/projects/velolab` (on 3.7 TB Btrfs drive)
- **Git Remote:** `git@github.com:pearlstoner/velolab.git` (SSH key configured, `main` branch up to date; `data/` is gitignored so personal SQLite DB, `.fit` files, and Intervals.icu API key stay strictly local/private)
- **Runtime:** Node.js v26.14.0 inside `arch` distrobox on Aurora (Fedora Atomic) host; SQLite WAL via `node:sqlite`, Fastify + React 19 + Vite + ECharts + MapLibre GL JS v5.
- **24/7 LAN Server:** Systemd user service `~/.config/systemd/user/velolab.service` (`KillMode=process` + `ExecStop` so restarting never bounces the `arch` distrobox). Serves built `apps/web/dist` + Fastify API on `0.0.0.0:3001` (LAN `http://192.168.68.78:3001`, Tailscale `http://100.104.223.78:3001`).
  - After building (`npm run build`), user restarts on Aurora host via: `systemctl --user restart velolab.service`
- **Global Collaboration Rule:** `~/.gemini/config/GEMINI.md` — **always propose first and wait for explicit `Go!` before making edits, builds, or commits.**

## Rider Context (Personal Profile in `data/velolab.db`)
- 68-year-old male cyclist (`birthYear: 1958`, `sex: 'male'`, `weightKg: 83.5`, `maxHr: 170`, `restingHr: 58`, `lthr: 150`, `ftpWatts: 153`), 5'10", interested in losing ~15 lbs sustainably while building aerobic fitness and strength.
- Uses **Biketerra** indoor cycling `.fit` files, **Suunto Vertical 2** watch for strength/hikes/24-7 steps/sleep/overnight HRV (overnight RHR `45–50 bpm`, overnight HRV `36–49 ms`), synced automatically via **Intervals.icu**.
- **Never mutate or delete `data/velolab.db` or `data/raw_fits/`** — always test against `:memory:` or temp copies.
- **Single Source of Truth for Metrics:** Always source every zone range, threshold, and metric reference directly from the app's own calculated profile/zone functions (e.g., `computeZoneRanges(profile.ftpWatts, profile.powerZones)`, `computeZoneRanges(profile.lthr, profile.hrZones)`, `computeWellnessBaseline`) — never hardcode duplicate percentages or estimates.

## Completed Features (All Built, Tested 26/26 Passing, Committed & Pushed)
- **Phases 1–4:** Full SQLite WAL + 1Hz stream codec, `@garmin/fitsdk` Biketerra & Suunto parser, PMC (CTL/ATL/TSB), MMP curve, Coggan 7-zone Power & Friel 5-zone HR charts, Auto-Implied eFTP & Observed HR calibration, Masters 65–69 age-graded benchmarks & VO2 Max trend, MapLibre GL JS synced SVG route maps (OSM/CyclOSM/OpenTopo/OpenFreeMap), World Map (`/map`), Compare Lab (`/compare`), Profile Settings (`/profile`), Data Safeguard & Portable Backups, Strength & Hikes (`/cross-training`) with per-set pyramid Strength Exercise Log.
- **Phase 5 — Cycling Science, Load Intelligence & Coaching:**
  - **W'bal 1Hz Trace & Monod–Scherrer CP/W' Fit** (`apps/server/src/analytics/cp.ts`): Overlaid on MMP curve (with safe FTP + 15 kJ fallback on steady rides) + violet 1Hz `W'bal (%)` trace & `W'bal Tank Min` KPI on Workout Detail.
  - **Skiba xPower & BikeScore** alongside Coggan TSS on Workout Detail.
  - **Training Load Strip:** Daily `ACWR (ATL ÷ CTL)`, 7-day `CTL Ramp Rate` (Masters 60+ cap ≤ 5 pts/wk), and realistic **Recovery Estimate** (acute ride-TSS recovery when `CTL < 15`, Banister TSB decay capped at 96h when `CTL ≥ 15`).
  - **Weekly Totals Dashboard Table:** Weekly `Rides`, `Total Time`, highlighted **`Zone 2` hours**, `TSS`, **`kcal`**, `Distance`, `Climb`, `Avg EF`, `Avg Drift`, `Peak eFTP`.
  - **Aerobic Decoupling (Pa:Hr) & eFTP Trend Chart** alongside Estimated VO2 Max Trend.
  - **Heart-Rate Recovery (HRR 60s)** on every 1Hz HR trace.
  - **Per-Ride Performance & Journey Report** (`apps/server/src/analytics/rideReport.ts`, `RideReportPanel.tsx`) on every Workout Detail page (cycling, strength, hikes), factoring in ride history, PMC readiness, splits, drift, W'bal, HRR60, and that morning's Sleep & HRV.
  - **`?` Explainers Everywhere:** Clickable `?` popovers (`ChartInfoButton.tsx`) on every chart + clickable `?` formula/coaching drawer on every KPI card.
  - **Fast Workout Switcher Bar:** `← Older` / Quick-Jump Dropdown / `Newer →` at the top of Workout Detail + Dashboard `N rides ↓` jump pill.
  - **Transparent Net-Active Energy & Fueling (`kcal`)** (`packages/shared/src/calories.ts`): Exact `1 kJ ≈ 1 kcal` + Fat/Carb % for cycling; Net Active damped HR + Lifts for strength; Net Keytel HR for hikes (with watch comparison in `?` drawer).
  - **Intervals.icu Sleep & Overnight HRV Sync** (`apps/server/src/analytics/wellness.ts`, `daily_wellness` & `app_settings` tables): Profile Settings sync card + Dashboard `Overnight HRV` (`Well Recovered` / `In Baseline` / `Below Baseline`) & `Last Night's Sleep` cards + Sleep/HRV trend chart grounded in subjective feel.
  - **Custom Brand Mark & Favicon:** Smooth **Sine VL Dual-Tone** (cyan → orange → amber + gold crest dot) SVG in `apps/web/public/favicon.svg`, `index.html`, and `Layout.tsx`.
  - **Wellness-Aware Dashboard Trend Coach & PMC Warm-Up Guard:** `computeCoachingReport` (`coaching.ts`) integrates 7-day sleep, 30-day HRV/RHR baselines, and multi-day strain checks (softening "Fresh & Primed" when overnight recovery dips, and showing `PMC Baseline Still Calibrating` when `CTL < 15` or `< 21` days of history instead of false deep-fatigue alarms).
  - **Morning Recovery vs. On-Bike Output & Chart Declutter Toggles:** `computeRecoveryPerformanceComparison` (`wellness.ts`) compares Avg EF, Cardiac Drift, and RPE on well-rested vs. shorter-sleep/lower-HRV mornings; reusable `ChartSeriesToggleBar.tsx` adds color-coded series/overlay toggles (including Overnight RHR, Daily TSS, and Form/TSB overlays on the Sleep & HRV chart) with dynamic Y-axis collapsing across all Dashboard charts.
- **Phase 6A — Anchors, Recommended Next Session, Safety & Metric Honesty:**
  - **Dynamic Recommended Next Session** (`apps/server/src/analytics/nextWorkout.ts`, `NextWorkoutPanel.tsx`): Deterministic 7-day rule engine prescribing Next Cycling Session (power ceiling primary + HR cap only, no HR floor; clearly separated Easy Spin vs. Zone 2 Base) and Next Strength / Cross-Training Focus (separate-days default ≥48h from hard rides, 6–10 controlled reps) with 1-line Purpose, Failure Mode, indoor cooling prompts, Feel Check, PMC calibration countdown, and cardiac stop-criteria / cardiologist-awareness notes on vigorous efforts.
  - **Talk-Test LT1 Anchors, Confidence Tracking & Anchor Audit** (`database.ts`, `ProfilePage.tsx`): Additive `profile_snapshots` columns (`lt1_power_watts`, `lt1_hr_bpm`, `ftp_source`, `lthr_source`, `gradual_intensity_guard`, `medical_context_note`) + Profile **Anchor Audit** table separating Awake RHR from Overnight HR (Intervals.icu).
  - **Zone Misalignment, Systemic vs. Peripheral Fatigue & Dense-Week Flag** (`coaching.ts`, `benchmarks.ts`): Labels all zone stats `by power` / `by HR`, flags HR-vs-power zone divergence, distinguishes systemic recovery debt from peripheral/muscular fatigue or heat, flags dense 7-day load spikes, and labels submaximal 5-min VO2max as a floor (`≥`).
  - **Metric Honesty, Strength Validation & Imperial Unit Consistency** (`cp.ts`, `explainers.ts`, `rideReport.ts`, `StrengthExerciseEditor.tsx`, `DashboardPage.tsx`, `WorkoutPreviewPage.tsx`): Marks submaximal Monod CP/W', BikeScore, and W'bal as `Indicative`; labels submaximal per-ride eFTP clearly; clamps strength reps (`1–50`) and weights (`0–500 kg`) in UI & DB; passes `units` to `/api/workouts/:id` Ride Reports and updates explainers for consistent Imperial/Metric display.
- **Phase 6B — Weekly Rhythm, Execution Grading & Strength Progression:**
  - **7-Day Masters Weekly Rhythm Strip, 10-Day Cadence & Deload Detection** (`nextWorkout.ts`, `NextWorkoutPanel.tsx`): `Mon`–`Sun` calendar strip (completed checkmarks, live `TODAY` focus, upcoming separate-days Masters rhythm with 2 full rest days), 10-day intensity window indicator, and automatic ~50% TSS deload week after 3 consecutive build weeks.
  - **Weekly Check-In Bar & Strength Coaching** (`coaching.ts`, `CoachingInsightsPanel.tsx`): Compact 7-day executive summary (`TSS`, `Z2 hrs by power`, `gym`, `Sleep/HRV` + `One Priority`) plus >10-day leg-gap and 6–10 controlled rep nudges.
  - **Ride Report Execution vs. Target Grading** (`rideReport.ts`, `RideReportPanel.tsx`): Scannable pass/warn checklist grading HR cap, LT1 power ceiling, cadence, VI, and drift against profile anchors.
  - **Per-Lift Top-Set Progression** (`CrossTrainingPage.tsx`): Tracks latest top set, best top set, progression delta (`lb`/`kg` consistent), and rep-range badge per exercise.
- **Phase 6C — Audit Fixes, Goals Module & Post-Upload Check-In:**
  - **Intensity-Matched EF Comparisons** (`rideReport.ts`, `coaching.ts`): Compares EF only within a comparable intensity band (`±0.08 IF`, ≥2 matching rides) so a first Zone 2 ride records `New Z2 EF baseline` instead of falsely dipping against prior threshold rides.
  - **Talk-Test LT1 Prompt & Provisional HR Cap** (`nextWorkout.ts`, `NextWorkoutPanel.tsx`): Dismissible 1-step Talk-Test LT1 onboarding prompt on the Dashboard + provisional Z2 HR cap when HR-vs-power misalignment exists and LT1 is unset.
  - **Retroactive Strength Set Validation** (`packages/shared/src/strength.ts`, `rideReport.ts`, `coaching.ts`, `StrengthExerciseEditor.tsx`, `CrossTrainingPage.tsx`): Flags and excludes implausible stored sets (`reps > 50` or `weightKg > 500`) from volume, rep averages, and lift progression without mutating the DB, surfacing an amber edit badge.
  - **Actuals-Reconciled Weekly Plan, Flexible Stacking & Muscle-Group Strength** (`nextWorkout.ts`, `NextWorkoutPanel.tsx`): Past/logged days strictly reflect actual workouts; 1-click `Separate Days` / `Stack Hard + Legs` toggle; overdue legs (`≥7d`) take priority over raw upper-body session count; explicit 2-of-3 morning readiness test and non-vacuous drift (`≤5.5%` at target) advice.
  - **"Stronger · Fitter · Lighter" Goals Module & Sync Provenance** (`goals.ts`, `GoalsPanel.tsx`, `DashboardPage.tsx`, `ProfilePage.tsx`): Weight rate guardrail (`~0.5 lb/wk` target, muscle-loss warning `>1.1 lb/wk`), daily protein target (`~1.6 g/kg/day`), W/kg watts-vs-weight decomposition, top lifts, and `Suunto → Intervals.icu → VeloLab` sync provenance.
  - **Instant Post-Upload Quick Check-In** (`ImportModal.tsx`): Prompts for 1-click RPE (1–10), notes, and inline Strength exercises the moment a `.fit` file finishes importing.

## Next Suggested Ideas (For Fresh Session)
1. **1-Click "Use 30-day Overnight RHR"** helper in Profile Settings (computes 30-day mean overnight RHR from synced `daily_wellness` so the rider can opt in to standardize `restingHr` around ~49 bpm if desired).
2. **Optional Auto-Sync Background Timer** for Intervals.icu wellness (e.g., every 4 hours on the server so Sleep & HRV stay fresh without clicking Sync).
3. **Code-Splitting** (`React.lazy` / Vite `manualChunks`) to trim initial bundle size for MapLibre + ECharts.
4. **Route-Level PR Leaderboards** across repeated Biketerra courses.
