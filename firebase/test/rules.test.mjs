// Test Security Rules Firestore + RTDB bằng @firebase/rules-unit-testing (M1-FIREBASE).
// Chạy bằng `npm run emu:test` (firebase emulators:exec --project demo-smtf ...).
// Dùng project riêng `demo-smtf-rules` để không tranh dữ liệu với seed.test.mjs khi
// node --test chạy song song hai tệp trên cùng emulator.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} from '@firebase/rules-unit-testing';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  getDocs,
  query,
  where,
  serverTimestamp,
} from 'firebase/firestore';

const RULES_PROJECT = process.env.SMTF_RULES_PROJECT || 'demo-smtf-rules';
const firestoreRules = readFileSync(fileURLToPath(new URL('../firestore.rules', import.meta.url)), 'utf8');
const databaseRules = readFileSync(fileURLToPath(new URL('../database.rules.json', import.meta.url)), 'utf8');

let testEnv;

const ANONYMOUS = { provider_id: 'anonymous', firebase: { sign_in_provider: 'anonymous' } };

function citizen(uid = 'citizen1') {
  return testEnv.authenticatedContext(uid, { role: 'citizen' });
}
function officer(uid = 'officer1') {
  return testEnv.authenticatedContext(uid, { role: 'officer' });
}
function station(uid = 'station-a') {
  return testEnv.authenticatedContext(uid, { role: 'station' });
}
function anonymous(uid = 'anon-1') {
  return testEnv.authenticatedContext(uid, ANONYMOUS);
}

async function seedFirestore(data) {
  await testEnv.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    for (const [name, documents] of Object.entries(data)) {
      for (const [id, value] of Object.entries(documents)) {
        await setDoc(doc(db, name, id), value);
      }
    }
  });
}

async function seedDatabase(paths) {
  await testEnv.withSecurityRulesDisabled(async context => {
    const db = context.database();
    for (const [path, value] of Object.entries(paths)) {
      await db.ref(path).set(value);
    }
  });
}

const BASE_FIRESTORE = {
  profiles: {
    citizen1: {
      fullName: 'Nguyễn Văn A',
      phone: '0900000001',
      email: 'citizen1@smtf.demo',
      points: 8,
      linkedPlates: ['51K-888.88'],
      createdAt: '2026-12-01T02:00:00.000Z',
      updatedAt: '2026-12-19T02:00:00.000Z',
    },
    citizen2: {
      fullName: 'Trần Thị B',
      phone: '0900000002',
      email: 'citizen2@smtf.demo',
      points: 12,
      linkedPlates: ['59-X9 999.99'],
      createdAt: '2026-12-02T02:00:00.000Z',
      updatedAt: '2026-12-18T02:00:00.000Z',
    },
  },
  violations: {
    'VIO-1': {
      id: 'VIO-1',
      violation_code: 'LANE',
      status: 'notified',
      plate: '51K-888.88',
      vehicle_class: 'car',
      occurred_at: '2026-12-16T10:20:00.000Z',
      node_id: 'HX-01',
      camera_id: 'CAM-HX-001',
      created_at: '2026-12-16T10:20:00.000Z',
    },
    'VIO-2': {
      id: 'VIO-2',
      violation_code: 'PARK',
      status: 'notified',
      plate: '59-X9 999.99',
      vehicle_class: 'motorbike',
      occurred_at: '2026-12-15T07:45:00.000Z',
      node_id: 'HX-06',
      camera_id: 'CAM-HX-002',
      created_at: '2026-12-15T07:45:00.000Z',
    },
  },
  payments: {
    'PAY-1': {
      violation_id: 'VIO-1',
      user_id: 'citizen1',
      amount_vnd: 4000000,
      status: 'received',
      created_at: '2026-12-17T01:00:00.000Z',
    },
    'PAY-2': {
      violation_id: 'VIO-2',
      user_id: 'citizen2',
      amount_vnd: 400000,
      status: 'received',
      created_at: '2026-12-17T02:00:00.000Z',
    },
  },
  complaints: {
    'CMP-1': {
      id: 'CMP-1',
      violation_id: 'VIO-1',
      user_id: 'citizen1',
      kind: 'wrong_plate',
      message: 'Xe không phải của tôi.',
      status: 'open',
      created_at: '2026-12-17T03:00:00.000Z',
    },
  },
  officers: {
    officer1: {
      uid: 'officer1',
      fullName: 'Trần Minh Khang',
      role: 'officer',
      status: 'approved',
      created_at: '2026-12-01T01:10:00.000Z',
    },
    officer2: {
      uid: 'officer2',
      fullName: 'Ngô Thị Hạnh',
      role: 'officer',
      status: 'pending',
      created_at: '2026-12-19T03:00:00.000Z',
    },
  },
  events: {
    '0001': {
      seq: 1,
      type: 'violation.notified',
      at: '2026-12-16T10:30:00.000Z',
      actor: 'system',
      role: 'system',
    },
  },
  junctions: {
    'HX-01': { id: 'HX-01', name: 'Cầu vượt Hàng Xanh × Điện Biên Phủ', catalog_version: 1 },
  },
  meta: {
    catalog: { version: 1, updatedAt: '2026-12-20' },
  },
};

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: RULES_PROJECT,
    firestore: { rules: firestoreRules },
    database: { rules: databaseRules },
  });
});

