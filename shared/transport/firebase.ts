// Bản cài đặt TrafficTransport v2 trên Firebase JS SDK (modular): Auth, Firestore, RTDB (M1-TRANSPORT).
// Hợp đồng: CONTRACT-PUBLIC-DEMO §1–§3; PLAN-2026-12 §4–§5.
// - snapshot(): catalog từ shared/catalog + trạng thái sống từ RTDB, bộ đếm vi phạm bằng count()/sum()
//   (một lượt đọc tổng hợp cho mỗi truy vấn, không tải cả danh sách).
// - subscribe(): nghe events theo seq > last; lưu last seq vào bộ nhớ và sessionStorage (bọc try/catch);
//   mất kết nối hoặc listener lỗi thì resync từ seq đã lưu, không lặp sự kiện.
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
  onSnapshot,
  orderBy,
  query,
  setDoc,
  sum as firestoreSum,
  terminate as terminateFirestore,
  where,
} from 'firebase/firestore';
import type { Firestore, Query, QueryConstraint } from 'firebase/firestore';
import {
  connectDatabaseEmulator,
  get as rtdbGetOnce,
  getDatabase,
  goOffline,
  onValue,
  ref,
  runTransaction,
  set as rtdbSet,
} from 'firebase/database';
import type { Database } from 'firebase/database';
import { connectAuthEmulator, getAuth, signInAnonymously, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import type { Auth } from 'firebase/auth';
import { CAMERAS, CLUSTERS, JUNCTIONS, VIOLATION_LIFECYCLE } from '../gen/catalog.ts';
import { fineAmountOf, isDue } from '../rules/counters.ts';
import type { ViolationCounters } from '../rules/counters.ts';
import { licensePointsUsed } from '../rules/penalty.ts';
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
  unsubscribeQuery: (() => void) | null;
  retryTimer: ReturnType<typeof setTimeout> | null;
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
  const holderId = config.holderId ?? randomHolderId();
  const renewMs = config.leaseRenewMs ?? LEASE_RENEW_MS;
  const ttlMs = config.leaseTtlMs ?? LEASE_TTL_MS;
  const commandTimeoutMs = config.commandTimeoutMs ?? COMMAND_TIMEOUT_MS;
  const resyncDelayMs = config.resyncDelayMs ?? 1000;
  const buildId = config.buildId ?? env.VITE_BUILD_ID ?? 'local';

  let lastSeq: number | null = null;
  let disposed = false;
  let signInPromise: Promise<void> | null = null;
  const subscribers = new Set<EventSubscriber>();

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
      return snapshot.val();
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
      const seq = Number(data.seq ?? snapshot.docs[0].id);
      return Number.isFinite(seq) && seq >= 0 ? seq : 0;
    } catch (error) {
      throw mapError(error);
    }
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
      const sumField = async (constraints: QueryConstraint[], field: string): Promise<number> => {
        const q: Query = query(violations, ...constraints);
        const snapshot = await getAggregateFromServer(q, { total: firestoreSum(field) });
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
      // Truy vấn phụ lấy đúng các tài liệu mà tổng lưu sẵn khác cách tính của shared/rules/counters:
      // - SPEED: shared/rules tính lại từ catalog (thiếu số đo tốc độ -> chưa xác minh, 0 đồng/0 điểm),
      //   còn chứng từ có thể lưu sẵn mức phạt theo kịch bản.
      // - penalty.verified = false: khoản chưa xác minh không được tính tiền dù có vnd_min.
      const readCorrectionDocs = async (constraints: QueryConstraint[]): Promise<Record<string, unknown>[]> => {
        const snapshot = await getDocs(query(violations, ...constraints));
        metrics.firestoreReads += Math.max(1, snapshot.docs.length);
        return snapshot.docs.map(item => item.data() as Record<string, unknown>);
      };
      const [totalAmountRaw, dueAmountRaw, paidAmountRaw, pointsRaw, speedDocs, unverifiedDocs] = await Promise.all([
        // Tổng tiền chỉ tính vi phạm còn hiệu lực (pointsDeducted), khớp sumFineAmounts của shared/rules.
        pointStatuses.length ? sumField([where('status', 'in', pointStatuses)], 'penalty.vnd_min') : Promise.resolve(0),
        dueStatuses.length ? sumField([where('status', 'in', dueStatuses)], 'penalty.vnd_min') : Promise.resolve(0),
        sumField([where('status', '==', 'paid')], 'penalty.vnd_min'),
        pointStatuses.length
          ? sumField([where('status', 'in', pointStatuses)], 'penalty.license_deduction_points')
          : Promise.resolve(0),
        readCorrectionDocs([where('violation_code', '==', 'SPEED')]),
        readCorrectionDocs([where('penalty.verified', '==', false)]),
      ]);
      const corrections = new Map<string, Record<string, unknown>>();
      for (const doc of [...speedDocs, ...unverifiedDocs]) {
        const id = typeof doc.id === 'string' && doc.id ? doc.id : null;
        if (id) corrections.set(id, doc);
      }
      let totalDelta = 0;
      let dueDelta = 0;
      let paidDelta = 0;
      let pointsDelta = 0;
      const pointsStateIds = new Set(pointStatuses);
      for (const doc of corrections.values()) {
        const violation = doc as Parameters<typeof fineAmountOf>[0];
        const penalty = asRecord(doc.penalty);
        const storedAmount = asNumber(penalty.vnd_min, 0);
        const sharedAmount = fineAmountOf(violation);
        const status = String(doc.status ?? '');
        if (pointsStateIds.has(status)) totalDelta += sharedAmount - storedAmount;
        if (isDue(violation)) dueDelta += sharedAmount - storedAmount;
        if (status === 'paid') paidDelta += sharedAmount - storedAmount;
        const storedPoints = pointsStateIds.has(status) ? asNumber(penalty.license_deduction_points, 0) : 0;
        const sharedPoints = licensePointsUsed([violation]);
        pointsDelta += sharedPoints - storedPoints;
      }
      const sumById = (ids: string[]) => ids.reduce((total, id) => total + (byId[id] ?? 0), 0);
      const maxPoints = VIOLATION_LIFECYCLE.licensePointsMax;
      const totalAmount = Math.max(0, totalAmountRaw + totalDelta);
      const dueAmount = Math.max(0, dueAmountRaw + dueDelta);
      const paidAmount = Math.max(0, paidAmountRaw + paidDelta);
      const used = Math.max(0, pointsRaw + pointsDelta);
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

  async function snapshot(options: { signal?: AbortSignal } = {}): Promise<Snapshot> {
    const aborted = abortError(options.signal);
    if (aborted) throw aborted;
    try {
      await ensureSignedIn();
      const [
        lastSeqFromEvents,
        counters,
        liveJunctions,
        liveKpi,
        liveCameras,
        liveStation,
        liveSimulation,
        liveRoutes,
        leaseRaw,
      ] = await Promise.all([
        readLastSeqFromEvents(),
        readCounters(),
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
      const maxSeq = lastSeqFromEvents ?? 0;
      const previous = lastSeq ?? readStoredSeq(storage, storageKey);
      const reset = previous !== null && previous > maxSeq;
      persistSeq(maxSeq);
      if (reset) {
        // Nguồn reset: bỏ seq cũ, đồng bộ lại từ snapshot; listener đang chạy nghe tiếp từ mốc mới.
        for (const sub of subscribers) {
          if (sub.closed) continue;
          sub.cursor = maxSeq;
          detachQuery(sub);
          attachSubscriber(sub);
        }
      }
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

  function detachQuery(sub: EventSubscriber): void {
    if (sub.unsubscribeQuery) {
      try {
        sub.unsubscribeQuery();
      } catch {
        // Bỏ qua.
      }
      sub.unsubscribeQuery = null;
    }
    if (sub.retryTimer) {
      clearTimeout(sub.retryTimer);
      sub.retryTimer = null;
    }
  }

  function scheduleRetry(sub: EventSubscriber): void {
    if (sub.closed || disposed) return;
    if (sub.retryTimer) clearTimeout(sub.retryTimer);
    sub.retryTimer = setTimeout(() => {
      sub.retryTimer = null;
      if (sub.closed || disposed) return;
      attachSubscriber(sub);
    }, resyncDelayMs);
    if (typeof (sub.retryTimer as { unref?: () => void }).unref === 'function') {
      (sub.retryTimer as { unref: () => void }).unref();
    }
  }

  function attachSubscriber(sub: EventSubscriber): void {
    if (sub.closed || disposed) return;
    detachQuery(sub);
    const q = query(collection(firestore, 'events'), where('seq', '>', sub.cursor), orderBy('seq'));
    let first = true;
    sub.unsubscribeQuery = onSnapshot(
      q,
      snapshot => {
        if (sub.closed || disposed) return;
        const docs = snapshot.docs
          .map(item => {
            const data = item.data() as Record<string, unknown>;
            const seq = typeof data.seq === 'number' ? data.seq : Number(data.seq ?? item.id);
            return { data, seq };
          })
          .filter(item => Number.isInteger(item.seq) && item.seq > sub.cursor)
          .sort((a, b) => a.seq - b.seq);
        if (first) {
          first = false;
          metrics.firestoreReads += 1 + docs.length;
        } else if (docs.length) {
          metrics.firestoreReads += docs.length;
        }
        for (const item of docs) {
          if (sub.closed || disposed) return;
          if (item.seq <= sub.cursor) continue;
          sub.cursor = item.seq;
          if (lastSeq === null || item.seq > lastSeq) persistSeq(item.seq);
          const envelope = toEnvelope(item.data, item.seq);
          if (!topicMatches(envelope.event, sub.topic, envelope.data)) continue;
          try {
            sub.listener(envelope);
          } catch (error) {
            setTimeout(() => {
              throw error;
            }, 0);
          }
        }
      },
      error => {
        if (sub.closed || disposed) return;
        // Lỗi quyền (chưa đăng nhập/không đủ quyền): dừng thay vì thử lại vô hạn.
        if (isPermissionDenied(error)) return;
        // Listener lỗi: huỷ và nghe lại từ seq đã lưu (dự phòng khi listener lỗi, không phải polling).
        scheduleRetry(sub);
      },
    );
  }

  function subscribe(listener: (message: EventEnvelope) => void, options: SubscribeOptions = {}): () => void {
    const stored = lastSeq ?? readStoredSeq(storage, storageKey);
    const start = options.sinceSeq ?? stored ?? 0;
    const sub: EventSubscriber = {
      listener,
      topic: options.topic,
      cursor: Number.isFinite(start) && start >= 0 ? start : 0,
      closed: false,
      unsubscribeQuery: null,
      retryTimer: null,
    };
    subscribers.add(sub);
    if (!auth.currentUser && config.credentials) {
      ensureSignedIn()
        .then(() => {
          if (!sub.closed) attachSubscriber(sub);
        })
        .catch(() => {
          if (!sub.closed) attachSubscriber(sub);
        });
    } else {
      attachSubscriber(sub);
    }
    return () => {
      if (sub.closed) return;
      sub.closed = true;
      detachQuery(sub);
      subscribers.delete(sub);
    };
  }

  function resync(): void {
    for (const sub of subscribers) {
      if (sub.closed) continue;
      sub.cursor = lastSeq ?? readStoredSeq(storage, storageKey) ?? sub.cursor;
      detachQuery(sub);
      attachSubscriber(sub);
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

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    for (const sub of subscribers) {
      sub.closed = true;
      detachQuery(sub);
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
      updatedAt: new Date(nowMs).toISOString(),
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
