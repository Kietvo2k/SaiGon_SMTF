// Test Node cho shared/ai/detector.ts — không cần mô hình thật hay onnxruntime (M4-MODEL-SLOT).
// Bao: manifest sai, letterbox/gỡ letterbox, decode YOLOX + YOLOv8/11, NMS, hậu xử lý,
// tiền xử lý, client worker (bỏ khung cũ, timeout, lỗi worker, thiếu mô hình, 0 phát hiện).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DetectorError,
  assertValidManifest,
  computeInputTransform,
  createWorkerDetector,
  decodeYoloV8,
  decodeYolox,
  iou,
  nms,
  postProcess,
  preprocessImage,
  unletterboxBox,
  validateManifest,
} from './detector.ts';

const close = (actual, expected, epsilon = 1e-4) => {
  assert.ok(Math.abs(actual - expected) <= epsilon, `mong ${expected}, nhận ${actual}`);
};

function makeManifest(overrides = {}) {
  const base = {
    name: 'test-model',
    version: '1.0.0',
    task: 'detect',
    input: {
      width: 64,
      height: 64,
      layout: 'NCHW',
      normalization: { scale: 1, mean: [0, 0, 0], std: [1, 1, 1] },
      letterbox: { enabled: true, padValue: 114, center: true },
    },
    classes: [
      { index: 0, name: 'person', catalog: null },
      { index: 1, name: 'car', catalog: 'car' },
    ],
    output: { format: 'yolox', strides: [8, 16, 32] },
    sha256: 'a'.repeat(64),
    license: 'Apache-2.0',
    source: 'https://example.invalid/model.onnx',
    trainedBy: 'test suite',
  };
  const merged = { ...base, ...overrides };
  return merged;
}

// ---------------------------------------------------------------- manifest

test('validateManifest chấp nhận manifest hợp lệ', () => {
  const result = validateManifest(makeManifest());
  assert.equal(result.ok, true);
  assert.deepEqual(result.errors, []);
  assert.equal(assertValidManifest(makeManifest()).name, 'test-model');
});

test('validateManifest bắt manifest sai từng trường', () => {
  const cases = [
    [{ ...makeManifest(), name: 'Tên Có Dấu' }, 'name'],
    [{ ...makeManifest(), task: 'classify' }, 'task'],
    [{ ...makeManifest(), sha256: 'A'.repeat(64) }, 'sha256'],
    [{ ...makeManifest(), license: '' }, 'license'],
    [{ ...makeManifest(), source: '' }, 'source'],
    [{ ...makeManifest(), trainedBy: '' }, 'trainedBy'],
    [{ ...makeManifest(), input: { ...makeManifest().input, width: 16 } }, 'input.width'],
    [{ ...makeManifest(), input: { ...makeManifest().input, layout: 'CHW' } }, 'input.layout'],
    [{ ...makeManifest(), input: { ...makeManifest().input, normalization: { scale: 0, mean: [0, 0, 0], std: [1, 1, 1] } } }, 'scale'],
    [{ ...makeManifest(), input: { ...makeManifest().input, normalization: { scale: 1, mean: [0, 0], std: [1, 1, 1] } } }, 'mean'],
    [{ ...makeManifest(), input: { ...makeManifest().input, normalization: { scale: 1, mean: [0, 0, 0], std: [1, 0, 1] } } }, 'std'],
    [{ ...makeManifest(), input: { ...makeManifest().input, letterbox: { enabled: 'yes', padValue: 114 } } }, 'letterbox.enabled'],
    [{ ...makeManifest(), input: { ...makeManifest().input, letterbox: { enabled: true, padValue: 300 } } }, 'padValue'],
    [{ ...makeManifest(), classes: [] }, 'classes'],
    [{ ...makeManifest(), classes: [{ index: 1, name: 'car', catalog: 'car' }] }, 'liền mạch'],
    [{ ...makeManifest(), classes: [{ index: 0, name: 'car', catalog: 'Xe Hơi' }] }, 'catalog'],
    [{ ...makeManifest(), output: { format: 'ssd' } }, 'output.format'],
    [{ ...makeManifest(), output: { format: 'yolox', strides: [0] } }, 'strides'],
    [{ ...makeManifest(), classes: null }, 'classes'],
  ];
  for (const [manifest, field] of cases) {
    const result = validateManifest(manifest);
    assert.equal(result.ok, false, `phải bắt lỗi ${field}`);
    assert.ok(result.errors.join(' ').includes(field), `thông báo lỗi phải nhắc ${field}: ${result.errors.join(' ')}`);
  }
  assert.equal(validateManifest(null).ok, false);
  assert.equal(validateManifest([]).ok, false);
});

