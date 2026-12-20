// FUNCTIONS-TEST — kiểm mọi route Vercel Function trên Firebase Emulator (M1-FUNCTIONS).
// Chạy dưới firebase emulators:exec qua server/test/emulator-runner.mjs hoặc `npm run test:functions`.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeApp, deleteApp, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from 'firebase-admin/database';
import handler from '../../api/index.ts';
import { buildFirebaseAppOptions, serviceAccountFromEnv } from '../../server/lib/firebase.ts';
import { HttpError } from '../../server/lib/http.ts';
import { normalizeViolationAmounts } from '../../server/lib/amounts.ts';
import { isTransactionAborted, runTransactionWithRetry } from '../../server/lib/transactions.ts';
import { startApiServer } from '../../scripts/dev/api-dev.mjs';
import { summarizeCounters } from '../../shared/rules/counters.ts';
import { countersFromLiveSummary, normalizeLiveSummary } from '../../shared/transport/live.ts';
import { firestoreOps, resetFirestoreOps } from '../../server/lib/metrics.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PROJECT_ID = process.env.GCLOUD_PROJECT || 'demo-smtf';
const PASSWORD = 'SaiGon@2026';
const PENALTIES = JSON.parse(readFileSync(join(ROOT, 'shared', 'catalog', 'penalties.json'), 'utf8'));
const TREASURY = JSON.parse(readFileSync(join(ROOT, 'shared', 'catalog', 'treasury-account.json'), 'utf8'));

let app;
let db;
let auth;
let rtdb;
const tokenCache = new Map();

function sleep(ms) {
  return new Promise(resolveSleep => setTimeout(resolveSleep, ms));
}

async function idToken(uid) {
  if (tokenCache.has(uid)) return tokenCache.get(uid);
  const host = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
  const response = await fetch(`http://${host}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: `${uid}@smtf.demo`, password: PASSWORD, returnSecureToken: true }),
  });
  assert.equal(response.status, 200, `đăng nhập emulator cho ${uid}`);
  const data = await response.json();
  assert.ok(data.idToken, `thiếu idToken cho ${uid}`);
  tokenCache.set(uid, data.idToken);
  return data.idToken;
}

async function anonymousIdToken() {
  const host = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9399';
  const response = await fetch(`http://${host}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ returnSecureToken: true }),
  });
  assert.equal(response.status, 200, 'tạo tài khoản ẩn danh trên emulator');
  const data = await response.json();
  assert.ok(data.idToken, 'thiếu idToken ẩn danh');
  return data.idToken;
}

async function call(method, path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  else if (options.as) headers.authorization = `Bearer ${await idToken(options.as)}`;
  let body;
  if (options.rawBody !== undefined) body = options.rawBody;
  else if (options.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(options.body);
  }
  const init = { method, headers };
  if (body !== undefined) init.body = body;
  const response = await handler.fetch(new Request(`http://127.0.0.1${path}`, init));
  const text = await response.text();
  let parsed = null;
  try { parsed = text ? JSON.parse(text) : null; } catch { /* giữ null */ }
  return { status: response.status, body: parsed, headers: response.headers, text };
}

async function putViolation(id, overrides = {}) {
  const now = new Date().toISOString();
  const record = {
    id,
    violation_code: 'RED-LIGHT',
    status: 'needs_review',
    plate: '51K-888.88',
    vehicle_class: 'car',
    occurred_at: now,
    node_id: 'HX-01',
    camera_id: 'CAM-HX-001',
    confidence: 0.9,
    penalty: { vnd_min: 18000000, vnd_max: 20000000, license_deduction_points: 4, source: 'test', verified: true },
    created_at: now,
    updated_at: now,
    ...overrides,
  };
  if (overrides.fine_vnd === undefined || overrides.points === undefined) {
    const amounts = normalizeViolationAmounts(record);
    record.fine_vnd = overrides.fine_vnd ?? amounts.fine_vnd;
    record.points = overrides.points ?? amounts.points;
  }
  await db.collection('violations').doc(id).set(record);
  return record;
}

async function allEvents() {
  const snap = await db.collection('events').get();
  const list = [];
  for (const doc of snap.docs) {
    const data = doc.data();
    if (Array.isArray(data.events)) {
      list.push(...data.events.map(item => ({ ...item })));
    } else {
      list.push({ seq: Number(data.seq ?? doc.id), ...data });
    }
  }
  return list;
}

async function latestSeq() {
  const events = await allEvents();
  return events.reduce((max, event) => Math.max(max, Number(event.seq) || 0), 0);
}

async function eventsFor(targetId) {
  return (await allEvents()).filter(event => event.target_id === targetId);
}

before(async () => {
  assert.ok(PROJECT_ID.startsWith('demo-'), `FUNCTIONS-TEST chỉ chạy trên project demo-*: ${PROJECT_ID}`);
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST, 'thiếu FIRESTORE_EMULATOR_HOST (chạy dưới firebase emulators:exec)');
  assert.ok(process.env.FIREBASE_AUTH_EMULATOR_HOST, 'thiếu FIREBASE_AUTH_EMULATOR_HOST');
  assert.ok(process.env.FIREBASE_DATABASE_EMULATOR_HOST, 'thiếu FIREBASE_DATABASE_EMULATOR_HOST');
  app = initializeApp({
    projectId: PROJECT_ID,
    databaseURL: `https://${PROJECT_ID}-default-rtdb.firebaseio.com`,
  }, 'smtf-functions-test');
  db = getFirestore(app);
  auth = getAuth(app);
  rtdb = getDatabase(app);
  const seeded = spawnSync(process.execPath, [join(ROOT, 'firebase', 'seed.mjs')], {
    cwd: ROOT, env: process.env, encoding: 'utf8', windowsHide: true,
  });
  assert.equal(seeded.status, 0, `seed thất bại: ${seeded.stderr}`);
});

after(async () => {
  // Xoá cả app tên 'smtf-functions' do handler tạo để đóng kết nối Firestore/RTDB và tiến trình thoát.
  for (const instance of getApps()) await deleteApp(instance);
});

test('thiếu token trả 401, sai vai trò trả 403, tuyến lạ 404 và sai phương thức 405', async () => {
  assert.equal((await call('GET', '/api/health')).status, 200);
  assert.equal((await call('GET', '/api/v1/health')).status, 200);

  for (const [method, path, body] of [
    ['POST', '/api/payments', { violation_id: 'VIO-SEED-004' }],
    ['POST', '/api/commands', { type: 'signal.phase' }],
    ['POST', '/api/violations/VIO-SEED-001/transition', { to: 'confirmed' }],
    ['POST', '/api/complaints/CMP-SEED-001/resolve', { action: 'confirm', note: 'x' }],
    ['POST', '/api/officers/register', { identityNumber: 'CB-1' }],
    ['GET', '/api/cron/cleanup', undefined],
  ]) {
    const response = await call(method, path, body === undefined ? {} : { body });
    assert.equal(response.status, 401, `${method} ${path} thiếu token`);
    assert.equal(response.body.error.code, 'UNAUTHORIZED');
  }
  const badToken = await call('POST', '/api/commands', { token: 'khong-phai-token', body: { type: 'x' } });
  assert.equal(badToken.status, 401);

  const citizenConfirm = await call('POST', '/api/violations/VIO-SEED-001/transition', {
    as: 'citizen1', body: { to: 'confirmed' },
  });
  assert.equal(citizenConfirm.status, 403);
  assert.equal(citizenConfirm.body.error.code, 'FORBIDDEN');
  assert.equal((await db.collection('violations').doc('VIO-SEED-001').get()).get('status'), 'needs_review');

  assert.equal((await call('POST', '/api/payments', { as: 'officer1', body: { violation_id: 'VIO-SEED-004' } })).status, 403);
  assert.equal((await call('POST', '/api/commands', { as: 'officer1', body: { type: 'signal.phase' } })).status, 403);
  assert.equal((await call('POST', '/api/officers/officer2/approve', { as: 'officer1', body: {} })).status, 403);
  assert.equal((await call('POST', '/api/officers/officer1/approve', { as: 'citizen1', body: {} })).status, 403);
  assert.equal((await call('GET', '/api/cron/cleanup', { as: 'citizen1' })).status, 403);
  assert.equal((await call('GET', '/api/cron/cleanup', { as: 'officer1' })).status, 403);

  const notFound = await call('GET', '/api/khong-co-tuyen', { as: 'admin1' });
  assert.equal(notFound.status, 404);
  assert.equal(notFound.body.error.code, 'NOT_FOUND');
  const wrongMethod = await call('GET', '/api/payments', { as: 'admin1' });
  assert.equal(wrongMethod.status, 405);
  assert.equal(wrongMethod.body.error.code, 'METHOD_NOT_ALLOWED');
});

