// Test seed emulator (M1-FIREBASE): từ chối ngoài emulator, chạy lại cho cùng kết quả,
// đổi catalog version thì ghi đè toàn bộ.
// Chạy bằng `npm run emu:test`; dùng project demo-smtf của lệnh emulators:exec.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
// Phiên bản catalog hiện hành; test không gán cứng để không gãy khi catalog nâng phiên bản.
const CURRENT_VERSION = JSON.parse(readFileSync(join(ROOT, 'shared/catalog/version.json'), 'utf8')).version;
const NEXT_VERSION = CURRENT_VERSION + 1;
const SEED_SCRIPT = join(ROOT, 'firebase', 'seed.mjs');
const CATALOG_DIR = join(ROOT, 'shared', 'catalog');
const PROJECT_ID = process.env.GCLOUD_PROJECT || 'demo-smtf';
const MANAGED = ['junctions', 'cameras', 'meta', 'profiles', 'officers', 'violations', 'payments', 'complaints', 'events'];

let app;
let db;

function runSeed(extraEnv = {}) {
  const env = { ...process.env, ...extraEnv };
  const result = spawnSync(process.execPath, [SEED_SCRIPT], { cwd: ROOT, env, encoding: 'utf8' });
  return {
    status: result.status,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

function parseSummary(result) {
  assert.equal(result.status, 0, `seed phải thành công: ${result.stderr}`);
  const lines = result.stdout.trim().split(/\r?\n/).filter(Boolean);
  return JSON.parse(lines[lines.length - 1]);
}

async function snapshot() {
  const out = {};
  for (const name of MANAGED) {
    const snaps = await db.collection(name).get();
    out[name] = Object.fromEntries(
      snaps.docs.sort((a, b) => a.id.localeCompare(b.id)).map(item => [item.id, item.data()]),
    );
  }
  return out;
}

before(async () => {
  assert.ok(PROJECT_ID.startsWith('demo-'), `project seed phải là demo-*: ${PROJECT_ID}`);
  app = initializeApp({ projectId: PROJECT_ID }, 'smtf-seed-test');
  db = getFirestore(app);
});

after(async () => {
  if (app) await deleteApp(app);
});

test('seed từ chối chạy khi không có emulator hoặc project không phải demo-*', () => {
  const noEmulator = { ...process.env };
  delete noEmulator.FIRESTORE_EMULATOR_HOST;
  delete noEmulator.FIREBASE_AUTH_EMULATOR_HOST;
  const refused = spawnSync(process.execPath, [SEED_SCRIPT], { cwd: ROOT, env: noEmulator, encoding: 'utf8' });
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /Từ chối seed/);

  const remoteHost = runSeed({ FIRESTORE_EMULATOR_HOST: 'firestore.googleapis.com:443' });
  assert.notEqual(remoteHost.status, 0);
  assert.match(remoteHost.stderr, /Từ chối seed/);

  const realProject = runSeed({ GCLOUD_PROJECT: 'smtf-production' });
  assert.notEqual(realProject.status, 0);
  assert.match(realProject.stderr, /Từ chối seed/);
});

test('seed hai lần cho kết quả giống nhau, nạp đủ catalog và dữ liệu mẫu', async () => {
  const first = parseSummary(runSeed());
  assert.equal(first.ok, true);
  assert.equal(first.catalogVersion, CURRENT_VERSION);
  assert.equal(first.projectId, PROJECT_ID);

  const firstSnap = await snapshot();
  const second = parseSummary(runSeed());
  assert.equal(second.ok, true);
  const secondSnap = await snapshot();
  assert.deepEqual(secondSnap, firstSnap);

  // Dữ liệu catalog được nạp đầy đủ.
  const catalogJunctions = JSON.parse(readFileSync(join(CATALOG_DIR, 'junctions.json'), 'utf8')).junctions;
  const catalogCameras = JSON.parse(readFileSync(join(CATALOG_DIR, 'cameras.json'), 'utf8')).cameras;
  assert.equal(Object.keys(firstSnap.junctions).length, catalogJunctions.length);
  assert.equal(Object.keys(firstSnap.cameras).length, catalogCameras.length);
  assert.equal(firstSnap.junctions['HX-01'].name, catalogJunctions.find(item => item.id === 'HX-01').name);
  assert.equal(firstSnap.meta.catalog.version, CURRENT_VERSION);

  // Vi phạm mẫu ở nhiều trạng thái, mức phạt lấy từ catalog.
  const statuses = new Set(Object.values(firstSnap.violations).map(item => item.status));
  for (const status of ['needs_review', 'confirmed', 'notified', 'paid', 'appealed', 'upheld', 'dismissed', 'cancelled']) {
    assert.ok(statuses.has(status), `thiếu trạng thái ${status}`);
  }
  const penalties = JSON.parse(readFileSync(join(CATALOG_DIR, 'penalties.json'), 'utf8'));
  const redLight = firstSnap.violations['VIO-SEED-001'];
  assert.equal(redLight.penalty.vnd_min, penalties.rules['RED-LIGHT'].car.vnd_min);
  assert.equal(redLight.node_id, 'HX-01');
  assert.equal(firstSnap.violations['VIO-SEED-003'].penalty.vnd_min, penalties.rules.SPEED.car.tiers[1].vnd_min);
  // Mọi vi phạm seed lưu sẵn fine_vnd/points đã chuẩn hoá bằng shared/rules (chưa xác minh thì 0).
  for (const violation of Object.values(firstSnap.violations)) {
    assert.equal(typeof violation.fine_vnd, 'number', `${violation.id} thiếu fine_vnd`);
    assert.equal(typeof violation.points, 'number', `${violation.id} thiếu points`);
    assert.ok(violation.fine_vnd >= 0 && violation.points >= 0);
  }
  assert.equal(redLight.fine_vnd, penalties.rules['RED-LIGHT'].car.vnd_min);
  assert.equal(redLight.points, penalties.rules['RED-LIGHT'].car.license_deduction_points);
  assert.equal(firstSnap.violations['VIO-SEED-003'].fine_vnd, penalties.rules.SPEED.car.tiers[1].vnd_min);
  assert.equal(firstSnap.violations['VIO-SEED-003'].points, penalties.rules.SPEED.car.tiers[1].license_deduction_points);
  // PARK motorbike chưa xác minh trong catalog: tiền và điểm lưu sẵn đều 0.
  assert.equal(firstSnap.violations['VIO-SEED-005'].fine_vnd, 0);
  assert.equal(firstSnap.violations['VIO-SEED-005'].points, 0);

  // Biên lai khớp mức phạt của vi phạm đã nộp.
  assert.equal(firstSnap.payments['PAY-SEED-001'].violation_id, 'VIO-SEED-005');
  assert.equal(firstSnap.payments['PAY-SEED-001'].amount_vnd, firstSnap.violations['VIO-SEED-005'].penalty.vnd_min);

  // Hồ sơ, cán bộ và custom claim trên Auth Emulator.
  assert.deepEqual(firstSnap.profiles.citizen1.linkedPlates, ['51K-888.88']);
  assert.equal(firstSnap.officers.officer2.status, 'pending');
  const auth = getAuth(app);
  assert.equal((await auth.getUser('officer1')).customClaims?.role, 'officer');
  assert.equal((await auth.getUser('commander1')).customClaims?.role, 'commander');
  assert.equal((await auth.getUser('admin1')).customClaims?.role, 'admin');
  assert.equal((await auth.getUser('station-3d')).customClaims?.role, 'station');
  assert.equal((await auth.getUser('citizen1')).customClaims?.role, 'citizen');
  assert.equal((await auth.getUser('officer2')).customClaims?.role, undefined);
});

test('đổi catalog version thì seed ghi đè dữ liệu cũ và xoá tài liệu thừa', async () => {
  const tempCatalog = mkdtempSync(join(tmpdir(), 'smtf-catalog-v2-'));
  try {
    cpSync(CATALOG_DIR, tempCatalog, { recursive: true });
    const versionFile = join(tempCatalog, 'version.json');
    const version = JSON.parse(readFileSync(versionFile, 'utf8'));
    writeFileSync(versionFile, `${JSON.stringify({ ...version, version: NEXT_VERSION, updatedAt: '2026-12-21' }, null, 2)}\n`, 'utf8');

    // Làm bẩn dữ liệu đã seed và thêm tài liệu thừa.
    await db.collection('violations').doc('VIO-SEED-001').update({ status: 'paid' });
    await db.collection('violations').doc('VIO-STALE').set({ id: 'VIO-STALE', status: 'needs_review' });

    const summary = parseSummary(runSeed({ SMTF_CATALOG_DIR: tempCatalog }));
    assert.equal(summary.catalogVersion, NEXT_VERSION);
    assert.equal(summary.previousVersion, CURRENT_VERSION);

    const meta = (await db.collection('meta').doc('catalog').get()).data();
    assert.equal(meta.version, NEXT_VERSION);
    assert.equal(meta.updatedAt, '2026-12-21');

    const restored = (await db.collection('violations').doc('VIO-SEED-001').get()).data();
    assert.equal(restored.status, 'needs_review');
    const stale = await db.collection('violations').doc('VIO-STALE').get();
    assert.equal(stale.exists, false);
    const junction = (await db.collection('junctions').doc('HX-01').get()).data();
    assert.equal(junction.catalog_version, NEXT_VERSION);
  } finally {
    rmSync(tempCatalog, { recursive: true, force: true });
  }
});
