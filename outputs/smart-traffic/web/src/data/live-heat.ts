// Bộ chuyển đổi và kho đọc RTDB `live/segments` cho bản đồ nhiệt 2D (M3-MAP-LIVE).
// Phần này thuần (không import firebase) để test được; phần nối RTDB thật nằm ở live-heat-rtdb.ts.
//
// Hình dạng trạm 3D ghi (station-client-32 enqueueSegment32, mỗi khoá gộp tối đa 5 s):
//   live/segments/heat    = { t_sim, levels: [[edge, level], ...], alerts: [...], updated_at, station_id }
//   live/segments/metrics = { kpi, fps, signal_states, ..., updated_at, station_id }   (bản đồ không dùng)
// `levels` chỉ liệt kê cạnh có mức >= 0,05; cạnh vắng mặt nghĩa là thông thoáng (mức 0).

import type { SegmentDensity } from '../shared/map/types';
import { bandOf } from '../lib/heat';

export const LIVE_SEGMENTS_PATH = 'live/segments';
/** Số liệu cũ hơn ngưỡng này (theo updated_at của trạm) thì coi là cũ. */
export const LIVE_STALE_MS = 60_000;
/** Nhịp kiểm lại độ cũ; bằng nhịp ghi tối đa của trạm nên không tốn thêm lượt tải RTDB. */
export const LIVE_TICK_MS = 5_000;

export type LiveHeatStatus =
  | 'connecting' // chưa có phản hồi đầu tiên
  | 'live' // có số liệu, còn mới
  | 'stale' // có số liệu nhưng cũ hơn LIVE_STALE_MS
  | 'empty' // không có khoá heat (chưa có trạm ghi)
  | 'invalid' // có khoá heat nhưng sai hình dạng
  | 'error'; // không đọc được RTDB

export interface LiveHeat {
  status: LiveHeatStatus;
  /** Mức 0..1 theo id cạnh; chỉ có ý nghĩa khi status là 'live' hoặc 'stale'. */
  levels: ReadonlyMap<number, number>;
  /** Mốc ghi gần nhất của trạm (ms epoch), null nếu không có. */
  updatedAt: number | null;
  /** Tuổi số liệu (ms) tại thời điểm tính, null nếu không có. */
  ageMs: number | null;
  stationId: string | null;
  alertCount: number;
}

const NO_LEVELS: ReadonlyMap<number, number> = new Map();

