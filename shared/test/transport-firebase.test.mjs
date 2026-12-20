// Test bản TrafficTransport Firebase trên emulator riêng (M1-TRANSPORT).
// Chạy: npm run test:transport:emu
// (firebase emulators:exec --config firebase.transport-test.json --project demo-smtf-transport ...)
// Cổng riêng: Auth 9199, Firestore 8280, Database 9100 (tránh emulator mặc định của lát khác).
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { initializeApp as initAdminApp, deleteApp as deleteAdminApp } from 'firebase-admin/app';
import { getFirestore as getAdminFirestore } from 'firebase-admin/firestore';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import { getDatabase as getAdminDatabase } from 'firebase-admin/database';
import {
  ApiError,
  COMMAND_EXPIRED_REASON,
  createFirebaseTransport,
  openPublicSession,
} from '../transport/index.ts';
import { summarizeCounters } from '../rules/counters.ts';
import { penaltyFor, penaltyOf } from '../rules/penalty.ts';
import { CAMERAS, CLUSTERS, VIOLATION_LIFECYCLE } from '../gen/catalog.ts';
import { buildSeedData, loadCatalog } from '../../firebase/seed.mjs';

const PROJECT = process.env.SMTF_TRANSPORT_PROJECT || 'demo-smtf-transport';
const HOST = '127.0.0.1';
const PORTS = {
  auth: Number(process.env.SMTF_AUTH_PORT || 9199),
  firestore: Number(process.env.SMTF_FIRESTORE_PORT || 8280),
  database: Number(process.env.SMTF_RTDB_PORT || 9100),
};
const DATABASE_URL = `http://${HOST}:${PORTS.database}?ns=${PROJECT}-default-rtdb`;
const BASE = {
  useEmulator: true,
  emulators: { host: HOST, auth: PORTS.auth, firestore: PORTS.firestore, database: PORTS.database },
  projectId: PROJECT,
};
const PASSWORD = 'SaiGon@2026';
const OFFICER = { email: 'officer1@smtf.demo', password: PASSWORD };
const STATION = { email: 'station-3d@smtf.demo', password: PASSWORD };
const CITIZEN = { email: 'citizen1@smtf.demo', password: PASSWORD };

// Khi chạy lẫn trong npm run test:shared (không có emulator), bỏ qua có ghi rõ lý do.
// Chạy đầy đủ bằng npm run test:transport:emu.
const EMULATOR_AVAILABLE = Boolean(process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST);
const SKIP_REASON = EMULATOR_AVAILABLE ? false : 'Cần Firebase Emulator; chạy npm run test:transport:emu';
if (EMULATOR_AVAILABLE) process.env.FIREBASE_DATABASE_EMULATOR_HOST ??= `${HOST}:${PORTS.database}`;

let adminApp;
let adminDb;
let adminAuth;
let adminRtdb;
const transports = [];
const sessions = [];
const servers = [];

function makeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: key => map.delete(key),
  };
}

function fakeEventTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type) {
      for (const fn of listeners.get(type) ?? []) fn({ type });
    },
    count(type) {
      return listeners.get(type)?.size ?? 0;
    },
  };
}

function makeTransport(overrides = {}) {
  const transport = createFirebaseTransport({
    ...BASE,
    apiBaseUrl: overrides.apiBaseUrl ?? 'http://127.0.0.1:9',
    storage: overrides.storage === undefined ? makeStorage() : overrides.storage,
    ...overrides,
  });
  transports.push(transport);
  return transport;
}

const wait = (ms = 25) => new Promise(resolve => setTimeout(resolve, ms));

async function waitFor(predicate, { timeoutMs = 6000, intervalMs = 25, label = 'điều kiện' } = {}) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await predicate()) return;
    await wait(intervalMs);
  }
  throw new Error(`Hết thời gian chờ ${label}.`);
}

async function clearFirestore() {
  for (const name of ['events', 'violations', 'sessions', 'profiles', 'meta']) {
    const snapshot = await adminDb.collection(name).get();
    for (const doc of snapshot.docs) await doc.ref.delete();
  }
}

async function clearRtdb() {
  await adminRtdb.ref().remove();
}

async function ensureUser(uid, email, claims) {
  try {
    await adminAuth.getUser(uid);
    await adminAuth.updateUser(uid, { email, password: PASSWORD, emailVerified: true, disabled: false });
  } catch (error) {
    if (error?.code !== 'auth/user-not-found') throw error;
    await adminAuth.createUser({ uid, email, password: PASSWORD, emailVerified: true });
  }
  await adminAuth.setCustomUserClaims(uid, claims);
}

async function seedEvent(seq, type, payload = {}) {
  await adminDb.collection('events').doc(String(seq).padStart(4, '0')).set({
    seq,
    type,
    at: new Date(Date.UTC(2026, 11, 20, 0, 0, seq)).toISOString(),
    actor: 'system',
    role: 'system',
    target_type: 'test',
    target_id: `T-${seq}`,
    payload,
  });
}

async function seedLiveEvent(seq, type, overrides = {}) {
  const item = {
    id: `VIO-${seq}`,
    seq,
    type,
    code: 'RED-LIGHT',
    node: 'HX-01',
    at: new Date(Date.UTC(2026, 11, 20, 0, 0, seq)).toISOString(),
    ...overrides,
  };
  await adminRtdb.ref(`live/events/${seq}`).set(item);
  return item;
}

async function seedLiveSummary(overrides = {}) {
  const byStatus = {
    needs_review: 0,
    confirmed: 0,
    notified: 1,
    paid: 0,
    appealed: 0,
    upheld: 0,
    cancelled: 0,
    dismissed: 0,
    ...(overrides.byStatus || {}),
  };
  const summary = {
    byStatus,
    totalAmount: 0,
    dueAmount: 0,
    paidAmount: 0,
    licensePointsUsed: 0,
    last_seq: 0,
    updated_at: '2026-12-20T00:00:00.000Z',
    ...overrides,
    byStatus,
  };
  await adminRtdb.ref('live/summary').set(summary);
  return summary;
}

