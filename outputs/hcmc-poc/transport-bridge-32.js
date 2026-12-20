// Cầu nối từ trang 3D không bundler sang TrafficTransport v2 (M2-STATION; PLAN-2026-12 §2, §5).
// - Trình duyệt: nạp bản ESM đã đóng gói `vendor/transport-v2-32.js` (sinh bằng scripts/build-transport-esm.mjs).
// - Node (test): nạp trực tiếp `shared/transport/*.ts` (Node 24 type stripping).
// - Có emulator + API (probe) và tài khoản vai trò `station` → bản Firebase; thiếu một trong hai hoặc đăng nhập
//   lỗi → bản `memory` của transport, nhãn "Ngoại tuyến", sim vẫn chạy cục bộ.
// Không chứa tài khoản/mật khẩu trạm: thông tin đăng nhập lấy từ tham số URL, `globalThis.__SMTF_STATION_AUTH__`
// hoặc localStorage (do người vận hành cung cấp). Không dùng `process`.
import { DEFAULT_API_BASE } from './catalog-gen.js?v=1';

export const TRANSPORT_BRIDGE_32_VERSION = 'transport-bridge-32a';
export const STATION_OFFLINE_LABEL = 'Ngoại tuyến';
export const STATION_VIEWING_LABEL = 'Đang xem';
export const STATION_WRITING_LABEL = 'Đang ghi';
export const STATION_BOOTING_LABEL = 'Đang kết nối';
export const STATION_AUTH_STORAGE_KEY_32 = 'smtf:station:auth';
export const STATION_BATCH_PATH_32 = '/api/station/events';
export const STATION_EVENTS_PATH_32 = '/api/station/events';

const LOOPBACK_HOSTS_32 = ['127.0.0.1', 'localhost', '[::1]'];
const DEFAULT_EMULATORS_32 = Object.freeze({ host: '127.0.0.1', auth: 9099, firestore: 8180, database: 9000 });

// Cấu hình API một chỗ (shared/catalog/endpoints.json → DEFAULT_API_BASE qua catalog-gen.js).
// ?api= chỉ nhận máy cục bộ loopback; từ chối máy khác (không gửi token trạm đi nơi khác).
export function resolveApiConfig32(search = '', pageOrigin = (typeof globalThis !== 'undefined' ? globalThis.location?.origin : undefined)) {
  let dockerOrigin = null;
  try {
    const page = new URL(String(pageOrigin));
    if (LOOPBACK_HOSTS_32.includes(page.hostname) && page.port === '8088' && ['http:', 'https:'].includes(page.protocol)) {
      dockerOrigin = page.origin;
    }
  } catch { /* Node/test hoặc trang không có origin */ }
  const defaultApi = dockerOrigin || DEFAULT_API_BASE;
  let params;
  try { params = new URLSearchParams(String(search || '')); } catch { params = new URLSearchParams(''); }
  const raw = params.get('api') || defaultApi;
  let u = null;
  try { u = new URL(raw, defaultApi); } catch { u = null; }
  const ok = !!u && (u.protocol === 'http:' || u.protocol === 'https:') && LOOPBACK_HOSTS_32.includes(u.hostname);
  if (!ok) u = new URL(defaultApi);
  return {
    baseUrl: u.origin,
    wsUrl: `${u.protocol === 'https:' ? 'wss:' : 'ws:'}//${u.host}/ws/v1`,
    fallback: !ok,
  };
}

function readJsonStorage32(storage, key) {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch { return null; }
}

function pickNumber32(value, fallback) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n <= 65535 ? n : fallback;
}

