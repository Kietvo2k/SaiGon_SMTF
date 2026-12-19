// Test cho resource-monitor-32.js (ngưỡng CPU 80 %, GPU 70 %, RAM 85 %, trễ 3 s / 5 s,
// cửa sổ long-task 2 s, làm nóng High 15 s và chế độ chỉ gợi ý khi chọn High thủ công).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  resourceSample32, resourceOver32, resourceUnder32, createResourceWatch32,
  RESOURCE_LIMITS_32, RESOURCE_MONITOR_KEY_32, RESOURCE_OVER_MS_32, RESOURCE_UNDER_MS_32, RESOURCE_WINDOW_MS_32
} from '../resource-monitor-32.js?v=32a';
import { installResourceMonitor32 } from '../smart-app-32.js?v=32a';

test('resourceSample32: RAM từ heap, CPU từ tổng thời lượng long-task / cửa sổ, GPU từ thời gian khung', () => {
  assert.deepEqual(resourceSample32({}), { cpuPct: 0, gpuPct: 0, ramPct: 0 });
  assert.equal(RESOURCE_WINDOW_MS_32, 2000);
  assert.equal(RESOURCE_OVER_MS_32, 3000);
  assert.equal(RESOURCE_UNDER_MS_32, 5000);
  const s = resourceSample32({ heapUsed: 850, heapLimit: 1000, longTaskMs: 800, windowMs: 2000, frameMs: 20, capFps: 30 });
  assert.ok(Math.abs(s.ramPct - 85) < 1e-9, `ram=${s.ramPct}`);
  assert.equal(s.cpuPct, 40);
  // ngân sách khung ở 30 FPS = 33,33 ms; 20 ms → 60 %.
  assert.ok(Math.abs(s.gpuPct - 60) < 1e-6, `gpu=${s.gpuPct}`);
});

test('CPU là ms bận / ms cửa sổ, không phải số long-task × 20', () => {
  // 4 long-task 50 ms trong 2 s = 200 ms bận → 10 %, không phải 4 × 20 = 80 %.
  assert.equal(resourceSample32({ longTaskMs: 200, windowMs: 2000 }).cpuPct, 10);
  // 1600/2000 = 80 % đúng bằng ngưỡng, chưa vượt.
  const atLimit = resourceSample32({ longTaskMs: 1600, windowMs: 2000 });
  assert.equal(atLimit.cpuPct, 80);
  assert.equal(resourceOver32(atLimit), false);
  assert.ok(resourceOver32(resourceSample32({ longTaskMs: 1620, windowMs: 2000 })));
  // Cửa sổ lạ → về 2000 ms; giá trị âm bị bỏ.
  assert.equal(resourceSample32({ longTaskMs: 1600, windowMs: 0 }).cpuPct, 80);
  assert.equal(resourceSample32({ longTaskMs: -50, windowMs: 2000 }).cpuPct, 0);
});

test('resourceSample32: heapLimit = 0 → RAM 0; không trần (Infinity) → GPU tham chiếu 60 Hz', () => {
  const s = resourceSample32({ heapLimit: 0, longTaskMs: 2000, frameMs: 100, capFps: 30 });
  assert.equal(s.ramPct, 0);
  assert.equal(s.cpuPct, 100);
  // 100 ms so ngân sách 33,33 ms → kẹp 100 %.
  assert.equal(s.gpuPct, 100);
  // Không trần: ngân sách tham chiếu 16,67 ms (60 Hz); 8 ms → 48 %.
  const half = resourceSample32({ frameMs: 8, capFps: Infinity });
  assert.ok(Math.abs(half.gpuPct - 48) < 1e-6, `gpu=${half.gpuPct}`);
  assert.equal(resourceSample32({ frameMs: 20, capFps: Infinity }).gpuPct, 100);
});