test('assertValidManifest ném DetectorError BAD_MANIFEST', () => {
  assert.throws(
    () => assertValidManifest({ ...makeManifest(), task: 'segment' }),
    error => error instanceof DetectorError && error.code === 'BAD_MANIFEST',
  );
});

// ---------------------------------------------------------------- letterbox

test('computeInputTransform tính đúng letterbox ngang, dọc và tắt', () => {
  const input = makeManifest().input;
  const landscape = computeInputTransform(640, 480, { ...input, width: 416, height: 416 });
  close(landscape.scaleX, 0.65);
  close(landscape.scaleY, 0.65);
  assert.equal(landscape.resizedWidth, 416);
  assert.equal(landscape.resizedHeight, 312);
  assert.equal(landscape.padX, 0);
  assert.equal(landscape.padY, 52);
  assert.equal(landscape.letterboxed, true);

  const portrait = computeInputTransform(300, 500, { ...input, width: 416, height: 416 });
  close(portrait.scaleX, 416 / 500);
  assert.equal(portrait.resizedWidth, Math.round(300 * (416 / 500)));
  assert.equal(portrait.resizedHeight, 416);
  assert.equal(portrait.padX, Math.floor((416 - Math.round(300 * (416 / 500))) / 2));
  assert.equal(portrait.padY, 0);

  const stretched = computeInputTransform(640, 480, {
    ...input,
    width: 416,
    height: 416,
    letterbox: { enabled: false, padValue: 0 },
  });
  close(stretched.scaleX, 416 / 640);
  close(stretched.scaleY, 416 / 480);
  assert.equal(stretched.padX, 0);
  assert.equal(stretched.padY, 0);
  assert.equal(stretched.letterboxed, false);

  const topLeft = computeInputTransform(640, 480, {
    ...input,
    width: 416,
    height: 416,
    letterbox: { enabled: true, padValue: 114, center: false },
  });
  assert.equal(topLeft.padX, 0);
  assert.equal(topLeft.padY, 0);
});

test('unletterboxBox gỡ letterbox về toạ độ chuẩn hoá ảnh gốc và kẹp 0..1', () => {
  const input = makeManifest().input;
  const transform = computeInputTransform(640, 480, { ...input, width: 416, height: 416 });
  const full = unletterboxBox({ x1: 0, y1: 52, x2: 416, y2: 364 }, transform);
  close(full.x1, 0);
  close(full.y1, 0);
  close(full.x2, 1);
  close(full.y2, 1);
  const center = unletterboxBox({ x1: 158, y1: 158, x2: 258, y2: 258 }, transform);
  close(center.x1, 158 / 0.65 / 640);
  close(center.x2, 258 / 0.65 / 640);
  close((center.y1), (158 - 52) / 0.65 / 480);
  close((center.y2), (258 - 52) / 0.65 / 480);
  const clamped = unletterboxBox({ x1: -50, y1: -50, x2: 500, y2: 500 }, transform);
  close(clamped.x1, 0);
  close(clamped.y1, 0);
  close(clamped.x2, 1);
  close(clamped.y2, 1);
});

// ---------------------------------------------------------------- decode

