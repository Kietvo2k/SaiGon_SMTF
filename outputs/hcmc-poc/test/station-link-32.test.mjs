// M2-STATION-LINK: trạm gửi lô vi phạm tới POST /api/station/events (body { events: [{ violation }] }),
// xử lý 200 (items/skipped), 409 LEASE_REQUIRED (chuyển "Đang xem", giữ hàng đợi), 422 (dead-letter),
// 5xx/mất mạng (thử lại có backoff); metrics/số liệu đoạn ghi thẳng RTDB live/segments mỗi 5 giây.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createStationClient32, toViolationBody32, buildStationEventsBody32, violationIdOf32,
  STATION_BATCH_PATH_32, SEGMENTS_RTDB_PATH_32, METRICS_WRITE_MIN_MS,
} from '../station-client-32.js?v=32a';
import { STATION_EVENTS_PATH_32, createOfflineRequestHandler32 } from '../transport-bridge-32.js?v=1';
import { createBatchQueue32 } from '../station-queue-32.js?v=32b';

const flushMicro = async () => { for (let i = 0; i < 16; i++) await Promise.resolve(); };

function makeClock() {
  let nowMs = 0, nextId = 1;
  const timers = new Map();
  return {
    now: () => nowMs,
    setTimer(fn, ms) { const id = nextId++; timers.set(id, { at: nowMs + Math.max(0, ms), fn }); return id; },
    clearTimer(id) { timers.delete(id); },
    pendingTimers: () => timers.size,
    async advance(ms) {
      const target = nowMs + ms;
      for (;;) {
        let pick = null;
        for (const [id, entry] of timers) if (entry.at <= target && (!pick || entry.at < pick.entry.at)) pick = { id, entry };
        if (!pick) break;
        timers.delete(pick.id);
        nowMs = pick.entry.at;
        pick.entry.fn();
        await flushMicro();
      }
      nowMs = target;
      await flushMicro();
    },
  };
}

const violationRec = (i, extra = {}) => ({
  violation_code: 'RED-LIGHT', plate: '51K-123.45', plate_format: 'car', vehicle_class: 'car',
  vehicle_id: `V-${String(i).padStart(6, '0')}`, node_id: 'HX-01', camera_id: 'CAM-HX-001',
  signal: { cycle_id: 100 + i, mode: 'smart', phase: 'red' }, confidence: 0.91,
  penalty: { vnd_min: 18000000, vnd_max: 20000000 }, fine_vnd: 18000000, points: 4,
  occurred_at: null, status: 'new', review: { by: null }, violation_label: 'showing',
  ...extra,
});

function makeFakeTransport({ request = null, clock = null } = {}) {
  const state = {
    requests: [], writes: [], acks: [], releases: 0,
    handler: request || (async input => {
      const events = input.body && Array.isArray(input.body.events) ? input.body.events : [];
      return { ok: true, created: events.length, skipped: [], first_seq: 1, last_seq: events.length, items: events.map((e, i) => ({ id: e.violation.id, seq: i + 1 })) };
    }),
  };
  const transport = {
    holderId: 'tab-link',
    metrics: { firestoreReads: 0, firestoreWrites: 0, rtdbReads: 0, rtdbWrites: 0 },
    async request(input) {
      const copy = JSON.parse(JSON.stringify(input));
      state.requests.push(copy);
      return state.handler(copy);
    },
    async writeRtdb(path, patch, options = {}) {
      const copy = JSON.parse(JSON.stringify(patch));
      state.writes.push({ path, patch: copy, update: !!options.update, at: clock ? clock.now() : 0 });
      return true;
    },
    subscribe() { return () => {}; },
    async acquireStation() { return { holder: 'tab-link', expires_at: 1e15, renew_every_ms: 5000, ttl_ms: 15000 }; },
    async releaseStation() { state.releases += 1; },
    async ackCommand(id, status, extra) { state.acks.push({ id, status, ...(extra || {}) }); },
    dispose() {},
  };
  return { transport, state };
}

async function startClient(transport, clock) {
  const client = createStationClient32({
    transport, mode: 'online', stationId: 'STATION-3D-01',
    now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer,
    ctx: { tSim: () => clock.now() / 1000 }, pagehideTarget: null, log: () => {},
  });
  client.start();
  await flushMicro();
  assert.equal(client.isWriter(), true, 'trạm phải giữ lease để ghi');
  return client;
}

