// Client trạm (M2-STATION): nói chuyện qua TrafficTransport v2 (shared/transport qua transport-bridge-32.js).
//   - Gom lô vi phạm: tối đa 20 bản ghi hoặc 2 giây/lô, gửi POST /api/station/events với
//     body `{ events: [{ violation }] }`, thử lại có backoff, không gửi trùng (khoá nhận diện).
//   - Metrics/số liệu đoạn: ghi thẳng RTDB `live/segments` (gộp tối đa mỗi 5 giây), không gọi Function.
//   - Lease: chỉ tab giữ `station/lease` mới ghi và ack lệnh; tab khác chỉ đọc, hiện "Đang xem" + nút "Nhận quyền trạm".
//   - Lệnh: nghe sự kiện `command.created` (hoặc `cmd.*` tương thích), đọc commands/{id} nếu thiếu payload,
//     bỏ qua lệnh quá 10 giây, áp dụng rồi ack `applied`/`rejected` kèm `reason_code`/`applied_t_sim`.
//   - Ngoại tuyến: không có emulator/API → dùng bản `memory` của transport, nhãn "Ngoại tuyến", sim vẫn chạy.
//   - Tài khoản trạm không hardcode: đăng nhập Firebase Auth (emulator) vai trò `station` bằng thông tin
//     cấu hình từ URL/globalThis/localStorage (transport-bridge-32.js).
// Giữ lại `createTransport32` REST/WS cũ cho tương thích test/hợp đồng cũ; không dùng `process`.
import { TRAFFIC_KINDS, createTrafficGeometry31 } from './city-traffic-sim-31.js?v=32c';
import { VMS_IDS as VMS_IDS_32, VMS_TEXT_MAX } from './catalog-gen.js?v=1';
import { createBatchQueue32, BATCH_MAX_RECORDS, BATCH_MAX_AGE_MS } from './station-queue-32.js?v=32b';
import {
  resolveApiConfig32, readCommandFromTransport32, stationStatusLabel32, writeRtdbPatch32,
  STATION_OFFLINE_LABEL, STATION_VIEWING_LABEL, STATION_WRITING_LABEL, STATION_BOOTING_LABEL,
  STATION_BATCH_PATH_32, STATION_EVENTS_PATH_32, STATION_AUTH_STORAGE_KEY_32,
} from './transport-bridge-32.js?v=1';
export { STATION_BATCH_PATH_32, STATION_EVENTS_PATH_32 };
export { VMS_IDS_32, STATION_AUTH_STORAGE_KEY_32 };
export const TRANSPORT_32_VERSION = 'transport-32a';
export const STATION_CLIENT_32_VERSION = 'station-client-32b';
export const STATION_ID_32 = 'STATION-3D-01';
export const HEARTBEAT_S = 15;
export const BACKOFF_MIN_S = 1;
export const BACKOFF_MAX_S = 30;
export const METRICS_S = 5;
export const FRAME_FPS_32 = 2;          // khung stream cho camera đang mở: ≤ 2 fps (≤ 120 req/phút)
export const COMMAND_TIMEOUT_MS_32 = 10000;
export const STATION_TOKEN_KEY_32 = 'smart_station_token_32';
export const METRICS_WRITE_MIN_MS = METRICS_S * 1000;
export const SEGMENTS_RTDB_PATH_32 = 'live/segments';
// Server chỉ nhận id vi phạm khớp mẫu này (M1-LIVE-FIX); id sinh cục bộ luôn bắt đầu bằng VIO-.
export const VIOLATION_ID_PATTERN_32 = /^VIO-[A-Za-z0-9_-]{6,80}$/;
const LOOPBACK_HOSTS_32 = ['127.0.0.1', 'localhost', '[::1]'];
// Trường của ViolationIn được gửi trong events[].violation (mục 4.4 + hợp đồng POST /api/station/events).
// Không gửi trường tiền (fine_vnd, points, penalty, ...) hay trường giao diện (status, review, ...).
const VIOLATION_FIELDS_32 = [
  'violation_code', 'plate', 'plate_format', 'vehicle_class', 'vehicle_color', 'vehicle_id',
  'cycle_id', 'node_id', 'node_osm_id', 'node_label', 'camera_id', 'is_scenario_plate',
  'owner_name', 'owner_phone', 'confidence', 'sim', 'excess_kmh', 'signal', 'occurred_at'
];
const PAYMENT_FIELDS_32 = ['fine_vnd', 'fine_amount_vnd', 'amount_vnd', 'amount', 'points', 'penalty', 'penalty_vnd', 'total_vnd', 'money'];

// Địa chỉ API cấu hình một chỗ (transport-bridge-32.js đọc DEFAULT_API_BASE từ catalog-gen.js).
// ?api= chỉ nhận máy cục bộ loopback; tài khoản trạm không bao giờ gửi tới máy khác.
export function resolveApiBase32(search = '', pageOrigin = (typeof globalThis !== 'undefined' ? globalThis.location?.origin : undefined)) {
  return resolveApiConfig32(search, pageOrigin);
}

export function readStoredToken32(storage) {
  try { return (storage && storage.getItem(STATION_TOKEN_KEY_32)) || null; } catch (e) { return null; }
}
function writeStoredToken32(storage, token) {
  try { if (storage) storage.setItem(STATION_TOKEN_KEY_32, token); } catch (e) { /* chế độ riêng tư: không lưu được */ }
}

// Đăng nhập trạm bằng Firebase Auth (emulator) với vai trò `station` (M2-STATION). Không hardcode tài khoản:
// email/mật khẩu do người gọi truyền vào (từ URL/globalThis/localStorage qua transport-bridge-32.js).
// Từ chối host không phải loopback trước khi làm bất cứ việc gì.
export async function loginStation32({ baseUrl = null, baseUrlOnly = false, email = null, password = null,
  transport = null, storage = null, fetchImpl = globalThis.fetch } = {}) {
  if (baseUrl) {
    const target = new URL(baseUrl);
    if (!LOOPBACK_HOSTS_32.includes(target.hostname) || !['http:', 'https:'].includes(target.protocol)) {
      throw new Error('Tài khoản trạm chỉ dùng trên máy cục bộ');
    }
  }
  if (baseUrlOnly) return null;
  if (!transport || !email || !password) throw new Error('Cần transport Firebase và tài khoản trạm (email/mật khẩu)');
  await transport.signInWithEmail(email, password);
  const auth = typeof transport.authInstance === 'function' ? transport.authInstance() : null;
  const user = auth && auth.currentUser;
  let claims = null;
  try { claims = user && typeof user.getIdTokenResult === 'function' ? (await user.getIdTokenResult()).claims : null; } catch { claims = null; }
  if (!claims || claims.role !== 'station') {
    try { await transport.signOutUser(); } catch { /* bỏ qua */ }
    throw new Error('tài khoản đăng nhập không có vai trò station');
  }
  const token = typeof transport.getIdToken === 'function' ? await transport.getIdToken() : null;
  if (token) writeStoredToken32(storage, token);
  return { uid: user ? user.uid : null, role: 'station', token };
}

export function base64OfDataUrl32(dataUrl) {
  const s = String(dataUrl || '');
  const i = s.indexOf(',');
  return i >= 0 ? s.slice(i + 1) : s;
}

export function dataUrlToBlob32(dataUrl) {
  const s = String(dataUrl || '');
  const i = s.indexOf(',');
  const mime = (s.slice(0, Math.max(0, i)).match(/^data:([^;]+)/) || [])[1] || 'image/jpeg';
  const bin = atob(i >= 0 ? s.slice(i + 1) : s);
  const arr = new Uint8Array(bin.length);
  for (let k = 0; k < bin.length; k++) arr[k] = bin.charCodeAt(k);
  return new Blob([arr], { type: mime });
}

// Băm 64 bit gọn (hai nhánh 32 bit) cho id vi phạm tất định theo khoá nhận diện.
function hashId32(text) {
  let h1 = 2166136261, h2 = 5381;
  const s = String(text || '');
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
    h2 = (Math.imul(h2, 33) ^ c) >>> 0;
  }
  return `${h1.toString(36)}${h2.toString(36)}`.slice(0, 24);
}

// Bộ đếm phiên trạm: mỗi client trạm một giá trị riêng; tham gia khoá băm id vi phạm.
let stationSessionCounter32 = 0;
export function nextStationSession32() {
  stationSessionCounter32 += 1;
  return stationSessionCounter32;
}