test('vòng đời vi phạm: mọi cạnh hợp lệ trừ/hoàn điểm đúng một lần và ghi events', async () => {
  await putViolation('V-T1');
  const baseSeq = await latestSeq();

  const confirmed = await call('POST', '/api/violations/V-T1/transition', {
    as: 'officer1', body: { to: 'confirmed', note: 'Đủ bằng chứng' },
  });
  assert.equal(confirmed.status, 200, confirmed.text);
  assert.equal(confirmed.body.status, 'confirmed');
  assert.equal(confirmed.body.points_deducted, 4);
  assert.deepEqual(confirmed.body.effects, [{ type: 'deduct_points', points: 4 }]);
  assert.equal(confirmed.body.seq, baseSeq + 1);
  const afterConfirm = (await db.collection('violations').doc('V-T1').get()).data();
  assert.equal(afterConfirm.status, 'confirmed');
  assert.equal(afterConfirm.points_deducted, 4);
  assert.equal(afterConfirm.review.by, 'officer1');
  assert.equal(afterConfirm.review.note, 'Đủ bằng chứng');

  const duplicate = await call('POST', '/api/violations/V-T1/transition', { as: 'officer1', body: { to: 'confirmed' } });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.error.code, 'CONFLICT');

  const notified = await call('POST', '/api/violations/V-T1/transition', { as: 'officer1', body: { to: 'notified' } });
  assert.equal(notified.status, 200);
  assert.deepEqual(notified.body.effects, [{ type: 'allow_payment' }]);
  assert.equal(notified.body.points_deducted, 4);

  const appealed = await call('POST', '/api/violations/V-T1/transition', {
    as: 'citizen1', body: { to: 'appealed', note: 'Đề nghị xem lại' },
  });
  assert.equal(appealed.status, 200, appealed.text);
  assert.equal(appealed.body.status, 'appealed');
  assert.ok(appealed.body.complaint_id, 'vào appealed phải có complaint');
  const complaintDoc = (await db.collection('complaints').doc(appealed.body.complaint_id).get()).data();
  assert.equal(complaintDoc.status, 'open');
  assert.equal(complaintDoc.violation_id, 'V-T1');

  const blockedUpheld = await call('POST', '/api/violations/V-T1/transition', { as: 'officer1', body: { to: 'upheld' } });
  assert.equal(blockedUpheld.status, 409);
  assert.equal(blockedUpheld.body.error.detail.reason_code, 'COMPLAINT_ENDPOINT_REQUIRED');
  assert.equal((await db.collection('violations').doc('V-T1').get()).get('status'), 'appealed');

  const upheld = await call('POST', `/api/complaints/${appealed.body.complaint_id}/resolve`, {
    as: 'officer1', body: { action: 'confirm', note: 'Giữ vi phạm' },
  });
  assert.equal(upheld.status, 200, upheld.text);
  assert.equal(upheld.body.violation.status, 'upheld');

  const reNotified = await call('POST', '/api/violations/V-T1/transition', { as: 'officer1', body: { to: 'notified' } });
  assert.equal(reNotified.status, 200);
  assert.deepEqual(reNotified.body.effects, [{ type: 'allow_payment' }]);
  assert.equal(reNotified.body.points_deducted, 4, 'không trừ điểm lần hai');

  const paidViaTransition = await call('POST', '/api/violations/V-T1/transition', { as: 'citizen1', body: { to: 'paid' } });
  assert.equal(paidViaTransition.status, 409);
  assert.match(paidViaTransition.body.error.message, /\/api\/payments/);

  const paid = await call('POST', '/api/payments', {
    as: 'citizen1', body: { violation_id: 'V-T1', transaction_id: 'TX-T1', method: 'vietqr' },
  });
  assert.equal(paid.status, 200, paid.text);
  assert.equal(paid.body.status, 'paid');
  assert.equal(paid.body.payment.amount_vnd, PENALTIES.rules['RED-LIGHT'].car.vnd_min);
  assert.equal(paid.body.payment.currency, TREASURY.currency);
  assert.equal(paid.body.deduplicated, false);
  const paidDoc = (await db.collection('violations').doc('V-T1').get()).data();
  assert.equal(paidDoc.status, 'paid');
  assert.equal(paidDoc.points_deducted, 4);
  assert.equal((await db.collection('payments').doc('citizen1_TX-T1').get()).exists, true);

  const paymentEvents = await eventsFor('citizen1_TX-T1');
  assert.equal(paymentEvents.length, 1);
  assert.equal(paymentEvents[0].type, 'payment.received');
  const violationEvents = await eventsFor('V-T1');
  assert.deepEqual(
    violationEvents.map(event => event.type),
    ['violation.confirmed', 'violation.notified', 'violation.appealed', 'violation.notified'],
  );

  const dedup = await call('POST', '/api/payments', {
    as: 'citizen1', body: { violation_id: 'V-T1', transaction_id: 'TX-T1', method: 'vietqr' },
  });
  assert.equal(dedup.status, 200);
  assert.equal(dedup.body.deduplicated, true);
  assert.equal((await eventsFor('citizen1_TX-T1')).length, 1, 'gửi lại không ghi thêm sự kiện');

  const againPaid = await call('POST', '/api/payments', {
    as: 'citizen1', body: { violation_id: 'V-T1', transaction_id: 'TX-T1-NEW' },
  });
  assert.equal(againPaid.status, 409);
});

test('từ chối chuyển trạng thái sai cạnh hoặc sai vai trò, hoàn điểm khi dismissed/cancelled', async () => {
  await putViolation('V-T2');
  assert.equal((await call('POST', '/api/violations/V-T2/transition', { as: 'officer1', body: { to: 'paid' } })).status, 409);
  assert.equal((await call('POST', '/api/violations/V-T2/transition', { as: 'officer1', body: { to: 'notified' } })).status, 409);
  assert.equal((await call('POST', '/api/violations/V-T2/transition', { as: 'officer1', body: { to: 'khong_ton_tai' } })).status, 409);
  const wrongRole = await call('POST', '/api/violations/V-T2/transition', { as: 'citizen1', body: { to: 'confirmed' } });
  assert.equal(wrongRole.status, 403);
  assert.equal(wrongRole.body.error.code, 'FORBIDDEN');
  const untouched = (await db.collection('violations').doc('V-T2').get()).data();
  assert.equal(untouched.status, 'needs_review');
  assert.equal(await eventsFor('V-T2').then(list => list.length), 0);

  await putViolation('V-T3');
  const dismissed = await call('POST', '/api/violations/V-T3/transition', { as: 'officer1', body: { to: 'dismissed' } });
  assert.equal(dismissed.status, 200);
  assert.equal(dismissed.body.status, 'dismissed');
  assert.equal(dismissed.body.points_deducted, 0);

  await putViolation('V-T4', { status: 'confirmed', points_deducted: 4 });
  const refundConfirmed = await call('POST', '/api/violations/V-T4/transition', { as: 'officer1', body: { to: 'dismissed' } });
  assert.equal(refundConfirmed.status, 200);
  assert.equal(refundConfirmed.body.points_deducted, 0);
  assert.deepEqual(refundConfirmed.body.effects, [{ type: 'refund_points', points: 4 }]);
  assert.equal((await db.collection('violations').doc('V-T4').get()).get('points_deducted'), 0);

  await putViolation('V-T5', { status: 'appealed', points_deducted: 3 });
  const blockedCancelled = await call('POST', '/api/violations/V-T5/transition', { as: 'officer1', body: { to: 'cancelled' } });
  assert.equal(blockedCancelled.status, 409);
  assert.equal(blockedCancelled.body.error.detail.reason_code, 'COMPLAINT_ENDPOINT_REQUIRED');
  await db.collection('complaints').doc('C-T5').set({
    id: 'C-T5', violation_id: 'V-T5', user_id: 'citizen1', kind: 'other', message: 'Kháng cáo',
    status: 'open', created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  });
  const cancelled = await call('POST', '/api/complaints/C-T5/resolve', {
    as: 'officer1', body: { action: 'dismiss', note: 'Gỡ vi phạm' },
  });
  assert.equal(cancelled.status, 200, cancelled.text);
  assert.equal(cancelled.body.violation.status, 'cancelled');
  assert.deepEqual(cancelled.body.effects, [{ type: 'refund_points', points: 3 }]);
  assert.equal(cancelled.body.violation.points_deducted, 0);

  await putViolation('V-T6', { status: 'notified', plate: '59-X9 999.99' });
  const notOwner = await call('POST', '/api/violations/V-T6/transition', { as: 'citizen1', body: { to: 'appealed' } });
  assert.equal(notOwner.status, 403);
  const owner = await call('POST', '/api/violations/V-T6/transition', { as: 'citizen2', body: { to: 'appealed' } });
  assert.equal(owner.status, 200);
  assert.equal(owner.body.status, 'appealed');
});

test('nộp phạt chỉ khi notified, kiểm chủ sở hữu biển và dedup theo định danh giao dịch', async () => {
  await putViolation('V-P1', { status: 'needs_review' });
  const tooEarly = await call('POST', '/api/payments', {
    as: 'citizen1', body: { violation_id: 'V-P1', transaction_id: 'TX-P1' },
  });
  assert.equal(tooEarly.status, 409);
  assert.equal(tooEarly.body.error.code, 'CONFLICT');
  assert.equal((await db.collection('payments').doc('citizen1_TX-P1').get()).exists, false);
  assert.equal((await eventsFor('citizen1_TX-P1')).length, 0);
  assert.equal((await db.collection('violations').doc('V-P1').get()).get('status'), 'needs_review');

  await putViolation('V-P2', { status: 'notified' });
  await putViolation('V-P3', { status: 'notified' });
  const missingField = await call('POST', '/api/payments', { as: 'citizen1', body: { transaction_id: 'TX-NO-VIO' } });
  assert.equal(missingField.status, 422);
  const wrongOwner = await call('POST', '/api/payments', {
    as: 'citizen2', body: { violation_id: 'V-P2', transaction_id: 'TX-P2-OTHER' },
  });
  assert.equal(wrongOwner.status, 403);

  const ok = await call('POST', '/api/payments', {
    as: 'citizen1', body: { violation_id: 'V-P2', transaction_id: 'TX-P2' },
  });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.body.payment.user_id, 'citizen1');
  const dedup = await call('POST', '/api/payments', {
    as: 'citizen1', body: { violation_id: 'V-P2', transaction_id: 'TX-P2' },
  });
  assert.equal(dedup.status, 200);
  assert.equal(dedup.body.deduplicated, true);
  const reuse = await call('POST', '/api/payments', {
    as: 'citizen1', body: { violation_id: 'V-P3', transaction_id: 'TX-P2' },
  });
  assert.equal(reuse.status, 409);
  assert.equal((await db.collection('violations').doc('V-P3').get()).get('status'), 'notified');
});

test('khiếu nại: confirm giữ vi phạm, dismiss hoàn điểm, trạng thái không hợp lệ bị chặn', async () => {
  const confirm = await call('POST', '/api/complaints/CMP-SEED-001/resolve', {
    as: 'officer1', body: { action: 'confirm', note: 'Bằng chứng rõ ràng' },
  });
  assert.equal(confirm.status, 200, confirm.text);
  assert.equal(confirm.body.status, 'rejected');
  assert.equal(confirm.body.violation.status, 'upheld');
  const complaintDoc = (await db.collection('complaints').doc('CMP-SEED-001').get()).data();
  assert.equal(complaintDoc.status, 'rejected');
  assert.equal(complaintDoc.resolution, 'Bằng chứng rõ ràng');
  assert.equal(complaintDoc.resolved_by, 'officer1');
  assert.equal((await db.collection('violations').doc('VIO-SEED-006').get()).get('status'), 'upheld');

  assert.equal((await call('POST', '/api/complaints/CMP-SEED-001/resolve', {
    as: 'officer1', body: { action: 'dismiss', note: 'lần hai' },
  })).status, 409);

  await putViolation('V-C2', { status: 'appealed', points_deducted: 4 });
  await db.collection('complaints').doc('C-C2').set({
    id: 'C-C2', violation_id: 'V-C2', user_id: 'citizen1', kind: 'wrong_plate',
    message: 'Xem lại biển số', status: 'open', created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  });
  const dismiss = await call('POST', '/api/complaints/C-C2/resolve', {
    as: 'officer1', body: { action: 'dismiss', note: 'Biển số sai' },
  });
  assert.equal(dismiss.status, 200, dismiss.text);
  assert.equal(dismiss.body.status, 'resolved');
  assert.equal(dismiss.body.violation.status, 'cancelled');
  assert.deepEqual(dismiss.body.effects, [{ type: 'refund_points', points: 4 }]);
  const cancelledDoc = (await db.collection('violations').doc('V-C2').get()).data();
  assert.equal(cancelledDoc.status, 'cancelled');
  assert.equal(cancelledDoc.points_deducted, 0);

  await putViolation('V-C3', { status: 'notified' });
  await db.collection('complaints').doc('C-C3').set({
    id: 'C-C3', violation_id: 'V-C3', user_id: 'citizen1', kind: 'other',
    message: 'Chưa khiếu nại', status: 'open', created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  });
  assert.equal((await call('POST', '/api/complaints/C-C3/resolve', {
    as: 'officer1', body: { action: 'dismiss', note: 'Không đúng bước' },
  })).status, 409);
  assert.equal((await db.collection('complaints').doc('C-C3').get()).get('status'), 'open');
  assert.equal((await call('POST', '/api/complaints/C-C3/resolve', { as: 'officer1', body: { action: 'dismiss' } })).status, 422);
  assert.equal((await call('POST', '/api/complaints/C-C3/resolve', { as: 'officer1', body: { action: 'khac', note: 'x' } })).status, 422);
  assert.equal((await call('POST', '/api/complaints/C-C3/resolve', { as: 'citizen1', body: { action: 'confirm', note: 'x' } })).status, 403);

  await putViolation('V-C4', { status: 'appealed', points_deducted: 2 });
  await db.collection('complaints').doc('C-C4').set({
    id: 'C-C4', violation_id: 'V-C4', user_id: 'citizen1', kind: 'other',
    message: 'Chi huy duyệt', status: 'open', created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  });
  const commander = await call('POST', '/api/complaints/C-C4/resolve', {
    as: 'commander1', body: { action: 'confirm', note: 'Chỉ huy giữ vi phạm' },
  });
  assert.equal(commander.status, 200, commander.text);
  assert.equal(commander.body.violation.status, 'upheld');
  assert.equal((await call('POST', '/api/complaints/C-KHONG-CO/resolve', {
    as: 'admin1', body: { action: 'confirm', note: 'x' },
  })).status, 404);
});