function violationDoc(spec) {
  const policy = spec.excess_kmh !== undefined
    ? penaltyOf(spec.violation_code, spec.vehicle_class, spec.excess_kmh)
    : penaltyFor(spec.violation_code, spec.vehicle_class);
  const verified = policy.verified === true;
  const fineVnd = verified && typeof policy.vnd_min === 'number' ? Math.max(0, Math.trunc(policy.vnd_min)) : 0;
  const points = verified && typeof policy.license_deduction_points === 'number'
    ? Math.max(0, Math.trunc(policy.license_deduction_points)) : 0;
  return {
    id: spec.id,
    violation_code: spec.violation_code,
    status: spec.status,
    plate: '51K-888.88',
    vehicle_class: spec.vehicle_class,
    occurred_at: '2026-12-18T01:00:00.000Z',
    node_id: 'HX-01',
    camera_id: 'CAM-HX-001',
    created_at: '2026-12-18T01:00:00.000Z',
    ...(spec.excess_kmh !== undefined ? { excess_kmh: spec.excess_kmh } : {}),
    penalty: {
      vnd_min: policy.vnd_min,
      vnd_max: policy.vnd_max,
      license_deduction_points: policy.license_deduction_points,
      source: policy.source,
      verified: policy.verified,
    },
    fine_vnd: fineVnd,
    points,
  };
}

async function startStubServer() {
  const commands = [];
  const requests = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString('utf8');
    let body = null;
    try {
      body = raw ? JSON.parse(raw) : null;
    } catch {
      body = null;
    }
    requests.push({ method: req.method, url: req.url, headers: req.headers, body });
    const json = (status, payload) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(payload));
    };
    if (req.method === 'GET' && req.url === '/api/v1/ping') {
      json(200, { ok: true, pong: true });
      return;
    }
    if (req.method === 'GET' && req.url === '/media/sample/x.txt') {
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('ảnh mẫu');
      return;
    }
    const commandMatch = /^\/api\/commands\/([^/]+)$/.exec(req.url || '');
    if (req.method === 'GET' && commandMatch) {
      const snap = await adminRtdb.ref(`commands/${commandMatch[1]}`).once('value');
      if (snap.exists()) json(200, snap.val());
      else json(404, { error: { code: 'NOT_FOUND', message: 'Không có lệnh.' } });
      return;
    }
    if (req.method === 'POST' && req.url === '/api/commands') {
      if (!req.headers.authorization || !String(req.headers.authorization).startsWith('Bearer ')) {
        json(401, { error: { code: 'UNAUTHENTICATED', message: 'Thiếu token.' } });
        return;
      }
      if (body && body.action === 'denied') {
        json(403, { error: { code: 'FORBIDDEN', message: 'Không được phát lệnh này.' } });
        return;
      }
      const nowMs = Date.now();
      const commandId = `cmd-${commands.length + 1}`;
      let record;
      if (body && body.action === 'stale') {
        // Function đã tạo lệnh từ lâu; tab quay lại sau đó phải thấy expired ngay, không chờ 10 giây.
        record = {
          command_id: commandId,
          status: 'pending',
          created_at: nowMs - 20_000,
          expires_at: nowMs - 10_000,
        };
      } else {
        record = {
          command_id: commandId,
          status: 'pending',
          created_at: nowMs,
          expires_at: nowMs + 10_000,
        };
      }
      await adminRtdb.ref(`commands/${commandId}`).set({ ...record, ...(body ?? {}), ...record });
      commands.push({ ...record, body });
      json(200, {
        command_id: record.command_id,
        status: record.status,
        created_at: record.created_at,
        expires_at: record.expires_at,
      });
      return;
    }
    json(404, { error: { code: 'NOT_FOUND', message: 'Không có route.' } });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const entry = {
    url: `http://127.0.0.1:${port}`,
    commands,
    requests,
    close: () => new Promise(resolve => server.close(resolve)),
  };
  servers.push(entry);
  return entry;
}

before(async () => {
  if (!EMULATOR_AVAILABLE) return;
  assert.ok(PROJECT.startsWith('demo-'), 'project test phải có tiền tố demo-');
  adminApp = initAdminApp({ projectId: PROJECT, databaseURL: DATABASE_URL }, 'smtf-transport-test-admin');
  adminDb = getAdminFirestore(adminApp);
  adminAuth = getAdminAuth(adminApp);
  adminRtdb = getAdminDatabase(adminApp);
  await ensureUser('officer1', OFFICER.email, { role: 'officer' });
  await ensureUser('station-3d', STATION.email, { role: 'station' });
  await ensureUser('citizen1', CITIZEN.email, { role: 'citizen' });
});

after(async () => {
  if (!adminApp) return;
  await clearFirestore();
  await clearRtdb();
  await deleteAdminApp(adminApp);
});

afterEach(async () => {
  for (const session of sessions.splice(0)) {
    try {
      session.close();
    } catch {
      // Bỏ qua.
    }
  }
  for (const transport of transports.splice(0)) {
    try {
      transport.dispose();
    } catch {
      // Bỏ qua.
    }
  }
  for (const server of servers.splice(0)) {
    await server.close();
  }
  await wait(60);
});

