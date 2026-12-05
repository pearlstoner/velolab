import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  AlertTriangle,
  ChevronRight,
  Clock,
  Globe,
  Loader2,
  MapPin,
  Maximize2,
  Mountain,
  Search,
  Zap,
} from 'lucide-react';
import {
  WORKOUT_TYPES,
  formatDistance,
  formatDuration,
  formatElevation,
  formatWatts,
  type MapRideSummary,
  type WorkoutType,
} from '@velolab/shared';
import { api } from '../api';
import {
  MAP_STYLE_OPTIONS,
  SlippyTileFallbackMap,
  buildMapStyle,
  isWebGlAvailable,
  type MapStyleId,
} from '../components/WorkoutRouteMap';
import { useApp } from '../context/AppContext';

const WORKOUT_TYPE_LABELS: Record<WorkoutType, string> = {
  endurance: 'Endurance',
  tempo: 'Tempo',
  sweet_spot: 'Sweet Spot',
  threshold: 'Threshold',
  vo2max: 'VO2 Max',
  race: 'Race',
  recovery: 'Recovery',
  climbing: 'Climbing',
  strength: 'Strength',
  hike: 'Hike',
  other: 'Other',
};

const WORKOUT_TYPE_COLORS: Record<WorkoutType, string> = {
  endurance: '#2563eb',
  tempo: '#059669',
  sweet_spot: '#d97706',
  threshold: '#ea580c',
  vo2max: '#e11d48',
  race: '#dc2626',
  recovery: '#475569',
  climbing: '#9333ea',
  strength: '#ec4899',
  hike: '#16a34a',
  other: '#e11d48',
};

function formatShortDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export const WorldMapPage: React.FC = () => {
  const { units, theme, dataVersion } = useApp();

  const [routes, setRoutes] = useState<MapRideSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<WorkoutType | ''>('');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [styleId, setStyleId] = useState<MapStyleId>('osm');
  const [useFallback, setUseFallback] = useState(() => !isWebGlAvailable());
  const [viewportTick, setViewportTick] = useState(0);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .getMapRides()
      .then((res) => {
        if (cancelled) return;
        setRoutes(res.routes);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Failed to load GPS rides');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [dataVersion]);

  const filteredRoutes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return routes.filter((r) => {
      if (typeFilter && r.workoutType !== typeFilter) return false;
      if (q) {
        const hay = `${r.title} ${r.routeName ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return r.coordinates.length >= 2 || (r.startLat != null && r.startLng != null);
    });
  }, [routes, search, typeFilter]);

  const selectedRoute = useMemo(
    () => filteredRoutes.find((r) => r.workoutId === selectedId) ?? null,
    [filteredRoutes, selectedId]
  );

  const fitAllBounds = (list: MapRideSummary[] = filteredRoutes) => {
    const map = mapRef.current;
    if (!map || list.length === 0) return;
    const bounds = new maplibregl.LngLatBounds();
    let count = 0;
    for (const r of list) {
      if (r.coordinates.length > 0) {
        for (const c of r.coordinates) {
          bounds.extend(c);
          count++;
        }
      } else if (r.startLng != null && r.startLat != null) {
        bounds.extend([r.startLng, r.startLat]);
        count++;
      }
    }
    if (count > 0) {
      map.fitBounds(bounds, { padding: 56, duration: 500, maxZoom: 13 });
    }
  };

  const focusRoute = (r: MapRideSummary) => {
    setSelectedId(r.workoutId);
    const map = mapRef.current;
    if (!map) return;
    if (r.coordinates.length >= 2) {
      const b = new maplibregl.LngLatBounds(r.coordinates[0], r.coordinates[0]);
      for (const c of r.coordinates) b.extend(c);
      map.fitBounds(b, { padding: 60, duration: 600, maxZoom: 14 });
    } else if (r.startLng != null && r.startLat != null) {
      map.flyTo({ center: [r.startLng, r.startLat], zoom: 12, duration: 600 });
    }
  };

  // Initialize MapLibre instance
  useEffect(() => {
    if (useFallback) return;
    const el = containerRef.current;
    if (!el) return;

    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: el,
        style: buildMapStyle(styleId),
        center: [-90, 32],
        zoom: 4,
        attributionControl: { compact: true },
      });
    } catch {
      setUseFallback(true);
      return;
    }
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

    const bump = () => setViewportTick((t) => t + 1);
    map.on('move', bump);
    map.on('zoom', bump);
    map.on('resize', bump);
    map.on('load', bump);
    bump();

    map.on('error', (e) => {
      const msg = e?.error?.message ?? '';
      if (/webgl/i.test(msg)) {
        setUseFallback(true);
      }
    });

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [styleId, useFallback]);

  // Fit bounds once routes load
  useEffect(() => {
    if (!useFallback && filteredRoutes.length > 0 && selectedId === null) {
      fitAllBounds(filteredRoutes);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routes.length, styleId, useFallback]);

  // Projected SVG overlay for all routes & start pins
  const projectedRoutes = useMemo(() => {
    void viewportTick;
    const map = mapRef.current;
    if (!map) return [];
    return filteredRoutes.map((r) => {
      const path =
        r.coordinates.length >= 2
          ? r.coordinates
              .map((c, i) => {
                const pt = map.project(c);
                return `${i === 0 ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
              })
              .join(' ')
          : '';
      const startCoord: [number, number] | null =
        r.coordinates.length > 0
          ? r.coordinates[0]
          : r.startLng != null && r.startLat != null
            ? [r.startLng, r.startLat]
            : null;
      const startPt = startCoord ? map.project(startCoord) : null;
      return {
        route: r,
        color: WORKOUT_TYPE_COLORS[r.workoutType] ?? '#e11d48',
        selected: r.workoutId === selectedId,
        path,
        startPt,
      };
    });
  }, [viewportTick, filteredRoutes, selectedId]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            <Globe className="h-6 w-6 text-orange-500" />
            Global Ride Explorer
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {filteredRoutes.length} GPS ride{filteredRoutes.length === 1 ? '' : 's'} plotted · Click any pin or ride in the list to zoom in
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 text-xs dark:border-slate-800 dark:bg-slate-950">
            {MAP_STYLE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setStyleId(opt.id)}
                className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                  styleId === opt.id
                    ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              setSelectedId(null);
              fitAllBounds(filteredRoutes);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-orange-500/50 hover:text-orange-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            Fit All Rides
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-600 dark:text-red-300">
          <AlertTriangle className="h-4 w-4" />
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Map Canvas */}
        <div className="relative overflow-hidden rounded-2xl border border-slate-200/80 bg-slate-900 shadow-xs dark:border-slate-800 lg:col-span-8">
          {useFallback ? (
            <SlippyTileFallbackMap
              routes={(selectedRoute ? [selectedRoute] : filteredRoutes)
                .filter((r) => r.coordinates.length >= 2)
                .map((r) => ({
                  id: r.workoutId,
                  coords: r.coordinates,
                  color: WORKOUT_TYPE_COLORS[r.workoutType] ?? '#e11d48',
                  width: selectedRoute ? 5.5 : 4.5,
                  selected: r.workoutId === selectedId,
                  onClick: () => setSelectedId(r.workoutId),
                }))}
              styleId={styleId}
              theme={theme}
              className="h-[560px] w-full"
            />
          ) : (
            <div className="relative h-[560px] w-full">
              <div ref={containerRef} className="h-full w-full" />

              {/* Always-visible synced SVG route & pin overlay */}
              <svg className="pointer-events-none absolute inset-0 z-10 h-full w-full">
                {projectedRoutes.map(({ route, color, selected, path, startPt }) => (
                  <g key={route.workoutId}>
                    {path && (
                      <>
                        <path
                          d={path}
                          fill="none"
                          stroke="#0f172a"
                          strokeWidth={selected ? 11 : 9}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeOpacity={0.5}
                        />
                        <path
                          d={path}
                          fill="none"
                          stroke="#ffffff"
                          strokeWidth={selected ? 8.5 : 7}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeOpacity={0.95}
                        />
                        <path
                          d={path}
                          fill="none"
                          stroke={color}
                          strokeWidth={selected ? 5.5 : 4.5}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="pointer-events-auto cursor-pointer"
                          onClick={() => focusRoute(route)}
                        />
                      </>
                    )}
                    {startPt && (
                      <g
                        className="pointer-events-auto cursor-pointer"
                        onClick={() => focusRoute(route)}
                      >
                        <circle
                          cx={startPt.x}
                          cy={startPt.y}
                          r={selected ? 16 : 13}
                          fill={color}
                          fillOpacity={0.28}
                        />
                        <circle
                          cx={startPt.x}
                          cy={startPt.y}
                          r={selected ? 8.5 : 7}
                          fill={color}
                          stroke="#ffffff"
                          strokeWidth={2.5}
                        />
                      </g>
                    )}
                  </g>
                ))}
              </svg>
            </div>
          )}

          {loading && (
            <div className="absolute inset-0 z-20 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs">
              <Loader2 className="h-8 w-8 animate-spin text-orange-500" />
            </div>
          )}

          {/* Selected Route Overlay Popup Card */}
          {selectedRoute && (
            <div className="absolute bottom-4 left-4 right-4 z-20 max-w-md rounded-2xl border border-slate-200/90 bg-white/95 p-4 shadow-xl backdrop-blur-md dark:border-slate-700 dark:bg-slate-900/95">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span
                    className="inline-block rounded-full px-2 py-0.5 text-[10px] font-bold uppercase"
                    style={{
                      backgroundColor: `${WORKOUT_TYPE_COLORS[selectedRoute.workoutType]}22`,
                      color: WORKOUT_TYPE_COLORS[selectedRoute.workoutType],
                    }}
                  >
                    {WORKOUT_TYPE_LABELS[selectedRoute.workoutType]}
                  </span>
                  <h3 className="mt-1 text-sm font-bold text-slate-900 dark:text-white">
                    {selectedRoute.title}
                  </h3>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {formatShortDate(selectedRoute.startedAt)}
                    {selectedRoute.routeName ? ` · ${selectedRoute.routeName}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  ✕
                </button>
              </div>

              <div className="mt-3 grid grid-cols-4 gap-2 text-xs tabular-nums">
                <div>
                  <div className="text-[10px] uppercase text-slate-500">Distance</div>
                  <div className="font-bold text-slate-900 dark:text-white">
                    {formatDistance(selectedRoute.distanceM, units)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-slate-500">Climb</div>
                  <div className="font-bold text-slate-900 dark:text-white">
                    {formatElevation(selectedRoute.elevationGainM, units)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-slate-500">NP</div>
                  <div className="font-bold text-orange-500">
                    {formatWatts(selectedRoute.normalizedPower)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-slate-500">TSS</div>
                  <div className="font-bold text-slate-900 dark:text-white">
                    {selectedRoute.tss != null ? Math.round(selectedRoute.tss) : '—'}
                  </div>
                </div>
              </div>

              <Link
                to={`/workouts/${selectedRoute.workoutId}`}
                className="mt-3 inline-flex w-full items-center justify-center gap-1 rounded-xl bg-orange-500 px-3 py-2 text-xs font-bold text-white transition hover:bg-orange-600"
              >
                Inspect Full Workout
                <ChevronRight className="h-4 w-4" />
              </Link>
            </div>
          )}
        </div>

        {/* Route List Sidebar */}
        <div className="flex h-[560px] flex-col rounded-2xl border border-slate-200/80 bg-white shadow-xs dark:border-slate-800/90 dark:bg-slate-900/80 lg:col-span-4">
          <div className="space-y-2.5 border-b border-slate-200/80 p-4 dark:border-slate-800">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                placeholder="Search routes or rides…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as WorkoutType | '')}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            >
              <option value="">All Workout Types</option>
              {WORKOUT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {WORKOUT_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </div>

          <div className="flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800/70">
            {filteredRoutes.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                <MapPin className="mx-auto h-6 w-6 text-slate-400" />
                <p className="mt-2 font-medium">No GPS rides match your filter.</p>
                <p className="mt-1 text-[11px]">
                  Import GPS-enabled Biketerra, Garmin, or Wahoo .fit files to see routes here.
                </p>
              </div>
            ) : (
              filteredRoutes.map((r) => {
                const active = r.workoutId === selectedId;
                const color = WORKOUT_TYPE_COLORS[r.workoutType] ?? '#e11d48';
                return (
                  <button
                    key={r.workoutId}
                    type="button"
                    onClick={() => focusRoute(r)}
                    className={`w-full px-4 py-3 text-left transition ${
                      active
                        ? 'bg-orange-500/10'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-bold text-slate-900 dark:text-white">
                        {r.title}
                      </span>
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: color }}
                      />
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                      <span>{formatShortDate(r.startedAt)}</span>
                      <span className="inline-flex items-center gap-0.5">
                        <Clock className="h-3 w-3" />
                        {formatDuration(r.durationSec)}
                      </span>
                      <span>{formatDistance(r.distanceM, units)}</span>
                      <span className="inline-flex items-center gap-0.5">
                        <Mountain className="h-3 w-3" />
                        {formatElevation(r.elevationGainM, units)}
                      </span>
                      {r.normalizedPower != null && (
                        <span className="inline-flex items-center gap-0.5 text-orange-500">
                          <Zap className="h-3 w-3" />
                          {Math.round(r.normalizedPower)} W
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