test('duyệt cán bộ: đăng ký chờ duyệt, chỉ admin đặt custom claim, form không nâng quyền', async () => {
  const missingId = await call('POST', '/api/officers/register', { as: 'officer2', body: { fullName: 'Ngô Thị Hạnh' } });
  assert.equal(missingId.status, 422);

  const register = await call('POST', '/api/officers/register', {
    as: 'officer2',
    body: { identityNumber: 'CB-0099', fullName: 'Ngô Thị Hạnh', role: 'admin', stationId: 'STATION-3D-01' },
  });
  assert.equal(register.status, 200, register.text);
  assert.equal(register.body.status, 'pending');
  assert.equal(register.body.role, 'officer');
  const pendingDoc = (await db.collection('officers').doc('officer2').get()).data();
  assert.equal(pendingDoc.status, 'pending');
  assert.equal(pendingDoc.role, 'officer');
  assert.equal(pendingDoc.identityNumber, 'CB-0099');
  assert.equal((await auth.getUser('officer2')).customClaims?.role, undefined);

  const again = await call('POST', '/api/officers/register', {
    as: 'officer2', body: { identityNumber: 'CB-0099', fullName: 'Ngô Thị Hạnh' },
  });
  assert.equal(again.status, 429);
  assert.equal(again.body.error.code, 'RATE_LIMITED');
  assert.equal((await auth.getUser('officer2')).customClaims?.role, undefined);

  // Quá 10 phút thì đăng ký lại được.
  await db.collection('officers').doc('officer2').update({
    updatedAt: new Date(Date.now() - 11 * 60 * 1000).toISOString(),
  });
  const afterCooldown = await call('POST', '/api/officers/register', {
    as: 'officer2', body: { identityNumber: 'CB-0099', fullName: 'Ngô Thị Hạnh' },
  });
  assert.equal(afterCooldown.status, 200, afterCooldown.text);

  assert.equal((await call('POST', '/api/officers/officer2/approve', { as: 'officer1', body: {} })).status, 403);
  assert.equal((await call('POST', '/api/officers/officer2/approve', { as: 'commander1', body: {} })).status, 403);
  assert.equal((await call('POST', '/api/officers/officer2/approve', { as: 'citizen1', body: {} })).status, 403);
  assert.equal((await call('POST', '/api/officers/officer2/approve', { as: 'admin1', body: { role: 'admin' } })).status, 422);
  assert.equal((await auth.getUser('officer2')).customClaims?.role, undefined, 'claim chưa đổi khi duyệt sai vai trò');

  const approved = await call('POST', '/api/officers/officer2/approve', { as: 'admin1', body: {} });
  assert.equal(approved.status, 200, approved.text);
  assert.equal(approved.body.status, 'approved');
  assert.equal(approved.body.role, 'officer');
  assert.equal(approved.body.approved_by, 'admin1');
  const approvedDoc = (await db.collection('officers').doc('officer2').get()).data();
  assert.equal(approvedDoc.status, 'approved');
  assert.equal(approvedDoc.role, 'officer');
  assert.equal(approvedDoc.approved_by, 'admin1');
  assert.equal((await auth.getUser('officer2')).customClaims?.role, 'officer');

  assert.equal((await call('POST', '/api/officers/officer2/approve', { as: 'admin1', body: {} })).status, 409);
  assert.equal((await call('POST', '/api/officers/register', { as: 'officer1', body: { identityNumber: 'CB-1' } })).status, 409);
  assert.equal((await call('POST', '/api/officers/khong-co/approve', { as: 'admin1', body: {} })).status, 404);
});

test('seq tăng liên tục không trùng khi ghi đồng thời nhiều chuyển trạng thái', async () => {
  const count = 6;
  for (let i = 1; i <= count; i += 1) await putViolation(`V-CONC-${i}`);
  const baseSeq = await latestSeq();
  const responses = await Promise.all(Array.from({ length: count }, (_, index) =>
    call('POST', `/api/violations/V-CONC-${index + 1}/transition`, {
      as: 'officer1', body: { to: 'confirmed' },
    })));
  for (const response of responses) {
    assert.equal(response.status, 200, response.text);
    assert.equal(response.body.status, 'confirmed');
  }
  const seqs = responses.map(response => response.body.seq).sort((a, b) => a - b);
  assert.deepEqual(seqs, Array.from({ length: count }, (_, index) => baseSeq + index + 1));

  const events = await allEvents();
  const created = events.filter(event => event.seq > baseSeq).sort((a, b) => a.seq - b.seq);
  assert.equal(created.length, count);
  assert.deepEqual(created.map(event => event.seq), Array.from({ length: count }, (_, index) => baseSeq + index + 1));
  assert.deepEqual(new Set(created.map(event => event.target_id)).size, count);
});

test('lệnh RTDB: cần lease trạm, chỉ huy/admin, trùng command_id trả kết quả cũ, quá 10 giây thành expired', async () => {
  await rtdb.ref('station/lease').remove();
  const noStation = await call('POST', '/api/commands', { as: 'commander1', body: { type: 'signal.phase' } });
  assert.equal(noStation.status, 409);
  assert.equal(noStation.body.error.code, 'STATION_UNAVAILABLE');

  await rtdb.ref('station/lease').set({ holder: 'station-3d', expires_at: Date.now() + 120_000 });
  assert.equal((await call('POST', '/api/commands', { body: { type: 'signal.phase' } })).status, 401);
  assert.equal((await call('POST', '/api/commands', { as: 'officer1', body: { type: 'signal.phase' } })).status, 403);
  assert.equal((await call('POST', '/api/commands', { as: 'citizen1', body: { type: 'signal.phase' } })).status, 403);
  assert.equal((await call('POST', '/api/commands', { as: 'commander1', body: { payload: {} } })).status, 422);
  assert.equal((await call('POST', '/api/commands', { as: 'commander1', body: { type: 'x', payload: [] } })).status, 422);
  // type ngoài whitelist và payload > 2 KB bị từ chối.
  assert.equal((await call('POST', '/api/commands', { as: 'commander1', body: { type: 'signal_mode' } })).status, 422);
  const tooBig = await call('POST', '/api/commands', {
    as: 'commander1', body: { type: 'vms.message', payload: { text: 'x'.repeat(2049) } },
  });
  assert.equal(tooBig.status, 422);
  assert.equal(tooBig.body.error.detail.max_bytes, 2048);
  assert.equal((await call('POST', '/api/commands', { as: 'commander1', rawBody: '{hong-json', headers: { 'content-type': 'application/json' } })).status, 422);

  const created = await call('POST', '/api/commands', {
    as: 'commander1', body: { command_id: 'cmd-test-expire', type: 'signal.phase', payload: { mode: 'smart' } },
  });
  assert.equal(created.status, 200, created.text);
  assert.equal(created.body.command_id, 'cmd-test-expire');
  assert.equal(created.body.status, 'pending');
  assert.equal(created.body.reason_code, null);
  assert.equal(created.body.applied_t_sim, null);
  const stored = (await rtdb.ref('commands/cmd-test-expire').once('value')).val();
  assert.equal(stored.status, 'pending');
  assert.equal(stored.expires_at - Date.parse(stored.created_at), 10_000);

  const duplicate = await call('POST', '/api/commands', {
    as: 'commander1', body: { command_id: 'cmd-test-expire', type: 'signal.plan', payload: { khac: true } },
  });
  assert.equal(duplicate.status, 200);
  assert.equal(duplicate.body.deduplicated, true);
  assert.equal(duplicate.body.status, 'pending');
  assert.equal(duplicate.body.type, 'signal.phase');
  assert.equal((await eventsFor('cmd-test-expire')).length, 1);

  const ackable = await call('POST', '/api/commands', {
    as: 'admin1', body: { command_id: 'cmd-test-ack', type: 'lane.restrict', payload: { junction: 'HX-01' } },
  });
  assert.equal(ackable.status, 200);
  await rtdb.ref('commands/cmd-test-ack').update({ status: 'applied', applied_t_sim: 60.2 });
  const acknowledged = await call('GET', '/api/commands/cmd-test-ack', { as: 'officer1' });
  assert.equal(acknowledged.status, 200);
  assert.equal(acknowledged.body.status, 'applied');
  assert.equal(acknowledged.body.applied_t_sim, 60.2);
  assert.equal((await call('GET', '/api/commands/cmd-test-ack', { as: 'citizen1' })).status, 403);
  assert.equal((await call('GET', '/api/commands/cmd-khong-co', { as: 'officer1' })).status, 404);

  const waitMs = Math.max(0, created.body.expires_at - Date.now() + 150);
  await sleep(waitMs);
  const expired = await call('GET', '/api/commands/cmd-test-expire', { as: 'officer1' });
  assert.equal(expired.status, 200);
  assert.equal(expired.body.status, 'expired');
  assert.equal(expired.body.reason_code, 'COMMAND_EXPIRED');
  const expiredStored = (await rtdb.ref('commands/cmd-test-expire').once('value')).val();
  assert.equal(expiredStored.status, 'expired');
  assert.equal(expiredStored.reason_code, 'COMMAND_EXPIRED');
  assert.equal((await eventsFor('cmd-test-expire')).length, 2);
});

