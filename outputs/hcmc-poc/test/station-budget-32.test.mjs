// Test ngân sách M2-STATION: 30 phút trạm chạy (kịch bản nén như QUOTA-01: một mốc ghi mỗi 5 phút),
// quy đổi ×48 theo ngày và so với PLAN-2026-12 §3: Firestore ghi ≤ 8.000/ngày, Vercel Function ≤ 3.000/ngày.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStationClient32 } from '../station-client-32.js?v=32a';

const BUDGET_FIRESTORE_WRITES_PER_DAY = 8000;
const BUDGET_FUNCTION_CALLS_PER_DAY = 3000;
const MINUTES_SIMULATED = 30;
const BLOCKS_PER_DAY = (24 * 60) / MINUTES_SIMULATED; // 48
const TICKS = 6; // 1 mốc mỗi 5 phút
const TICK_MS = 5 * 60 * 1000;

const flushMicro = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

function makeClock() {
  let nowMs = 0, nextId = 1;
  const timers = new Map();
  return {
    now: () => nowMs,
    setTimer(fn, ms) { const id = nextId++; timers.set(id, { at: nowMs + Math.max(0, ms), fn }); return id; },
    clearTimer(id) { timers.delete(id); },
    async advance(ms) {
      const target = nowMs + ms;
      for (;;) {
        let pick = null;
        for (const [id, entry] of timers) {
          if (entry.at <= target && (!pick || entry.at < pick.entry.at)) pick = { id, entry };
        }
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

function makeFakeTransport(now) {
  const requests = [];
  const rtdbWrites = [];
  let released = 0;
  const holders = new Set();
  return {
    requests,
    rtdbWrites,
    get released() { return released; },
    holderId: 'station-tab-budget',
    async request(input) {
      requests.push(input);
      const events = Array.isArray(input.body?.events) ? input.body.events : [];
      return { ok: true, created: events.length, skipped: [], items: events.map((e, i) => ({ id: e.violation?.id, seq: i + 1 })) };
    },
    async writeRtdb(path, patch) {
      rtdbWrites.push({ path, at: now(), patch: JSON.parse(JSON.stringify(patch)) });
    },
    subscribe() { return () => {}; },
    async acquireStation() { holders.add('station-tab-budget'); return { holder: 'station-tab-budget', expires_at: Date.now() + 15000, renew_every_ms: 5000, ttl_ms: 15000 }; },
    async releaseStation() { released += 1; holders.delete('station-tab-budget'); },
    async ackCommand() {},
    dispose() {},
  };
}

const violationRec = (i) => ({
  violation_code: 'RED-LIGHT', plate: '51K-123.45', plate_format: 'car', vehicle_class: 'car',
  vehicle_id: `V-${String(i).padStart(6, '0')}`, node_id: 'HX-01', camera_id: 'CAM-HX-001',
  signal: { cycle_id: i, mode: 'smart' }, confidence: 0.9, penalty: { vnd_min: 18000000 }, sim: { t_sim: i * 300 },
});

test('ngân sách: 30 phút trạm chạy nằm dưới hạn mức Firestore ghi và Vercel Function quy đổi theo ngày; metrics đi RTDB', async () => {
  const clock = makeClock();
  const transport = makeFakeTransport(clock.now);
  const client = createStationClient32({
    transport, mode: 'online', stationId: 'STATION-3D-01',
    now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer,
    ctx: { tSim: () => clock.now() / 1000 },
    pagehideTarget: null, log: () => {},
  });
  client.start();
  await flushMicro();
  assert.equal(client.isWriter(), true);
  for (let tick = 0; tick < TICKS; tick++) {
    client.sendViolation(violationRec(tick));
    client.sendViolation(violationRec(tick));   // trùng cùng khoá: không được tính hai lần
    client.sendHeat({ t_sim: clock.now() / 1000, levels: [[1, 0.25 + tick * 0.05]], alerts: [] });
    client.sendMetrics({ station_id: 'STATION-3D-01', t_sim: clock.now() / 1000, kpi: { wait_avg_s: 10 + tick } });
    await clock.advance(2000);
    await clock.advance(TICK_MS - 2000);
  }
  await clock.advance(TICK_MS);   // tổng 30 phút
  await client.flush();

  const requests = transport.requests;
  const violationRecords = requests.reduce((sum, r) => sum + (Array.isArray(r.body?.events) ? r.body.events.length : 0), 0);
  const functionCalls = requests.length;
  for (const r of requests) {
    assert.equal(r.method, 'POST');
    assert.equal(r.path, '/api/station/events');
    assert.equal(r.body.violations, undefined, 'không còn body violations của route cũ');
    assert.equal(r.body.segments, undefined);
    assert.equal(r.body.metrics, undefined);
    const events = r.body.events;
    assert.ok(Array.isArray(events) && events.length >= 1 && events.length <= 20, `mỗi lô tối đa 20 sự kiện, nhận ${events?.length}`);
  }
  assert.equal(violationRecords, TICKS, 'không gửi trùng vi phạm khi gom lô');
  assert.ok(transport.rtdbWrites.length >= 1, 'metrics/số liệu đoạn phải ghi RTDB');
  assert.ok(transport.rtdbWrites.every(w => w.path === 'live/segments'), 'mọi lượt ghi metrics vào live/segments');
  for (const w of transport.rtdbWrites) {
    assert.ok(!w.patch.violations && !w.patch.events, 'RTDB metrics không lẫn lô vi phạm');
  }
  const firestoreWritesPerDay = violationRecords * BLOCKS_PER_DAY;
  const functionCallsPerDay = functionCalls * BLOCKS_PER_DAY;
  const rtdbWritesPerDay = transport.rtdbWrites.length * BLOCKS_PER_DAY;
  assert.ok(firestoreWritesPerDay <= BUDGET_FIRESTORE_WRITES_PER_DAY, `Firestore ghi ${firestoreWritesPerDay}/ngày vượt ${BUDGET_FIRESTORE_WRITES_PER_DAY}`);
  assert.ok(functionCallsPerDay <= BUDGET_FUNCTION_CALLS_PER_DAY, `Function ${functionCallsPerDay}/ngày vượt ${BUDGET_FUNCTION_CALLS_PER_DAY}`);
  assert.ok(rtdbWritesPerDay <= 5000, `RTDB ghi metrics ${rtdbWritesPerDay}/ngày quá nhiều`);
  await client.stop();
});