// Thời điểm sim (bước hoặc ms) tham gia khoá băm để hai vi phạm cùng xe/nút khác thời điểm khác id.
function simTimeOf32(rec) {
  if (!rec || typeof rec !== 'object') return '';
  const sim = rec.sim && typeof rec.sim === 'object' ? rec.sim : null;
  const candidates = [
    sim && sim.t_sim, sim && sim.t_ms, sim && sim.ms, sim && sim.step,
    rec.t_sim, rec.sim_t, rec.sim_ms, rec.step,
  ];
  for (const value of candidates) {
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

// Id vi phạm gửi trong events[].violation: giữ id hợp lệ (VIO-...) của bản ghi, nếu thiếu thì sinh tất định
// từ (khoá nhận diện, thời điểm sim, bộ đếm phiên trạm). Gửi lại cùng vi phạm cho cùng id để server dedup
// (skipped) thay vì tạo trùng; khác thời điểm sim thì khác id (M1-LIVE-FIX).
export function violationIdOf32(rec, { sessionId = null, simTime = null } = {}) {
  const provided = rec && rec.id;
  if (typeof provided === 'string' && VIOLATION_ID_PATTERN_32.test(provided)) return provided;
  const session = sessionId !== null && sessionId !== undefined ? sessionId : stationSessionCounter32;
  const timePart = simTime !== null && simTime !== undefined ? String(simTime) : simTimeOf32(rec || {});
  const hashKey = [violationKey32(rec || {}), timePart, session].join('|');
  return `VIO-${hashId32(hashKey)}`;
}

// Thân vi phạm gửi lên backend: chỉ các trường được phép; luôn có id và occurred_at; không gửi trường tiền.
export function toViolationBody32(rec, { now = Date.now, sessionId = null } = {}) {
  const body = {};
  if (!rec || typeof rec !== 'object') {
    const iso = new Date(typeof now === 'function' ? now() : now).toISOString();
    return { id: violationIdOf32({}, { sessionId }), occurred_at: iso };
  }
  for (const k of VIOLATION_FIELDS_32) if (rec[k] !== undefined && rec[k] !== null) body[k] = rec[k];
  if (typeof rec.id === 'string' && VIOLATION_ID_PATTERN_32.test(rec.id)) body.id = rec.id;
  if (body.cycle_id === undefined && rec.signal && rec.signal.cycle_id !== undefined && rec.signal.cycle_id !== null) {
    body.cycle_id = rec.signal.cycle_id;
  }
  for (const k of PAYMENT_FIELDS_32) delete body[k];
  if (!body.occurred_at) {
    const nowMs = typeof now === 'function' ? now() : Date.now();
    body.occurred_at = new Date(Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now()).toISOString();
  }
  // Thời điểm sim lấy từ bản ghi gốc (kể cả trường ngoài body như t_sim/step) để khoá băm ổn định.
  const simTime = simTimeOf32(rec) || simTimeOf32(body);
  body.id = violationIdOf32(body, { sessionId, simTime });
  return body;
}

// Lời gọi 1 lô sự kiện tới POST /api/station/events (≤ 20 bản ghi/lô).
export function buildStationEventsBody32(records, { now = Date.now, sessionId = null } = {}) {
  const events = [];
  for (const rec of records || []) {
    if (!rec || typeof rec !== 'object') continue;
    const violation = toViolationBody32(rec.body || rec.violation || rec, { now, sessionId });
    events.push({ violation });
  }
  return { events };
}

// Khóa nhận diện vi phạm trên trạm (trùng với (vehicle_id, node_id, cycle_id, code) của backend).
export function violationKey32(rec) {
  const cycle = rec.cycle_id !== undefined ? rec.cycle_id : (rec.signal ? rec.signal.cycle_id : undefined);
  return [rec.vehicle_id, rec.node_id, cycle, rec.violation_code].join('|');
}

const retriable32 = status => status === 401 || status === 429 || status >= 500;
const defaultLog32 = msg => { try { console.warn(msg); } catch (e) { /* bỏ qua */ } };

// STATION-a: đọc `Retry-After` (giây) khi 429 — trạm chờ ĐÚNG số giây này rồi gửi lại (thay cho backoff mù).
const retryAfterOf32 = res => {
  try {
    const raw = res && res.headers && typeof res.headers.get === 'function' ? res.headers.get('retry-after') : null;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch (e) { return null; }
};

export function createTransport32({
  baseUrl, wsUrl = '', token = null, login = null, stationId = STATION_ID_32, queue,
  fetchImpl = globalThis.fetch, wsImpl = null, uptimeS = () => 0, fpsOf = () => 0, log = defaultLog32
} = {}) {
  if (!queue) throw new TypeError('createTransport32 cần queue');
  let curToken = token || null;
  let stopped = false, started = false;
  let backoffS = BACKOFF_MIN_S, wsBackoffS = BACKOFF_MIN_S;
  let retryAfterS = null;   // STATION-a: chờ đúng `Retry-After` khi 429 (một lần, rồi xoá)
  let online = false, wsOpen = false;
  let hbTimer = null, retryTimer = null, wsTimer = null, ws = null;
  let flushing = null, rerun = false;
  const listeners = [];
  const deadLetter = [];
  const evidenceByKey = new Map();    // bằng chứng của vi phạm đang xếp hàng (chỉ trong bộ nhớ)
  const pendingEvidence = [];         // {violationId, items:[{kind,dataUrl}]} chờ gửi/gửi lại
  const nowIso = () => new Date().toISOString();
  const readJson = async res => {
    try { return res && typeof res.json === 'function' ? await res.json() : null; } catch (e) { return null; }
  };

  // Nhiều yêu cầu đồng thời khi chưa có token (heartbeat, metrics, WS) dùng chung MỘT lần đăng nhập.
  let loginP = null;
  const ensureToken = async () => {
    if (!curToken) {
      if (!login) throw new Error('station: chưa có token');
      if (!loginP) loginP = Promise.resolve().then(login).finally(() => { loginP = null; });
      curToken = await loginP;
    }
    return curToken;
  };
  // Mọi REST của trạm đi qua đây: gắn token; 401 → đăng nhập lại đúng một lần rồi gửi lại.
  const request = async (path, { method = 'POST', body, form } = {}) => {
    const send = async () => {
      const tok = await ensureToken();
      const headers = { Authorization: `Bearer ${tok}` };
      let payload;
      if (form) payload = form;   // không đặt Content-Type: fetch tự thêm boundary multipart
      else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
      return fetchImpl(baseUrl + path, { method, headers, body: payload });
    };
    let res = await send();
    if (res && res.status === 401 && login) { curToken = null; res = await send(); }
    return res;
  };
  // Ghi nhớ `Retry-After` của lần 429 gần nhất (chỉ nhóm vi phạm/bằng chứng dùng tới).
  const noteRetryS = res => { if (res && res.status === 429) retryAfterS = retryAfterOf32(res); };

  const postEvidence = (violationId, item) => {
    const form = new FormData();
    form.append('kind', item.kind);
    form.append('file', dataUrlToBlob32(item.dataUrl), `${item.kind}.jpg`);
    return request(`/api/v1/station/violations/${encodeURIComponent(violationId)}/evidence`, { form });
  };

  // true = đã gửi hoặc bỏ hết; false = gặp lỗi có thể thử lại (giữ lại).
  const drainEvidence = async () => {
    while (pendingEvidence.length) {
      const entry = pendingEvidence[0];
      while (entry.items.length) {
        if (stopped) return false;
        const item = entry.items[0];
        let res;
        try { res = await postEvidence(entry.violationId, item); } catch (e) { return false; }
        if (res.ok || res.status === 409) { entry.items.shift(); continue; }   // 409: đã có bằng chứng cùng kind
        if (retriable32(res.status)) { noteRetryS(res); return false; }
        deadLetter.push({ record: { violation_id: entry.violationId, kind: item.kind }, status: res.status });
        entry.items.shift();
      }
      pendingEvidence.shift();
    }
    return true;
  };

  // true = hàng đợi đã rỗng; false = dừng vì lỗi có thể thử lại.
  const drainQueue = async () => {
    for (;;) {
      if (stopped) return false;
      const [rec] = await queue.peekAll();
      if (!rec) return true;
      let res;
      try { res = await request('/api/v1/station/violations', { body: rec }); } catch (e) { online = false; return false; }
      const key = violationKey32(rec);
      if (res.ok) {
        const data = await readJson(res);
        online = true;
        await queue.shift();
        const ev = evidenceByKey.get(key);
        evidenceByKey.delete(key);
        if (ev && ev.length && data && data.id) pendingEvidence.push({ violationId: data.id, items: ev });
        continue;
      }
      if (res.status === 409) { online = true; await queue.shift(); evidenceByKey.delete(key); continue; }   // đã gửi trước đó
      if (retriable32(res.status)) { online = false; noteRetryS(res); return false; }
      deadLetter.push({ record: rec, status: res.status });
      await queue.shift();
      evidenceByKey.delete(key);
    }
  };

  const scheduleRetry = () => {
    if (stopped) return;
    // STATION-a: 429 kèm `Retry-After` → chờ đúng số giây đó; thiếu header thì dùng backoff 1 → 2 → … → 30 s.
    const waitS = retryAfterS != null ? retryAfterS : backoffS;
    retryAfterS = null;
    backoffS = Math.min(BACKOFF_MAX_S, backoffS * 2);
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => { retryTimer = null; flush(); }, waitS * 1000);
  };
  const runFlush = async () => {
    let ok = false;
    try { ok = (await drainQueue()) && (await drainEvidence()); } catch (e) { ok = false; log(`[station] gửi lại lỗi: ${e && e.message}`); }
    if (ok) { backoffS = BACKOFF_MIN_S; clearTimeout(retryTimer); retryTimer = null; } else scheduleRetry();
    return ok;
  };
  // Tuần tự hóa: chỉ một vòng chạy tại một thời điểm; yêu cầu tới trong lúc chạy được gộp vào vòng kế tiếp.
  const flush = () => {
    if (flushing) { rerun = true; return flushing; }
    flushing = (async () => {
      let ok = false;
      do { rerun = false; ok = await runFlush(); } while (rerun && ok && !stopped);
    })().finally(() => { flushing = null; });
    return flushing;
  };

  const sendViolation = async (record, evidence = []) => {
    const body = toViolationBody32(record);
    const key = violationKey32(body);
    let res = null;
    try { res = await request('/api/v1/station/violations', { body }); } catch (e) { res = null; }
    if (res && res.ok) {
      const data = await readJson(res);
      online = true;
      if (evidence.length && data && data.id) {
        pendingEvidence.push({ violationId: data.id, items: evidence.slice() });
        await flush();
      }
      return data || { id: null };
    }
    if (res && res.status === 409) { online = true; return { id: null, duplicate: true }; }
    if (res && !retriable32(res.status)) { deadLetter.push({ record: body, status: res.status }); return null; }
    // Mất mạng / 401 / 429 / 5xx: xếp hàng, giữ bằng chứng trong bộ nhớ, thử lại (429 → đúng Retry-After).
    online = false;
    noteRetryS(res);
    if (evidence.length) evidenceByKey.set(key, evidence.slice());
    try {
      const dropped = await queue.push(body);
      if (dropped) log(`[station] hàng đợi đầy: bỏ ${dropped} bản ghi cũ nhất`);
    } catch (e) { log(`[station] không ghi được hàng đợi: ${e && e.message}`); }
    scheduleRetry();
    return null;
  };

  const sendEvidence = async (violationId, kind, dataUrl) => {
    try {
      const res = await postEvidence(violationId, { kind, dataUrl });
      return res.ok ? await readJson(res) : null;
    } catch (e) { return null; }
  };

  const sendMetrics = async payload => {
    try { const res = await request('/api/v1/station/metrics', { body: payload }); return !!res.ok; } catch (e) { return false; }
  };

  // M4b1: ảnh nhiệt + cảnh báo kẹt (mỗi 10 s). Không xếp hàng IndexedDB: snapshot cũ bị thay ngay sau 10 s, và lỗi 404
  // (backend chưa có endpoint) không được đẩy vào dead-letter như lỗi dữ liệu. Mọi lỗi → false, không ném.
  const sendHeat = async payload => {
    try { const res = await request('/api/v1/station/heat', { body: payload }); return !!(res && res.ok); } catch (e) { return false; }
  };

  // STATION-a: khung hình KHÔNG đi qua hàng đợi vi phạm; 429 → bỏ khung ngay (không thử lại, không dead-letter).
  const sendFrame = async (cameraId, seq, jpegBase64, w, h) => {
    try {
      const res = await request('/api/v1/station/frames', {
        body: { camera_id: cameraId, seq, t: nowIso(), jpeg_base64: jpegBase64, w, h }
      });
      return !!res.ok;
    } catch (e) { return false; }   // khung hình cũ không đáng xếp hàng: bỏ qua
  };

  const dispatch = msg => {
    for (const fn of listeners) {
      try { fn(msg); } catch (e) { log(`[station] lệnh lỗi: ${e && e.message}`); }
    }
  };

  const beat = async () => {
    if (stopped) return;
    try {
      const res = await request('/api/v1/station/heartbeat', {
        body: { station_id: stationId, app_version: TRANSPORT_32_VERSION, t: nowIso(),
          uptime_s: Math.floor(uptimeS()), fps: fpsOf(), webgpu: true }
      });
      online = !!res.ok;
      if (res.ok && !wsOpen) {   // WS rớt: lấy lệnh dự phòng từ heartbeat
        const data = await readJson(res);
        if (data && Array.isArray(data.commands)) for (const c of data.commands) if (c && c.event) dispatch(c);
      }
    } catch (e) { online = false; }
    if (!stopped) { clearTimeout(hbTimer); hbTimer = setTimeout(beat, HEARTBEAT_S * 1000); }
  };

  const scheduleWs = () => {
    if (stopped || !wsImpl || !wsUrl) return;
    const waitS = wsBackoffS;
    wsBackoffS = Math.min(BACKOFF_MAX_S, wsBackoffS * 2);
    clearTimeout(wsTimer);
    wsTimer = setTimeout(connectWs, waitS * 1000);
  };
  const connectWs = async () => {
    wsTimer = null;
    if (stopped || !wsImpl || !wsUrl) return;
    let tok;
    try { tok = await ensureToken(); } catch (e) { scheduleWs(); return; }
    let sock;
    try { sock = new wsImpl(wsUrl); } catch (e) { scheduleWs(); return; }
    ws = sock;
    sock.onopen = () => {
      wsOpen = true;
      wsBackoffS = BACKOFF_MIN_S;
      sock.send(JSON.stringify({ type: 'auth', token: tok }));
    };
    sock.onmessage = ev => {
      let msg = null;
      try { msg = JSON.parse(String(ev.data)); } catch (e) { return; }
      if (msg && typeof msg.event === 'string') dispatch(msg);
    };
    sock.onclose = ev => {
      wsOpen = false;
      if (ws === sock) ws = null;
      if (ev && ev.code === 4401) curToken = null;   // token hết hạn: đăng nhập lại trước lần nối sau
      scheduleWs();
    };
    sock.onerror = () => {};   // onclose xử lý nối lại
  };

  const start = () => {
    if (started && !stopped) return;
    started = true;
    stopped = false;
    beat();
    connectWs();
    flush();
  };
  const stop = () => {
    stopped = true;
    clearTimeout(hbTimer); clearTimeout(retryTimer); clearTimeout(wsTimer);
    hbTimer = retryTimer = wsTimer = null;
    if (ws) { const s = ws; ws = null; try { s.close(); } catch (e) { /* bỏ qua */ } }
  };

  return {
    start, stop, flush, sendViolation, sendEvidence, sendMetrics, sendFrame, sendHeat,
    onCommand(fn) {
      listeners.push(fn);
      return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); };
    },
    connectionState: () => (online ? 'online' : 'offline'),
    wsState: () => (wsOpen ? 'open' : 'closed'),
    deadLetterCount: () => deadLetter.length,
    pendingCount: async () => queue.size(),
    dispatch
  };
}