test('cron cleanup chỉ xoá sessions/* cũ hơn 24 giờ và đánh expired lệnh pending quá hạn', async () => {
  const previousSecret = process.env.SMTF_CRON_SECRET;
  process.env.SMTF_CRON_SECRET = 'test-cron-secret';
  try {
    const now = Date.now();
    const hour = 60 * 60 * 1000;
    await db.collection('sessions').doc('old-iso').set({ status: 'running', updated_at: new Date(now - 25 * hour).toISOString() });
    await db.collection('sessions').doc('old-ts').set({ status: 'idle', created_at: now - 26 * hour });
    await db.collection('sessions').doc('old-sub').set({ status: 'running', updated_at: new Date(now - 30 * hour).toISOString() });
    await db.collection('sessions').doc('old-sub').collection('runs').doc('r1').set({ n: 1 });
    await db.collection('sessions').doc('fresh').set({ status: 'running', updated_at: new Date(now - 1 * hour).toISOString() });
    await db.collection('sessions').doc('no-time').set({ status: 'running', note: 'không có mốc thời gian' });
    await db.collection('sessions').doc('future-time').set({ status: 'running', updated_at: new Date(now + 2 * hour).toISOString() });
    await rtdb.ref('commands/cmd-clean-expired').set({
      command_id: 'cmd-clean-expired', type: 'signal_mode', status: 'pending', reason_code: null,
      applied_t_sim: null, created_at: new Date(now - 60_000).toISOString(), expires_at: now - 5_000,
    });
    await rtdb.ref('commands/cmd-clean-fresh').set({
      command_id: 'cmd-clean-fresh', type: 'signal_mode', status: 'pending', reason_code: null,
      applied_t_sim: null, created_at: new Date(now).toISOString(), expires_at: now + 60_000,
    });

    assert.equal((await call('GET', '/api/cron/cleanup')).status, 401);
    assert.equal((await call('GET', '/api/cron/cleanup', { as: 'citizen1' })).status, 403);
    assert.equal((await call('GET', '/api/cron/cleanup', { as: 'officer1' })).status, 403);
    assert.equal((await call('GET', '/api/cron/cleanup', { token: 'sai-secret' })).status, 401);

    const cleaned = await call('GET', '/api/cron/cleanup', { as: 'admin1' });
    assert.equal(cleaned.status, 200, cleaned.text);
    assert.equal(cleaned.body.ok, true);
    assert.ok(cleaned.body.sessions_deleted >= 4);
    assert.ok(cleaned.body.commands_expired >= 1);
    assert.equal((await db.collection('sessions').doc('old-iso').get()).exists, false);
    assert.equal((await db.collection('sessions').doc('old-ts').get()).exists, false);
    assert.equal((await db.collection('sessions').doc('old-sub').get()).exists, false);
    assert.equal((await db.collection('sessions').doc('old-sub').collection('runs').doc('r1').get()).exists, false);
    assert.equal((await db.collection('sessions').doc('fresh').get()).exists, true);
    assert.equal((await db.collection('sessions').doc('no-time').get()).exists, false);
    assert.equal((await db.collection('sessions').doc('future-time').get()).exists, false);
    const expiredCommand = (await rtdb.ref('commands/cmd-clean-expired').once('value')).val();
    assert.equal(expiredCommand.status, 'expired');
    assert.equal(expiredCommand.reason_code, 'COMMAND_EXPIRED');
    assert.equal((await rtdb.ref('commands/cmd-clean-fresh').once('value')).val().status, 'pending');

    await db.collection('sessions').doc('old-secret').set({ status: 'x', updated_at: new Date(now - 25 * hour).toISOString() });
    const withSecret = await call('GET', '/api/cron/cleanup', { token: 'test-cron-secret' });
    assert.equal(withSecret.status, 200, withSecret.text);
    assert.equal((await db.collection('sessions').doc('old-secret').get()).exists, false);
  } finally {
    if (previousSecret === undefined) delete process.env.SMTF_CRON_SECRET;
    else process.env.SMTF_CRON_SECRET = previousSecret;
  }
});

test('api-dev dựng server node:http chuyển request sang cùng handler với CORS', async () => {
  let server = null;
  let port = 0;
  for (let candidate = 8940; candidate <= 8949 && !server; candidate += 1) {
    try {
      server = await startApiServer({ port: candidate, host: '127.0.0.1' });
      port = candidate;
    } catch (error) {
      if (error?.code !== 'EADDRINUSE') throw error;
    }
  }
  assert.ok(server, 'không còn cổng trống trong 8940–8949');
  try {
    const health = await fetch(`http://127.0.0.1:${port}/api/health`, { headers: { origin: 'http://localhost:5173' } });
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { ok: true, service: 'smtf-functions' });
    assert.equal(health.headers.get('access-control-allow-origin'), 'http://localhost:5173');

    const unauthorized = await fetch(`http://127.0.0.1:${port}/api/payments`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ violation_id: 'VIO-SEED-004' }),
    });
    assert.equal(unauthorized.status, 401);
    assert.equal((await unauthorized.json()).error.code, 'UNAUTHORIZED');

    const preflight = await fetch(`http://127.0.0.1:${port}/api/payments`, {
      method: 'OPTIONS',
      headers: { origin: 'http://localhost:5173', 'access-control-request-method': 'POST' },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  } finally {
    await new Promise(resolveClose => server.close(resolveClose));
  }
});

test('token ẩn danh và role rỗng bị chặn ở các route cần quyền', async () => {
  const anonToken = await anonymousIdToken();
  const anonRegister = await call('POST', '/api/officers/register', {
    token: anonToken, body: { identityNumber: 'CB-ANON' },
  });
  assert.equal(anonRegister.status, 403);
  assert.equal(anonRegister.body.error.code, 'FORBIDDEN');
  assert.equal(anonRegister.body.error.detail.reason_code, 'ANONYMOUS_FORBIDDEN');
  assert.equal((await call('POST', '/api/payments', {
    token: anonToken, body: { violation_id: 'VIO-SEED-004' },
  })).status, 403);
  assert.equal((await call('POST', '/api/commands', {
    token: anonToken, body: { type: 'signal.phase' },
  })).status, 403);
  assert.equal((await call('POST', '/api/violations/VIO-SEED-001/transition', {
    token: anonToken, body: { to: 'confirmed' },
  })).status, 403);

  await auth.createUser({ uid: 'norole1', email: 'norole1@smtf.demo', password: PASSWORD, emailVerified: true });
  await auth.setCustomUserClaims('norole1', {});
  const noRoleToken = await idToken('norole1');
  assert.equal((await call('POST', '/api/violations/VIO-SEED-001/transition', {
    token: noRoleToken, body: { to: 'confirmed' },
  })).status, 403);
  assert.equal((await call('POST', '/api/payments', {
    token: noRoleToken, body: { violation_id: 'VIO-SEED-004' },
  })).status, 403);
  assert.equal((await call('GET', '/api/commands/cmd-khong-co', { token: noRoleToken })).status, 403);
});

test('token bị thu hồi (checkRevoked) bị từ chối 401', async () => {
  await auth.createUser({ uid: 'revoked1', email: 'revoked1@smtf.demo', password: PASSWORD, emailVerified: true });
  await auth.setCustomUserClaims('revoked1', { role: 'officer' });
  const token = await idToken('revoked1');
  assert.equal((await call('GET', '/api/commands/cmd-khong-co', { token })).status, 404);
  await sleep(1100);
  await auth.revokeRefreshTokens('revoked1');
  const revoked = await call('GET', '/api/commands/cmd-khong-co', { token });
  assert.equal(revoked.status, 401);
  assert.equal(revoked.body.error.code, 'UNAUTHORIZED');
});

test('thanh toán song song: chỉ một lần thành công; fine_vnd = 0 bị từ chối', async () => {
  await putViolation('V-CP', { status: 'notified' });
  const [first, second] = await Promise.all([
    call('POST', '/api/payments', { as: 'citizen1', body: { violation_id: 'V-CP', transaction_id: 'TX-CP-A' } }),
    call('POST', '/api/payments', { as: 'citizen1', body: { violation_id: 'V-CP', transaction_id: 'TX-CP-B' } }),
  ]);
  const statuses = [first.status, second.status].sort((a, b) => a - b);
  assert.deepEqual(statuses, [200, 409]);
  const winner = first.status === 200 ? first : second;
  assert.equal(winner.body.status, 'paid');
  assert.equal(winner.body.deduplicated, false);
  const paymentsSnap = await db.collection('payments').where('violation_id', '==', 'V-CP').get();
  assert.equal(paymentsSnap.size, 1);
  assert.match(paymentsSnap.docs[0].id, /^citizen1_TX-CP-[AB]$/);
  assert.equal((await db.collection('violations').doc('V-CP').get()).get('status'), 'paid');
  const cpEvents = (await allEvents()).filter(event => event.target_type === 'payment' && event.payload?.violation_id === 'V-CP');
  assert.equal(cpEvents.length, 1);

  await putViolation('V-ZERO', { status: 'notified', violation_code: 'LANE', vehicle_class: 'car' });
  const zeroDoc = (await db.collection('violations').doc('V-ZERO').get()).data();
  assert.equal(zeroDoc.fine_vnd, 0);
  const zeroPay = await call('POST', '/api/payments', {
    as: 'citizen1', body: { violation_id: 'V-ZERO', transaction_id: 'TX-ZERO' },
  });
  assert.equal(zeroPay.status, 422);
  assert.equal(zeroPay.body.error.detail.reason_code, 'FINE_ZERO');
  assert.equal((await db.collection('violations').doc('V-ZERO').get()).get('status'), 'notified');
  assert.equal((await db.collection('payments').doc('citizen1_TX-ZERO').get()).exists, false);
});

test('đua duyệt cán bộ: chỉ một admin thắng, custom claim đặt sau commit', async () => {
  const now = new Date().toISOString();
  await auth.createUser({ uid: 'officer3', email: 'officer3@smtf.demo', password: PASSWORD, emailVerified: true });
  await db.collection('officers').doc('officer3').set({
    uid: 'officer3', fullName: 'Đỗ Văn Ba', identityNumber: 'CB-0103',
    role: 'officer', status: 'pending', createdAt: now, updatedAt: now,
  });
  const [first, second] = await Promise.all([
    call('POST', '/api/officers/officer3/approve', { as: 'admin1', body: {} }),
    call('POST', '/api/officers/officer3/approve', { as: 'admin1', body: {} }),
  ]);
  const statuses = [first.status, second.status].sort((a, b) => a - b);
  assert.deepEqual(statuses, [200, 409]);
  const approved = (await db.collection('officers').doc('officer3').get()).data();
  assert.equal(approved.status, 'approved');
  assert.equal(approved.role, 'officer');
  assert.equal((await auth.getUser('officer3')).customClaims?.role, 'officer');
  const approvedEvents = await eventsFor('officer3');
  assert.equal(approvedEvents.filter(event => event.type === 'officer.approved').length, 1);
});

