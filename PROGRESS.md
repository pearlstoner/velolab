# VeloLab — Project Progress & Session Handoff

## Current Status
- **Completed & Committed:**
  - `3973bd9` — **Phase 1:** Foundation, shared types/units/zones/explainers, SQLite WAL DB & 1Hz stream codec, `@garmin/fitsdk` Biketerra parser, analytics engine, 60-day demo season seeder (16/16 tests passing)
  - `d8bd9d0` — **Phase 2:** Fastify REST API (`apps/server/src/server.ts`, `src/main.ts`), multipart single/bulk `.fit` upload with duplicate & cropped-subset detection, workout CRUD & segment brush inspector, PMC/overview/compare/map endpoints, profile history + recalculation, and HTTP integration tests (18/18 tests passing)
  - `1d25c0c` — **Phase 3:** Frontend Shell (`apps/web`), Interactive Dashboard, Metric Deep-Dive Explainer Drawer, Single/Bulk Drag-and-Drop `.fit` Importer, and 1Hz Workout Telemetry Preview — built, tested (18/18 tests passing), and verified live at `http://127.0.0.1:5173` (user is running `npm run dev` locally in their Arch distrobox with real `.fit` files loaded).
- **Repo Path:** `/var/mnt/projects/velolab`
- **npm Cache:** `/var/mnt/projects/.npm-cache` (configured globally via `npm config set cache` to keep the small main disk clear)
- **Runtime:** Node.js v26.14.0 (Arch distrobox), `node:sqlite`, TypeScript end-to-end.
- **User Context:** Rider is a **68-year-old** cyclist running VeloLab locally in their Arch distrobox (`npm run dev` → `http://127.0.0.1:5173` in host browser). They have already cleared Demo Data and imported their first 2 real `.fit` files.

## Key User Feedback from Phase 3 Live Testing (Must Address in Phase 4)
1. **Auto-Implied FTP from Real Rides (No Formal FTP Test Required):**
   - Because the default profile starts at `255 W FTP`, real rides with lower raw watts (e.g., `< 140 W NP`) were auto-classified as `recovery` even when they felt hard!
   - Add **multi-duration implied eFTP** estimation across the user's real rides (e.g., best 8m / 12m / 20m / 60m power curve) + observed Max HR / LTHR suggestions.
   - Surface a one-click **"Use Implied eFTP (XXX W) & Recalculate"** action both in **Profile Settings** and on the **Dashboard** (including when the profile is still at the untouched `255 W` default and implied eFTP is lower *or* higher!).
   - When recalculating workouts after a profile update, **re-classify `workoutType`** (unless the user has manually edited it) so rides stop being mislabeled as `recovery`.
2. **Age & Sex + Masters Age-Graded Benchmarks (65–69 Bracket):**
   - Add optional **Age / Birth Year** and **Sex** fields to `ProfileSnapshot` (DB migration + shared types + API + Profile UI).
   - Add **Masters age- & sex-graded Power Profile benchmarks** (5s, 1m, 5m, 20m, FTP W/kg categories & percentile context for age brackets including 65–69) so the user can see how they're doing for their age rather than being graded against a 25-year-old table.
   - Make the **Metric Deep Dive drawer** coaching takeaways age-aware (Masters recovery/load context) and use **sex-specific Banister TRIMP** (`1.92` male / `1.67` female) for HR-only rides without a power meter.

## Next Up: Phase 4 Deliverables
1. **Profile Settings & History (`/profile`)**
   - Full CRUD on historical profile snapshots (`GET/POST /api/profile`) — FTP, weight (metric/imperial input), Max HR, Resting HR, LTHR, Age/Birth Year, Sex, and editable Coggan Power / Friel HR zones.
   - **Implied eFTP & Observed HR Card** computed from real rides with one-click **"Apply & Recalculate All Rides"**.
   - **Masters Age-Graded Power Profile** card showing 5s / 1m / 5m / 20m / FTP W/kg vs. age- & sex-adjusted benchmarks.
2. **Full Workout Detail (`/workouts/:id`)**
   - **MapLibre GL JS** interactive route map (for GPS rides) synchronized with the 1Hz ECharts telemetry cursor.
   - **Brush-to-Inspect** segment selector on the 1Hz chart calling `POST /api/workouts/:id/segment` to show live stats (Avg/NP power, HR, cadence, speed, elevation, draft %, W/kg) for any dragged slice.
   - **Editable Workout Journal** — inline edit for ride title, `workoutType` (with manual override), RPE (1–10), and notes (`PATCH /api/workouts/:id`).
3. **Global Ride Explorer World Map (`/map`)**
   - Interactive MapLibre world map displaying all GPS rides (`GET /api/map/rides`) with clickable route popups linking to `/workouts/:id`.
4. **Period Comparison Lab (`/compare`)**
   - Side-by-side comparison of any two date ranges (`GET /api/analytics/compare`) with delta KPIs, overlaid MMP curves, and zone distribution comparison.
5. **Wire Header Navigation**
   - Activate the `World Map`, `Compare Lab`, and `Profile` links in `apps/web/src/components/Layout.tsx`.
   - Run `npm run build && npm test`, verify live UI, update `PROGRESS.md`, and commit Phase 4.
