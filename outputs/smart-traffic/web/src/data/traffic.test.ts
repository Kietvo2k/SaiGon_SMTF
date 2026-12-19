import { afterEach, describe, expect, it } from 'vitest';
import {
  createStaticTrafficSource,
  getTrafficDataSource,
  setTrafficDataSource,
  type JsonFetcher
} from './traffic';
import type { HeatDoc, JunctionView, RouteGraphDoc } from '../shared/map/types';

const seriesA = Array.from({ length: 24 }, (_, hour) => (hour === 8 ? 0.5 : hour === 9 ? 0.9 : 0.1));
const seriesB = Array.from({ length: 24 }, (_, hour) => (hour === 8 ? 0.2 : 0.2));

const HEAT: HeatDoc = {
  version: 'test-heat',
  source: 'test',
  method: '',
  hours: 24,
  edges: [101, 102],
  levels: [seriesA, seriesB]
};

const GRAPH: RouteGraphDoc = {
  version: 'test-graph',
  nodes: [
    { id: 'HX-01', x: -251, z: -2440, lon: 106.709, lat: 10.801, name: 'Nút Một', junctionId: 'HX-01' },
    { id: 'HX-02', x: 395, z: -2427, lon: 106.715, lat: 10.801, name: 'Nút Hai', junctionId: 'HX-02' }
  ],
  edges: [
    { id: '101', edge: 101, from: 'HX-01', to: 'B', distanceM: 500, name: 'Đường Một', highway: 'primary' },
    { id: '102', edge: 102, from: 'HX-02', to: 'C', distanceM: 600, name: 'Đường Hai', highway: 'secondary' }
  ]
};

const JUNCTIONS: JunctionView[] = [
  {
    id: 'HX-01', name: 'Nút Một đầy đủ', shortName: 'Nút Một', clusterId: 'C1',
    x: -251, z: -2440, lat: 10.801, lng: 106.709, cameraIds: [], cameras: []
  },
  {
    id: 'HX-02', name: 'Nút Hai đầy đủ', shortName: 'Nút Hai', clusterId: 'C2',
    x: 395, z: -2427, lat: 10.801, lng: 106.715, cameraIds: [], cameras: []
  }
];

function makeFetcher() {
  const urls: string[] = [];
  const fetchJson: JsonFetcher = async <T>(url: string): Promise<T> => {
    urls.push(url);
    if (url.endsWith('/map/heat.json')) return HEAT as T;
    if (url.endsWith('/map/route-graph.json')) return GRAPH as T;
    throw new Error(`URL lạ: ${url}`);
  };
  return { urls, fetchJson };
}

describe('adapter dữ liệu giao thông (dữ liệu giả)', () => {
  afterEach(() => {
    setTrafficDataSource(null);
  });

  it('useLiveSegments đọc heat.json cùng origin và phân nấc màu', async () => {
    const { urls, fetchJson } = makeFetcher();
    const source = createStaticTrafficSource({
      baseUrl: '/',
      hour: 8,
      now: () => new Date('2026-12-20T08:00:00Z'),
      fetchJson,
      junctions: JUNCTIONS
    });
    const live = await source.loadLiveSegments();
    expect(urls).toEqual(['/map/heat.json']);
    expect(live.hour).toBe(8);
    expect(live.updatedAt).toBe('2026-12-20T08:00:00.000Z');
    expect(live.segments).toEqual([
      { edge: 101, level: 0.5, band: 2 },
      { edge: 102, level: 0.2, band: 1 }
    ]);
  });

  it('useForecast trả top nút cho +15/+30/+60 và cảnh báo đạt ngưỡng', async () => {
    const { urls, fetchJson } = makeFetcher();
    const source = createStaticTrafficSource({
      baseUrl: '/',
      hour: 8,
      fetchJson,
      junctions: JUNCTIONS,
      topN: 3
    });
    const forecast = await source.loadForecast([15, 30, 60]);
    expect(urls.every(url => url.startsWith('/map/'))).toBe(true);
    expect(forecast.horizonsMin).toEqual([15, 30, 60]);
    expect(forecast.hour).toBe(8);
    for (const horizon of [15, 30, 60]) {
      expect(forecast.ranked.some(item => item.horizonMin === horizon)).toBe(true);
    }
    // HX-01 có mức 0,5 lúc 8h, 0,9 lúc 9h: +15 phút = 0,6; +30 = 0,7; +60 = 0,9 (vượt ngưỡng).
    const at15 = forecast.ranked.find(item => item.horizonMin === 15 && item.junctionId === 'HX-01');
    const at60 = forecast.ranked.find(item => item.horizonMin === 60 && item.junctionId === 'HX-01');
    expect(at15?.level).toBeCloseTo(0.6, 6);
    expect(at60?.level).toBeCloseTo(0.9, 6);
    expect(at60?.prob).toBeGreaterThanOrEqual(0.6);
    expect(at15?.prob).toBeLessThan(0.6);
    expect(forecast.alerts.some(item => item.horizonMin === 60 && item.junctionId === 'HX-01')).toBe(true);
    expect(forecast.alerts.every(item => item.prob >= 0.6)).toBe(true);
    expect(at60?.roadName).toBe('Đường Một');
    expect(at60?.levelLabel).toBeTruthy();
  });

  it('loadJunctions giữ ID catalog và loadRouteGraph trả đồ thị', async () => {
    const { fetchJson } = makeFetcher();
    const source = createStaticTrafficSource({ baseUrl: '/', hour: 8, fetchJson, junctions: JUNCTIONS });
    const junctions = await source.loadJunctions();
    expect(junctions.map(j => j.id)).toEqual(['HX-01', 'HX-02']);
    const graph = await source.loadRouteGraph();
    expect(graph.nodes).toHaveLength(2);
    expect(graph.edges.map(edge => edge.id)).toEqual(['101', '102']);
  });

  it('không gọi URL ngoài origin và báo lỗi rõ khi tải hỏng', async () => {
    const fetchJson: JsonFetcher = async () => {
      throw new Error('hỏng mạng');
    };
    const source = createStaticTrafficSource({ baseUrl: '/', hour: 8, fetchJson, junctions: JUNCTIONS });
    await expect(source.loadLiveSegments()).rejects.toThrow('hỏng mạng');
  });

  it('đổi adapter bằng setTrafficDataSource mà không sửa component', () => {
    const fake = createStaticTrafficSource({ hour: 8, junctions: JUNCTIONS });
    const initial = getTrafficDataSource();
    setTrafficDataSource(fake);
    expect(getTrafficDataSource()).toBe(fake);
    setTrafficDataSource(null);
    expect(getTrafficDataSource()).not.toBe(fake);
    expect(getTrafficDataSource().name).toBe(initial.name);
  });
});