test('decodeYolox giải mã lưới 8/16/32, nhân objectness với lớp, lọc ngưỡng', () => {
  const strides = [8, 16, 32];
  const rows = (8 * 8) + (4 * 4) + (2 * 2);
  const cols = 5 + 2;
  const data = new Float32Array(rows * cols);
  const write = (row, values) => {
    for (let c = 0; c < cols; c += 1) data[row * cols + c] = values[c] ?? 0;
  };
  // Lưới 8: gx=0, gy=0 → cx=(0.5+0)*8=4, cy=(0.25+0)*8=2, w=2*8=16, h=1*8=8.
  write(0, [0.5, 0.25, Math.log(2), Math.log(1), 0.8, 0.1, 0.5]);
  // Hàng dưới ngưỡng: obj 0.1 * lớp 1 = 0.1.
  write(1, [0.1, 0.1, 0, 0, 0.1, 0, 1]);
  // Lưới 16: gx=2, gy=1 → row 64 + 1*4 + 2 = 70; cx=(0.25+2)*16=36, cy=(0.5+1)*16=24.
  write(70, [0.25, 0.5, Math.log(3), Math.log(4), 0.6, 0.05, 0.9]);
  // Lưới 32: gx=0, gy=1 → row 80 + 1*2 = 82; lớp 0 (person) điểm cao.
  write(82, [0, 0, 0, 0, 0.9, 0.95, 0]);
  const decoded = decodeYolox(data, [1, rows, cols], {
    inputWidth: 64,
    inputHeight: 64,
    numClasses: 2,
    strides,
    scoreThreshold: 0.3,
  });
  assert.equal(decoded.length, 3);
  close(decoded[0].score, 0.4);
  assert.equal(decoded[0].classIndex, 1);
  close(decoded[0].box.x1, -4);
  close(decoded[0].box.y1, -2);
  close(decoded[0].box.x2, 12);
  close(decoded[0].box.y2, 6);
  close(decoded[1].score, 0.54);
  assert.equal(decoded[1].classIndex, 1);
  close(decoded[1].box.x1, 36 - 24);
  close(decoded[1].box.y1, 24 - 32);
  close(decoded[1].box.x2, 36 + 24);
  close(decoded[1].box.y2, 24 + 32);
  assert.equal(decoded[2].classIndex, 0);
  close(decoded[2].score, 0.9 * 0.95);
});

test('decodeYolox từ chối tensor sai số cột hoặc số hàng', () => {
  const options = { inputWidth: 64, inputHeight: 64, numClasses: 2, strides: [8, 16, 32] };
  assert.throws(
    () => decodeYolox(new Float32Array(84 * 6), [1, 84, 6], options),
    error => error instanceof DetectorError && error.code === 'BAD_OUTPUT',
  );
  assert.throws(
    () => decodeYolox(new Float32Array(10 * 7), [1, 10, 7], options),
    error => error instanceof DetectorError && error.code === 'BAD_OUTPUT',
  );
});

test('decodeYoloV8/YOLO11 đọc cả kênh-trước và hàng-trước, không objectness', () => {
  const channels = 4 + 2;
  const anchors = 3;
  const channelFirst = new Float32Array(channels * anchors);
  // Anchor 0: cx=32, cy=32, w=10, h=20, cls=[0.1, 0.75].
  channelFirst[0 * anchors + 0] = 32;
  channelFirst[1 * anchors + 0] = 32;
  channelFirst[2 * anchors + 0] = 10;
  channelFirst[3 * anchors + 0] = 20;
  channelFirst[4 * anchors + 0] = 0.1;
  channelFirst[5 * anchors + 0] = 0.75;
  // Anchor 1: điểm thấp, bị lọc.
  channelFirst[4 * anchors + 1] = 0.2;
  channelFirst[5 * anchors + 1] = 0.2;
  // Anchor 2: lớp 0 (person) cao.
  channelFirst[0 * anchors + 2] = 10;
  channelFirst[1 * anchors + 2] = 10;
  channelFirst[2 * anchors + 2] = 4;
  channelFirst[3 * anchors + 2] = 4;
  channelFirst[4 * anchors + 2] = 0.9;
  channelFirst[5 * anchors + 2] = 0.05;
  const options = { inputWidth: 64, inputHeight: 64, numClasses: 2, scoreThreshold: 0.3 };
  const decoded = decodeYoloV8(channelFirst, [1, channels, anchors], options);
  assert.equal(decoded.length, 2);
  close(decoded[0].score, 0.75);
  assert.equal(decoded[0].classIndex, 1);
  close(decoded[0].box.x1, 27);
  close(decoded[0].box.y1, 22);
  close(decoded[0].box.x2, 37);
  close(decoded[0].box.y2, 42);
  assert.equal(decoded[1].classIndex, 0);

  // Cùng dữ liệu xếp [1, anchors, channels] (hàng trước).
  const rowMajor = new Float32Array(anchors * channels);
  for (let anchor = 0; anchor < anchors; anchor += 1) {
    for (let channel = 0; channel < channels; channel += 1) {
      rowMajor[anchor * channels + channel] = channelFirst[channel * anchors + anchor];
    }
  }
  const decodedRow = decodeYoloV8(rowMajor, [1, anchors, channels], options);
  assert.deepEqual(decodedRow, decoded);
  assert.throws(
    () => decodeYoloV8(new Float32Array(25), [1, 5, 5], options),
    error => error instanceof DetectorError && error.code === 'BAD_OUTPUT',
  );
});