test('POST /api/station/events: trạm giữ lease gửi lô ≤ 20, cấp seq chung, fine_vnd/points chuẩn hoá', async () => {
  const stationToken = await idToken('station-3d');
  await rtdb.ref('station/lease').set({ holder: 'station-3d', expires_at: Date.now() + 60_000 });
  const baseSeq = await latestSeq();
  const now = new Date().toISOString();
  const base = { plate: '51K-888.88', occurred_at: now, node_id: 'HX-01', camera_id: 'CAM-HX-001' };
  const batch = {
    events: [
      { violation: { id: 'VIO-ST-0001', violation_code: 'SPEED', vehicle_class: 'car', excess_kmh: 24, ...base } },
      { violation: { id: 'VIO-ST-0002', violation_code: 'PARK', vehicle_class: 'motorbike', ...base } },
      { violation: { id: 'VIO-ST-0003', violation_code: 'RED-LIGHT', vehicle_class: 'car', ...base } },
    ],
  };
  assert.equal((await call('POST', '/api/station/events', { as: 'citizen1', body: batch })).status, 403);
  const tooMany = Array.from({ length: 21 }, (_, index) => ({
    violation: { id: `ST-MANY-${index}`, violation_code: 'RED-LIGHT', vehicle_class: 'car', ...base },
  }));
  assert.equal((await call('POST', '/api/station/events', { token: stationToken, body: { events: tooMany } })).status, 422);
  assert.equal((await call('POST', '/api/station/events', { token: stationToken, body: { events: [] } })).status, 422);

  // Số nền lại theo Firestore hiện tại (các test trên ghi trực tiếp violations qua admin).
  await rtdb.ref('live/summary').remove();
  const pendingBefore = (await db.collection('violations').where('status', '==', 'needs_review').get()).size;

  const created = await call('POST', '/api/station/events', { token: stationToken, body: batch });
  assert.equal(created.status, 200, created.text);
  assert.equal(created.body.created, 3);
  assert.equal(created.body.first_seq, baseSeq + 1);
  assert.equal(created.body.last_seq, baseSeq + 3);

  const v1 = (await db.collection('violations').doc('VIO-ST-0001').get()).data();
  assert.equal(v1.status, 'needs_review');
  assert.equal(v1.fine_vnd, 6000000);
  assert.equal(v1.points, 4);
  assert.equal(v1.seq, baseSeq + 1, 'ghi seq vào chính tài liệu vi phạm');
  const v2 = (await db.collection('violations').doc('VIO-ST-0002').get()).data();
  assert.equal(v2.fine_vnd, 0, 'chưa xác minh thì fine_vnd 0');
  assert.equal(v2.points, 0, 'chưa xác minh thì points 0');
  assert.equal(v2.seq, baseSeq + 2);
  const v3 = (await db.collection('violations').doc('VIO-ST-0003').get()).data();
  assert.equal(v3.fine_vnd, 18000000);
  assert.equal(v3.points, 4);
  assert.equal(v3.seq, baseSeq + 3);

  // Một tài liệu events cho cả lô (mảng 3 mục), không phải một tài liệu mỗi sự kiện.
  const eventSnap = await db.collection('events').orderBy('seq', 'desc').limit(1).get();
  assert.equal(eventSnap.size, 1);
  const batchDoc = eventSnap.docs[0].data();
  assert.equal(batchDoc.seq, baseSeq + 1);
  assert.equal(batchDoc.seq_max, baseSeq + 3);
  assert.equal(batchDoc.count, 3);
  assert.equal(Array.isArray(batchDoc.events) && batchDoc.events.length, 3);
  const events = batchDoc.events.slice().sort((a, b) => a.seq - b.seq);
  assert.deepEqual(events.map(event => event.seq), [baseSeq + 1, baseSeq + 2, baseSeq + 3]);
  for (const event of events) {
    assert.equal(event.type, 'violation.created');
    assert.equal(event.role, 'station');
    assert.equal(event.actor, 'station-3d');
  }
  assert.equal((await db.collection('counters').doc('events').get()).get('value'), baseSeq + 3);

  // live/events: tóm tắt công khai, không biển số/dữ liệu cá nhân; live/summary tăng theo trạng thái.
  const liveEvents = (await rtdb.ref('live/events').once('value')).val() || {};
  const liveList = Object.values(liveEvents);
  for (const id of ['VIO-ST-0001', 'VIO-ST-0002', 'VIO-ST-0003']) {
    const entry = liveList.find(item => item && item.id === id);
    assert.ok(entry, `live/events phải có tóm tắt ${id}`);
    assert.deepEqual(Object.keys(entry).sort(), ['at', 'code', 'id', 'node', 'seq', 'type']);
    assert.equal(entry.type, 'violation.created');
    assert.equal(entry.node, 'HX-01');
    assert.equal(JSON.stringify(entry).includes('51K-888.88'), false, 'live/events không có biển số');
    assert.equal('plate' in entry || 'owner_phone' in entry || 'owner_name' in entry, false);
  }
  const summaryAfter = (await rtdb.ref('live/summary').once('value')).val();
  assert.equal(summaryAfter.byStatus.needs_review, pendingBefore + 3);
  assert.equal(summaryAfter.last_seq, baseSeq + 3);

  // GET /api/live công khai: summary + 50 sự kiện cuối, Cache-Control cho CDN.
  const liveResponse = await call('GET', '/api/live');
  assert.equal(liveResponse.status, 200, liveResponse.text);
  assert.equal(
    liveResponse.headers.get('cache-control'),
    's-maxage=5, stale-while-revalidate=25',
  );
  assert.equal(liveResponse.body.summary.byStatus.needs_review, pendingBefore + 3);
  assert.ok(Array.isArray(liveResponse.body.events));
  assert.ok(liveResponse.body.events.length <= 50);
  assert.ok(liveResponse.body.events.some(item => item.id === 'VIO-ST-0001' && item.seq === baseSeq + 1));

  // Gửi lại cùng lô: bỏ qua bản ghi đã có, không cấp seq mới.
  const resent = await call('POST', '/api/station/events', { token: stationToken, body: batch });
  assert.equal(resent.status, 200, resent.text);
  assert.equal(resent.body.created, 0);
  assert.deepEqual(resent.body.skipped.sort(), ['VIO-ST-0001', 'VIO-ST-0002', 'VIO-ST-0003']);
  assert.equal(await latestSeq(), baseSeq + 3);

  // Không giữ lease thì từ chối.
  await rtdb.ref('station/lease').remove();
  const noLease = await call('POST', '/api/station/events', { token: stationToken, body: batch });
  assert.equal(noLease.status, 409);
  assert.equal(noLease.body.error.code, 'LEASE_REQUIRED');
});

test('live/summary tăng theo chuyển trạng thái bằng increment và luôn khớp bộ đếm Firestore', async () => {
  await rtdb.ref('live/summary').remove();
  const stationToken = await idToken('station-3d');
  await rtdb.ref('station/lease').set({ holder: 'station-3d', expires_at: Date.now() + 120_000 });
  const now = new Date().toISOString();
  const created = await call('POST', '/api/station/events', {
    token: stationToken,
    body: {
      events: [{
        violation: {
          id: 'VIO-LIVE-SUM1',
          violation_code: 'RED-LIGHT',
          vehicle_class: 'car',
          plate: '51K-888.88',
          occurred_at: now,
          node_id: 'HX-01',
          camera_id: 'CAM-HX-001',
        },
      }],
    },
  });
  assert.equal(created.status, 200, created.text);
  async function assertSummaryMatchesFirestore(label) {
    const raw = (await rtdb.ref('live/summary').once('value')).val();
    const actual = countersFromLiveSummary(raw);
    const docs = (await db.collection('violations').get()).docs.map(doc => doc.data());
    const expected = summarizeCounters(docs);
    assert.deepEqual(actual, expected, `live/summary khớp Firestore sau ${label}`);
    assert.equal(raw.last_seq, await latestSeq(), `last_seq khớp sau ${label}`);
    return actual;
  }
  const afterCreate = await assertSummaryMatchesFirestore('tạo vi phạm');
  assert.equal(afterCreate.pendingReview >= 1, true);

  const confirmed = await call('POST', '/api/violations/VIO-LIVE-SUM1/transition', {
    as: 'officer1', body: { to: 'confirmed' },
  });
  assert.equal(confirmed.status, 200, confirmed.text);
  const afterConfirm = await assertSummaryMatchesFirestore('confirmed');
  assert.equal(afterConfirm.licensePointsUsed >= 4, true);

  const notified = await call('POST', '/api/violations/VIO-LIVE-SUM1/transition', {
    as: 'officer1', body: { to: 'notified' },
  });
  assert.equal(notified.status, 200, notified.text);
  const afterNotify = await assertSummaryMatchesFirestore('notified');
  assert.equal(afterNotify.due >= 1, true);
  assert.equal(afterNotify.dueAmount > 0, true);

  const paid = await call('POST', '/api/payments', {
    as: 'citizen1', body: { violation_id: 'VIO-LIVE-SUM1', transaction_id: 'TX-LIVE-SUM' },
  });
  assert.equal(paid.status, 200, paid.text);
  const afterPay = await assertSummaryMatchesFirestore('paid');
  assert.equal(afterPay.paidAmount > 0, true);
  assert.equal(afterPay.completed >= 1, true);
});

test('transaction ABORTED thử lại tối đa 3 lần', async () => {
  let calls = 0;
  const flaky = {
    runTransaction: async fn => {
      calls += 1;
      if (calls < 3) throw Object.assign(new Error('10 ABORTED: Too much contention'), { code: 10 });
      return fn({});
    },
  };
  assert.equal(await runTransactionWithRetry(flaky, async () => 'ok', { delayMs: 1 }), 'ok');
  assert.equal(calls, 3);
  let always = 0;
  const aborted = {
    runTransaction: async () => {
      always += 1;
      throw Object.assign(new Error('ABORTED'), { code: 'ABORTED' });
    },
  };
  await assert.rejects(
    () => runTransactionWithRetry(aborted, async () => 1, { delayMs: 1 }),
    error => isTransactionAborted(error),
  );
  assert.equal(always, 3);
  let nonRetry = 0;
  await assert.rejects(
    () => runTransactionWithRetry({
      runTransaction: async () => { nonRetry += 1; throw new Error('khác'); },
    }, async () => 1, { delayMs: 1 }),
    error => error.message === 'khác',
  );
  assert.equal(nonRetry, 1);
});

test('service account: thiếu/sai FIREBASE_SERVICE_ACCOUNT ở production trả 503 rõ ràng; emulator không cần', async () => {
  assert.throws(
    () => buildFirebaseAppOptions({}),
    error => error instanceof HttpError && error.status === 503 && /FIREBASE_SERVICE_ACCOUNT/.test(error.message),
  );
  assert.throws(
    () => buildFirebaseAppOptions({ FIREBASE_SERVICE_ACCOUNT: 'khong-phai-json' }),
    error => error instanceof HttpError && error.status === 503,
  );
  assert.throws(
    () => buildFirebaseAppOptions({ FIREBASE_SERVICE_ACCOUNT: '{"client_email":"a@b.c"}' }),
    error => error instanceof HttpError && error.status === 503 && /private_key/.test(error.message),
  );
  const emulator = buildFirebaseAppOptions({
    FIRESTORE_EMULATOR_HOST: '127.0.0.1:8480',
    FIREBASE_PROJECT_ID: 'demo-smtf',
  });
  assert.equal(emulator.projectId, 'demo-smtf');
  assert.equal(emulator.credential, undefined);
  const parsed = serviceAccountFromEnv({
    FIREBASE_SERVICE_ACCOUNT: JSON.stringify({ client_email: 'svc@smtf.demo', private_key: 'k' }),
  });
  assert.equal(parsed.client_email, 'svc@smtf.demo');

  // Route Function trả 503 JSON thay vì ném lỗi chưa bắt khi production thiếu cấu hình.
  const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST;
  const previousSecret = process.env.SMTF_CRON_SECRET;
  const previousCronSecret = process.env.CRON_SECRET;
  delete process.env.FIRESTORE_EMULATOR_HOST;
  delete process.env.SMTF_CRON_SECRET;
  delete process.env.CRON_SECRET;
  try {
    const response = await handler.fetch(new Request('http://127.0.0.1/api/cron/cleanup', {
      headers: { authorization: 'Bearer token-bat-ky' },
    }));
    assert.equal(response.status, 503);
    const body = await response.json();
    assert.equal(body.error.code, 'SERVICE_UNAVAILABLE');
    assert.match(body.error.message, /FIREBASE_SERVICE_ACCOUNT/);
  } finally {
    if (firestoreHost !== undefined) process.env.FIRESTORE_EMULATOR_HOST = firestoreHost;
    if (previousSecret !== undefined) process.env.SMTF_CRON_SECRET = previousSecret;
    if (previousCronSecret !== undefined) process.env.CRON_SECRET = previousCronSecret;
  }
});