test('snapshot dùng truy vấn tổng hợp count()/sum() khớp shared/rules/counters', { skip: SKIP_REASON }, async () => {
  await clearFirestore();
  await clearRtdb();
  // Dùng đúng bộ vi phạm của seed chuẩn (firebase/seed.mjs) gồm cả SPEED và penalty chưa xác minh,
  // cộng 20 bản thêm để chứng minh snapshot không tải cả danh sách vi phạm.
  const seed = buildSeedData(loadCatalog());
  const docs = [...seed.collections.violations.values()].map(doc => ({ ...doc }));
  const statuses = VIOLATION_LIFECYCLE.states.map(state => state.id);
  for (let index = 0; index < 20; index += 1) {
    docs.push(violationDoc({
      id: `V-EXTRA-${index + 1}`,
      status: statuses[index % statuses.length],
      violation_code: index % 2 === 0 ? 'RED-LIGHT' : 'WRONG-TURN',
      vehicle_class: index % 2 === 0 ? 'car' : 'motorbike',
    }));
  }
  for (const doc of docs) await adminDb.collection('violations').doc(doc.id).set(doc);
  await seedEvent(1, 'violation.notified', { id: 'V3' });
  await seedEvent(2, 'violation.paid', { id: 'V4' });
  await seedEvent(3, 'violation.dismissed', { id: 'V8' });

  await adminRtdb.ref('live/junctions/HX-C1').set({
    phase: 'green',
    group: 0,
    decision: { t_sim: 60.1, group: 1, action: 'switch', reason_code: 'PRESSURE', queue: [6, 16], exit_capacity: [7, 12], score: [1.2, 9.3] },
  });
  await adminRtdb.ref('live/kpi').set({
    wait_avg_s: 11.2, queue_max: 16, flow_per_min: 24, trips_completed: 12, admission_wait: 2, recoveries: 0,
    updated_at: '2026-12-20T01:00:00.000Z', revision: 42,
  });
  await adminRtdb.ref('live/cameras/CAM-HX-001').set({
    frame_id: 'frame-0001', source: 'live', status: 'ready', captured_at: '2026-12-20T01:00:06.000Z', width: 1280, height: 720,
  });
  await adminRtdb.ref('live/station').set({ id: 'station-1', last_seen_at: '2026-12-20T01:00:06.000Z' });
  await adminRtdb.ref('live/simulation').set({ seed: 31031, scenario: 'lane-block', mode: 'smart', t_sim: 60.1, paused: false });
  await adminRtdb.ref('live/routes/XE-1').set({
    vehicle_id: 'XE-MAU-01', origin: 'Hàng Xanh', destination: 'Nguyễn Văn Thương',
    junction_ids: ['HX-C1', 'HX-C2'], state: 'running', reason_code: 'REROUTED',
  });

  const transport = makeTransport({ credentials: OFFICER, buildId: 'test-build', storage: makeStorage() });
  const snap = await transport.snapshot();
  const expected = summarizeCounters(docs);

  assert.equal(snap.snapshot_version, 'plan-2026-12');
  assert.equal(snap.build_id, 'test-build');
  assert.equal(snap.revision, 42);
  assert.equal(snap.last_seq, 3);
  assert.deepEqual(snap.counters, expected);
  assert.ok(snap.counters.totalAmount > 0, 'tổng tiền phải lớn hơn 0');
  assert.ok(snap.counters.due > 0 && snap.counters.pendingReview > 0 && snap.counters.completed > 0);
  assert.ok(snap.counters.licensePointsUsed > 0 && snap.counters.licensePointsRemaining < snap.counters.licensePointsMax);

  const cluster = CLUSTERS.find(item => item.id === 'HX-C1');
  const junction = snap.junctions.find(item => item.junction_id === 'HX-C1');
  assert.ok(junction);
  assert.deepEqual(junction.node_ids, [...cluster.junctionIds]);
  assert.equal(junction.label, cluster.name);
  assert.equal(junction.phase, 'green');
  assert.equal(junction.group, 0);
  assert.equal(junction.decision.reason_code, 'PRESSURE');
  assert.deepEqual(junction.decision.queue, [6, 16]);

  const camera = snap.cameras.find(item => item.camera_id === 'CAM-HX-001');
  assert.equal(snap.cameras.length, CAMERAS.length);
  assert.equal(camera.junction_id, 'HX-C1');
  assert.equal(camera.frame_id, 'frame-0001');
  assert.equal(camera.source, 'live');
  assert.equal(camera.status, 'ready');
  assert.equal(camera.width, 1280);

  assert.equal(snap.kpi.wait_avg_s, 11.2);
  assert.equal(snap.kpi.trips_completed, 12);
  assert.equal(snap.simulation.seed, 31031);
  assert.equal(snap.simulation.mode, 'smart');
  assert.equal(snap.routes.length, 1);
  assert.equal(snap.routes[0].reason_code, 'REROUTED');
  assert.equal(snap.station.status, 'stale');
  assert.equal(snap.station.id, 'station-1');

  // 12 truy vấn tổng hợp (8 count + 4 sum) + 1 truy vấn last_seq = 13 lượt đọc,
  // không đọc từng tài liệu vi phạm.
  const reads = transport.getMetrics().firestoreReads;
  assert.equal(reads, 13, `snapshot phải là 13 lượt đọc tổng hợp, đo được: ${reads}`);
});

test('snapshot: số lượt đọc không đổi khi có 1 hay 500 vi phạm', { skip: SKIP_REASON }, async () => {
  await clearFirestore();
  await clearRtdb();
  const small = makeTransport({ credentials: OFFICER, storage: makeStorage() });
  await adminDb.collection('violations').doc('V-SMALL-1').set(violationDoc({
    id: 'V-SMALL-1', status: 'notified', violation_code: 'RED-LIGHT', vehicle_class: 'car',
  }));
  const snapSmall = await small.snapshot();
  const readsSmall = small.getMetrics().firestoreReads;
  assert.equal(readsSmall, 13, `1 vi phạm phải đọc 13 lượt, đo được ${readsSmall}`);
  assert.equal(snapSmall.counters.due, 1);

  await clearFirestore();
  const statuses = VIOLATION_LIFECYCLE.states.map(state => state.id);
  const docs = [];
  for (let index = 0; index < 500; index += 1) {
    const code = index % 2 === 0 ? 'RED-LIGHT' : 'WRONG-TURN';
    const vehicleClass = index % 3 === 0 ? 'motorbike' : 'car';
    const doc = violationDoc({
      id: `V-MANY-${index + 1}`,
      status: statuses[index % statuses.length],
      violation_code: code,
      vehicle_class: vehicleClass,
    });
    docs.push(doc);
    if ((index + 1) % 100 === 0) {
      const batch = adminDb.batch();
      for (const item of docs.slice(index - 99, index + 1)) {
        batch.set(adminDb.collection('violations').doc(item.id), item);
      }
      await batch.commit();
    }
  }
  const large = makeTransport({ credentials: OFFICER, storage: makeStorage() });
  const snapLarge = await large.snapshot();
  const readsLarge = large.getMetrics().firestoreReads;
  assert.equal(readsLarge, 13, `500 vi phạm phải đọc đúng 13 lượt như 1 vi phạm, đo được ${readsLarge}`);
  assert.equal(readsLarge, readsSmall);
  assert.deepEqual(snapLarge.counters, summarizeCounters(docs));
  assert.ok(snapLarge.counters.totalAmount > 0 && snapLarge.counters.licensePointsUsed > 0);
});