// ---------------------------------------------------------------- NMS

test('iou tính đúng giao/hợp', () => {
  close(iou({ x1: 0, y1: 0, x2: 10, y2: 10 }, { x1: 0, y1: 0, x2: 10, y2: 10 }), 1);
  close(iou({ x1: 0, y1: 0, x2: 10, y2: 10 }, { x1: 20, y1: 20, x2: 30, y2: 30 }), 0);
  close(iou({ x1: 0, y1: 0, x2: 10, y2: 10 }, { x1: 1, y1: 1, x2: 11, y2: 11 }), 81 / 119);
});

test('nms theo lớp, giữ hộp điểm cao, ổn định khi bằng điểm', () => {
  const boxes = [
    { x1: 0, y1: 0, x2: 10, y2: 10, score: 0.9, label: 'car', tag: 'a' },
    { x1: 1, y1: 1, x2: 11, y2: 11, score: 0.8, label: 'car', tag: 'b' },
    { x1: 0, y1: 0, x2: 10, y2: 10, score: 0.7, label: 'motorbike', tag: 'c' },
    { x1: 20, y1: 20, x2: 30, y2: 30, score: 0.6, label: 'car', tag: 'd' },
    { x1: 40, y1: 40, x2: 50, y2: 50, score: 0.5, label: 'car', tag: 'e1' },
    { x1: 41, y1: 41, x2: 51, y2: 51, score: 0.5, label: 'car', tag: 'e2' },
  ];
  const kept = nms(boxes, 0.45);
  assert.deepEqual(kept.map(box => box.tag), ['a', 'c', 'd', 'e1']);
  assert.equal(nms(boxes, 0.9).length, 6);
});

// ---------------------------------------------------------------- hậu xử lý

test('postProcess lọc lớp catalog, NMS, gỡ letterbox về ảnh gốc, gắn frameId', () => {
  const manifest = makeManifest();
  const rows = 84;
  const cols = 7;
  const data = new Float32Array(rows * cols);
  const write = (row, values) => {
    for (let c = 0; c < cols; c += 1) data[row * cols + c] = values[c] ?? 0;
  };
  // Một hộp car ở tâm vùng đầu vào 64×64, lưới 8: gx=4, gy=4 → center (32, 32), 16×16.
  write(4 * 8 + 4, [0, 0, Math.log(2), Math.log(2), 0.9, 0, 0.8]);
  // Hộp trùng cho car điểm thấp hơn (lưới 16, gy=1, gx=2) → bị NMS loại.
  write(64 + 1 * 4 + 2, [0, 1, 0, 0, 0.5, 0, 0.9]);
  // Người (catalog null) điểm cao → bị bỏ khỏi kết quả.
  write(0, [0.5, 0.5, Math.log(2), Math.log(2), 0.99, 0.99, 0]);
  const detections = postProcess(
    manifest,
    { data, dims: [1, rows, cols] },
    { originalWidth: 128, originalHeight: 64, frameId: 'cam-3/frame-42' },
    { scoreThreshold: 0.25, iouThreshold: 0.45 },
  );
  assert.equal(detections.length, 1);
  const [detection] = detections;
  assert.equal(detection.label, 'car');
  assert.equal(detection.frameId, 'cam-3/frame-42');
  close(detection.score, 0.72);
  // Ảnh gốc 128×64: co 0.5 → 64×32, đệm trên/dưới 16px. Hộp 24..40 → gốc x 48..80, y 16..48.
  close(detection.box.x, 48 / 128);
  close(detection.box.y, 16 / 64);
  close(detection.box.w, 32 / 128);
  close(detection.box.h, 32 / 64);
});