test('resourceOver32 / resourceUnder32 theo ngưỡng 80/70/85', () => {
  const L = RESOURCE_LIMITS_32;
  assert.equal(resourceOver32({ cpuPct: 81, gpuPct: 10, ramPct: 10 }, L), true);
  assert.equal(resourceOver32({ cpuPct: 10, gpuPct: 71, ramPct: 10 }, L), true);
  assert.equal(resourceOver32({ cpuPct: 10, gpuPct: 10, ramPct: 86 }, L), true);
  assert.equal(resourceOver32({ cpuPct: 80, gpuPct: 70, ramPct: 85 }, L), false);   // đúng bằng ngưỡng chưa phạt
  assert.equal(resourceUnder32({ cpuPct: 74, gpuPct: 64, ramPct: 80 }, L), true);
  assert.equal(resourceUnder32({ cpuPct: 76, gpuPct: 60, ramPct: 80 }, L), false);  // CPU 76 > 80−5
});

test('createResourceWatch32: vượt ngưỡng liên tục 3 s mới bật, dưới ngưỡng an toàn 5 s mới tắt', () => {
  const events = [];
  const store = { getItem: () => null, setItem: () => {} };
  const w = createResourceWatch32({
    autoPersist: store,
    onSave: () => events.push('save'), onNormal: () => events.push('normal')
  });
  const hot = { cpuPct: 90, gpuPct: 10, ramPct: 10 };
  const cool = { cpuPct: 50, gpuPct: 40, ramPct: 60 };
  const mid = { cpuPct: 78, gpuPct: 68, ramPct: 82 };   // không vượt và không an toàn → reset bộ đếm
  w.tick(hot); w.tick(hot);
  assert.equal(w.mode(), 'normal');
  assert.deepEqual(events, []);
  w.tick(hot);
  assert.equal(w.mode(), 'save');
  assert.deepEqual(events, ['save']);
  // 1 mẫu giữa chừng reset bộ đếm nhưng không tắt chế độ tiết kiệm
  w.tick(mid);
  assert.equal(w.mode(), 'save');
  w.tick(cool);
  for (let i = 0; i < 3; i++) w.tick(cool);
  assert.equal(w.mode(), 'save');
  w.tick(cool);
  assert.equal(w.mode(), 'normal');
  assert.deepEqual(events, ['save', 'normal']);
});

test('createResourceWatch32: trễ tính theo thời gian trôi qua dtMs (không cứng số mẫu)', () => {
  const w = createResourceWatch32();
  const hot = { cpuPct: 95, gpuPct: 0, ramPct: 0 };
  const cool = { cpuPct: 50, gpuPct: 40, ramPct: 60 };
  w.tick(hot, 1500);
  assert.equal(w.mode(), 'normal', 'mới 1,5 s chưa bật');
  w.tick(hot, 1500);
  assert.equal(w.mode(), 'save', 'đủ 3 s liên tục thì bật');
  w.tick(cool, 2500);
  assert.equal(w.mode(), 'save', 'mới 2,5 s an toàn chưa tắt');
  w.tick(cool, 2500);
  assert.equal(w.mode(), 'normal', 'đủ 5 s an toàn thì tắt');
});

test('createResourceWatch32: mẫu ở giữa (không vượt không an toàn) reset bộ đếm', () => {
  const w = createResourceWatch32({ autoPersist: { getItem: () => null, setItem: () => {} } });
  const hot = { cpuPct: 95, gpuPct: 0, ramPct: 0 };
  const mid = { cpuPct: 78, gpuPct: 68, ramPct: 82 };   // 78 > 75, 68 > 65 → không dưới ngưỡng
  w.tick(hot); w.tick(hot);
  w.tick(mid); w.tick(hot); w.tick(hot);   // mid reset bộ đếm → chỉ còn 2 mẫu liên tiếp, chưa đủ 3
  assert.equal(w.mode(), 'normal');
  w.tick(hot);
  assert.equal(w.mode(), 'save');
});

test('createResourceWatch32: persist ghi localStorage khi tự bật/tắt', () => {
  const saved = [];
  const store = { getItem: () => null, setItem: (k, v) => saved.push([k, v]) };
  const w = createResourceWatch32({ autoPersist: store });
  const hot = { cpuPct: 95, gpuPct: 0, ramPct: 0 };
  for (let i = 0; i < 3; i++) w.tick(hot);
  const cool = { cpuPct: 50, gpuPct: 40, ramPct: 60 };
  for (let i = 0; i < 5; i++) w.tick(cool);
  assert.deepEqual(saved, [[RESOURCE_MONITOR_KEY_32, 'true'], [RESOURCE_MONITOR_KEY_32, 'false']]);
});