test('snapshot người xem đọc live/summary trên RTDB: 0 lượt Firestore, đúng bộ đếm và last_seq', { skip: SKIP_REASON }, async () => {
  await clearFirestore();
  await clearRtdb();
  await seedLiveSummary({
    byStatus: { needs_review: 1, confirmed: 1, notified: 2, paid: 1, cancelled: 1 },
    totalAmount: 5_000_000,
    dueAmount: 2_000_000,
    paidAmount: 1_000_000,
    licensePointsUsed: 4,
    last_seq: 7,
  });
  const transport = makeTransport({ credentials: OFFICER, storage: makeStorage() });
  const snap = await transport.snapshot();
  assert.equal(snap.last_seq, 7);
  assert.equal(snap.counters.pendingReview, 1);
  assert.equal(snap.counters.due, 2);
  assert.equal(snap.counters.completed, 2, 'paid và cancelled là trạng thái kết thúc terminal');
  assert.equal(snap.counters.totalAmount, 5_000_000);
  assert.equal(snap.counters.dueAmount, 2_000_000);
  assert.equal(snap.counters.paidAmount, 1_000_000);
  assert.equal(snap.counters.licensePointsUsed, 4);
  assert.equal(snap.counters.licensePointsRemaining, 8);
  assert.deepEqual(snap.counters.byStatus, {
    needs_review: 1, confirmed: 1, notified: 2, paid: 1, cancelled: 1,
  });
  assert.equal(transport.getMetrics().firestoreReads, 0, 'không chạm count()/sum() Firestore khi có live/summary');
  assert.ok(transport.getMetrics().rtdbReads >= 1, 'đọc live/summary từ RTDB');
});

test('list danh sách Firestore cho cán bộ/công dân có limit và phân trang ổn định', { skip: SKIP_REASON }, async () => {
  await clearFirestore();
  await clearRtdb();
  for (let index = 1; index <= 5; index += 1) {
    const base = violationDoc({
      id: `V-LIST-${index}`,
      status: index === 5 ? 'confirmed' : 'notified',
      violation_code: index % 2 ? 'RED-LIGHT' : 'WRONG-TURN',
      vehicle_class: 'car',
    });
    await adminDb.collection('violations').doc(base.id).set({
      ...base,
      plate: index === 5 ? '59-X9 999.99' : '51K-888.88',
      occurred_at: new Date(Date.UTC(2026, 11, 20, 0, index, 0)).toISOString(),
      created_at: new Date(Date.UTC(2026, 11, 20, 0, index, 0)).toISOString(),
    });
  }
  const officer = makeTransport({ credentials: OFFICER, storage: makeStorage() });
  const firstPage = await officer.list({
    collection: 'violations',
    where: [{ field: 'status', op: '==', value: 'notified' }],
    orderBy: { field: 'occurred_at', direction: 'desc' },
    limit: 2,
  });
  assert.equal(firstPage.items.length, 2);
  assert.equal(firstPage.limit, 2);
  assert.equal(firstPage.hasMore, true);
  assert.ok(firstPage.nextCursor);
  assert.deepEqual(firstPage.items.map(item => item.id), ['V-LIST-4', 'V-LIST-3']);
  assert.ok(officer.getMetrics().firestoreReads > 0);
  const secondPage = await officer.list({
    collection: 'violations',
    where: [{ field: 'status', op: '==', value: 'notified' }],
    orderBy: { field: 'occurred_at', direction: 'desc' },
    limit: 2,
    cursor: firstPage.nextCursor,
  });
  assert.equal(secondPage.items.length, 2);
  assert.equal(secondPage.hasMore, false);
  assert.equal(secondPage.nextCursor, null);
  assert.deepEqual(secondPage.items.map(item => item.id), ['V-LIST-2', 'V-LIST-1']);

  // Công dân chỉ đọc được danh sách biển đã liên kết theo Security Rules; query có limit.
  await adminDb.collection('profiles').doc('citizen1').set({
    fullName: 'Nguyễn Văn A',
    linkedPlates: ['51K-888.88'],
    points: 8,
  });
  const citizen = makeTransport({ credentials: CITIZEN, storage: makeStorage() });
  const own = await citizen.list({
    collection: 'violations',
    where: [{ field: 'plate', op: '==', value: '51K-888.88' }],
    limit: 1,
  });
  assert.equal(own.items.length, 1);
  assert.equal(own.hasMore, true);
  assert.equal(own.items[0].plate, '51K-888.88');
});

