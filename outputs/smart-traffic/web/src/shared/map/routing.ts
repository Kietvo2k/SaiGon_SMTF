// Lộ trình né kẹt trên road graph khu Bắc, dùng RouteProvider cục bộ trong shared/ports.
// So sánh tuyến né kẹt (trọng số theo mật độ) với tuyến ngắn nhất (bỏ qua mật độ).

import {
  CONGESTION_FACTOR,
  createLocalRouteProvider,
  type RouteGraph,
  type RouteMode,
  type RouteResult
} from '../../../../../../shared/ports/route';
import type { RouteGraphDoc, RouteGraphNode } from './types';

export const DEFAULT_ROUTE_MODE: RouteMode = 'car';

export interface RoutePlan {
  found: boolean;
  reason?: string;
  from: string;
  to: string;
  mode: RouteMode;
  shortest: RouteResult;
  detour: RouteResult;
  differs: boolean;
  shortestMinutes: number;
  detourMinutes: number;
  savedMinutes: number;
  co2DeltaGrams: number;
  shortestDistanceM: number;
  detourDistanceM: number;
}

/** Dựng RouteGraph của shared/ports từ dữ liệu bản đồ + mật độ hiện tại. */
export function buildRouteGraph(doc: RouteGraphDoc, levels: Map<number, number>): RouteGraph {
  return {
    nodes: doc.nodes.map(node => ({
      id: node.id,
      name: node.name,
      lat: node.lat,
      lng: node.lon
    })),
    edges: doc.edges.map(edge => ({
      id: edge.id,
      from: edge.from,
      to: edge.to,
      distanceM: edge.distanceM,
      density: levels.get(edge.edge) ?? 0
    }))
  };
}

/** Thời gian thực tế ước tính (giây) gồm cả phạt kẹt xe theo mật độ của đoạn. */
export function effectiveDurationS(result: RouteResult): number {
  return result.segments.reduce(
    (sum, segment) => sum + segment.durationS * (1 + CONGESTION_FACTOR * segment.density),
    0
  );
}

/**
 * Thời gian hiệu dụng khi tra mật độ theo ID cạnh (dùng cho tuyến ngắn nhất tính trên đồ thị
 * bỏ mật độ, vì RouteResult của nó mang density = 0).
 */
export function effectiveDurationWithLevels(result: RouteResult, levels: Map<number, number>): number {
  return result.segments.reduce((sum, segment) => {
    const edgeId = Number(segment.edgeId);
    const density = Number.isFinite(edgeId) && levels.has(edgeId) ? levels.get(edgeId)! : segment.density;
    return sum + segment.durationS * (1 + CONGESTION_FACTOR * density);
  }, 0);
}

const round1 = (value: number): number => Math.round(value * 10) / 10;

function sameEdges(a: RouteResult, b: RouteResult): boolean {
  if (a.segments.length !== b.segments.length) return false;
  return a.segments.every((segment, index) => segment.edgeId === b.segments[index].edgeId);
}

export interface PlanDetourInput {
  graphDoc: RouteGraphDoc;
  levels: Map<number, number>;
  from: string;
  to: string;
  mode?: RouteMode;
}

/** Tính tuyến ngắn nhất và tuyến né kẹt giữa hai điểm; trả mức tiết kiệm và chênh CO₂. */
export async function planDetour(input: PlanDetourInput): Promise<RoutePlan> {
  const mode = input.mode ?? DEFAULT_ROUTE_MODE;
  const detourProvider = createLocalRouteProvider(buildRouteGraph(input.graphDoc, input.levels));
  const shortestProvider = createLocalRouteProvider(buildRouteGraph(input.graphDoc, new Map()));
  const [detour, shortest] = await Promise.all([
    detourProvider.route({ from: input.from, to: input.to, mode }),
    shortestProvider.route({ from: input.from, to: input.to, mode })
  ]);
  if (!detour.found || !shortest.found) {
    const reason = detour.reason ?? shortest.reason ?? 'NO_ROUTE';
    return {
      found: false,
      reason,
      from: input.from,
      to: input.to,
      mode,
      shortest,
      detour,
      differs: false,
      shortestMinutes: 0,
      detourMinutes: 0,
      savedMinutes: 0,
      co2DeltaGrams: 0,
      shortestDistanceM: 0,
      detourDistanceM: 0
    };
  }
  const shortestEffS = effectiveDurationWithLevels(shortest, input.levels);
  const detourEffS = effectiveDurationWithLevels(detour, input.levels);
  return {
    found: true,
    from: input.from,
    to: input.to,
    mode,
    shortest,
    detour,
    differs: !sameEdges(shortest, detour),
    shortestMinutes: round1(shortestEffS / 60),
    detourMinutes: round1(detourEffS / 60),
    savedMinutes: round1((shortestEffS - detourEffS) / 60),
    // Dương = tuyến né kẹt phát thải thêm; âm = tiết kiệm CO₂ so với tuyến ngắn nhất.
    co2DeltaGrams: round1(detour.co2Grams - shortest.co2Grams),
    shortestDistanceM: round1(shortest.distanceM),
    detourDistanceM: round1(detour.distanceM)
  };
}

/** Nút đồ thị gần một điểm cảnh (mét) nhất; dùng cho bấm trên bản đồ. */
export function nearestGraphNode(nodes: readonly RouteGraphNode[], x: number, z: number): RouteGraphNode | null {
  let best: RouteGraphNode | null = null;
  let bestD = Infinity;
  for (const node of nodes) {
    const d = (node.x - x) ** 2 + (node.z - z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = node;
    }
  }
  return best;
}

/** Các ID cạnh (số) của một tuyến để tô màu trên bản đồ. */
export function routeEdgeIds(result: RouteResult): number[] {
  return result.segments
    .map(segment => Number(segment.edgeId))
    .filter(value => Number.isFinite(value));
}