test('body events: đủ trường bắt buộc, id tất định, không gửi trường tiền; đường dẫn /api/station/events', () => {
  assert.equal(STATION_BATCH_PATH_32, '/api/station/events');
  assert.equal(STATION_EVENTS_PATH_32, '/api/station/events');
  assert.equal(SEGMENTS_RTDB_PATH_32, 'live/segments');
  assert.equal(METRICS_WRITE_MIN_MS, 5000);
  const body = toViolationBody32(violationRec(7), { now: () => Date.parse('2026-12-20T08:00:00.000Z') });
  for (const field of ['id', 'violation_code', 'plate', 'vehicle_class', 'occurred_at', 'node_id', 'camera_id']) {
    assert.ok(body[field] !== undefined && body[field] !== null && body[field] !== '', `thiếu trường bắt buộc ${field}`);
  }
  assert.match(body.id, /^VIO-[A-Za-z0-9_-]{6,80}$/);
  assert.equal(body.occurred_at, '2026-12-20T08:00:00.000Z');
  for (const money of ['fine_vnd', 'points', 'penalty', 'amount_vnd', 'penalty_vnd']) {
    assert.equal(body[money], undefined, `không được gửi trường tiền ${money}`);
  }
  assert.equal(body.status, undefined);
  assert.equal(body.review, undefined);
  assert.equal(body.violation_label, undefined);
  // Gửi lại cùng vi phạm → cùng id (idempotent); khác vi phạm → id khác.
  assert.equal(toViolationBody32(violationRec(7), { now: () => 0 }).id, body.id);
  assert.notEqual(toViolationBody32(violationRec(8)).id, body.id);
  // Id không khớp mẫu VIO-... bị thay bằng id sinh cục bộ; id hợp lệ VIO-... được giữ.
  assert.match(violationIdOf32({ id: 'VP-001' }), /^VIO-[A-Za-z0-9_-]{6,80}$/);
  assert.notEqual(violationIdOf32({ id: 'VP-001' }), 'VP-001');
  assert.equal(toViolationBody32(violationRec(7, { id: 'VIO-VP-2026-0001' })).id, 'VIO-VP-2026-0001');
  const wrapped = buildStationEventsBody32([
    { kind: 'violation', key: 'k', body: toViolationBody32(violationRec(1)) },
    { kind: 'violation', key: 'k2', body: toViolationBody32(violationRec(2)) },
  ]);
  assert.equal(wrapped.events.length, 2);
  assert.ok(wrapped.events[0].violation && wrapped.events[1].violation);
  assert.equal(toViolationBody32(violationRec(3)).cycle_id, 103);
});

test('id vi phạm: hai vi phạm cùng xe, cùng nút, khác thời điểm sim cho hai id khác nhau; khác phiên trạm cũng khác', () => {
  const a = toViolationBody32(violationRec(1, { sim: { t_sim: 10 } }));
  const sameAgain = toViolationBody32(violationRec(1, { sim: { t_sim: 10 } }));
  const b = toViolationBody32(violationRec(1, { sim: { t_sim: 11 } }));
  const c = toViolationBody32(violationRec(1, { sim: { step: 20 } }));
  assert.match(a.id, /^VIO-[A-Za-z0-9_-]{6,80}$/);
  assert.equal(a.id, sameAgain.id, 'cùng bản ghi, cùng thời điểm sim → cùng id để server dedup');
  assert.notEqual(a.id, b.id, 'cùng xe/nút nhưng khác thời điểm sim → khác id');
  assert.notEqual(b.id, c.id);
  // Bộ đếm phiên trạm nằm trong khoá băm: khác sessionId cho id khác.
  assert.notEqual(
    violationIdOf32(violationRec(1, { sim: { t_sim: 10 } }), { sessionId: 1 }),
    violationIdOf32(violationRec(1, { sim: { t_sim: 10 } }), { sessionId: 2 }),
  );
  const client = createStationClient32({
    transport: null, mode: 'offline', pagehideTarget: null, log: () => {},
  });
  const first = client.sendViolation(violationRec(1, { sim: { t_sim: 10 } }));
  const second = client.sendViolation(violationRec(1, { sim: { t_sim: 10 + 1 } }));
  assert.equal(first.duplicate, false);
  assert.equal(second.duplicate, false, 'khác thời điểm sim là vi phạm khác, không bị dedup');
  assert.notEqual(first.id, second.id);
  const repeat = client.sendViolation(violationRec(1, { sim: { t_sim: 10 } }));
  assert.equal(repeat.duplicate, true, 'gửi lại đúng bản ghi vẫn bị bỏ trùng');
  client.stop();
});