test('subscribe nghe live/events RTDB theo seq, resync sau mở lại tab không mất/lặp, không đọc Firestore', { skip: SKIP_REASON }, async () => {
  await clearFirestore();
  await clearRtdb();
  await seedLiveEvent(1, 'violation.notified');
  await seedLiveEvent(2, 'payment.received');
  const storage = makeStorage();
  const storageKey = 'smtf:test:lastSeq';
  const first = makeTransport({ credentials: OFFICER, storage, storageKey });
  const received = [];
  const stop = first.subscribe(message => received.push(message), { sinceSeq: 0 });
  await waitFor(() => received.length === 2, { label: 'nhận 2 sự kiện đầu' });
  assert.deepEqual(received.map(item => item.seq), [1, 2]);
  assert.equal(received[0].event, 'violation.notified');
  assert.ok(!Number.isNaN(Date.parse(received[0].t)));
  assert.equal(received[0].data.id, 'VIO-1');
  assert.equal(received[0].data.code, 'RED-LIGHT');
  assert.equal(received[0].data.node, 'HX-01');
  assert.equal(JSON.stringify(received[0]).includes('plate'), false, 'sự kiện công khai không có biển số');
  assert.equal(storage.getItem(storageKey), '2');
  assert.equal(first.getMetrics().firestoreReads, 0, 'subscribe người xem không đọc Firestore events');

  await seedLiveEvent(3, 'violation.confirmed');
  await seedLiveEvent(4, 'complaint.resolved');
  await waitFor(() => received.length === 4, { label: 'nhận sự kiện mới' });
  assert.deepEqual(received.map(item => item.seq), [1, 2, 3, 4]);
  assert.equal(storage.getItem(storageKey), '4');
  // Resync khi listener đang chạy: không lặp sự kiện đã nhận.
  first.resync();
  await wait(150);
  assert.deepEqual(received.map(item => item.seq), [1, 2, 3, 4]);
  stop();
  stop();

  // Tab mới mở lại cùng sessionStorage: resync từ seq 4, nhận 5, 6.
  first.dispose();
  await wait(80);
  await seedLiveEvent(5, 'violation.notified');
  await seedLiveEvent(6, 'payment.received');
  const second = makeTransport({ credentials: OFFICER, storage, storageKey });
  const resumed = [];
  const stopSecond = second.subscribe(message => resumed.push(message), { sinceSeq: undefined });
  await waitFor(() => resumed.length === 2, { label: 'resync không mất sự kiện' });
  await wait(250);
  assert.deepEqual(resumed.map(item => item.seq), [5, 6]);

  // Bộ lọc topic: chỉ phát sự kiện khớp, con trỏ seq vẫn tiến theo toàn luồng.
  const topicSeen = [];
  const stopTopic = second.subscribe(message => topicSeen.push(message.seq), { topic: 'violation' });
  await wait(100);
  await seedLiveEvent(7, 'payment.received');
  await seedLiveEvent(8, 'violation.appealed');
  await waitFor(() => topicSeen.includes(8), { label: 'nhận sự kiện topic violation' });
  await wait(200);
  assert.deepEqual(topicSeen, [8]);
  assert.equal(storage.getItem(storageKey), '8');
  assert.equal(second.getMetrics().firestoreReads, 0);
  stopSecond();
  stopTopic();
  second.dispose();
});

test('subscribe: khoảng hở seq vượt N=200 thì gọi snapshot() một lần từ vòng đệm', { skip: SKIP_REASON }, async () => {
  await clearFirestore();
  await clearRtdb();
  // Vòng đệm chỉ còn 301..500 (200 mục cuối); summary.last_seq = 480 để phân biệt snapshot.
  await adminRtdb.ref('live/events').remove();
  const updates = {};
  for (let seq = 301; seq <= 500; seq += 1) {
    updates[String(seq)] = {
      id: `V-${seq}`,
      seq,
      type: 'violation.notified',
      code: 'RED-LIGHT',
      node: 'HX-01',
      at: new Date(Date.UTC(2026, 11, 20, 0, 0, seq)).toISOString(),
    };
  }
  await adminRtdb.ref('live/events').update(updates);
  await seedLiveSummary({ last_seq: 480, byStatus: { notified: 5 }, totalAmount: 1000, dueAmount: 1000 });
  const transport = makeTransport({ credentials: OFFICER, storage: makeStorage() });
  const seen = [];
  const stop = transport.subscribe(message => seen.push(message.seq), { sinceSeq: 100 });
  await waitFor(() => seen.length > 0, { label: 'nhận phần sau snapshot' });
  await wait(200);
  // snapshot() một lần đưa con trỏ tới 480, sau đó chỉ phát 481..500 thay vì 301..500.
  assert.deepEqual(seen, Array.from({ length: 20 }, (_, index) => 481 + index));
  assert.equal(transport.getMetrics().firestoreReads, 0, 'snapshot dùng live/summary RTDB');
  stop();
  transport.dispose();
});

