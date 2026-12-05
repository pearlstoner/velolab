import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { WorkoutStreams } from '@velolab/shared';
import type { ThemeMode } from '../context/AppContext';

export type MapStyleId = 'osm' | 'cyclosm' | 'topo' | 'liberty';

export const MAP_STYLE_OPTIONS: ReadonlyArray<{ id: MapStyleId; label: string }> = [
  { id: 'osm', label: 'OpenStreetMap' },
  { id: 'cyclosm', label: 'CyclOSM' },
  { id: 'topo', label: 'OpenTopo' },
  { id: 'liberty', label: 'Modern Vector' },
];

export function getTileUrls(styleId: MapStyleId): {
  tiles: string[];
  attribution: string;
} {
  switch (styleId) {
    case 'cyclosm':
      return {
        tiles: [
          'https://a.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png',
          'https://b.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png',
          'https://c.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png',
        ],
        attribution: '&copy; OpenStreetMap contributors, CyclOSM',
      };
    case 'topo':
      return {
        tiles: [
          'https://a.tile.opentopomap.org/{z}/{x}/{y}.png',
          'https://b.tile-opentopomap.org/{z}/{x}/{y}.png',
          'https://c.tile-opentopomap.org/{z}/{x}/{y}.png',
        ],
        attribution: '&copy; OpenStreetMap contributors, OpenTopoMap',
      };
    case 'osm':
    case 'liberty':
    default:
      return {
        tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
        attribution: '&copy; OpenStreetMap contributors',
      };
  }
}

export function buildMapStyle(
  styleId: MapStyleId = 'osm',
  dimBasemap = true
): string | maplibregl.StyleSpecification {
  if (styleId === 'liberty') {
    return 'https://tiles.openfreemap.org/styles/liberty';
  }
  const { tiles, attribution } = getTileUrls(styleId);
  return {
    version: 8,
    sources: {
      basemap: {
        type: 'raster',
        tiles,
        tileSize: 256,
        attribution,
      },
    },
    layers: [
      {
        id: 'basemap-layer',
        type: 'raster',
        source: 'basemap',
        minzoom: 0,
        maxzoom: 19,
        paint: {
          'raster-opacity': dimBasemap ? 0.82 : 1,
          'raster-saturation': dimBasemap ? -0.35 : 0,
        },
      },
    ],
  };
}

export function isWebGlAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      canvas.getContext('webgl2') ||
        canvas.getContext('webgl') ||
        canvas.getContext('experimental-webgl')
    );
  } catch {
    return false;
  }
}

/** Downsamples a coordinate array to at most maxPts while preserving endpoints */
export function simplifyCoords(
  coords: [number, number][],
  maxPts = 500
): [number, number][] {
  if (coords.length <= maxPts) return coords;
  const out: [number, number][] = [];
  const step = (coords.length - 1) / (maxPts - 1);
  for (let i = 0; i < maxPts; i++) {
    out.push(coords[Math.min(coords.length - 1, Math.round(i * step))]);
  }
  return out;
}

/** Web Mercator projection helpers for zero-WebGL slippy tile fallback */
function lngToWorldX(lng: number, zoom: number): number {
  return ((lng + 180) / 360) * 256 * 2 ** zoom;
}

function latToWorldY(lat: number, zoom: number): number {
  const rad = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 256 * 2 ** zoom;
}

export interface FallbackRouteLayer {
  id: string | number;
  coords: [number, number][]; // [lng, lat]
  color: string;
  width?: number;
  selected?: boolean;
  onClick?: () => void;
}

/**
 * Pure HTML/SVG + standard <img> OSM tile renderer (zero WebGL required).
 * Automatically used if WebGL is unavailable in the browser.
 */