after(async () => {
  if (testEnv) await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.clearDatabase();
  await seedFirestore(BASE_FIRESTORE);
});

test('công dân không đổi được status của vi phạm; trạm không ghi thẳng violations được (mọi vi phạm qua Function)', async () => {
  const citizenDb = citizen().firestore();
  await assertFails(updateDoc(doc(citizenDb, 'violations', 'VIO-1'), { status: 'paid' }));

  const officerDb = officer().firestore();
  await assertFails(updateDoc(doc(officerDb, 'violations', 'VIO-1'), { status: 'confirmed' }));

  const adminDb = testEnv.authenticatedContext('admin1', { role: 'admin' }).firestore();
  await assertFails(deleteDoc(doc(adminDb, 'violations', 'VIO-1')));

  // M1-LIVE-FIX: trạm không còn quyền tạo vi phạm trực tiếp; Function (Admin SDK) ghi qua POST /api/station/events.
  const stationDb = station('station-3d').firestore();
  const newViolation = {
    id: 'VIO-3',
    violation_code: 'RED-LIGHT',
    status: 'needs_review',
    plate: '51K-888.88',
    vehicle_class: 'car',
    occurred_at: '2026-12-19T05:00:00.000Z',
    node_id: 'HX-01',
    camera_id: 'CAM-HX-001',
    created_at: '2026-12-19T05:00:00.000Z',
    fine_vnd: 18000000,
    points: 4,
  };
  await assertFails(setDoc(doc(stationDb, 'violations', 'VIO-3'), newViolation));
  await assertFails(setDoc(doc(stationDb, 'violations', 'VIO-4'), { ...newViolation, id: 'VIO-4', status: 'confirmed' }));
  await assertFails(setDoc(doc(citizenDb, 'violations', 'VIO-5'), { ...newViolation, id: 'VIO-5' }));
  await assertFails(updateDoc(doc(stationDb, 'violations', 'VIO-1'), { status: 'needs_review' }));
});

test('công dân chỉ đọc được vi phạm thuộc biển đã liên kết', async () => {
  const citizenDb = citizen('citizen1').firestore();
  await assertSucceeds(getDoc(doc(citizenDb, 'violations', 'VIO-1')));
  await assertFails(getDoc(doc(citizenDb, 'violations', 'VIO-2')));

  const ownList = await assertSucceeds(
    getDocs(query(collection(citizenDb, 'violations'), where('plate', '==', '51K-888.88'))),
  );
  assert.equal(ownList.size, 1);
  await assertFails(
    getDocs(query(collection(citizenDb, 'violations'), where('plate', '==', '59-X9 999.99'))),
  );

  const officerDb = officer('officer1').firestore();
  await assertSucceeds(getDoc(doc(officerDb, 'violations', 'VIO-2')));

  const anonDb = anonymous('anon-1').firestore();
  await assertFails(getDoc(doc(anonDb, 'violations', 'VIO-1')));

  const unauthedDb = testEnv.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(unauthedDb, 'violations', 'VIO-1')));
});