test('POST /api/station/events 422 báo detail.index + detail.field cho mọi lỗi kiểm tra; id phải khớp VIO-...', async () => {
  const stationToken = await idToken('station-3d');
  await rtdb.ref('station/lease').set({ holder: 'station-3d', expires_at: Date.now() + 60_000 });
  const now = new Date().toISOString();
  const base = { violation_code: 'RED-LIGHT', plate: '51K-888.88', vehicle_class: 'car', occurred_at: now, node_id: 'HX-01', camera_id: 'CAM-HX-001' };
  const cases = [
    {
      label: 'thiếu camera_id ở bản ghi thứ hai',
      body: { events: [
        { violation: { id: 'VIO-OK-0001', ...base } },
        { violation: { id: 'VIO-BAD-0002', ...base, camera_id: undefined } },
      ] },
      index: 1, field: 'violation.camera_id',
    },
    {
      label: 'id không khớp mẫu VIO-...',
      body: { events: [{ violation: { id: 'ST-123456', ...base } }] },
      index: 0, field: 'violation.id',
    },
    {
      label: 'id VIO- quá ngắn',
      body: { events: [{ violation: { id: 'VIO-12345', ...base } }] },
      index: 0, field: 'violation.id',
    },
    {
      label: 'bản ghi không phải đối tượng',
      body: { events: [{ violation: { id: 'VIO-OK-0002', ...base } }, null] },
      index: 1, field: 'events',
    },
    {
      label: 'thiếu violation',
      body: { events: [{}] },
      index: 0, field: 'violation',
    },
    {
      label: 'type không phải chuỗi',
      body: { events: [{ violation: { id: 'VIO-OK-0003', ...base }, type: 123 }] },
      index: 0, field: 'events[0].type',
    },
  ];
  for (const item of cases) {
    const response = await call('POST', '/api/station/events', { token: stationToken, body: item.body });
    assert.equal(response.status, 422, `${item.label}: ${response.text}`);
    assert.equal(response.body.error.code, 'VALIDATION', item.label);
    assert.equal(response.body.error.detail.index, item.index, `${item.label}: detail.index`);
    assert.equal(response.body.error.detail.field, item.field, `${item.label}: detail.field`);
  }
  assert.equal((await db.collection('violations').doc('VIO-OK-0001').get()).exists, false, 'lô lỗi không tạo bản ghi tốt');
});

test('tích hợp dev API thật trên emulator: 422 detail.index khiến station-client chỉ dead-letter bản ghi lỗi và gửi lại phần còn lại', async () => {
  const stationToken = await idToken('station-3d');
  await rtdb.ref('station/lease').set({ holder: 'station-3d', expires_at: Date.now() + 120_000 });
  let apiServer = null;
  let port = 0;
  for (let candidate = 8940; candidate <= 8949 && !apiServer; candidate += 1) {
    try {
      apiServer = await startApiServer({ port: candidate, host: '127.0.0.1' });
      port = candidate;
    } catch (error) {
      if (error?.code !== 'EADDRINUSE') throw error;
    }
  }
  assert.ok(apiServer, 'không còn cổng trống 8940–8949 cho dev API');
  const calls = [];
  const transport = {
    holderId: 'station-int-tab',
    metrics: { firestoreReads: 0, firestoreWrites: 0, rtdbReads: 0, rtdbWrites: 0 },
    async request(input) {
      const response = await fetch(`http://127.0.0.1:${port}${input.path}`, {
        method: input.method,
        headers: { authorization: `Bearer ${stationToken}`, 'content-type': 'application/json' },
        ...(input.body !== undefined ? { body: JSON.stringify(input.body) } : {}),
      });
      const text = await response.text();
      let payload = null;
      try { payload = text ? JSON.parse(text) : null; } catch { payload = null; }
      calls.push({ status: response.status, path: input.path, body: input.body, payload });
      if (!response.ok) {
        const err = payload?.error || {};
        const error = new Error(err.message || `HTTP ${response.status}`);
        error.status = response.status;
        error.code = err.code || `HTTP_${response.status}`;
        error.detail = err.detail;
        throw error;
      }
      return payload;
    },
    subscribe() { return () => {}; },
    async writeRtdb() { return true; },
    async acquireStation() { return { holder: 'station-3d', expires_at: Date.now() + 15_000, renew_every_ms: 5000, ttl_ms: 15_000 }; },
    async releaseStation() {},
    async ackCommand() {},
    dispose() {},
  };
  const clientModule = await import('../../outputs/hcmc-poc/station-client-32.js?v=32a');
  let client = null;
  try {
    client = clientModule.createStationClient32({
      transport, mode: 'online', stationId: 'STATION-3D-01', pagehideTarget: null, log: () => {},
    });
    client.start();
    await sleep(30);
    assert.equal(client.isWriter(), true, 'trạm giữ lease để ghi');
    const now = new Date().toISOString();
    const common = { violation_code: 'RED-LIGHT', plate: '51K-888.88', vehicle_class: 'car', occurred_at: now, node_id: 'HX-01', camera_id: 'CAM-HX-001' };
    const badId = 'VIO-INT-BAD-01';
    const goodId = 'VIO-INT-OK-0001';
    const bad = client.sendViolation({ ...common, vehicle_id: 'V-INT-BAD', camera_id: undefined, sim: { t_sim: 10 } });
    const good = client.sendViolation({ ...common, vehicle_id: 'V-INT-OK', sim: { t_sim: 11 } });
    assert.equal(bad.id.startsWith('VIO-'), true);
    assert.equal(good.id.startsWith('VIO-'), true);
    await client.flush();
    assert.equal(calls.length, 2, 'lần đầu 422, lần sau chỉ gửi bản ghi tốt');
    assert.equal(calls[0].status, 422);
    assert.equal(calls[0].payload.error.detail.index, 0);
    assert.equal(calls[0].payload.error.detail.field, 'violation.camera_id');
    assert.equal(calls[1].status, 200, JSON.stringify(calls[1].payload));
    assert.equal(calls[1].body.events.length, 1);
    assert.equal(calls[1].payload.created, 1);
    const dead = client.deadLetters();
    assert.equal(dead.length, 1, 'chỉ bản ghi lỗi vào dead-letter');
    assert.equal(dead[0].status, 422);
    assert.equal(dead[0].code, 'VALIDATION');
    assert.equal(dead[0].violation.id, bad.id);
    assert.notEqual(dead[0].violation.id, good.id);
    assert.equal((await db.collection('violations').doc(good.id).get()).exists, true, 'bản ghi tốt được tạo thật trên emulator');
    assert.equal((await db.collection('violations').doc(bad.id).get()).exists, false);
  } finally {
    if (client) { try { await client.stop(); } catch { /* bỏ qua */ } }
    if (apiServer) await new Promise(resolveClose => apiServer.close(resolveClose));
  }
});

test('mọi loại sự kiện công khai (live/events + GET /api/live) không lộ uid, biển số, tên hay số điện thoại', async () => {
  await rtdb.ref('live/events').remove();
  // Tạo đủ loại sự kiện có dữ liệu cá nhân để quét.
  try { await auth.getUser('pii-officer'); } catch {
    await auth.createUser({ uid: 'pii-officer', email: 'pii-officer@smtf.demo', password: PASSWORD, emailVerified: true });
  }
  await auth.setCustomUserClaims('pii-officer', {});
  const registered = await call('POST', '/api/officers/register', {
    as: 'pii-officer', body: { identityNumber: 'PII-ID-0001', fullName: 'PII-OFFICER-NAME', stationId: 'STATION-3D-01' },
  });
  assert.equal(registered.status, 200, registered.text);
  const approved = await call('POST', '/api/officers/pii-officer/approve', { as: 'admin1', body: {} });
  assert.equal(approved.status, 200, approved.text);

  await rtdb.ref('station/lease').set({ holder: 'station-3d', expires_at: Date.now() + 120_000 });
  const command = await call('POST', '/api/commands', {
    as: 'commander1', body: { command_id: 'cmd-pii-0001', type: 'signal.phase', payload: { mode: 'smart' } },
  });
  assert.equal(command.status, 200, command.text);
  await rtdb.ref('commands/cmd-pii-0001').update({ expires_at: Date.now() - 1_000 });
  const expired = await call('GET', '/api/commands/cmd-pii-0001', { as: 'officer1' });
  assert.equal(expired.status, 200, expired.text);
  assert.equal(expired.body.status, 'expired');

  const stationToken = await idToken('station-3d');
  const now = new Date().toISOString();
  const piiId = 'VIO-PII-0001';
  const created = await call('POST', '/api/station/events', {
    token: stationToken,
    body: { events: [{ violation: {
      id: piiId, violation_code: 'RED-LIGHT', plate: '51K-888.88', vehicle_class: 'car',
      occurred_at: now, node_id: 'HX-01', camera_id: 'CAM-HX-001',
      owner_name: 'PII-OWNER-NAME', owner_phone: 'PII-PHONE-0001', vehicle_id: 'V-PII-1',
    } }] },
  });
  assert.equal(created.status, 200, created.text);
  assert.equal((await call('POST', `/api/violations/${piiId}/transition`, { as: 'officer1', body: { to: 'confirmed' } })).status, 200);
  assert.equal((await call('POST', `/api/violations/${piiId}/transition`, { as: 'officer1', body: { to: 'notified' } })).status, 200);
  const paid = await call('POST', '/api/payments', {
    as: 'citizen1', body: { violation_id: piiId, transaction_id: 'TX-PII-0001', method: 'vietqr' },
  });
  assert.equal(paid.status, 200, paid.text);

  await putViolation('V-PII-C', { status: 'appealed', points_deducted: 4 });
  await db.collection('complaints').doc('C-PII-C').set({
    id: 'C-PII-C', violation_id: 'V-PII-C', user_id: 'citizen1', kind: 'other',
    message: 'PII-PHONE-0001', status: 'open', created_at: now, updated_at: now,
  });
  const resolved = await call('POST', '/api/complaints/C-PII-C/resolve', { as: 'officer1', body: { action: 'confirm', note: 'xong' } });
  assert.equal(resolved.status, 200, resolved.text);

  const rawLive = (await rtdb.ref('live/events').once('value')).val() || {};
  const entries = Object.values(rawLive);
  assert.ok(entries.length >= 6, `phải có nhiều loại sự kiện công khai, nhận ${entries.length}`);
  const types = new Set(entries.map(entry => entry && entry.type));
  for (const expected of ['officer.registered', 'officer.approved', 'command.created', 'command.updated', 'violation.created', 'violation.confirmed', 'violation.notified', 'payment.received']) {
    assert.equal(types.has(expected), true, `thiếu loại sự kiện công khai ${expected}`);
  }
  const forbidden = [
    'pii-officer', 'admin1', 'commander1', 'citizen1', 'officer1', 'station-3d',
    '51K-888.88', '59-X9 999.99', 'PII-OWNER-NAME', 'PII-PHONE-0001', 'PII-OFFICER-NAME',
    'PII-ID-0001', '0900000001', 'pii-officer@smtf.demo', 'PII-PHONE',
  ];
  const liveText = JSON.stringify(entries);
  for (const token of forbidden) {
    assert.equal(liveText.includes(token), false, `live/events lộ dữ liệu cá nhân: ${token}`);
  }
  const allowedKeys = ['at', 'code', 'id', 'node', 'seq', 'type'];
  for (const entry of entries) {
    assert.equal(Object.keys(entry).every(key => allowedKeys.includes(key)), true, `live/events có trường lạ: ${Object.keys(entry).join(',')}`);
    if (entry.type === 'officer.registered' || entry.type === 'officer.approved'
      || entry.type === 'command.created' || entry.type === 'command.updated') {
      assert.equal('id' in entry, false, `${entry.type} không được mang id người/lệnh`);
    } else {
      assert.equal(entry.id === undefined || /^VIO-[A-Za-z0-9_-]{1,80}$/.test(entry.id), true, 'id chỉ có khi khớp VIO-...');
    }
  }
  assert.ok(entries.some(entry => entry.id === piiId && entry.type === 'violation.created'));

  const liveResponse = await call('GET', '/api/live');
  assert.equal(liveResponse.status, 200, liveResponse.text);
  const liveTextResponse = liveResponse.text;
  for (const token of forbidden) {
    assert.equal(liveTextResponse.includes(token), false, `GET /api/live lộ dữ liệu cá nhân: ${token}`);
  }
  for (const entry of liveResponse.body.events) {
    assert.equal(Object.keys(entry).every(key => allowedKeys.includes(key)), true);
    assert.equal(entry.id === undefined || /^VIO-[A-Za-z0-9_-]{1,80}$/.test(entry.id), true, 'GET /api/live: id chỉ có khi khớp VIO-...');
  }
  assert.ok(liveResponse.body.events.some(entry => entry.id === piiId));
});