// Đọc toàn bộ cấu hình trạm từ URL / globalThis / localStorage (không hardcode tài khoản).
export function resolveStationConfig32({
  search = (typeof globalThis !== 'undefined' && globalThis.location ? globalThis.location.search : ''),
  pageOrigin = (typeof globalThis !== 'undefined' && globalThis.location ? globalThis.location.origin : undefined),
  globalObj = (typeof globalThis !== 'undefined' ? globalThis : {}),
  storage = null,
  overrides = null,
} = {}) {
  let params;
  try { params = new URLSearchParams(String(search || '')); } catch { params = new URLSearchParams(''); }
  const api = resolveApiConfig32(search, pageOrigin);
  const globalEmu = globalObj && typeof globalObj.__SMTF_EMULATOR__ === 'object' && globalObj.__SMTF_EMULATOR__ ? globalObj.__SMTF_EMULATOR__ : {};
  const host = String(params.get('emuHost') || globalEmu.host || DEFAULT_EMULATORS_32.host);
  const emulators = {
    host,
    auth: pickNumber32(params.get('emuAuth') || globalEmu.auth, DEFAULT_EMULATORS_32.auth),
    firestore: pickNumber32(params.get('emuFirestore') || globalEmu.firestore, DEFAULT_EMULATORS_32.firestore),
    database: pickNumber32(params.get('emuDb') || globalEmu.database, DEFAULT_EMULATORS_32.database),
  };
  const projectId = String(params.get('stationProject') || globalEmu.projectId || globalObj.__SMTF_PROJECT_ID__ || 'demo-smtf');
  const emulatorFlag = params.get('emulator');
  let useEmulator = true;
  if (emulatorFlag === '0' || emulatorFlag === 'false') useEmulator = false;
  if (globalObj && typeof globalObj.__SMTF_USE_EMULATOR__ === 'boolean') useEmulator = globalObj.__SMTF_USE_EMULATOR__;

  let credentials = null;
  const email = params.get('stationEmail') || params.get('station_email');
  const password = params.get('stationPassword') || params.get('station_password');
  if (email && password) credentials = { email, password };
  if (!credentials && globalObj && globalObj.__SMTF_STATION_AUTH__ && typeof globalObj.__SMTF_STATION_AUTH__ === 'object') {
    const candidate = globalObj.__SMTF_STATION_AUTH__;
    if (typeof candidate.email === 'string' && typeof candidate.password === 'string' && candidate.email && candidate.password) {
      credentials = { email: candidate.email, password: candidate.password };
    }
  }
  if (!credentials) {
    const stored = readJsonStorage32(storage, STATION_AUTH_STORAGE_KEY_32);
    if (stored && typeof stored.email === 'string' && typeof stored.password === 'string' && stored.email && stored.password) {
      credentials = { email: stored.email, password: stored.password };
    }
  }
  const base = {
    apiBaseUrl: api.baseUrl,
    wsUrl: api.wsUrl,
    apiFallback: api.fallback,
    useEmulator,
    emulators,
    projectId,
    credentials,
    buildId: String(params.get('buildId') || (globalObj && globalObj.__SMTF_BUILD_ID__) || 'local'),
  };
  return overrides ? { ...base, ...overrides, emulators: { ...base.emulators, ...(overrides.emulators || {}) } } : base;
}