test('công dân chỉ đọc hồ sơ của chính mình, không ghi được points hay linkedPlates', async () => {
  const citizenDb = citizen('citizen1').firestore();
  await assertSucceeds(getDoc(doc(citizenDb, 'profiles', 'citizen1')));
  await assertFails(getDoc(doc(citizenDb, 'profiles', 'citizen2')));

  await assertSucceeds(updateDoc(doc(citizenDb, 'profiles', 'citizen1'), {
    fullName: 'Nguyễn Văn A (mới)',
    updatedAt: '2026-12-19T04:00:00.000Z',
  }));
  await assertFails(updateDoc(doc(citizenDb, 'profiles', 'citizen1'), { points: 12 }));
  await assertFails(updateDoc(doc(citizenDb, 'profiles', 'citizen1'), { linkedPlates: ['59-X9 999.99'] }));
  await assertFails(updateDoc(doc(citizenDb, 'profiles', 'citizen2'), { fullName: 'Chiếm hồ sơ' }));

  const citizen3Db = citizen('citizen3').firestore();
  await assertFails(setDoc(doc(citizen3Db, 'profiles', 'citizen3'), {
    fullName: 'Người mới',
    points: 12,
    linkedPlates: ['51K-111.11'],
    updatedAt: '2026-12-19T04:00:00.000Z',
  }));
  await assertSucceeds(setDoc(doc(citizen3Db, 'profiles', 'citizen3'), {
    fullName: 'Người mới',
    phone: '0900000003',
    email: 'citizen3@smtf.demo',
    createdAt: '2026-12-19T04:00:00.000Z',
    updatedAt: '2026-12-19T04:00:00.000Z',
  }));

  const officerDb = officer('officer1').firestore();
  await assertSucceeds(getDoc(doc(officerDb, 'profiles', 'citizen2')));
});

test('công dân tạo được complaints của mình cho vi phạm thuộc biển đã liên kết', async () => {
  const citizenDb = citizen('citizen1').firestore();
  const complaint = {
    id: 'CMP-2',
    violation_id: 'VIO-1',
    user_id: 'citizen1',
    kind: 'other',
    message: 'Đề nghị xem lại.',
    status: 'open',
    created_at: '2026-12-19T05:00:00.000Z',
  };
  await assertSucceeds(setDoc(doc(citizenDb, 'complaints', 'CMP-2'), complaint));
  await assertFails(setDoc(doc(citizenDb, 'complaints', 'CMP-3'), { ...complaint, id: 'CMP-3', user_id: 'citizen2' }));
  await assertFails(setDoc(doc(citizenDb, 'complaints', 'CMP-4'), { ...complaint, id: 'CMP-4', status: 'resolved' }));
  await assertFails(setDoc(doc(citizenDb, 'complaints', 'CMP-5'), { ...complaint, id: 'CMP-5', violation_id: 'VIO-2' }));
  await assertFails(updateDoc(doc(citizenDb, 'complaints', 'CMP-1'), { status: 'resolved' }));

  const citizen2Db = citizen('citizen2').firestore();
  await assertFails(getDoc(doc(citizen2Db, 'complaints', 'CMP-1')));
  await assertSucceeds(getDoc(doc(citizenDb, 'complaints', 'CMP-1')));

  const officerDb = officer('officer1').firestore();
  await assertSucceeds(getDoc(doc(officerDb, 'complaints', 'CMP-1')));
});

test('payments và officers chỉ đọc theo vai trò, client không ghi được', async () => {
  const citizenDb = citizen('citizen1').firestore();
  await assertSucceeds(getDoc(doc(citizenDb, 'payments', 'PAY-1')));
  await assertFails(getDoc(doc(citizenDb, 'payments', 'PAY-2')));
  await assertFails(setDoc(doc(citizenDb, 'payments', 'PAY-3'), {
    violation_id: 'VIO-1',
    user_id: 'citizen1',
    amount_vnd: 0,
    status: 'received',
  }));

  const officerDb = officer('officer1').firestore();
  await assertSucceeds(getDoc(doc(officerDb, 'payments', 'PAY-2')));
  await assertFails(updateDoc(doc(officerDb, 'payments', 'PAY-1'), { status: 'refunded' }));
  await assertSucceeds(getDoc(doc(officerDb, 'officers', 'officer1')));
  await assertFails(getDoc(doc(officerDb, 'officers', 'officer2')));
  await assertFails(updateDoc(doc(officerDb, 'officers', 'officer1'), { status: 'approved' }));

  const commanderDb = testEnv.authenticatedContext('commander1', { role: 'commander' }).firestore();
  await assertSucceeds(getDoc(doc(commanderDb, 'officers', 'officer2')));
  await assertFails(setDoc(doc(commanderDb, 'officers', 'officer3'), { uid: 'officer3', status: 'approved' }));

  const anonDb = anonymous('anon-1').firestore();
  await assertFails(getDoc(doc(anonDb, 'payments', 'PAY-1')));
});

