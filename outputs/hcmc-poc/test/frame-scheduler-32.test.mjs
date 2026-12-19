// M2-LOOP — test scheduler khung bằng đồng hồ giả (Node thuần).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createFrameScheduler32, getSharedFrameScheduler32,
  FRAME_SCHEDULER_32_VERSION, DEFAULT_FRAME_BUDGET_MS_32
} from '../frame-scheduler-32.js?v=32a';

function fakeClock(start = 0) {
  return {
    t: start,
    now() { return this.t; },
    advance(ms) { this.t += ms; },
    set(ms) { this.t = ms; }
  };
}

function runner(scheduler, clock) {
  return ms => { clock.set(ms); scheduler.frame(ms); };
}

test('phiên bản và hằng ngân sách', () => {
  assert.equal(FRAME_SCHEDULER_32_VERSION, 'frame-scheduler-32a');
  assert.ok(DEFAULT_FRAME_BUDGET_MS_32 > 0);
});

test('tầng every-frame, hz:4, hz:1 chạy đúng nhịp theo đồng hồ giả', () => {
  const clock = fakeClock();
  const scheduler = createFrameScheduler32({ now: () => clock.now(), frameBudgetMs: 0 });
  let every = 0, hz4 = 0, hz1 = 0;
  scheduler.add('every-frame', () => { every++; });
  scheduler.add('hz:4', () => { hz4++; });
  scheduler.add('hz:1', () => { hz1++; });
  const tick = runner(scheduler, clock);
  // Lần đầu lấy mốc cho hz; after that 250 ms → 4 Hz, 1000 ms → 1 Hz.
  for (const ms of [0, 250, 500, 750, 1000, 1250, 1500, 1750, 2000]) tick(ms);
  assert.equal(every, 9);
  assert.equal(hz4, 8);
  assert.equal(hz1, 2);
});

test('tầng hz không bắn dồn khi khung bị lỡ nhịp; đủ 2 giây ở 50 ms vẫn ra 4 Hz/1 Hz', () => {
  const clock = fakeClock();
  const scheduler = createFrameScheduler32({ now: () => clock.now(), frameBudgetMs: 0 });
  let hz4 = 0, hz1 = 0;
  scheduler.add('hz:4', () => { hz4++; });
  scheduler.add('hz:1', () => { hz1++; });
  const tick = runner(scheduler, clock);
  for (let ms = 0; ms <= 2000; ms += 50) tick(ms);
  assert.equal(hz4, 8, `hz4=${hz4}`);
  assert.equal(hz1, 2, `hz1=${hz1}`);
});

test('tab ẩn: every-frame hạ còn 1 Hz, hz:4 giãn ×4 (1 Hz), hz:1 giãn ×4, idle dừng', () => {
  const clock = fakeClock();
  const scheduler = createFrameScheduler32({ now: () => clock.now(), isHidden: () => true, frameBudgetMs: 100 });
  let every = 0, hz4 = 0, hz1 = 0, idle = 0;
  scheduler.add('every-frame', () => { every++; });
  scheduler.add('hz:4', () => { hz4++; });
  scheduler.add('hz:1', () => { hz1++; });
  scheduler.add('idle', () => { idle++; });
  const tick = runner(scheduler, clock);
  for (let ms = 0; ms <= 4000; ms += 250) tick(ms);
  assert.equal(every, 5, `every=${every}`);       // 0, 1000, 2000, 3000, 4000
  assert.equal(hz4, 4, `hz4=${hz4}`);             // 1000, 2000, 3000, 4000
  assert.equal(hz1, 1, `hz1=${hz1}`);             // 4000 (khoảng 1000 × 4)
  assert.equal(idle, 0, 'idle không chạy khi tab ẩn');
});

test('hiện lại tab: every-frame chạy lại mỗi khung, idle chạy lại', () => {
  const clock = fakeClock();
  let hidden = true;
  const scheduler = createFrameScheduler32({ now: () => clock.now(), isHidden: () => hidden, frameBudgetMs: 100 });
  let every = 0, idle = 0;
  scheduler.add('every-frame', () => { every++; });
  scheduler.add('idle', () => { idle++; });
  const tick = runner(scheduler, clock);
  tick(0); tick(250);
  assert.equal(every, 1);
  assert.equal(idle, 0);
  hidden = false;
  tick(500); tick(516);
  assert.equal(every, 3);
  assert.equal(idle, 2);
});

test('ngân sách khung: idle chỉ chạy khi còn thời gian; every-frame luôn chạy trước', () => {
  const clock = fakeClock();
  const scheduler = createFrameScheduler32({ now: () => clock.now(), frameBudgetMs: 5 });
  const calls = [];
  scheduler.add('every-frame', () => { calls.push('frame'); clock.advance(3); });
  scheduler.add('idle', () => { calls.push('idle-1'); clock.advance(1); });
  scheduler.add('idle', () => { calls.push('idle-2'); clock.advance(1); });
  scheduler.add('idle', () => { calls.push('idle-3'); clock.advance(1); });
  runner(scheduler, clock)(0);
  // frame 3 ms → còn 2 ms: idle-1 (hết 4) chạy, idle-2 (hết 5) chạy, trước idle-3 đã hết ngân sách.
  assert.deepEqual(calls, ['frame', 'idle-1', 'idle-2']);
});

test('ngân sách đã cạn ngay sau every-frame thì không idle nào chạy', () => {
  const clock = fakeClock();
  const scheduler = createFrameScheduler32({ now: () => clock.now(), frameBudgetMs: 4 });
  let idle = 0;
  scheduler.add('every-frame', () => { clock.advance(4); });
  scheduler.add('idle', () => { idle++; });
  runner(scheduler, clock)(0);
  assert.equal(idle, 0);
});

