// Adapter dữ liệu giao thông cho trang bản đồ (M3-MAP).
// Hôm nay: đọc dữ liệu tĩnh cùng origin (public/map/heat.json, route-graph.json) và catalog nút/camera;
// dự báo tính phía client từ chuỗi mức nhiệt 24 giờ (heat-history-32).
// Sau này: thay phần cài đặt bằng TrafficTransport (M1-TRANSPORT) / forecast worker mà không sửa component.
// Hợp đồng cho adapter mới:
//   - loadLiveSegments() trả mức 0..1 của từng cạnh (segment) tại thời điểm sống.
//   - loadForecast(horizonsMin) trả top nút theo từng mốc phút và danh sách cảnh báo đạt ngưỡng.
//   - loadJunctions() trả nút giao kèm toạ độ lon/lat và camera, cùng ID với catalog và 3D.
//   - loadRouteGraph() trả đồ thị đi đường khu Bắc (ID cạnh trùng ID 3D/heat).
// Component chỉ gọi hook useLiveSegments(), useForecast(), useJunctions() (và useRouteGraph()).

import { useEffect, useMemo, useState } from 'react';
import { CAMERAS, JUNCTIONS } from '../../../../../shared/gen/catalog';
import { bandOf } from '../lib/heat';
import { buildJunctionForecasts, edgeHourlySeries, FORECAST_HORIZONS_MIN } from '../shared/map/forecast';
import { sceneToLonLat } from '../shared/map/projection';
import type {
  CameraView,
  ForecastResult,
  HeatDoc,
  JunctionView,
  LiveSegments,
  RouteGraphDoc
} from '../shared/map/types';

export type JsonFetcher = <T>(url: string) => Promise<T>;

export interface TrafficDataSource {
  readonly name: string;
  loadLiveSegments(): Promise<LiveSegments>;
  loadForecast(horizonsMin?: readonly number[]): Promise<ForecastResult>;
  loadJunctions(): Promise<JunctionView[]>;
  loadRouteGraph(): Promise<RouteGraphDoc>;
}

export interface StaticTrafficSourceOptions {
  /** Thư mục gốc chứa các tệp trong public; mặc định BASE_URL của Vite. */
  baseUrl?: string;
  /** Giờ dữ liệu 0..23 hoặc hàm trả giờ; mặc định giờ địa phương hiện tại. */
  hour?: number | (() => number);
  now?: () => Date;
  fetchJson?: JsonFetcher;
  horizonsMin?: readonly number[];
  topN?: number;
  /** Dữ liệu nút thay thế (dùng cho test dữ liệu giả). */
  junctions?: JunctionView[];
}

async function fetchJsonDefault<T>(url: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url);
  } catch {
    throw new Error('Không kết nối được dữ liệu bản đồ.');
  }
  if (!res.ok) throw new Error(`Không tải được ${url} (HTTP ${res.status}).`);
  return (await res.json()) as T;
}

function catalogJunctions(): JunctionView[] {
  const camerasByJunction = new Map<string, CameraView[]>();
  for (const camera of CAMERAS) {
    const [lng, lat] = sceneToLonLat(camera.x, camera.z);
    const view: CameraView = {
      id: camera.camera_id,
      junctionId: camera.junction_id,
      label: camera.label,
      x: camera.x,
      z: camera.z,
      lat,
      lng
    };
    const list = camerasByJunction.get(view.junctionId);
    if (list) list.push(view);
    else camerasByJunction.set(view.junctionId, [view]);
  }
  return JUNCTIONS.map(junction => {
    const [lng, lat] = sceneToLonLat(junction.x, junction.z);
    return {
      id: junction.id,
      name: junction.name,
      shortName: junction.shortName,
      clusterId: junction.clusterId,
      x: junction.x,
      z: junction.z,
      lat,
      lng,
      cameraIds: [...junction.cameraIds],
      cameras: camerasByJunction.get(junction.id) ?? []
    };
  });
}