test('hai tab tranh lease: đúng một bên thắng, bên kia nhận khi lease hết hạn/nhả; gia hạn 5 giây, hết hạn 15 giây', { skip: SKIP_REASON }, async () => {
  await clearFirestore();
  await clearRtdb();
  const targetA = fakeEventTarget();
  const stationA = makeTransport({
    credentials: STATION, holderId: 'tab-a', eventTarget: targetA,
    leaseRenewMs: 60_000, leaseTtlMs: 15_000, storage: makeStorage(),
  });
  const stationB = makeTransport({
    credentials: STATION, holderId: 'tab-b', eventTarget: fakeEventTarget(),
    leaseRenewMs: 60_000, leaseTtlMs: 15_000, storage: makeStorage(),
  });
  const leaseA = await stationA.acquireStation();
  // Security Rules M1-FIREBASE bắt holder = auth.uid; tab phân biệt bằng tab_id.
  assert.equal(leaseA.holder, 'station-3d');
  assert.equal(leaseA.tab_id, 'tab-a');
  assert.equal(leaseA.renew_every_ms, 60_000);
  assert.equal(leaseA.ttl_ms, 15_000);
  assert.ok(Math.abs(leaseA.expires_at - (Date.now() + 15_000)) < 2000);

  await assert.rejects(
    () => stationB.acquireStation(),
    error => error instanceof ApiError
      && error.status === 409
      && error.code === 'LEASE_CONFLICT'
      && error.reasonCode === 'LEASE_CONFLICT'
      && error.detail?.holder === 'station-3d'
      && error.detail?.tab_id === 'tab-a',
  );
  await wait(100);
  const heldByA = (await adminRtdb.ref('station/lease').get()).val();
  assert.equal(heldByA.holder, 'station-3d');
  assert.equal(heldByA.tab_id, 'tab-a');

  // Tab A đóng (pagehide) nhả lease: tab B chiếm được sau mốc nhả ngắn.
  assert.equal(targetA.count('pagehide'), 1);
  targetA.dispatch('pagehide');
  await waitFor(async () => {
    try {
      const lease = await stationB.acquireStation();
      return lease.tab_id === 'tab-b';
    } catch (error) {
      if (error?.code === 'LEASE_CONFLICT') return false;
      throw error;
    }
  }, { timeoutMs: 3000, label: 'tab B chiếm lease sau pagehide' });
  const heldByB = (await adminRtdb.ref('station/lease').get()).val();
  assert.equal(heldByB.holder, 'station-3d');
  assert.equal(heldByB.tab_id, 'tab-b');
  // Snapshot thấy trạm đang ở trạng thái active với lease hiện tại.
  const snap = await stationA.snapshot();
  assert.equal(snap.station.status, 'active');
  assert.equal(snap.station.lease.holder, 'station-3d');

  // Công dân và khách anonymous không giữ được lease trạm (thử khi lease đang trống).
  await adminRtdb.ref('station/lease').remove();
  const citizen = makeTransport({ credentials: CITIZEN, storage: makeStorage() });
  await assert.rejects(
    () => citizen.acquireStation(),
    error => error instanceof ApiError && error.code === 'FORBIDDEN' && error.reasonCode === 'LEASE_REQUIRED',
  );
  const anonymous = makeTransport({ credentials: { anonymous: true }, storage: makeStorage() });
  await anonymous.signInAnonymous();
  await assert.rejects(
    () => anonymous.acquireStation(),
    error => error instanceof ApiError && error.code === 'FORBIDDEN' && error.reasonCode === 'LEASE_REQUIRED',
  );

  // Mặc định 5 giây/15 giây: gia hạn theo chu kỳ 5 giây và mất lease khi tab khác chiếm.
  await adminRtdb.ref('station/lease').remove();
  const lost = [];
  const renewing = makeTransport({
    credentials: STATION, holderId: 'tab-renew', eventTarget: fakeEventTarget(),
    onLeaseLost: event => lost.push(event.reason_code), storage: makeStorage(),
  });
  const leaseRenew = await renewing.acquireStation();
  assert.equal(leaseRenew.renew_every_ms, 5000);
  assert.equal(leaseRenew.ttl_ms, 15000);
  const expiresBefore = leaseRenew.expires_at;
  await wait(5400);
  const valueAfter = (await adminRtdb.ref('station/lease').get()).val();
  assert.equal(valueAfter.holder, 'station-3d');
  assert.equal(valueAfter.tab_id, 'tab-renew');
  assert.ok(valueAfter.expires_at > expiresBefore + 3000, `lease phải được gia hạn sau 5 giây: ${expiresBefore} -> ${valueAfter.expires_at}`);
  assert.deepEqual(lost, []);

  // Tab khác chiếm mất lease (giả lập đồng hồ/ghi đè): chu kỳ gia hạn báo LEASE_LOST.
  await adminRtdb.ref('station/lease').set({ holder: 'tab-intruder', tab_id: 'tab-intruder', expires_at: Date.now() + 15_000 });
  await waitFor(() => lost.includes('LEASE_LOST'), { timeoutMs: 7000, label: 'báo mất lease' });
  renewing.dispose();
  stationA.dispose();
  stationB.dispose();
  citizen.dispose();
  anonymous.dispose();
});