test('events chỉ thêm, client thường chỉ đọc', async () => {
  const citizenDb = citizen('citizen1').firestore();
  await assertSucceeds(getDoc(doc(citizenDb, 'events', '0001')));
  const event = { seq: 2, type: 'violation.confirmed', at: '2026-12-19T05:00:00.000Z', actor: 'officer1', role: 'officer' };
  await assertFails(setDoc(doc(citizenDb, 'events', '0002'), event));

  const officerDb = officer('officer1').firestore();
  await assertFails(setDoc(doc(officerDb, 'events', '0002'), event));
  await assertFails(updateDoc(doc(officerDb, 'events', '0001'), { type: 'sửa' }));

  const stationDb = station('station-3d').firestore();
  await assertFails(setDoc(doc(stationDb, 'events', '0002'), event));
  await assertFails(updateDoc(doc(stationDb, 'events', '0001'), { type: 'sửa' }));
  await assertFails(deleteDoc(doc(stationDb, 'events', '0001')));

  const unauthedDb = testEnv.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(unauthedDb, 'events', '0001')));
});

test('sessions/{uid}: chủ phiên đọc/ghi được (kể cả anonymous), người khác không, updatedAt == request.time và cách nhau 2 giây', async () => {
  const anonDb = anonymous('anon-1').firestore();
  const own = { status: 'running', steps: 10, runs: [{ n: 1, ok: true }] };
  await assertSucceeds(setDoc(doc(anonDb, 'sessions', 'anon-1'), { ...own, updatedAt: serverTimestamp() }));
  // Thiếu updatedAt hoặc dùng chuỗi thời gian client tự đặt đều bị rules chặn.
  await assertFails(setDoc(doc(anonDb, 'sessions', 'anon-1'), own));
  await assertFails(updateDoc(doc(anonDb, 'sessions', 'anon-1'), {
    steps: 11, updatedAt: '2026-12-19T05:00:00.000Z',
  }));
  // Ghi ngay sau lần đầu (< 2 giây) bị chặn.
  await assertFails(updateDoc(doc(anonDb, 'sessions', 'anon-1'), {
    steps: 11, updatedAt: serverTimestamp(),
  }));
  await new Promise(resolveWait => setTimeout(resolveWait, 2200));
  await assertSucceeds(updateDoc(doc(anonDb, 'sessions', 'anon-1'), {
    steps: 11, updatedAt: serverTimestamp(),
  }));
  await assertSucceeds(getDoc(doc(anonDb, 'sessions', 'anon-1')));
  await assertFails(setDoc(doc(anonDb, 'sessions', 'anon-2'), { ...own, updatedAt: serverTimestamp() }));
  await assertFails(getDoc(doc(anonDb, 'sessions', 'anon-2')));
  await assertFails(setDoc(doc(anonDb, 'sessions', 'anon-1'), {
    status: 'x', payload: 'a'.repeat(9000), updatedAt: serverTimestamp(),
  }));

  const tooManyKeys = Object.fromEntries(Array.from({ length: 33 }, (_, index) => [`k${index}`, index]));
  await assertFails(setDoc(doc(anonDb, 'sessions', 'anon-1'), { ...tooManyKeys, updatedAt: serverTimestamp() }));

  await assertSucceeds(setDoc(doc(anonDb, 'sessions', 'anon-1', 'runs', 'r1'), { n: 1, updatedAt: serverTimestamp() }));
  await assertFails(setDoc(doc(anonDb, 'sessions', 'anon-2', 'runs', 'r1'), { n: 1, updatedAt: serverTimestamp() }));
  await assertFails(setDoc(doc(anonDb, 'sessions', 'anon-1', 'runs', 'r2'), { n: 2 }));

  const citizenDb = citizen('citizen1').firestore();
  await assertSucceeds(setDoc(doc(citizenDb, 'sessions', 'citizen1'), { ...own, updatedAt: serverTimestamp() }));
  await assertFails(setDoc(doc(citizenDb, 'sessions', 'anon-1'), { ...own, updatedAt: serverTimestamp() }));

  const unauthedDb = testEnv.unauthenticatedContext().firestore();
  await assertFails(setDoc(doc(unauthedDb, 'sessions', 'anon-1'), { ...own, updatedAt: serverTimestamp() }));
});

test('dữ liệu catalog (junctions/cameras/meta) chỉ đọc', async () => {
  const anonDb = anonymous('anon-1').firestore();
  await assertSucceeds(getDoc(doc(anonDb, 'junctions', 'HX-01')));
  await assertSucceeds(getDoc(doc(anonDb, 'meta', 'catalog')));
  await assertFails(setDoc(doc(anonDb, 'junctions', 'HX-02'), { id: 'HX-02' }));
  await assertFails(setDoc(doc(officer().firestore(), 'meta', 'catalog'), { version: 99 }));
});