// Gọi thử API health và cổng emulator: phản hồi HTTP bất kỳ cũng tính là reachable.
async function fetchWithTimeout32(fetchImpl, url, timeoutMs) {
  if (typeof fetchImpl !== 'function') return false;
  let controller = null;
  let timer = null;
  try {
    if (typeof AbortController === 'function') {
      controller = new AbortController();
      timer = setTimeout(() => { try { controller.abort(); } catch { /* bỏ qua */ } }, timeoutMs);
    }
    const res = await fetchImpl(url, { method: 'GET', signal: controller ? controller.signal : undefined });
    return !!res;
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function probeStationBackend32(config, {
  fetchImpl = (typeof fetch === 'function' ? fetch : null),
  timeoutMs = 1500,
} = {}) {
  if (typeof fetchImpl !== 'function') return { ok: false, api: false, emulator: false, reason: 'no-fetch' };
  const host = config.emulators.host;
  const healthUrl = `${String(config.apiBaseUrl).replace(/\/$/, '')}/api/health`;
  const emulatorUrl = `http://${host}:${config.emulators.auth}/`;
  const [apiReachable, emulatorReachable] = await Promise.all([
    fetchWithTimeout32(fetchImpl, healthUrl, timeoutMs),
    config.useEmulator ? fetchWithTimeout32(fetchImpl, emulatorUrl, timeoutMs) : Promise.resolve(true),
  ]);
  if (!emulatorReachable) return { ok: false, api: apiReachable, emulator: false, reason: 'emulator-unreachable' };
  if (!apiReachable) return { ok: false, api: false, emulator: true, reason: 'api-unreachable' };
  return { ok: true, api: true, emulator: true, reason: null };
}

let sharedTransportPromise32 = null;
let loadedSharedModule32 = null;

function isBrowserPage32() {
  return typeof window !== 'undefined' && typeof document !== 'undefined'
    && typeof location !== 'undefined' && /^https?:$/.test(location.protocol);
}

// Nạp TrafficTransport v2: bundle ESM trong trình duyệt, TS trực tiếp trong Node (có rơi về memory nếu thiếu SDK).
export function loadSharedTransport32({ preferBundle = null } = {}) {
  if (sharedTransportPromise32) return sharedTransportPromise32;
  const useBundle = preferBundle === null ? isBrowserPage32() : !!preferBundle;
  const target = useBundle
    ? './vendor/transport-v2-32.js?v=1'
    : '../../shared/transport/index.ts';
  sharedTransportPromise32 = import(target).then(mod => {
    loadedSharedModule32 = mod;
    return mod;
  }).catch(async error => {
    if (useBundle) {
      sharedTransportPromise32 = null;
      throw error;
    }
    // Node không có gói firebase: chỉ cần bản memory để chạy ngoại tuyến.
    const memoryUrl = '../../shared/transport/memory.ts';
    const memory = await import(memoryUrl);
    loadedSharedModule32 = memory;
    return memory;
  });
  return sharedTransportPromise32;
}

export function loadedSharedTransport32() {
  return loadedSharedModule32;
}

// Bộ xử lý request cho bản memory (ngoại tuyến): nhận lô ghi vào bộ nhớ, không ném lỗi mạng.
export function createOfflineRequestHandler32({ onBatch = null } = {}) {
  return async input => {
    const method = String(input && input.method || 'GET').toUpperCase();
    const path = String(input && input.path || '');
    if (method === 'POST' && /\/station\/(?:events|batch|violations|heat|frames|metrics)(?:\/|$)/.test(path)) {
      try { if (typeof onBatch === 'function') onBatch(input.body); } catch { /* bỏ qua */ }
      const body = input && input.body && typeof input.body === 'object' ? input.body : {};
      const events = Array.isArray(body.events) ? body.events : [];
      const violations = Array.isArray(body.violations) ? body.violations : [];
      const accepted = events.length || violations.length;
      const items = events.map((event, index) => ({
        id: event && event.violation && event.violation.id ? event.violation.id : `offline-${index + 1}`,
        seq: index + 1,
      }));
      return { ok: true, offline: true, accepted, created: items.length, skipped: [], first_seq: items.length ? 1 : null, last_seq: items.length ? items.length : null, items };
    }
    if (method === 'GET' && /\/health$/.test(path)) return { ok: true, offline: true };
    const ApiErrorCtor = loadedSharedModule32 && loadedSharedModule32.ApiError;
    if (typeof ApiErrorCtor === 'function') throw new ApiErrorCtor(404, 'OFFLINE', 'Ngoại tuyến: không có API.');
    throw new Error('Ngoại tuyến: không có API.');
  };
}

function offlineResult32(shared, config, reason, options = {}) {
  const transport = shared.createMemoryTransport({
    now: options.now,
    storage: options.storage,
    eventTarget: options.eventTarget,
    onLeaseLost: options.onLeaseLost,
    requestHandler: createOfflineRequestHandler32({ onBatch: options.onBatch }),
  });
  return {
    transport,
    mode: 'offline',
    label: STATION_OFFLINE_LABEL,
    reason: reason || 'offline',
    config,
    dispose() { try { transport.dispose(); } catch { /* bỏ qua */ } },
  };
}

// Tạo transport cho trạm: thử Firebase (emulator + API + đăng nhập vai trò station), lỗi/thiếu → memory ngoại tuyến.
export async function createStationTransport32({
  config = null,
  fetchImpl = (typeof fetch === 'function' ? fetch : null),
  storage = null,
  eventTarget = (typeof globalThis !== 'undefined' ? globalThis : null),
  onLeaseLost = null,
  onBatch = null,
  probe = true,
  now = undefined,
  transportFactory = null,
  log = msg => { try { console.warn(msg); } catch { /* bỏ qua */ } },
} = {}) {
  const shared = await loadSharedTransport32();
  const cfg = config || resolveStationConfig32({ storage });
  if (typeof transportFactory === 'function') {
    const custom = await transportFactory({ shared, config: cfg });
    return {
      transport: custom.transport,
      mode: custom.mode || 'online',
      label: custom.label || (custom.mode === 'offline' ? STATION_OFFLINE_LABEL : STATION_VIEWING_LABEL),
      reason: custom.reason || null,
      config: cfg,
      dispose() { try { custom.dispose?.(); } catch { /* bỏ qua */ } },
    };
  }
  let reason = null;
  try {
    if (probe) {
      const p = await probeStationBackend32(cfg, { fetchImpl });
      if (!p.ok) {
        reason = p.reason || 'offline';
        return offlineResult32(shared, cfg, reason, { storage, eventTarget, onLeaseLost, onBatch, now });
      }
    }
    const transport = shared.createFirebaseTransport({
      useEmulator: cfg.useEmulator,
      emulators: cfg.emulators,
      projectId: cfg.projectId,
      apiBaseUrl: cfg.apiBaseUrl,
      credentials: cfg.credentials || undefined,
      buildId: cfg.buildId,
      storage,
      eventTarget,
      onLeaseLost,
      fetch: fetchImpl || undefined,
      now,
    });
    if (cfg.credentials) {
      await transport.signInWithEmail(cfg.credentials.email, cfg.credentials.password);
      const auth = typeof transport.authInstance === 'function' ? transport.authInstance() : null;
      const user = auth && auth.currentUser;
      let claims = null;
      try { claims = user && typeof user.getIdTokenResult === 'function' ? (await user.getIdTokenResult()).claims : null; } catch { claims = null; }
      if (!claims || claims.role !== 'station') {
        try { await transport.signOutUser(); } catch { /* bỏ qua */ }
        try { transport.dispose(); } catch { /* bỏ qua */ }
        throw new Error('Tài khoản đăng nhập không có vai trò station');
      }
    }
    return {
      transport,
      mode: 'online',
      label: null,
      reason: null,
      config: cfg,
      dispose() { try { transport.dispose(); } catch { /* bỏ qua */ } },
    };
  } catch (error) {
    reason = error && error.message ? error.message : 'error';
    try { log(`[station] Firebase không sẵn sàng (${reason}); chạy chế độ ${STATION_OFFLINE_LABEL}.`); } catch { /* bỏ qua */ }
    return offlineResult32(shared, cfg, reason, { storage, eventTarget, onLeaseLost, onBatch, now });
  }
}

// Đọc commands/{id} từ RTDB bằng kết nối Firebase của transport (rules cho auth != null đọc commands).
export async function readCommandFromTransport32(transport, commandId) {
  if (!transport || !commandId) return null;
  const db = typeof transport.databaseInstance === 'function' ? transport.databaseInstance() : null;
  if (!db) return null;
  const path = `commands/${commandId}`;
  try {
    if (loadedSharedModule32 && typeof loadedSharedModule32.readRtdbPath32 === 'function') {
      return await loadedSharedModule32.readRtdbPath32(transport, path);
    }
    const mod = await import('firebase/database');
    const snapshot = await mod.get(mod.ref(db, path));
    return snapshot.val();
  } catch {
    return null;
  }
}

// Ghi một nhánh RTDB qua kết nối Firebase của transport (trạm giữ lease ghi live/segments theo rules).
// Trả true khi đã ghi; false khi bản memory/ngoại tuyến không có RTDB hoặc ghi lỗi (không ném).
export async function writeRtdbPatch32(transport, path, patch, { update = false } = {}) {
  if (!transport) return false;
  try {
    if (typeof transport.writeRtdb === 'function') {
      await transport.writeRtdb(path, patch, { update });
      return true;
    }
  } catch {
    return false;
  }
  const db = typeof transport.databaseInstance === 'function' ? transport.databaseInstance() : null;
  if (!db) return false;
  try {
    if (loadedSharedModule32 && typeof loadedSharedModule32.writeRtdbPath32 === 'function') {
      const ok = await loadedSharedModule32.writeRtdbPath32(transport, path, patch, { update });
      if (ok === false) return false;
      if (transport.metrics && typeof transport.metrics.rtdbWrites === 'number') transport.metrics.rtdbWrites += 1;
      return true;
    }
    const mod = await import('firebase/database');
    if (update) await mod.update(mod.ref(db, path), patch);
    else await mod.set(mod.ref(db, path), patch);
    if (transport.metrics && typeof transport.metrics.rtdbWrites === 'number') transport.metrics.rtdbWrites += 1;
    return true;
  } catch {
    return false;
  }
}

export function stationStatusLabel32({ mode = 'online', role = 'viewer', label = null } = {}) {
  if (label) return label;
  if (mode === 'offline') return STATION_OFFLINE_LABEL;
  if (mode === 'booting') return STATION_BOOTING_LABEL;
  return role === 'writer' ? STATION_WRITING_LABEL : STATION_VIEWING_LABEL;
}