export const SlippyTileFallbackMap: React.FC<{
  routes: FallbackRouteLayer[];
  highlightCoords?: [number, number][];
  cursorCoord?: [number, number] | null;
  styleId: MapStyleId;
  theme: ThemeMode;
  className?: string;
}> = ({ routes, highlightCoords = [], cursorCoord = null, styleId, className = '' }) => {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ w: 800, h: 360 });

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const update = () => {
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        setSize({ w: el.clientWidth, h: el.clientHeight });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const allPts = useMemo(() => {
    const pts: [number, number][] = [];
    for (const r of routes) {
      for (const c of r.coords) pts.push(c);
    }
    return pts;
  }, [routes]);

  const view = useMemo(() => {
    if (allPts.length === 0) {
      return { zoom: 2, cx: lngToWorldX(0, 2), cy: latToWorldY(25, 2) };
    }
    let minLng = Infinity;
    let maxLng = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;
    for (const [lng, lat] of allPts) {
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }

    const padW = Math.max(80, size.w - 72);
    const padH = Math.max(80, size.h - 72);
    let bestZoom = 14;
    for (let z = 15; z >= 1; z--) {
      const spanX = Math.abs(lngToWorldX(maxLng, z) - lngToWorldX(minLng, z));
      const spanY = Math.abs(latToWorldY(minLat, z) - latToWorldY(maxLat, z));
      if (spanX <= padW && spanY <= padH) {
        bestZoom = z;
        break;
      }
    }
    const cx = (lngToWorldX(minLng, bestZoom) + lngToWorldX(maxLng, bestZoom)) / 2;
    const cy = (latToWorldY(minLat, bestZoom) + latToWorldY(maxLat, bestZoom)) / 2;
    return { zoom: bestZoom, cx, cy };
  }, [allPts, size]);

  const toScreen = (lng: number, lat: number): [number, number] => [
    lngToWorldX(lng, view.zoom) - view.cx + size.w / 2,
    latToWorldY(lat, view.zoom) - view.cy + size.h / 2,
  ];

  const tileTemplate = getTileUrls(styleId).tiles[0];
  const tiles = useMemo(() => {
    const nTiles = 2 ** view.zoom;
    const minX = Math.floor((view.cx - size.w / 2) / 256);
    const maxX = Math.floor((view.cx + size.w / 2) / 256);
    const minY = Math.max(0, Math.floor((view.cy - size.h / 2) / 256));
    const maxY = Math.min(nTiles - 1, Math.floor((view.cy + size.h / 2) / 256));

    const out: Array<{ key: string; url: string; left: number; top: number }> = [];
    for (let tx = minX; tx <= maxX; tx++) {
      const wrappedX = ((tx % nTiles) + nTiles) % nTiles;
      for (let ty = minY; ty <= maxY; ty++) {
        out.push({
          key: `${view.zoom}-${tx}-${ty}`,
          url: tileTemplate
            .replace('{z}', String(view.zoom))
            .replace('{x}', String(wrappedX))
            .replace('{y}', String(ty)),
          left: tx * 256 - view.cx + size.w / 2,
          top: ty * 256 - view.cy + size.h / 2,
        });
      }
    }
    return out;
  }, [view, size, tileTemplate]);

  const buildPath = (coords: [number, number][]) =>
    coords
      .map(([lng, lat], i) => {
        const [x, y] = toScreen(lng, lat);
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

  const cursorPt = cursorCoord ? toScreen(cursorCoord[0], cursorCoord[1]) : null;

  return (
    <div
      ref={boxRef}
      className={`relative overflow-hidden bg-slate-900 select-none ${className}`}
    >
      <div
        className="pointer-events-none absolute inset-0"
        style={{ opacity: 0.82, filter: 'saturate(0.65)' }}
      >
        {tiles.map((t) => (
          <img
            key={t.key}
            src={t.url}
            alt=""
            width={256}
            height={256}
            draggable={false}
            style={{
              position: 'absolute',
              left: Math.round(t.left),
              top: Math.round(t.top),
              width: 256,
              height: 256,
            }}
          />
        ))}
      </div>

      <svg className="absolute inset-0 h-full w-full" width={size.w} height={size.h}>
        {routes.map((r) => {
          if (r.coords.length < 2) return null;
          const d = buildPath(r.coords);
          const start = toScreen(r.coords[0][0], r.coords[0][1]);
          const end = toScreen(
            r.coords[r.coords.length - 1][0],
            r.coords[r.coords.length - 1][1]
          );
          return (
            <g
              key={r.id}
              onClick={r.onClick}
              style={{ cursor: r.onClick ? 'pointer' : 'default' }}
            >
              <path
                d={d}
                fill="none"
                stroke="#0f172a"
                strokeWidth={(r.width ?? 5) + 5}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeOpacity={0.55}
              />
              <path
                d={d}
                fill="none"
                stroke="#ffffff"
                strokeWidth={(r.width ?? 5) + 2.5}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeOpacity={0.95}
              />
              <path
                d={d}
                fill="none"
                stroke={r.color}
                strokeWidth={r.selected ? 6.5 : (r.width ?? 5)}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx={start[0]} cy={start[1]} r={7} fill="#10b981" stroke="#fff" strokeWidth={2.5} />
              <circle cx={end[0]} cy={end[1]} r={7} fill="#ef4444" stroke="#fff" strokeWidth={2.5} />
            </g>
          );
        })}

        {highlightCoords.length >= 2 && (
          <path
            d={buildPath(highlightCoords)}
            fill="none"
            stroke="#22d3ee"
            strokeWidth={6}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {cursorPt && (
          <g>
            <circle cx={cursorPt[0]} cy={cursorPt[1]} r={12} fill="#e11d48" fillOpacity={0.3} />
            <circle
              cx={cursorPt[0]}
              cy={cursorPt[1]}
              r={6}
              fill="#ffffff"
              stroke="#e11d48"
              strokeWidth={3}
            />
          </g>
        )}
      </svg>

      <div className="pointer-events-none absolute bottom-1.5 right-2 rounded bg-slate-950/75 px-1.5 py-0.5 text-[10px] text-slate-300">
        2D Tile Mode · &copy; OpenStreetMap
      </div>
    </div>
  );
};

interface WorkoutRouteMapProps {
  streams: WorkoutStreams;
  theme: ThemeMode;
  cursorIndex: number | null;
  highlightRange: [number, number] | null;
  className?: string;
}

export const WorkoutRouteMap: React.FC<WorkoutRouteMapProps> = ({
  streams,
  theme,
  cursorIndex,
  highlightRange,
  className = 'h-[320px] w-full',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);

  const [styleId, setStyleId] = useState<MapStyleId>('osm');
  const [useFallback, setUseFallback] = useState(() => !isWebGlAvailable());
  const [tileWarning, setTileWarning] = useState<string | null>(null);
  const [viewportTick, setViewportTick] = useState(0);

  const routeCoords = useMemo(() => {
    const coords: [number, number][] = [];
    for (let i = 0; i < streams.lat.length; i++) {
      const lat = streams.lat[i];
      const lng = streams.lng[i];
      if (
        lat != null &&
        lng != null &&
        Number.isFinite(lat) &&
        Number.isFinite(lng) &&
        !(Math.abs(lat) < 1e-6 && Math.abs(lng) < 1e-6)
      ) {
        coords.push([lng, lat]);
      }
    }
    return coords;
  }, [streams]);

  const drawnRouteCoords = useMemo(() => simplifyCoords(routeCoords, 600), [routeCoords]);

  const highlightCoords = useMemo(() => {
    if (!highlightRange) return [];
    const [startIdx, endIdx] = highlightRange;
    const lo = Math.max(0, Math.min(startIdx, endIdx));
    const hi = Math.min(streams.lat.length - 1, Math.max(startIdx, endIdx));
    const coords: [number, number][] = [];
    for (let i = lo; i <= hi; i++) {
      const lat = streams.lat[i];
      const lng = streams.lng[i];
      if (lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng)) {
        coords.push([lng, lat]);
      }
    }
    return simplifyCoords(coords, 300);
  }, [streams, highlightRange]);

  const cursorCoord = useMemo<[number, number] | null>(() => {
    if (cursorIndex == null || cursorIndex < 0 || cursorIndex >= streams.lat.length) return null;
    const lat = streams.lat[cursorIndex];
    const lng = streams.lng[cursorIndex];
    if (lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng)) {
      return [lng, lat];
    }
    return null;
  }, [streams, cursorIndex]);

  useEffect(() => {
    if (useFallback) return;
    const container = containerRef.current;
    if (!container || routeCoords.length < 2) return;

    setTileWarning(null);
    let map: maplibregl.Map;
    try {
      const bounds = new maplibregl.LngLatBounds(routeCoords[0], routeCoords[0]);
      for (const c of routeCoords) bounds.extend(c);

      map = new maplibregl.Map({
        container,
        style: buildMapStyle(styleId),
        bounds,
        fitBoundsOptions: { padding: 40, maxZoom: 15 },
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
      } else if (msg) {
        setTileWarning('Some map tiles failed to load — try another basemap style.');
      }
    });

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [routeCoords, styleId, useFallback]);

  const projectPath = useCallback((map: maplibregl.Map, coords: [number, number][]) => {
    if (coords.length < 2) return '';
    return coords
      .map((c, i) => {
        const pt = map.project(c);
        return `${i === 0 ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
      })
      .join(' ');
  }, []);

  // Projected SVG geometry synced to MapLibre's live camera (zero worker / style.load race!)
  const overlay = useMemo(() => {
    void viewportTick;
    const map = mapRef.current;
    if (!map || drawnRouteCoords.length < 2) return null;
    const routePath = projectPath(map, drawnRouteCoords);
    const segmentPath = highlightCoords.length >= 2 ? projectPath(map, highlightCoords) : '';
    const startPt = map.project(drawnRouteCoords[0]);
    const endPt = map.project(drawnRouteCoords[drawnRouteCoords.length - 1]);
    const cursorPt = cursorCoord ? map.project(cursorCoord) : null;
    return { routePath, segmentPath, startPt, endPt, cursorPt };
  }, [viewportTick, drawnRouteCoords, highlightCoords, cursorCoord, projectPath]);

  if (routeCoords.length < 2) return null;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[11px] dark:border-slate-800 dark:bg-slate-950">
          {MAP_STYLE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setStyleId(opt.id)}
              className={`rounded-md px-2 py-0.5 font-semibold transition ${
                styleId === opt.id
                  ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        {tileWarning && (
          <span className="text-[11px] font-medium text-amber-500">{tileWarning}</span>
        )}
      </div>

      {useFallback ? (
        <SlippyTileFallbackMap
          routes={[{ id: 'main', coords: drawnRouteCoords, color: '#e11d48', width: 5 }]}
          highlightCoords={highlightCoords}
          cursorCoord={cursorCoord}
          styleId={styleId}
          theme={theme}
          className={`rounded-xl border border-slate-200/80 dark:border-slate-800 ${className}`}
        />
      ) : (
        <div
          className={`relative overflow-hidden rounded-xl border border-slate-200/80 dark:border-slate-800 ${className}`}
        >
          <div ref={containerRef} className="h-full w-full" />

          {/* Always-visible, GPU-synced SVG route overlay */}
          {overlay && (
            <svg className="pointer-events-none absolute inset-0 z-10 h-full w-full">
              <path
                d={overlay.routePath}
                fill="none"
                stroke="#0f172a"
                strokeWidth={10}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeOpacity={0.5}
              />
              <path
                d={overlay.routePath}
                fill="none"
                stroke="#ffffff"
                strokeWidth={7.5}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeOpacity={0.95}
              />
              <path
                d={overlay.routePath}
                fill="none"
                stroke="#e11d48"
                strokeWidth={4.8}
                strokeLinecap="round"
                strokeLinejoin="round"
              />

              {overlay.segmentPath && (
                <path
                  d={overlay.segmentPath}
                  fill="none"
                  stroke="#22d3ee"
                  strokeWidth={6}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              <circle
                cx={overlay.startPt.x}
                cy={overlay.startPt.y}
                r={7.5}
                fill="#10b981"
                stroke="#ffffff"
                strokeWidth={2.5}
              />
              <circle
                cx={overlay.endPt.x}
                cy={overlay.endPt.y}
                r={7.5}
                fill="#ef4444"
                stroke="#ffffff"
                strokeWidth={2.5}
              />

              {overlay.cursorPt && (
                <g>
                  <circle
                    cx={overlay.cursorPt.x}
                    cy={overlay.cursorPt.y}
                    r={12}
                    fill="#e11d48"
                    fillOpacity={0.3}
                  />
                  <circle
                    cx={overlay.cursorPt.x}
                    cy={overlay.cursorPt.y}
                    r={6}
                    fill="#ffffff"
                    stroke="#e11d48"
                    strokeWidth={3}
                  />
                </g>
              )}
            </svg>
          )}
        </div>
      )}
    </div>
  );
};