// Trạng thái pha từng nút trong cụm (gửi kèm /station/metrics → signal_state_log phía backend).
export function buildSignalStates32(controller, net, tSim) {
  const out = [];
  const clusters = (net && net.signalPlan && net.signalPlan.clusters) || [];
  const t = +Number(tSim).toFixed(1);
  for (const c of clusters) {
    for (const n of c.nodeIds) {
      const st = controller.stateOf(n, tSim);
      const active = st.phases.find(p => p.phase === 'green') || st.phases.find(p => p.phase === 'yellow') || null;
      out.push({
        node_id: st.node_id, cluster_id: st.cluster_id, t_sim: t,
        phase: active ? active.phase : 'red', group: active ? active.group : null, mode: st.mode,
        override_by: st.override ? st.override.by : null, reason: st.override ? st.override.reason : null
      });
    }
  }
  return out;
}

// Vị trí xe (x, z) theo polyline cạnh và tiến độ s của xe trong sim (đủ cho cắt biển theo camera).
// M5b-1: kèm hướng đi (hx, hz) theo đoạn đầu–cuối của cạnh và kích thước (len, wid, h) để vẽ khung bằng chứng.
const poseGeoCache32 = new WeakMap();   // sim → createTrafficGeometry31 (một lần cho mỗi sim)
export function vehiclePose32(traffic, rec) {
  const sim = traffic.sim, net = traffic.net;
  const i = Number(String(rec.vehicle_id).replace(/\D/g, '')) - 1;
  if (!(i >= 0) || !sim.active[i]) return null;
  const l = sim.lane[i];
  const K = TRAFFIC_KINDS[sim.kind ? sim.kind[i] : 1] || TRAFFIC_KINDS[1];
  const size = { len: K.length, wid: K.width, h: K.height };
  if (net.geo && sim.jit) {   // đúng vị trí 3D (có lệch làn và độ cong), cùng hình học với perception
    let geo = poseGeoCache32.get(sim);
    if (!geo) { geo = createTrafficGeometry31(net, sim); poseGeoCache32.set(sim, geo); }
    const P = {};
    geo.poseAt(i, l, sim.s[i], sim.next[i], sim.prevLane ? sim.prevLane[i] : -1, P);
    return { x: P.x, z: P.z, hx: P.tx, hz: P.tz, ...size };
  }
  const e = net.lanes.edge[l], c = net.E[e].c, n = c.length / 2;
  const k = sim.s[i] / Math.max(0.01, net.lanes.length[l]);
  return {
    x: c[0] + (c[n * 2 - 2] - c[0]) * k, z: c[1] + (c[n * 2 - 1] - c[1]) * k,
    hx: c[n * 2 - 2] - c[0], hz: c[n * 2 - 1] - c[1], ...size
  };
}
const pad2_32 = n => String(n).padStart(2, '0');
// Giờ ghi nhận trên ảnh bằng chứng: dd/mm/yyyy hh:mm:ss theo giờ máy trạm.
export function stampOf32(d = new Date()) {
  return `${pad2_32(d.getDate())}/${pad2_32(d.getMonth() + 1)}/${d.getFullYear()} ${pad2_32(d.getHours())}:${pad2_32(d.getMinutes())}:${pad2_32(d.getSeconds())}`;
}
// Chú thích bằng chứng từ bản ghi vi phạm (chỉ phần hiển thị; dữ liệu gửi backend không đổi).
export function evidenceMetaOf32(rec, pose, now = new Date()) {
  const phase = rec.signal && rec.signal.phase_for_vehicle;
  const PHASE_TXT = { red: 'Đèn: ĐỎ', yellow: 'Đèn: VÀNG', green: 'Đèn: XANH' };
  return {
    code: rec.violation_code, label: rec.violation_label, plate: rec.plate, plate_format: rec.plate_format,
    confidence: rec.confidence, persons: rec.detection && rec.detection.persons,
    timeText: stampOf32(now),
    phaseText: rec.violation_code === 'RED-LIGHT' ? (PHASE_TXT[phase] || '') : '',
    speedText: rec.signal ? `${rec.signal.speed_kmh} km/h` : '',
    cameraText: `${rec.camera_id} · ${rec.node_label || rec.node_id || ''}`.trim(),
    len: pose && pose.len, wid: pose && pose.wid, h: pose && pose.h, hx: pose && pose.hx, hz: pose && pose.hz
  };
}

