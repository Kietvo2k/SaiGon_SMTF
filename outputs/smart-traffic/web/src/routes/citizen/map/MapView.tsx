import { useEffect, useRef, useState } from 'react';
import type { GeoJSONSource, Map as MapLibreMap, Marker } from 'maplibre-gl';
// MapLibre 6 tự suy đường dẫn worker theo import.meta.url; khi Vite build, tệp worker phải được
// phát ra như asset cùng origin và báo lại bằng setWorkerUrl, nếu không worker 404 thành index.html.
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { HEAT_COLORS_32, NO_DATA_COLOR } from '@/lib/heat';
import { lonLatToScene, sceneBboxToLonLatBounds } from '@/shared/map/projection';
import type { RoadGeometryMap } from '@/shared/map/geo';
import { routeEdgeIds, type RoutePlan } from '@/shared/map/routing';
import type { JunctionView, LonLat, SegmentDensity } from '@/shared/map/types';

const NORTH_SCENE_BBOX = [-3007, -3207, 2249, -358] as const;
const NORTH_BOUNDS = sceneBboxToLonLatBounds(NORTH_SCENE_BBOX);
/** Khung hẹp hơn mức này (px) dùng fit kiểu "lấp khung" thay vì "vừa khung". */
const NARROW_FRAME_PX = 640;
const EMPTY_FC = { type: 'FeatureCollection' as const, features: [] };

// Các nút HX nằm sát nhau quanh Hàng Xanh; lệch nhãn từng nút để không đè và bấm được ở mức thu phóng tổng quan.
const MARKER_OFFSET: Record<string, [number, number]> = {
  'HX-01': [-34, -12],
  'HX-02': [0, -18],
  'HX-03': [-34, 36],
  'HX-04': [34, 14],
  'HX-05': [-34, 14],
  'HX-06': [34, -12]
};

const HEAT_COLOR_EXPR = [
  'step',
  ['coalesce', ['feature-state', 'level'], -1],
  NO_DATA_COLOR,
  0,
  HEAT_COLORS_32[0],
  0.2,
  HEAT_COLORS_32[1],
  0.4,
  HEAT_COLORS_32[2],
  0.6,
  HEAT_COLORS_32[3],
  0.8,
  HEAT_COLORS_32[4]
];

/**
 * Đưa camera về khu Bắc. Khung rộng: vừa cả vùng (có lề). Khung hẹp (điện thoại dọc): vùng dữ liệu rộng gấp đôi cao nên
 * fit "vừa khung" chừa dải trống trên dưới; thay vào đó phóng tới khi vùng lấp kín khung và khoá kéo trong vùng, không lộ nền trống.
 */
export function fitNorthBounds(map: MapLibreMap, container: HTMLElement): void {
  const width = container.clientWidth;
  const height = container.clientHeight;
  if (width <= 0 || height <= 0) return;
  if (width >= NARROW_FRAME_PX) {
    map.setMaxBounds(null);
    map.fitBounds(NORTH_BOUNDS, { padding: 16, animate: false });
    return;
  }
  map.setMaxBounds(null);
  const contain = map.cameraForBounds(NORTH_BOUNDS, { padding: 0 });
  if (!contain || contain.zoom === undefined) return;
  map.jumpTo({ center: contain.center, zoom: contain.zoom });
  const sw = map.project(NORTH_BOUNDS[0]);
  const ne = map.project(NORTH_BOUNDS[1]);
  const scale = Math.max(width / Math.abs(ne.x - sw.x), height / Math.abs(sw.y - ne.y));
  map.jumpTo({ center: contain.center, zoom: contain.zoom + Math.log2(Math.max(1, scale)) });
  map.setMaxBounds(NORTH_BOUNDS);
}

export interface MapViewProps {
  baseUrl: string;
  junctions: JunctionView[];
  segments: SegmentDensity[];
  plan: RoutePlan | null;
  roadsByEdge: RoadGeometryMap | null;
  selectedJunctionId: string | null;
  onSelectJunction: (junctionId: string) => void;
  onPickScenePoint: (point: { x: number; z: number }) => void;
  onMapError?: (message: string) => void;
}

