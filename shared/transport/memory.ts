// Bản trong bộ nhớ của TrafficTransport v2, cùng interface với bản Firebase (M1-TRANSPORT).
// Dùng cho test đơn vị của web và 3D, không gọi mạng. Bộ đếm lấy trực tiếp từ shared/rules/counters
// để giữ cùng ngữ nghĩa với truy vấn count()/sum() của Firestore.
import { CAMERAS, CLUSTERS } from '../gen/catalog.ts';
import { summarizeCounters } from '../rules/counters.ts';
import type { CounterViolation } from '../rules/counters.ts';
import { LIVE_EVENTS_LIMIT, LIVE_POLL_MS } from './budget.ts';
import { liveEventList, normalizeLiveSummary } from './live.ts';
import type { LiveEventSummary } from './live.ts';
import {
  ApiError,
  COMMAND_EXPIRED_REASON,
  COMMAND_TIMEOUT_MS,
  LEASE_RENEW_MS,
  LEASE_TTL_MS,
  TRANSPORT_SNAPSHOT_VERSION,
  abortError,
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
  JunctionState,
  KpiState,
  ListPage,
  ListQueryInput,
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

export interface MemoryEventSeed {
  seq?: number;
  event?: string;
  type?: string;
  t?: string;
  at?: string;
  data?: unknown;
}

export interface MemoryTransportOptions {
  snapshot?: Partial<Snapshot>;
  violations?: CounterViolation[];
  events?: MemoryEventSeed[];
  requestHandler?: (input: RequestInput) => Promise<unknown> | unknown;
  media?: Record<string, Blob | (() => Blob | Promise<Blob>)>;
  now?: () => number;
  holderId?: string;
  storage?: StorageLike | null;
  storageKey?: string;
  eventTarget?: EventTargetLike | null;
  leaseRenewMs?: number;
  leaseTtlMs?: number;
  commandTimeoutMs?: number;
  metrics?: TransportMetrics;
  onLeaseLost?: (event: { reason_code: string; holder: string }) => void;
  lite?: boolean;
  livePollMs?: number;
  /** Thời gian chờ tối đa khi thiếu seq trước khi bỏ khoảng trống và phát phần đã đệm; mặc định 2000 ms. */
  resyncDelayMs?: number;
}

export interface MemoryTransport extends TrafficTransport {
  readonly holderId: string;
  readonly metrics: TransportMetrics;
  emit(event: string, data?: unknown, options?: { seq?: number; t?: string }): EventEnvelope;
  ackCommand(
    commandId: string,
    status: 'applied' | 'rejected',
    extra?: { reason_code?: string; applied_t_sim?: number },
  ): CommandResult;
  autoAckNextCommand(status: 'applied' | 'rejected', extra?: { reason_code?: string; applied_t_sim?: number }): void;
  setViolations(violations: CounterViolation[]): void;
  setMedia(path: string, blob: Blob): void;
  setOffline(offline: boolean): void;
  resync(): void;
  getMetrics(): TransportMetrics;
  dispose(): void;
}

interface MemorySubscriber {
  listener: (message: EventEnvelope) => void;
  topic?: string;
  cursor: number;
  closed: boolean;
  scheduled: boolean;
  skipInitialHistory: boolean;
  pollTimer: ReturnType<typeof setInterval> | null;
  pollInFlight: boolean;
  pollNow: (() => void) | null;
  buffer: Map<number, EventEnvelope>;
  gapTimer: ReturnType<typeof setTimeout> | null;
}

interface MemoryCommandRecord extends Record<string, unknown> {
  command_id: string;
  status: string;
  created_at: number;
  expires_at: number;
}

function clone<T>(value: T): T {
  return value === undefined ? value : JSON.parse(JSON.stringify(value)) as T;
}

function defaultMetric(): TransportMetrics {
  return {
    firestoreReads: 0,
    firestoreWrites: 0,
    rtdbReads: 0,
    rtdbWrites: 0,
    rtdbBytesDownloaded: 0,
    rtdbConnectionsPeak: 0,
  };
}

function defaultJunctions(): JunctionState[] {
  return CLUSTERS.map(cluster => ({
    junction_id: cluster.id,
    node_ids: [...cluster.junctionIds],
    label: cluster.name,
    phase: null,
    group: null,
    decision: null,
  }));
}

function defaultCameras(): CameraState[] {
  return CAMERAS.map(camera => ({
    camera_id: camera.camera_id,
    junction_id: camera.junction_id,
    label: camera.label,
    frame_id: null,
    source: 'sample',
    status: 'missing',
    captured_at: null,
    width: null,
    height: null,
  }));
}

function defaultKpi(): KpiState {
  return {
    wait_avg_s: 0,
    queue_max: 0,
    flow_per_min: 0,
    trips_completed: 0,
    admission_wait: 0,
    recoveries: 0,
    updated_at: null,
  };
}

function defaultSimulation(): SimulationState {
  return { seed: null, scenario: null, mode: 'fixed', t_sim: 0, paused: false };
}

export function createMemoryTransport(options: MemoryTransportOptions = {}): MemoryTransport {
  const now = options.now ?? (() => Date.now());
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  const storageKey = options.storageKey ?? 'smtf:transport:lastSeq:memory';
  const eventTarget = options.eventTarget === undefined ? defaultEventTarget() : options.eventTarget;
  const metrics = options.metrics ?? defaultMetric();
  const holderId = options.holderId ?? randomHolderId();
  const renewMs = options.leaseRenewMs ?? LEASE_RENEW_MS;
  const ttlMs = options.leaseTtlMs ?? LEASE_TTL_MS;
  const commandTimeoutMs = options.commandTimeoutMs ?? COMMAND_TIMEOUT_MS;
  const baseSnapshot = options.snapshot ?? {};

  const events: EventEnvelope[] = [];
  let nextSeq = (baseSnapshot.last_seq ?? 0) + 1;
  let revision = baseSnapshot.revision ?? 0;
  let violations: CounterViolation[] = [...(options.violations ?? [])];
  const media = new Map<string, Blob | (() => Blob | Promise<Blob>)>();
  for (const [path, blob] of Object.entries(options.media ?? {})) media.set(path, blob);

  for (const seed of options.events ?? []) {
    const seq = seed.seq ?? nextSeq;
    const envelope: EventEnvelope = {
      event: seed.event ?? seed.type ?? 'unknown',
      t: seed.t ?? seed.at ?? new Date(now()).toISOString(),
      seq,
      data: clone(seed.data ?? {}),
    };
    events.push(envelope);
    nextSeq = Math.max(nextSeq, seq + 1);
  }
  events.sort((a, b) => a.seq - b.seq);
  if (events.length > LIVE_EVENTS_LIMIT) events.splice(0, events.length - LIVE_EVENTS_LIMIT);

  let lastSeq: number | null = baseSnapshot.last_seq ?? null;
  let currentLease: { holder: string; expires_at: number } | null = null;
  let leaseTimer: ReturnType<typeof setInterval> | null = null;
  let pagehideBound = false;
  let leaseLostNotified = false;
  let offline = false;
  let disposed = false;
  const liteMode = options.lite === true;
  const livePollMs = options.livePollMs ?? LIVE_POLL_MS;
  const resyncDelayMs = options.resyncDelayMs ?? 2000;

  const subscribers = new Set<MemorySubscriber>();
  const commands = new Map<string, MemoryCommandRecord>();
  const waiters = new Map<string, Array<(result: CommandResult) => void>>();
  let commandCounter = 0;
  let autoAck: { status: 'applied' | 'rejected'; extra?: { reason_code?: string; applied_t_sim?: number } } | null = null;

  function persistSeq(seq: number): void {
    lastSeq = seq;
    writeStoredSeq(storage, storageKey, seq);
  }

  function maxEventSeq(): number {
    return events.length ? events[events.length - 1].seq : 0;
  }

  function clearGapTimer(sub: MemorySubscriber): void {
    if (sub.gapTimer) {
      clearTimeout(sub.gapTimer);
      sub.gapTimer = null;
    }
  }

  function deliverEnvelope(sub: MemorySubscriber, envelope: EventEnvelope): void {
    if (sub.closed) return;
    sub.buffer.delete(envelope.seq);
    for (const seq of [...sub.buffer.keys()]) if (seq <= sub.cursor) sub.buffer.delete(seq);
    if (envelope.seq <= sub.cursor) return;
    sub.cursor = envelope.seq;
    if (lastSeq === null || envelope.seq > lastSeq) persistSeq(envelope.seq);
    if (!topicMatches(envelope.event, sub.topic, envelope.data)) return;
    try {
      sub.listener(clone(envelope));
    } catch (error) {
      setTimeout(() => {
        throw error;
      }, 0);
    }
  }

  function drainMemoryBuffer(sub: MemorySubscriber): void {
    if (sub.closed) return;
    for (;;) {
      const next = sub.buffer.get(sub.cursor + 1);
      if (!next) break;
      sub.buffer.delete(next.seq);
      deliverEnvelope(sub, next);
    }
    for (const seq of [...sub.buffer.keys()]) if (seq <= sub.cursor) sub.buffer.delete(seq);
    if (sub.buffer.size === 0) clearGapTimer(sub);
  }

  // Sự kiện realtime lệch thứ tự: đệm tới khi sự kiện thiếu tới, tối đa resyncDelayMs rồi bỏ khoảng trống.
  function queueEnvelope(sub: MemorySubscriber, envelope: EventEnvelope): void {
    if (sub.closed || envelope.seq <= sub.cursor) return;
    if (envelope.seq === sub.cursor + 1) {
      deliverEnvelope(sub, envelope);
      drainMemoryBuffer(sub);
      return;
    }
    if (!sub.buffer.has(envelope.seq)) sub.buffer.set(envelope.seq, envelope);
    if (sub.gapTimer) return;
    sub.gapTimer = setTimeout(() => {
      sub.gapTimer = null;
      if (sub.closed || disposed || !sub.buffer.size) return;
      const minPending = Math.min(...sub.buffer.keys());
      if (minPending > sub.cursor + 1) {
        sub.cursor = minPending - 1;
        if (lastSeq === null || sub.cursor > lastSeq) persistSeq(sub.cursor);
      }
      drainMemoryBuffer(sub);
    }, resyncDelayMs);
    if (typeof (sub.gapTimer as { unref?: () => void }).unref === 'function') {
      (sub.gapTimer as { unref: () => void }).unref();
    }
  }

  function envelopeFromLive(item: LiveEventSummary): EventEnvelope {
    return {
      event: item.type,
      t: item.at,
      seq: item.seq,
      data: {
        ...(item.id !== undefined ? { id: item.id } : {}),
        seq: item.seq, type: item.type, code: item.code, node: item.node, at: item.at,
      },
    };
  }

  function stopPolling(sub: MemorySubscriber): void {
    if (sub.pollTimer) {
      clearInterval(sub.pollTimer);
      sub.pollTimer = null;
    }
    sub.pollInFlight = false;
    sub.pollNow = null;
  }

  function startPolling(sub: MemorySubscriber): void {
    if (sub.closed || disposed || sub.pollTimer) return;
    const pollOnce = async (): Promise<void> => {
      if (sub.closed || disposed || sub.pollInFlight) return;
      sub.pollInFlight = true;
      try {
        const response = await request<Record<string, unknown>>({ method: 'GET', path: '/api/live' });
        if (sub.closed || disposed) return;
        const body = response && typeof response === 'object' ? response : {};
        const summary = normalizeLiveSummary(body.summary);
        const list = liveEventList(body.events);
        const rawLast = Number(body.last_seq);
        const maxSeq = Math.max(
          Number.isFinite(rawLast) && rawLast > 0 ? Math.floor(rawLast) : 0,
          summary?.last_seq ?? 0,
          list.length ? list[list.length - 1].seq : 0,
        );
        if (sub.skipInitialHistory) {
          sub.skipInitialHistory = false;
          if (maxSeq > sub.cursor) {
            sub.cursor = maxSeq;
            if (lastSeq === null || maxSeq > lastSeq) persistSeq(maxSeq);
          }
        } else if (maxSeq > sub.cursor && maxSeq - sub.cursor > LIVE_EVENTS_LIMIT) {
          try {
            const snap = await snapshot();
            if (!sub.closed && typeof snap.last_seq === 'number' && snap.last_seq > sub.cursor) {
              sub.cursor = snap.last_seq;
              if (lastSeq === null || snap.last_seq > lastSeq) persistSeq(snap.last_seq);
            }
          } catch {
            // Giữ các sự kiện còn trong vòng đệm.
          }
        }
        for (const item of list) {
          if (sub.closed || disposed) return;
          if (item.seq <= sub.cursor) continue;
          deliverEnvelope(sub, envelopeFromLive(item));
        }
      } catch {
        // Endpoint dự phòng lỗi: thử lại nhịp sau.
      } finally {
        sub.pollInFlight = false;
      }
    };
    sub.pollNow = () => {
      void pollOnce();
    };
    sub.pollTimer = setInterval(() => {
      void pollOnce();
    }, livePollMs);
    if (typeof (sub.pollTimer as { unref?: () => void }).unref === 'function') {
      (sub.pollTimer as { unref: () => void }).unref();
    }
    void pollOnce();
  }

  function scheduleDelivery(sub: MemorySubscriber): void {
    if (sub.closed || disposed || sub.scheduled || offline) return;
    if (liteMode) {
      startPolling(sub);
      return;
    }
    sub.scheduled = true;
    queueMicrotask(() => {
      sub.scheduled = false;
      if (sub.closed || disposed || offline) return;
      const maxSeq = maxEventSeq();
      if (!sub.skipInitialHistory && maxSeq > sub.cursor && maxSeq - sub.cursor > LIVE_EVENTS_LIMIT) {
        // Khoảng hở vượt N: gọi snapshot() một lần rồi đồng bộ tiếp.
        void snapshot().then(snap => {
          if (sub.closed || disposed) return;
          sub.cursor = Math.max(sub.cursor, snap.last_seq);
          scheduleDelivery(sub);
        }).catch(() => {});
        return;
      }
      if (sub.skipInitialHistory) {
        sub.skipInitialHistory = false;
        if (maxSeq > sub.cursor) {
          sub.cursor = maxSeq;
          if (lastSeq === null || maxSeq > lastSeq) persistSeq(maxSeq);
        }
      }
      for (const envelope of events) {
        if (sub.closed) return;
        queueEnvelope(sub, envelope);
      }
    });
  }

  function emit(event: string, data: unknown = {}, options: { seq?: number; t?: string } = {}): EventEnvelope {
    const seq = options.seq ?? nextSeq;
    const envelope: EventEnvelope = {
      event,
      t: options.t ?? new Date(now()).toISOString(),
      seq,
      data: clone(data),
    };
    events.push(envelope);
    events.sort((a, b) => a.seq - b.seq);
    if (events.length > LIVE_EVENTS_LIMIT) events.splice(0, events.length - LIVE_EVENTS_LIMIT);
    nextSeq = Math.max(nextSeq, seq + 1);
    revision += 1;
    if (!offline) {
      for (const sub of subscribers) scheduleDelivery(sub);
    }
    return clone(envelope);
  }

  function subscribe(listener: (message: EventEnvelope) => void, subscribeOptions: SubscribeOptions = {}): () => void {
    const stored = lastSeq ?? readStoredSeq(storage, storageKey);
    const hasStart = subscribeOptions.sinceSeq !== undefined || stored !== null;
    const start = subscribeOptions.sinceSeq ?? stored ?? 0;
    const sub: MemorySubscriber = {
      listener,
      topic: subscribeOptions.topic,
      cursor: Number.isFinite(start) && start >= 0 ? start : 0,
      closed: false,
      scheduled: false,
      skipInitialHistory: !hasStart,
      pollTimer: null,
      pollInFlight: false,
      pollNow: null,
      buffer: new Map(),
      gapTimer: null,
    };
    subscribers.add(sub);
    scheduleDelivery(sub);
    return () => {
      if (sub.closed) return;
      sub.closed = true;
      clearGapTimer(sub);
      sub.buffer.clear();
      stopPolling(sub);
      subscribers.delete(sub);
    };
  }

  function resync(): void {
    for (const sub of subscribers) {
      if (sub.closed) continue;
      if (liteMode) {
        sub.pollNow?.();
        continue;
      }
      sub.skipInitialHistory = false;
      scheduleDelivery(sub);
    }
  }

  function setOffline(value: boolean): void {
    offline = value;
    if (!offline) {
      for (const sub of subscribers) scheduleDelivery(sub);
    }
  }

  function buildStation(): StationState {
    const baseStation = baseSnapshot.station;
    if (currentLease && currentLease.expires_at > now()) {
      return {
        status: 'active',
        id: baseStation?.id ?? currentLease.holder,
        last_seen_at: baseStation?.last_seen_at ?? null,
        lease: { holder: currentLease.holder, expires_at: currentLease.expires_at },
      };
    }
    if (currentLease) {
      return {
        status: 'stale',
        id: baseStation?.id ?? currentLease.holder,
        last_seen_at: baseStation?.last_seen_at ?? null,
        lease: { holder: currentLease.holder, expires_at: currentLease.expires_at },
      };
    }
    return baseStation ? clone(baseStation) : { status: 'missing', id: null, last_seen_at: null, lease: null };
  }

  async function snapshot(snapshotOptions: { signal?: AbortSignal } = {}): Promise<Snapshot> {
    const aborted = abortError(snapshotOptions.signal);
    if (aborted) throw aborted;
    const maxSeq = Math.max(maxEventSeq(), 0);
    const stored = readStoredSeq(storage, storageKey);
    const previous = lastSeq === null ? stored : (stored === null ? lastSeq : Math.max(lastSeq, stored));
    // Chỉ tiến con trỏ seq; nguồn trả seq nhỏ hơn mốc đã lưu không bị coi là reset (M1-LIVE-FIX).
    if (previous === null || maxSeq >= previous) persistSeq(maxSeq);
    return {
      snapshot_version: baseSnapshot.snapshot_version ?? TRANSPORT_SNAPSHOT_VERSION,
      revision,
      build_id: baseSnapshot.build_id ?? 'memory',
      last_seq: maxSeq,
      station: buildStation(),
      simulation: baseSnapshot.simulation ? clone(baseSnapshot.simulation) : defaultSimulation(),
      junctions: baseSnapshot.junctions ? clone(baseSnapshot.junctions) : defaultJunctions(),
      kpi: baseSnapshot.kpi ? clone(baseSnapshot.kpi) : defaultKpi(),
      routes: baseSnapshot.routes ? clone(baseSnapshot.routes) : [],
      cameras: baseSnapshot.cameras ? clone(baseSnapshot.cameras) : defaultCameras(),
      counters: summarizeCounters(violations),
    };
  }

  async function request<T>(input: RequestInput): Promise<T> {
    if (options.requestHandler) {
      const result = await options.requestHandler(input);
      return clone(result) as T;
    }
    if (input.method === 'POST' && /\/commands$/.test(input.path)) {
      const body = input.body && typeof input.body === 'object' ? (input.body as Record<string, unknown>) : {};
      const commandId = typeof body.command_id === 'string' && body.command_id
        ? body.command_id
        : `cmd-${++commandCounter}`;
      if (!commands.has(commandId)) {
        const createdAt = now();
        const record: MemoryCommandRecord = {
          ...body,
          command_id: commandId,
          status: 'pending',
          created_at: createdAt,
          expires_at: createdAt + commandTimeoutMs,
        };
        commands.set(commandId, record);
      }
      const record = commands.get(commandId)!;
      return clone({
        command_id: commandId,
        status: record.status,
        created_at: record.created_at,
        expires_at: record.expires_at,
      }) as T;
    }
    throw new ApiError(404, 'NOT_FOUND', `Bản trong bộ nhớ không có route ${input.method} ${input.path}.`);
  }

  async function readMedia(path: string, mediaOptions: { token?: string; signal?: AbortSignal } = {}): Promise<Blob> {
    const aborted = abortError(mediaOptions.signal);
    if (aborted) throw aborted;
    const entry = media.get(path);
    if (!entry) throw new ApiError(404, 'NOT_FOUND', 'Không có tệp media trong bộ nhớ.');
    const blob = typeof entry === 'function' ? await entry() : entry;
    return blob;
  }

  function resolveWaiters(commandId: string, result: CommandResult): void {
    const list = waiters.get(commandId);
    if (!list) return;
    waiters.delete(commandId);
    for (const resolve of list) resolve(result);
  }

  function recordResult(record: MemoryCommandRecord): CommandResult {
    const reason = typeof record.reason_code === 'string' ? record.reason_code : null;
    const applied = typeof record.applied_t_sim === 'number' ? record.applied_t_sim : null;
    return {
      command_id: record.command_id,
      status: record.status === 'applied' || record.status === 'rejected' || record.status === 'expired'
        ? record.status
        : 'expired',
      reason_code: record.status === 'expired' ? (reason ?? COMMAND_EXPIRED_REASON) : reason,
      applied_t_sim: applied,
      raw: clone(record),
    };
  }

  function expireCommand(commandId: string): void {
    const record = commands.get(commandId);
    if (!record) return;
    if (record.status !== 'pending') return;
    record.status = 'expired';
    record.reason_code = COMMAND_EXPIRED_REASON;
    resolveWaiters(commandId, recordResult(record));
  }

  function ackCommand(
    commandId: string,
    status: 'applied' | 'rejected',
    extra: { reason_code?: string; applied_t_sim?: number } = {},
  ): CommandResult {
    let record = commands.get(commandId);
    if (!record) {
      const createdAt = now();
      record = { command_id: commandId, status: 'pending', created_at: createdAt, expires_at: createdAt + commandTimeoutMs };
      commands.set(commandId, record);
    }
    if (record.status === 'applied' || record.status === 'rejected' || record.status === 'expired') {
      // Ack terminal tới trễ bị bỏ qua; trả kết quả đã lưu.
      return recordResult(record);
    }
    record.status = status;
    if (extra.reason_code !== undefined) record.reason_code = extra.reason_code;
    if (extra.applied_t_sim !== undefined) record.applied_t_sim = extra.applied_t_sim;
    metrics.rtdbWrites += 1;
    const result = recordResult(record);
    resolveWaiters(commandId, result);
    return result;
  }

  function autoAckNextCommand(
    status: 'applied' | 'rejected',
    extra?: { reason_code?: string; applied_t_sim?: number },
  ): void {
    autoAck = { status, extra };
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
      signal: input.signal,
    });
    const raw = response && typeof response === 'object' ? response : {};
    const commandId = typeof raw.command_id === 'string'
      ? raw.command_id
      : typeof raw.id === 'string'
        ? raw.id
        : '';
    if (!commandId) throw new ApiError(502, 'BAD_RESPONSE', 'POST /api/commands không trả command_id.', response);
    if (!commands.has(commandId)) {
      const createdAt = typeof raw.created_at === 'number' ? raw.created_at : now();
      commands.set(commandId, {
        ...raw,
        command_id: commandId,
        status: typeof raw.status === 'string' ? raw.status : 'pending',
        created_at: createdAt,
        expires_at: typeof raw.expires_at === 'number' ? raw.expires_at : createdAt + commandTimeoutMs,
      });
    }
    const record = commands.get(commandId)!;
    if (autoAck) {
      const pending = autoAck;
      autoAck = null;
      ackCommand(commandId, pending.status, pending.extra);
    }
    if (record.status === 'applied' || record.status === 'rejected' || record.status === 'expired') {
      return recordResult(record);
    }
    const createdAt = typeof record.created_at === 'number' ? record.created_at : startedAt;
    const expiresAt = typeof record.expires_at === 'number' ? record.expires_at : createdAt + timeoutMs;
    const deadline = Math.min(startedAt + timeoutMs, createdAt + timeoutMs, expiresAt);
    if (now() >= deadline) {
      expireCommand(commandId);
      return recordResult(commands.get(commandId)!);
    }
    return new Promise<CommandResult>((resolve, reject) => {
      if (input.signal?.aborted) {
        const aborted = abortError(input.signal);
        reject(aborted ?? new Error('Aborted'));
        return;
      }
      const list = waiters.get(commandId) ?? [];
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      function done(result: CommandResult): void {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        input.signal?.removeEventListener('abort', onAbort);
        resolve(result);
      }
      const entry = (result: CommandResult) => done(result);
      list.push(entry);
      waiters.set(commandId, list);
      timer = setTimeout(() => {
        if (settled) return;
        const current = commands.get(commandId);
        if (current && current.status !== 'pending') {
          done(recordResult(current));
          return;
        }
        expireCommand(commandId);
        done({
          command_id: commandId,
          status: 'expired',
          reason_code: COMMAND_EXPIRED_REASON,
          applied_t_sim: null,
        });
      }, Math.max(0, deadline - now()));
      function onAbort(): void {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        const aborted = abortError(input.signal);
        reject(aborted ?? new Error('Aborted'));
      }
      input.signal?.addEventListener('abort', onAbort);
    });
  }

  const pagehideListener = () => {
    releaseStation().catch(() => {});
  };

  function bindPagehide(): void {
    if (pagehideBound || !eventTarget) return;
    try {
      eventTarget.addEventListener('pagehide', pagehideListener);
      pagehideBound = true;
    } catch {
      // Bỏ qua.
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
      options.onLeaseLost?.({ reason_code: reason, holder });
    } catch {
      // Bỏ qua.
    }
  }

  function startRenewal(): void {
    stopRenewal();
    leaseLostNotified = false;
    leaseTimer = setInterval(() => {
      if (!currentLease) return;
      if (currentLease.holder !== holderId) {
        notifyLeaseLost('LEASE_LOST');
        return;
      }
      if (now() >= currentLease.expires_at) {
        notifyLeaseLost('LEASE_EXPIRED');
        return;
      }
      currentLease.expires_at = now() + ttlMs;
    }, renewMs);
    if (typeof (leaseTimer as { unref?: () => void }).unref === 'function') {
      (leaseTimer as { unref: () => void }).unref();
    }
  }

  async function acquireStation(): Promise<StationLease> {
    const nowMs = now();
    if (currentLease && currentLease.expires_at > nowMs) {
      if (currentLease.holder === holderId) {
        currentLease.expires_at = nowMs + ttlMs;
        return { holder: holderId, expires_at: currentLease.expires_at, renew_every_ms: renewMs, ttl_ms: ttlMs };
      }
      throw new ApiError(
        409,
        'LEASE_CONFLICT',
        'Trạm đang được tab khác giữ quyền.',
        { holder: currentLease.holder, expires_at: currentLease.expires_at },
        'LEASE_CONFLICT',
      );
    }
    currentLease = { holder: holderId, expires_at: nowMs + ttlMs };
    startRenewal();
    bindPagehide();
    return { holder: holderId, expires_at: currentLease.expires_at, renew_every_ms: renewMs, ttl_ms: ttlMs };
  }

  async function releaseStation(): Promise<void> {
    const lease = currentLease;
    stopRenewal();
    unbindPagehide();
    currentLease = null;
    leaseLostNotified = false;
    if (lease && lease.holder === holderId) {
      // Mirror trạng thái đã hết hạn để snapshot thấy stale và tab khác chiếm được ngay.
      currentLease = { holder: holderId, expires_at: now() };
    }
  }

  function compareValues(left: unknown, right: unknown): number {
    if (typeof left === 'number' && typeof right === 'number') return left - right;
    return String(left ?? '').localeCompare(String(right ?? ''));
  }

  function matchesWhere(item: Record<string, unknown>, filter: NonNullable<ListQueryInput['where']>[number]): boolean {
    const value = item[filter.field];
    switch (filter.op) {
      case '==': return value === filter.value;
      case '!=': return value !== filter.value;
      case '<': return compareValues(value, filter.value) < 0;
      case '<=': return compareValues(value, filter.value) <= 0;
      case '>': return compareValues(value, filter.value) > 0;
      case '>=': return compareValues(value, filter.value) >= 0;
      case 'in': return Array.isArray(filter.value) && filter.value.includes(value);
      case 'not-in': return Array.isArray(filter.value) && !filter.value.includes(value);
      case 'array-contains': return Array.isArray(value) && value.includes(filter.value);
      default: return true;
    }
  }

  async function list<T = Record<string, unknown>>(input: ListQueryInput): Promise<ListPage<T>> {
    const requested = Number(input.limit);
    const pageLimit = Number.isFinite(requested) && requested > 0
      ? Math.min(100, Math.floor(requested))
      : 20;
    let source: Array<Record<string, unknown>>;
    if (input.collection === 'events') {
      source = events.map(item => ({
        id: String(item.seq).padStart(4, '0'),
        seq: item.seq,
        type: item.event,
        at: item.t,
        payload: clone(item.data),
      }));
    } else if (input.collection === 'violations') {
      source = violations.map(item => clone(item) as unknown as Record<string, unknown>);
    } else {
      source = [];
    }
    let filtered = source.filter(item => (input.where ?? []).every(filter => matchesWhere(item, filter)));
    const defaultField = input.collection === 'events'
      ? 'seq'
      : input.collection === 'violations' ? 'occurred_at' : 'created_at';
    const order = input.orderBy ?? { field: defaultField, direction: input.collection === 'events' ? 'asc' : 'desc' };
    const direction = order.direction === 'asc' ? 'asc' : 'desc';
    filtered.sort((a, b) => {
      const cmp = compareValues(a[order.field], b[order.field]);
      return direction === 'asc' ? cmp : -cmp;
    });
    if (input.cursor) {
      try {
        const parsed = JSON.parse(input.cursor) as { field?: unknown; value?: unknown };
        if (parsed && parsed.field === order.field) {
          filtered = filtered.filter(item => {
            const cmp = compareValues(item[order.field], parsed.value);
            return direction === 'asc' ? cmp > 0 : cmp < 0;
          });
        }
      } catch {
        // Bỏ qua con trỏ hỏng.
      }
    }
    const hasMore = filtered.length > pageLimit;
    const page = filtered.slice(0, pageLimit);
    const items = page.map(item => ({ id: item.id, ...item })) as unknown as T[];
    let nextCursor: string | null = null;
    if (hasMore && page.length) {
      const last = page[page.length - 1];
      const value = last[order.field];
      if (value !== undefined && value !== null) nextCursor = JSON.stringify({ field: order.field, value });
    }
    return { items, limit: pageLimit, nextCursor, hasMore };
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    for (const sub of subscribers) {
      sub.closed = true;
      clearGapTimer(sub);
      sub.buffer.clear();
      stopPolling(sub);
    }
    subscribers.clear();
    stopRenewal();
    unbindPagehide();
    for (const list of waiters.values()) {
      for (const resolve of list) {
        resolve({ command_id: '', status: 'expired', reason_code: COMMAND_EXPIRED_REASON, applied_t_sim: null });
      }
    }
    waiters.clear();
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
    emit,
    ackCommand,
    autoAckNextCommand,
    setViolations: (value: CounterViolation[]) => {
      violations = [...value];
    },
    setMedia: (path: string, blob: Blob) => {
      media.set(path, blob);
    },
    setOffline,
    resync,
    getMetrics: () => ({ ...metrics }),
    dispose,
  };
}