// M5a — lệnh điều khiển (cùng dạng {event, data}; M2-STATION nhận thêm {type, payload} từ commands/{id}).
// Giá trị sai bị bỏ qua/từ chối, không làm dừng vòng chạy.
//   cmd.scenario {key, params?}: 'none' → dừng; khác → scenarios.start(key, params) (khóa lạ bị từ chối).
//   cmd.vms {vms_id, mode, text, lines?}: manual → đặt chữ (tối đa 2 dòng, ≤ VMS_TEXT_MAX ký tự/dòng); auto → hệ thống.
//   cmd.signal-mode / type signal_mode {mode: 'fixed'|'smart'}: đổi chế độ đèn.
//   cmd.signal-override / type signal_override|signal_phase|change_phase|phase {node_id, group, duration_s, by, reason}:
//     ghi đè pha đèn (ví dụ cán bộ đổi pha tại một nút).
export const VMS_LINE_MAX_32 = VMS_TEXT_MAX;
const PHASE_COMMAND_NAMES_32 = new Set(['signal_override', 'signal_phase', 'change_phase', 'set_phase', 'phase', 'override_phase']);

function canonicalCommandName32(raw) {
  return String(raw || '').trim().toLowerCase().replace(/^cmd[._]/, '').replace(/[-_.\s]+/g, '_');
}

export function createCommandRouter32({ scenarios = null, vms = null, controller = null, log = defaultLog32 } = {}) {
  return function routeCommand32(msg) {
    if (!msg || typeof msg !== 'object') return null;
    const rawEvent = typeof msg.event === 'string' ? msg.event
      : (typeof msg.type === 'string' ? msg.type : null);
    if (!rawEvent) return null;
    const d = msg.data && typeof msg.data === 'object' ? msg.data
      : (msg.payload && typeof msg.payload === 'object' ? msg.payload : {});
    const name = canonicalCommandName32(rawEvent);
    if (name === 'scenario') {
      if (!scenarios) return { ok: false, reason: 'chưa có kịch bản' };
      const key = String(d.key ?? '');
      try {
        if (key === 'none') scenarios.stop();
        else scenarios.start(key, d.params && typeof d.params === 'object' ? d.params : {});
        return { ok: true, key };
      } catch (e) {
        log(`[station] kịch bản "${key.slice(0, 40)}" bị từ chối: ${e && e.message}`);
        return { ok: false, reason: e && e.message };
      }
    }
    if (name === 'vms') {
      const id = String(d.vms_id ?? '');
      if (!vms || !VMS_IDS_32.includes(id)) return { ok: false, reason: 'bảng VMS không hợp lệ' };
      if (d.mode === 'auto') { vms.clearManual(id); return { ok: true, vms_id: id, mode: 'auto' }; }
      if (d.mode !== 'manual') return { ok: false, reason: 'mode phải là auto hoặc manual' };
      const raw = Array.isArray(d.lines) && d.lines.length ? d.lines : [d.text];
      const lines = raw.map(x => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, VMS_LINE_MAX_32)).filter(Boolean).slice(0, 2);
      if (!lines.length) { vms.clearManual(id); return { ok: true, vms_id: id, mode: 'auto' }; }
      vms.setManual(id, lines);
      return { ok: true, vms_id: id, mode: 'manual', lines };
    }
    if (name === 'signal_mode' || name === 'mode' || name === 'set_mode' || name === 'change_mode') {
      if (!controller || typeof controller.setMode !== 'function') return { ok: false, reason: 'chưa có bộ điều khiển đèn' };
      const mode = String(d.mode ?? '');
      if (mode !== 'fixed' && mode !== 'smart') return { ok: false, reason: 'mode phải là fixed hoặc smart' };
      try {
        controller.setMode(mode);
        return { ok: true, mode };
      } catch (e) {
        log(`[station] đổi chế độ đèn bị từ chối: ${e && e.message}`);
        return { ok: false, reason: e && e.message };
      }
    }
    if (PHASE_COMMAND_NAMES_32.has(name)) {
      if (!controller || typeof controller.overridePhase !== 'function') return { ok: false, reason: 'chưa có bộ điều khiển đèn' };
      const nodeId = d.node_id ?? d.nodeId ?? d.node;
      if (typeof nodeId !== 'string' || !nodeId) return { ok: false, reason: 'thiếu node_id' };
      const group = d.group === undefined || d.group === null ? 0 : Number(d.group);
      if (group !== 0 && group !== 1) return { ok: false, reason: 'group phải là 0 hoặc 1' };
      const durationS = d.duration_s === undefined ? Number(d.durationS ?? d.duration ?? 60) : Number(d.duration_s);
      if (!Number.isFinite(durationS) || durationS <= 0) return { ok: false, reason: 'duration_s không hợp lệ' };
      const by = String(d.by ?? 'command').slice(0, 64);
      const reason = String(d.reason ?? '').slice(0, 120);
      try {
        controller.overridePhase(nodeId, group, durationS, by, reason);
        return { ok: true, node_id: nodeId, group, duration_s: durationS };
      } catch (e) {
        log(`[station] ghi đè pha "${nodeId.slice(0, 24)}" bị từ chối: ${e && e.message}`);
        return { ok: false, reason: e && e.message };
      }
    }
    return null;
  };
}

