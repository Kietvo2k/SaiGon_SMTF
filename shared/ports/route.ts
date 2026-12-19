// Cổng RouteProvider: bản cục bộ tìm đường bằng Dijkstra trên đồ thị đường truyền vào,
// cân trọng số theo mật độ từng đoạn để né kẹt xe. Không tự đọc tệp, không gọi mạng.

export type RouteMode = 'car' | 'motorbike' | 'bicycle' | 'walk';

export type RouteEdge = {
  id?: string;
  from: string;
  to: string;
  /** Chiều dài đoạn (mét). */
  distanceM: number;
  /** Thời gian đi đoạn (giây); nếu thiếu thì tính theo speedKmh hoặc tốc độ chuẩn của phương thức. */
  durationS?: number;
  speedKmh?: number;
  /** Mật độ đoạn 0..1 (0 = thông thoáng, 1 = kẹt nặng). */
  density?: number;
  /** Đoạn một chiều từ `from` tới `to`; mặc định hai chiều. */
  oneway?: boolean;
  /** Đoạn bị chặn, luôn bỏ qua. */
  blocked?: boolean;
};

export type RouteNode = {
  id?: string;
  name?: string;
  lat?: number;
  lng?: number;
};

export type RouteGraph = {
  nodes?: Record<string, RouteNode> | RouteNode[];
  edges: RouteEdge[];
};

export type RouteRequest = {
  from: string;
  to: string;
  mode?: RouteMode;
  /** Danh sách ID đoạn đường hoặc ID nút cần tránh. */
  avoid?: string[];
};

export type RouteSegment = {
  edgeId: string;
  from: string;
  to: string;
  distanceM: number;
  durationS: number;
  density: number;
};

export type RouteResult = {
  found: boolean;
  from: string;
  to: string;
  mode: RouteMode;
  segments: RouteSegment[];
  distanceM: number;
  durationS: number;
  /** CO₂ ước tính (gram), làm tròn 1 chữ số thập phân. */
  co2Grams: number;
  reason?: 'NO_ROUTE' | 'UNKNOWN_NODE';
};

export type RouteProvider = {
  route(request: RouteRequest): Promise<RouteResult>;
};

export class RouteError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'RouteError';
    this.code = code;
  }
}

export const MODE_SPEED_KMH: Record<RouteMode, number> = {
  car: 30,
  motorbike: 25,
  bicycle: 15,
  walk: 5,
};

export const CO2_GRAMS_PER_KM: Record<RouteMode, number> = {
  car: 120,
  motorbike: 40,
  bicycle: 0,
  walk: 0,
};

/** Hệ số phạt thời gian theo mật độ: mật độ 1 làm trọng số gấp 4 lần. */
export const CONGESTION_FACTOR = 3;

type InternalEdge = {
  id: string;
  from: string;
  to: string;
  distanceM: number;
  durationS: number | null;
  speedKmh: number | null;
  density: number;
  blocked: boolean;
  oneway: boolean;
};

const isMode = (value: unknown): value is RouteMode =>
  value === 'car' || value === 'motorbike' || value === 'bicycle' || value === 'walk';

function edgeDuration(edge: InternalEdge, mode: RouteMode): number {
  if (edge.durationS !== null) return edge.durationS;
  const speedKmh = edge.speedKmh ?? MODE_SPEED_KMH[mode];
  return edge.distanceM / ((speedKmh * 1000) / 3600);
}

function buildGraph(graph: RouteGraph | undefined): {
  adjacency: Map<string, InternalEdge[]>;
  nodes: Set<string>;
} {
  if (!graph || !Array.isArray(graph.edges)) {
    throw new RouteError('INVALID_GRAPH', 'Đồ thị đường phải có mảng edges.');
  }
  const adjacency = new Map<string, InternalEdge[]>();
  const nodes = new Set<string>();
  if (graph.nodes) {
    const ids = Array.isArray(graph.nodes) ? graph.nodes.map(node => node.id) : Object.keys(graph.nodes);
    for (const id of ids) if (typeof id === 'string' && id) nodes.add(id);
  }
  const add = (edge: InternalEdge, from: string, to: string): void => {
    const directed: InternalEdge = { ...edge, from, to };
    const list = adjacency.get(from);
    if (list) list.push(directed);
    else adjacency.set(from, [directed]);
  };
  graph.edges.forEach((edge, index) => {
    if (
      !edge ||
      typeof edge.from !== 'string' || !edge.from ||
      typeof edge.to !== 'string' || !edge.to ||
      typeof edge.distanceM !== 'number' || !Number.isFinite(edge.distanceM) || edge.distanceM < 0
    ) {
      throw new RouteError('INVALID_EDGE', `Đoạn đường thứ ${index} thiếu from/to/distanceM hợp lệ.`);
    }
    const hasDuration = typeof edge.durationS === 'number' && Number.isFinite(edge.durationS) && edge.durationS >= 0;
    const hasSpeed = typeof edge.speedKmh === 'number' && Number.isFinite(edge.speedKmh) && edge.speedKmh > 0;
    const rawDensity = typeof edge.density === 'number' && Number.isFinite(edge.density) ? edge.density : 0;
    const density = Math.min(1, Math.max(0, rawDensity));
    const id = typeof edge.id === 'string' && edge.id ? edge.id : `edge-${index}`;
    nodes.add(edge.from);
    nodes.add(edge.to);
    const internal: InternalEdge = {
      id,
      from: edge.from,
      to: edge.to,
      distanceM: edge.distanceM,
      durationS: hasDuration ? (edge.durationS as number) : null,
      speedKmh: hasSpeed ? (edge.speedKmh as number) : null,
      density,
      blocked: edge.blocked === true,
      oneway: edge.oneway === true,
    };
    add(internal, edge.from, edge.to);
    if (!internal.oneway) add(internal, edge.to, edge.from);
  });
  return { adjacency, nodes };
}