test('200: đánh dấu đã gửi theo items và skipped; queue rỗng, không dead-letter', async () => {
  const clock = makeClock();
  const fake = makeFakeTransport({
    clock,
    request: async input => {
      const events = input.body.events;
      assert.equal(events.length, 2);
      return {
        ok: true, created: 1, skipped: [events[1].violation.id], first_seq: 5, last_seq: 5,
        items: [{ id: events[0].violation.id, seq: 5 }],
      };
    },
  });
  const client = await startClient(fake.transport, clock);
  const a = client.sendViolation(violationRec(1));
  const b = client.sendViolation(violationRec(2));
  assert.ok(a.id && b.id && a.id !== b.id);
  await client.flush();
  assert.equal(fake.state.requests.length, 1);
  const sent = fake.state.requests[0];
  assert.equal(sent.method, 'POST');
  assert.equal(sent.path, '/api/station/events');
  assert.ok(Array.isArray(sent.body.events));
  assert.equal(sent.body.events.length, 2);
  assert.equal(sent.body.violations, undefined);
  assert.equal(sent.body.station_id, undefined);
  assert.equal(sent.body.segments, undefined);
  assert.equal(sent.body.metrics, undefined);
  for (const event of sent.body.events) {
    assert.equal(event.violation.fine_vnd, undefined);
    assert.equal(event.violation.points, undefined);
    assert.equal(event.violation.penalty, undefined);
  }
  assert.equal(client.stats().violationsSent, 2);
  assert.equal(client.stats().violationsSkipped, 1);
  assert.equal(client.stats().batchesSent, 1);
  assert.equal(client.deadLetterCount(), 0);
  assert.equal(await client.pendingCount(), 0);
  await client.stop();
});

test('409 LEASE_REQUIRED: dừng gửi, chuyển "Đang xem", giữ hàng đợi; nhận lại lease thì gửi tiếp', async () => {
  const clock = makeClock();
  let leaseError = true;
  const fake = makeFakeTransport({
    clock,
    request: async input => {
      if (leaseError) {
        const error = new Error('Cần giữ lease trạm để gửi lô vi phạm');
        error.status = 409; error.code = 'LEASE_REQUIRED'; error.detail = { reason_code: 'LEASE_REQUIRED' };
        throw error;
      }
      const events = input.body.events;
      return { ok: true, created: events.length, skipped: [], items: events.map((e, i) => ({ id: e.violation.id, seq: i + 1 })) };
    },
  });
  const client = await startClient(fake.transport, clock);
  client.sendViolation(violationRec(3));
  await client.flush();
  assert.equal(fake.state.requests.length, 1);
  assert.equal(client.role(), 'viewer');
  assert.equal(client.statusLabel(), 'Đang xem');
  assert.equal(client.lease(), null);
  assert.equal(client.leaseLostReason(), 'LEASE_REQUIRED');
  assert.equal(client.deadLetterCount(), 0, '409 không phải lỗi dữ liệu, không vào dead-letter');
  assert.equal(await client.pendingCount(), 1, 'giữ bản ghi trong hàng đợi');
  await clock.advance(60000);
  await client.flush();
  assert.equal(fake.state.requests.length, 1, 'đang "Đang xem" thì không gửi lại');
  // Nhận lại quyền trạm → gửi nốt hàng đợi.
  leaseError = false;
  const lease = await client.acquireLease();
  assert.ok(lease);
  assert.equal(client.role(), 'writer');
  assert.equal(client.statusLabel(), 'Đang ghi');
  await client.flush();
  assert.equal(fake.state.requests.length, 2);
  assert.equal(await client.pendingCount(), 0);
  assert.equal(client.deadLetterCount(), 0);
  await client.stop();
});