function routeFeatureCollection(edgeIds: number[], roadsByEdge: RoadGeometryMap | null) {
  const features = [];
  if (roadsByEdge) {
    for (const edgeId of edgeIds) {
      const coordinates = roadsByEdge.get(edgeId);
      if (!coordinates || coordinates.length < 2) continue;
      features.push({
        type: 'Feature' as const,
        properties: { edge: edgeId },
        geometry: { type: 'LineString' as const, coordinates }
      });
    }
  }
  return { type: 'FeatureCollection' as const, features };
}

export function MapView({
  baseUrl,
  junctions,
  segments,
  plan,
  roadsByEdge,
  selectedJunctionId,
  onSelectJunction,
  onPickScenePoint,
  onMapError
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markerModuleRef = useRef<{ Marker: typeof Marker } | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const appliedHeatRef = useRef<Set<number>>(new Set());
  const onPickRef = useRef(onPickScenePoint);
  const onSelectRef = useRef(onSelectJunction);
  const onErrorRef = useRef(onMapError);
  const [ready, setReady] = useState(false);

  onPickRef.current = onPickScenePoint;
  onSelectRef.current = onSelectJunction;
  onErrorRef.current = onMapError;

  // Khởi tạo bản đồ một lần, không gọi mạng ngoài origin (không tile, glyph, sprite).
  useEffect(() => {
    let cancelled = false;
    const container = containerRef.current;
    if (!container) return undefined;
    const base = baseUrl;
    import('maplibre-gl')
      .then(maplibregl => {
        if (cancelled) return;
        maplibregl.setWorkerUrl(maplibreWorkerUrl);
        const map = new maplibregl.Map({
          container,
          style: {
            version: 8,
            sources: {
              boundary: { type: 'geojson', data: `${base}map/boundary.geojson` },
              water: { type: 'geojson', data: `${base}map/water.geojson` },
              green: { type: 'geojson', data: `${base}map/green.geojson` },
              roads: { type: 'geojson', data: `${base}map/roads.geojson` },
              cameras: { type: 'geojson', data: `${base}map/cameras.geojson` },
              'route-short': { type: 'geojson', data: EMPTY_FC },
              'route-detour': { type: 'geojson', data: EMPTY_FC }
            },
            layers: [
              { id: 'background', type: 'background', paint: { 'background-color': '#eef2f6' } },
              { id: 'water-fill', type: 'fill', source: 'water', paint: { 'fill-color': '#c7e3f4' } },
              { id: 'green-fill', type: 'fill', source: 'green', paint: { 'fill-color': '#d7ead8' } },
              {
                id: 'boundary-line',
                type: 'line',
                source: 'boundary',
                paint: { 'line-color': '#94a3b8', 'line-width': 1.5, 'line-dasharray': [3, 2] }
              },
              {
                id: 'roads-line',
                type: 'line',
                source: 'roads',
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: {
                  'line-color': HEAT_COLOR_EXPR as never,
                  'line-width': [
                    'interpolate',
                    ['linear'],
                    ['zoom'],
                    11,
                    ['match', ['get', 'highway'], 'trunk', 2.4, 'primary', 2, 'secondary', 1.5, 'tertiary', 1.1, 1],
                    15,
                    ['match', ['get', 'highway'], 'trunk', 8, 'primary', 6.5, 'secondary', 5, 'tertiary', 3.5, 2]
                  ] as never
                }
              },
              {
                id: 'route-detour-line',
                type: 'line',
                source: 'route-detour',
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: { 'line-color': '#0f766e', 'line-width': 5, 'line-opacity': 0.9 }
              },
              {
                id: 'route-short-line',
                type: 'line',
                source: 'route-short',
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: { 'line-color': '#475569', 'line-width': 3, 'line-opacity': 0.85, 'line-dasharray': [2, 2] }
              },
              {
                id: 'cameras-circle',
                type: 'circle',
                source: 'cameras',
                paint: {
                  'circle-radius': 4,
                  'circle-color': '#7c3aed',
                  'circle-stroke-color': '#ffffff',
                  'circle-stroke-width': 1.5
                }
              }
            ]
          },
          bounds: NORTH_BOUNDS,
          fitBoundsOptions: { padding: 16 },
          attributionControl: false,
          dragRotate: false,
          pitchWithRotate: false
        });
        mapRef.current = map;
        // Khung hẹp: fit lại cho tới khi người dùng tự kéo/thu phóng; đổi cỡ khung (xoay máy) cũng fit lại.
        let userMoved = false;
        fitNorthBounds(map, container);
        map.on('movestart', event => {
          if (event.originalEvent) userMoved = true;
        });
        map.on('resize', () => {
          if (!userMoved) fitNorthBounds(map, container);
        });
        markerModuleRef.current = { Marker: maplibregl.Marker };
        map.on('load', () => {
          if (!cancelled) setReady(true);
        });
        map.on('error', event => {
          if (cancelled) return;
          const message = event?.error?.message;
          if (message) onErrorRef.current?.(`Lỗi bản đồ: ${message}`);
        });
        map.on('click', event => {
          const point = lonLatToScene(event.lngLat.lng, event.lngLat.lat);
          onPickRef.current(point);
        });
      })
      .catch(() => {
        if (!cancelled) onErrorRef.current?.('Không tải được thư viện bản đồ MapLibre.');
      });
    return () => {
      cancelled = true;
      for (const marker of markersRef.current) marker.remove();
      markersRef.current = [];
      appliedHeatRef.current = new Set();
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
      markerModuleRef.current = null;
      setReady(false);
    };
  }, [baseUrl]);

  // Tô màu đoạn đường theo mức nhiệt (feature-state, không tạo lại source).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const current = new Set<number>();
    for (const segment of segments) {
      try {
        map.setFeatureState({ source: 'roads', id: segment.edge }, { level: segment.level });
        current.add(segment.edge);
      } catch {
        /* feature-state chỉ nhận id có trong source; bỏ qua id lạ */
      }
    }
    for (const edge of appliedHeatRef.current) {
      if (current.has(edge)) continue;
      try {
        map.removeFeatureState({ source: 'roads', id: edge });
      } catch {
        /* bỏ qua */
      }
    }
    appliedHeatRef.current = current;
  }, [ready, segments]);

  // Nhãn nút giao dạng nút DOM để bấm được và có tên truy cập.
  useEffect(() => {
    const map = mapRef.current;
    const markerModule = markerModuleRef.current;
    if (!map || !ready || !markerModule) return undefined;
    for (const marker of markersRef.current) marker.remove();
    markersRef.current = [];
    for (const junction of junctions) {
      const el = document.createElement('button');
      el.type = 'button';
      el.dataset.junctionId = junction.id;
      el.textContent = junction.id;
      el.title = junction.name;
      el.setAttribute('aria-label', `Nút giao ${junction.name}`);
      const selected = selectedJunctionId === junction.id;
      el.style.cssText = [
        'padding:2px 6px',
        'border-radius:9999px',
        'border:1px solid ' + (selected ? '#0f766e' : '#94a3b8'),
        'background:' + (selected ? '#0f766e' : 'rgba(255,255,255,0.95)'),
        'color:' + (selected ? '#ffffff' : '#0f172a'),
        'font:600 11px/1.3 system-ui,Segoe UI,Roboto,sans-serif',
        'box-shadow:0 1px 3px rgba(15,23,42,0.25)',
        'cursor:pointer',
        'white-space:nowrap'
      ].join(';');
      el.addEventListener('click', event => {
        event.stopPropagation();
        onSelectRef.current(junction.id);
      });
      const marker = new markerModule.Marker({
        element: el,
        anchor: 'center',
        offset: MARKER_OFFSET[junction.id] ?? [0, 0]
      })
        .setLngLat([junction.lng, junction.lat] as LonLat)
        .addTo(map);
      markersRef.current.push(marker);
    }
    return () => {
      for (const marker of markersRef.current) marker.remove();
      markersRef.current = [];
    };
  }, [ready, junctions, selectedJunctionId]);

  // Vẽ tuyến ngắn nhất (nét đứt xám) và tuyến né kẹt (nét liền xanh).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const shortSource = map.getSource('route-short') as GeoJSONSource | undefined;
    const detourSource = map.getSource('route-detour') as GeoJSONSource | undefined;
    const shortIds = plan?.found ? routeEdgeIds(plan.shortest) : [];
    const detourIds = plan?.found ? routeEdgeIds(plan.detour) : [];
    shortSource?.setData(routeFeatureCollection(shortIds, roadsByEdge) as never);
    detourSource?.setData(routeFeatureCollection(detourIds, roadsByEdge) as never);
  }, [ready, plan, roadsByEdge]);

  return (
    <div
      ref={containerRef}
      className="h-full min-h-[240px] w-full"
      role="application"
      aria-label="Bản đồ nhiệt giao thông khu Bắc"
      data-testid="map-canvas"
    />
  );
}
