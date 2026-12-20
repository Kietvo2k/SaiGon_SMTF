// Test tích hợp M2-STATION-LINK trên Firebase Emulator riêng (Auth 9299, Firestore 8380, Database 9300; dev API 8910):
// trạm giữ lease gửi 25 vi phạm → 2 lô 20+5 tới POST /api/station/events, seq liên tục, gửi lại cùng id thì skipped
// không tạo trùng; metrics ghi thẳng RTDB live/segments không gọi Function.
// Chạy: firebase emulators:exec --config firebase.station-test.json --project demo-smtf-station-link "node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON tasks/M2-STATION-LINK/test/station-emulator.test.mjs"
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const PROJECT = process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID || 'demo-smtf-station-link';
const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9299';
const FIRESTORE_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8380';
const DB_HOST = process.env.FIREBASE_DATABASE_EMULATOR_HOST || '127.0.0.1:9300';
const API_PORT = 8910;
const API_BASE = `http://127.0.0.1:${API_PORT}`;
const PASSWORD = 'SaiGon@2026';
const STATION_AUTH = { email: 'station-3d@smtf.demo', password: PASSWORD };
const EMULATOR_AVAILABLE = Boolean(process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST && process.env.FIREBASE_DATABASE_EMULATOR_HOST);
const SKIP_REASON = EMULATOR_AVAILABLE ? false : 'Cần Firebase Emulator; chạy bằng lệnh firebase emulators:exec trong STATUS';

const portOf = host => Number(String(host).split(':').pop());
const wait = (ms = 25) => new Promise(resolveWait => setTimeout(resolveWait, ms));

async function waitFor(predicate, { timeoutMs = 15000, intervalMs = 50, label = 'điều kiện' } = {}) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await predicate()) return;
    await wait(intervalMs);
  }
  throw new Error(`Hết thời gian chờ ${label}.`);
}

const violationRec = i => ({
  violation_code: 'RED-LIGHT', plate: `51K-${String(100 + i).padStart(3, '0')}.45`, plate_format: 'car',
  vehicle_class: 'car', vehicle_id: `V-${String(i).padStart(6, '0')}`, node_id: 'HX-01', camera_id: 'CAM-HX-001',
  signal: { cycle_id: 700 + i, mode: 'smart', phase: 'red' }, confidence: 0.91,
  penalty: { vnd_min: 18000000, vnd_max: 20000000 }, fine_vnd: 18000000, points: 4,
  occurred_at: '2026-12-20T08:00:00.000Z', status: 'new',
});

let apiServer = null;
let stationConn = null;
let adminApp = null;
let adminDb = null;
let adminRtdb = null;

before(async () => {
  if (!EMULATOR_AVAILABLE) return;
  assert.ok(PROJECT.startsWith('demo-'), `chỉ dùng project demo-* (nhận ${PROJECT})`);
  Object.assign(process.env, {
    FIRESTORE_EMULATOR_HOST: FIRESTORE_HOST,
    FIREBASE_AUTH_EMULATOR_HOST: AUTH_HOST,
    FIREBASE_DATABASE_EMULATOR_HOST: DB_HOST,
    GCLOUD_PROJECT: PROJECT,
    FIREBASE_PROJECT_ID: PROJECT,
  });
  const seeded = spawnSync(process.execPath, [resolve(ROOT, 'firebase', 'seed.mjs')], {
    cwd: ROOT, env: process.env, encoding: 'utf8', windowsHide: true,
  });
  assert.equal(seeded.status, 0, `seed thất bại: ${seeded.stderr || seeded.stdout}`);
  const { startApiServer } = await import('../../../scripts/dev/api-dev.mjs');
  apiServer = await startApiServer({ port: API_PORT, host: '127.0.0.1' });
  const { initializeApp } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const { getDatabaseWithUrl } = await import('firebase-admin/database');
  adminApp = initializeApp({ projectId: PROJECT }, `station-link-test-${Date.now()}`);
  adminDb = getFirestore(adminApp);
  adminRtdb = getDatabaseWithUrl(`http://${DB_HOST}/?ns=${PROJECT}-default-rtdb`, adminApp);
});

