// Test ngân sách quota QUOTA-01 trên emulator (M1-TRANSPORT, M1-HARDEN, M1-QUOTA; PLAN-2026-12 §3).
// Kịch bản 30 phút nén: trạm sinh 200 vi phạm theo lô (10 lô × 20) qua route Function
// POST /api/station/events, 20 người xem snapshot + subscribe qua live/events RTDB, 50 lượt
// vào ra của người xem, 20 phiên public ghi sessions/{uid}, và một lượt cron dọn phiên.
// Đo trực tiếp trong 30 phút rồi quy đổi ra ngày demo 8 giờ (×16) và so với ngân sách trong
// shared/transport/budget.ts. Test đỏ nếu quy đổi vượt ngân sách.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp as initAdminApp, deleteApp as deleteAdminApp, getApps } from 'firebase-admin/app';
import { getFirestore as getAdminFirestore } from 'firebase-admin/firestore';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import { getDatabase as getAdminDatabase } from 'firebase-admin/database';
import { createFirebaseTransport, createMetrics, openPublicSession } from '../transport/index.ts';
import {
  DEMO_DAY_HOURS,
  DEMO_DAY_WINDOWS,
  DEMO_VIEW_SESSIONS,
  DEMO_VIEWERS,
  QUOTA_BUDGET,
  QUOTA_MEASUREMENT_MINUTES,
  dailyFrom30Min,
} from '../transport/budget.ts';
import { penaltyFor } from '../rules/penalty.ts';
import { VIOLATION_LIFECYCLE } from '../gen/catalog.ts';
import handler from '../../api/index.ts';
import { firestoreOps, resetFirestoreOps } from '../../server/lib/metrics.ts';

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

const BATCHES = 10;
const BATCH_SIZE = 20;
const ENTER_EXIT_ROUNDS = DEMO_VIEW_SESSIONS;
const ENTER_EXIT_POOL = 5;

const EMULATOR_AVAILABLE = Boolean(process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST);
const SKIP_REASON = EMULATOR_AVAILABLE ? false : 'Cần Firebase Emulator; chạy npm run test:transport:emu';
if (EMULATOR_AVAILABLE) process.env.FIREBASE_DATABASE_EMULATOR_HOST ??= `${HOST}:${PORTS.database}`;

let adminApp;
let adminDb;
let adminAuth;
let adminRtdb;

function makeStorage() {
  const map = new Map();
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: key => map.delete(key),
  };
}

const wait = (ms = 25) => new Promise(resolve => setTimeout(resolve, ms));

async function waitFor(predicate, { timeoutMs = 30000, label = 'điều kiện' } = {}) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await predicate()) return;
    await wait(25);
  }
  throw new Error(`Hết thời gian chờ ${label}.`);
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