test('sendCommand: ack applied/rejected, lỗi quyền trả ngay, không ack thì expired đúng 10 giây', { skip: SKIP_REASON }, async () => {
  await clearFirestore();
  await clearRtdb();
  const stub = await startStubServer();
  const transport = makeTransport({ credentials: OFFICER, apiBaseUrl: stub.url, storage: makeStorage() });
  const station = makeTransport({
    credentials: STATION, apiBaseUrl: stub.url, holderId: 'tab-ack', storage: makeStorage(),
    leaseRenewMs: 60_000,
  });
  await station.acquireStation();
  const station2 = makeTransport({
    credentials: STATION, apiBaseUrl: stub.url, holderId: 'tab-no-lease', storage: makeStorage(),
  });

  // 1) Trạm giữ lease ack applied.
  const appliedPromise = transport.sendCommand({ body: { action: 'hold', junction_id: 'HX-C1' } });
  await waitFor(() => stub.commands.length === 1, { label: 'POST /api/commands cho lệnh applied' });
  const first = stub.commands[0];
  assert.equal(first.status, 'pending');
  const post = stub.requests.find(item => item.method === 'POST' && item.url === '/api/commands');
  assert.ok(String(post.headers.authorization).startsWith('Bearer '), 'POST /api/commands phải có bearer token');
  assert.equal(post.body.action, 'hold');
  await station.ackCommand(first.command_id, 'applied', { reason_code: 'OVERRIDE', applied_t_sim: 42.5 });
  const applied = await appliedPromise;
  assert.equal(applied.status, 'applied');
  assert.equal(applied.command_id, first.command_id);
  assert.equal(applied.reason_code, 'OVERRIDE');
  assert.equal(applied.applied_t_sim, 42.5);
  assert.equal((await adminRtdb.ref(`commands/${first.command_id}/status`).get()).val(), 'applied');

  // Tab không giữ lease không được ack (Security Rules RTDB từ chối).
  await assert.rejects(
    () => station2.ackCommand('cmd-khong-co-lease', 'applied'),
    error => error instanceof ApiError
      && error.code === 'LEASE_REQUIRED'
      && error.reasonCode === 'LEASE_REQUIRED'
      && error.status === 409,
  );

  // 2) Trạm ack rejected kèm reason_code.
  const rejectedPromise = transport.sendCommand({ body: { action: 'priority', junction_id: 'HX-C1' } });
  await waitFor(() => stub.commands.length === 2, { label: 'POST /api/commands cho lệnh rejected' });
  const second = stub.commands[1];
  await station.ackCommand(second.command_id, 'rejected', { reason_code: 'COMMAND_REJECTED' });
  const rejected = await rejectedPromise;
  assert.equal(rejected.status, 'rejected');
  assert.equal(rejected.reason_code, 'COMMAND_REJECTED');

  // 3) Lỗi quyền: trả ngay, không chờ 10 giây, không tạo lệnh.
  const deniedStart = Date.now();
  await assert.rejects(
    () => transport.sendCommand({ body: { action: 'denied' } }),
    error => error instanceof ApiError && error.status === 403 && error.code === 'FORBIDDEN',
  );
  assert.ok(Date.now() - deniedStart < 1000, 'lỗi quyền phải trả ngay');
  assert.equal(stub.commands.length, 2);

  // 4) Lệnh đã quá 10 giây trước khi tab quay lại: expired ngay, không chờ thêm.
  const staleStart = Date.now();
  const stale = await transport.sendCommand({ body: { action: 'stale' } });
  assert.equal(stale.status, 'expired');
  assert.equal(stale.reason_code, COMMAND_EXPIRED_REASON);
  assert.ok(Date.now() - staleStart < 1500, 'lệnh quá hạn phải expired ngay khi tab quay lại');

  // 5) Lệnh không có ack: expired đúng 10 giây (±1 giây).
  const startedAt = Date.now();
  const expired = await transport.sendCommand({ body: { action: 'hold', no_ack: true } });
  const elapsed = Date.now() - startedAt;
  assert.equal(expired.status, 'expired');
  assert.equal(expired.reason_code, COMMAND_EXPIRED_REASON);
  assert.ok(elapsed >= 9000 && elapsed <= 11000, `lệnh không ack phải expired 10 giây ±1 giây, đo được ${elapsed}ms`);
  assert.equal((await adminRtdb.ref(`commands/${expired.command_id}/status`).get()).val(), 'pending');
  // Client tự đánh expired thì gọi GET /api/commands/:id để Function ghi expired trên RTDB.
  await waitFor(
    () => stub.requests.some(item => item.method === 'GET' && item.url === `/api/commands/${expired.command_id}`),
    { timeoutMs: 2000, label: 'GET /api/commands/:id khi tự đánh expired' },
  );
  assert.ok(stub.requests.some(item => item.method === 'GET' && item.url === `/api/commands/${stale.command_id}`),
    'lệnh quá hạn khi tab quay lại cũng gọi GET /api/commands/:id');

  // 6) request/readMedia cơ bản.
  const pong = await transport.request({ method: 'GET', path: '/api/v1/ping' });
  assert.deepEqual(pong, { ok: true, pong: true });
  const blob = await transport.readMedia('/media/sample/x.txt');
  assert.equal(await blob.text(), 'ảnh mẫu');
  await assert.rejects(
    () => transport.readMedia('/media/sample/missing.jpg'),
    error => error instanceof ApiError && error.status === 404 && error.code === 'NOT_FOUND',
  );
  station.dispose();
  station2.dispose();
  transport.dispose();
});

test('phiên public dùng Anonymous Auth, ghi sessions/{uid} và giới hạn lượt ghi mỗi phút', { skip: SKIP_REASON }, async () => {
  await clearFirestore();
  await clearRtdb();
  const session = await openPublicSession({
    ...BASE,
    maxWritesPerMinute: 3,
    storage: makeStorage(),
    metrics: undefined,
  });
  sessions.push(session);
  assert.equal(typeof session.uid, 'string');
  assert.ok(session.uid.length > 0);
  const firstWrite = await session.write({ payload: 'xin chào phiên public', status: 'viewing' });
  assert.deepEqual(firstWrite, { uid: session.uid, ok: true, writes: 1, remaining: 2 });
  const saved = await adminDb.collection('sessions').doc(session.uid).get();
  assert.equal(saved.exists, true);
  assert.equal(saved.data().payload, 'xin chào phiên public');
  assert.equal(saved.data().writes, 1);
  // Rules bắt updatedAt == request.time và mỗi lần ghi cách nhau tối thiểu 2 giây.
  await wait(2150);
  await session.write({ payload: 'bước 2', status: 'viewing' });
  await wait(2150);
  await session.write({ payload: 'bước 3', status: 'viewing' });
  await assert.rejects(
    () => session.write({ payload: 'bước 4', status: 'viewing' }),
    error => error instanceof ApiError
      && error.status === 429
      && error.code === 'QUOTA_EXCEEDED'
      && error.reasonCode === 'QUOTA_SESSION_LIMIT',
  );
  const afterLimit = await adminDb.collection('sessions').doc(session.uid).get();
  assert.equal(afterLimit.data().payload, 'bước 3');
  session.close();
  await assert.rejects(() => session.write({ payload: 'đã đóng' }), error => error.status === 409);

  // Seed user công dân đọc hồ sơ; anonymous không đọc được session của người khác.
  const other = await openPublicSession({ ...BASE, storage: makeStorage() });
  sessions.push(other);
  assert.notEqual(other.uid, session.uid);
  await adminDb.collection('sessions').doc('session-cua-nguoi-khac').set({ payload: 'riêng tư' });
  const otherTransport = makeTransport({ credentials: { anonymous: true }, storage: makeStorage() });
  await otherTransport.signInAnonymous();
  const { doc: fsDoc, getDoc } = await import('firebase/firestore');
  await assert.rejects(
    () => getDoc(fsDoc(otherTransport.firestoreInstance(), 'sessions', 'session-cua-nguoi-khac')),
    () => true,
  );
});