function shortestPath(
  adjacency: Map<string, InternalEdge[]>,
  from: string,
  to: string,
  mode: RouteMode,
  avoid: Set<string>,
): InternalEdge[] | null {
  if (from === to) return [];
  const dist = new Map<string, number>([[from, 0]]);
  const prev = new Map<string, { node: string; edge: InternalEdge }>();
  const visited = new Set<string>();
  // Hàng đợi ưu tiên đơn giản; đồ thị khu Bắc đủ nhỏ.
  const queue: Array<{ node: string; cost: number }> = [{ node: from, cost: 0 }];

  while (queue.length > 0) {
    let bestIndex = 0;
    for (let i = 1; i < queue.length; i++) {
      if (queue[i].cost < queue[bestIndex].cost) bestIndex = i;
    }
    const current = queue.splice(bestIndex, 1)[0];
    if (visited.has(current.node)) continue;
    visited.add(current.node);
    if (current.node === to) break;
    if (current.cost > (dist.get(current.node) ?? Number.POSITIVE_INFINITY)) continue;

    const edges = adjacency.get(current.node) ?? [];
    for (const edge of edges) {
      if (edge.blocked) continue;
      if (avoid.has(edge.id)) continue;
      // Không đi xuyên qua nút bị tránh; vẫn cho phép xuất phát/kết thúc tại nút đó nếu là đầu/cuối hành trình.
      if (current.node !== from && current.node !== to && avoid.has(current.node)) continue;
      if (edge.to !== from && edge.to !== to && avoid.has(edge.to)) continue;
      const durationS = edgeDuration(edge, mode);
      const weight = durationS * (1 + CONGESTION_FACTOR * edge.density);
      const nextCost = current.cost + weight;
      if (nextCost < (dist.get(edge.to) ?? Number.POSITIVE_INFINITY)) {
        dist.set(edge.to, nextCost);
        prev.set(edge.to, { node: current.node, edge });
        queue.push({ node: edge.to, cost: nextCost });
      }
    }
  }

  if (!prev.has(to)) return null;
  const path: InternalEdge[] = [];
  let cursor = to;
  while (cursor !== from) {
    const step = prev.get(cursor);
    if (!step) return null;
    path.push(step.edge);
    cursor = step.node;
  }
  path.reverse();
  return path;
}

export function createLocalRouteProvider(graph: RouteGraph): RouteProvider {
  // Dựng và kiểm đồ thị ngay khi tạo để lỗi cấu hình lộ sớm.
  const built = buildGraph(graph);
  return {
    async route(request: RouteRequest): Promise<RouteResult> {
      if (!request || typeof request.from !== 'string' || !request.from || typeof request.to !== 'string' || !request.to) {
        throw new RouteError('INVALID_REQUEST', 'Thiếu điểm đi hoặc điểm đến.');
      }
      const { from, to } = request;
      const mode: RouteMode = request.mode === undefined ? 'car' : request.mode;
      if (!isMode(mode)) {
        throw new RouteError('INVALID_MODE', `Phương thức di chuyển không hỗ trợ: ${String(mode)}.`);
      }
      const avoid = new Set(Array.isArray(request.avoid) ? request.avoid.filter(id => typeof id === 'string') : []);
      const base = { from, to, mode };
      if (!built.nodes.has(from) || !built.nodes.has(to)) {
        return { ...base, found: false, segments: [], distanceM: 0, durationS: 0, co2Grams: 0, reason: 'UNKNOWN_NODE' };
      }
      const path = shortestPath(built.adjacency, from, to, mode, avoid);
      if (path === null) {
        return { ...base, found: false, segments: [], distanceM: 0, durationS: 0, co2Grams: 0, reason: 'NO_ROUTE' };
      }
      const segments: RouteSegment[] = path.map(edge => ({
        edgeId: edge.id,
        from: edge.from,
        to: edge.to,
        distanceM: edge.distanceM,
        durationS: Math.round(edgeDuration(edge, mode) * 10) / 10,
        density: edge.density,
      }));
      const distanceM = segments.reduce((sum, segment) => sum + segment.distanceM, 0);
      const durationS = Math.round(segments.reduce((sum, segment) => sum + segment.durationS, 0) * 10) / 10;
      const co2Grams = Math.round((distanceM / 1000) * CO2_GRAMS_PER_KM[mode] * 10) / 10;
      return { ...base, found: true, segments, distanceM, durationS, co2Grams };
    },
  };
}
