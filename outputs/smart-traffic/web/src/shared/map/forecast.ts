// Dự báo kẹt phía client từ chuỗi mức nhiệt tĩnh theo giờ (heat-history-32) cho tới khi
// TrafficTransport (M1-TRANSPORT) / forecast worker cung cấp số dự báo thật.
// Công thức giữ tinh thần forecast-32.js: xác suất logistic theo mức, ngưỡng cảnh báo 0,6,
// độ tin cậy giảm theo mốc thời gian.

import { LEVEL_LABELS, bandOf } from '../../lib/heat';
import type { JunctionForecast, RouteGraphDoc } from './types';

export const ALERT_PROB = 0.6;
export const FORECAST_HORIZONS_MIN = [15, 30, 60] as const;
const FREE_LEVEL = 0.3;
const PROB_CAP_FREE = 0.5;
const REL_DECAY = 0.25;

const clamp01 = (value: number): number => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);

/** Giá trị chuỗi tại giờ thực (hỗ trợ lẻ giờ và vòng 24 giờ). */
export function hourlyValue(series: readonly number[], hour: number): number {
  if (!series.length) return 0;
  const n = series.length;
  const t = ((hour % n) + n) % n;
  const h0 = Math.floor(t) % n;
  const h1 = (h0 + 1) % n;
  const frac = t - Math.floor(t);
  return clamp01(series[h0] * (1 - frac) + series[h1] * frac);
}

/** Mức dự báo sau horizonMin phút: nội suy tuyến tính trên đường cong 24 giờ. */
export function forecastLevel(series: readonly number[], hour: number, horizonMin: number): number {
  return hourlyValue(series, hour + Math.max(0, horizonMin) / 60);
}

/** Xác suất kẹt logistic theo mức (giống forecastRaw32: tâm 0,7, độ dốc 10). */
export function forecastProb(level: number, horizonMin: number): number {
  let p = 1 / (1 + Math.exp(-10 * (clamp01(level) - 0.7)));
  if (horizonMin >= 30 && level < FREE_LEVEL) p = Math.min(p, PROB_CAP_FREE);
  return clamp01(p);
}

export function forecastReliability(horizonMin: number): number {
  return clamp01(0.9 * (1 - REL_DECAY * Math.min(1, Math.max(0, horizonMin) / 30)));
}

export function bandLabel(level: number): string {
  return LEVEL_LABELS[bandOf(level)] ?? LEVEL_LABELS[0];
}

export function edgeHourlySeries(doc: { edges: number[]; levels: number[][] }): Map<number, number[]> {
  const out = new Map<number, number[]>();
  doc.edges.forEach((edge, i) => {
    const row = doc.levels[i];
    if (Array.isArray(row)) out.set(edge, row);
  });
  return out;
}

export interface JunctionForecastInput {
  graph: RouteGraphDoc;
  seriesByEdge: Map<number, number[]>;
  junctions: { id: string; name: string }[];
  hour: number;
  horizonsMin?: readonly number[];
  topN?: number;
}

/** Gộp dự báo theo cạnh thành top nút giao cho mỗi mốc +15/+30/+60 phút. */
export function buildJunctionForecasts(input: JunctionForecastInput): { ranked: JunctionForecast[]; alerts: JunctionForecast[] } {
  const horizons = input.horizonsMin ?? FORECAST_HORIZONS_MIN;
  const topN = Math.max(1, input.topN ?? 3);
  const ranked: JunctionForecast[] = [];
  for (const horizonMin of horizons) {
    const rows: JunctionForecast[] = [];
    for (const junction of input.junctions) {
      const edges = edgesNearJunction(input.graph, junction.id);
      if (!edges.length) continue;
      let maxLevel = 0;
      let worstEdge = edges[0];
      for (const edge of edges) {
        const series = input.seriesByEdge.get(edge.edge);
        const level = series ? forecastLevel(series, input.hour, horizonMin) : 0;
        if (level > maxLevel) {
          maxLevel = level;
          worstEdge = edge;
        }
      }
      const level = clamp01(maxLevel);
      const prob = forecastProb(level, horizonMin);
      rows.push({
        junctionId: junction.id,
        junctionName: junction.name || junction.id,
        horizonMin,
        level,
        prob,
        reliability: forecastReliability(horizonMin),
        band: bandOf(level),
        levelLabel: bandLabel(level),
        roadName: worstEdge.name || 'Đường không tên'
      });
    }
    rows.sort((a, b) => b.prob - a.prob || b.level - a.level || a.junctionId.localeCompare(b.junctionId));
    ranked.push(...rows.slice(0, topN));
  }
  ranked.sort((a, b) => a.horizonMin - b.horizonMin || b.prob - a.prob || a.junctionId.localeCompare(b.junctionId));

  // Cảnh báo vượt ngưỡng: với mỗi mốc giữ topN theo xác suất nếu đạt ALERT_PROB.
  const alerts = ranked.filter(row => row.prob >= ALERT_PROB);
  return { ranked, alerts };
}

/** Các cạnh nối trực tiếp vào nút giao (theo node junctionId trùng id nút giao). */
export function edgesNearJunction(graph: RouteGraphDoc, junctionId: string) {
  const nodeIds = new Set<string>([junctionId]);
  for (const node of graph.nodes) if (node.junctionId === junctionId) nodeIds.add(node.id);
  return graph.edges.filter(edge => nodeIds.has(edge.from) || nodeIds.has(edge.to));
}