// Phiên public trong bộ nhớ cho test đơn vị web/3D: cùng giới hạn lượt ghi mỗi phút như bản Firebase.
export interface MemoryPublicSessionConfig {
  uid?: string;
  maxWritesPerMinute?: number;
  now?: () => number;
}

export interface MemoryPublicSession {
  readonly uid: string;
  readonly documents: Map<string, Record<string, unknown>>;
  write(patch: Record<string, unknown>): Promise<PublicSessionWriteResult>;
  close(): void;
}

export function createMemoryPublicSession(config: MemoryPublicSessionConfig = {}): MemoryPublicSession {
  const maxPerMinute = config.maxWritesPerMinute ?? 20;
  const now = config.now ?? (() => Date.now());
  const uid = config.uid ?? `anon-${Math.random().toString(16).slice(2, 10)}`;
  const documents = new Map<string, Record<string, unknown>>();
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
      ...(documents.get(uid) ?? {}),
      ...patch,
      updatedAt: new Date(nowMs).toISOString(),
      writes: stamps.length + 1,
    };
    if (Object.keys(data).length > 32) {
      throw new ApiError(422, 'VALIDATION', 'Tài liệu phiên public vượt quá 32 trường.');
    }
    stamps.push(nowMs);
    documents.set(uid, clone(data));
    return { uid, ok: true, writes: stamps.length, remaining: Math.max(0, maxPerMinute - stamps.length) };
  }

  return {
    uid,
    documents,
    write,
    close() {
      closed = true;
    },
  };
}

