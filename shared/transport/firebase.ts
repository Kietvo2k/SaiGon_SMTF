// Bản cài đặt TrafficTransport v2 trên Firebase JS SDK (modular): Auth, Firestore, RTDB (M1-TRANSPORT).
// Hợp đồng: CONTRACT-PUBLIC-DEMO §1–§3; PLAN-2026-12 §4–§5.
// - snapshot(): catalog từ shared/catalog + trạng thái sống từ RTDB; người xem đọc bộ đếm
//   từ RTDB live/summary (1 lượt đọc), chỉ gọi count()/sum() Firestore khi thiếu summary.
// - subscribe(): người xem công khai nghe RTDB live/events (vòng đệm N=200, không dữ liệu cá nhân);
//   resync theo seq trong vòng đệm, hở quá N thì gọi snapshot() một lần; RTDB từ chối kết nối
//   hoặc ?lite=1 thì tự chuyển sang poll GET /api/live mỗi 10 giây.
// - acquireStation()/releaseStation(): transaction RTDB trên station/lease; gia hạn 5 giây, hết hạn 15 giây,
//   nhả khi pagehide.
// - sendCommand(): POST /api/commands rồi nghe commands/{id} tới applied/rejected; quá 10 giây hoặc quá
//   hạn đã ghi thì trả expired (kể cả tab quay lại sau đó).
// - Phiên public: signInAnonymously rồi ghi sessions/{uid} với giới hạn lượt ghi mỗi phút.
import { deleteApp, initializeApp } from 'firebase/app';
import type { FirebaseApp, FirebaseOptions } from 'firebase/app';
import {
  collection,
  connectFirestoreEmulator,
  count as firestoreCount,
  doc,
  getAggregateFromServer,
  getCountFromServer,
  getDocs,
  getFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  sum as firestoreSum,
  terminate as terminateFirestore,
  where,
} from 'firebase/firestore';
import type { Firestore, QueryConstraint } from 'firebase/firestore';
import {
  connectDatabaseEmulator,
  get as rtdbGetOnce,
  getDatabase,
  goOffline,
  onChildAdded,
  onValue,
  ref,
  runTransaction,
  set as rtdbSet,
} from 'firebase/database';
import type { Database } from 'firebase/database';
import { connectAuthEmulator, getAuth, signInAnonymously, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import type { Auth } from 'firebase/auth';
import { CAMERAS, CLUSTERS, JUNCTIONS, VIOLATION_LIFECYCLE } from '../gen/catalog.ts';
import type { ViolationCounters } from '../rules/counters.ts';
import { LIVE_EVENTS_LIMIT, LIVE_POLL_MS } from './budget.ts';
import {
  LIVE_EVENTS_PATH,
  LIVE_SUMMARY_PATH,
  buildLiveEventSummary,
  countersFromLiveSummary,
  liveEventList,
  normalizeLiveSummary,
} from './live.ts';
import type { LiveEventSummary, LiveSummary } from './live.ts';
import {
  ApiError,
  COMMAND_EXPIRED_REASON,
  COMMAND_TIMEOUT_MS,
  LEASE_RENEW_MS,
  LEASE_TTL_MS,
  STATION_LEASE_PATH,
  TRANSPORT_SNAPSHOT_VERSION,
  abortError,
  createMetrics,
  defaultEventTarget,
  defaultStorage,
  randomHolderId,
  readStoredSeq,
  topicMatches,
  writeStoredSeq,
} from './types.ts';
import type {
  CameraState,
  CommandInput,
  CommandResult,
  EventEnvelope,
  EventTargetLike,
  JunctionDecision,
  JunctionState,
  KpiState,
  LeaseRef,
  ListPage,
  ListQueryInput,
  PublicSession,
  PublicSessionWriteResult,
  RequestInput,
  RouteState,
  SimulationState,
  Snapshot,
  StationLease,
  StationState,
  StorageLike,
  SubscribeOptions,
  TrafficTransport,
  TransportMetrics,
} from './types.ts';

// Mốc thời gian để nhả lease sớm: Security Rules RTDB hiện tại (M1-FIREBASE) bắt newData
// phải có holder = auth.uid và expires_at > now, nên không thể xoá/đặt rỗng holder.
// releaseStation() giữ holder nhưng đẩy expires_at tới ngay sau đó để tab khác chiếm được.
export const LEASE_RELEASE_GRACE_MS = 250;

export interface FirebaseEmulatorPorts {
  host?: string;
  auth?: number;
  firestore?: number;
  database?: number;
}

export interface FirebaseTransportConfig {
  apiKey?: string;
  authDomain?: string;
  databaseURL?: string;
  projectId?: string;
  appId?: string;
  firebaseOptions?: FirebaseOptions;
  /** Kết nối emulator cục bộ; mặc định đọc import.meta.env.VITE_USE_FIREBASE_EMULATOR / VITE_FIREBASE_USE_EMULATOR. */
  useEmulator?: boolean;
  emulators?: FirebaseEmulatorPorts;
  /** Gốc URL của Vercel Functions (rỗng = cùng origin). */
  apiBaseUrl?: string;
  /** Gốc URL tệp media tĩnh (mặc định cùng apiBaseUrl). */
  mediaBaseUrl?: string;
  buildId?: string;
  holderId?: string;
  credentials?: { email: string; password: string } | { anonymous: true };
  storage?: StorageLike | null;
  storageKey?: string;
  eventTarget?: EventTargetLike | null;
  metrics?: TransportMetrics;
  leaseRenewMs?: number;
  leaseTtlMs?: number;
  commandTimeoutMs?: number;
  resyncDelayMs?: number;
  /** Bỏ qua RTDB, poll GET /api/live mỗi livePollMs (cũng bật bằng ?lite=1 trên URL). */
  lite?: boolean;
  livePollMs?: number;
  /** Chuỗi query URL dự phòng cho môi trường không có location (test). */
  urlSearch?: string;
  /** Thời gian chờ tối đa trước khi coi RTDB từ chối kết nối và chuyển sang poll GET /api/live. */
  rtdbConnectTimeoutMs?: number;
  appName?: string;
  now?: () => number;
  fetch?: typeof fetch;
  onLeaseLost?: (event: { reason_code: string; holder: string }) => void;
}

export interface FirebaseTransport extends TrafficTransport {
  readonly holderId: string;
  readonly metrics: TransportMetrics;
  ensureSignedIn(): Promise<void>;
  signInAnonymous(): Promise<string>;
  /** Bí danh cùng nghĩa signInAnonymous() theo tên API Firebase Auth. */
  signInAnonymously(): Promise<string>;
  signInWithEmail(email: string, password: string): Promise<string>;
  signOutUser(): Promise<void>;
  currentUid(): string | null;
  getIdToken(): Promise<string | undefined>;
  resync(): void;
  ackCommand(
    commandId: string,
    status: 'applied' | 'rejected',
    extra?: { reason_code?: string; applied_t_sim?: number; [key: string]: unknown },
  ): Promise<void>;
  getMetrics(): TransportMetrics;
  appInstance(): FirebaseApp;
  firestoreInstance(): Firestore;
  databaseInstance(): Database;
  authInstance(): Auth;
  dispose(): void;
}

type ImportMetaEnvLike = Record<string, string | undefined>;

function readImportMetaEnv(): ImportMetaEnvLike {
  try {
    const meta = import.meta as unknown as { env?: ImportMetaEnvLike };
    return meta && meta.env ? meta.env : {};
  } catch {
    return {};
  }
}

let appCounter = 0;
const activeConnectionsByMetrics = new WeakMap<TransportMetrics, number>();

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function asNumberArray(value: unknown): number[] | null {
  return Array.isArray(value) ? value.map(item => Number(item)).filter(item => Number.isFinite(item)) : null;
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function isPermissionDenied(error: unknown): boolean {
  const code = String((error as { code?: unknown } | null)?.code ?? '');
  const message = String((error as { message?: unknown } | null)?.message ?? '');
  return code === 'permission-denied' || code === 'PERMISSION_DENIED' || /permission[-_ ]?denied/i.test(message);
}

function mapError(error: unknown): Error {
  if (error instanceof ApiError) return error;
  if (error instanceof Error && error.name === 'AbortError') return error;
  const code = String((error as { code?: unknown } | null)?.code ?? '');
  if (code === 'permission-denied' || code === 'PERMISSION_DENIED') {
    return new ApiError(403, 'FORBIDDEN', 'Không có quyền thực hiện thao tác này.');
  }
  if (code === 'unauthenticated' || code === 'UNAUTHENTICATED') {
    return new ApiError(401, 'UNAUTHENTICATED', 'Cần đăng nhập để thực hiện thao tác này.');
  }
  if (
    code === 'auth/invalid-credential'
    || code === 'auth/wrong-password'
    || code === 'auth/user-not-found'
    || code === 'auth/invalid-email'
  ) {
    return new ApiError(401, 'UNAUTHENTICATED', 'Email hoặc mật khẩu không đúng.', { code });
  }
  if (code.startsWith('auth/')) {
    return new ApiError(401, 'UNAUTHENTICATED', error instanceof Error ? error.message : 'Lỗi xác thực.', { code });
  }
  return new ApiError(500, code || 'INTERNAL', error instanceof Error ? error.message : String(error));
}

function normalizeDecision(value: unknown): JunctionDecision | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  return {
    t_sim: typeof raw.t_sim === 'number' ? raw.t_sim : null,
    group: typeof raw.group === 'number' ? raw.group : null,
    action: typeof raw.action === 'string' ? raw.action : null,
    reason_code: typeof raw.reason_code === 'string' ? raw.reason_code : null,
    queue: asNumberArray(raw.queue),
    exit_capacity: asNumberArray(raw.exit_capacity),
    score: asNumberArray(raw.score),
  };
}

const CLUSTER_BY_NODE = new Map<string, string>();
for (const junction of JUNCTIONS) {
  if (junction.clusterId) CLUSTER_BY_NODE.set(junction.id, junction.clusterId);
}

interface EventSubscriber {
  listener: (message: EventEnvelope) => void;
  topic?: string;
  cursor: number;
  closed: boolean;
  pendingStart: boolean;
  skipInitialHistory: boolean;
  mode: 'rtdb' | 'poll';
  started: boolean;
  resyncing: boolean;
  unsubscribeRtdb: (() => void) | null;
  pollTimer: ReturnType<typeof setInterval> | null;
  pollInFlight: boolean;
  pollNow: (() => void) | null;
  holdsConnection: boolean;
  /** Đệm sự kiện đến lệch thứ tự (seq > con trỏ + 1), phát theo seq tăng dần. */
  buffer: Map<number, LiveEventSummary>;
  gapTimer: ReturnType<typeof setTimeout> | null;
}

function toEnvelope(data: Record<string, unknown>, seq: number): EventEnvelope {
  const event = asString(data.type) ?? asString(data.event) ?? 'unknown';
  const t = asString(data.at) ?? asString(data.t) ?? new Date(0).toISOString();
  let payload: unknown = data.payload;
  if (payload === undefined || payload === null) {
    payload = {
      actor: data.actor ?? null,
      role: data.role ?? null,
      target_type: data.target_type ?? null,
      target_id: data.target_id ?? null,
    };
  }
  return { event, t, seq, data: payload };
}

function normalizeCommandResult(
  raw: Record<string, unknown> | null | undefined,
  commandId: string,
  fallbackStatus: 'expired' | null = null,
): CommandResult {
  const source = asRecord(raw);
  const ack = asRecord(source.ack);
  const rawStatus = asString(source.status);
  const status = rawStatus === 'applied' || rawStatus === 'rejected' || rawStatus === 'expired'
    ? rawStatus
    : fallbackStatus ?? 'expired';
  const reason = asString(source.reason_code) ?? asString(ack.reason_code);
  const appliedTSim = typeof source.applied_t_sim === 'number'
    ? source.applied_t_sim
    : typeof ack.applied_t_sim === 'number'
      ? ack.applied_t_sim
      : null;
  return {
    command_id: commandId,
    status,
    reason_code: status === 'expired' ? (reason ?? COMMAND_EXPIRED_REASON) : reason,
    applied_t_sim: appliedTSim,
    raw: raw ?? undefined,
  };
}

function timeValue(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.length > 0) {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function readLocationSearch(): string {
  try {
    const location = (globalThis as { location?: { search?: unknown } }).location;
    return typeof location?.search === 'string' ? location.search : '';
  } catch {
    return '';
  }
}

function searchHasLite(search: string): boolean {
  try {
    const params = new URLSearchParams(search || '');
    const value = params.get('lite');
    return value === '1' || value === 'true';
  } catch {
    return false;
  }
}

function utf8Bytes(value: unknown): number {
  try {
    const text = typeof value === 'string' ? value : JSON.stringify(value ?? null);
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text).length;
    return text.length;
  } catch {
    return 0;
  }
}

function toLiveEnvelope(item: LiveEventSummary): EventEnvelope {
  return {
    event: item.type,
    t: item.at,
    seq: item.seq,
    data: {
      ...(item.id !== undefined ? { id: item.id } : {}),
      seq: item.seq,
      type: item.type,
      code: item.code,
      node: item.node,
      at: item.at,
    },
  };
}

export function createFirebaseTransport(config: FirebaseTransportConfig = {}): FirebaseTransport {
  const env = readImportMetaEnv();
  const useEmulator = config.useEmulator
    ?? (env.VITE_USE_FIREBASE_EMULATOR === 'true' || env.VITE_FIREBASE_USE_EMULATOR === 'true');
  const emulatorHost = config.emulators?.host ?? '127.0.0.1';
  const authPort = config.emulators?.auth ?? 9099;
  const firestorePort = config.emulators?.firestore ?? 8180;
  const databasePort = config.emulators?.database ?? 9000;

  const projectId = config.projectId
    ?? env.VITE_FIREBASE_PROJECT_ID
    ?? (useEmulator ? 'demo-smtf' : undefined);
  if (!projectId) throw new ApiError(500, 'CONFIG', 'Thiếu projectId Firebase cho transport.');
  // Rules RTDB của M1-FIREBASE được nạp cho instance `<projectId>-default-rtdb` của emulator.
  const databaseURL = config.databaseURL
    ?? env.VITE_FIREBASE_DATABASE_URL
    ?? (useEmulator
      ? `http://${emulatorHost}:${databasePort}?ns=${projectId}-default-rtdb`
      : `https://${projectId}-default-rtdb.firebaseio.com`);
  const options: FirebaseOptions = {
    ...(config.firebaseOptions ?? {}),
    apiKey: config.apiKey ?? env.VITE_FIREBASE_API_KEY ?? (useEmulator ? 'demo-api-key' : ''),
    authDomain: config.authDomain ?? env.VITE_FIREBASE_AUTH_DOMAIN ?? `${projectId}.firebaseapp.com`,
    databaseURL,
    projectId,
    ...(config.appId ?? env.VITE_FIREBASE_APP_ID ? { appId: config.appId ?? env.VITE_FIREBASE_APP_ID } : {}),
  };
  const app = initializeApp(options, config.appName ?? `smtf-transport-${++appCounter}`);
  const firestore = getFirestore(app);
  const database = getDatabase(app);
  const auth = getAuth(app);
  if (useEmulator) {
    connectAuthEmulator(auth, `http://${emulatorHost}:${authPort}`, { disableWarnings: true });
    connectFirestoreEmulator(firestore, emulatorHost, firestorePort);
    connectDatabaseEmulator(database, emulatorHost, databasePort);
  }

  const now = config.now ?? (() => Date.now());
  const fetchImpl = config.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const storage = config.storage === undefined ? defaultStorage() : config.storage;
  const storageKey = config.storageKey ?? `smtf:transport:lastSeq:${projectId}`;
  const eventTarget = config.eventTarget === undefined ? defaultEventTarget() : config.eventTarget;
  const metrics = config.metrics ?? createMetrics();
  if (typeof metrics.rtdbBytesDownloaded !== 'number') metrics.rtdbBytesDownloaded = 0;
  if (typeof metrics.rtdbConnectionsPeak !== 'number') metrics.rtdbConnectionsPeak = 0;
  const holderId = config.holderId ?? randomHolderId();
  const renewMs = config.leaseRenewMs ?? LEASE_RENEW_MS;
  const ttlMs = config.leaseTtlMs ?? LEASE_TTL_MS;
  const commandTimeoutMs = config.commandTimeoutMs ?? COMMAND_TIMEOUT_MS;
  const resyncDelayMs = config.resyncDelayMs ?? 2000;
  const rtdbConnectTimeoutMs = config.rtdbConnectTimeoutMs ?? resyncDelayMs;
  const livePollMs = config.livePollMs ?? LIVE_POLL_MS;
  const liteMode = config.lite === true || searchHasLite(config.urlSearch ?? readLocationSearch());
  const buildId = config.buildId ?? env.VITE_BUILD_ID ?? 'local';

  let lastSeq: number | null = null;
  let disposed = false;
  let signInPromise: Promise<void> | null = null;
  const subscribers = new Set<EventSubscriber>();

  function trackConnection(open: boolean): void {
    const current = activeConnectionsByMetrics.get(metrics) ?? 0;
    const next = Math.max(0, current + (open ? 1 : -1));
    activeConnectionsByMetrics.set(metrics, next);
    metrics.rtdbConnectionsPeak = Math.max(metrics.rtdbConnectionsPeak, next);
  }

  let currentLease: StationLease | null = null;
  let leaseTimer: ReturnType<typeof setInterval> | null = null;
  let pagehideBound = false;
  let leaseLostNotified = false;

  const pagehideListener = () => {
    releaseStation().catch(() => {});
  };

  function bindPagehide(): void {
    if (pagehideBound || !eventTarget) return;
    try {
      eventTarget.addEventListener('pagehide', pagehideListener);
      pagehideBound = true;
    } catch {
      // Môi trường không hỗ trợ addEventListener.
    }
  }

  function unbindPagehide(): void {
    if (!pagehideBound || !eventTarget) return;
    try {
      eventTarget.removeEventListener('pagehide', pagehideListener);
    } catch {
      // Bỏ qua.
    }
    pagehideBound = false;
  }

  function persistSeq(seq: number): void {
    lastSeq = seq;
    writeStoredSeq(storage, storageKey, seq);
  }

  async function ensureSignedIn(): Promise<void> {
    if (auth.currentUser) return;
    if (!config.credentials) return;
    if (signInPromise) return signInPromise;
    const credentials = config.credentials;
    signInPromise = (async () => {
      try {
        if ('anonymous' in credentials) {
          await signInAnonymously(auth);
        } else {
          await signInWithEmailAndPassword(auth, credentials.email, credentials.password);
        }
      } catch (error) {
        throw mapError(error);
      } finally {
        signInPromise = null;
      }
    })();
    return signInPromise;
  }

  async function getIdToken(): Promise<string | undefined> {
    try {
      await ensureSignedIn();
    } catch {
      return undefined;
    }
    if (!auth.currentUser) return undefined;
    try {
      return await auth.currentUser.getIdToken();
    } catch {
      return undefined;
    }
  }

  async function request<T>(input: RequestInput): Promise<T> {
    const base = (config.apiBaseUrl ?? env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');
    const path = input.path.startsWith('http') ? input.path : `${base}${input.path.startsWith('/') ? '' : '/'}${input.path}`;
    const headers: Record<string, string> = {};
    if (input.body !== undefined) headers['Content-Type'] = 'application/json';
    const token = input.token ?? await getIdToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    let response: Response;
    try {
      response = await fetchImpl(path, {
        method: input.method,
        headers,
        body: input.body === undefined ? undefined : JSON.stringify(input.body),
        signal: input.signal,
      });
    } catch (error) {
      const aborted = abortError(input.signal);
      if (aborted) throw aborted;
      throw new ApiError(0, 'NETWORK_ERROR', 'Không kết nối được API.', {
        cause: error instanceof Error ? error.message : String(error),
      });
    }
    const text = await response.text().catch(() => '');
    let payload: unknown = undefined;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = text;
      }
    }
    if (!response.ok) {
      const body = asRecord(payload);
      const err = asRecord(body.error ?? body);
      const code = asString(err.code) ?? `HTTP_${response.status}`;
      const message = asString(err.message) ?? `Yêu cầu thất bại (HTTP ${response.status}).`;
      throw new ApiError(response.status, code, message, err.detail);
    }
    return payload as T;
  }

  async function readMedia(path: string, options: { token?: string; signal?: AbortSignal } = {}): Promise<Blob> {
    const base = (config.mediaBaseUrl ?? config.apiBaseUrl ?? '').replace(/\/$/, '');
    const url = path.startsWith('http') ? path : `${base}${path.startsWith('/') ? '' : '/'}${path}`;
    const headers: Record<string, string> = {};
    const token = options.token ?? await getIdToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    let response: Response;
    try {
      response = await fetchImpl(url, { method: 'GET', headers, signal: options.signal });
    } catch (error) {
      const aborted = abortError(options.signal);
      if (aborted) throw aborted;
      throw new ApiError(0, 'NETWORK_ERROR', 'Không tải được media.', {
        cause: error instanceof Error ? error.message : String(error),
      });
    }
    if (!response.ok) {
      const code = response.status === 404 ? 'NOT_FOUND' : `HTTP_${response.status}`;
      throw new ApiError(response.status, code, `Không tải được media (HTTP ${response.status}).`);
    }
    return response.blob();
  }

  // ---------- Snapshot ----------

  async function getRtdb(path: string): Promise<unknown> {
    try {
      const snapshot = await rtdbGetOnce(ref(database, path));
      metrics.rtdbReads += 1;
      const value = snapshot.val();
      metrics.rtdbBytesDownloaded += utf8Bytes(value);
      return value;
    } catch (error) {
      throw mapError(error);
    }
  }

  async function setRtdb(path: string, value: unknown): Promise<void> {
    await rtdbSet(ref(database, path), value);
    metrics.rtdbWrites += 1;
  }

  async function readLastSeqFromEvents(): Promise<number | null> {
    try {
      const q = query(collection(firestore, 'events'), orderBy('seq', 'desc'), limit(1));
      const snapshot = await getDocs(q);
      metrics.firestoreReads += Math.max(1, snapshot.docs.length);
      if (snapshot.docs.length === 0) return null;
      const data = snapshot.docs[0].data() as Record<string, unknown>;
      const seq = Number(data.seq_max ?? data.seq ?? snapshot.docs[0].id);
      return Number.isFinite(seq) && seq >= 0 ? seq : 0;
    } catch (error) {
      throw mapError(error);
    }
  }

  interface LiveFeed {
    summary: LiveSummary | null;
    events: LiveEventSummary[];
    last_seq: number;
  }

  async function fetchLiveFeed(signal?: AbortSignal): Promise<LiveFeed> {
    const base = (config.apiBaseUrl ?? env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');
    const url = `${base}/api/live`;
    let response: Response;
    try {
      response = await fetchImpl(url, { method: 'GET', signal });
    } catch (error) {
      const aborted = abortError(signal);
      if (aborted) throw aborted;
      throw new ApiError(0, 'NETWORK_ERROR', 'Không gọi được /api/live.', {
        cause: error instanceof Error ? error.message : String(error),
      });
    }
    const text = await response.text().catch(() => '');
    let payload: unknown = null;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = null;
      }
    }
    if (!response.ok) {
      throw new ApiError(response.status, `HTTP_${response.status}`, `GET /api/live thất bại (HTTP ${response.status}).`);
    }
    const body = asRecord(payload);
    const summary = normalizeLiveSummary(body.summary);
    const events = liveEventList(body.events);
    const rawLast = Number(body.last_seq);
    const lastSeq = Number.isFinite(rawLast) && rawLast > 0
      ? Math.floor(rawLast)
      : Math.max(summary?.last_seq ?? 0, events.length ? events[events.length - 1].seq : 0);
    return { summary, events, last_seq: lastSeq };
  }

  async function readCounters(): Promise<ViolationCounters | null> {
    try {
      const states = VIOLATION_LIFECYCLE.states;
      const violations = collection(firestore, 'violations');
      const countStatus = async (statusId: string): Promise<number> => {
        const snapshot = await getCountFromServer(query(violations, where('status', '==', statusId)));
        metrics.firestoreReads += 1;
        return asNumber((snapshot.data() as { count?: number }).count, 0);
      };
      const readAggregate = async (promise: Promise<{ data: () => unknown }>): Promise<number> => {
        const snapshot = await promise;
        metrics.firestoreReads += 1;
        return asNumber((snapshot.data() as { total?: number }).total, 0);
      };
      const countValues = await Promise.all(states.map(state => countStatus(state.id)));
      const byStatus: Record<string, number> = {};
      const byId: Record<string, number> = {};
      states.forEach((state, index) => {
        const value = countValues[index];
        byId[state.id] = value;
        if (value > 0) byStatus[state.id] = value;
      });
      const dueStatuses = states.filter(state => state.paymentAllowed).map(state => state.id);
      const pointStatuses = states.filter(state => state.pointsDeducted).map(state => state.id);
      const terminalStatuses = states.filter(state => state.terminal).map(state => state.id);
      // Chỉ count() và sum('fine_vnd')/sum('points') đã chuẩn hoá khi ghi: số lượt đọc cố định
      // (12 truy vấn tổng hợp), không phụ thuộc số bản ghi và không tải danh sách vi phạm.
      const [totalAmountRaw, dueAmountRaw, paidAmountRaw, pointsRaw] = await Promise.all([
        pointStatuses.length
          ? readAggregate(getAggregateFromServer(query(violations, where('status', 'in', pointStatuses)), { total: firestoreSum('fine_vnd') }))
          : Promise.resolve(0),
        dueStatuses.length
          ? readAggregate(getAggregateFromServer(query(violations, where('status', 'in', dueStatuses)), { total: firestoreSum('fine_vnd') }))
          : Promise.resolve(0),
        readAggregate(getAggregateFromServer(query(violations, where('status', '==', 'paid')), { total: firestoreSum('fine_vnd') })),
        pointStatuses.length
          ? readAggregate(getAggregateFromServer(query(violations, where('status', 'in', pointStatuses)), { total: firestoreSum('points') }))
          : Promise.resolve(0),
      ]);
      const sumById = (ids: string[]) => ids.reduce((total, id) => total + (byId[id] ?? 0), 0);
      const maxPoints = VIOLATION_LIFECYCLE.licensePointsMax;
      const totalAmount = Math.max(0, totalAmountRaw);
      const dueAmount = Math.max(0, dueAmountRaw);
      const paidAmount = Math.max(0, paidAmountRaw);
      const used = Math.max(0, pointsRaw);
      return {
        due: sumById(dueStatuses),
        pendingReview: byId[VIOLATION_LIFECYCLE.initialState] ?? 0,
        completed: sumById(terminalStatuses),
        totalAmount,
        dueAmount,
        paidAmount,
        licensePointsUsed: used,
        licensePointsRemaining: Math.max(0, maxPoints - used),
        licensePointsMax: maxPoints,
        byStatus,
      };
    } catch (error) {
      if (isPermissionDenied(error)) return null;
      throw mapError(error);
    }
  }

  function buildJunctions(liveRaw: unknown): JunctionState[] {
    const live = asRecord(liveRaw);
    return CLUSTERS.map(cluster => {
      let state: Record<string, unknown> | null = null;
      const candidates = [cluster.id, ...cluster.junctionIds];
      for (const key of candidates) {
        const value = live[key];
        if (value && typeof value === 'object' && !Array.isArray(value)) {
          state = value as Record<string, unknown>;
          break;
        }
      }
      if (!state) {
        for (const value of Object.values(live)) {
          const candidate = asRecord(value);
          if (asString(candidate.junction_id) === cluster.id) {
            state = candidate;
            break;
          }
        }
      }
      const decision = state ? normalizeDecision(state.decision ?? state.last_decision ?? null) : null;
      return {
        junction_id: cluster.id,
        node_ids: [...cluster.junctionIds],
        label: cluster.name,
        phase: state ? asString(state.phase) : null,
        group: state && typeof state.group === 'number' ? state.group : null,
        decision,
      };
    });
  }

  function buildKpi(liveRaw: unknown): KpiState {
    const raw = asRecord(liveRaw);
    return {
      wait_avg_s: asNumber(raw.wait_avg_s, 0),
      queue_max: asNumber(raw.queue_max, 0),
      flow_per_min: asNumber(raw.flow_per_min, 0),
      trips_completed: asNumber(raw.trips_completed, 0),
      admission_wait: asNumber(raw.admission_wait, 0),
      recoveries: asNumber(raw.recoveries, 0),
      updated_at: asString(raw.updated_at),
    };
  }

  function buildSimulation(liveRaw: unknown): SimulationState {
    const raw = asRecord(liveRaw);
    return {
      seed: typeof raw.seed === 'number' ? raw.seed : null,
      scenario: asString(raw.scenario),
      mode: raw.mode === 'smart' ? 'smart' : 'fixed',
      t_sim: asNumber(raw.t_sim, 0),
      paused: raw.paused === true,
    };
  }

  function buildRoutes(liveRaw: unknown): RouteState[] {
    const list = Array.isArray(liveRaw) ? liveRaw : Object.values(asRecord(liveRaw));
    return list
      .map(item => asRecord(item))
      .filter(item => Object.keys(item).length > 0)
      .map(item => ({
        vehicle_id: asString(item.vehicle_id) ?? '',
        origin: asString(item.origin) ?? '',
        destination: asString(item.destination) ?? '',
        junction_ids: asStringArray(item.junction_ids),
        state: asString(item.state) ?? 'planned',
        reason_code: asString(item.reason_code),
      }));
  }

  function buildCameras(liveRaw: unknown): CameraState[] {
    const live = asRecord(liveRaw);
    return CAMERAS.map(camera => {
      const junctionId = CLUSTER_BY_NODE.get(camera.junction_id) ?? camera.junction_id;
      const state = asRecord(live[camera.camera_id]);
      const frameId = asString(state.frame_id);
      return {
        camera_id: camera.camera_id,
        junction_id: junctionId,
        label: camera.label,
        frame_id: frameId,
        source: asString(state.source) ?? (frameId ? 'live' : 'sample'),
        status: asString(state.status) ?? (frameId ? 'ready' : 'missing'),
        captured_at: asString(state.captured_at),
        width: typeof state.width === 'number' ? state.width : null,
        height: typeof state.height === 'number' ? state.height : null,
      };
    });
  }

  function recordLease(value: unknown): LeaseRef | null {
    const raw = asRecord(value);
    if (typeof raw.holder !== 'string' || typeof raw.expires_at !== 'number') return null;
    const lease: LeaseRef = { holder: raw.holder, expires_at: raw.expires_at };
    if (typeof raw.tab_id === 'string') lease.tab_id = raw.tab_id;
    return lease;
  }

  function leaseOwnedBy(raw: Record<string, unknown>, holderUid: string): boolean {
    return typeof raw.holder === 'string' && raw.holder === holderUid
      && typeof raw.tab_id === 'string' && raw.tab_id === holderId;
  }

  function buildStation(liveRaw: unknown, leaseRaw: unknown): StationState {
    const live = asRecord(liveRaw);
    const lease = recordLease(leaseRaw);
    const nowMs = now();
    const lastSeen = asString(live.last_seen_at);
    if (lease && lease.expires_at > nowMs) {
      return {
        status: 'active',
        id: asString(live.id) ?? lease.holder,
        last_seen_at: lastSeen,
        lease: { holder: lease.holder, expires_at: lease.expires_at },
      };
    }
    if (lease || Object.keys(live).length > 0) {
      return {
        status: 'stale',
        id: asString(live.id) ?? lease?.holder ?? null,
        last_seen_at: lastSeen,
        lease: lease ? { holder: lease.holder, expires_at: lease.expires_at } : null,
      };
    }
    return { status: 'missing', id: null, last_seen_at: null, lease: null };
  }

  // Chỉ tiến con trỏ seq; snapshot có maxSeq nhỏ hơn mốc đã lưu KHÔNG bị coi là reset (M1-LIVE-FIX).
  function applySnapshotSeq(maxSeq: number): void {
    if (!Number.isFinite(maxSeq) || maxSeq < 0) return;
    const previous = lastSeq ?? readStoredSeq(storage, storageKey);
    if (previous === null || maxSeq >= previous) persistSeq(maxSeq);
  }

  function isAnonymousViewer(): boolean {
    if (config.credentials && 'anonymous' in config.credentials) return true;
    const user = auth.currentUser as (typeof auth.currentUser & { isAnonymous?: boolean }) | null;
    return user?.isAnonymous === true;
  }

  async function snapshotLite(signal?: AbortSignal): Promise<Snapshot> {
    const feed = await fetchLiveFeed(signal);
    const aborted = abortError(signal);
    if (aborted) throw aborted;
    const maxSeq = feed.last_seq;
    applySnapshotSeq(maxSeq);
    return {
      snapshot_version: TRANSPORT_SNAPSHOT_VERSION,
      revision: maxSeq,
      build_id: buildId,
      last_seq: maxSeq,
      station: buildStation({}, null),
      simulation: buildSimulation({}),
      junctions: buildJunctions({}),
      kpi: buildKpi({}),
      routes: [],
      cameras: buildCameras({}),
      counters: feed.summary ? countersFromLiveSummary(feed.summary) : null,
    };
  }

  async function snapshot(options: { signal?: AbortSignal } = {}): Promise<Snapshot> {
    const aborted = abortError(options.signal);
    if (aborted) throw aborted;
    try {
      if (liteMode) return await snapshotLite(options.signal);
      await ensureSignedIn();
      const [
        liveSummaryRaw,
        liveJunctions,
        liveKpi,
        liveCameras,
        liveStation,
        liveSimulation,
        liveRoutes,
        leaseRaw,
      ] = await Promise.all([
        getRtdb(LIVE_SUMMARY_PATH),
        getRtdb('live/junctions'),
        getRtdb('live/kpi'),
        getRtdb('live/cameras'),
        getRtdb('live/station'),
        getRtdb('live/simulation'),
        getRtdb('live/routes'),
        getRtdb(STATION_LEASE_PATH),
      ]);
      const abortedAfter = abortError(options.signal);
      if (abortedAfter) throw abortedAfter;
      const summary = normalizeLiveSummary(liveSummaryRaw);
      let counters: ViolationCounters | null;
      let maxSeq: number;
      if (summary) {
        // Người xem đọc live/summary trên RTDB (1 lượt đọc), không chạm count()/sum() Firestore.
        counters = countersFromLiveSummary(summary);
        maxSeq = summary.last_seq;
      } else if (isAnonymousViewer()) {
        // Người xem ẩn danh không đọc Firestore lượt nào, kể cả cold path khi live/summary thiếu:
        // lấy summary/seq qua GET /api/live thay vì count()/sum() (M1-LIVE-FIX, QUOTA-01).
        const feed = await fetchLiveFeed(options.signal);
        counters = feed.summary ? countersFromLiveSummary(feed.summary) : null;
        maxSeq = feed.last_seq;
      } else {
        // live/summary thiếu và là tài khoản vận hành/công dân: dùng truy vấn tổng hợp.
        const [lastSeqFromEvents, firestoreCounters] = await Promise.all([
          readLastSeqFromEvents(),
          readCounters(),
        ]);
        counters = firestoreCounters;
        maxSeq = lastSeqFromEvents ?? 0;
      }
      applySnapshotSeq(maxSeq);
      const kpi = buildKpi(liveKpi);
      const liveKpiRecord = asRecord(liveKpi);
      const revision = typeof liveKpiRecord.revision === 'number' ? liveKpiRecord.revision : maxSeq;
      return {
        snapshot_version: TRANSPORT_SNAPSHOT_VERSION,
        revision,
        build_id: buildId,
        last_seq: maxSeq,
        station: buildStation(liveStation, leaseRaw),
        simulation: buildSimulation(liveSimulation),
        junctions: buildJunctions(liveJunctions),
        kpi,
        routes: buildRoutes(liveRoutes),
        cameras: buildCameras(liveCameras),
        counters,
      };
    } catch (error) {
      throw mapError(error);
    }
  }

  // ---------- Events ----------

  function safeListener(sub: EventSubscriber, envelope: EventEnvelope): void {
    try {
      sub.listener(envelope);
    } catch (error) {
      setTimeout(() => {
        throw error;
      }, 0);
    }
  }

  function clearGapTimer(sub: EventSubscriber): void {
    if (sub.gapTimer) {
      clearTimeout(sub.gapTimer);
      sub.gapTimer = null;
    }
  }

  function emitLiveItem(sub: EventSubscriber, item: LiveEventSummary): boolean {
    if (sub.closed || disposed) return false;
    sub.buffer.delete(item.seq);
    for (const seq of [...sub.buffer.keys()]) if (seq <= sub.cursor) sub.buffer.delete(seq);
    if (item.seq <= sub.cursor) return false;
    sub.cursor = item.seq;
    if (lastSeq === null || item.seq > lastSeq) persistSeq(item.seq);
    const envelope = toLiveEnvelope(item);
    if (!topicMatches(envelope.event, sub.topic, envelope.data)) return true;
    safeListener(sub, envelope);
    return true;
  }

  function drainLiveBuffer(sub: EventSubscriber): void {
    if (sub.closed || disposed) return;
    for (;;) {
      const next = sub.buffer.get(sub.cursor + 1);
      if (!next) break;
      sub.buffer.delete(next.seq);
      emitLiveItem(sub, next);
    }
    for (const seq of [...sub.buffer.keys()]) if (seq <= sub.cursor) sub.buffer.delete(seq);
    if (sub.buffer.size === 0) clearGapTimer(sub);
  }

  // Sự kiện đến từ listener realtime: nếu seq lớn hơn con trỏ + 1 thì giữ trong bộ đệm chờ
  // sự kiện còn thiếu, tối đa resyncDelayMs (mặc định 2 s) rồi resync (M1-LIVE-FIX).
  function queueLiveItem(sub: EventSubscriber, item: LiveEventSummary): void {
    if (sub.closed || disposed) return;
    if (item.seq <= sub.cursor) return;
    if (item.seq === sub.cursor + 1) {
      emitLiveItem(sub, item);
      drainLiveBuffer(sub);
      return;
    }
    if (!sub.buffer.has(item.seq)) sub.buffer.set(item.seq, item);
    if (sub.gapTimer) return;
    sub.gapTimer = setTimeout(() => {
      sub.gapTimer = null;
      if (sub.closed || disposed || sub.mode !== 'rtdb') return;
      void restartSubscriber(sub).then(() => {
        if (sub.closed || disposed || !sub.buffer.size) return;
        const minPending = Math.min(...sub.buffer.keys());
        if (minPending > sub.cursor + 1) {
          // Vòng đệm không còn sự kiện thiếu: chấp nhận bỏ khoảng trống và phát phần đã đệm.
          sub.cursor = minPending - 1;
          if (lastSeq === null || sub.cursor > lastSeq) persistSeq(sub.cursor);
        }
        drainLiveBuffer(sub);
      });
    }, resyncDelayMs);
    if (typeof (sub.gapTimer as { unref?: () => void }).unref === 'function') {
      (sub.gapTimer as { unref: () => void }).unref();
    }
  }

  // Danh sách đã sắp xếp (resync/poll): phát theo thứ tự, không chờ khoảng trống đầu kỳ.
  function deliverLiveList(sub: EventSubscriber, items: LiveEventSummary[]): void {
    const sorted = [...items].sort((a, b) => a.seq - b.seq);
    for (const item of sorted) {
      if (sub.closed || disposed) return;
      if (item.seq <= sub.cursor) continue;
      emitLiveItem(sub, item);
    }
    drainLiveBuffer(sub);
  }

  function detachLiveListener(sub: EventSubscriber): void {
    if (sub.unsubscribeRtdb) {
      try {
        sub.unsubscribeRtdb();
      } catch {
        // Bỏ qua.
      }
      sub.unsubscribeRtdb = null;
    }
    if (sub.holdsConnection) {
      sub.holdsConnection = false;
      trackConnection(false);
    }
  }

  function stopPolling(sub: EventSubscriber): void {
    if (sub.pollTimer) {
      clearInterval(sub.pollTimer);
      sub.pollTimer = null;
    }
    sub.pollNow = null;
    sub.pollInFlight = false;
  }

  function startPolling(sub: EventSubscriber): void {
    if (sub.closed || disposed) return;
    detachLiveListener(sub);
    if (sub.mode === 'poll' && sub.pollTimer) return;
    sub.mode = 'poll';
    const pollOnce = async (): Promise<void> => {
      if (sub.closed || disposed || sub.pollInFlight) return;
      sub.pollInFlight = true;
      try {
        const feed = await fetchLiveFeed();
        if (sub.closed || disposed) return;
        const summaryLast = feed.summary?.last_seq ?? 0;
        const eventLast = feed.events.length ? feed.events[feed.events.length - 1].seq : 0;
        const maxSeq = Math.max(feed.last_seq, summaryLast, eventLast);
        if (sub.skipInitialHistory) {
          sub.skipInitialHistory = false;
          sub.pendingStart = false;
          if (maxSeq > sub.cursor) {
            sub.cursor = maxSeq;
            if (lastSeq === null || maxSeq > lastSeq) persistSeq(maxSeq);
          }
        } else if (maxSeq > sub.cursor && maxSeq - sub.cursor > LIVE_EVENTS_LIMIT) {
          // Khoảng hở vượt N: gọi snapshot() một lần rồi mới phát phần còn trong vòng đệm.
          try {
            const snap = await snapshot();
            if (!sub.closed && !disposed && typeof snap.last_seq === 'number' && snap.last_seq > sub.cursor) {
              sub.cursor = snap.last_seq;
              if (lastSeq === null || snap.last_seq > lastSeq) persistSeq(snap.last_seq);
            }
          } catch {
            try {
              const snap = await snapshotLite();
              if (!sub.closed && !disposed && snap.last_seq > sub.cursor) {
                sub.cursor = snap.last_seq;
                if (lastSeq === null || snap.last_seq > lastSeq) persistSeq(snap.last_seq);
              }
            } catch {
              // Không lấy được snapshot; vẫn phát các sự kiện còn trong vòng đệm.
            }
          }
        }
        if (sub.closed || disposed) return;
        sub.pendingStart = false;
        deliverLiveList(sub, feed.events);
      } catch {
        // Giữ nhịp poll, thử lại ở chu kỳ sau (endpoint dự phòng có Cache-Control CDN).
      } finally {
        sub.pollInFlight = false;
      }
    };
    sub.pollNow = () => {
      void pollOnce();
    };
    void pollOnce();
    sub.pollTimer = setInterval(() => {
      void pollOnce();
    }, livePollMs);
    if (typeof (sub.pollTimer as { unref?: () => void }).unref === 'function') {
      (sub.pollTimer as { unref: () => void }).unref();
    }
  }

  function attachLiveListener(sub: EventSubscriber): void {
    if (sub.closed || disposed || sub.mode !== 'rtdb') return;
    detachLiveListener(sub);
    const eventsRef = ref(database, LIVE_EVENTS_PATH);
    try {
      if (!sub.holdsConnection) {
        sub.holdsConnection = true;
        trackConnection(true);
      }
      const unsubscribe = onChildAdded(
        eventsRef,
        snapshot => {
          if (sub.closed || disposed) return;
          const rawValue = snapshot.val();
          const record = asRecord(rawValue);
          const item = buildLiveEventSummary({
            ...record,
            seq: record?.seq ?? Number(snapshot.key),
          });
          if (!item) return;
          metrics.rtdbReads += 1;
          metrics.rtdbBytesDownloaded += utf8Bytes(rawValue);
          queueLiveItem(sub, item);
        },
        () => {
          if (sub.closed || disposed) return;
          // RTDB từ chối kết nối/lỗi quyền: chuyển sang poll GET /api/live mỗi 10 giây.
          startPolling(sub);
        },
      );
      sub.unsubscribeRtdb = () => {
        try {
          unsubscribe();
        } catch {
          // Bỏ qua.
        }
      };
    } catch {
      startPolling(sub);
    }
  }

  function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('RTDB_TIMEOUT')), Math.max(50, ms));
      if (typeof (timer as { unref?: () => void }).unref === 'function') {
        (timer as { unref: () => void }).unref();
      }
      promise.then(
        value => {
          clearTimeout(timer);
          resolve(value);
        },
        error => {
          clearTimeout(timer);
          reject(error);
        },
      );
    });
  }

  async function resyncLiveSubscriber(sub: EventSubscriber): Promise<void> {
    if (sub.closed || disposed) return;
    if (sub.mode === 'poll') {
      sub.pollNow?.();
      return;
    }
    if (sub.resyncing) return;
    sub.resyncing = true;
    try {
      let items: LiveEventSummary[];
      let summaryLast = 0;
      try {
        const [rawEvents, rawSummary] = await withTimeout(
          Promise.all([getRtdb(LIVE_EVENTS_PATH), getRtdb(LIVE_SUMMARY_PATH)]),
          rtdbConnectTimeoutMs,
        );
        if (sub.closed || disposed) return;
        items = liveEventList(rawEvents);
        summaryLast = normalizeLiveSummary(rawSummary)?.last_seq ?? 0;
      } catch {
        if (sub.closed || disposed) return;
        sub.resyncing = false;
        startPolling(sub);
        return;
      }
      const ringMax = items.length ? items[items.length - 1].seq : 0;
      const maxSeq = Math.max(ringMax, summaryLast);
      if (sub.skipInitialHistory) {
        sub.skipInitialHistory = false;
        if (maxSeq > sub.cursor) {
          sub.cursor = maxSeq;
          if (lastSeq === null || maxSeq > lastSeq) persistSeq(maxSeq);
        }
      } else if (maxSeq > sub.cursor && maxSeq - sub.cursor > LIVE_EVENTS_LIMIT) {
        // Khoảng hở vượt N (vòng đệm đã cắt mục cũ): gọi snapshot() một lần.
        try {
          const snap = await snapshot();
          if (!sub.closed && !disposed && typeof snap.last_seq === 'number' && snap.last_seq > sub.cursor) {
            sub.cursor = snap.last_seq;
            if (lastSeq === null || snap.last_seq > lastSeq) persistSeq(snap.last_seq);
          }
        } catch {
          // Snapshot lỗi: vẫn phát phần sự kiện còn trong vòng đệm.
        }
      }
      if (sub.closed || disposed) return;
      sub.pendingStart = false;
      deliverLiveList(sub, items);
      sub.resyncing = false;
      if (!sub.closed && !disposed && sub.mode === 'rtdb') attachLiveListener(sub);
    } catch {
      sub.resyncing = false;
      if (!sub.closed && !disposed) startPolling(sub);
    }
  }

  async function restartSubscriber(sub: EventSubscriber): Promise<void> {
    if (sub.closed || disposed) return;
    if (sub.mode === 'poll') {
      sub.pollNow?.();
      return;
    }
    detachLiveListener(sub);
    sub.resyncing = false;
    await resyncLiveSubscriber(sub);
  }

  function subscribe(listener: (message: EventEnvelope) => void, options: SubscribeOptions = {}): () => void {
    const stored = lastSeq ?? readStoredSeq(storage, storageKey);
    const hasStart = options.sinceSeq !== undefined || stored !== null;
    const initial = options.sinceSeq ?? stored ?? 0;
    const sub: EventSubscriber = {
      listener,
      topic: options.topic,
      cursor: Number.isFinite(initial) && initial >= 0 ? initial : 0,
      closed: false,
      pendingStart: !hasStart,
      skipInitialHistory: !hasStart,
      mode: 'rtdb',
      started: false,
      resyncing: false,
      unsubscribeRtdb: null,
      pollTimer: null,
      pollInFlight: false,
      pollNow: null,
      holdsConnection: false,
      buffer: new Map(),
      gapTimer: null,
    };
    subscribers.add(sub);
    const begin = async (): Promise<void> => {
      if (liteMode) {
        startPolling(sub);
        return;
      }
      if (sub.closed || disposed) return;
      if (!auth.currentUser && config.credentials) {
        try {
          await ensureSignedIn();
        } catch {
          // live/events công khai; lỗi đăng nhập để listener/rules báo.
        }
      }
      if (sub.closed || disposed) return;
      sub.started = true;
      await resyncLiveSubscriber(sub);
    };
    void begin();
    return () => {
      if (sub.closed) return;
      sub.closed = true;
      clearGapTimer(sub);
      sub.buffer.clear();
      detachLiveListener(sub);
      stopPolling(sub);
      subscribers.delete(sub);
    };
  }

  function resync(): void {
    for (const sub of subscribers) {
      if (sub.closed) continue;
      void restartSubscriber(sub);
    }
  }

  // ---------- Station lease ----------

  function stopRenewal(): void {
    if (leaseTimer) {
      clearInterval(leaseTimer);
      leaseTimer = null;
    }
  }

  function notifyLeaseLost(reason: string): void {
    const holder = currentLease?.holder ?? holderId;
    currentLease = null;
    stopRenewal();
    unbindPagehide();
    if (leaseLostNotified) return;
    leaseLostNotified = true;
    try {
      config.onLeaseLost?.({ reason_code: reason, holder });
    } catch {
      // Không để callback người dùng làm gãy luồng lease.
    }
  }

  async function renewLease(): Promise<void> {
    if (!currentLease || disposed) return;
    if (now() >= currentLease.expires_at) {
      notifyLeaseLost('LEASE_EXPIRED');
      return;
    }
    const holderUid = auth.currentUser?.uid;
    if (!holderUid) {
      notifyLeaseLost('LEASE_LOST');
      return;
    }
    try {
      const result = await runTransaction(ref(database, STATION_LEASE_PATH), current => {
        // RTDB gọi updateFn lần đầu với cache cục bộ (có thể null); null thì thử ghi rồi để server
        // chạy lại với dữ liệu thật. Có dữ liệu mà không phải tab này thì huỷ giao dịch.
        if (current !== null && current !== undefined && !leaseOwnedBy(asRecord(current), holderUid)) return;
        return { holder: holderUid, tab_id: holderId, expires_at: now() + ttlMs };
      });
      metrics.rtdbWrites += 1;
      if (!result.committed) {
        notifyLeaseLost('LEASE_LOST');
        return;
      }
      const value = asRecord(result.snapshot.val());
      if (currentLease && typeof value.expires_at === 'number') {
        currentLease = { ...currentLease, expires_at: value.expires_at };
      }
    } catch (error) {
      if (isPermissionDenied(error)) {
        notifyLeaseLost('LEASE_LOST');
        return;
      }
      // Lỗi mạng tạm thời: lần gia hạn sau thử lại; hết hạn thì vòng sau đánh mất lease.
    }
  }

  function startRenewal(): void {
    stopRenewal();
    leaseLostNotified = false;
    leaseTimer = setInterval(() => {
      void renewLease();
    }, renewMs);
    if (typeof (leaseTimer as { unref?: () => void }).unref === 'function') {
      (leaseTimer as { unref: () => void }).unref();
    }
  }

  async function acquireStation(): Promise<StationLease> {
    try {
      await ensureSignedIn();
      const user = auth.currentUser;
      if (!user) {
        throw new ApiError(401, 'UNAUTHENTICATED', 'Cần đăng nhập tài khoản vận hành để giữ lease trạm.');
      }
      if (user.isAnonymous) {
        // PLAN §5: chỉ tài khoản vận hành giữ lease trạm dùng chung; khách anonymous chỉ xem.
        throw new ApiError(
          403,
          'FORBIDDEN',
          'Tài khoản không được giữ lease trạm dùng chung.',
          { anonymous: true },
          'LEASE_REQUIRED',
        );
      }
      const holderUid = user.uid;
      if (currentLease && currentLease.expires_at > now()) {
        return { ...currentLease };
      }
      // Đọc tươi station/lease từ server trước giao dịch: transaction RTDB khởi chạy từ cache cục bộ,
      // cache cũ có thể khiến tab thua huỷ giao dịch cục bộ mãi dù lease trên server đã hết hạn/nhả.
      await rtdbGetOnce(ref(database, STATION_LEASE_PATH));
      metrics.rtdbReads += 1;
      const result = await runTransaction(ref(database, STATION_LEASE_PATH), current => {
        const raw = asRecord(current);
        const nowMs = now();
        const active = typeof raw.holder === 'string' && raw.holder.length > 0
          && typeof raw.expires_at === 'number' && raw.expires_at > nowMs;
        // Security Rules RTDB bắt holder = auth.uid; cùng tài khoản có nhiều tab thì phân biệt bằng tab_id.
        if (active && !leaseOwnedBy(raw, holderUid)) return;
        return { holder: holderUid, tab_id: holderId, expires_at: nowMs + ttlMs };
      });
      metrics.rtdbWrites += 1;
      if (!result.committed) {
        const existing = recordLease(result.snapshot.val());
        throw new ApiError(409, 'LEASE_CONFLICT', 'Trạm đang được tab khác giữ quyền.', existing, 'LEASE_CONFLICT');
      }
      const value = asRecord(result.snapshot.val());
      const expiresAt = typeof value.expires_at === 'number' ? value.expires_at : now() + ttlMs;
      currentLease = {
        holder: typeof value.holder === 'string' ? value.holder : holderUid,
        expires_at: expiresAt,
        renew_every_ms: renewMs,
        ttl_ms: ttlMs,
        tab_id: holderId,
      };
      startRenewal();
      bindPagehide();
      return { ...currentLease };
    } catch (error) {
      if (isPermissionDenied(error)) {
        throw new ApiError(
          403,
          'FORBIDDEN',
          'Tài khoản không được giữ lease trạm dùng chung.',
          undefined,
          'LEASE_REQUIRED',
        );
      }
      throw mapError(error);
    }
  }

  async function releaseStation(): Promise<void> {
    const lease = currentLease;
    stopRenewal();
    unbindPagehide();
    currentLease = null;
    leaseLostNotified = false;
    if (!lease) return;
    const holderUid = auth.currentUser?.uid;
    if (!holderUid) return;
    try {
      await runTransaction(ref(database, STATION_LEASE_PATH), current => {
        if (current !== null && current !== undefined && !leaseOwnedBy(asRecord(current), holderUid)) return;
        // Rules RTDB không cho xoá holder; đẩy expires_at tới hạn ngắn để tab khác chiếm được.
        return { holder: holderUid, tab_id: holderId, expires_at: now() + LEASE_RELEASE_GRACE_MS };
      });
      metrics.rtdbWrites += 1;
    } catch {
      // Nhả lease là best-effort (thường gọi từ pagehide).
    }
  }

  // ---------- Commands ----------

  async function ackCommand(
    commandId: string,
    status: 'applied' | 'rejected',
    extra: Record<string, unknown> = {},
  ): Promise<void> {
    try {
      await ensureSignedIn();
      if (!currentLease || currentLease.expires_at <= now()) {
        throw new ApiError(409, 'LEASE_REQUIRED', 'Cần giữ lease trạm để ack lệnh.', undefined, 'LEASE_REQUIRED');
      }
      const ackPayload = {
        by: currentLease?.holder ?? holderId,
        at: new Date(now()).toISOString(),
        ...(typeof extra.reason_code === 'string' ? { reason_code: extra.reason_code } : {}),
        ...(typeof extra.applied_t_sim === 'number' ? { applied_t_sim: extra.applied_t_sim } : {}),
      };
      // Rules RTDB chỉ cho người giữ lease ghi commands/{id}/status và commands/{id}/ack.
      // Ghi ack trước rồi mới ghi status để listener nhận trạng thái cuối đã có reason_code/applied_t_sim.
      await setRtdb(`commands/${commandId}/ack`, ackPayload);
      await setRtdb(`commands/${commandId}/status`, status);
    } catch (error) {
      throw mapError(error);
    }
  }

  function waitForCommand(
    commandId: string,
    timeoutMs: number,
    startedAt: number,
    initialRaw: Record<string, unknown> | null,
    signal?: AbortSignal,
  ): Promise<CommandResult> {
    return new Promise<CommandResult>((resolve, reject) => {
      let settled = false;
      let expiryReported = false;
      const commandRef = ref(database, `commands/${commandId}`);
      let unsubscribe: (() => void) | null = null;
      let timer: ReturnType<typeof setTimeout> | null = null;
      let visibilityListener: (() => void) | null = null;
      const visibilityTarget = config.eventTarget !== undefined
        ? config.eventTarget
        : ((globalThis as { document?: EventTargetLike }).document ?? null);

      function cleanup(): void {
        if (unsubscribe) {
          try {
            unsubscribe();
          } catch {
            // Bỏ qua.
          }
          unsubscribe = null;
        }
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        if (visibilityListener && visibilityTarget) {
          try {
            visibilityTarget.removeEventListener('visibilitychange', visibilityListener);
          } catch {
            // Bỏ qua.
          }
          visibilityListener = null;
        }
        signal?.removeEventListener('abort', onAbort);
      }

      function reportExpired(): void {
        if (expiryReported) return;
        expiryReported = true;
        // Tự đánh expired ở client thì gọi GET /api/commands/:id để Function ghi expired trên RTDB.
        void request({ method: 'GET', path: `/api/commands/${encodeURIComponent(commandId)}` }).catch(() => {});
      }

      function finish(result: CommandResult): void {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(result);
      }

      function fail(error: Error): void {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      }

      function deadlineOf(raw: Record<string, unknown> | null): number {
        let deadline = startedAt + timeoutMs;
        if (raw) {
          const createdAt = timeValue(raw.created_at);
          if (createdAt !== null) deadline = Math.min(deadline, createdAt + timeoutMs);
          const expiresAt = timeValue(raw.expires_at);
          if (expiresAt !== null) deadline = Math.min(deadline, expiresAt);
        }
        return deadline;
      }

      function scheduleTimer(raw: Record<string, unknown> | null): void {
        if (timer) clearTimeout(timer);
        const remaining = Math.max(0, deadlineOf(raw) - now());
        timer = setTimeout(() => {
          reportExpired();
          finish({
            command_id: commandId,
            status: 'expired',
            reason_code: COMMAND_EXPIRED_REASON,
            applied_t_sim: null,
          });
        }, remaining);
      }

      function checkExpired(raw: Record<string, unknown> | null): boolean {
        if (now() >= deadlineOf(raw)) {
          reportExpired();
          finish(normalizeCommandResult(raw, commandId, 'expired'));
          return true;
        }
        return false;
      }

      function onAbort(): void {
        const aborted = abortError(signal);
        if (aborted) fail(aborted);
      }
      if (signal?.aborted) {
        onAbort();
        return;
      }
      signal?.addEventListener('abort', onAbort);

      const initialStatus = asString(initialRaw?.status);
      if (initialRaw && (initialStatus === 'applied' || initialStatus === 'rejected' || initialStatus === 'expired')) {
        finish(normalizeCommandResult(initialRaw, commandId));
        return;
      }
      if (checkExpired(initialRaw)) return;
      scheduleTimer(initialRaw);

      if (visibilityTarget) {
        visibilityListener = () => {
          // Tab quay lại sau khi lệnh đã quá hạn 10 giây: kết thúc expired ngay, không nghe tiếp.
          checkExpired(initialRaw);
        };
        try {
          visibilityTarget.addEventListener('visibilitychange', visibilityListener);
        } catch {
          visibilityListener = null;
        }
      }

      unsubscribe = onValue(
        commandRef,
        snap => {
          if (settled) return;
          const raw = asRecord(snap.val());
          if (Object.keys(raw).length > 0) {
            const status = asString(raw.status);
            if (status === 'applied' || status === 'rejected' || status === 'expired') {
              finish(normalizeCommandResult(raw, commandId));
              return;
            }
            const deadline = deadlineOf(raw);
            if (now() >= deadline) {
              reportExpired();
              finish(normalizeCommandResult(raw, commandId, 'expired'));
              return;
            }
            if (!timer) scheduleTimer(raw);
          }
          checkExpired(initialRaw);
        },
        error => {
          if (settled) return;
          if (isPermissionDenied(error)) {
            fail(new ApiError(403, 'FORBIDDEN', 'Không có quyền đọc trạng thái lệnh.'));
            return;
          }
          // Lỗi mạng khi nghe lệnh: giữ hẹn giờ 10 giây để lệnh vẫn hết hạn đúng hạn.
        },
      );
    });
  }

  async function sendCommand(input: CommandInput = {}): Promise<CommandResult> {
    const timeoutMs = input.timeoutMs ?? commandTimeoutMs;
    const startedAt = now();
    const body: Record<string, unknown> = { ...(input.body ?? {}) };
    if (input.command_id && body.command_id === undefined) body.command_id = input.command_id;
    const response = await request<Record<string, unknown>>({
      method: 'POST',
      path: input.path ?? '/api/commands',
      body,
      token: input.token,
      signal: input.signal,
    });
    const rawResponse = asRecord(response);
    const nested = asRecord(rawResponse.command);
    const commandId = asString(rawResponse.command_id) ?? asString(rawResponse.id) ?? asString(nested.command_id);
    if (!commandId) {
      throw new ApiError(502, 'BAD_RESPONSE', 'POST /api/commands không trả command_id.', response);
    }
    const initial: Record<string, unknown> = {
      ...nested,
      ...rawResponse,
      status: asString(rawResponse.status) ?? asString(nested.status) ?? 'pending',
    };
    await ensureSignedIn();
    return waitForCommand(commandId, timeoutMs, startedAt, initial, input.signal);
  }

  // ---------- Auth helpers ----------

  async function signInAnonymous(): Promise<string> {
    try {
      const credential = await signInAnonymously(auth);
      return credential.user.uid;
    } catch (error) {
      throw mapError(error);
    }
  }

  async function signInWithEmail(email: string, password: string): Promise<string> {
    try {
      const credential = await signInWithEmailAndPassword(auth, email, password);
      return credential.user.uid;
    } catch (error) {
      throw mapError(error);
    }
  }

  async function signOutUser(): Promise<void> {
    try {
      await signOut(auth);
    } catch (error) {
      throw mapError(error);
    }
  }

  // ---------- Danh sách Firestore cho cán bộ/công dân đã đăng nhập ----------

  async function list<T = Record<string, unknown>>(input: ListQueryInput): Promise<ListPage<T>> {
    try {
      await ensureSignedIn();
      const requested = Number(input.limit);
      const pageLimit = Number.isFinite(requested) && requested > 0
        ? Math.min(100, Math.floor(requested))
        : 20;
      const defaultField = input.collection === 'events'
        ? 'seq'
        : input.collection === 'violations' ? 'occurred_at' : 'created_at';
      const order = input.orderBy ?? { field: defaultField, direction: input.collection === 'events' ? 'asc' : 'desc' };
      const direction = order.direction === 'asc' ? 'asc' : 'desc';
      const constraints: QueryConstraint[] = [];
      for (const filter of input.where ?? []) {
        constraints.push(where(filter.field, filter.op, filter.value));
      }
      constraints.push(orderBy(order.field, direction));
      let cursorValue: unknown;
      let hasCursor = false;
      if (input.cursor) {
        try {
          const parsed = JSON.parse(input.cursor) as { field?: unknown; value?: unknown };
          if (parsed && parsed.field === order.field) {
            cursorValue = parsed.value;
            hasCursor = true;
          }
        } catch {
          // Con trỏ hỏng: bỏ qua, bắt đầu lại từ trang đầu.
        }
      }
      if (hasCursor) constraints.push(startAfter(cursorValue));
      constraints.push(limit(pageLimit + 1));
      const snapshot = await getDocs(query(collection(firestore, input.collection), ...constraints));
      metrics.firestoreReads += Math.max(1, snapshot.docs.length);
      const hasMore = snapshot.docs.length > pageLimit;
      const pageDocs = snapshot.docs.slice(0, pageLimit);
      const items = pageDocs.map(item => ({ id: item.id, ...item.data() })) as unknown as T[];
      let nextCursor: string | null = null;
      if (hasMore && pageDocs.length) {
        const lastDoc = pageDocs[pageDocs.length - 1];
        const lastData = lastDoc.data() as Record<string, unknown>;
        const value = lastData[order.field];
        if (value !== undefined && value !== null) {
          nextCursor = JSON.stringify({ field: order.field, value });
        }
      }
      return { items, limit: pageLimit, nextCursor, hasMore };
    } catch (error) {
      throw mapError(error);
    }
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    for (const sub of subscribers) {
      sub.closed = true;
      clearGapTimer(sub);
      sub.buffer.clear();
      detachLiveListener(sub);
      stopPolling(sub);
    }
    subscribers.clear();
    stopRenewal();
    unbindPagehide();
    currentLease = null;
    void (async () => {
      try {
        // signOut dừng timer tự làm mới token của Auth SDK; nếu không, tiến trình Node không thoát được.
        await signOut(auth);
      } catch {
        // Bỏ qua.
      }
      try {
        goOffline(database);
      } catch {
        // Bỏ qua.
      }
      try {
        await terminateFirestore(firestore);
      } catch {
        // Bỏ qua.
      }
      try {
        await deleteApp(app);
      } catch {
        // Bỏ qua.
      }
    })();
  }

  return {
    holderId,
    metrics,
    request,
    subscribe,
    readMedia,
    snapshot,
    acquireStation,
    releaseStation,
    sendCommand,
    list,
    ensureSignedIn,
    signInAnonymous,
    signInAnonymously: signInAnonymous,
    signInWithEmail,
    signOutUser,
    currentUid: () => auth.currentUser?.uid ?? null,
    getIdToken,
    resync,
    ackCommand,
    getMetrics: () => ({ ...metrics }),
    appInstance: () => app,
    firestoreInstance: () => firestore,
    databaseInstance: () => database,
    authInstance: () => auth,
    dispose,
  };
}

