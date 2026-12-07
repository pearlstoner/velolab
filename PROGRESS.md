# VeloLab — Project Progress & Session Handoff

## Current Status
- **Completed & Committed:**
  - `3973bd9` — **Phase 1:** Foundation, shared types/units/zones/explainers, SQLite WAL DB & 1Hz stream codec, `@garmin/fitsdk` Biketerra parser, analytics engine, 60-day demo season seeder (16/16 tests passing)
  - `d8bd9d0` — **Phase 2:** Fastify REST API (`apps/server/src/server.ts`, `src/main.ts`), multipart single/bulk `.fit` upload with duplicate & cropped-subset detection, workout CRUD & segment brush inspector, PMC/overview/compare/map endpoints, profile history + recalculation, and HTTP integration tests (18/18 tests passing)
  - `1d25c0c` — **Phase 3:** Frontend Shell (`apps/web`), Interactive Dashboard, Metric Deep-Dive Explainer Drawer, Single/Bulk Drag-and-Drop `.fit` Importer, and 1Hz Workout Telemetry Preview — built, tested (18/18 tests passing), and verified live at `http://127.0.0.1:5173`.
  - **Phase 4 (Current):**
    - **Auto-Implied eFTP & Observed HR Calibration:** Multi-duration implied eFTP (`8m / 12m / 20m / 30m / 60m` + `5m` fallback) and observed Max HR / suggested LTHR computed across real rides (`apps/server/src/analytics/implied.ts`, `POST /api/profile/apply-implied`). Surfaced with one-click **"Use Implied eFTP & Recalculate"** both on the Dashboard (for both lower- and higher-than-default FTP) and in Profile Settings.
    - **Automatic Workout Re-Classification:** Recalculation re-classifies `workoutType` unless the user has manually edited it (`workout_type_manual` column via safe additive SQLite migration).
    - **Age/Sex + Masters Benchmarks (incl. 65–69) & Sex-Specific TRIMP:** Added `birthYear` & `sex` to `ProfileSnapshot`, Masters age- & sex-graded Power Profile benchmarks (`packages/shared/src/benchmarks.ts`), Masters age-aware Metric Deep Dive coaching takeaways, and sex-specific Banister TRIMP (`1.92` male / `1.67` female) for HR-only rides.
    - **Profile Settings & History (`/profile`):** Full CRUD on historical profile snapshots, editable Coggan 7-Zone Power & Friel 5-Zone HR tables, Auto-Implied eFTP card, and Masters Age-Graded Power Profile card.
    - **Full Workout Detail (`/workouts/:id`):** MapLibre GL JS interactive route map synchronized with the 1Hz ECharts telemetry hover cursor, Brush-to-Inspect segment selector (`POST /api/workouts/:id/segment`) with cyan route highlight, and inline editable Workout Journal (title, manual workoutType override, route name, RPE 1–10, notes).
    - **Global Ride Explorer World Map (`/map`):** Interactive MapLibre world map displaying all GPS rides (`GET /api/map/rides`) with workout-type color coding, searchable sidebar, and clickable route overlay cards linking to `/workouts/:id`.
    - **Period Comparison Lab (`/compare`):** Side-by-side comparison of any two date ranges (`GET /api/analytics/compare`) with quick presets, delta KPI cards, overlaid MMP curves (Watts / W/kg), and Power & HR zone distribution comparisons.
    - **Navigation & Verification:** Activated `World Map`, `Compare Lab`, and `Profile` links in `Layout.tsx`, built all 3 workspaces (`npm run build`), and passed 20/20 unit & HTTP integration tests (`npm test`).
  - **Phase 5 (Current — Cycling Science & Load Intelligence):**
    - **W'bal 1Hz Trace & Critical Power Model (`apps/server/src/analytics/cp.ts`):** Monod–Scherrer hyperbolic fit (`P(t) = CP + W'/t`) overlaid on the Dashboard MMP curve (with safe FTP + 15 kJ fallback when rides are steady) + Skiba differential 1Hz `W'bal (%)` anaerobic tank overlay on the Workout Detail telemetry chart and `W'bal Tank Min` KPI card.
    - **Skiba xPower & BikeScore:** `(xPower / CP)² × hours × 100` computed per ride and displayed next to Coggan TSS on Workout Detail for CP vs. FTP comparison.
    - **Training Load Intelligence:** Daily `ACWR = ATL / CTL`, 7-day `CTL Ramp Rate`, and transparent `Recovery Estimate` (exact 0-TSS PMC decay hours/days until `TSB ≥ 0` showing live math) surfaced on the Dashboard with full clickable explainers.
    - **Weekly Totals Dashboard & Zone 2 Hours:** Weekly summary table highlighting **Zone 2 hours**, total time, TSS, distance, climbing, Avg EF, Avg Decoupling %, and Peak eFTP per week.
    - **Aerobic Decoupling (Pa:Hr) & eFTP Trend Chart:** Per-ride cardiac drift (with 5% target line) overlaid with ride eFTP alongside the Estimated VO2 Max trend.
    - **Heart-Rate Recovery (HRR 60s):** Automated 60-second post-peak HR drop detection on 1Hz HR streams surfaced on Workout Detail (cycling, strength, and hikes).
    - **Verified:** All 3 workspaces build cleanly (`npm run build`) and 22/22 tests pass (`npm test`).
- **Repo Path:** `/var/mnt/projects/velolab`
- **npm Cache:** `/var/mnt/projects/.npm-cache` (configured globally via `npm config set cache` to keep the small main disk clear)
- **Runtime:** Node.js v26.14.0 (Arch distrobox), `node:sqlite`, TypeScript end-to-end.
- **User Context:** Rider is a **68-year-old** cyclist running VeloLab locally in their Arch distrobox (`npm run dev` → `http://127.0.0.1:5173` in host browser). They have already cleared Demo Data and imported their first 2 real `.fit` files.

## Suggested Next Ideas (Phase 5 / Polish)
- Route-level PR leaderboards & segment comparison across repeated Biketerra courses.
- Optional CSV/JSON export of workout summaries and backup/restore of the SQLite database.
- Code-splitting (`React.lazy` / Vite `manualChunks`) to reduce initial bundle size for MapLibre + ECharts.
