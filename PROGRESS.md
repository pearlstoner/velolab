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

## Completed Features (All Built, Tested 25/25 Passing, Committed & Pushed)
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

## Next Suggested Ideas (For Fresh Session)
1. **1-Click "Use 30-day Overnight RHR"** helper in Profile Settings (computes 30-day mean overnight RHR from synced `daily_wellness` so the rider can opt in to standardize `restingHr` around ~49 bpm if desired).
2. **Optional Auto-Sync Background Timer** for Intervals.icu wellness (e.g., every 4 hours on the server so Sleep & HRV stay fresh without clicking Sync).
3. **Code-Splitting** (`React.lazy` / Vite `manualChunks`) to trim initial bundle size for MapLibre + ECharts.
4. **Route-Level PR Leaderboards** across repeated Biketerra courses.
