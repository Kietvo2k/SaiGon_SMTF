// Hợp đồng TrafficTransport v2 (PLAN-2026-12 §2, §5; CONTRACT-PUBLIC-DEMO §1, §3, lát M1-TRANSPORT).
// Tệp thuần TypeScript, cú pháp erasable để Node 24 chạy trực tiếp qua type stripping.
import type { ViolationCounters } from '../rules/counters.ts';

export const TRANSPORT_SNAPSHOT_VERSION = 'plan-2026-12';
export const LEASE_RENEW_MS = 5000;
export const LEASE_TTL_MS = 15000;
export const COMMAND_TIMEOUT_MS = 10000;
export const STATION_LEASE_PATH = 'station/lease';
export const COMMAND_EXPIRED_REASON = 'COMMAND_EXPIRED';

export interface RequestInput {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: string;
  body?: unknown;
  token?: string;
  signal?: AbortSignal;
}

export type EventEnvelope = { event: string; t: string; seq: number; data: unknown };

export interface StationLease {
  holder: string;
  expires_at: number;
  renew_every_ms: number;
  ttl_ms: number;
  /** ID tab cục bộ (Security Rules RTDB bắt holder = auth.uid nên tab được phân biệt thêm bằng trường này). */
  tab_id?: string;
}

export interface LeaseRef {
  holder: string;
  expires_at: number;
  tab_id?: string;
}

export type StationStatus = 'missing' | 'active' | 'stale';

export interface StationState {
  status: StationStatus;
  id: string | null;
  last_seen_at: string | null;
  lease: LeaseRef | null;
}

export type SimulationMode = 'fixed' | 'smart';

export interface SimulationState {
  seed: number | null;
  scenario: string | null;
  mode: SimulationMode;
  t_sim: number;
  paused: boolean;
}

export interface JunctionDecision {
  t_sim?: number | null;
  group?: number | null;
  action?: string | null;
  reason_code?: string | null;
  queue?: number[] | null;
  exit_capacity?: number[] | null;
  score?: number[] | null;
}

export interface JunctionState {
  junction_id: string;
  node_ids: string[];
  label: string;
  phase: string | null;
  group: number | null;
  decision: JunctionDecision | null;
}

export interface KpiState {
  wait_avg_s: number;
  queue_max: number;
  flow_per_min: number;
  trips_completed: number;
  admission_wait: number;
  recoveries: number;
  updated_at?: string | null;
}

export interface RouteState {
  vehicle_id: string;
  origin: string;
  destination: string;
  junction_ids: string[];
  state: string;
  reason_code: string | null;
}

export interface CameraState {
  camera_id: string;
  junction_id: string;
  label: string;
  frame_id: string | null;
  source: string;
  status: string;
  captured_at: string | null;
  width: number | null;
  height: number | null;
}

export interface Snapshot {
  snapshot_version: string;
  revision: number;
  build_id: string;
  last_seq: number;
  station: StationState;
  simulation: SimulationState;
  junctions: JunctionState[];
  kpi: KpiState;
  routes: RouteState[];
  cameras: CameraState[];
  /** Bộ đếm vi phạm dựng bằng count()/sum() trên Firestore; null khi tài khoản không có quyền đọc bảng violations. */
  counters?: ViolationCounters | null;
}

export interface SubscribeOptions {
  sinceSeq?: number;
  topic?: string;
  token?: string;
}

export type CommandStatus = 'pending' | 'applied' | 'rejected' | 'expired';
export type TerminalCommandStatus = 'applied' | 'rejected' | 'expired';