test('GET /api/live/reconcile: chỉ admin/cron, dựng lại live/summary từ count()/sum() không quét toàn bộ và xoá dirty', async () => {
  const previousSecret = process.env.SMTF_CRON_SECRET;
  const previousCronSecret = process.env.CRON_SECRET;
  process.env.SMTF_CRON_SECRET = 'live-reconcile-secret';
  delete process.env.CRON_SECRET;
  try {
    assert.equal((await call('GET', '/api/live/reconcile')).status, 401);
    assert.equal((await call('GET', '/api/live/reconcile', { token: 'sai-secret' })).status, 401);
    assert.equal((await call('GET', '/api/live/reconcile', { as: 'citizen1' })).status, 403);
    assert.equal((await call('GET', '/api/live/reconcile', { as: 'officer1' })).status, 403);

    // Làm hỏng summary và bật dirty, rồi đối soát lại bằng admin.
    await rtdb.ref('live/summary').set({
      byStatus: { needs_review: 999 }, totalAmount: 999, dueAmount: 999, paidAmount: 999,
      licensePointsUsed: 999, last_seq: 0, updated_at: new Date().toISOString(), dirty: true,
    });
    resetFirestoreOps();
    const response = await call('GET', '/api/live/reconcile', { as: 'admin1' });
    assert.equal(response.status, 200, response.text);
    assert.equal(response.body.ok, true);
    const readsUsed = firestoreOps.reads;
    assert.ok(readsUsed >= 12 && readsUsed <= 16, `dựng lại summary phải dùng count()/sum() cố định, đo được ${readsUsed} lượt đọc Firestore`);
    const docs = (await db.collection('violations').get()).docs.map(doc => doc.data());
    const expected = summarizeCounters(docs);
    const raw = (await rtdb.ref('live/summary').once('value')).val();
    assert.equal(raw.dirty, false, 'đối soát xong xoá cờ dirty');
    assert.equal(normalizeLiveSummary(raw).dirty, false);
    assert.deepEqual(countersFromLiveSummary(raw), expected, 'live/summary khớp bộ đếm shared/rules');
    assert.equal(raw.last_seq, await latestSeq());

    // Cùng route cho cron bằng CRON_SECRET.
    const cronResponse = await call('GET', '/api/live/reconcile', { token: 'live-reconcile-secret' });
    assert.equal(cronResponse.status, 200, cronResponse.text);
    assert.equal(cronResponse.body.summary.dirty, false);
  } finally {
    if (previousSecret === undefined) delete process.env.SMTF_CRON_SECRET;
    else process.env.SMTF_CRON_SECRET = previousSecret;
    if (previousCronSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previousCronSecret;
  }
});

test('GET /api/public/lookup: cần token (kể cả ẩn danh), chỉ trả vi phạm đã xác nhận và trường công khai (M3-WIRE)', async () => {
  const path = `/api/public/lookup?plate=${encodeURIComponent('51K-888.88')}`;
  assert.equal((await call('GET', path)).status, 401);
  assert.equal((await call('GET', '/api/public/lookup', { as: 'citizen1' })).status, 422);
  assert.equal((await call('GET', `/api/public/lookup?plate=${encodeURIComponent('<script>')}`, { as: 'citizen1' })).status, 422);
  assert.equal((await call('POST', path, { as: 'citizen1', body: {} })).status, 405);

  await putViolation('VIO-PUB-REVIEW', { status: 'needs_review', plate: '51K-888.88', owner_name: 'Nguyễn Văn A', owner_phone: '0900000001' });
  await putViolation('VIO-PUB-NOTIFIED', {
    status: 'notified', plate: '51K-888.88', owner_name: 'Nguyễn Văn A', owner_phone: '0900000001',
    review: { by: 'officer1', note: 'ghi chú nội bộ' },
  });
  const anon = await anonymousIdToken();
  const res = await call('GET', path, { token: anon });
  assert.equal(res.status, 200);
  assert.equal(res.body.plate, '51K-888.88');
  const allowed = new Set(['confirmed', 'notified', 'paid', 'appealed', 'upheld']);
  assert.ok(res.body.items.length >= 1);
  assert.ok(res.body.items.every(item => allowed.has(item.status)), 'không trả needs_review/dismissed/cancelled');
  assert.ok(res.body.items.some(item => item.id === 'VIO-PUB-NOTIFIED'));
  assert.ok(!res.body.items.some(item => item.id === 'VIO-PUB-REVIEW'));
  const fields = new Set(['id', 'violation_code', 'status', 'plate', 'vehicle_class', 'occurred_at', 'camera_id', 'node_id', 'excess_kmh', 'fine_vnd']);
  for (const item of res.body.items) {
    assert.deepEqual(Object.keys(item).filter(key => !fields.has(key)), [], 'chỉ trường công khai');
  }
  assert.ok(!/Nguyễn Văn A|0900000001|officer1|ghi chú nội bộ|citizen1/.test(res.text), 'không lộ chủ xe, SĐT, uid hay ghi chú duyệt');
  const none = await call('GET', `/api/public/lookup?plate=${encodeURIComponent('99Z-999.99')}`, { token: anon });
  assert.equal(none.status, 200);
  assert.deepEqual(none.body.items, []);
});

// ---------- M3-ROUTES: tự đăng ký công dân, gắn/bỏ gắn biển, từ chối cán bộ ----------

async function newEmailUser(uid) {
  try { await auth.getUser(uid); } catch {
    await auth.createUser({ uid, email: `${uid}@smtf.demo`, password: PASSWORD, displayName: `Người dùng ${uid}`, emailVerified: true });
  }
  tokenCache.delete(uid);
}

async function newCitizen(uid) {
  await newEmailUser(uid);
  const registered = await call('POST', '/api/citizens/register', { as: uid, body: { display_name: `Công dân ${uid}` } });
  assert.equal(registered.status, 200, registered.text);
  tokenCache.delete(uid); // claim mới chỉ có trong token cấp lại
}

test('POST /api/citizens/register: cấp hồ sơ và claim citizen, chặn ẩn danh/vai trò khác/đầu vào sai, gọi lại idempotent', async () => {
  const body = { display_name: 'Lê Văn Mới' };
  assert.equal((await call('POST', '/api/citizens/register', { body })).status, 401);
  assert.equal((await call('GET', '/api/citizens/register', { as: 'citizen1' })).status, 405);

  const anon = await call('POST', '/api/citizens/register', { token: await anonymousIdToken(), body });
  assert.equal(anon.status, 403);
  assert.equal(anon.body.error.detail.reason_code, 'ANONYMOUS_FORBIDDEN');
  for (const uid of ['officer1', 'commander1', 'admin1']) {
    const staff = await call('POST', '/api/citizens/register', { as: uid, body });
    assert.equal(staff.status, 409, `${uid} đã có vai trò khác`);
    assert.equal(staff.body.error.code, 'CONFLICT');
  }

  await newEmailUser('reg-new1');
  for (const bad of [{}, { display_name: '   ' }, { display_name: 42 }, { display_name: 'x'.repeat(121) }]) {
    const res = await call('POST', '/api/citizens/register', { as: 'reg-new1', body: bad });
    assert.equal(res.status, 422, JSON.stringify(bad));
  }
  assert.equal((await db.collection('profiles').doc('reg-new1').get()).exists, false, 'đầu vào sai không tạo hồ sơ');
  assert.equal((await auth.getUser('reg-new1')).customClaims?.role, undefined);

  const baseSeq = await latestSeq();
  resetFirestoreOps();
  const ok = await call('POST', '/api/citizens/register', { as: 'reg-new1', body });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.body.role, 'citizen');
  assert.equal(ok.body.created, true);
  assert.equal(ok.body.seq, baseSeq + 1);
  assert.ok(firestoreOps.reads <= 6 && firestoreOps.writes <= 3, `register dùng ${firestoreOps.reads} đọc / ${firestoreOps.writes} ghi`);
  const profile = (await db.collection('profiles').doc('reg-new1').get()).data();
  assert.equal(profile.fullName, 'Lê Văn Mới');
  assert.deepEqual(profile.linkedPlates, []);
  assert.equal(profile.points, 12);
  assert.equal((await auth.getUser('reg-new1')).customClaims?.role, 'citizen');
  const events = await eventsFor('reg-new1');
  assert.deepEqual(events.map(event => event.type), ['citizen.registered']);

  // Token cấp lại có claim; gọi lại không ghi đè hồ sơ và không sinh sự kiện mới.
  tokenCache.delete('reg-new1');
  await db.collection('profiles').doc('reg-new1').update({ fullName: 'Tên đã đổi' });
  const again = await call('POST', '/api/citizens/register', { as: 'reg-new1', body });
  assert.equal(again.status, 200, again.text);
  assert.equal(again.body.created, false);
  assert.equal((await db.collection('profiles').doc('reg-new1').get()).get('fullName'), 'Tên đã đổi');
  assert.equal((await eventsFor('reg-new1')).length, 1);

  // Hồ sơ cán bộ chờ duyệt thì không đăng ký công dân cùng lúc.
  await newEmailUser('reg-pending');
  assert.equal((await call('POST', '/api/officers/register', { as: 'reg-pending', body: { identityNumber: 'CB-7001' } })).status, 200);
  assert.equal((await call('POST', '/api/citizens/register', { as: 'reg-pending', body })).status, 409);
});