/** Adapter dữ liệu tĩnh cùng origin (không gọi mạng ngoài). */
export function createStaticTrafficSource(options: StaticTrafficSourceOptions = {}): TrafficDataSource {
  const base = (options.baseUrl ?? import.meta.env.BASE_URL ?? '/').replace(/\/?$/, '/');
  const fetcher: JsonFetcher = options.fetchJson ?? fetchJsonDefault;
  const cache = new Map<string, Promise<unknown>>();
  const json = <T>(name: string): Promise<T> => {
    const url = `${base}map/${name}`;
    if (!cache.has(url)) {
      const pending = fetcher<T>(url);
      cache.set(url, pending);
      // Lỗi mạng tạm thời không giữ lại promise hỏng trong cache.
      pending.catch(() => cache.delete(url));
    }
    return cache.get(url) as Promise<T>;
  };
  const now = options.now ?? (() => new Date());
  const hourOf = (): number => {
    const raw = typeof options.hour === 'function' ? options.hour() : options.hour ?? now().getHours();
    return Number.isFinite(raw) ? Math.floor(raw) : 0;
  };
  const loadJunctionsImpl = async (): Promise<JunctionView[]> => options.junctions ?? catalogJunctions();

  return {
    name: 'static-heat-history',

    async loadLiveSegments(): Promise<LiveSegments> {
      const doc = await json<HeatDoc>('heat.json');
      const hours = doc.hours || 24;
      const hour = ((hourOf() % hours) + hours) % hours;
      const segments = doc.edges.map((edge, i) => {
        const raw = doc.levels[i]?.[hour];
        const level = Number.isFinite(raw) ? Math.min(1, Math.max(0, raw)) : 0;
        return { edge, level, band: bandOf(level) };
      });
      return { hour, updatedAt: now().toISOString(), segments };
    },

    async loadForecast(horizonsMin: readonly number[] = options.horizonsMin ?? FORECAST_HORIZONS_MIN): Promise<ForecastResult> {
      const [heat, graph, junctions] = await Promise.all([
        json<HeatDoc>('heat.json'),
        json<RouteGraphDoc>('route-graph.json'),
        loadJunctionsImpl()
      ]);
      const hours = heat.hours || 24;
      const hour = ((hourOf() % hours) + hours) % hours;
      const seriesByEdge = edgeHourlySeries(heat);
      const { ranked, alerts } = buildJunctionForecasts({
        graph,
        seriesByEdge,
        junctions: junctions.map(j => ({ id: j.id, name: j.shortName || j.name })),
        hour,
        horizonsMin,
        topN: options.topN ?? 3
      });
      return { hour, horizonsMin: [...horizonsMin], ranked, alerts };
    },

    async loadJunctions(): Promise<JunctionView[]> {
      return loadJunctionsImpl();
    },

    async loadRouteGraph(): Promise<RouteGraphDoc> {
      return json<RouteGraphDoc>('route-graph.json');
    }
  };
}

let overrideSource: TrafficDataSource | null = null;
let defaultSource: TrafficDataSource | null = null;
const sourceListeners = new Set<() => void>();

export function getTrafficDataSource(): TrafficDataSource {
  if (overrideSource) return overrideSource;
  if (!defaultSource) defaultSource = createStaticTrafficSource();
  return defaultSource;
}

/** Đổi adapter (test hoặc TrafficTransport sau này); truyền null để trả về mặc định. */
export function setTrafficDataSource(source: TrafficDataSource | null): void {
  overrideSource = source;
  sourceListeners.forEach(listener => listener());
}

function useTrafficSource(): TrafficDataSource {
  const [source, setSource] = useState<TrafficDataSource>(() => getTrafficDataSource());
  useEffect(() => {
    const listener = () => setSource(getTrafficDataSource());
    sourceListeners.add(listener);
    setSource(getTrafficDataSource());
    return () => {
      sourceListeners.delete(listener);
    };
  }, []);
  return source;
}

export interface AsyncData<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
}

function useAsyncData<T>(load: () => Promise<T>, deps: readonly unknown[]): AsyncData<T> {
  const [state, setState] = useState<AsyncData<T>>({ data: null, loading: true, error: null });
  useEffect(() => {
    let alive = true;
    setState(current => ({ data: current.data, loading: true, error: null }));
    load()
      .then(data => {
        if (alive) setState({ data, loading: false, error: null });
      })
      .catch((error: unknown) => {
        if (alive) {
          setState({
            data: null,
            loading: false,
            error: error instanceof Error ? error.message : 'Không tải được dữ liệu giao thông.'
          });
        }
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}

export function useLiveSegments(): AsyncData<LiveSegments> {
  const source = useTrafficSource();
  return useAsyncData(() => source.loadLiveSegments(), [source]);
}

export function useForecast(horizonsMin?: readonly number[]): AsyncData<ForecastResult> {
  const source = useTrafficSource();
  const key = horizonsMin ? horizonsMin.join(',') : '';
  const horizons = useMemo(() => (horizonsMin ? [...horizonsMin] : undefined), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return useAsyncData(() => source.loadForecast(horizons), [source, key]);
}

export function useJunctions(): AsyncData<JunctionView[]> {
  const source = useTrafficSource();
  return useAsyncData(() => source.loadJunctions(), [source]);
}

export function useRouteGraph(): AsyncData<RouteGraphDoc> {
  const source = useTrafficSource();
  return useAsyncData(() => source.loadRouteGraph(), [source]);
}