test('422: bản ghi lỗi vào dead-letter kèm lý do, không thử lại; lô nhiều bản ghi chỉ bỏ bản ghi lỗi', async () => {
  const clock = makeClock();
  let calls = 0;
  const fake = makeFakeTransport({
    clock,
    request: async input => {
      calls += 1;
      const events = input.body.events;
      if (calls === 1) {
        const error = new Error('Thiếu violation.camera_id');
        error.status = 422; error.code = 'VALIDATION';
        error.detail = { index: events.findIndex(e => e.violation.vehicle_id === 'V-000002'), field: 'violation.camera_id', message: 'Bản ghi 1: Thiếu violation.camera_id' };
        throw error;
      }
      return { ok: true, created: events.length, skipped: [], items: events.map((e, i) => ({ id: e.violation.id, seq: i + 1 })) };
    },
  });
  const client = await startClient(fake.transport, clock);
  const bad = client.sendViolation(violationRec(2));
  const good = client.sendViolation(violationRec(1));
  await client.flush();
  assert.equal(fake.state.requests.length, 2, 'gửi lại phần bản ghi còn tốt');
  const dead = client.deadLetters();
  assert.equal(dead.length, 1);
  assert.equal(dead[0].status, 422);
  assert.equal(dead[0].code, 'VALIDATION');
  assert.equal(dead[0].violation.id, bad.id);
  assert.match(dead[0].reason, /camera_id/);
  assert.equal(client.deadLetterCount(), 1);
  assert.equal(client.stats().violationsSent, 1);
  assert.equal(await client.pendingCount(), 0);
  assert.notEqual(good.id, bad.id);
  // Bản ghi lỗi một mình cũng vào dead-letter và không lặp vô hạn.
  const before = fake.state.requests.length;
  const onlyBad = createStationClient32({
    transport: makeFakeTransport({ clock, request: async () => { const e = new Error('Thiếu violation.plate'); e.status = 422; e.code = 'VALIDATION'; e.detail = { index: 0, field: 'violation.plate' }; throw e; } }).transport,
    mode: 'online', now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, pagehideTarget: null, log: () => {},
  });
  onlyBad.start();
  await flushMicro();
  onlyBad.sendViolation(violationRec(9));
  await onlyBad.flush();
  await clock.advance(60000);
  assert.equal(onlyBad.deadLetters().length, 1);
  assert.equal(onlyBad.deadLetters()[0].status, 422);
  assert.equal(onlyBad.deadLetterCount(), 1);
  assert.equal(await onlyBad.pendingCount(), 0);
  await onlyBad.stop();
  assert.equal(before, 2);
  await client.stop();
});

test('5xx và mất mạng: giữ lô trong hàng đợi, thử lại có backoff 1→2→4 s rồi gửi được', async () => {
  const clock = makeClock();
  let attempts = 0;
  const fake = makeFakeTransport({
    clock,
    request: async input => {
      attempts += 1;
      if (attempts === 1) { const e = new Error('lỗi máy chủ'); e.status = 500; e.code = 'INTERNAL'; throw e; }
      if (attempts === 2) throw new Error('mất mạng');
      const events = input.body.events;
      return { ok: true, created: events.length, skipped: [], items: events.map((e, i) => ({ id: e.violation.id, seq: i + 1 })) };
    },
  });
  const client = await startClient(fake.transport, clock);
  client.sendViolation(violationRec(5));
  await client.flush();
  assert.equal(attempts, 1);
  assert.equal(await client.pendingCount(), 1, '5xx giữ bản ghi để thử lại');
  assert.equal(client.deadLetterCount(), 0);
  await clock.advance(999);
  assert.equal(attempts, 1, 'chưa đủ backoff 1 s');
  await clock.advance(1);
  assert.equal(attempts, 2, 'thử lại lần hai sau 1 s (mất mạng)');
  assert.equal(await client.pendingCount(), 1);
  await clock.advance(1999);
  assert.equal(attempts, 2, 'chưa đủ backoff 2 s');
  await clock.advance(1);
  assert.equal(attempts, 3);
  assert.equal(await client.pendingCount(), 0);
  assert.equal(client.deadLetterCount(), 0);
  assert.equal(client.stats().violationsSent, 1);
  await client.stop();
});

