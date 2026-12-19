// Test hàm thuần của bench-3d (không mở trình duyệt).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildUrl, DEFAULT_URL, frameStats, median, parseOptions, percentile, windowDeltas } from './bench-3d.mjs';

test('median lấy phần tử giữa hoặc trung bình hai phần tử giữa', () => {
  assert.equal(median([]), null);
  assert.equal(median([5]), 5);
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
});

test('percentile theo hạng gần nhất', () => {
  assert.equal(percentile([], 95), null);
  const values = Array.from({ length: 100 }, (_, i) => i + 1);
  assert.equal(percentile(values, 95), 95);
  assert.equal(percentile(values, 100), 100);
  assert.equal(percentile([7], 95), 7);
  assert.equal(percentile([10, 20, 30], 50), 20);
});

test('windowDeltas chỉ lấy khung trong cửa sổ và tính khoảng cách liên tiếp', () => {
  const frames = [0, 10, 20, 30, 40, 50, 60];
  assert.deepEqual(windowDeltas(frames, 15, 45), [10, 10]);
  assert.deepEqual(windowDeltas(frames, 100, 200), []);
  assert.deepEqual(windowDeltas([10, 20], 10, 20), [10]);
});

test('frameStats: FPS trung vị = 1000 / trung vị thời gian khung, đếm khung chậm > 100 ms', () => {
  const deltas = [16, 16, 16, 16, 120, 16, 16, 150, 16, 16];
  const stats = frameStats(deltas);
  assert.equal(stats.frameCount, 10);
  assert.equal(stats.medianFrameMs, 16);
  assert.equal(stats.medianFps, 62.5);
  assert.equal(stats.slowFrames, 2);
  assert.equal(stats.maxFrameMs, 150);
  // 10 mẫu: hạng gần nhất ceil(0.95·10) = 10 → phần tử lớn nhất.
  assert.equal(stats.p95FrameMs, 150);
  assert.equal(stats.slowThresholdMs, 100);
});

test('frameStats với mảng rỗng không bịa số liệu', () => {
  const stats = frameStats([]);
  assert.equal(stats.frameCount, 0);
  assert.equal(stats.medianFps, null);
  assert.equal(stats.p95FrameMs, null);
  assert.equal(stats.slowFrames, 0);
});

test('buildUrl dùng URL mặc định của trang smart khu Bắc và thêm quality khi có', () => {
  const origin = 'http://127.0.0.1:9999';
  const plain = new URL(buildUrl(origin));
  assert.equal(plain.origin, origin);
  assert.equal(plain.pathname, '/outputs/hcmc-poc/webgpu-materials-24.html');
  assert.equal(plain.searchParams.get('v'), '32a');
  assert.equal(plain.searchParams.get('app'), 'smart');
  assert.equal(plain.searchParams.get('region'), 'bac');
  assert.equal(plain.searchParams.has('quality'), false);
  assert.equal(new URL(buildUrl(origin, { quality: 'lite' })).searchParams.get('quality'), 'lite');
  assert.equal(new URL(buildUrl(origin, { url: '/outputs/hcmc-poc/x.html?a=1', quality: 'high' })).searchParams.get('a'), '1');
  assert.ok(DEFAULT_URL.startsWith('/outputs/hcmc-poc/webgpu-materials-24.html?'));
});

test('parseOptions áp mặc định theo brief và kiểm giá trị', () => {
  const defaults = parseOptions([]);
  assert.equal(defaults.width, 1920);
  assert.equal(defaults.height, 1080);
  assert.equal(defaults.warmupSec, 20);
  assert.equal(defaults.windowSec, 60);
  assert.equal(defaults.quality, null);
  assert.equal(defaults.headed, false);

  const custom = parseOptions(['--quality', 'high', '--width', '1366', '--height', '768', '--headed', '--warmup', '0']);
  assert.equal(custom.quality, 'high');
  assert.equal(custom.width, 1366);
  assert.equal(custom.height, 768);
  assert.equal(custom.warmupSec, 0);
  assert.equal(custom.headed, true);

  assert.throws(() => parseOptions(['--quality', 'ultra']), /quality/);
  assert.throws(() => parseOptions(['--width', '12.5']), /width/);
  assert.throws(() => parseOptions(['--window', '0']), /window/);
  assert.throws(() => parseOptions(['--khong-co']), /khong-co/);
});