test('làm nóng (isWarmup): không bật Tiết kiệm, bộ đếm reset; hết làm nóng phải đủ 3 s mới bật', () => {
  const events = [];
  let warm = true;
  const w = createResourceWatch32({
    isWarmup: () => warm,
    onSave: () => events.push('save')
  });
  const hot = { cpuPct: 95, gpuPct: 0, ramPct: 0 };
  for (let i = 0; i < 10; i++) w.tick(hot);
  assert.equal(w.mode(), 'normal');
  assert.deepEqual(events, []);
  warm = false;
  w.tick(hot); w.tick(hot);
  assert.equal(w.mode(), 'normal');
  w.tick(hot);
  assert.equal(w.mode(), 'save');
  assert.deepEqual(events, ['save']);
});

test('High thủ công (canAutoSave=false): không tự hạ, chỉ gợi ý một lần mỗi đợt vượt', () => {
  const events = [];
  const suggests = [];
  const w = createResourceWatch32({
    canAutoSave: () => false,
    onSave: () => events.push('save'),
    onSuggest: sample => suggests.push(sample)
  });
  const hot = { cpuPct: 95, gpuPct: 0, ramPct: 0 };
  const cool = { cpuPct: 50, gpuPct: 40, ramPct: 60 };
  w.tick(hot); w.tick(hot);
  assert.equal(suggests.length, 0);
  w.tick(hot);
  assert.equal(w.mode(), 'normal');
  assert.deepEqual(events, []);
  assert.equal(suggests.length, 1, 'đủ 3 s vượt thì gợi ý');
  w.tick(hot); w.tick(hot);
  assert.equal(suggests.length, 1, 'đang vượt tiếp không lặp gợi ý');
  w.tick(cool);
  for (let i = 0; i < 3; i++) w.tick(hot);
  assert.equal(suggests.length, 2, 'hết đợt rồi vượt lại thì gợi ý lại');
  assert.equal(w.mode(), 'normal');
  assert.deepEqual(events, []);
});

test('installResourceMonitor32: chưa renderer-ready là làm nóng (mọi preset); High thêm 15 s, Lite xét ngay sau ready', () => {
  let t = 0;
  let readyHandler = null;
  const eventTarget = {
    addEventListener: (type, fn) => { if (type === 'citylab:renderer-ready') readyHandler = fn; },
    removeEventListener: () => {}
  };
  let preset = 'high';
  const monitor = installResourceMonitor32({}, {
    root: null, saver: null, intervalMs: 60 * 60 * 1000, now: () => t,
    eventTarget, presetOf: () => preset, manualHigh: false
  });
  try {
    assert.equal(monitor.isWarmup(), true, 'chưa renderer-ready → làm nóng (High)');
    assert.equal(typeof readyHandler, 'function');
    readyHandler();
    t = 14999;
    assert.equal(monitor.isWarmup(), true, 'High 14,999 s sau renderer-ready vẫn làm nóng');
    t = 15000;
    assert.equal(monitor.isWarmup(), false, 'High đủ 15 s thì hết làm nóng');
    preset = 'lite';
    t = 15001;
    assert.equal(monitor.isWarmup(), false, 'Lite sau renderer-ready xét ngay');
    assert.deepEqual(monitor.stats().manualHigh, false);
  } finally {
    monitor.dispose();
  }
  // Lite chưa ready vẫn không tự bật (đang biên dịch pipeline).
  let liteReady = null;
  const liteEventTarget = { addEventListener: (type, fn) => { if (type === 'citylab:renderer-ready') liteReady = fn; }, removeEventListener: () => {} };
  const liteMonitor = installResourceMonitor32({}, {
    root: null, intervalMs: 60 * 60 * 1000, now: () => 0,
    eventTarget: liteEventTarget, presetOf: () => 'lite'
  });
  try {
    assert.equal(liteMonitor.isWarmup(), true, 'Lite trước renderer-ready vẫn đang nạp');
    liteReady();
    assert.equal(liteMonitor.isWarmup(), false, 'Lite ngay sau renderer-ready không còn làm nóng');
  } finally {
    liteMonitor.dispose();
  }
});