test('metrics/số liệu đoạn: ghi thẳng RTDB live/segments, gộp tối đa 5 giây, không gọi Function; viewer không ghi', async () => {
  const clock = makeClock();
  const fake = makeFakeTransport({ clock });
  const client = await startClient(fake.transport, clock);
  client.sendMetrics({ kpi: { wait_avg_s: 1 } });
  client.sendMetrics({ kpi: { wait_avg_s: 2 } });
  client.sendHeat({ t_sim: 1, levels: [[1, 0.3]] });
  client.sendSegments({ density: 0.4 }, 'E-01');
  await flushMicro();
  assert.equal(fake.state.requests.length, 0, 'metrics không đi qua Function');
  assert.equal(fake.state.writes.length, 1, 'lượt ghi đầu ngay trong cửa sổ 5 giây');
  assert.equal(fake.state.writes[0].path, 'live/segments');
  assert.equal(fake.state.writes[0].update, true);
  assert.equal(fake.state.writes[0].patch.metrics.kpi.wait_avg_s, 1);
  await clock.advance(4999);
  assert.equal(fake.state.writes.length, 1, 'chưa đủ 5 giây thì chưa ghi thêm');
  await clock.advance(1);
  assert.equal(fake.state.writes.length, 2, 'gộp các bản trong cửa sổ thành một lượt ghi kế tiếp');
  assert.equal(fake.state.writes[1].patch.metrics.kpi.wait_avg_s, 2);
  assert.deepEqual(fake.state.writes[1].patch.heat.levels, [[1, 0.3]]);
  assert.equal(fake.state.writes[1].patch.E_01, undefined);
  assert.equal(fake.state.writes[1].patch['E-01'].density, 0.4);
  assert.equal(fake.state.writes[1].at - fake.state.writes[0].at >= 5000, true, 'hai lượt ghi cách nhau ≥ 5 giây');
  assert.equal(client.stats().metricsWrites, 2);
  assert.equal(fake.state.requests.length, 0);
  // Tab không giữ lease không ghi live/*.
  client.handleLeaseLost({ reason_code: 'LEASE_LOST' });
  assert.equal(client.role(), 'viewer');
  client.sendMetrics({ kpi: { wait_avg_s: 99 } });
  await clock.advance(10000);
  await flushMicro();
  assert.equal(fake.state.writes.length, 2, 'viewer không ghi RTDB');
  // Khung camera không có route/không gọi Function.
  assert.equal(client.sendFrame('CAM-HX-001', 1, 'QUJD', 1280, 720), true);
  assert.equal(fake.state.requests.length, 0);
  await client.stop();
});

test('createBatchQueue32: kết quả {deferred} giữ lô không tính lỗi; {sent, deadLetters} cập nhật đếm', async () => {
  const clock = makeClock();
  let mode = 'deferred';
  const q = createBatchQueue32({
    now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, keyOf: r => r.key,
    send: async records => {
      if (mode === 'deferred') return { deferred: true };
      if (mode === 'partial') return { sent: records.length - 1, deadLetters: 1 };
      return undefined;
    },
  });
  q.enqueue({ key: 'a', n: 1 });
  q.enqueue({ key: 'b', n: 2 });
  await q.flush();
  assert.equal(q.size(), 2, 'deferred giữ lô');
  assert.equal(q.stats().failedBatches, 0);
  assert.equal(q.stats().deadLetters, 0);
  mode = 'partial';
  const outcome = await q.flush();
  assert.equal(outcome.sent, 1);
  assert.equal(q.size(), 0);
  assert.equal(q.stats().sentRecords, 1);
  assert.equal(q.stats().deadLetters, 1);
  assert.equal(q.stats().failedBatches, 0);
  q.stop();
});

test('offline request handler nhận body events và trả items để trạm đánh dấu đã gửi', async () => {
  const got = [];
  const handler = createOfflineRequestHandler32({ onBatch: body => got.push(body) });
  const res = await handler({ method: 'POST', path: '/api/station/events', body: { events: [{ violation: { id: 'VIO-abc123' } }] } });
  assert.equal(res.ok, true);
  assert.equal(res.offline, true);
  assert.equal(got.length, 1);
  assert.equal(got[0].events.length, 1);
  assert.equal(res.items[0].id, 'VIO-abc123');
  await assert.rejects(() => handler({ method: 'GET', path: '/api/khac' }));
});
