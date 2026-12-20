// Test đơn vị bản TrafficTransport trong bộ nhớ (M1-TRANSPORT).
// Chạy: npm run test:transport (node --test, không cần emulator).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ApiError,
  COMMAND_EXPIRED_REASON,
  createMemoryPublicSession,
  createMemoryTransport,
} from '../transport/index.ts';
import { summarizeCounters } from '../rules/counters.ts';

function makeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: key => map.delete(key),
  };
}

function throwingStorage() {
  return {
    getItem() {
      throw new Error('sessionStorage bị chặn');
    },
    setItem() {
      throw new Error('sessionStorage bị chặn');
    },
    removeItem() {
      throw new Error('sessionStorage bị chặn');
    },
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

const wait = (ms = 10) => new Promise(resolve => setTimeout(resolve, ms));

const VIOLATIONS = [
  { id: 'V1', status: 'needs_review', violation_code: 'RED-LIGHT', vehicle_class: 'car' },
  { id: 'V2', status: 'confirmed', violation_code: 'LANE', vehicle_class: 'car' },
  { id: 'V3', status: 'notified', violation_code: 'LANE', vehicle_class: 'car' },
  { id: 'V4', status: 'paid', violation_code: 'PARK', vehicle_class: 'motorbike' },
  { id: 'V5', status: 'appealed', violation_code: 'RED-LIGHT', vehicle_class: 'car' },
  { id: 'V6', status: 'upheld', violation_code: 'RED-LIGHT', vehicle_class: 'motorbike' },
  { id: 'V7', status: 'cancelled', violation_code: 'LANE', vehicle_class: 'car' },
  { id: 'V8', status: 'dismissed', violation_code: 'LANE', vehicle_class: 'car' },
];

test('snapshot bộ nhớ dùng đúng bộ đếm shared/rules/counters và mặc định từ catalog', async () => {
  const transport = createMemoryTransport({
    violations: VIOLATIONS.map(item => ({
      ...item,
      penalty: { vnd_min: 1000000, license_deduction_points: 2, verified: true, source: 'test' },
    })),
    snapshot: {
      build_id: 'memory-test',
      kpi: { wait_avg_s: 11.2, queue_max: 16, flow_per_min: 24, trips_completed: 12, admission_wait: 2, recoveries: 0 },
    },
  });
  const snap = await transport.snapshot();
  assert.equal(snap.snapshot_version, 'plan-2026-12');
  assert.equal(snap.build_id, 'memory-test');
  assert.equal(snap.last_seq, 0);
  assert.deepEqual(snap.counters, summarizeCounters(VIOLATIONS));
  assert.equal(snap.counters.pendingReview, 1);
  assert.equal(snap.counters.due, 1);
  assert.equal(snap.counters.completed, 3);
  assert.equal(snap.junctions.length > 0, true);
  assert.equal(snap.cameras.length > 0, true);
  assert.equal(snap.kpi.wait_avg_s, 11.2);
  assert.equal(snap.station.status, 'missing');
  transport.dispose();
});

test('subscribe nhận theo seq, không lặp, resync sau mất kết nối và lưu seq vào sessionStorage', async () => {
  const storage = makeStorage();
  const transport = createMemoryTransport({ storage, storageKey: 'k' });
  const seen = [];
  const unsubscribe = transport.subscribe(message => seen.push(message.seq), { sinceSeq: 0 });
  transport.emit('violation.notified', { id: 'V1' });
  transport.emit('violation.notified', { id: 'V2' });
  await wait();
  assert.deepEqual(seen, [1, 2]);
  assert.equal(storage.getItem('k'), '2');

  // Mất kết nối: sự kiện vẫn được ghi nhưng không tới listener.
  transport.setOffline(true);
  transport.emit('payment.received', { id: 'P1' });
  transport.emit('payment.received', { id: 'P2' });
  await wait();
  assert.deepEqual(seen, [1, 2]);

  // Có kết nối lại: resync từ seq đã lưu, không mất và không lặp.
  transport.setOffline(false);
  transport.resync();
  await wait();
  assert.deepEqual(seen, [1, 2, 3, 4]);
  assert.equal(storage.getItem('k'), '4');
  unsubscribe();
  unsubscribe();

  // Tab mới dùng chung sessionStorage: nghe tiếp từ seq đã lưu, không lặp 1..4.
  transport.emit('violation.cancelled', { id: 'V3' });
  await wait();
  const second = createMemoryTransport({
    storage,
    storageKey: 'k',
    events: [
      { seq: 1, event: 'violation.notified' },
      { seq: 2, event: 'violation.notified' },
      { seq: 3, event: 'payment.received' },
      { seq: 4, event: 'payment.received' },
      { seq: 5, event: 'violation.cancelled' },
    ],
  });
  const seenSecond = [];
  const stopSecond = second.subscribe(message => seenSecond.push(message.seq));
  await wait();
  assert.deepEqual(seenSecond, [5]);
  stopSecond();
  second.dispose();
  transport.dispose();
});

test('sự kiện đến lệch thứ tự (seq 6 trước 5): giữ đệm, phát theo thứ tự, không mất và không lặp', async () => {
  const transport = createMemoryTransport({ resyncDelayMs: 120 });
  const seen = [];
  const stop = transport.subscribe(message => seen.push(message.seq), { sinceSeq: 4 });
  transport.emit('violation.notified', { id: 'V6' }, { seq: 6 });
  await wait(30);
  assert.deepEqual(seen, [], 'chưa phát seq 6 khi còn thiếu seq 5');
  transport.emit('violation.notified', { id: 'V5' }, { seq: 5 });
  await wait(30);
  assert.deepEqual(seen, [5, 6], 'phát đúng thứ tự 5 rồi 6, không lặp');
  // Khoảng trống không bao giờ tới: sau tối đa resyncDelayMs thì bỏ khoảng trống, phát tiếp phần sau.
  transport.emit('violation.notified', { id: 'V8' }, { seq: 8 });
  await wait(30);
  assert.deepEqual(seen, [5, 6]);
  await wait(160);
  assert.deepEqual(seen, [5, 6, 8]);
  stop();
  transport.dispose();
});

test('snapshot bộ nhớ có seq nhỏ hơn mốc đã lưu không coi là reset', async () => {
  const storage = makeStorage();
  const transport = createMemoryTransport({
    storage, storageKey: 'smtf:mem:no-reset', events: [{ seq: 3, event: 'violation.notified' }],
  });
  const snap = await transport.snapshot();
  assert.equal(snap.last_seq, 3);
  assert.equal(storage.getItem('smtf:mem:no-reset'), '3');
  // Nguồn trả về seq nhỏ hơn: giữ mốc đã lưu, không tua con trỏ về sau.
  const lower = createMemoryTransport({
    storage, storageKey: 'smtf:mem:no-reset', snapshot: { last_seq: 0 },
  });
  const lowerSnap = await lower.snapshot();
  assert.equal(lowerSnap.last_seq, 0);
  assert.equal(storage.getItem('smtf:mem:no-reset'), '3');
  lower.dispose();
  transport.dispose();
});

test('bộ lọc topic chỉ phát sự kiện khớp nhưng vẫn tiến con trỏ seq', async () => {
  const transport = createMemoryTransport();
  const seen = [];
  const stop = transport.subscribe(message => seen.push(message.event), { sinceSeq: 0, topic: 'violation' });
  transport.emit('violation.notified', {});
  transport.emit('payment.received', {});
  transport.emit('violation.cancelled', {});
  await wait();
  assert.deepEqual(seen, ['violation.notified', 'violation.cancelled']);
  stop();
  transport.dispose();
});

test('sessionStorage lỗi không làm gãy transport', async () => {
  const transport = createMemoryTransport({ storage: throwingStorage(), storageKey: 'k' });
  const seen = [];
  const stop = transport.subscribe(message => seen.push(message.seq), { sinceSeq: 0 });
  transport.emit('violation.notified', {});
  await wait();
  assert.deepEqual(seen, [1]);
  stop();
  transport.dispose();
});

test('lease bộ nhớ: mặc định 5 giây/15 giây, nhả khi pagehide, hết hạn thì chiếm lại được', async () => {
  const sharedNow = { value: 1_000_000 };
  const options = { now: () => sharedNow.value };
  const target = fakeEventTarget();
  const client = createMemoryTransport({ ...options, holderId: 'tab-a', eventTarget: target });

  const lease = await client.acquireStation();
  assert.equal(lease.holder, 'tab-a');
  assert.equal(lease.renew_every_ms, 5000);
  assert.equal(lease.ttl_ms, 15000);
  assert.equal(lease.expires_at, sharedNow.value + 15_000);
  assert.equal((await client.snapshot()).station.status, 'active');
  assert.equal((await client.snapshot()).station.lease.holder, 'tab-a');

  // Hết hạn 15 giây không gia hạn: chiếm lại được và expiry mới tính từ mốc hiện tại.
  sharedNow.value += 15_001;
  assert.equal((await client.snapshot()).station.status, 'stale');
  const reacquired = await client.acquireStation();
  assert.equal(reacquired.expires_at, sharedNow.value + 15_000);

  // Nhả lease khi pagehide: gọi release, gỡ listener, lease không còn hiệu lực.
  assert.equal(target.count('pagehide'), 1);
  target.dispatch('pagehide');
  await wait();
  assert.equal(target.count('pagehide'), 0);
  const snapAfterRelease = await client.snapshot();
  assert.equal(snapAfterRelease.station.status, 'stale');
  assert.ok(snapAfterRelease.station.lease.expires_at <= sharedNow.value);
  const again = await client.acquireStation();
  assert.equal(again.holder, 'tab-a');
  assert.equal(again.expires_at, sharedNow.value + 15_000);
  client.dispose();
});

test('lease tự gia hạn và báo mất khi hết hạn', async () => {
  const clock = { value: 2_000_000 };
  const lost = [];
  const client = createMemoryTransport({
    holderId: 'tab-renew',
    now: () => clock.value,
    leaseRenewMs: 15,
    leaseTtlMs: 60,
    onLeaseLost: event => lost.push(event.reason_code),
  });
  const first = await client.acquireStation();
  clock.value += 20;
  await wait(40);
  const snapAfterRenew = await client.snapshot();
  assert.equal(snapAfterRenew.station.status, 'active');
  assert.ok(
    snapAfterRenew.station.lease.expires_at > first.expires_at,
    'lease phải được gia hạn theo chu kỳ',
  );

  // Đẩy đồng hồ quá hạn rồi chờ vòng gia hạn kế tiếp: báo mất lease.
  clock.value += 100;
  await wait(40);
  assert.deepEqual(lost, ['LEASE_EXPIRED']);
  assert.equal((await client.snapshot()).station.status, 'missing');
  client.dispose();
});

test('sendCommand: applied qua ack, rejected qua autoAck, và expired khi không có ack', async () => {
  let counter = 0;
  let lastCommandId = null;
  const transport = createMemoryTransport({
    commandTimeoutMs: 60,
    requestHandler: input => {
      lastCommandId = `cmd-${++counter}`;
      const createdAt = Date.now();
      return {
        command_id: lastCommandId,
        status: 'pending',
        created_at: createdAt,
        expires_at: createdAt + 60,
        echo: input.body,
      };
    },
  });

  const sent = transport.sendCommand({ body: { action: 'hold', junction_id: 'HX-C1' } });
  await wait(5);
  assert.ok(lastCommandId, 'phải có command_id từ POST /api/commands');
  const ack = transport.ackCommand(lastCommandId, 'applied', { reason_code: 'OVERRIDE', applied_t_sim: 12.5 });
  assert.equal(ack.status, 'applied');
  const applied = await sent;
  assert.equal(applied.status, 'applied');
  assert.equal(applied.reason_code, 'OVERRIDE');
  assert.equal(applied.applied_t_sim, 12.5);

  transport.autoAckNextCommand('rejected', { reason_code: 'COMMAND_REJECTED' });
  const rejected = await transport.sendCommand({ body: { action: 'pause' } });
  assert.equal(rejected.status, 'rejected');
  assert.equal(rejected.reason_code, 'COMMAND_REJECTED');

  const startedAt = Date.now();
  const expired = await transport.sendCommand({ body: { action: 'resume' } });
  const elapsed = Date.now() - startedAt;
  assert.equal(expired.status, 'expired');
  assert.equal(expired.reason_code, COMMAND_EXPIRED_REASON);
  assert.ok(elapsed >= 45 && elapsed < 1000, `thời gian chờ expired bất thường: ${elapsed}ms`);

  // Ack tới trễ sau khi đã expired bị bỏ qua.
  const late = transport.ackCommand(expired.command_id, 'applied');
  assert.equal(late.status, 'expired');
  transport.dispose();
});

test('request ủy quyền cho handler và readMedia trong bộ nhớ', async () => {
  const transport = createMemoryTransport({
    requestHandler: input => {
      if (input.path === '/api/v1/ping') return { ok: true, method: input.method };
      throw new ApiError(404, 'NOT_FOUND', 'không có route');
    },
    media: { '/media/sample/a.txt': new Blob(['xin chào'], { type: 'text/plain' }) },
  });
  assert.deepEqual(await transport.request({ method: 'GET', path: '/api/v1/ping' }), { ok: true, method: 'GET' });
  await assert.rejects(() => transport.request({ method: 'GET', path: '/api/v1/missing' }), error => error.code === 'NOT_FOUND');
  const blob = await transport.readMedia('/media/sample/a.txt');
  assert.equal(await blob.text(), 'xin chào');
  await assert.rejects(() => transport.readMedia('/media/sample/missing.jpg'), error => error.status === 404);
  transport.dispose();
});

test('phiên public bộ nhớ giới hạn lượt ghi mỗi phút theo cửa sổ trượt', async () => {
  const clock = { value: 5_000_000 };
  const session = createMemoryPublicSession({ uid: 'anon-test', maxWritesPerMinute: 2, now: () => clock.value });
  const first = await session.write({ payload: 'bước 1' });
  assert.deepEqual(first, { uid: 'anon-test', ok: true, writes: 1, remaining: 1 });
  await session.write({ payload: 'bước 2' });
  await assert.rejects(
    () => session.write({ payload: 'bước 3' }),
    error => error instanceof ApiError
      && error.status === 429
      && error.code === 'QUOTA_EXCEEDED'
      && error.reasonCode === 'QUOTA_SESSION_LIMIT',
  );
  assert.equal(session.documents.get('anon-test').payload, 'bước 2');
  clock.value += 60_001;
  const afterWindow = await session.write({ payload: 'bước 4' });
  assert.equal(afterWindow.writes, 1);
  session.close();
  await assert.rejects(() => session.write({ payload: 'đã đóng' }), error => error.status === 409);
});