export function emptyLiveHeat(status: LiveHeatStatus): LiveHeat {
  return { status, levels: NO_LEVELS, updatedAt: null, ageMs: null, stationId: null, alertCount: 0 };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** RTDB trả mảng thưa dạng object {"0":…,"2":…}; chấp nhận cả hai. */
function entriesOf(value: unknown): unknown[] | null {
  if (Array.isArray(value)) return value;
  if (isRecord(value)) return Object.values(value);
  return null;
}

function parseTime(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
  if (typeof value !== 'string') return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Chuyển giá trị `live/segments` (hoặc null) thành LiveHeat. Không ném lỗi.
 * Cặp [edge, level] sai (không phải số, edge âm hoặc không nguyên) bị bỏ; level kẹp về 0..1.
 */
export function parseLiveHeat(raw: unknown, nowMs: number): LiveHeat {
  if (!isRecord(raw) || raw.heat === undefined || raw.heat === null) return emptyLiveHeat('empty');
  const heat = raw.heat;
  if (!isRecord(heat)) return emptyLiveHeat('invalid');
  const updatedAt = parseTime(heat.updated_at);
  if (updatedAt === null) return emptyLiveHeat('invalid');

  const levels = new Map<number, number>();
  if (heat.levels !== undefined && heat.levels !== null) {
    const rows = entriesOf(heat.levels);
    if (!rows) return emptyLiveHeat('invalid');
    for (const row of rows) {
      const pair = entriesOf(row);
      if (!pair || pair.length < 2) continue;
      const edge = Number(pair[0]);
      const level = Number(pair[1]);
      if (!Number.isInteger(edge) || edge < 0 || !Number.isFinite(level)) continue;
      levels.set(edge, Math.min(1, Math.max(0, level)));
    }
  }
  const alerts = heat.alerts === undefined || heat.alerts === null ? [] : (entriesOf(heat.alerts) ?? []);
  const ageMs = Math.max(0, nowMs - updatedAt);
  return {
    status: ageMs > LIVE_STALE_MS ? 'stale' : 'live',
    levels,
    updatedAt,
    ageMs,
    stationId: typeof heat.station_id === 'string' ? heat.station_id : null,
    alertCount: alerts.length
  };
}

/** Tính lại độ cũ theo đồng hồ mà không đọc lại dữ liệu. */
export function reage(live: LiveHeat, nowMs: number): LiveHeat {
  if (live.updatedAt === null || (live.status !== 'live' && live.status !== 'stale')) return live;
  const ageMs = Math.max(0, nowMs - live.updatedAt);
  return { ...live, ageMs, status: ageMs > LIVE_STALE_MS ? 'stale' : 'live' };
}

/** Lớp nhiệt thật trên danh sách cạnh của bản đồ: cạnh trạm không liệt kê là mức 0. */
export function mergeLiveSegments(
  staticSegments: readonly SegmentDensity[],
  levels: ReadonlyMap<number, number>
): SegmentDensity[] {
  const out: SegmentDensity[] = [];
  const seen = new Set<number>();
  for (const { edge } of staticSegments) {
    seen.add(edge);
    const level = levels.get(edge) ?? 0;
    out.push({ edge, level, band: bandOf(level) });
  }
  for (const [edge, level] of levels) {
    if (!seen.has(edge)) out.push({ edge, level, band: bandOf(level) });
  }
  return out;
}

// ---------- Kho một listener dùng chung ----------

/** Gắn listener vào nguồn thật; trả hàm huỷ. `onData` nhận giá trị `live/segments` (null nếu rỗng). */
export type LiveHeatListen = (onData: (raw: unknown) => void, onError: (error: unknown) => void) => () => void;

export interface LiveHeatStore {
  subscribe(listener: () => void): () => void;
  getSnapshot(): LiveHeat;
  /** Số listener nguồn đang gắn (0 hoặc 1); dùng cho test. */
  attached(): number;
}

export interface LiveHeatStoreOptions {
  listen: LiveHeatListen;
  now?: () => number;
  tickMs?: number;
}

/**
 * Một listener nguồn cho cả app: gắn khi có người đăng ký đầu tiên, huỷ khi người cuối rời đi.
 * Trong lúc có người xem, mỗi tickMs tính lại độ cũ để số liệu tự chuyển sang 'stale'.
 */
export function createLiveHeatStore({ listen, now = Date.now, tickMs = LIVE_TICK_MS }: LiveHeatStoreOptions): LiveHeatStore {
  const subscribers = new Set<() => void>();
  let snapshot: LiveHeat = emptyLiveHeat('connecting');
  let hasData = false;
  let detach: (() => void) | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let attachedCount = 0;

  const emit = () => subscribers.forEach(fn => fn());

  const onData = (value: unknown) => {
    hasData = true;
    snapshot = parseLiveHeat(value, now());
    emit();
  };
  const onError = () => {
    hasData = false;
    snapshot = emptyLiveHeat('error');
    emit();
  };

  function start() {
    try {
      detach = listen(onData, onError);
      attachedCount = 1;
    } catch {
      onError();
      return;
    }
    timer = setInterval(() => {
      if (!hasData) return;
      const next = reage(snapshot, now());
      if (next.status !== snapshot.status || next.ageMs !== snapshot.ageMs) {
        snapshot = next;
        emit();
      }
    }, tickMs);
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
    try {
      detach?.();
    } finally {
      detach = null;
      attachedCount = 0;
      hasData = false;
      snapshot = emptyLiveHeat('connecting');
    }
  }

  return {
    subscribe(listener) {
      subscribers.add(listener);
      if (subscribers.size === 1) start();
      return () => {
        if (!subscribers.delete(listener)) return;
        if (subscribers.size === 0) stop();
      };
    },
    getSnapshot: () => snapshot,
    attached: () => attachedCount
  };
}