test('gắn biển: chuẩn hoá, một biển một chủ, giới hạn 5, sai vai trò và đầu vào sai', async () => {
  await newCitizen('plate-a');
  await newCitizen('plate-b');
  const bind = (as, plate) => call('POST', '/api/citizens/plates', { as, body: { plate } });
  const linked = async uid => (await db.collection('profiles').doc(uid).get()).data().linkedPlates;

  assert.equal((await call('POST', '/api/citizens/plates', { body: { plate: '51K-222.22' } })).status, 401);
  assert.equal((await call('GET', '/api/citizens/plates', { as: 'plate-a' })).status, 405);
  assert.equal((await bind('officer1', '51K-222.22')).status, 403);
  assert.equal((await bind('admin1', '51K-222.22')).status, 403);
  const anon = await call('POST', '/api/citizens/plates', { token: await anonymousIdToken(), body: { plate: '51K-222.22' } });
  assert.equal(anon.status, 403);

  for (const bad of [undefined, '', 'ABC', '51K-2222', '<script>', '59X123456', 12345]) {
    const res = await bind('plate-a', bad);
    assert.equal(res.status, 422, `biển ${JSON.stringify(bad)} phải bị từ chối`);
    assert.equal(res.body.error.code, 'VALIDATION');
  }
  assert.deepEqual(await linked('plate-a'), []);

  const baseSeq = await latestSeq();
  resetFirestoreOps();
  const first = await bind('plate-a', '51K-222.22');
  assert.equal(first.status, 200, first.text);
  assert.deepEqual(first.body.linked_plates, ['51K-222.22']);
  assert.equal(first.body.max_plates, 5);
  assert.equal(first.body.seq, baseSeq + 1);
  assert.ok(firestoreOps.reads <= 6 && firestoreOps.writes <= 3, `gắn biển dùng ${firestoreOps.reads} đọc / ${firestoreOps.writes} ghi`);
  assert.deepEqual(await linked('plate-a'), ['51K-222.22']);
  assert.deepEqual((await eventsFor('plate-a')).map(event => event.type), ['citizen.registered', 'citizen.plate_linked']);

  // Nhập viết liền/chữ thường được chuẩn hoá; xe máy có dấu cách.
  const lower = await bind('plate-a', ' 51k33333 ');
  assert.equal(lower.status, 200, lower.text);
  assert.equal(lower.body.plate, '51K-333.33');
  const moto = await bind('plate-a', '59-X1 234.56');
  assert.equal(moto.status, 200, moto.text);
  assert.deepEqual(await linked('plate-a'), ['51K-222.22', '51K-333.33', '59-X1 234.56']);

  // Trùng biển của chính mình, biển của người khác (cả biển seed chưa có chỉ mục riêng).
  const dup = await bind('plate-a', '51K-222.22');
  assert.equal(dup.status, 409);
  assert.equal(dup.body.error.detail.reason_code, 'PLATE_ALREADY_BOUND');
  for (const plate of ['51K-222.22', '51K-333.33', '51K-888.88']) {
    const taken = await bind('plate-b', plate);
    assert.equal(taken.status, 409, plate);
    assert.equal(taken.body.error.detail.reason_code, 'PLATE_TAKEN');
  }
  assert.deepEqual(await linked('plate-b'), []);

  // Giới hạn 5 biển mỗi người.
  assert.equal((await bind('plate-a', '51K-444.44')).status, 200);
  assert.equal((await bind('plate-a', '51K-555.55')).status, 200);
  const sixth = await bind('plate-a', '51K-666.66');
  assert.equal(sixth.status, 409);
  assert.equal(sixth.body.error.detail.reason_code, 'PLATE_LIMIT');
  assert.equal((await linked('plate-a')).length, 5);

  // Live công khai không lộ uid hay biển số.
  const live = JSON.stringify((await rtdb.ref('live/events').get()).val() ?? {});
  for (const token of ['plate-a', 'plate-b', '51K-222.22', '59-X1 234.56']) {
    assert.equal(live.includes(token), false, `live/events lộ ${token}`);
  }
});

test('gắn biển song song: hai người cùng gắn một biển mới thì đúng một người thắng', async () => {
  await newCitizen('race-a');
  await newCitizen('race-b');
  const results = await Promise.all(['race-a', 'race-b'].map(uid =>
    call('POST', '/api/citizens/plates', { as: uid, body: { plate: '51K-777.77' } })));
  const statuses = results.map(res => res.status).sort();
  assert.deepEqual(statuses, [200, 409], results.map(res => res.text).join(' | '));
  const owners = await db.collection('profiles').where('linkedPlates', 'array-contains', '51K-777.77').get();
  assert.equal(owners.size, 1);
});

test('bỏ gắn biển: chỉ chủ của biển, biển xe máy có dấu cách qua đường dẫn mã hoá, gắn lại được', async () => {
  await newCitizen('unbind-a');
  await newCitizen('unbind-b');
  assert.equal((await call('POST', '/api/citizens/plates', { as: 'unbind-a', body: { plate: '59-X2 345.67' } })).status, 200);
  assert.equal((await call('POST', '/api/citizens/plates', { as: 'unbind-a', body: { plate: '51K-111.11' } })).status, 200);
  const del = (as, plate) => call('DELETE', `/api/citizens/plates/${encodeURIComponent(plate)}`, as ? { as } : {});

  assert.equal((await del(null, '51K-111.11')).status, 401);
  assert.equal((await del('officer1', '51K-111.11')).status, 403);
  assert.equal((await call('GET', '/api/citizens/plates/51K-111.11', { as: 'unbind-a' })).status, 405);
  assert.equal((await del('unbind-a', 'ABC')).status, 422);
  // Người khác hoặc biển chưa gắn: 404, không lộ chủ và không đổi dữ liệu.
  const other = await del('unbind-b', '51K-111.11');
  assert.equal(other.status, 404);
  assert.equal(other.body.error.detail.reason_code, 'PLATE_NOT_BOUND');
  assert.equal((await del('unbind-a', '51K-999.99')).status, 404);
  assert.equal((await db.collection('profiles').doc('unbind-a').get()).data().linkedPlates.length, 2);
  // Biển seed của citizen1 không bỏ gắn được bởi người khác.
  assert.equal((await del('unbind-a', '51K-888.88')).status, 404);
  assert.deepEqual((await db.collection('profiles').doc('citizen1').get()).data().linkedPlates, ['51K-888.88']);

  resetFirestoreOps();
  const baseSeq = await latestSeq();
  const moto = await del('unbind-a', '59-X2 345.67');
  assert.equal(moto.status, 200, moto.text);
  assert.deepEqual(moto.body.linked_plates, ['51K-111.11']);
  assert.equal(moto.body.seq, baseSeq + 1);
  assert.ok(firestoreOps.reads <= 4 && firestoreOps.writes <= 3, `bỏ gắn dùng ${firestoreOps.reads} đọc / ${firestoreOps.writes} ghi`);
  assert.equal((await del('unbind-a', '59-X2 345.67')).status, 404, 'bỏ gắn hai lần: lần hai 404');
  assert.ok((await eventsFor('unbind-a')).some(event => event.type === 'citizen.plate_unlinked'));

  // Biển đã bỏ gắn thì người khác gắn được.
  assert.equal((await call('POST', '/api/citizens/plates', { as: 'unbind-b', body: { plate: '59-X2 345.67' } })).status, 200);
});

test('POST /api/officers/:uid/reject: chỉ admin, hồ sơ pending, không cấp claim, ghi officer.rejected', async () => {
  await newEmailUser('reject-me');
  const reg = await call('POST', '/api/officers/register', { as: 'reject-me', body: { identityNumber: 'CB-8001', fullName: 'Hồ Sơ Bị Từ Chối' } });
  assert.equal(reg.status, 200, reg.text);
  const reason = { reason: 'Số định danh không khớp' };

  assert.equal((await call('POST', '/api/officers/reject-me/reject', { body: reason })).status, 401);
  assert.equal((await call('GET', '/api/officers/reject-me/reject', { as: 'admin1' })).status, 405);
  for (const uid of ['officer1', 'commander1', 'citizen1']) {
    assert.equal((await call('POST', '/api/officers/reject-me/reject', { as: uid, body: reason })).status, 403, uid);
  }
  assert.equal((await call('POST', '/api/officers/reject-me/reject', { token: await anonymousIdToken(), body: reason })).status, 403);
  for (const bad of [{}, { reason: '  ' }, { reason: 7 }, { reason: 'x'.repeat(501) }]) {
    assert.equal((await call('POST', '/api/officers/reject-me/reject', { as: 'admin1', body: bad })).status, 422, JSON.stringify(bad));
  }
  assert.equal((await call('POST', '/api/officers/khong-co-ho-so/reject', { as: 'admin1', body: reason })).status, 404);
  assert.equal((await db.collection('officers').doc('reject-me').get()).get('status'), 'pending', 'lỗi không đổi hồ sơ');

  const baseSeq = await latestSeq();
  resetFirestoreOps();
  const rejected = await call('POST', '/api/officers/reject-me/reject', { as: 'admin1', body: reason });
  assert.equal(rejected.status, 200, rejected.text);
  assert.equal(rejected.body.status, 'rejected');
  assert.equal(rejected.body.seq, baseSeq + 1);
  assert.ok(firestoreOps.reads <= 4 && firestoreOps.writes <= 3, `từ chối dùng ${firestoreOps.reads} đọc / ${firestoreOps.writes} ghi`);
  const doc = (await db.collection('officers').doc('reject-me').get()).data();
  assert.equal(doc.status, 'rejected');
  assert.equal(doc.rejected_by, 'admin1');
  assert.equal(doc.reject_reason, reason.reason);
  assert.equal((await auth.getUser('reject-me')).customClaims?.role, undefined, 'không cấp claim');
  const events = await eventsFor('reject-me');
  assert.ok(events.some(event => event.type === 'officer.rejected' && event.actor === 'admin1'));

  // Đã xử lý thì không từ chối hay duyệt lại.
  assert.equal((await call('POST', '/api/officers/reject-me/reject', { as: 'admin1', body: reason })).status, 409);
  assert.equal((await call('POST', '/api/officers/reject-me/approve', { as: 'admin1', body: {} })).status, 409);
  assert.equal((await auth.getUser('reject-me')).customClaims?.role, undefined);
  // Người bị từ chối không dùng được route cán bộ.
  tokenCache.delete('reject-me');
  assert.equal((await call('POST', '/api/commands', { as: 'reject-me', body: { type: 'signal.phase' } })).status, 403);

  // Đã duyệt thì không từ chối.
  await newEmailUser('reject-approved');
  assert.equal((await call('POST', '/api/officers/register', { as: 'reject-approved', body: { identityNumber: 'CB-8002' } })).status, 200);
  assert.equal((await call('POST', '/api/officers/reject-approved/approve', { as: 'admin1', body: {} })).status, 200);
  assert.equal((await call('POST', '/api/officers/reject-approved/reject', { as: 'admin1', body: reason })).status, 409);
  assert.equal((await auth.getUser('reject-approved')).customClaims?.role, 'officer');
});