async function idToken(uid) {
  const host = process.env.FIREBASE_AUTH_EMULATOR_HOST || `${HOST}:${PORTS.auth}`;
  const response = await fetch(`http://${host}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: `${uid}@smtf.demo`, password: PASSWORD, returnSecureToken: true }),
  });
  assert.equal(response.status, 200, `đăng nhập emulator cho ${uid}`);
  const data = await response.json();
  assert.ok(data.idToken);
  return data.idToken;
}

async function clearFirestore() {
  for (const name of ['events', 'violations', 'sessions', 'counters']) {
    const snapshot = await adminDb.collection(name).get();
    for (const doc of snapshot.docs) await doc.ref.delete();
  }
}

function violationData(id, status, code = 'RED-LIGHT', vehicleClass = 'car') {
  const policy = penaltyFor(code, vehicleClass);
  const verified = policy.verified === true;
  return {
    id,
    violation_code: code,
    status,
    plate: '51K-888.88',
    vehicle_class: vehicleClass,
    occurred_at: '2026-12-20T00:00:00.000Z',
    node_id: 'HX-01',
    camera_id: 'CAM-HX-001',
    created_at: '2026-12-20T00:00:00.000Z',
    penalty: {
      vnd_min: policy.vnd_min,
      vnd_max: policy.vnd_max,
      license_deduction_points: policy.license_deduction_points,
      source: policy.source,
      verified: policy.verified,
    },
    fine_vnd: verified && typeof policy.vnd_min === 'number' ? Math.max(0, Math.trunc(policy.vnd_min)) : 0,
    points: verified && typeof policy.license_deduction_points === 'number'
      ? Math.max(0, Math.trunc(policy.license_deduction_points)) : 0,
  };
}

before(async () => {
  if (!EMULATOR_AVAILABLE) return;
  assert.ok(PROJECT.startsWith('demo-'), 'project test phải có tiền tố demo-');
  adminApp = initAdminApp({ projectId: PROJECT, databaseURL: DATABASE_URL }, 'smtf-transport-quota-admin');
  adminDb = getAdminFirestore(adminApp);
  adminAuth = getAdminAuth(adminApp);
  adminRtdb = getAdminDatabase(adminApp);
  await ensureUser('officer1', OFFICER.email, { role: 'officer' });
  await ensureUser('station-3d', STATION.email, { role: 'station' });
  await clearFirestore();
  await adminRtdb.ref().remove();

  // Dữ liệu nền: 12 vi phạm phủ đủ 8 trạng thái vòng đời (bộ đếm nền có dữ liệu thật).
  const statuses = VIOLATION_LIFECYCLE.states.map(state => state.id);
  for (let index = 0; index < 12; index += 1) {
    const data = violationData(`VIO-Q-${index + 1}`, statuses[index % statuses.length]);
    await adminDb.collection('violations').doc(data.id).set(data);
  }
  await adminRtdb.ref('live/kpi').set({
    wait_avg_s: 10, queue_max: 12, flow_per_min: 20, trips_completed: 8, admission_wait: 1, recoveries: 0, revision: 1,
  });
});

after(async () => {
  if (adminApp) await deleteAdminApp(adminApp);
  for (const app of getApps()) {
    try {
      await deleteAdminApp(app);
    } catch {
      // Bỏ qua.
    }
  }
});

test('QUOTA-01: 30 phút trạm sinh 200 vi phạm theo lô + 20 người xem + 50 lượt vào ra + route Function + cron quy đổi ngày demo 8 giờ nằm trong ngân sách', { skip: SKIP_REASON }, async () => {
  resetFirestoreOps();
  const metrics = createMetrics();
  const transports = [];
  const sessions = [];
  let functionCalls = 0;
  try {
    // 20 người xem: snapshot() rồi subscribe() nghe live/events RTDB từ last_seq.
    const viewers = [];
    const chunk = 5;
    for (let start = 0; start < DEMO_VIEWERS; start += chunk) {
      const count = Math.min(chunk, DEMO_VIEWERS - start);
      const created = Array.from({ length: count }, (_, offset) => {
        const transport = createFirebaseTransport({
          ...BASE,
          credentials: OFFICER,
          storage: makeStorage(),
          metrics,
          appName: `quota-viewer-${start + offset}`,
        });
        transports.push(transport);
        return transport;
      });
      const snaps = await Promise.all(created.map(item => item.snapshot()));
      created.forEach((transport, offset) => {
        const received = [];
        const stop = transport.subscribe(message => received.push(message.seq), { sinceSeq: snaps[offset].last_seq });
        viewers.push({ transport, received, stop, snapshot: snaps[offset] });
      });
    }
    assert.equal(viewers.length, DEMO_VIEWERS);
    assert.ok(viewers[0].snapshot.counters && viewers[0].snapshot.counters.totalAmount > 0);
    assert.equal(viewers[0].snapshot.last_seq, 0);

    // 20 phiên public (Anonymous Auth) ghi sessions/{uid}.
    for (let start = 0; start < DEMO_VIEWERS; start += chunk) {
      const count = Math.min(chunk, DEMO_VIEWERS - start);
      const opened = await Promise.all(
        Array.from({ length: count }, () => openPublicSession({ ...BASE, storage: makeStorage(), metrics, maxWritesPerMinute: 20 })),
      );
      sessions.push(...opened);
      await Promise.all(opened.map((session, index) => session.write({ payload: `xem-${start + index}`, status: 'viewing' })));
    }
    assert.equal(sessions.length, DEMO_VIEWERS);

    // Trạm giữ lease và gửi 10 lô × 20 vi phạm qua route Function.
    const station = createFirebaseTransport({
      ...BASE,
      credentials: STATION,
      storage: makeStorage(),
      metrics,
      appName: 'quota-station',
    });
    transports.push(station);
    await station.acquireStation();
    const stationToken = await idToken('station-3d');
    let createdViolations = 0;
    for (let batchIndex = 0; batchIndex < BATCHES; batchIndex += 1) {
      const events = Array.from({ length: BATCH_SIZE }, (_, offset) => {
        const number = batchIndex * BATCH_SIZE + offset + 1;
        const code = offset % 2 === 0 ? 'RED-LIGHT' : 'WRONG-TURN';
        return {
          violation: {
            id: `VIO-Q-LIVE-${number}`,
            violation_code: code,
            plate: '51K-888.88',
            vehicle_class: 'car',
            occurred_at: new Date(Date.UTC(2026, 11, 20, 0, Math.floor(number / 10))).toISOString(),
            node_id: 'HX-01',
            camera_id: 'CAM-HX-001',
          },
        };
      });
      const response = await handler.fetch(new Request('http://127.0.0.1/api/station/events', {
        method: 'POST',
        headers: { authorization: `Bearer ${stationToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({ events }),
      }));
      functionCalls += 1;
      const text = await response.text();
      assert.equal(response.status, 200, `lô ${batchIndex + 1}: ${text}`);
      const payload = JSON.parse(text);
      assert.equal(payload.created, BATCH_SIZE, `lô ${batchIndex + 1} phải tạo đủ ${BATCH_SIZE} vi phạm`);
      createdViolations += payload.created;
      const lastSeq = (batchIndex + 1) * BATCH_SIZE;
      await waitFor(
        () => viewers.every(viewer => viewer.received.includes(lastSeq)),
        { timeoutMs: 30000, label: `giao sự kiện tới seq ${lastSeq} cho đủ 20 người xem` },
      );
    }
    assert.equal(createdViolations, BATCHES * BATCH_SIZE);
    assert.ok(createdViolations >= 200, 'kịch bản phải sinh tối thiểu 200 vi phạm');
    await wait(200);
    for (const viewer of viewers) {
      assert.equal(viewer.received.length, BATCHES * BATCH_SIZE, 'mỗi người xem nhận đủ sự kiện, không lặp');
    }
    const lastEvents = (await adminRtdb.ref('live/events').once('value')).val() || {};
    assert.equal(Object.keys(lastEvents).length, 200, 'vòng đệm giữ đúng N=200 mục cuối');
    assert.equal(JSON.stringify(lastEvents).includes('51K-888.88'), false, 'live/events không chứa biển số');

    // 50 lượt vào ra của người xem (mở/đóng kết nối RTDB và snapshot) khi live/summary đã có.
    const pool = Array.from({ length: ENTER_EXIT_POOL }, (_, index) => {
      const transport = createFirebaseTransport({
        ...BASE,
        credentials: OFFICER,
        storage: makeStorage(),
        metrics,
        appName: `quota-enter-exit-${index}`,
      });
      transports.push(transport);
      return transport;
    });
    for (let round = 0; round < ENTER_EXIT_ROUNDS; round += 1) {
      const transport = pool[round % pool.length];
      const snap = await transport.snapshot();
      const stop = transport.subscribe(() => {}, { sinceSeq: snap.last_seq });
      await wait(15);
      stop();
    }
    assert.equal(ENTER_EXIT_ROUNDS, DEMO_VIEW_SESSIONS);

    // Cron dọn phiên: thêm phiên cũ cần xoá rồi gọi route cron một lần.
    const now = Date.now();
    const hour = 60 * 60 * 1000;
    for (let index = 1; index <= 3; index += 1) {
      await adminDb.collection('sessions').doc(`quota-old-${index}`).set({
        status: 'running', updated_at: new Date(now - (25 + index) * hour).toISOString(),
      });
    }
    const previousSecret = process.env.SMTF_CRON_SECRET;
    process.env.SMTF_CRON_SECRET = 'quota-cron-secret';
    try {
      const response = await handler.fetch(new Request('http://127.0.0.1/api/cron/cleanup', {
        method: 'GET', headers: { authorization: 'Bearer quota-cron-secret' },
      }));
      functionCalls += 1;
      const text = await response.text();
      assert.equal(response.status, 200, text);
      const payload = JSON.parse(text);
      assert.ok(payload.sessions_deleted >= 3, `cron phải xoá ít nhất 3 phiên cũ, nhận ${payload.sessions_deleted}`);
    } finally {
      if (previousSecret === undefined) delete process.env.SMTF_CRON_SECRET;
      else process.env.SMTF_CRON_SECRET = previousSecret;
    }

    const readsTotal = metrics.firestoreReads + firestoreOps.reads;
    const writesTotal = metrics.firestoreWrites + firestoreOps.writes;
    const rtdbReads = metrics.rtdbReads + firestoreOps.rtdbReads;
    const rtdbWrites = metrics.rtdbWrites + firestoreOps.rtdbWrites;
    const rtdbBytesDownloaded = metrics.rtdbBytesDownloaded + firestoreOps.rtdbBytesDownloaded;
    const rtdbConnectionsPeak = metrics.rtdbConnectionsPeak;
    const daily = {
      firestoreReads: dailyFrom30Min(readsTotal),
      firestoreWrites: dailyFrom30Min(writesTotal),
      functionCalls: dailyFrom30Min(functionCalls),
      rtdbDownloadBytes: dailyFrom30Min(rtdbBytesDownloaded),
      rtdbConnectionsPeak,
    };
    const summary = {
      scenario: `${QUOTA_MEASUREMENT_MINUTES} phút, ${createdViolations} vi phạm qua ${BATCHES} lô × ${BATCH_SIZE}, ${DEMO_VIEWERS} người xem, ${ENTER_EXIT_ROUNDS} lượt vào ra, cron 1 lượt`,
      measuredDirectly: true,
      measurementMinutes: QUOTA_MEASUREMENT_MINUTES,
      demoDayHours: DEMO_DAY_HOURS,
      conversionFactor: DEMO_DAY_WINDOWS,
      measured30Min: {
        firestoreReads: readsTotal,
        firestoreReadsTransport: metrics.firestoreReads,
        firestoreReadsFunction: firestoreOps.reads,
        firestoreWrites: writesTotal,
        firestoreWritesTransport: metrics.firestoreWrites,
        firestoreWritesFunction: firestoreOps.writes,
        functionCalls,
        rtdbReads,
        rtdbWrites,
        rtdbBytesDownloaded,
        rtdbConnectionsPeak,
      },
      dailyDemo8h: daily,
      budget: QUOTA_BUDGET,
    };
    console.log(`QUOTA-01 ${JSON.stringify(summary)}`);

    assert.ok(readsTotal > 0, 'phải đo được lượt đọc Firestore');
    assert.ok(writesTotal >= DEMO_VIEWERS + createdViolations, 'phải đo được lượt ghi phiên và vi phạm');
    assert.ok(
      daily.firestoreReads <= QUOTA_BUDGET.firestoreReadsPerDay,
      `quy đổi ngày demo đọc Firestore ${daily.firestoreReads} vượt ngân sách ${QUOTA_BUDGET.firestoreReadsPerDay} (30 phút: ${readsTotal})`,
    );
    assert.ok(
      daily.firestoreWrites <= QUOTA_BUDGET.firestoreWritesPerDay,
      `quy đổi ngày demo ghi Firestore ${daily.firestoreWrites} vượt ngân sách ${QUOTA_BUDGET.firestoreWritesPerDay} (30 phút: ${writesTotal})`,
    );
    assert.ok(
      daily.functionCalls <= QUOTA_BUDGET.functionCallsPerDay,
      `quy đổi ngày demo Function ${daily.functionCalls} lượt vượt ngân sách ${QUOTA_BUDGET.functionCallsPerDay}`,
    );
    assert.ok(
      daily.rtdbDownloadBytes <= QUOTA_BUDGET.rtdbDownloadBytesPerDay,
      `quy đổi ngày demo tải RTDB ${daily.rtdbDownloadBytes} byte vượt ngân sách ${QUOTA_BUDGET.rtdbDownloadBytesPerDay}`,
    );
    assert.ok(
      rtdbConnectionsPeak <= QUOTA_BUDGET.rtdbConnections,
      `RTDB đồng thời ${rtdbConnectionsPeak} kết nối vượt ${QUOTA_BUDGET.rtdbConnections}`,
    );
  } finally {
    for (const session of sessions) {
      try {
        session.close();
      } catch {
        // Bỏ qua.
      }
    }
    for (const transport of transports) {
      try {
        transport.dispose();
      } catch {
        // Bỏ qua.
      }
    }
  }
});

