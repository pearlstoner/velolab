# VeloLab — Project Progress & Session Handoff

## Current Status
- **Completed & Committed:**
  - `3973bd9` — **Phase 1:** Foundation, shared types/units/zones/explainers, SQLite WAL DB & 1Hz stream codec, `@garmin/fitsdk` Biketerra parser, analytics engine, 60-day demo season seeder (16/16 tests passing)
  - `d8bd9d0` — **Phase 2:** Fastify REST API (`apps/server/src/server.ts`, `src/main.ts`), multipart single/bulk `.fit` upload with duplicate & cropped-subset detection, workout CRUD & segment brush inspector, PMC/overview/compare/map endpoints, profile history + recalculation, and HTTP integration tests (18/18 tests passing)
  - **Phase 3 (Complete):** Frontend Shell (`apps/web`), Interactive Dashboard, Metric Deep-Dive Explainer Drawer, Single/Bulk Drag-and-Drop `.fit` Importer, and 1Hz Workout Telemetry Preview — built, tested (18/18 tests passing), and verified live at `http://127.0.0.1:5173`.
- **Repo Path:** `/var/mnt/projects/velolab`
- **npm Cache:** `/var/mnt/projects/.npm-cache` (configured globally via `npm config set cache` to keep the small main disk clear)
- **Runtime:** Node.js v26.14.0 (Arch distrobox), `node:sqlite`, TypeScript end-to-end.

## Phase 3 Completed Deliverables
- `package.json` — `concurrently` + `npm run dev` (starts API `:3001` + Web `:5173`)
- `apps/web/src/api.ts` — full typed API client
- `apps/web/src/context/AppContext.tsx` — persistent Metric/Imperial, Dark/Light, Custom Date Range presets/picker, Explainer Drawer state, and Import Modal state
- `apps/web/src/components/EChart.tsx` — responsive Apache ECharts wrapper
- `apps/web/src/components/MetricExplainerDrawer.tsx` — layered Deep Dive drawer with live formula populated with ride/period numbers, benchmark scale, and coaching takeaway
- `apps/web/src/components/MetricCard.tsx` — clickable explainable KPI card with hover tooltip
- `apps/web/src/components/ImportModal.tsx` — single/bulk drag-and-drop `.fit` uploader with duplicate, cropped-subset, and Biketerra developer-field reporting
- `apps/web/src/components/Layout.tsx` — responsive header with nav, custom date range presets/picker, Metric/Imperial toggle, Dark/Light toggle, Import button, and global `.fit` drop overlay
- `apps/web/src/pages/DashboardPage.tsx` — Demo Season onboarding & reset, eFTP breakthrough alert, 6 explainable KPIs, PMC Chart, MMP Power Curve (W & W/kg), Weekly Zones & EF trend, and searchable/filterable Workout Feed
- `apps/web/src/pages/WorkoutPreviewPage.tsx` — 1Hz ECharts power/HR/elevation/draft/cadence telemetry chart, ride KPIs, Coggan Power Zone Distribution, Ride MMP vs. All-Time Best, and Laps table
- `apps/web/src/App.tsx` & `apps/web/src/main.tsx`

## Next Up: Phase 4
1. **Full Workout Detail** — MapLibre GL JS route map synchronized with 1Hz telemetry cursor, Brush-to-Inspect segment analytics (`POST /api/workouts/:id/segment`), editable Workout Journal (title, type, RPE, notes).
2. **Global Ride Explorer World Map** — Interactive world map of all GPS rides (`GET /api/map/rides`).
3. **Period Comparison Lab** — Side-by-side training block comparison (`GET /api/analytics/compare`).
4. **Profile Settings & History** — Historical FTP/weight/LTHR/zone snapshots (`GET/POST /api/profile`) with one-click recalculation.