test('postProcess trả mảng rỗng khi tensor không có hộp nào đạt ngưỡng (0 phát hiện)', () => {
  const manifest = makeManifest();
  const data = new Float32Array(84 * 7);
  const detections = postProcess(
    manifest,
    { data, dims: [1, 84, 7] },
    { originalWidth: 64, originalHeight: 64, frameId: 'empty-1' },
  );
  assert.deepEqual(detections, []);
});

test('postProcess hỗ trợ đầu ra định dạng yolov8', () => {
  const manifest = makeManifest({ output: { format: 'yolov8' } });
  const channels = 4 + 2;
  const anchors = 2;
  const data = new Float32Array(channels * anchors);
  data[0 * anchors + 0] = 32; // cx
  data[1 * anchors + 0] = 32; // cy
  data[2 * anchors + 0] = 16; // w
  data[3 * anchors + 0] = 16; // h
  data[4 * anchors + 0] = 0.01; // person
  data[5 * anchors + 0] = 0.85; // car
  const detections = postProcess(
    manifest,
    { data, dims: [1, channels, anchors] },
    { originalWidth: 64, originalHeight: 64, frameId: 'v8' },
  );
  assert.equal(detections.length, 1);
  assert.equal(detections[0].label, 'car');
  close(detections[0].score, 0.85);
  close(detections[0].box.x, (32 - 8) / 64);
  close(detections[0].box.y, (32 - 8) / 64);
  close(detections[0].box.w, 16 / 64);
  close(detections[0].box.h, 16 / 64);
});

// ---------------------------------------------------------------- tiền xử lý

test('preprocessImage letterbox NCHW, đệm padValue đã chuẩn hoá, thứ tự kênh đúng', () => {
  const width = 4;
  const height = 2;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    rgba[i * 4] = 255;
    rgba[i * 4 + 1] = 128;
    rgba[i * 4 + 2] = 64;
    rgba[i * 4 + 3] = 255;
  }
  const input = {
    width: 4,
    height: 4,
    layout: 'NCHW',
    normalization: { scale: 1 / 255, mean: [0, 0, 0], std: [1, 1, 1] },
    letterbox: { enabled: true, padValue: 114, center: true },
  };
  const result = preprocessImage({ data: rgba, width, height }, input);
  assert.deepEqual(result.dims, [1, 3, 4, 4]);
  assert.equal(result.transform.padY, 1);
  assert.equal(result.transform.resizedWidth, 4);
  assert.equal(result.transform.resizedHeight, 2);
  const at = (c, y, x) => result.data[c * 16 + y * 4 + x];
  close(at(0, 0, 0), 114 / 255);
  close(at(1, 0, 0), 114 / 255);
  close(at(2, 0, 0), 114 / 255);
  close(at(0, 1, 0), 1);
  close(at(1, 1, 0), 128 / 255);
  close(at(2, 1, 0), 64 / 255);
  close(at(0, 2, 3), 1);
  close(at(0, 3, 3), 114 / 255);
});

test('preprocessImage NHWC, tắt letterbox và công thức chuẩn hoá (pixel-mean)/std*scale', () => {
  const rgb = new Uint8Array([12, 24, 35, 12, 24, 35, 12, 24, 35, 12, 24, 35]);
  const input = {
    width: 2,
    height: 2,
    layout: 'NHWC',
    normalization: { scale: 0.5, mean: [10, 20, 30], std: [2, 4, 5] },
    letterbox: { enabled: false, padValue: 0 },
  };
  const result = preprocessImage({ data: rgb, width: 2, height: 2, channels: 3 }, input);
  assert.deepEqual(result.dims, [1, 2, 2, 3]);
  assert.equal(result.data.length, 12);
  for (let i = 0; i < 4; i += 1) {
    close(result.data[i * 3 + 0], 0.5);
    close(result.data[i * 3 + 1], 0.5);
    close(result.data[i * 3 + 2], 0.5);
  }
});