test('trần FPS (getCap) chỉ chặn tác vụ draw; tác vụ every-frame khác vẫn chạy mỗi khung', () => {
  const clock = fakeClock();
  const scheduler = createFrameScheduler32({
    now: () => clock.now(), frameBudgetMs: 0, drawDtClampS: 0.25,
    getCap: () => ({ fps: 30, waitMs: 1000 / 30 })
  });
  let draw = 0, every = 0;
  const drawDts = [];
  scheduler.add('every-frame', () => { every++; });
  scheduler.add('every-frame', (now, info) => { draw++; drawDts.push(info.drawDt); }, { draw: true });
  const tick = runner(scheduler, clock);
  for (const ms of [0, 1000 / 60, 2000 / 60, 3000 / 60, 4000 / 60, 5000 / 60]) tick(ms);
  assert.equal(every, 6);
  assert.equal(draw, 3);
  assert.equal(drawDts[0], 0);
  assert.ok(Math.abs(drawDts[1] - 1 / 30) < 0.002, `dt=${drawDts[1]}`);
  assert.ok(Math.abs(drawDts[2] - 1 / 30) < 0.002, `dt=${drawDts[2]}`);
});

test('trần FPS đổi qua configure (30 → 15 FPS) và dt vẽ kẹp trần drawDtClampS', () => {
  const clock = fakeClock();
  let cap = { fps: 30, waitMs: 1000 / 30 };
  const scheduler = createFrameScheduler32({
    now: () => clock.now(), frameBudgetMs: 0, drawDtClampS: 0.25,
    getCap: () => cap
  });
  let draw = 0;
  let lastInfo = null;
  scheduler.add('every-frame', (now, info) => { draw++; lastInfo = info; }, { draw: true });
  const tick = runner(scheduler, clock);
  tick(0);
  tick(600);   // lỡ hẳn 600 ms → dt vẽ phải kẹp 0,25 s
  assert.equal(draw, 2);
  assert.equal(lastInfo.drawDt, 0.25);
  cap = { fps: 15, waitMs: 1000 / 15 };
  scheduler.configure({ getCap: () => cap });
  tick(600 + 1000 / 30);   // chưa tới nhịp 15 FPS → bỏ
  assert.equal(draw, 2);
  tick(600 + 1000 / 15 + 1);
  assert.equal(draw, 3);
});

test('configure không có trần FPS thì draw chạy mọi khung', () => {
  const clock = fakeClock();
  const scheduler = createFrameScheduler32({ now: () => clock.now(), frameBudgetMs: 0, getCap: () => ({ fps: 1, waitMs: 1000 }) });
  let draw = 0;
  scheduler.add('every-frame', () => { draw++; }, { draw: true });
  scheduler.configure({ getCap: null });
  const tick = runner(scheduler, clock);
  tick(0); tick(100); tick(200);
  assert.equal(draw, 3);
});

test('add trả hàm huỷ; dispose dừng toàn bộ và add sau dispose là no-op', () => {
  const clock = fakeClock();
  const scheduler = createFrameScheduler32({ now: () => clock.now(), frameBudgetMs: 0 });
  let a = 0, b = 0;
  const offA = scheduler.add('every-frame', () => { a++; });
  scheduler.add('every-frame', () => { b++; });
  const tick = runner(scheduler, clock);
  tick(0);
  offA();
  tick(16);
  assert.equal(a, 1);
  assert.equal(b, 2);
  scheduler.dispose();
  assert.equal(scheduler.disposed, true);
  assert.equal(scheduler.taskCount(), 0);
  tick(32);
  assert.equal(b, 2);
  assert.equal(typeof scheduler.add('every-frame', () => {}), 'function');
  scheduler.add('every-frame', () => { throw new Error('không được chạy'); });
  tick(48);
  scheduler.dispose();   // gọi lại lần nữa không lỗi
});

test('tầng không hợp lệ báo lỗi rõ; tác vụ lỗi không làm dừng tác vụ khác', () => {
  const clock = fakeClock();
  assert.throws(() => createFrameScheduler32({ frameBudgetMs: 0 }).add('hz:0', () => {}), RangeError);
  assert.throws(() => createFrameScheduler32({ frameBudgetMs: 0 }).add('random', () => {}), RangeError);
  assert.throws(() => createFrameScheduler32({ frameBudgetMs: 0 }).add('hz:4', null), TypeError);
  const errors = [];
  const scheduler = createFrameScheduler32({
    now: () => clock.now(), frameBudgetMs: 0,
    onError: (error, info) => errors.push([info.level, error.message])
  });
  let good = 0;
  scheduler.add('every-frame', () => { throw new Error('hỏng'); });
  scheduler.add('every-frame', () => { good++; });
  runner(scheduler, clock)(0);
  assert.equal(good, 1);
  assert.deepEqual(errors, [['every-frame', 'hỏng']]);
});

test('scheduler dùng chung: một instance, gắn global cho module không import', () => {
  const a = getSharedFrameScheduler32();
  const b = getSharedFrameScheduler32();
  assert.equal(a, b);
  assert.equal(globalThis.__smtfFrameScheduler32, a);
  const clock = fakeClock();
  a.configure({ now: () => clock.now(), frameBudgetMs: 0 });
  let runs = 0;
  const off = a.add('every-frame', () => { runs++; });
  runner(a, clock)(0);
  off();
  assert.equal(runs, 1);
  a.dispose();
  assert.equal(globalThis.__smtfFrameScheduler32, null);
  const c = getSharedFrameScheduler32();
  assert.notEqual(c, a);
  c.dispose();
});