// Vòng trạm: quét vi phạm 0,5 s → chụp bằng chứng → gửi (có bằng chứng kèm); ảnh "trước vạch" ~1 fps
// cho camera không stream; khung stream ≤ 2 fps cho camera đang mở (mặc định camera đầu registry).
export function startStationLoop32(app, { perception, capture, transport, cameras = [], scanMs = 500, beforeMs = 1000,
  openCamera = null, streamAll = false, rotGapMs = 0, log = defaultLog32 } = {}) {
  if (!perception || !capture || !transport) throw new TypeError('startStationLoop32 cần perception, capture, transport');
  const camIds = cameras.map(c => c.camera_id);
  const frameGapMs = 1000 / FRAME_FPS_32 - 50;   // chừa biên để nhịp 0,5 s không bỏ mất khung
  // Luân phiên: mỗi camera một khung mỗi ROT_GAP_MS; 10 camera × 12 khung/phút = 120 < hạn mức 150 khung/phút.
  const ROT_GAP_MS = rotGapMs || 5000;
  let running = true, busy = false, timer = null, open = null, lastSeq = null, lastFrameMs = 0, rotIndex = 0, sending = false;
  const lastSentMs = new Map();
  const setOpen = id => {
    const next = id && camIds.includes(id) ? id : null;
    if (open === next) return open;
    if (streamAll) {                      // streamAll: camera đang mở vẫn được xem 2 fps theo hàng đợi chụp chung
      if (typeof capture.setViewer === 'function') {
        if (open) capture.setViewer(open, false, FRAME_FPS_32);
        if (next) capture.setViewer(next, true, FRAME_FPS_32);
      }
    } else if (capture.setStream) {
      if (open) capture.setStream(open, false, FRAME_FPS_32);
      if (next) capture.setStream(next, true, FRAME_FPS_32);
    }
    open = next;
    lastSeq = null;
    return open;
  };
  setOpen(openCamera || camIds[0] || null);

  // streamAll: lịch gửi trạm luân phiên MỌI camera (1 khung / ROT_GAP_MS); không bật interval riêng từng camera.
  const streamAllOn = (on = true) => {
    if (!streamAll) return;
    if (capture.setStream) for (const id of camIds) capture.setStream(id, on, 1);
    if (typeof capture.setStationSchedule === 'function') capture.setStationSchedule(on, ROT_GAP_MS);
  };
  streamAllOn();

  // Khung đã nén là Blob (camera-capture-32): đổi sang base64 khi gửi trạm; vẫn nhận jpeg data URL cũ nếu có.
  const base64OfFrame32 = async f => {
    if (f && f.blob && typeof f.blob.arrayBuffer === 'function') {
      const bytes = new Uint8Array(await f.blob.arrayBuffer());
      let bin = '';
      const CHUNK = 0x8000;
      for (let i = 0; i < bytes.length; i += CHUNK) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
      return btoa(bin);
    }
    return base64OfDataUrl32(f && f.jpeg);
  };

  // Gửi khung: nếu streamAll thì xoay vòng từng camera (1 khung / 5 s), ngược lại chỉ camera đang mở (2 fps).
  const sendFrameTick = async () => {
    if (!camIds.length || sending) return;
    let id = null;
    if (streamAll) {
      const now = Date.now();
      for (let n = 0; n < camIds.length; n++) {
        const cand = camIds[(rotIndex + n) % camIds.length];
        if (now - (lastSentMs.get(cand) || 0) >= ROT_GAP_MS) { id = cand; rotIndex = (rotIndex + n + 1) % camIds.length; break; }
      }
      if (!id) return;
    } else {
      if (!open) return;
      if (Date.now() - lastFrameMs < frameGapMs) return;
      id = open;
    }
    const f = capture.latestFrame(id);
    if (!f || (!f.blob && !f.jpeg)) return;
    if (id === open && f.seq === lastSeq) return;
    sending = true;
    try {
      const b64 = await base64OfFrame32(f);
      lastSentMs.set(id, Date.now());
      if (id === open) { lastSeq = f.seq; lastFrameMs = Date.now(); }
      transport.sendFrame(id, f.seq, b64, f.w, f.h);
    } catch (e) {
      log(`[station] khung ${id} lỗi: ${e && e.message}`);
    } finally {
      sending = false;
    }
  };

  const handleViolation = async (rec, tSim) => {
    const emergency = app.modules && app.modules.emergency;
    if (emergency) Object.assign(rec, emergency.reviewContext(rec));
    const cam = cameras.find(c => c.camera_id === rec.camera_id);
    const before = capture.latestFrame(rec.camera_id);
    // Tác nhân WRONG-WAY (rec._pose, không gửi lên backend): vẽ và chụp theo tư thế HIỆN TẠI của nó (đã đi tiếp từ lúc phát hiện).
    // Xe trong mô phỏng tra theo vehicle_id.
    const ghosts = app.traffic && app.traffic.ghosts;
    const live = rec._pose && ghosts ? ghosts.activeAt(app.traffic.sim.counters.t).find(g => g.slot === rec._pose.slot) : null;
    const pose = live || rec._pose || vehiclePose32(app.traffic, rec) || (cam ? { x: cam.x, z: cam.z } : { x: 0, z: 0 });
    const ev = await capture.captureEvidence(rec.camera_id, pose, tSim, before, evidenceMetaOf32(rec, pose));
    const items = [ev && ev.before, ev && ev.after, ev && ev.plate_crop]
      .filter(p => p && p.jpeg)
      .map(p => ({ kind: p.kind, dataUrl: p.jpeg }));
    await transport.sendViolation(rec, items);
  };

  const tick = async () => {
    if (!running) return;
    if (!busy) {
      busy = true;
      try {
        const tSim = app.traffic.sim.counters.t;
        // Khung "trước vạch" lấy từ latestFrame do hàng đợi chụp theo nhu cầu cung cấp (không chụp thêm mỗi giây).
        perception.scan(tSim);
        for (const rec of perception.drainViolations()) {
          try { await handleViolation(rec, tSim); } catch (e) { log(`[station] vi phạm ${rec.vehicle_id}: ${e && e.message}`); }
        }
        sendFrameTick();
      } catch (e) {
        log(`[station] vòng trạm lỗi: ${e && e.message}`);
      } finally {
        busy = false;
      }
    }
    if (running) timer = setTimeout(tick, scanMs);
  };
  tick();

  return {
    stop() { running = false; clearTimeout(timer); streamAllOn(false); setOpen(null); },
    openCamera: id => setOpen(id),
    currentOpen: () => open
  };
}

// ---- M2-STATION: client trạm trên TrafficTransport v2 (gom lô, lease, lệnh/ack, ngoại tuyến) ----

const BATCH_OFFLINE_PATHS_32 = /\/station\/(?:batch|violations|heat|frames|metrics)(?:\/|$)/;

