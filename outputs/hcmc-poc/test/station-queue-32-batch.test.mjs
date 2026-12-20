import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createBatchQueue32, BATCH_MAX_RECORDS, BATCH_MAX_AGE_MS, BATCH_RETRY_MIN_MS, BATCH_RETRY_MAX_MS,
} from '../station-queue-32.js?v=32b';

const flushMicro = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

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

test('hằng số gom lô: tối đa 20 bản ghi hoặc 2 giây, backoff 1 → 30 s', () => {
  assert.equal(BATCH_MAX_RECORDS, 20);
  assert.equal(BATCH_MAX_AGE_MS, 2000);
  assert.equal(BATCH_RETRY_MIN_MS, 1000);
  assert.equal(BATCH_RETRY_MAX_MS, 30000);
});

test('gom lô theo thời gian: 3 bản ghi vào lúc 0 → chưa gửi ở 1999 ms, gửi đúng một lô ở 2000 ms', async () => {
  const clock = makeClock();
  const sent = [];
  const q = createBatchQueue32({
    now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer,
    keyOf: r => r.key, send: async records => { sent.push(records.map(r => r.n)); },
  });
  q.enqueue({ key: 'a', n: 1 });
  q.enqueue({ key: 'b', n: 2 });
  q.enqueue({ key: 'c', n: 3 });
  assert.equal(sent.length, 0);
  await clock.advance(1999);
  assert.equal(sent.length, 0, 'chưa tới 2 giây thì chưa gửi');
  await clock.advance(1);
  assert.deepEqual(sent, [[1, 2, 3]]);
  assert.equal(q.size(), 0);
});

test('gom lô theo số lượng: đủ 20 bản ghi gửi ngay; phần dư chờ tối đa 2 giây', async () => {
  const clock = makeClock();
  const batches = [];
  const q = createBatchQueue32({
    now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer,
    keyOf: r => r.key, send: async records => { batches.push(records.map(r => r.n)); },
  });
  for (let i = 0; i < 20; i++) q.enqueue({ key: `k${i}`, n: i });
  await clock.advance(0);
  assert.equal(batches.length, 1);
  assert.equal(batches[0].length, 20);
  for (let i = 20; i < 25; i++) q.enqueue({ key: `k${i}`, n: i });
  await clock.advance(0);
  assert.equal(batches.length, 1, '5 bản ghi còn lại chưa đủ 20 nên chờ');
  await clock.advance(2000);
  assert.equal(batches.length, 2);
  assert.deepEqual(batches[1], [20, 21, 22, 23, 24]);
});

test('thử lại có backoff 1 → 2 s, giữ nguyên thứ tự, không gửi trùng bản ghi', async () => {
  const clock = makeClock();
  const attempts = [];
  let fail = 2;
  const q = createBatchQueue32({
    now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, keyOf: r => r.key, retryMinMs: 1000, retryMaxMs: 30000,
    send: async records => {
      attempts.push({ at: clock.now(), ns: records.map(r => r.n) });
      if (fail > 0) { fail--; throw new Error('mất mạng'); }
    },
  });
  q.enqueue({ key: 'x', n: 1 });
  q.enqueue({ key: 'y', n: 2 });
  await clock.advance(2000);
  assert.deepEqual(attempts.map(a => a.at), [2000]);
  assert.equal(q.size(), 2, 'lỗi thì giữ lại trong hàng đợi');
  await clock.advance(999);
  assert.equal(attempts.length, 1, 'chưa đủ 1 s backoff');
  await clock.advance(1);
  assert.equal(attempts.length, 2);
  assert.deepEqual(attempts[1].ns, [1, 2], 'giữ nguyên thứ tự');
  await clock.advance(1999);
  assert.equal(attempts.length, 2, 'lần lỗi thứ hai chờ 2 s');
  await clock.advance(1);
  assert.equal(attempts.length, 3);
  assert.deepEqual(attempts[2].ns, [1, 2]);
  assert.equal(q.size(), 0);
  assert.equal(q.stats().sentRecords, 2, 'chỉ đếm 2 bản ghi đã gửi thành công');
  q.stop();
});

test('không trùng: cùng khoá ở chế độ drop bị bỏ; replace giữ bản mới nhất', async () => {
  const clock = makeClock();
  const sent = [];
  const q = createBatchQueue32({
    now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer,
    keyOf: r => r.key, modeOf: r => r.mode || 'drop',
    send: async records => { sent.push(...records.map(r => [r.key, r.n])); },
  });
  assert.equal(q.enqueue({ key: 'v|HX-01|7|RED-LIGHT', n: 1 }).queued, true);
  const dup = q.enqueue({ key: 'v|HX-01|7|RED-LIGHT', n: 2 });
  assert.equal(dup.queued, false);
  assert.equal(dup.duplicate, true);
  q.enqueue({ key: 'metrics', mode: 'replace', n: 10 });
  q.enqueue({ key: 'metrics', mode: 'replace', n: 11 });
  await clock.advance(2000);
  assert.deepEqual(sent, [['v|HX-01|7|RED-LIGHT', 1], ['metrics', 11]]);
  assert.equal(q.stats().duplicates, 1);
  assert.equal(q.stats().replaced, 1);
});

test('đang gửi lô thì bản ghi cùng khoá đến sau bị bỏ (drop) hoặc chờ lô sau (replace); lỗi không nhân đôi', async () => {
  const clock = makeClock();
  let release;
  const sent = [];
  let calls = 0;
  const q = createBatchQueue32({
    now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer,
    keyOf: r => r.key, modeOf: r => r.mode || 'drop',
    send: async records => {
      calls++;
      if (calls === 1) {
        await new Promise(resolve => { release = resolve; });
        sent.push(records.map(r => [r.key, r.n]));
        throw new Error('lỗi tạm thời');
      }
      sent.push(records.map(r => [r.key, r.n]));
    },
  });
  q.enqueue({ key: 'v1', n: 1 });
  const flushPromise = (async () => { await clock.advance(2000); })();
  await flushMicro();
  assert.equal(typeof release, 'function', 'lô đang bay, chưa xong');
  const duringDrop = q.enqueue({ key: 'v1', n: 99 });
  assert.equal(duringDrop.duplicate, true, 'cùng khoá đang bay ở chế độ drop bị bỏ');
  q.enqueue({ key: 'v2', n: 2 });
  release();
  await flushPromise;
  // Lô đầu lỗi → trả v1 về hàng đợi; v2 vẫn chờ. Sau backoff 1 s gửi lại cả hai đúng một lần.
  await clock.advance(1000);
  assert.deepEqual(sent.at(-1), [['v1', 1], ['v2', 2]]);
  assert.equal(q.size(), 0);
  q.stop();
});

test('lỗi vĩnh viễn (4xx) đưa vào dead-letter và gửi tiếp bản ghi còn lại', async () => {
  const clock = makeClock();
  const sent = [];
  const dead = [];
  const q = createBatchQueue32({
    now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, keyOf: r => r.key,
    isPermanentError: e => e.permanent === true,
    onPermanentError: (e, records) => dead.push(...records.map(r => r.n)),
    send: async records => {
      if (records.some(r => r.n === 1)) { const err = new Error('404'); err.permanent = true; throw err; }
      sent.push(records.map(r => r.n));
    },
  });
  q.enqueue({ key: 'a', n: 1 });
  await clock.advance(2000);
  assert.deepEqual(dead, [1]);
  assert.equal(q.size(), 0, 'lỗi vĩnh viễn không thử lại');
  q.enqueue({ key: 'b', n: 2 });
  await clock.advance(2000);
  assert.deepEqual(sent, [[2]]);
  q.stop();
});