test('RTDB live/*: mọi người đăng nhập đọc được (kể cả anonymous); chỉ tab giữ lease ghi được', async () => {
  const now = Date.now();
  await seedDatabase({
    'station/lease': { holder: 'station-b', expires_at: now + 30000 },
    'live/kpi': { updated_at: 1, value: 10 },
  });

  const anonDb = anonymous('anon-live').database();
  await assertSucceeds(anonDb.ref('live/kpi').get());
  await assertFails(anonDb.ref('live/kpi').set({ updated_at: 2, value: 11 }));

  const unauthedDb = testEnv.unauthenticatedContext().database();
  await assertFails(unauthedDb.ref('live/kpi').get());

  const stationA = station('station-a').database();
  await assertFails(stationA.ref('live/kpi').set({ updated_at: 3, value: 12 }));
  await assertFails(stationA.ref('live/junctions/HX-01').set({ phase: 'green' }));

  const stationB = station('station-b').database();
  await assertSucceeds(stationB.ref('live/kpi').set({ updated_at: 4, value: 13 }));
  await assertSucceeds(stationB.ref('live/junctions/HX-01').set({ phase: 'green', countdown: 12 }));

  const citizenDb = citizen('citizen1').database();
  await assertSucceeds(citizenDb.ref('live/kpi').get());
});

test('RTDB live/events và live/summary chỉ Function (admin SDK) ghi, ai cũng đọc; live/segments trạm giữ lease ghi được', async () => {
  const now = Date.now();
  await seedDatabase({
    'station/lease': { holder: 'station-b', expires_at: now + 30000 },
    'live/events/5': { id: 'V5', seq: 5, type: 'violation.created', code: 'RED-LIGHT', node: 'HX-01', at: '2026-12-20T00:00:00.000Z' },
    'live/summary': { byStatus: { needs_review: 1 }, totalAmount: 0, dueAmount: 0, paidAmount: 0, licensePointsUsed: 0, last_seq: 5 },
    'live/segments/HX-01': { density: 0.4 },
  });

  const anonDb = anonymous('anon-read').database();
  const unauthDb = testEnv.unauthenticatedContext().database();
  const citizenDb = citizen('citizen1').database();
  const officerDb = officer('officer1').database();
  const stationB = station('station-b').database();
  const stationA = station('station-a').database();

  // Ai cũng đọc được (kể cả chưa đăng nhập/anonymous).
  for (const db of [anonDb, unauthDb, citizenDb, officerDb, stationB]) {
    await assertSucceeds(db.ref('live/events/5').get());
    await assertSucceeds(db.ref('live/summary').get());
    await assertSucceeds(db.ref('live/segments/HX-01').get());
  }

  // live/events và live/summary chỉ Function ghi: mọi client, kể cả trạm giữ lease, đều bị từ chối.
  for (const db of [anonDb, citizenDb, officerDb, stationB]) {
    await assertFails(db.ref('live/events/6').set({ id: 'V6', seq: 6, type: 'violation.created' }));
    await assertFails(db.ref('live/summary').set({ byStatus: { needs_review: 0 }, totalAmount: 0, lastSeq: 6 }));
    await assertFails(db.ref('live/summary/byStatus/needs_review').set(99));
  }

  // live/segments: chỉ trạm đang giữ lease ghi được.
  await assertSucceeds(stationB.ref('live/segments/HX-01').set({ density: 0.6 }));
  await assertFails(stationA.ref('live/segments/HX-01').set({ density: 0.9 }));
  await assertFails(anonDb.ref('live/segments/HX-01').set({ density: 0.9 }));
});