test('QUOTA-01 người xem ẩn danh: 0 lượt đọc Firestore kể cả cold path (summary thiếu gọi GET /api/live); 5 và 20 người xem cùng số đọc', { skip: SKIP_REASON }, async () => {
  const apiFetch = async (url, init = {}) => {
    const request = new Request(String(url), {
      method: init.method || 'GET',
      headers: init.headers || {},
      ...(init.body !== undefined ? { body: init.body } : {}),
    });
    return handler.fetch(request);
  };
  // Cold path: bỏ live/summary để buộc nhánh thiếu summary.
  await adminRtdb.ref('live/summary').remove();
  const coldMetrics = createMetrics();
  const coldOpsBefore = firestoreOps.reads;
  const cold = createFirebaseTransport({
    ...BASE,
    credentials: { anonymous: true },
    storage: makeStorage(),
    metrics: coldMetrics,
    apiBaseUrl: 'http://127.0.0.1:8940',
    fetch: apiFetch,
    appName: 'quota-anon-cold',
  });
  try {
    const snap = await cold.snapshot();
    assert.ok(snap, 'snapshot ẩn danh cold path trả về snapshot');
    assert.equal(coldMetrics.firestoreReads, 0, 'ẩn danh cold path không đọc Firestore');
    assert.equal(firestoreOps.reads - coldOpsBefore, 0, 'Function GET /api/live không đọc Firestore');
    assert.ok(coldMetrics.rtdbReads >= 1, 'cold path vẫn đọc live/summary RTDB');
  } finally {
    cold.dispose();
  }

  // Có live/summary: 5 và 20 người xem ẩn danh cho cùng số lượt đọc Firestore (0).
  await adminRtdb.ref('live/summary').set({
    byStatus: { needs_review: 0, confirmed: 0, notified: 0, paid: 0, appealed: 0, upheld: 0, cancelled: 0, dismissed: 0 },
    totalAmount: 0, dueAmount: 0, paidAmount: 0, licensePointsUsed: 0, last_seq: 0,
    updated_at: '2026-12-20T00:00:00.000Z',
  });
  async function measureViewers(count) {
    const metrics = createMetrics();
    const opsBefore = firestoreOps.reads;
    const viewers = [];
    try {
      for (let index = 0; index < count; index += 1) {
        const transport = createFirebaseTransport({
          ...BASE,
          credentials: { anonymous: true },
          storage: makeStorage(),
          metrics,
          apiBaseUrl: 'http://127.0.0.1:8940',
          fetch: apiFetch,
          appName: `quota-anon-viewer-${count}-${index}`,
        });
        viewers.push(transport);
        const snap = await transport.snapshot();
        assert.equal(typeof snap.last_seq, 'number');
      }
      const stops = viewers.map(transport => transport.subscribe(() => {}, { sinceSeq: 0 }));
      await wait(80);
      for (const stop of stops) {
        try { stop(); } catch { /* bỏ qua */ }
      }
      return metrics.firestoreReads + (firestoreOps.reads - opsBefore);
    } finally {
      for (const transport of viewers) {
        try { transport.dispose(); } catch { /* bỏ qua */ }
      }
    }
  }
  const readsWith5 = await measureViewers(5);
  const readsWith20 = await measureViewers(20);
  assert.equal(readsWith5, 0, '5 người xem ẩn danh không đọc Firestore');
  assert.equal(readsWith20, 0, '20 người xem ẩn danh không đọc Firestore');
  assert.equal(readsWith5, readsWith20, 'số lượt đọc Firestore không đổi theo số người xem');
});
