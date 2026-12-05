import React, { useEffect, useMemo, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { WorkoutStreams } from '@velolab/shared';
import type { ThemeMode } from '../context/AppContext';

interface WorkoutRouteMapProps {
  streams: WorkoutStreams;
  theme: ThemeMode;
  cursorIndex: number | null;
  highlightRange: [number, number] | null;
  className?: string;
}

export function buildRasterStyle(theme: ThemeMode): maplibregl.StyleSpecification {
  const tiles =
    theme === 'dark'
      ? [
          'https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png',
          'https://b.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png',
          'https://c.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png',
        ]
      : [
          'https://a.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png',
          'https://b.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png',
          'https://c.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png',
        ];

  return {
    version: 8,
    sources: {
      basemap: {
        type: 'raster',
        tiles,
        tileSize: 256,
        attribution: '&copy; OpenStreetMap contributors &copy; CARTO',
      },
    },
    layers: [
      {
        id: 'basemap-layer',
        type: 'raster',
        source: 'basemap',
        minzoom: 0,
        maxzoom: 19,
      },
    ],
  };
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
  const loadedRef = useRef(false);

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
    return coords;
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
    const container = containerRef.current;
    if (!container || routeCoords.length < 2) return;

    loadedRef.current = false;
    const map = new maplibregl.Map({
      container,
      style: buildRasterStyle(theme),
      center: routeCoords[0],
      zoom: 12,
      attributionControl: { compact: true },
    });
    mapRef.current = map;

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

    map.on('load', () => {
      loadedRef.current = true;

      map.addSource('route', {
        type: 'geojson',
        data: {
          type: 'Feature',
          properties: {},
          geometry: { type: 'LineString', coordinates: routeCoords },
        },
      });

      map.addLayer({
        id: 'route-casing',
        type: 'line',
        source: 'route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': theme === 'dark' ? '#0f172a' : '#ffffff',
          'line-width': 6,
          'line-opacity': 0.75,
        },
      });

      map.addLayer({
        id: 'route-line',
        type: 'line',
        source: 'route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#f97316',
          'line-width': 3.5,
        },
      });

      map.addSource('segment', {
        type: 'geojson',
        data: {
          type: 'Feature',
          properties: {},
          geometry: { type: 'LineString', coordinates: [] },
        },
      });

      map.addLayer({
        id: 'segment-line',
        type: 'line',
        source: 'segment',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#22d3ee',
          'line-width': 5.5,
        },
      });

      map.addSource('endpoints', {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: { kind: 'start' },
              geometry: { type: 'Point', coordinates: routeCoords[0] },
            },
            {
              type: 'Feature',
              properties: { kind: 'finish' },
              geometry: { type: 'Point', coordinates: routeCoords[routeCoords.length - 1] },
            },
          ],
        },
      });

      map.addLayer({
        id: 'endpoints-layer',
        type: 'circle',
        source: 'endpoints',
        paint: {
          'circle-radius': 5.5,
          'circle-color': ['match', ['get', 'kind'], 'start', '#10b981', '#ef4444'],
          'circle-stroke-width': 2,
          'circle-stroke-color': '#ffffff',
        },
      });

      map.addSource('cursor', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });

      map.addLayer({
        id: 'cursor-halo',
        type: 'circle',
        source: 'cursor',
        paint: {
          'circle-radius': 11,
          'circle-color': '#f97316',
          'circle-opacity': 0.3,
        },
      });

      map.addLayer({
        id: 'cursor-dot',
        type: 'circle',
        source: 'cursor',
        paint: {
          'circle-radius': 5.5,
          'circle-color': '#ffffff',
          'circle-stroke-width': 3,
          'circle-stroke-color': '#f97316',
        },
      });

      const bounds = new maplibregl.LngLatBounds(routeCoords[0], routeCoords[0]);
      for (const c of routeCoords) bounds.extend(c);
      map.fitBounds(bounds, { padding: 36, duration: 0, maxZoom: 15 });
    });

    return () => {
      loadedRef.current = false;
      map.remove();
      mapRef.current = null;
    };
  }, [routeCoords, theme]);

  // Update highlighted brushed segment
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    const src = map.getSource('segment') as maplibregl.GeoJSONSource | undefined;
    if (!src) return;
    src.setData({
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: highlightCoords },
    });
  }, [highlightCoords]);

  // Update live telemetry hover cursor
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    const src = map.getSource('cursor') as maplibregl.GeoJSONSource | undefined;
    if (!src) return;
    src.setData({
      type: 'FeatureCollection',
      features: cursorCoord
        ? [
            {
              type: 'Feature',
              properties: {},
              geometry: { type: 'Point', coordinates: cursorCoord },
            },
          ]
        : [],
    });
  }, [cursorCoord]);

  if (routeCoords.length < 2) return null;

  return (
    <div
      ref={containerRef}
      className={`overflow-hidden rounded-xl border border-slate-200/80 dark:border-slate-800 ${className}`}
    />
  );
};
