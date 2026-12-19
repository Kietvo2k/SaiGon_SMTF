// Test ngân sách quota QUOTA-01 trên emulator (M1-TRANSPORT, PLAN-2026-12 §3).
// Kịch bản: 30 phút trạm chạy cùng 20 người xem. Đo lượt đọc/ghi Firestore thật qua SDK
// (bộ đếm bọc quanh transport trên emulator), quy đổi ×48 theo ngày (30 phút ×48 = 24 giờ)
// và so với ngân sách ngày của PLAN §3: đọc ≤ 30.000, ghi ≤ 8.000.
// Bước thời gian được nén: trạm tạo 1 vi phạm + 1 sự kiện mỗi 5 phút (6 mốc trong 30 phút);
// cập nhật KPI/pha đèn đi RTDB nên không tính vào Firestore.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp as initAdminApp, deleteApp as deleteAdminApp } from 'firebase-admin/app';
import { getFirestore as getAdminFirestore } from 'firebase-admin/firestore';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import { getDatabase as getAdminDatabase } from 'firebase-admin/database';
import { createFirebaseTransport, createMetrics, openPublicSession } from '../transport/index.ts';
import { penaltyFor } from '../rules/penalty.ts';
import { VIOLATION_LIFECYCLE } from '../gen/catalog.ts';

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

// Ngân sách PLAN §3 (mỗi ngày).
const BUDGET_FIRESTORE_READS_PER_DAY = 30_000;
const BUDGET_FIRESTORE_WRITES_PER_DAY = 8_000;
const MINUTES_SIMULATED = 30;
const BLOCKS_PER_DAY = (24 * 60) / MINUTES_SIMULATED; // 48 khối 30 phút / ngày
const VIEWERS = 20;
const TICKS = 6; // trạm ghi 1 lần mỗi 5 phút trong 30 phút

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

async function waitFor(predicate, { timeoutMs = 15000, label = 'điều kiện' } = {}) {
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

async function clearFirestore() {
  for (const name of ['events', 'violations', 'sessions']) {
    const snapshot = await adminDb.collection(name).get();
    for (const doc of snapshot.docs) await doc.ref.delete();
  }
}

function violationData(id, status, code = 'RED-LIGHT', vehicleClass = 'car') {
  const policy = penaltyFor(code, vehicleClass);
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

  // Dữ liệu nền: 12 vi phạm phủ đủ 8 trạng thái vòng đời (bộ đếm snapshot có dữ liệu thật).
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
  if (!adminApp) return;
  await clearFirestore();
  await adminRtdb.ref().remove();
  await deleteAdminApp(adminApp);
});