function parseTimeMs32(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value < 1e12 ? value * 1000 : value;
  if (typeof value === 'string' && value) {
    const n = Number(value);
    if (Number.isFinite(n) && value.trim() !== '') return n < 1e12 ? n * 1000 : n;
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function isPermanentBatchError32(error) {
  const status = error && typeof error.status === 'number' ? error.status : null;
  if (status === null || status === 0) return false;   // mạng/lỗi tạm thời → thử lại
  if (status === 401 || status === 403 || status === 408 || status === 409 || status === 429) return false;
  return status >= 400 && status < 500;
}

export function errorStatus32(error) {
  const raw = error && (error.status ?? error.statusCode ?? (error.response && error.response.status));
  const status = Number(raw);
  return Number.isFinite(status) ? status : 0;
}

export function errorCode32(error) {
  if (!error || typeof error !== 'object') return '';
  const detail = error.detail && typeof error.detail === 'object' ? error.detail : {};
  const body = error.body && typeof error.body === 'object' ? error.body : {};
  const inner = body.error && typeof body.error === 'object' ? body.error : body;
  return String(error.code || error.reasonCode || detail.reason_code || detail.code
    || inner.reason_code || inner.code || '').trim();
}

export function isLeaseRequiredError32(error) {
  const status = errorStatus32(error);
  const code = errorCode32(error);
  if (code === 'LEASE_REQUIRED') return true;
  if (status === 409) return code === '' || /^LEASE/i.test(code);
  return false;
}

// Server trả detail.index của đúng bản ghi hỏng (422); client chỉ dead-letter bản ghi đó rồi gửi lại phần còn lại.
export function violationErrorIndex32(error) {
  if (!error) return null;
  const candidates = [];
  const detail = error.detail && typeof error.detail === 'object' ? error.detail : null;
  if (detail) candidates.push(detail.index);
  const body = error.body && typeof error.body === 'object' ? error.body : null;
  const inner = body && body.error && typeof body.error === 'object' ? body.error : null;
  const innerDetail = inner && inner.detail && typeof inner.detail === 'object' ? inner.detail : null;
  if (innerDetail) candidates.push(innerDetail.index);
  candidates.push(error.index);
  for (const raw of candidates) {
    if (raw === undefined || raw === null || raw === '') continue;
    const index = Number(raw);
    if (Number.isInteger(index) && index >= 0) return index;
  }
  return null;
}

// Đọc 200 { items, skipped }: trả về tập id đã được đánh dấu đã gửi. Không có trường nào thì coi cả lô đã gửi.
function ackInfo32(result) {
  if (!result || typeof result !== 'object') return { explicit: false, ids: new Set(), skipped: 0 };
  const items = Array.isArray(result.items) ? result.items : null;
  const skipped = Array.isArray(result.skipped) ? result.skipped : null;
  if (!items && !skipped) return { explicit: false, ids: new Set(), skipped: 0 };
  const ids = new Set();
  const add = value => {
    if (typeof value === 'string') ids.add(value);
    else if (value && typeof value === 'object') {
      if (typeof value.id === 'string') ids.add(value.id);
      else if (typeof value.violation_id === 'string') ids.add(value.violation_id);
    }
  };
  for (const item of items || []) add(item);
  for (const item of skipped || []) add(item);
  return { explicit: true, ids, skipped: skipped ? skipped.length : 0 };
}

function defaultPagehideTarget32() {
  try {
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') return window;
  } catch { /* bỏ qua */ }
  return null;
}

function safeCall32(fn, arg, log) {
  try { return fn(arg); } catch (e) { if (log) log(`[station] callback lỗi: ${e && e.message}`); return undefined; }
}

// Tạo client trạm trên TrafficTransport v2. `transport` có thể gắn sau bằng attachTransport()
// (trang 3D dựng giao diện/HUD/vòng sim đồng bộ trước khi cầu nối transport nạp xong).
export function createStationClient32({
  transport = null, mode = transport ? 'online' : 'booting', label = null,
  stationId = STATION_ID_32, requestPath = STATION_BATCH_PATH_32,
  maxRecords = BATCH_MAX_RECORDS, maxAgeMs = BATCH_MAX_AGE_MS,
  now = () => Date.now(),
  setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = id => clearTimeout(id),
  ctx = {}, commandRouter = null,
  onStatus = null, onCommandState = null, onLeaseChange = null,
  pagehideTarget = defaultPagehideTarget32(), log = defaultLog32,
} = {}) {
  let activeTransport = transport;
  let transportMode = mode;
  let transportLabel = label;
  let transportDispose = null;
  const sessionId = nextStationSession32();
  let role = 'viewer';
  let lease = null;
  let leaseLostReason = null;
  let started = false, startRequested = false, stopped = false;
  let unsubscribeEvents = null;
  let pagehideBound = false;
  const processedCommands = new Set();
  let lastCommand = null;
  const commandLog = [];
  const statusSubs = new Set();
  const listeners = [];
  const stats = {
    violationsQueued: 0, violationsSent: 0, violationsSkipped: 0, batchesSent: 0, batchErrors: 0, deadLetters: 0,
    segmentsSent: 0, metricsSent: 0, metricsWrites: 0, metricsErrors: 0, metricsSkipped: 0, framesSent: 0,
    commandsApplied: 0, commandsRejected: 0, commandsExpired: 0, commandsIgnored: 0,
    leaseAcquired: 0, leaseLost: 0,
  };
  const deadLetters = [];
  const deadLetterKeys = new Set();
  const list = (value) => (Array.isArray(value) ? value.slice() : []);
  const simTimeNow32 = () => {
    try {
      if (typeof ctx.tSim === 'function') { const v = Number(ctx.tSim()); return Number.isFinite(v) ? v : 0; }
      if (ctx.sim && ctx.sim.counters) { const v = Number(ctx.sim.counters.t); return Number.isFinite(v) ? v : 0; }
    } catch { /* bỏ qua */ }
    return 0;
  };

  function addDeadLetter32(rec, violation, error) {
    const status = errorStatus32(error) || null;
    const code = errorCode32(error) || (status ? `HTTP_${status}` : 'ERROR');
    const message = (error && error.message) || 'Lỗi không xác định';
    const key = `${violation && violation.id ? violation.id : ''}|${status || ''}|${code}`;
    if (deadLetterKeys.has(key)) return false;
    deadLetterKeys.add(key);
    deadLetters.push({
      record: rec, violation: violation || null, status, code,
      reason_code: code, reason: message, message, at: now(),
    });
    return true;
  }

  const currentLabel = () => {
    if (transportMode === 'offline') return STATION_OFFLINE_LABEL;
    if (transportLabel) return transportLabel;
    return stationStatusLabel32({ mode: transportMode, role });
  };
  const stateSnapshot = () => ({
    mode: transportMode,
    connected: transportMode === 'online',
    offline: transportMode === 'offline',
    label: currentLabel(),
    role,
    writable: role === 'writer',
    lease: lease ? { ...lease } : null,
    leaseLostReason,
    pending: batchQueue.size(),
    pendingRecords: batchQueue.pending(),
    inFlight: batchQueue.inFlight(),
    stationId,
    lastCommand: lastCommand ? { ...lastCommand } : null,
    commandLog: commandLog.slice(),
    stats: { ...stats },
  });
  const emitStatus = () => {
    const snap = stateSnapshot();
    for (const fn of [...statusSubs]) safeCall32(fn, snap, log);
    if (typeof onStatus === 'function') safeCall32(onStatus, snap, log);
  };

  // ---- Gửi lô vi phạm tới POST /api/station/events: body { events: [{ violation }] } ----
  // 200: đánh dấu đã gửi theo items + skipped; 409 LEASE_REQUIRED: chuyển "Đang xem", giữ hàng đợi;
  // 422: bản ghi lỗi vào dead-letter kèm lý do; 5xx/mất mạng: queue tự thử lại có backoff.
  async function sendBatch32(records) {
    if (!activeTransport || typeof activeTransport.request !== 'function') {
      throw new Error('transport chưa sẵn sàng');
    }
    let remaining = [];
    for (const rec of records || []) {
      if (!rec || typeof rec !== 'object' || rec.kind !== 'violation') continue;
      remaining.push({ rec, violation: toViolationBody32(rec.body || rec.violation || rec, { now, sessionId }) });
    }
    if (!remaining.length) return { sent: 0, deadLetters: 0 };
    let sent = 0, dead = 0, attempts = 0;
    while (remaining.length) {
      const events = remaining.map(pair => ({ violation: pair.violation }));
      let result;
      try {
        result = await activeTransport.request({ method: 'POST', path: requestPath, body: { events } });
      } catch (error) {
        if (isLeaseRequiredError32(error)) {
          const code = errorCode32(error) || 'LEASE_REQUIRED';
          handleLeaseLost({ reason_code: code });
          return { deferred: true };
        }
        const status = errorStatus32(error);
        if (status === 422 || isPermanentBatchError32(error)) {
          // Tìm bản ghi lỗi theo chỉ dẫn của server ("Bản ghi i ..."); không có thì cả lô lỗi.
          const index = violationErrorIndex32(error);
          const bad = index !== null && index < remaining.length
            ? remaining.filter((_, i) => i === index)
            : remaining.slice();
          for (const pair of bad) {
            if (addDeadLetter32(pair.rec, pair.violation, error)) {
              stats.deadLetters += 1;
              dead += 1;
            }
          }
          remaining = remaining.filter(pair => !bad.includes(pair));
          attempts += 1;
          if (!remaining.length || attempts > 25) break;
          continue;
        }
        stats.batchErrors += 1;
        throw error;   // 5xx/mạng/401/403/429: trả lô về hàng đợi, thử lại có backoff
      }
      const ack = ackInfo32(result);
      if (ack.explicit) {
        const unacked = remaining.filter(pair => !ack.ids.has(pair.violation.id));
        if (unacked.length) {
          stats.batchErrors += 1;
          const error = new Error('Phản hồi 200 thiếu items/skipped cho một số vi phạm');
          error.status = 0;
          error.code = 'PARTIAL_ACK';
          throw error;
        }
        stats.violationsSkipped += ack.skipped;
      }
      sent += remaining.length;
      stats.violationsSent += remaining.length;
      stats.batchesSent += 1;
      remaining = [];
    }
    return { sent, deadLetters: dead };
  }

  const batchQueue = createBatchQueue32({
    maxRecords, maxAgeMs, now, setTimer, clearTimer, log,
    keyOf: rec => (rec && rec.key !== undefined && rec.key !== null ? rec.key : null),
    modeOf: rec => (rec && rec.dedupe === 'replace' ? 'replace' : 'drop'),
    send: sendBatch32,
    isPermanentError: isPermanentBatchError32,
    onPermanentError: (error, records) => {
      let added = 0;
      for (const rec of records) {
        const violation = rec && rec.body ? toViolationBody32(rec.body, { now, sessionId }) : null;
        if (addDeadLetter32(rec, violation, error)) added += 1;
      }
      stats.deadLetters += added;
      log(`[station] lô lỗi vĩnh viễn (${error && error.message}); bỏ ${records.length} bản ghi`);
    },
  });
  batchQueue.pause();   // chỉ ghi khi giữ lease

  // ---- Metrics/số liệu đoạn: ghi thẳng RTDB live/segments, gộp tối đa mỗi 5 giây, KHÔNG gọi Function ----
  const segmentBuffer = new Map();
  let segmentTimer = null;
  let segmentNextAt = 0;
  let segmentInFlight = null;

  const rtdbWriterAvailable32 = () => {
    if (!activeTransport) return false;
    if (typeof activeTransport.writeRtdb === 'function') return true;
    if (typeof activeTransport.databaseInstance === 'function') {
      try { return !!activeTransport.databaseInstance(); } catch { return false; }
    }
    return false;
  };
  function scheduleSegments32(delayMs) {
    if (stopped || role !== 'writer' || segmentTimer !== null || !segmentBuffer.size) return;
    segmentTimer = setTimer(() => { segmentTimer = null; void flushSegments32(); }, Math.max(0, delayMs));
  }
  function flushSegments32(force = false) {
    if (stopped || !segmentBuffer.size) return Promise.resolve(false);
    if (role !== 'writer') return Promise.resolve(false);
    if (segmentInFlight) return segmentInFlight;
    const t = now();
    if (!force && t < segmentNextAt) { scheduleSegments32(segmentNextAt - t); return Promise.resolve(false); }
    if (!rtdbWriterAvailable32()) {
      stats.metricsSkipped += segmentBuffer.size;
      segmentBuffer.clear();
      return Promise.resolve(false);
    }
    const patch = {};
    for (const [key, value] of segmentBuffer) patch[key] = value;
    const count = segmentBuffer.size;
    segmentBuffer.clear();
    segmentNextAt = t + METRICS_WRITE_MIN_MS;
    segmentInFlight = (async () => {
      let ok = false;
      try {
        ok = await writeRtdbPatch32(activeTransport, SEGMENTS_RTDB_PATH_32, patch, { update: true });
      } catch { ok = false; }
      if (ok) {
        stats.metricsWrites += 1;
        stats.metricsSent += count;
        stats.segmentsSent += count;
        return true;
      }
      for (const [key, value] of Object.entries(patch)) if (!segmentBuffer.has(key)) segmentBuffer.set(key, value);
      stats.metricsErrors += 1;
      if (role === 'writer' && !stopped) scheduleSegments32(METRICS_WRITE_MIN_MS);
      return false;
    })().finally(() => {
      segmentInFlight = null;
      if (segmentBuffer.size && role === 'writer' && !stopped && segmentTimer === null && now() >= segmentNextAt) {
        void flushSegments32();
      }
    });
    return segmentInFlight;
  }
  function enqueueSegment32(key, payload) {
    if (stopped) return false;
    const cleanKey = String(key || 'metrics').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64) || 'metrics';
    const value = payload && typeof payload === 'object' && !Array.isArray(payload) ? { ...payload } : { value: payload };
    value.updated_at = new Date(now()).toISOString();
    if (!value.station_id) value.station_id = stationId;
    segmentBuffer.set(cleanKey, value);
    const t = now();
    if (role === 'writer') {
      if (!segmentInFlight && t >= segmentNextAt) void flushSegments32();
      else scheduleSegments32(Math.max(0, segmentNextAt - t));
    }
    return true;
  }

  function setRole(next, reason = null) {
    const changed = role !== next;
    role = next;
    if (role === 'writer') {
      batchQueue.resume();
      scheduleSegments32(0);
    } else {
      batchQueue.pause();
      if (segmentTimer !== null) { try { clearTimer(segmentTimer); } catch { /* bỏ qua */ } segmentTimer = null; }
    }
    leaseLostReason = role === 'viewer' ? (reason ?? leaseLostReason ?? null) : null;
    if (changed || reason) {
      if (typeof onLeaseChange === 'function') safeCall32(onLeaseChange, { role, reason, lease: lease ? { ...lease } : null }, log);
    }
    emitStatus();
  }

  async function acquireLease() {
    if (stopped || !activeTransport) return null;
    try {
      const next = await activeTransport.acquireStation();
      lease = next ? { ...next } : { holder: activeTransport.holderId || 'local' };
      stats.leaseAcquired += 1;
      setRole('writer', null);
      return lease;
    } catch (error) {
      lease = null;
      const reason = (error && (error.reasonCode || error.code)) || 'LEASE_CONFLICT';
      stats.leaseLost += 1;
      setRole('viewer', reason);
      log(`[station] không giữ được lease (${reason}): ${error && error.message}`);
      return null;
    }
  }

  function handleLeaseLost(event) {
    const reason = (event && (event.reason_code || event.reasonCode)) || 'LEASE_LOST';
    if (role === 'viewer' && lease === null) return;
    lease = null;
    stats.leaseLost += 1;
    setRole('viewer', reason);
    log(`[station] mất quyền trạm (${reason}); chuyển sang ${STATION_VIEWING_LABEL}.`);
  }

  async function releaseLease(reason = 'pagehide') {
    if (role === 'writer' || lease) setRole('viewer', reason);
    lease = null;
    if (activeTransport && typeof activeTransport.releaseStation === 'function') {
      try { await activeTransport.releaseStation(); } catch { /* bỏ qua */ }
    }
    emitStatus();
  }

  const onPagehide32 = () => { void releaseLease('pagehide'); };
  function bindPagehide() {
    if (pagehideBound || !pagehideTarget || typeof pagehideTarget.addEventListener !== 'function') return;
    try { pagehideTarget.addEventListener('pagehide', onPagehide32); pagehideBound = true; } catch { /* bỏ qua */ }
  }
  function unbindPagehide() {
    if (!pagehideBound || !pagehideTarget || typeof pagehideTarget.removeEventListener !== 'function') return;
    try { pagehideTarget.removeEventListener('pagehide', onPagehide32); } catch { /* bỏ qua */ }
    pagehideBound = false;
  }

  function recordCommand(entry) {
    commandLog.push({ ...entry });
    if (commandLog.length > 50) commandLog.shift();
    lastCommand = { ...entry };
    if (typeof onCommandState === 'function') safeCall32(onCommandState, { ...entry }, log);
  }

  function routeCommandViaContext32(msg) {
    if (typeof commandRouter === 'function') return commandRouter(msg);
    const readScenarios = () => { try { return ctx.scenarios || null; } catch { return null; } };
    const readVms = () => { try { return ctx.vms || null; } catch { return null; } };
    const readController = () => { try { return ctx.controller || null; } catch { return null; } };
    return createCommandRouter32({ scenarios: readScenarios(), vms: readVms(), controller: readController(), log })(msg);
  }

  async function handleCommandEvent32(event, data) {
    if (role !== 'writer') {
      stats.commandsIgnored += 1;
      return { ignored: 'viewer' };
    }
    const d = data && typeof data === 'object' ? data : {};
    const commandId = d.command_id || d.commandId || d.id || null;
    if (commandId && processedCommands.has(commandId)) return { duplicate: true, command_id: commandId };
    let full = null;
    if (commandId && (event === 'command.created' || event === 'commands.created')) {
      full = await readCommandFromTransport32(activeTransport, commandId);
    }
    const command = full && typeof full === 'object' ? full : {};
    const currentStatus = typeof command.status === 'string' ? command.status : null;
    if (currentStatus === 'applied' || currentStatus === 'rejected' || currentStatus === 'expired') {
      stats.commandsIgnored += 1;
      if (commandId) processedCommands.add(commandId);
      return { ignored: currentStatus };
    }
    const commandType = String(command.type || command.action || d.type || (event.startsWith('cmd.') ? event.slice(4) : event));
    const payload = command.payload && typeof command.payload === 'object' && !Array.isArray(command.payload)
      ? command.payload
      : (d.payload && typeof d.payload === 'object' && !Array.isArray(d.payload)
        ? d.payload
        : (event.startsWith('cmd.') ? d : (typeof command.payload === 'object' && command.payload ? command.payload : d)));
    // Lệnh quá 10 giây thì bỏ qua (không áp dụng, không ack): server/người gửi đánh expired.
    const createdAt = parseTimeMs32(command.created_at ?? d.created_at);
    const expiresAt = parseTimeMs32(command.expires_at ?? d.expires_at);
    const deadline = expiresAt !== null ? expiresAt : (createdAt !== null ? createdAt + COMMAND_TIMEOUT_MS_32 : null);
    if (deadline !== null && now() >= deadline) {
      stats.commandsExpired += 1;
      if (commandId) processedCommands.add(commandId);
      recordCommand({ command_id: commandId, type: commandType, status: 'expired', reason_code: 'COMMAND_EXPIRED', at: now(), ignored: true });
      emitStatus();
      log(`[station] bỏ lệnh ${commandId || commandType} đã quá 10 giây`);
      return { ignored: 'expired', command_id: commandId };
    }
    if (commandId) processedCommands.add(commandId);
    recordCommand({ command_id: commandId, type: commandType, status: 'pending', at: now() });
    emitStatus();
    let result;
    try {
      result = routeCommandViaContext32({ type: commandType, event: event.startsWith('cmd.') ? event : undefined, data: payload, payload, command_id: commandId });
    } catch (error) {
      result = { ok: false, reason: error && error.message };
    }
    if (result === null || result === undefined) result = { ok: false, reason: 'COMMAND_UNSUPPORTED', reason_code: 'COMMAND_UNSUPPORTED' };
    const status = result.ok ? 'applied' : 'rejected';
    const reasonCode = status === 'rejected' ? String(result.reason_code || result.reason || 'COMMAND_REJECTED').slice(0, 80) : null;
    const appliedT = status === 'applied' ? simTimeNow32() : null;
    let ackOk = true;
    if (commandId && typeof activeTransport?.ackCommand === 'function') {
      try {
        await activeTransport.ackCommand(commandId, status, status === 'applied'
          ? { applied_t_sim: appliedT ?? 0 }
          : { reason_code: reasonCode });
      } catch (error) {
        ackOk = false;
        const code = error && (error.reasonCode || error.code);
        log(`[station] ack lệnh ${commandId} lỗi: ${error && error.message}`);
        if (code === 'LEASE_REQUIRED' || code === 'LEASE_LOST' || code === 'LEASE_EXPIRED' || (error && error.status === 403)) {
          handleLeaseLost({ reason_code: code || 'LEASE_LOST' });
        }
      }
    }
    if (status === 'applied') stats.commandsApplied += 1; else stats.commandsRejected += 1;
    recordCommand({
      command_id: commandId, type: commandType, status, at: now(),
      ...(reasonCode ? { reason_code: reasonCode } : {}),
      ...(appliedT !== null ? { applied_t_sim: appliedT } : {}),
      ack_ok: ackOk,
    });
    emitStatus();
    // Thông báo cho listener cũ (HUD/scenarios) sau khi đã áp dụng; lỗi listener không ảnh hưởng ack.
    for (const fn of [...listeners]) {
      safeCall32(fn, { event: event.startsWith('cmd.') ? event : `cmd.${commandType.replace(/_/g, '-')}`, type: commandType, data: payload, command_id: commandId }, log);
    }
    return { command_id: commandId, status, reason_code: reasonCode, applied_t_sim: appliedT, ack_ok: ackOk };
  }

  async function handleEvent(msg) {
    if (!msg || typeof msg !== 'object') return null;
    const event = typeof msg.event === 'string' ? msg.event : (typeof msg.type === 'string' ? msg.type : '');
    if (!event) return null;
    const data = msg.data && typeof msg.data === 'object' ? msg.data : (msg.payload && typeof msg.payload === 'object' ? msg.payload : {});
    if (event === 'command.created' || event === 'commands.created' || event.startsWith('cmd.')) {
      return handleCommandEvent32(event, data);
    }
    return null;
  }

  function beginActive() {
    if (stopped || !activeTransport) return;
    if (unsubscribeEvents) { try { unsubscribeEvents(); } catch { /* bỏ qua */ } unsubscribeEvents = null; }
    bindPagehide();
    if (typeof activeTransport.subscribe === 'function') {
      try {
        unsubscribeEvents = activeTransport.subscribe(msg => { void handleEvent(msg); });
      } catch (error) {
        log(`[station] không nghe được sự kiện: ${error && error.message}`);
      }
    }
    if (typeof activeTransport.ackCommand === 'function' || typeof activeTransport.acquireStation === 'function') {
      void acquireLease();
    } else {
      setRole('writer', null);
    }
  }

  function attachTransport(nextTransport, { mode: nextMode = 'online', label: nextLabel = null, reason = null, dispose = null } = {}) {
    if (stopped) return false;
    if (activeTransport && activeTransport !== nextTransport) {
      if (unsubscribeEvents) { try { unsubscribeEvents(); } catch { /* bỏ qua */ } unsubscribeEvents = null; }
    }
    activeTransport = nextTransport;
    transportMode = nextMode || 'online';
    transportLabel = nextLabel;
    transportDispose = dispose;
    role = 'viewer';
    lease = null;
    leaseLostReason = null;
    batchQueue.pause();
    if (segmentTimer !== null) { try { clearTimer(segmentTimer); } catch { /* bỏ qua */ } segmentTimer = null; }
    emitStatus();
    if (startRequested || started) beginActive();
    return true;
  }

  function start() {
    if (stopped) return;
    started = true;
    startRequested = true;
    if (!activeTransport) return;
    beginActive();
  }

  async function stop() {
    if (stopped) return;
    stopped = true;
    unbindPagehide();
    if (unsubscribeEvents) { try { unsubscribeEvents(); } catch { /* bỏ qua */ } unsubscribeEvents = null; }
    if (segmentTimer !== null) { try { clearTimer(segmentTimer); } catch { /* bỏ qua */ } segmentTimer = null; }
    try { await releaseLease('stop'); } catch { /* bỏ qua */ }
    batchQueue.stop();
    if (typeof transportDispose === 'function') { try { transportDispose(); } catch { /* bỏ qua */ } }
    emitStatus();
  }

  function enqueueRecord(record) {
    const res = batchQueue.enqueue(record);
    emitStatus();
    return res;
  }

  return {
    handlesCommands32: true,
    stationId,
    requestPath,
    // Gắn transport v2 sau khi cầu nối nạp xong (hoặc đổi sang memory ngoại tuyến).
    attachTransport,
    start,
    stop,
    dispose: stop,
    acquireLease,
    releaseLease,
    handleLeaseLost,
    handleEvent,
    // --- API tương thích vòng trạm/HUD cũ ---
    sendViolation(record, evidence = []) {
      const body = toViolationBody32(record, { now, sessionId });
      // Khoá trùng lặp theo id vi phạm (đã gồm thời điểm sim + phiên trạm): cùng bản ghi gửi lại bị bỏ,
      // cùng xe/nút nhưng khác thời điểm là hai vi phạm khác nhau (M1-LIVE-FIX).
      const key = body.id;
      const res = enqueueRecord({ kind: 'violation', dedupe: 'drop', key, body, evidence: list(evidence).map(e => ({ kind: e.kind, dataUrl: e.dataUrl })) });
      if (res.queued) stats.violationsQueued += 1;
      return { id: body.id, queued: !!res.queued, duplicate: !!res.duplicate, key };
    },
    // Metrics/số liệu đoạn ghi thẳng RTDB live/segments (gộp tối đa mỗi 5 giây), không gọi Function.
    sendMetrics(payload) {
      return enqueueSegment32('metrics', payload);
    },
    sendHeat(payload) {
      return enqueueSegment32('heat', payload);
    },
    sendSegments(payload, id = 'default') {
      return enqueueSegment32(id, payload);
    },
    // Khung camera không có route Function (chỉ có POST /api/station/events cho vi phạm) và không lưu Cloud Storage.
    sendFrame() {
      return true;
    },
    flush: async () => {
      const queued = await batchQueue.flush();
      const written = await flushSegments32(false);
      return written || queued;
    },
    flushSegments: () => flushSegments32(true),
    pendingCount: async () => batchQueue.size(),
    deadLetterCount: () => stats.deadLetters,
    deadLetters: () => deadLetters.map(entry => ({ ...entry })),
    connectionState: () => (transportMode === 'online' ? 'online' : 'offline'),
    mode: () => transportMode,
    role: () => role,
    isWriter: () => role === 'writer',
    statusLabel: currentLabel,
    lease: () => (lease ? { ...lease } : null),
    leaseLostReason: () => leaseLostReason,
    state: stateSnapshot,
    lastCommand: () => (lastCommand ? { ...lastCommand } : null),
    commandLog: () => commandLog.map(entry => ({ ...entry })),
    stats: () => ({ ...stats, queue: batchQueue.stats() }),
    onStatus(fn) {
      if (typeof fn !== 'function') return () => {};
      statusSubs.add(fn);
      safeCall32(fn, stateSnapshot(), log);
      return () => statusSubs.delete(fn);
    },
    onCommand(fn) {
      if (typeof fn !== 'function') return () => {};
      listeners.push(fn);
      return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); };
    },
  };
}