test('snapshot có seq nhỏ hơn mốc đã lưu không coi là reset: giữ con trỏ đã lưu, không tua ngược', { skip: SKIP_REASON }, async () => {
  await clearFirestore();
  await clearRtdb();
  await seedLiveEvent(1, 'violation.notified');
  await seedLiveEvent(2, 'violation.notified');
  await seedLiveEvent(3, 'violation.notified');
  await seedLiveSummary({ last_seq: 3 });
  const storage = makeStorage();
  const storageKey = 'smtf:test:no-reset';
  const transport = makeTransport({ credentials: OFFICER, storage, storageKey });
  const before = await transport.snapshot();
  assert.equal(before.last_seq, 3);
  assert.equal(storage.getItem(storageKey), '3');
  assert.equal(transport.getMetrics().firestoreReads, 0);

  // Nguồn trả seq nhỏ hơn mốc đã lưu: KHÔNG coi là reset, không tua con trỏ seq về sau.
  await adminRtdb.ref('live/events').remove();
  await seedLiveEvent(1, 'violation.notified');
  await seedLiveSummary({ last_seq: 1 });
  const afterLower = await transport.snapshot();
  assert.equal(afterLower.last_seq, 1);
  assert.equal(storage.getItem(storageKey), '3', 'mốc seq đã lưu không bị lùi');

  const seen = [];
  const stop = transport.subscribe(message => seen.push(message.seq), { sinceSeq: undefined });
  await wait(150);
  await seedLiveEvent(4, 'violation.appealed');
  await waitFor(() => seen.includes(4), { label: 'nhận sự kiện sau mốc đã lưu' });
  await wait(100);
  assert.deepEqual(seen, [4], 'sự kiện seq 4 phát đúng một lần, không lặp');
  assert.equal(storage.getItem(storageKey), '4');
  stop();
  transport.dispose();
});

test('publish đảo thứ tự (seq 6 trước 5) từ RTDB: giữ đệm, phát [5, 6], không mất và không lặp', { skip: SKIP_REASON }, async () => {
  await clearFirestore();
  await clearRtdb();
  await seedLiveEvent(4, 'violation.notified');
  await seedLiveSummary({ last_seq: 4 });
  const transport = makeTransport({ credentials: OFFICER, storage: makeStorage(), resyncDelayMs: 2000 });
  const seen = [];
  const stop = transport.subscribe(message => seen.push(message.seq), { sinceSeq: 4 });
  await wait(250);
  await seedLiveEvent(6, 'violation.confirmed');
  await wait(150);
  assert.deepEqual(seen, [], 'chưa phát seq 6 khi còn thiếu seq 5');
  await seedLiveEvent(5, 'violation.notified');
  await waitFor(() => seen.length === 2, { label: 'nhận đủ [5, 6] theo thứ tự' });
  await wait(200);
  assert.deepEqual(seen, [5, 6], 'phát theo thứ tự, không mất và không lặp');
  stop();
  transport.dispose();
});

test('người xem ẩn danh cold path (thiếu live/summary): gọi GET /api/live, 0 lượt đọc Firestore', { skip: SKIP_REASON }, async () => {
  await clearFirestore();
  await clearRtdb();
  const calls = [];
  const payload = {
    summary: {
      byStatus: { needs_review: 0, confirmed: 0, notified: 1, paid: 0, appealed: 0, upheld: 0, cancelled: 0, dismissed: 0 },
      totalAmount: 1000, dueAmount: 1000, paidAmount: 0, licensePointsUsed: 0, last_seq: 5,
      updated_at: '2026-12-20T00:00:00.000Z',
    },
    events: [{ id: 'VIO-0005', seq: 5, type: 'violation.notified', code: 'RED-LIGHT', node: 'HX-01', at: '2026-12-20T00:00:05.000Z' }],
    last_seq: 5,
  };
  const fakeFetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || 'GET' });
    return new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const transport = makeTransport({
    credentials: { anonymous: true },
    storage: makeStorage(),
    apiBaseUrl: 'http://127.0.0.1:8940',
    fetch: fakeFetch,
  });
  const snap = await transport.snapshot();
  assert.equal(snap.last_seq, 5);
  assert.equal(snap.counters.due, 1);
  assert.equal(snap.counters.totalAmount, 1000);
  assert.equal(calls.length, 1, 'cold path ẩn danh gọi GET /api/live đúng một lần');
  assert.equal(calls[0].url, 'http://127.0.0.1:8940/api/live');
  assert.equal(calls[0].method, 'GET');
  assert.equal(transport.getMetrics().firestoreReads, 0, 'ẩn danh không đọc Firestore kể cả khi thiếu summary');
  assert.ok(transport.getMetrics().rtdbReads >= 1);
  transport.dispose();
});

test('subscribe mặc định bắt đầu từ seq cuối khi không có sinceSeq lẫn mốc lưu', { skip: SKIP_REASON }, async () => {
  await clearFirestore();
  await clearRtdb();
  await seedLiveEvent(1, 'violation.notified');
  await seedLiveEvent(2, 'violation.notified');
  await seedLiveEvent(3, 'violation.notified');
  const storage = makeStorage();
  const transport = makeTransport({ credentials: OFFICER, storage, storageKey: 'smtf:test:default-start' });
  const seen = [];
  const stop = transport.subscribe(message => seen.push(message.seq));
  await wait(400);
  assert.deepEqual(seen, [], 'không phát lại lịch sử 1..3 khi chưa có sinceSeq/mốc lưu');
  assert.equal(transport.getMetrics().firestoreReads, 0, 'không đọc Firestore events để lấy seq cuối');
  await seedLiveEvent(4, 'violation.appealed');
  await waitFor(() => seen.includes(4), { label: 'nhận sự kiện mới sau seq cuối' });
  assert.deepEqual(seen, [4]);
  stop();
  transport.dispose();
});
