# VeloLab — Project Progress & Session Handoff

## Current Status
- **Completed:** Phase 1 — Foundation & Analytics Core
- **Next Up:** Phase 2 — Backend API (Fastify REST server, single/bulk `.fit` upload & deduplication, profile history + eFTP inbox, PMC & period comparison routes, and API tests)
- **Repo Path:** `/home/rpearlstone/.gemini/antigravity/scratch/velolab`
- **Runtime:** Node.js v26.14.0 (Arch distrobox) using built-in `node:sqlite` (`DatabaseSync`), TypeScript end-to-end, `@garmin/fitsdk`, Vitest.

## Architecture Decisions Locked In
1. **Custom Timeframes:** Presets (7d, 30d, 90d, YTD, 1Y, All) + custom calendar picker + side-by-side period comparison.
2. **Local-first SQLite Storage:** `data/velolab.db` (ignored by git) with packed deflated typed-array BLOBs (`workout_streams`, 1 row per ride) for instant 1Hz reads.
3. **Dated Profile History:** `profile_snapshots` table resolves historical FTP, weight, Max HR, Resting HR, LTHR, and zones by ride date + auto-suggests eFTP breakthroughs.
4. **Biketerra Extras:** Virtual GPS route maps colored by power/grade/speed/draft + Global Ride Explorer map + Draft % & pacing/variability analysis (`power2`, L/R balance, CORE temp auto-detected when present).
5. **Workout Journal:** Editable title, workout type tags, RPE (1–10), freeform notes, and automatic PR badges.
6. **Layered Metric Explainers:** Hover tooltip + click-to-open Deep Dive drawer populated with each ride's live numbers, benchmark scale, and coaching takeaway.
7. **Theme & Units:** Dark/Light toggle (default dark telemetry cockpit) + instant Metric ↔ Imperial toggle.
8. **Demo Season:** One-click 60-day Biketerra virtual season seeder (26 rides across 6 real-world routes) with clean reset.

## Completed in Phase 1
- `packages/shared/`:
  - `src/types.ts` — Canonical domain & API contracts
  - `src/units.ts` — SI ↔ Imperial converters and formatters
  - `src/zones.ts` — Coggan 7-zone Power & Friel 5-zone HR models
  - `src/explainers.ts` — Layered explainer registry for 18 metrics with dynamic live formulas
  - `src/shared.test.ts` — 5 unit tests passing
- `apps/server/`:
  - `src/db/streams.ts` — Deflated typed-array BLOB codec (`Float64` GPS precision, null-safe)
  - `src/db/database.ts` — SQLite WAL schema, migrations, profile history, workout/stream/lap CRUD, overlap detection
  - `src/analytics/mmp.ts` — 1Hz resampler, $O(N)$ prefix-sum Power Duration Curve, eFTP, curve merging
  - `src/analytics/metrics.ts` — NP, IF, TSS, hrTSS fallback, VI, work kJ, W/kg, EF, Aerobic Decoupling (Pa:Hr), Draft % vs solo stats, elevation hysteresis, segment brush inspector
  - `src/analytics/pmc.ts` — Daily CTL (42d), ATL (7d), TSB + Form Zones, Personal Records, Period Summary & Comparison
  - `src/fit/parser.ts` — Official `@garmin/fitsdk` parser with Biketerra developer field detection (`draft_percent`, `power2`, L/R balance, CORE temp)
  - `src/demo/generator.ts` — Deterministic 60-day Biketerra virtual season generator (Alpe d'Huez, Sa Calobra, Stelvio, Box Hill, Marin Headlands, Mont Ventoux)
  - `src/__tests__/` — 11 unit & integration tests passing (including binary FIT encode→decode round-trip)

## Upcoming Phases
- **Phase 2:** Fastify API server (`apps/server/src/server.ts`, routes for `/api/workouts`, `/api/import`, `/api/analytics/pmc`, `/api/analytics/compare`, `/api/analytics/map`, `/api/profile`, `/api/demo`, recalculation endpoint, and HTTP integration tests).
- **Phase 3:** Frontend React 19 + Vite + Tailwind + ECharts shell, global Unit/Theme/DateRange controls, Layered Metric Deep Dive Drawer, Dashboard (PMC, MMP, Zones, Feed), Drag-and-drop bulk `.fit` importer.
- **Phase 4:** Workout Detail (synced MapLibre route map + 1Hz brushable telemetry chart + Draft/Pacing analysis + Journal), Global Ride Explorer World Map, Period Comparison Lab, Profile Settings, and full browser verification.

## Quick Commands
```bash
npm run build
npm test
```
