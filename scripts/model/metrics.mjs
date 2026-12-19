// Chỉ số đánh giá phát hiện đối tượng thuần JS cho model:eval (M4-MODEL-SLOT).
// Hộp dạng [x1, y1, x2, y2] chuẩn hoá 0..1. Khớp theo lớp, tham lam từ điểm cao xuống.

export function boxIou(a, b) {
  const ix1 = Math.max(a[0], b[0]);
  const iy1 = Math.max(a[1], b[1]);
  const ix2 = Math.min(a[2], b[2]);
  const iy2 = Math.min(a[3], b[3]);
  const iw = ix2 - ix1;
  const ih = iy2 - iy1;
  if (!(iw > 0) || !(ih > 0)) return 0;
  const inter = iw * ih;
  const areaA = Math.max(0, a[2] - a[0]) * Math.max(0, a[3] - a[1]);
  const areaB = Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
  const union = areaA + areaB - inter;
  return union > 0 ? inter / union : 0;
}

/**
 * Khớp dự đoán với nhãn thật trong một khung hình.
 * predictions: [{ label, score, box }]; truths: [{ label, box }].
 * Trả mảng boolean tp cùng thứ tự với predictions (true = khớp hộp thật chưa bị dùng).
 */
export function matchPredictions(predictions, truths, iouThreshold = 0.5) {
  const tp = new Array(predictions.length).fill(false);
  const byLabel = new Map();
  for (const label of new Set([...truths.map(t => t.label), ...predictions.map(p => p.label)])) {
    byLabel.set(label, { truths: [], truthUsed: [], predictions: [] });
  }
  truths.forEach((truth, index) => {
    const bucket = byLabel.get(truth.label);
    bucket.truths.push(index);
    bucket.truthUsed.push(false);
  });
  predictions.forEach((prediction, index) => byLabel.get(prediction.label).predictions.push(index));
  for (const bucket of byLabel.values()) {
    if (bucket.truths.length === 0) continue;
    const ordered = [...bucket.predictions].sort((left, right) => predictions[right].score - predictions[left].score || left - right);
    for (const predIndex of ordered) {
      const prediction = predictions[predIndex];
      let bestTruth = -1;
      let bestIou = 0;
      bucket.truths.forEach((truthIndex, position) => {
        if (bucket.truthUsed[position]) return;
        const overlap = boxIou(prediction.box, truths[truthIndex].box);
        if (overlap > bestIou) {
          bestIou = overlap;
          bestTruth = position;
        }
      });
      if (bestTruth >= 0 && bestIou >= iouThreshold) {
        bucket.truthUsed[bestTruth] = true;
        tp[predIndex] = true;
      }
    }
  }
  return tp;
}

/**
 * AP@IoU theo một lớp: danh sách phát hiện [{ score, tp }] và tổng số hộp thật.
 * Nội suy mọi điểm (all-point interpolation).
 */
export function averagePrecision(detections, gtCount) {
  if (!(gtCount > 0)) return 0;
  if (detections.length === 0) return 0;
  const ordered = detections
    .map((item, index) => ({ item, index }))
    .sort((left, right) => right.item.score - left.item.score || left.index - right.index)
    .map(({ item }) => item);
  const precisions = [];
  const recalls = [];
  let tp = 0;
  ordered.forEach((item, index) => {
    if (item.tp) tp += 1;
    precisions.push(tp / (index + 1));
    recalls.push(tp / gtCount);
  });
  const envelope = new Array(precisions.length);
  let best = 0;
  for (let i = precisions.length - 1; i >= 0; i -= 1) {
    best = Math.max(best, precisions[i]);
    envelope[i] = best;
  }
  let ap = 0;
  let previousRecall = 0;
  for (let i = 0; i < ordered.length; i += 1) {
    if (recalls[i] > previousRecall) {
      ap += (recalls[i] - previousRecall) * envelope[i];
      previousRecall = recalls[i];
    }
  }
  return ap;
}

/**
 * frames: [{ predictions: [{ label, score, box }], truths: [{ label, box }] }].
 * options: { iouThreshold = 0.5, confThreshold = 0.25 }.
 * Trả { mAP50, precision, recall, apByClass, gtCount, predCount, tpCount }.
 */
export function computeMetrics(frames, options = {}) {
  const iouThreshold = options.iouThreshold ?? 0.5;
  const confThreshold = options.confThreshold ?? 0.25;
  const perClass = new Map();
  const ensure = label => {
    if (!perClass.has(label)) perClass.set(label, { gt: 0, detections: [] });
    return perClass.get(label);
  };
  let predCount = 0;
  let tpCount = 0;
  let gtTotal = 0;
  for (const frame of frames) {
    const predictions = frame.predictions ?? [];
    const truths = frame.truths ?? [];
    const tp = matchPredictions(predictions, truths, iouThreshold);
    for (const truth of truths) {
      ensure(truth.label).gt += 1;
      gtTotal += 1;
    }
    predictions.forEach((prediction, index) => {
      ensure(prediction.label).detections.push({ score: prediction.score, tp: tp[index] });
      if (prediction.score >= confThreshold) {
        predCount += 1;
        if (tp[index]) tpCount += 1;
      }
    });
  }
  const apByClass = {};
  let apSum = 0;
  let classCount = 0;
  for (const [label, bucket] of [...perClass.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (bucket.gt <= 0) continue;
    const ap = averagePrecision(bucket.detections, bucket.gt);
    apByClass[label] = { ap, gt: bucket.gt };
    apSum += ap;
    classCount += 1;
  }
  return {
    mAP50: classCount > 0 ? apSum / classCount : 0,
    precision: predCount > 0 ? tpCount / predCount : 0,
    recall: gtTotal > 0 ? tpCount / gtTotal : 0,
    apByClass,
    gtCount: gtTotal,
    predCount,
    tpCount,
  };
}
