// Test tích hợp M2-STATION trên Firebase Emulator riêng (Auth 9299, Firestore 8380, Database 9300):
// cán bộ gửi lệnh đổi pha đèn qua Function → trạm nghe commands, áp dụng, ack → UI/lệnh đi pending → applied.
// Chạy: firebase emulators:exec --config firebase.station-test.json --project demo-smtf-station "node tasks/M2-STATION/test/station-emulator.test.mjs"
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const PROJECT = process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID || 'demo-smtf-station';
const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9299';
const FIRESTORE_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8380';
const DB_HOST = process.env.FIREBASE_DATABASE_EMULATOR_HOST || '127.0.0.1:9300';
const API_PORT = 8910;
const API_BASE = `http://127.0.0.1:${API_PORT}`;
const PASSWORD = 'SaiGon@2026';
const STATION_AUTH = { email: 'station-3d@smtf.demo', password: PASSWORD };
const COMMANDER_AUTH = { email: 'commander1@smtf.demo', password: PASSWORD };
const EMULATOR_AVAILABLE = Boolean(process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST);
const SKIP_REASON = EMULATOR_AVAILABLE ? false : 'Cần Firebase Emulator; chạy bằng lệnh firebase emulators:exec trong STATUS';

const portOf = host => Number(String(host).split(':').pop());
const wait = (ms = 25) => new Promise(resolveWait => setTimeout(resolveWait, ms));

async function waitFor(predicate, { timeoutMs = 10000, intervalMs = 25, label = 'điều kiện' } = {}) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await predicate()) return;
    await wait(intervalMs);
  }
  throw new Error(`Hết thời gian chờ ${label}.`);
}

let apiServer = null;
let stationConn = null;
let commanderTransport = null;
let viewerConn = null;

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
});

after(async () => {
  try { if (stationConn) stationConn.dispose(); } catch { /* bỏ qua */ }
  try { if (commanderTransport) commanderTransport.dispose(); } catch { /* bỏ qua */ }
  try { if (viewerConn) viewerConn.dispose(); } catch { /* bỏ qua */ }
  if (apiServer) await new Promise(resolveClose => apiServer.close(resolveClose));
  // Xoá các app Admin SDK test đã tạo (nếu có) để tiến trình thoát.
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
  buildId: 'station-emulator-test',
  storage: null,
  eventTarget: null,
});

test('STATION-EMU-01: cán bộ đổi pha → trạm nghe commands, áp dụng, ack applied; UI đi pending → applied', { skip: SKIP_REASON }, async () => {
  const { createStationTransport32, loadSharedTransport32 } = await import('../../../outputs/hcmc-poc/transport-bridge-32.js?v=1');
  const { createStationClient32 } = await import('../../../outputs/hcmc-poc/station-client-32.js?v=32a');
  const shared = await loadSharedTransport32();
  stationConn = await createStationTransport32({
    config: transportConfig(STATION_AUTH), probe: true, storage: null, eventTarget: null, log: () => {},
  });
  assert.equal(stationConn.mode, 'online', `trạm phải đăng nhập Firebase Auth vai trò station, nhận mode ${stationConn.mode}`);
  const controller = {
    mode: 'smart', overrides: [],
    setMode(mode) { this.mode = mode; },
    overridePhase(node, group, durationS, by, reason) { this.overrides.push({ node, group, durationS, by, reason }); },
    getMode() { return this.mode; },
  };
  const observed = [];
  const station = createStationClient32({
    transport: stationConn.transport, mode: stationConn.mode, ctx: { controller, tSim: () => 42.5 },
    pagehideTarget: null, log: () => {},
    onCommandState: entry => observed.push({ ...entry }),
  });
  station.start();
  await waitFor(() => station.isWriter(), { label: 'trạm giữ lease' });
  assert.equal(station.role(), 'writer');

  // Tab thứ hai cùng tài khoản trạm: không giữ được lease → chỉ đọc "Đang xem".
  viewerConn = await createStationTransport32({
    config: transportConfig(STATION_AUTH), probe: true, storage: null, eventTarget: null, log: () => {},
  });
  const viewer = createStationClient32({ transport: viewerConn.transport, mode: viewerConn.mode, ctx: { controller, tSim: () => 42.5 }, pagehideTarget: null, log: () => {} });
  viewer.start();
  await waitFor(() => viewer.role() === 'viewer' && viewer.lease() === null, { label: 'tab hai chỉ đọc' });
  assert.equal(viewer.statusLabel(), 'Đang xem');
  await viewer.stop();

  commanderTransport = shared.createFirebaseTransport({ ...transportConfig(COMMANDER_AUTH), onLeaseLost: null });
  await commanderTransport.signInWithEmail(COMMANDER_AUTH.email, COMMANDER_AUTH.password);

  const sendPromise = commanderTransport.sendCommand({
    body: { type: 'signal_override', payload: { node_id: 'HX-01', group: 1, duration_s: 30, by: 'commander1', reason: 'kẹt xe' } },
    timeoutMs: 10000,
  });
  const result = await sendPromise;
  assert.equal(result.status, 'applied', `lệnh phải được trạm ack applied: ${JSON.stringify(result)}`);
  assert.equal(result.applied_t_sim, 42.5);
  assert.deepEqual(controller.overrides, [{ node: 'HX-01', group: 1, durationS: 30, by: 'commander1', reason: 'kẹt xe' }]);
  assert.deepEqual(observed.map(e => e.status), ['pending', 'applied']);
  assert.deepEqual(station.commandLog().map(e => e.status), ['pending', 'applied']);

  await waitFor(() => station.lastCommand() && station.lastCommand().status === 'applied', { label: 'UI applied' });

  // Lệnh lạ: trạm ack rejected kèm reason_code.
  const rejected = await commanderTransport.sendCommand({ body: { type: 'khong-ho-tro', payload: {} }, timeoutMs: 10000 });
  assert.equal(rejected.status, 'rejected');
  assert.equal(rejected.reason_code, 'COMMAND_UNSUPPORTED');
  assert.equal(station.lastCommand().status, 'rejected');

  await station.stop();
  stationConn.dispose();
  stationConn = null;
});
