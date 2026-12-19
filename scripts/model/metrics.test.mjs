// Test chỉ số đánh giá và PNG thuần JS (M4-MODEL-SLOT).
import test from 'node:test';
import assert from 'node:assert/strict';
import { averagePrecision, boxIou, computeMetrics, matchPredictions } from './metrics.mjs';
import { decodePng, encodePng } from './png.mjs';

const close = (actual, expected, epsilon = 1e-6) => {
  assert.ok(Math.abs(actual - expected) <= epsilon, `mong ${expected}, nhận ${actual}`);
};

test('boxIou và matchPredictions khớp theo lớp, tham lam điểm cao', () => {
  const truth = { label: 'car', box: [0, 0, 0.5, 0.5] };
  close(boxIou([0, 0, 0.5, 0.5], [0, 0, 0.5, 0.5]), 1);
  close(boxIou([0, 0, 0.5, 0.5], [0.5, 0.5, 1, 1]), 0);
  const tp = matchPredictions(
    [
      { label: 'car', score: 0.9, box: [0, 0, 0.5, 0.5] },
      { label: 'car', score: 0.8, box: [0, 0, 0.5, 0.5] },
      { label: 'bus', score: 0.7, box: [0, 0, 0.5, 0.5] },
    ],
    [truth],
    0.5,
  );
  assert.deepEqual(tp, [true, false, false]);
  const lowIou = matchPredictions([{ label: 'car', score: 0.9, box: [0.4, 0.4, 0.9, 0.9] }], [truth], 0.5);
  assert.deepEqual(lowIou, [false]);
});

test('averagePrecision nội suy mọi điểm', () => {
  assert.equal(averagePrecision([], 1), 0);
  assert.equal(averagePrecision([{ score: 0.9, tp: true }, { score: 0.8, tp: false }], 1), 1);
  const ap = averagePrecision(
    [
      { score: 0.9, tp: true },
      { score: 0.8, tp: false },
      { score: 0.7, tp: true },
    ],
    2,
  );
  close(ap, 0.5 + 0.5 * (2 / 3));
  assert.equal(averagePrecision([{ score: 0.9, tp: false }], 0), 0);
});

test('computeMetrics mAP@0.5, precision, recall, ngưỡng tin cậy', () => {
  const frames = [
    {
      predictions: [{ label: 'car', score: 0.9, box: [0.1, 0.1, 0.5, 0.5] }],
      truths: [{ label: 'car', box: [0.1, 0.1, 0.5, 0.5] }],
    },
    {
      predictions: [],
      truths: [{ label: 'motorbike', box: [0.2, 0.2, 0.4, 0.4] }],
    },
  ];
  const perfect = computeMetrics(frames, { iouThreshold: 0.5, confThreshold: 0.25 });
  close(perfect.mAP50, 0.5); // car AP 1, motorbike AP 0
  close(perfect.precision, 1);
  close(perfect.recall, 0.5);
  assert.equal(perfect.gtCount, 2);
  assert.equal(perfect.predCount, 1);
  assert.equal(perfect.tpCount, 1);

  const none = computeMetrics([{ predictions: [], truths: [] }]);
  assert.equal(none.mAP50, 0);
  assert.equal(none.precision, 0);
  assert.equal(none.recall, 0);

  const falsePositive = computeMetrics(
    [{ predictions: [{ label: 'car', score: 0.9, box: [0, 0, 0.2, 0.2] }], truths: [] }],
    { confThreshold: 0.25 },
  );
  assert.equal(falsePositive.precision, 0);
  assert.equal(falsePositive.recall, 0);
  assert.equal(falsePositive.mAP50, 0);

  // Dự đoán dưới ngưỡng tin cậy không tính vào precision/recall nhưng vẫn vào AP.
  const belowThreshold = computeMetrics(
    [
      {
        predictions: [{ label: 'car', score: 0.2, box: [0, 0, 0.5, 0.5] }],
        truths: [{ label: 'car', box: [0, 0, 0.5, 0.5] }],
      },
    ],
    { confThreshold: 0.25 },
  );
  assert.equal(belowThreshold.predCount, 0);
  assert.equal(belowThreshold.precision, 0);
  assert.equal(belowThreshold.recall, 0);
  close(belowThreshold.mAP50, 1);
});

test('encodePng/decodePng khứ hồi điểm ảnh, từ chối tệp không phải PNG', () => {
  const width = 3;
  const height = 2;
  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0; i < width * height; i += 1) {
    rgb[i * 3] = (i * 37) % 256;
    rgb[i * 3 + 1] = (i * 71) % 256;
    rgb[i * 3 + 2] = (i * 113) % 256;
  }
  const png = encodePng(width, height, rgb);
  const decoded = decodePng(png);
  assert.equal(decoded.width, width);
  assert.equal(decoded.height, height);
  assert.equal(decoded.channels, 3);
  assert.deepEqual([...decoded.data], [...rgb]);
  assert.throws(() => decodePng(Buffer.from('không phải png')), /PNG/);
  assert.throws(() => encodePng(2, 2, new Uint8Array(3)), /RGB/);
});