test('preprocessImage từ chối ảnh sai kích thước hoặc số kênh', () => {
  const input = makeManifest().input;
  assert.throws(
    () => preprocessImage({ data: new Uint8ClampedArray(3), width: 2, height: 2 }, input),
    error => error instanceof DetectorError && error.code === 'BAD_IMAGE',
  );
  assert.throws(
    () => preprocessImage({ data: new Uint8ClampedArray(8), width: 0, height: 2 }, input),
    error => error instanceof DetectorError && error.code === 'BAD_IMAGE',
  );
  assert.throws(
    () => preprocessImage({ data: new Uint8Array(4), width: 2, height: 2, channels: 5 }, input),
    error => error instanceof DetectorError && error.code === 'BAD_IMAGE',
  );
});

// ---------------------------------------------------------------- client worker

class FakeWorker {
  constructor() {
    this.posted = [];
    this.terminated = false;
    this.onmessage = null;
    this.onerror = null;
  }

  postMessage(message, transfer) {
    this.posted.push({ message, transfer });
  }

  terminate() {
    this.terminated = true;
  }

  emit(data) {
    this.onmessage?.({ data });
  }

  fail(message) {
    this.onerror?.({ message });
  }

  lastDetect() {
    return [...this.posted].reverse().find(item => item.message?.type === 'detect')?.message;
  }
}

const image4x4 = () => ({ data: new Uint8ClampedArray(4 * 4 * 4), width: 4, height: 4 });

async function loadedDetector(extra = {}) {
  const workers = [];
  const detector = createWorkerDetector({
    createWorker: () => {
      const worker = new FakeWorker();
      workers.push(worker);
      return worker;
    },
    loadTimeoutMs: 200,
    timeoutMs: 200,
    ...extra,
  });
  const loading = detector.load(makeManifest(), new Uint8Array([1, 2, 3, 4]));
  const worker = workers[0];
  assert.equal(worker.posted[0].message.type, 'load');
  worker.emit({ type: 'ready' });
  await loading;
  return { detector, worker, workers };
}

test('worker client: thiếu bytes → MODEL_MISSING, manifest sai → BAD_MANIFEST, chưa load → NOT_LOADED', async () => {
  let created = 0;
  const detector = createWorkerDetector({
    createWorker: () => {
      created += 1;
      return new FakeWorker();
    },
  });
  await assert.rejects(
    detector.load(makeManifest(), new Uint8Array(0)),
    error => error instanceof DetectorError && error.code === 'MODEL_MISSING',
  );
  assert.equal(created, 0);
  await assert.rejects(
    detector.load({ ...makeManifest(), task: 'classify' }, new Uint8Array([1])),
    error => error instanceof DetectorError && error.code === 'BAD_MANIFEST',
  );
  assert.equal(created, 0);
  await assert.rejects(
    detector.detect(image4x4(), { frameId: 'f0' }),
    error => error instanceof DetectorError && error.code === 'NOT_LOADED',
  );
});

test('worker client: load gửi manifest+bytes, detect trả hộp và trạng thái empty khi 0 phát hiện', async () => {
  const { detector, worker } = await loadedDetector();
  const loadMessage = worker.posted[0].message;
  assert.equal(loadMessage.manifest.name, 'test-model');
  assert.deepEqual([...loadMessage.bytes], [1, 2, 3, 4]);

  const pending = detector.detect(image4x4(), { frameId: 'f1' });
  const message = worker.lastDetect();
  assert.equal(message.frameId, 'f1');
  assert.equal(message.image.width, 4);
  assert.equal(message.image.height, 4);
  worker.emit({
    type: 'result',
    id: message.id,
    frameId: 'f1',
    status: 'ok',
    detections: [{ label: 'car', score: 0.9, frameId: 'f1', box: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 } }],
    timingMs: 12,
  });
  const result = await pending;
  assert.equal(result.status, 'ok');
  assert.equal(result.frameId, 'f1');
  assert.equal(result.timingMs, 12);
  assert.equal(result.detections.length, 1);
  assert.equal(result.detections[0].label, 'car');

  const emptyPending = detector.detect(image4x4(), { frameId: 'f2' });
  const emptyMessage = worker.lastDetect();
  worker.emit({ type: 'result', id: emptyMessage.id, frameId: 'f2', status: 'empty', detections: [], timingMs: 3 });
  const empty = await emptyPending;
  assert.equal(empty.status, 'empty');
  assert.deepEqual(empty.detections, []);

  await assert.rejects(
    detector.detect({ data: new Uint8ClampedArray(3), width: 2, height: 2 }, { frameId: 'bad' }),
    error => error instanceof DetectorError && error.code === 'BAD_IMAGE',
  );
});