test('RTDB station/lease: trống thì chiếm được; lease hết hạn thì tab khác chiếm được', async () => {
  const now = Date.now();
  const stationA = station('station-a').database();
  const stationB = station('station-b').database();

  // Chưa ai giữ lease: tab vận hành chiếm được; khách anonymous/công dân thì không.
  await assertFails(anonymous('anon-lease').database().ref('station/lease').set({ holder: 'anon-lease', expires_at: now + 15000 }));
  await assertFails(citizen('citizen1').database().ref('station/lease').set({ holder: 'citizen1', expires_at: now + 15000 }));
  // Tab đã đăng nhập không phải anonymous (kể cả chưa có claim vai trò) cũng nhận được lease.
  const plainTab = testEnv.authenticatedContext('tab-plain').database();
  await assertSucceeds(plainTab.ref('station/lease').set({ holder: 'tab-plain', expires_at: now + 15000 }));
  await seedDatabase({ 'station/lease': { holder: '', expires_at: 0 } });
  await assertSucceeds(stationA.ref('station/lease').set({ holder: 'station-a', expires_at: now + 15000 }));

  // Người khác chưa chiếm được khi lease còn hạn.
  await assertFails(stationB.ref('station/lease').set({ holder: 'station-b', expires_at: now + 15000 }));

  // Người giữ hiện tại gia hạn được.
  await assertSucceeds(stationA.ref('station/lease').set({ holder: 'station-a', expires_at: now + 15000 }));

  // Hết hạn: tab khác chiếm được, tab cũ mất quyền ghi live.
  await seedDatabase({ 'station/lease': { holder: 'station-a', expires_at: now - 1000 } });
  await assertSucceeds(stationB.ref('station/lease').set({ holder: 'station-b', expires_at: now + 15000 }));
  await assertSucceeds(stationB.ref('live/segments/HX-01').set({ density: 0.4 }));
  await assertFails(stationA.ref('live/segments/HX-01').set({ density: 0.9 }));

  // Không tạo được lease hết hạn ngay hoặc thiếu expires_at.
  await seedDatabase({ 'station/lease': { holder: 'station-a', expires_at: now - 1000 } });
  await assertFails(stationB.ref('station/lease').set({ holder: 'station-b', expires_at: now - 500 }));
  await assertFails(stationB.ref('station/lease').set({ holder: 'station-b' }));
});

test('RTDB commands/*: client không ghi được; trạm giữ lease chỉ cập nhật status ack', async () => {
  const now = Date.now();
  await seedDatabase({
    'station/lease': { holder: 'station-a', expires_at: now + 30000 },
    'commands/CMD-001': {
      command_id: 'CMD-001', type: 'signal.phase', status: 'pending', reason_code: 'MANUAL',
      created_at: new Date(now - 1000).toISOString(), expires_at: now + 30000,
    },
  });

  const citizenDb = citizen('citizen1').database();
  await assertSucceeds(citizenDb.ref('commands/CMD-001').get());
  await assertFails(citizenDb.ref('commands/CMD-001/status').set('applied'));
  await assertFails(citizenDb.ref('commands/CMD-002').set({ command_id: 'CMD-002', status: 'pending' }));

  const officerDb = officer('officer1').database();
  await assertFails(officerDb.ref('commands/CMD-001/status').set('applied'));
  await assertFails(officerDb.ref('commands/CMD-002').set({ command_id: 'CMD-002', status: 'pending' }));

  const stationA = station('station-a').database();
  await assertSucceeds(stationA.ref('commands/CMD-001/status').set('applied'));
  await assertSucceeds(stationA.ref('commands/CMD-001/ack').set({ applied_at: now, by: 'station-a' }));
  await assertFails(stationA.ref('commands/CMD-001/status').set('pending'));
  await assertFails(stationA.ref('commands/CMD-001/status').set('expired'));
  await assertFails(stationA.ref('commands/CMD-001/reason_code').set('FAKE'));
  await assertFails(stationA.ref('commands/CMD-002').set({ command_id: 'CMD-002', status: 'pending' }));

  const stationB = station('station-b').database();
  await assertFails(stationB.ref('commands/CMD-001/status').set('rejected'));

  const unauthedDb = testEnv.unauthenticatedContext().database();
  await assertFails(unauthedDb.ref('commands/CMD-001').get());
});

test('RTDB commands/*: trạm không ack được lệnh đã hết hạn expires_at', async () => {
  const now = Date.now();
  await seedDatabase({
    'station/lease': { holder: 'station-a', expires_at: now + 30000 },
    'commands/CMD-EXPIRED': {
      command_id: 'CMD-EXPIRED', type: 'signal.phase', status: 'pending', reason_code: null,
      created_at: new Date(now - 20_000).toISOString(), expires_at: now - 5_000,
    },
  });
  const stationA = station('station-a').database();
  await assertFails(stationA.ref('commands/CMD-EXPIRED/status').set('applied'));
  await assertFails(stationA.ref('commands/CMD-EXPIRED/ack').set({ applied_at: now, by: 'station-a' }));
  await assertFails(stationA.ref('commands/CMD-EXPIRED/status').set('rejected'));
});