export interface CommandInput {
  /** Thân gửi tới POST /api/commands; Function tự sinh command_id nếu thiếu. */
  body?: Record<string, unknown>;
  command_id?: string;
  /** Mặc định /api/commands. */
  path?: string;
  token?: string;
  /** Mặc định 10000 ms (hợp đồng v2). */
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface CommandResult {
  command_id: string;
  status: TerminalCommandStatus;
  reason_code: string | null;
  applied_t_sim: number | null;
  raw?: unknown;
}

export interface ListQueryInput {
  collection: 'violations' | 'complaints' | 'payments' | 'officers' | 'events' | string;
  where?: Array<{
    field: string;
    op: '==' | '!=' | '<' | '<=' | '>' | '>=' | 'in' | 'not-in' | 'array-contains';
    value: unknown;
  }>;
  orderBy?: { field: string; direction?: 'asc' | 'desc' };
  /** Số mục mỗi trang; mặc định 20, tối đa 100. */
  limit?: number;
  /** Con trỏ phân trang lấy từ nextCursor của trang trước. */
  cursor?: string;
}

export interface ListPage<T> {
  items: T[];
  limit: number;
  nextCursor: string | null;
  hasMore: boolean;
}

export interface TrafficTransport {
  request<T>(input: RequestInput): Promise<T>;
  subscribe(
    listener: (message: EventEnvelope) => void,
    options?: SubscribeOptions,
  ): () => void;
  readMedia(path: string, options?: { token?: string; signal?: AbortSignal }): Promise<Blob>;
  snapshot(options?: { signal?: AbortSignal }): Promise<Snapshot>;
  acquireStation(): Promise<StationLease>;
  releaseStation(): Promise<void>;
  sendCommand(input?: CommandInput): Promise<CommandResult>;
  /** Danh sách Firestore cho cán bộ/công dân đã đăng nhập: luôn có limit và phân trang. */
  list<T = Record<string, unknown>>(input: ListQueryInput): Promise<ListPage<T>>;
}

export interface PublicSessionWriteResult {
  uid: string;
  ok: true;
  writes: number;
  remaining: number;
}

export interface PublicSession {
  readonly uid: string;
  write(patch: Record<string, unknown>): Promise<PublicSessionWriteResult>;
  close(): void;
}

// Bộ đếm lượt đọc/ghi dùng cho test ngân sách QUOTA-01; đơn vị: lượt doc/query của Firestore, lượt đọc/ghi RTDB, byte tải RTDB.
export interface TransportMetrics {
  firestoreReads: number;
  firestoreWrites: number;
  rtdbReads: number;
  rtdbWrites: number;
  rtdbBytesDownloaded: number;
  rtdbConnectionsPeak: number;
}

export function createMetrics(): TransportMetrics {
  return {
    firestoreReads: 0,
    firestoreWrites: 0,
    rtdbReads: 0,
    rtdbWrites: 0,
    rtdbBytesDownloaded: 0,
    rtdbConnectionsPeak: 0,
  };
}

export type ApiErrorDetail = unknown;

export class ApiError extends Error {
  status: number;
  code: string;
  detail?: ApiErrorDetail;
  reasonCode?: string;

  constructor(status: number, code: string, message: string, detail?: ApiErrorDetail, reasonCode?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.detail = detail;
    this.reasonCode = reasonCode;
  }
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface EventTargetLike {
  addEventListener(type: string, listener: (event: unknown) => void): void;
  removeEventListener(type: string, listener: (event: unknown) => void): void;
}

export function defaultStorage(): StorageLike | null {
  try {
    const candidate = (globalThis as { sessionStorage?: StorageLike }).sessionStorage;
    return candidate ?? null;
  } catch {
    return null;
  }
}

export function defaultEventTarget(): EventTargetLike | null {
  try {
    const candidate = globalThis as unknown as Partial<EventTargetLike>;
    return typeof candidate.addEventListener === 'function' && typeof candidate.removeEventListener === 'function'
      ? (candidate as EventTargetLike)
      : null;
  } catch {
    return null;
  }
}

// Đọc an toàn sessionStorage: trình duyệt chặn (private mode, quota) không được làm gãy transport.
export function readStoredSeq(storage: StorageLike | null, key: string): number | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    if (raw === null || raw === undefined || raw === '') return null;
    const value = Number(raw);
    return Number.isInteger(value) && value >= 0 ? value : null;
  } catch {
    return null;
  }
}

export function writeStoredSeq(storage: StorageLike | null, key: string, seq: number): void {
  if (!storage) return;
  try {
    storage.setItem(key, String(seq));
  } catch {
    // Bỏ qua: chỉ là bộ nhớ phụ để resync sau khi tab mở lại.
  }
}

export function clearStoredSeq(storage: StorageLike | null, key: string): void {
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // Bỏ qua.
  }
}

export function topicMatches(event: string, topic: string | undefined, data: unknown): boolean {
  if (!topic) return true;
  if (event === topic || event.startsWith(`${topic}.`)) return true;
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const value = (data as { topic?: unknown }).topic;
    if (typeof value === 'string' && (value === topic || value.startsWith(`${topic}.`))) return true;
  }
  return false;
}

export function randomHolderId(): string {
  try {
    const cryptoApi = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
    if (cryptoApi && typeof cryptoApi.randomUUID === 'function') {
      return `tab-${cryptoApi.randomUUID().slice(0, 8)}`;
    }
  } catch {
    // Rơi xuống nhánh dưới.
  }
  return `tab-${Math.random().toString(16).slice(2, 10)}`;
}

export function abortError(signal?: AbortSignal): Error | null {
  if (!signal?.aborted) return null;
  const reason = (signal as { reason?: unknown }).reason;
  if (reason instanceof Error) return reason;
  const error = new Error('Tác vụ đã bị huỷ.');
  error.name = 'AbortError';
  return error;
}