test('worker client: mỗi lúc một inference, khung mới bỏ khung cũ, bỏ qua kết quả cũ', async () => {
  const { detector, worker } = await loadedDetector();
  const first = detector.detect(image4x4(), { frameId: 'old' });
  const firstMessage = worker.lastDetect();
  const second = detector.detect(image4x4(), { frameId: 'new' });
  const secondMessage = worker.lastDetect();
  assert.equal(firstMessage.frameId, 'old');
  assert.equal(secondMessage.frameId, 'new');
  assert.notEqual(firstMessage.id, secondMessage.id);

  const firstResult = await first;
  assert.equal(firstResult.status, 'dropped');
  assert.deepEqual(firstResult.detections, []);
  assert.equal(firstResult.frameId, 'old');

  // Kết quả của khung cũ tới muộn không làm xong khung mới.
  worker.emit({ type: 'result', id: firstMessage.id, frameId: 'old', status: 'ok', detections: [], timingMs: 1 });
  worker.emit({ type: 'result', id: secondMessage.id, frameId: 'new', status: 'empty', detections: [], timingMs: 2 });
  const secondResult = await second;
  assert.equal(secondResult.frameId, 'new');
  assert.equal(secondResult.status, 'empty');
});

test('worker client: timeout nạp, timeout nhận diện, lỗi worker và lỗi phản hồi', async () => {
  // Nạp quá giờ.
  const loadWorkers = [];
  const stalled = createWorkerDetector({
    createWorker: () => {
      const worker = new FakeWorker();
      loadWorkers.push(worker);
      return worker;
    },
    loadTimeoutMs: 20,
  });
  await assert.rejects(
    stalled.load(makeManifest(), new Uint8Array([1])),
    error => error instanceof DetectorError && error.code === 'TIMEOUT',
  );

  // Nhận diện quá giờ.
  const { detector, worker } = await loadedDetector({ timeoutMs: 20 });
  await assert.rejects(detector.detect(image4x4(), { frameId: 'slow' }), error => error instanceof DetectorError && error.code === 'TIMEOUT');

  // Lỗi phản hồi từ worker.
  const pending = detector.detect(image4x4(), { frameId: 'err-msg' });
  const message = worker.lastDetect();
  worker.emit({ type: 'detect-error', id: message.id, code: 'WORKER_ERROR', message: 'wasm hỏng' });
  await assert.rejects(pending, error => error instanceof DetectorError && error.code === 'WORKER_ERROR');

  // Lỗi worker (sự kiện onerror) → mọi lần sau cũng lỗi rõ ràng cho tới khi load lại.
  const inFlight = detector.detect(image4x4(), { frameId: 'crash' });
  worker.fail('worker chết');
  await assert.rejects(inFlight, error => error instanceof DetectorError && error.code === 'WORKER_ERROR');
  await assert.rejects(detector.detect(image4x4(), { frameId: 'after-crash' }), error => error instanceof DetectorError && error.code === 'WORKER_ERROR');

  // Worker trả load-error khi nạp.
  const badWorkers = [];
  const bad = createWorkerDetector({
    createWorker: () => {
      const instance = new FakeWorker();
      badWorkers.push(instance);
      return instance;
    },
    loadTimeoutMs: 200,
  });
  const loading = bad.load(makeManifest(), new Uint8Array([9]));
  badWorkers[0].emit({ type: 'load-error', code: 'WORKER_ERROR', message: 'không khởi được WASM' });
  await assert.rejects(loading, error => error instanceof DetectorError && error.code === 'WORKER_ERROR' && error.message.includes('WASM'));
});

test('worker client: dispose dừng worker, trả khung đang chờ là dropped', async () => {
  const { detector, worker } = await loadedDetector();
  const pending = detector.detect(image4x4(), { frameId: 'pending' });
  detector.dispose();
  const result = await pending;
  assert.equal(result.status, 'dropped');
  assert.equal(worker.terminated, true);
  await assert.rejects(detector.detect(image4x4(), { frameId: 'after' }), error => error instanceof DetectorError && error.code === 'NOT_LOADED');
});