// ---------- Phiên public ----------

export interface FirebasePublicSessionConfig extends FirebaseTransportConfig {
  /** Số lượt ghi tối đa trong một cửa sổ 60 giây trượt; mặc định 20. */
  maxWritesPerMinute?: number;
}

export async function openPublicSession(config: FirebasePublicSessionConfig = {}): Promise<PublicSession> {
  const maxPerMinute = config.maxWritesPerMinute ?? 20;
  const transport = createFirebaseTransport({ ...config, credentials: { anonymous: true } });
  let uid: string;
  try {
    uid = await transport.signInAnonymous();
  } catch (error) {
    transport.dispose();
    throw error;
  }
  const firestore = transport.firestoreInstance();
  const now = config.now ?? (() => Date.now());
  const windowMs = 60_000;
  const stamps: number[] = [];
  let closed = false;

  async function write(patch: Record<string, unknown>): Promise<PublicSessionWriteResult> {
    if (closed) throw new ApiError(409, 'FORBIDDEN', 'Phiên public đã đóng.');
    const nowMs = now();
    while (stamps.length && nowMs - stamps[0] >= windowMs) stamps.shift();
    if (stamps.length >= maxPerMinute) {
      throw new ApiError(
        429,
        'QUOTA_EXCEEDED',
        'Hết lượt ghi phiên public trong phút này.',
        { max_writes_per_minute: maxPerMinute, writes_in_window: stamps.length },
        'QUOTA_SESSION_LIMIT',
      );
    }
    const data: Record<string, unknown> = {
      ...patch,
      // Rules bắt updatedAt == request.time và cách nhau tối thiểu 2 giây.
      updatedAt: serverTimestamp(),
      writes: stamps.length + 1,
    };
    if (Object.keys(data).length > 32) {
      throw new ApiError(422, 'VALIDATION', 'Tài liệu phiên public vượt quá 32 trường.');
    }
    stamps.push(nowMs);
    try {
      await setDoc(doc(firestore, 'sessions', uid), data, { merge: true });
      transport.metrics.firestoreWrites += 1;
    } catch (error) {
      stamps.pop();
      throw mapError(error);
    }
    return { uid, ok: true, writes: stamps.length, remaining: Math.max(0, maxPerMinute - stamps.length) };
  }

  return {
    uid,
    write,
    close() {
      closed = true;
      transport.dispose();
    },
  };
}