// Gắn bảng trạng thái trạm vào HUD: nhãn "Đang ghi"/"Đang xem"/"Ngoại tuyến", nút "Nhận quyền trạm"
// khi tab không giữ lease, và dòng trạng thái lệnh gần nhất (pending → applied/rejected/expired).
export function mountStationModeUi32(client, { root = (typeof document !== 'undefined' ? document : null), host = '#smartHud32' } = {}) {
  if (!client || !root || typeof root.createElement !== 'function') {
    return { update() {}, dispose() {} };
  }
  const doc = root.documentElement ? root : root;
  if (root.querySelector && root.querySelector('#stationMode32')) {
    return { update() {}, dispose() {} };
  }
  const hostEl = (root.querySelector && root.querySelector(host)) || (doc && doc.body);
  if (!hostEl || typeof hostEl.append !== 'function') return { update() {}, dispose() {} };
  const box = doc.createElement('div');
  box.id = 'stationMode32';
  box.className = 'station-mode32';
  box.setAttribute('aria-label', 'Trạng thái trạm 3D');
  const labelEl = doc.createElement('p');
  labelEl.id = 'stationModeLabel32';
  labelEl.setAttribute('role', 'status');
  labelEl.setAttribute('aria-live', 'polite');
  const cmdsEl = doc.createElement('p');
  cmdsEl.id = 'stationCommandStatus32';
  cmdsEl.setAttribute('aria-live', 'polite');
  const button = doc.createElement('button');
  button.type = 'button';
  button.id = 'stationTakeLease32';
  button.textContent = 'Nhận quyền trạm';
  box.append(labelEl, cmdsEl, button);
  hostEl.append(box);

  const update = snap => {
    const s = snap || client.state();
    labelEl.textContent = `Trạm: ${s.label}`;
    box.dataset.mode = s.mode;
    box.dataset.role = s.role;
    box.dataset.label = s.label;
    labelEl.dataset.mode = s.mode;
    labelEl.dataset.role = s.role;
    const last = s.lastCommand;
    if (last) {
      const reason = last.reason_code ? ` · ${last.reason_code}` : '';
      cmdsEl.textContent = `Lệnh ${last.command_id || last.type || ''}: ${last.status}${reason}`;
      cmdsEl.dataset.status = last.status;
    } else {
      cmdsEl.textContent = 'Chưa có lệnh';
      cmdsEl.dataset.status = '';
    }
    const showButton = s.mode !== 'booting' && s.role !== 'writer';
    button.hidden = !showButton;
    button.disabled = !showButton;
  };
  const onClick = () => {
    button.disabled = true;
    Promise.resolve(client.acquireLease()).then(() => update()).catch(() => update());
  };
  if (typeof button.addEventListener === 'function') button.addEventListener('click', onClick);
  else button.onclick = onClick;
  const unsubscribe = client.onStatus(update);
  update();
  return {
    update,
    dispose() {
      if (typeof unsubscribe === 'function') unsubscribe();
      if (typeof button.removeEventListener === 'function') button.removeEventListener('click', onClick);
      if (box.remove) box.remove();
    },
  };
}