after(async () => {
  try { if (stationConn) stationConn.dispose(); } catch { /* bỏ qua */ }
  if (apiServer) await new Promise(resolveClose => apiServer.close(resolveClose));
  try {
    const { getApps, deleteApp } = await import('firebase-admin/app');
    for (const app of getApps()) await deleteApp(app);
  } catch { /* bỏ qua */ }
});

const transportConfig = credentials => ({
  apiBaseUrl: API_BASE,
  useEmulator: true,
  emulators: { host: '127.0.0.1', auth: portOf(AUTH_HOST), firestore: portOf(FIRESTORE_HOST), database: portOf(DB_HOST) },
  projectId: PROJECT,
  credentials,
  buildId: 'station-link-emulator-test',
  storage: null,
  eventTarget: null,
});

test('EMU-LINK-01: 25 vi phạm → 2 lô 20+5, seq liên tục, gửi lại cùng id bị skipped; metrics vào live/segments', { skip: SKIP_REASON }, async () => {
  const { createStationTransport32 } = await import('../../../outputs/hcmc-poc/transport-bridge-32.js?v=1');
  const { createStationClient32 } = await import('../../../outputs/hcmc-poc/station-client-32.js?v=32a');
  const calls = [];
  const wrappedFetch = async (url, opts = {}) => {
    const response = await fetch(url, opts);
    if (String(url).includes('/api/station/events') && String(opts.method || 'GET').toUpperCase() === 'POST') {
      let requestBody = null;
      try { requestBody = JSON.parse(String(opts.body)); } catch { requestBody = null; }
      let payload = null;
      try { payload = await response.clone().json(); } catch { payload = null; }
      calls.push({ status: response.status, body: requestBody, response: payload });
    }
    return response;
  };
  stationConn = await createStationTransport32({
    config: transportConfig(STATION_AUTH), probe: true, storage: null, eventTarget: null,
    fetchImpl: wrappedFetch, log: () => {},
  });
  assert.equal(stationConn.mode, 'online', 'trạm phải đăng nhập Firebase Auth vai trò station');
  const client = createStationClient32({
    transport: stationConn.transport, mode: stationConn.mode, stationId: 'STATION-3D-01',
    ctx: { tSim: () => 42.5 }, pagehideTarget: null, log: () => {},
  });
  client.start();
  await waitFor(() => client.isWriter(), { label: 'trạm giữ lease' });

  const recs = Array.from({ length: 25 }, (_, i) => violationRec(i + 1));
  const ids = recs.map(rec => client.sendViolation(rec).id);
  assert.equal(new Set(ids).size, 25, 'mỗi vi phạm một id riêng');
  await waitFor(async () => (await client.pendingCount()) === 0 && calls.length >= 2, { timeoutMs: 20000, label: 'gửi xong 2 lô 25 vi phạm' });
  assert.equal(calls.length, 2, `phải gửi đúng 2 lô (nhận ${calls.length})`);
  assert.deepEqual(calls.map(c => c.body.events.length), [20, 5]);
  assert.ok(calls.every(c => c.status === 200));
  assert.ok(calls.every(c => !('violations' in c.body) && !('segments' in c.body) && !('metrics' in c.body)));
  for (const call of calls) {
    for (const event of call.body.events) {
      const v = event.violation;
      for (const field of ['id', 'violation_code', 'plate', 'vehicle_class', 'occurred_at', 'node_id', 'camera_id']) {
        assert.ok(v[field] !== undefined && v[field] !== null && v[field] !== '', `thiếu ${field}`);
      }
      for (const money of ['fine_vnd', 'points', 'penalty', 'amount_vnd']) assert.equal(v[money], undefined, `gửi trường tiền ${money}`);
    }
  }
  const sentIdsFirst = calls.flatMap(c => c.body.events.map(e => e.violation.id));
  assert.deepEqual(new Set(sentIdsFirst), new Set(ids));
  assert.equal(calls[0].response.created, 20);
  assert.equal(calls[1].response.created, 5);
  assert.deepEqual(calls[0].response.skipped, []);
  assert.deepEqual(calls[1].response.skipped, []);
  assert.ok(Number.isInteger(calls[0].response.first_seq) && Number.isInteger(calls[0].response.last_seq));
  assert.equal(calls[1].response.first_seq, calls[0].response.last_seq + 1, 'hai lô seq liên tục');

  // Firestore: 25 vi phạm needs_review, 25 event violation.created với seq liên tục.
  const violationSnaps = await Promise.all(ids.map(id => adminDb.collection('violations').doc(id).get()));
  assert.ok(violationSnaps.every(snap => snap.exists), 'đủ 25 tài liệu vi phạm trong Firestore');
  assert.ok(violationSnaps.every(snap => snap.get('status') === 'needs_review'), 'trạng thái needs_review');
  assert.ok(violationSnaps.every(snap => typeof snap.get('fine_vnd') === 'number' && typeof snap.get('points') === 'number'));
  const eventsSnap = await adminDb.collection('events').orderBy('seq').get();
  const ourEvents = eventsSnap.docs.map(doc => doc.data()).filter(data => data.type === 'violation.created' && ids.includes(data.target_id));
  assert.equal(ourEvents.length, 25, 'mỗi vi phạm một event violation.created');
  const seqs = ourEvents.map(data => data.seq).sort((a, b) => a - b);
  for (let i = 1; i < seqs.length; i++) assert.equal(seqs[i], seqs[i - 1] + 1, `seq liên tục tại ${i}: ${seqs[i - 1]} → ${seqs[i]}`);
  assert.equal(seqs[0], calls[0].response.first_seq);
  assert.equal(seqs[seqs.length - 1], calls[1].response.last_seq);
  assert.ok(ourEvents.every(data => data.actor && data.role === 'station'), 'event actor trạm, role station');

  // Gửi lại đúng 25 vi phạm (cùng id tất định): server trả skipped, không tạo trùng.
  const resendIds = recs.map(rec => client.sendViolation(rec).id);
  assert.deepEqual(resendIds, ids, 'gửi lại cho cùng id');
  await waitFor(async () => (await client.pendingCount()) === 0 && calls.length >= 4, { timeoutMs: 20000, label: 'gửi lại xong 2 lô' });
  assert.equal(calls.length, 4);
  assert.deepEqual(calls.slice(2).map(c => c.response.created), [0, 0], 'gửi lại không tạo mới');
  assert.deepEqual(calls.slice(2).map(c => c.response.skipped.length), [20, 5], 'bị skipped theo items/skipped');
  assert.ok(calls.slice(2).every(c => Array.isArray(c.response.items) && c.response.items.length === 0));
  const violationSnapsAfter = await Promise.all(ids.map(id => adminDb.collection('violations').doc(id).get()));
  assert.ok(violationSnapsAfter.every(snap => snap.exists));
  const eventsAfter = await adminDb.collection('events').orderBy('seq').get();
  const ourAfter = eventsAfter.docs.map(doc => doc.data()).filter(data => data.type === 'violation.created' && ids.includes(data.target_id));
  assert.equal(ourAfter.length, 25, 'gửi lại không sinh thêm event');
  assert.equal(client.deadLetterCount(), 0);
  assert.equal(client.stats().violationsSkipped, 25);

  // Metrics/số liệu đoạn: ghi thẳng RTDB live/segments, không gọi Function.
  const callsBeforeMetrics = calls.length;
  client.sendMetrics({ kpi: { wait_avg_s: 12.5 }, signal_mode: 'smart' });
  await waitFor(async () => {
    const snap = await adminRtdb.ref('live/segments/metrics').once('value');
    return snap.exists() && snap.val().kpi && snap.val().kpi.wait_avg_s === 12.5;
  }, { timeoutMs: 10000, label: 'metrics vào RTDB live/segments' });
  const metricsSnap = await adminRtdb.ref('live/segments/metrics').once('value');
  const metricsValue = metricsSnap.val();
  assert.equal(metricsValue.station_id, 'STATION-3D-01');
  assert.equal(metricsValue.signal_mode, 'smart');
  assert.ok(typeof metricsValue.updated_at === 'string');
  assert.equal(calls.length, callsBeforeMetrics, 'metrics không gọi Function');

  await client.stop();
  stationConn.dispose();
  stationConn = null;
});