test('QUOTA-01: 30 phút trạm chạy + 20 người xem nằm dưới ngân sách Firestore quy đổi theo ngày', { skip: SKIP_REASON }, async () => {
  const metrics = createMetrics();
  const transports = [];
  const sessions = [];
  let manualWrites = 0;
  try {
    // 20 người xem (quyền cán bộ — trường hợp tốn đọc nhất vì snapshot có cả bộ đếm tổng hợp):
    // mỗi người gọi snapshot() rồi subscribe() sự kiện từ last_seq.
    const viewers = [];
    const snapshots = [];
    const chunk = 5;
    for (let start = 0; start < VIEWERS; start += chunk) {
      const count = Math.min(chunk, VIEWERS - start);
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
        snaps[offset];
        snapshots.push(snaps[offset]);
        const received = [];
        const stop = transport.subscribe(message => received.push(message.seq), { sinceSeq: snaps[offset].last_seq });
        viewers.push({ transport, received, stop, snapshot: snaps[offset] });
      });
    }
    assert.equal(viewers.length, VIEWERS);
    assert.ok(viewers[0].snapshot.counters && viewers[0].snapshot.counters.totalAmount > 0, 'snapshot người xem phải có bộ đếm');
    assert.equal(viewers[0].snapshot.last_seq, 0);

    // 20 phiên public (Anonymous Auth) ghi sessions/{uid} mỗi phiên 1 lần khi vào xem.
    for (let start = 0; start < VIEWERS; start += chunk) {
      const count = Math.min(chunk, VIEWERS - start);
      const opened = await Promise.all(
        Array.from({ length: count }, () => openPublicSession({ ...BASE, storage: makeStorage(), metrics, maxWritesPerMinute: 20 })),
      );
      sessions.push(...opened);
      await Promise.all(opened.map((session, index) => session.write({ payload: `xem-${start + index}`, status: 'viewing' })));
    }
    assert.equal(sessions.length, VIEWERS);

    // Trạm giữ lease và chạy 30 phút (nén 6 mốc cách 5 phút): mỗi mốc ghi 1 vi phạm + 1 sự kiện.
    const station = createFirebaseTransport({
      ...BASE,
      credentials: STATION,
      storage: makeStorage(),
      metrics,
      appName: 'quota-station',
    });
    transports.push(station);
    await station.acquireStation();

    for (let tick = 1; tick <= TICKS; tick += 1) {
      const violation = violationData(`VIO-Q-LIVE-${tick}`, 'needs_review');
      await adminDb.collection('violations').doc(violation.id).set(violation);
      manualWrites += 1;
      const eventDoc = {
        seq: tick,
        type: 'violation.created',
        at: new Date(Date.UTC(2026, 11, 20, 0, tick * 5)).toISOString(),
        actor: 'station-3d',
        role: 'station',
        target_type: 'violation',
        target_id: violation.id,
        payload: { violation_id: violation.id },
      };
      await adminDb.collection('events').doc(String(tick).padStart(4, '0')).set(eventDoc);
      manualWrites += 1;
      await waitFor(
        () => viewers.every(viewer => viewer.received.includes(tick)),
        { timeoutMs: 15000, label: `giao sự kiện ${tick} cho đủ 20 người xem` },
      );
    }
    for (const viewer of viewers) {
      assert.deepEqual(viewer.received, [1, 2, 3, 4, 5, 6], 'mỗi người xem nhận đủ 6 sự kiện, không lặp');
    }
    await wait(150);

    const reads30 = metrics.firestoreReads;
    const writes30 = metrics.firestoreWrites + manualWrites;
    const readsPerDay = reads30 * BLOCKS_PER_DAY;
    const writesPerDay = writes30 * BLOCKS_PER_DAY;
    const summary = {
      scenario: `${MINUTES_SIMULATED} phút, ${VIEWERS} người xem, ${TICKS} mốc trạm`,
      firestoreReads30min: reads30,
      firestoreWrites30min: writes30,
      writesFromSessions: metrics.firestoreWrites,
      writesFromStation: manualWrites,
      blocksPerDay: BLOCKS_PER_DAY,
      firestoreReadsPerDay: readsPerDay,
      firestoreWritesPerDay: writesPerDay,
      firestoreReadBudgetPerDay: BUDGET_FIRESTORE_READS_PER_DAY,
      firestoreWriteBudgetPerDay: BUDGET_FIRESTORE_WRITES_PER_DAY,
      rtdbReads30min: metrics.rtdbReads,
      rtdbWrites30min: metrics.rtdbWrites,
    };
    console.log(`QUOTA-01 ${JSON.stringify(summary)}`);

    assert.ok(reads30 > 0, 'phải đo được lượt đọc Firestore');
    assert.ok(writes30 >= VIEWERS + TICKS * 2, 'phải đo được lượt ghi Firestore của phiên và trạm');
    assert.ok(
      readsPerDay <= BUDGET_FIRESTORE_READS_PER_DAY,
      `đọc Firestore ${readsPerDay}/ngày vượt ngân sách ${BUDGET_FIRESTORE_READS_PER_DAY}/ngày`,
    );
    assert.ok(
      writesPerDay <= BUDGET_FIRESTORE_WRITES_PER_DAY,
      `ghi Firestore ${writesPerDay}/ngày vượt ngân sách ${BUDGET_FIRESTORE_WRITES_PER_DAY}/ngày`,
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
