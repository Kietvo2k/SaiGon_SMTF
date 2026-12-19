// Khe cắm mô hình nhận diện (PLAN-2026-12 §8, đặc tả AI-01/INTEG-01, lát M4-MODEL-SLOT).
// Tệp này thuần TypeScript, không phụ thuộc DOM hay onnxruntime: Node chạy trực tiếp bằng
// type stripping (Node >= 24) để test decode, NMS, letterbox và xử lý manifest sai.
// - Hậu xử lý YOLOX / YOLOv8 / YOLO11, NMS theo lớp, gỡ letterbox về toạ độ chuẩn hoá ảnh gốc.
// - Tiền xử lý ảnh RGBA/RGB sang tensor đầu vào (letterbox + chuẩn hoá).
// - Kiểm manifest không cần thư viện schema.
// - Client Web Worker `createWorkerDetector` (onnx-worker.ts chạy ONNX Runtime Web WASM).

export type InputLayout = 'NCHW' | 'NHWC';
export type OutputFormat = 'yolox' | 'yolov8' | 'yolo11';

export interface NormalizationSpec {
  scale: number;
  mean: [number, number, number];
  std: [number, number, number];
}

export interface LetterboxSpec {
  enabled: boolean;
  padValue: number;
  center?: boolean;
}

export interface InputSpec {
  width: number;
  height: number;
  layout: InputLayout;
  normalization: NormalizationSpec;
  letterbox: LetterboxSpec;
}

export interface ClassSpec {
  index: number;
  name: string;
  /** Mã loại xe trong shared/catalog; null = lớp không phải xe, bị bỏ khi lọc nhãn. */
  catalog: string | null;
}

export interface OutputSpec {
  format: OutputFormat;
  strides?: number[];
  inputName?: string;
  outputName?: string;
}

export interface ModelManifest {
  name: string;
  version: string;
  task: 'detect';
  input: InputSpec;
  classes: ClassSpec[];
  output: OutputSpec;
  sha256: string;
  license: string;
  source: string;
  trainedBy: string;
}

/** Ảnh đầu vào: `ImageData` của trình duyệt (RGBA) hoặc mảng RGB. `channels` suy ra từ độ dài nếu bỏ trống. */
export interface ImageInput {
  data: Uint8ClampedArray | Uint8Array | number[];
  width: number;
  height: number;
  channels?: number;
}

export interface Box {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** Hộp chuẩn hoá trong ảnh gốc: x, y, w, h ∈ [0, 1]. */
export interface NormalizedBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Detection {
  /** Mã loại xe trong shared/catalog (ví dụ car, motorbike, bus, truck). */
  label: string;
  score: number;
  frameId: string;
  box: NormalizedBox;
}

/**
 * ok: có phát hiện; empty: ảnh hợp lệ nhưng 0 phát hiện (không phải lỗi);
 * dropped: khung cũ bị bỏ vì khung mới hơn đã tới.
 */
export type DetectionStatus = 'ok' | 'empty' | 'dropped';

export interface DetectionResult {
  frameId: string;
  status: DetectionStatus;
  detections: Detection[];
  timingMs: number;
}

export interface DetectOptions {
  frameId?: string;
}

export interface Detector {
  load(manifest: ModelManifest, bytes: ArrayBuffer | Uint8Array): Promise<void>;
  detect(imageData: ImageInput, options?: DetectOptions): Promise<DetectionResult>;
  dispose(): void;
}

export type DetectorErrorCode =
  | 'MODEL_MISSING'
  | 'BAD_MANIFEST'
  | 'BAD_IMAGE'
  | 'BAD_OUTPUT'
  | 'NOT_LOADED'
  | 'TIMEOUT'
  | 'WORKER_ERROR';

export class DetectorError extends Error {
  code: DetectorErrorCode;

  constructor(code: DetectorErrorCode, message: string) {
    super(message);
    this.name = 'DetectorError';
    this.code = code;
  }
}

// ---------------------------------------------------------------- kiểm manifest

const CATALOG_CODE = /^[a-z][a-z0-9_-]*$/;
const MODEL_NAME = /^[a-z0-9][a-z0-9._-]*$/;
const SHA256 = /^[0-9a-f]{64}$/;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isInt = (value: unknown, min: number, max: number): value is number =>
  Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
const isTriple = (value: unknown): value is [number, number, number] =>
  Array.isArray(value) && value.length === 3 && value.every(isFiniteNumber);

/** Trả danh sách lỗi (rỗng = hợp lệ). Không ném lỗi. */
export function validateManifest(value: unknown): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!isObject(value)) return { ok: false, errors: ['manifest phải là đối tượng JSON'] };

  if (typeof value.name !== 'string' || !MODEL_NAME.test(value.name)) {
    errors.push('name phải là chuỗi chữ thường [a-z0-9._-], bắt đầu bằng chữ/số');
  }
  if (!isText(value.version)) errors.push('version phải là chuỗi không rỗng');
  if (value.task !== 'detect') errors.push('task phải là "detect"');

  const input = value.input;
  if (!isObject(input)) {
    errors.push('input phải là đối tượng');
  } else {
    if (!isInt(input.width, 32, 4096)) errors.push('input.width phải là số nguyên 32..4096');
    if (!isInt(input.height, 32, 4096)) errors.push('input.height phải là số nguyên 32..4096');
    if (input.layout !== 'NCHW' && input.layout !== 'NHWC') errors.push('input.layout phải là "NCHW" hoặc "NHWC"');
    const norm = input.normalization;
    if (!isObject(norm)) {
      errors.push('input.normalization phải là đối tượng');
    } else {
      if (!isFiniteNumber(norm.scale) || norm.scale <= 0) errors.push('input.normalization.scale phải là số dương hữu hạn');
      if (!isTriple(norm.mean)) errors.push('input.normalization.mean phải là mảng 3 số hữu hạn');
      if (!isTriple(norm.std)) errors.push('input.normalization.std phải là mảng 3 số hữu hạn');
      else if ((norm.std as number[]).some(v => !(v > 0))) errors.push('input.normalization.std phải là số dương');
    }
    const lb = input.letterbox;
    if (!isObject(lb)) {
      errors.push('input.letterbox phải là đối tượng');
    } else {
      if (typeof lb.enabled !== 'boolean') errors.push('input.letterbox.enabled phải là boolean');
      if (!isFiniteNumber(lb.padValue) || lb.padValue < 0 || lb.padValue > 255) {
        errors.push('input.letterbox.padValue phải nằm trong 0..255');
      }
      if (lb.center !== undefined && typeof lb.center !== 'boolean') errors.push('input.letterbox.center phải là boolean');
    }
  }

  const classes = value.classes;
  if (!Array.isArray(classes) || classes.length === 0) {
    errors.push('classes phải là mảng không rỗng');
  } else {
    const seen = new Set<number>();
    classes.forEach((entry, position) => {
      if (!isObject(entry)) {
        errors.push(`classes[${position}] phải là đối tượng`);
        return;
      }
      if (!isInt(entry.index, 0, 100000)) {
        errors.push(`classes[${position}].index phải là số nguyên không âm`);
      } else {
        if (seen.has(entry.index)) errors.push(`classes[${position}].index ${entry.index} bị trùng`);
        seen.add(entry.index);
        if (entry.index !== position) errors.push(`classes[${position}].index phải liền mạch từ 0 (là ${entry.index})`);
      }
      if (!isText(entry.name)) errors.push(`classes[${position}].name phải là chuỗi không rỗng`);
      if (entry.catalog !== null) {
        if (typeof entry.catalog !== 'string' || !CATALOG_CODE.test(entry.catalog)) {
          errors.push(`classes[${position}].catalog phải là mã chữ thường trong catalog hoặc null`);
        }
      }
    });
  }

  const output = value.output;
  if (!isObject(output)) {
    errors.push('output phải là đối tượng');
  } else {
    if (output.format !== 'yolox' && output.format !== 'yolov8' && output.format !== 'yolo11') {
      errors.push('output.format phải là "yolox", "yolov8" hoặc "yolo11"');
    }
    if (output.strides !== undefined) {
      if (!Array.isArray(output.strides) || output.strides.length === 0
        || !output.strides.every(s => isInt(s, 1, 1024))) {
        errors.push('output.strides phải là mảng số nguyên dương');
      }
    }
    if (output.inputName !== undefined && !isText(output.inputName)) errors.push('output.inputName phải là chuỗi không rỗng');
    if (output.outputName !== undefined && !isText(output.outputName)) errors.push('output.outputName phải là chuỗi không rỗng');
  }

  if (typeof value.sha256 !== 'string' || !SHA256.test(value.sha256)) {
    errors.push('sha256 phải là 64 ký tự hex chữ thường');
  }
  if (!isText(value.license)) errors.push('license phải là chuỗi không rỗng');
  if (!isText(value.source)) errors.push('source phải là chuỗi không rỗng');
  if (!isText(value.trainedBy)) errors.push('trainedBy phải là chuỗi không rỗng');

  return { ok: errors.length === 0, errors };
}

/** Ném DetectorError('BAD_MANIFEST') kèm danh sách lỗi nếu manifest không hợp lệ. */
export function assertValidManifest(value: unknown): ModelManifest {
  const result = validateManifest(value);
  if (!result.ok) {
    throw new DetectorError('BAD_MANIFEST', `Manifest không hợp lệ: ${result.errors.join('; ')}`);
  }
  return value as ModelManifest;
}

// ---------------------------------------------------------------- letterbox

/** Phép biến đổi giữa ảnh gốc và tensor đầu vào (kể cả khi letterbox tắt). */
export interface InputTransform {
  inputWidth: number;
  inputHeight: number;
  originalWidth: number;
  originalHeight: number;
  scaleX: number;
  scaleY: number;
  padX: number;
  padY: number;
  resizedWidth: number;
  resizedHeight: number;
  letterboxed: boolean;
}

export function computeInputTransform(originalWidth: number, originalHeight: number, input: InputSpec): InputTransform {
  if (!(originalWidth > 0) || !(originalHeight > 0)) {
    throw new DetectorError('BAD_IMAGE', `Kích thước ảnh không hợp lệ: ${originalWidth}×${originalHeight}.`);
  }
  const iw = input.width;
  const ih = input.height;
  if (input.letterbox.enabled) {
    const scale = Math.min(iw / originalWidth, ih / originalHeight);
    const resizedWidth = Math.max(1, Math.min(iw, Math.round(originalWidth * scale)));
    const resizedHeight = Math.max(1, Math.min(ih, Math.round(originalHeight * scale)));
    const center = input.letterbox.center !== false;
    const padX = center ? Math.floor((iw - resizedWidth) / 2) : 0;
    const padY = center ? Math.floor((ih - resizedHeight) / 2) : 0;
    return {
      inputWidth: iw,
      inputHeight: ih,
      originalWidth,
      originalHeight,
      scaleX: scale,
      scaleY: scale,
      padX,
      padY,
      resizedWidth,
      resizedHeight,
      letterboxed: true,
    };
  }
  return {
    inputWidth: iw,
    inputHeight: ih,
    originalWidth,
    originalHeight,
    scaleX: iw / originalWidth,
    scaleY: ih / originalHeight,
    padX: 0,
    padY: 0,
    resizedWidth: iw,
    resizedHeight: ih,
    letterboxed: false,
  };
}

const clamp01 = (value: number): number => (value < 0 ? 0 : value > 1 ? 1 : value);

/** Gỡ letterbox: hộp theo pixel đầu vào (đã letterbox) → hộp chuẩn hoá 0..1 trong ảnh gốc. */
export function unletterboxBox(box: Box, transform: InputTransform): Box {
  const x1 = ((box.x1 - transform.padX) / transform.scaleX) / transform.originalWidth;
  const y1 = ((box.y1 - transform.padY) / transform.scaleY) / transform.originalHeight;
  const x2 = ((box.x2 - transform.padX) / transform.scaleX) / transform.originalWidth;
  const y2 = ((box.y2 - transform.padY) / transform.scaleY) / transform.originalHeight;
  return {
    x1: clamp01(Math.min(x1, x2)),
    y1: clamp01(Math.min(y1, y2)),
    x2: clamp01(Math.max(x1, x2)),
    y2: clamp01(Math.max(y1, y2)),
  };
}

// ---------------------------------------------------------------- decode đầu ra

export interface DecodedCandidate {
  /** Hộp theo pixel đầu vào (hệ toạ độ đã letterbox/co giãn của mô hình). */
  box: Box;
  score: number;
  classIndex: number;
}

export interface DecodeOptions {
  inputWidth: number;
  inputHeight: number;
  numClasses: number;
  strides?: number[];
  scoreThreshold?: number;
}

function lastTwoDims(dims: number[]): [number, number] {
  if (!Array.isArray(dims) || dims.length < 2) {
    throw new DetectorError('BAD_OUTPUT', `Tensor đầu ra cần ít nhất 2 chiều, nhận ${JSON.stringify(dims)}.`);
  }
  return [dims[dims.length - 2], dims[dims.length - 1]];
}

/**
 * YOLOX: tensor [1, N, 5 + nc] với 4 offset lưới (cx, cy, log w, log h), objectness, nc điểm lớp.
 * Score = objectness * lớp tốt nhất (YOLOX nhân sẵn trong đồ thị hoặc nhân ở đây).
 */
export function decodeYolox(data: ArrayLike<number>, dims: number[], options: DecodeOptions): DecodedCandidate[] {
  const { inputWidth, inputHeight, numClasses } = options;
  const strides = options.strides ?? [8, 16, 32];
  const threshold = options.scoreThreshold ?? 0.25;
  const [rows, cols] = lastTwoDims(dims);
  const expectedCols = 5 + numClasses;
  if (cols !== expectedCols) {
    throw new DetectorError('BAD_OUTPUT', `YOLOX cần ${expectedCols} cột (5 + ${numClasses}), nhận ${cols}.`);
  }
  let expectedRows = 0;
  for (const stride of strides) {
    expectedRows += Math.floor(inputWidth / stride) * Math.floor(inputHeight / stride);
  }
  if (rows !== expectedRows) {
    throw new DetectorError('BAD_OUTPUT', `YOLOX cần ${expectedRows} hàng cho ${inputWidth}×${inputHeight} với stride ${strides.join(',')}, nhận ${rows}.`);
  }
  if (data.length < rows * cols) {
    throw new DetectorError('BAD_OUTPUT', `Dữ liệu đầu ra thiếu: cần ${rows * cols}, nhận ${data.length}.`);
  }
  const out: DecodedCandidate[] = [];
  let row = 0;
  for (const stride of strides) {
    const gridW = Math.floor(inputWidth / stride);
    const gridH = Math.floor(inputHeight / stride);
    for (let gy = 0; gy < gridH; gy += 1) {
      for (let gx = 0; gx < gridW; gx += 1) {
        const off = row * cols;
        row += 1;
        const objectness = data[off + 4];
        if (!(objectness > 0)) continue;
        let bestClass = -1;
        let bestScore = 0;
        for (let c = 0; c < numClasses; c += 1) {
          const score = objectness * data[off + 5 + c];
          if (score > bestScore) {
            bestScore = score;
            bestClass = c;
          }
        }
        if (bestClass < 0 || bestScore < threshold) continue;
        const cx = (data[off] + gx) * stride;
        const cy = (data[off + 1] + gy) * stride;
        const w = Math.exp(data[off + 2]) * stride;
        const h = Math.exp(data[off + 3]) * stride;
        if (![cx, cy, w, h].every(Number.isFinite) || !(w > 0) || !(h > 0)) continue;
        out.push({ box: { x1: cx - w / 2, y1: cy - h / 2, x2: cx + w / 2, y2: cy + h / 2 }, score: bestScore, classIndex: bestClass });
      }
    }
  }
  return out;
}

/**
 * YOLOv8 / YOLO11: không có objectness; điểm lớp đã qua sigmoid trong đồ thị.
 * Chấp nhận cả bố cục [1, 4 + nc, N] (kênh trước, mặc định Ultralytics) và [1, N, 4 + nc].
 */
export function decodeYoloV8(data: ArrayLike<number>, dims: number[], options: DecodeOptions): DecodedCandidate[] {
  const { numClasses } = options;
  const threshold = options.scoreThreshold ?? 0.25;
  const channels = 4 + numClasses;
  const [a, b] = lastTwoDims(dims);
  let channelFirst: boolean;
  let anchors: number;
  if (a === channels && b === channels) {
    channelFirst = true;
    anchors = b;
  } else if (a === channels) {
    channelFirst = true;
    anchors = b;
  } else if (b === channels) {
    channelFirst = false;
    anchors = a;
  } else {
    throw new DetectorError('BAD_OUTPUT', `YOLOv8/11 cần một chiều bằng ${channels} (4 + ${numClasses}), nhận ${JSON.stringify(dims)}.`);
  }
  if (data.length < channels * anchors) {
    throw new DetectorError('BAD_OUTPUT', `Dữ liệu đầu ra thiếu: cần ${channels * anchors}, nhận ${data.length}.`);
  }
  const valueAt = channelFirst
    ? (channel: number, anchor: number) => data[channel * anchors + anchor]
    : (channel: number, anchor: number) => data[anchor * channels + channel];
  const out: DecodedCandidate[] = [];
  for (let i = 0; i < anchors; i += 1) {
    let bestClass = -1;
    let bestScore = 0;
    for (let c = 0; c < numClasses; c += 1) {
      const score = valueAt(4 + c, i);
      if (score > bestScore) {
        bestScore = score;
        bestClass = c;
      }
    }
    if (bestClass < 0 || bestScore < threshold) continue;
    const cx = valueAt(0, i);
    const cy = valueAt(1, i);
    const w = valueAt(2, i);
    const h = valueAt(3, i);
    if (![cx, cy, w, h].every(Number.isFinite) || !(w > 0) || !(h > 0)) continue;
    out.push({ box: { x1: cx - w / 2, y1: cy - h / 2, x2: cx + w / 2, y2: cy + h / 2 }, score: bestScore, classIndex: bestClass });
  }
  return out;
}

// ---------------------------------------------------------------- NMS

export interface NmsInput extends Box {
  score: number;
  label: string;
}

export function iou(a: Box, b: Box): number {
  const ix1 = Math.max(a.x1, b.x1);
  const iy1 = Math.max(a.y1, b.y1);
  const ix2 = Math.min(a.x2, b.x2);
  const iy2 = Math.min(a.y2, b.y2);
  const iw = ix2 - ix1;
  const ih = iy2 - iy1;
  if (!(iw > 0) || !(ih > 0)) return 0;
  const inter = iw * ih;
  const areaA = Math.max(0, a.x2 - a.x1) * Math.max(0, a.y2 - a.y1);
  const areaB = Math.max(0, b.x2 - b.x1) * Math.max(0, b.y2 - b.y1);
  const union = areaA + areaB - inter;
  return union > 0 ? inter / union : 0;
}

/** NMS theo lớp: chỉ triệt tiêu hộp cùng `label` có IoU > ngưỡng; thứ tự theo score giảm dần. */
export function nms<T extends NmsInput>(boxes: T[], iouThreshold = 0.45): T[] {
  const ordered = boxes
    .map((box, index) => ({ box, index }))
    .sort((left, right) => right.box.score - left.box.score || left.index - right.index);
  const kept: T[] = [];
  const keptByLabel = new Map<string, T[]>();
  for (const { box } of ordered) {
    const sameLabel = keptByLabel.get(box.label) ?? [];
    if (sameLabel.some(other => iou(other, box) > iouThreshold)) continue;
    sameLabel.push(box);
    keptByLabel.set(box.label, sameLabel);
    kept.push(box);
  }
  return kept;
}

// ---------------------------------------------------------------- hậu xử lý đầy đủ

export interface TensorOutput {
  data: ArrayLike<number>;
  dims: number[];
}

export interface PostProcessMeta {
  originalWidth: number;
  originalHeight: number;
  frameId?: string;
  transform?: InputTransform;
}

export interface PostProcessOptions {
  scoreThreshold?: number;
  iouThreshold?: number;
  maxDetections?: number;
}

function clampBoxToInput(box: Box, width: number, height: number): Box {
  return {
    x1: Math.max(0, Math.min(width, box.x1)),
    y1: Math.max(0, Math.min(height, box.y1)),
    x2: Math.max(0, Math.min(width, box.x2)),
    y2: Math.max(0, Math.min(height, box.y2)),
  };
}

/**
 * Đầu ra tensor thô → hộp chuẩn hoá trong ảnh gốc, đã lọc theo ánh xạ catalog và NMS.
 * Trả mảng rỗng khi không có hộp nào vượt ngưỡng (trạng thái "empty", không phải lỗi).
 */
export function postProcess(
  manifest: ModelManifest,
  output: TensorOutput,
  meta: PostProcessMeta,
  options: PostProcessOptions = {},
): Detection[] {
  if (manifest.task !== 'detect') {
    throw new DetectorError('BAD_MANIFEST', `Tác vụ không hỗ trợ: ${String(manifest.task)}.`);
  }
  const transform = meta.transform
    ?? computeInputTransform(meta.originalWidth, meta.originalHeight, manifest.input);
  const numClasses = manifest.classes.length;
  const decodeOptions: DecodeOptions = {
    inputWidth: manifest.input.width,
    inputHeight: manifest.input.height,
    numClasses,
    strides: manifest.output.strides,
    scoreThreshold: options.scoreThreshold ?? 0.25,
  };
  let candidates: DecodedCandidate[];
  if (manifest.output.format === 'yolox') {
    candidates = decodeYolox(output.data, output.dims, decodeOptions);
  } else {
    candidates = decodeYoloV8(output.data, output.dims, decodeOptions);
  }
  const catalogByClass: (string | null)[] = manifest.classes.map(entry => entry.catalog);
  const labeled: NmsInput[] = [];
  for (const candidate of candidates) {
    const label = catalogByClass[candidate.classIndex] ?? null;
    if (label === null) continue;
    const box = clampBoxToInput(candidate.box, transform.inputWidth, transform.inputHeight);
    if (!(box.x2 > box.x1) || !(box.y2 > box.y1)) continue;
    labeled.push({ ...box, score: candidate.score, label });
  }
  const kept = nms(labeled, options.iouThreshold ?? 0.45);
  const limited = options.maxDetections !== undefined && options.maxDetections >= 0
    ? kept.slice(0, options.maxDetections)
    : kept;
  const frameId = meta.frameId ?? '';
  const detections: Detection[] = [];
  for (const item of limited) {
    const normalized = unletterboxBox(item, transform);
    const w = normalized.x2 - normalized.x1;
    const h = normalized.y2 - normalized.y1;
    if (!(w > 0) || !(h > 0)) continue;
    detections.push({
      label: item.label,
      score: item.score,
      frameId,
      box: { x: normalized.x1, y: normalized.y1, w, h },
    });
  }
  return detections;
}

// ---------------------------------------------------------------- tiền xử lý

export interface PreprocessResult {
  data: Float32Array;
  dims: [number, number, number, number];
  transform: InputTransform;
}

function channelsOf(image: ImageInput): 3 | 4 {
  const { data, width, height } = image;
  const pixels = width * height;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new DetectorError('BAD_IMAGE', `Kích thước ảnh không hợp lệ: ${width}×${height}.`);
  }
  const channels = image.channels ?? (data.length === pixels * 4 ? 4 : data.length === pixels * 3 ? 3 : 0);
  if (channels !== 3 && channels !== 4) {
    throw new DetectorError('BAD_IMAGE', `Số kênh ảnh phải là 3 (RGB) hoặc 4 (RGBA), nhận ${String(image.channels)}.`);
  }
  if (data.length !== pixels * channels) {
    throw new DetectorError('BAD_IMAGE', `Dữ liệu ảnh dài ${data.length}, cần ${pixels * channels} cho ${width}×${height}×${channels}.`);
  }
  return channels;
}

/** Ảnh RGBA/RGB → Float32Array đầu vào mô hình (letterbox/co giãn + chuẩn hoá theo manifest). */
export function preprocessImage(image: ImageInput, input: InputSpec): PreprocessResult {
  const channels = channelsOf(image);
  const transform = computeInputTransform(image.width, image.height, input);
  const { inputWidth, inputHeight, padX, padY, resizedWidth, resizedHeight } = transform;
  const { scale, mean, std } = input.normalization;
  const normalize = (value: number, channel: number): number =>
    ((value - mean[channel]) / std[channel]) * scale;
  const src = image.data;
  const srcW = image.width;
  const srcH = image.height;
  const sample = (sx: number, sy: number, channel: number): number => {
    const cx = sx < 0 ? 0 : sx > srcW - 1 ? srcW - 1 : sx;
    const cy = sy < 0 ? 0 : sy > srcH - 1 ? srcH - 1 : sy;
    const x0 = Math.floor(cx);
    const y0 = Math.floor(cy);
    const x1 = Math.min(srcW - 1, x0 + 1);
    const y1 = Math.min(srcH - 1, y0 + 1);
    const fx = cx - x0;
    const fy = cy - y0;
    const at = (x: number, y: number): number => src[(y * srcW + x) * channels + channel];
    const top = at(x0, y0) * (1 - fx) + at(x1, y0) * fx;
    const bottom = at(x0, y1) * (1 - fx) + at(x1, y1) * fx;
    return top * (1 - fy) + bottom * fy;
  };
  const nchw = input.layout === 'NCHW';
  const plane = inputWidth * inputHeight;
  const out = new Float32Array(plane * 3);
  const write = (x: number, y: number, channel: number, value: number): void => {
    if (nchw) out[channel * plane + y * inputWidth + x] = value;
    else out[(y * inputWidth + x) * 3 + channel] = value;
  };
  // Lấp viền đệm bằng padValue trước.
  const pad = [normalize(input.letterbox.padValue, 0), normalize(input.letterbox.padValue, 1), normalize(input.letterbox.padValue, 2)];
  for (let y = 0; y < inputHeight; y += 1) {
    for (let x = 0; x < inputWidth; x += 1) {
      write(x, y, 0, pad[0]);
      write(x, y, 1, pad[1]);
      write(x, y, 2, pad[2]);
    }
  }
  const ratioX = srcW / resizedWidth;
  const ratioY = srcH / resizedHeight;
  for (let y = 0; y < resizedHeight; y += 1) {
    const sy = (y + 0.5) * ratioY - 0.5;
    for (let x = 0; x < resizedWidth; x += 1) {
      const sx = (x + 0.5) * ratioX - 0.5;
      for (let c = 0; c < 3; c += 1) {
        write(padX + x, padY + y, c, normalize(sample(sx, sy, c), c));
      }
    }
  }
  const dims: [number, number, number, number] = nchw
    ? [1, 3, inputHeight, inputWidth]
    : [1, inputHeight, inputWidth, 3];
  return { data: out, dims, transform };
}

// ---------------------------------------------------------------- client Web Worker

export interface WorkerRequestMessages {
  type: 'load';
  manifest: ModelManifest;
  bytes: Uint8Array;
  options?: { wasmPaths?: string | string[]; numThreads?: number };
}
export interface WorkerDetectMessage {
  type: 'detect';
  id: number;
  frameId: string;
  image: { data: Uint8ClampedArray; width: number; height: number };
  scoreThreshold?: number;
  iouThreshold?: number;
}
export interface WorkerDisposeMessage {
  type: 'dispose';
}
export type WorkerRequest = WorkerRequestMessages | WorkerDetectMessage | WorkerDisposeMessage;

export interface WorkerReadyMessage { type: 'ready' }
export interface WorkerLoadErrorMessage { type: 'load-error'; code?: DetectorErrorCode; message: string }
export interface WorkerResultMessage {
  type: 'result';
  id: number;
  frameId: string;
  status: DetectionStatus;
  detections: Detection[];
  timingMs: number;
}
export interface WorkerDetectErrorMessage {
  type: 'detect-error';
  id: number;
  code?: DetectorErrorCode;
  message: string;
}
export type WorkerResponse = WorkerReadyMessage | WorkerLoadErrorMessage | WorkerResultMessage | WorkerDetectErrorMessage | { type: 'pong' };

export interface WorkerLike {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  terminate?(): void;
  onmessage: ((event: { data: WorkerResponse }) => void) | null;
  onerror: ((event: { message?: string; error?: unknown }) => void) | null;
}

export interface WorkerDetectorOptions {
  createWorker?: () => WorkerLike;
  timeoutMs?: number;
  loadTimeoutMs?: number;
  /** Chuyển nguyên văn cho worker khi nạp mô hình (đường dẫn tệp .wasm của onnxruntime-web). */
  wasmPaths?: string | string[];
  numThreads?: number;
}

interface PendingDetect {
  id: number;
  frameId: string;
  resolve: (result: DetectionResult) => void;
  reject: (error: DetectorError) => void;
  timer: ReturnType<typeof setTimeout>;
}

const droppedResult = (frameId: string): DetectionResult => ({
  frameId,
  status: 'dropped',
  detections: [],
  timingMs: 0,
});

const byteLengthOf = (bytes: ArrayBuffer | Uint8Array | null | undefined): number => {
  if (!bytes) return 0;
  if (bytes instanceof Uint8Array) return bytes.byteLength;
  if (bytes instanceof ArrayBuffer) return bytes.byteLength;
  return 0;
};

const copyBytes = (bytes: ArrayBuffer | Uint8Array): Uint8Array => {
  if (bytes instanceof Uint8Array) return bytes.slice();
  return new Uint8Array(bytes.slice(0));
};

function defaultCreateWorker(): WorkerLike {
  const Ctor = (globalThis as { Worker?: new (url: URL, options?: { type?: string }) => WorkerLike }).Worker;
  if (typeof Ctor !== 'function') {
    throw new DetectorError('WORKER_ERROR', 'Môi trường không có Web Worker (cần trình duyệt).');
  }
  return new Ctor(new URL('./onnx-worker.ts', import.meta.url), { type: 'module' });
}

/**
 * Detector chạy ONNX Runtime Web trong Web Worker.
 * Mỗi lúc chỉ một inference: khung mới tới thì khung đang chờ bị trả về status 'dropped'.
 * Thiếu bytes mô hình → MODEL_MISSING; quá giờ → TIMEOUT; worker lỗi/đóng → WORKER_ERROR;
 * 0 phát hiện là kết quả hợp lệ status 'empty'.
 */
export function createWorkerDetector(options: WorkerDetectorOptions = {}): Detector {
  const timeoutMs = options.timeoutMs ?? 5000;
  const loadTimeoutMs = options.loadTimeoutMs ?? 15000;
  let worker: WorkerLike | null = null;
  let loaded = false;
  let nextId = 1;
  let pending: PendingDetect | null = null;
  let loadPending: { resolve: () => void; reject: (error: DetectorError) => void; timer: ReturnType<typeof setTimeout> } | null = null;
  let fatal: DetectorError | null = null;

  const failAll = (error: DetectorError): void => {
    fatal = error;
    if (loadPending) {
      const current = loadPending;
      loadPending = null;
      clearTimeout(current.timer);
      current.reject(error);
    }
    if (pending) {
      const current = pending;
      pending = null;
      clearTimeout(current.timer);
      current.reject(error);
    }
  };

  const onMessage = (event: { data: WorkerResponse }): void => {
    const message = event?.data;
    if (!message || typeof message !== 'object') return;
    if (message.type === 'ready') {
      if (loadPending) {
        const current = loadPending;
        loadPending = null;
        clearTimeout(current.timer);
        loaded = true;
        current.resolve();
      }
      return;
    }
    if (message.type === 'load-error') {
      if (loadPending) {
        const current = loadPending;
        loadPending = null;
        clearTimeout(current.timer);
        current.reject(new DetectorError(message.code ?? 'WORKER_ERROR', message.message || 'Worker không nạp được mô hình.'));
      }
      return;
    }
    if (message.type === 'result') {
      if (pending && pending.id === message.id) {
        const current = pending;
        pending = null;
        clearTimeout(current.timer);
        current.resolve({
          frameId: message.frameId,
          status: message.status,
          detections: message.detections ?? [],
          timingMs: message.timingMs,
        });
      }
      return;
    }
    if (message.type === 'detect-error') {
      if (pending && pending.id === message.id) {
        const current = pending;
        pending = null;
        clearTimeout(current.timer);
        current.reject(new DetectorError(message.code ?? 'WORKER_ERROR', message.message || 'Worker báo lỗi nhận diện.'));
      }
    }
  };

  const onError = (event: { message?: string; error?: unknown }): void => {
    const detail = event?.message || (event?.error instanceof Error ? event.error.message : '') || 'không rõ';
    failAll(new DetectorError('WORKER_ERROR', `Worker lỗi: ${detail}.`));
  };

  const closeWorker = (): void => {
    if (!worker) return;
    const current = worker;
    worker = null;
    current.onmessage = null;
    current.onerror = null;
    try {
      current.postMessage({ type: 'dispose' } satisfies WorkerDisposeMessage);
    } catch {
      // bỏ qua: worker có thể đã chết
    }
    try {
      current.terminate?.();
    } catch {
      // bỏ qua
    }
  };

  return {
    async load(manifest: ModelManifest, bytes: ArrayBuffer | Uint8Array): Promise<void> {
      const checked = assertValidManifest(manifest);
      if (byteLengthOf(bytes) === 0) {
        throw new DetectorError('MODEL_MISSING', `Thiếu tệp mô hình cho ${checked.name} (model.onnx rỗng hoặc chưa tải).`);
      }
      if (pending) {
        const current = pending;
        pending = null;
        clearTimeout(current.timer);
        current.resolve(droppedResult(current.frameId));
      }
      if (loadPending) {
        const current = loadPending;
        loadPending = null;
        clearTimeout(current.timer);
        current.reject(new DetectorError('WORKER_ERROR', 'Đã bắt đầu nạp mô hình mới.'));
      }
      closeWorker();
      loaded = false;
      fatal = null;
      const createWorker = options.createWorker ?? defaultCreateWorker;
      try {
        worker = createWorker();
      } catch (error) {
        const inner = error instanceof DetectorError ? error : new DetectorError('WORKER_ERROR', `Không tạo được worker: ${(error as Error)?.message ?? error}`);
        throw inner;
      }
      worker.onmessage = onMessage;
      worker.onerror = onError;
      const payload = copyBytes(bytes);
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          if (!loadPending) return;
          loadPending = null;
          reject(new DetectorError('TIMEOUT', `Quá thời gian nạp mô hình ${loadTimeoutMs} ms.`));
        }, loadTimeoutMs);
        loadPending = { resolve, reject, timer };
        const message: WorkerRequestMessages = { type: 'load', manifest: checked, bytes: payload };
        if (options.wasmPaths !== undefined || options.numThreads !== undefined) {
          message.options = {};
          if (options.wasmPaths !== undefined) message.options.wasmPaths = options.wasmPaths;
          if (options.numThreads !== undefined) message.options.numThreads = options.numThreads;
        }
        try {
          worker?.postMessage(message, [payload.buffer]);
        } catch (error) {
          if (loadPending) {
            const current = loadPending;
            loadPending = null;
            clearTimeout(current.timer);
            current.reject(new DetectorError('WORKER_ERROR', `Không gửi được mô hình cho worker: ${(error as Error)?.message ?? error}`));
          }
        }
      });
      loaded = true;
    },

    async detect(imageData: ImageInput, detectOptions: DetectOptions = {}): Promise<DetectionResult> {
      if (fatal) throw fatal;
      if (!loaded || !worker) throw new DetectorError('NOT_LOADED', 'Chưa nạp mô hình: gọi load(manifest, bytes) trước khi detect.');
      channelsOf(imageData);
      const id = nextId;
      nextId += 1;
      const frameId = detectOptions.frameId ?? `frame-${id}`;
      if (pending) {
        const current = pending;
        pending = null;
        clearTimeout(current.timer);
        current.resolve(droppedResult(current.frameId));
      }
      const copy = imageData.data instanceof Uint8ClampedArray
        ? new Uint8ClampedArray(imageData.data)
        : new Uint8ClampedArray(imageData.data);
      return new Promise<DetectionResult>((resolve, reject) => {
        const timer = setTimeout(() => {
          if (!pending || pending.id !== id) return;
          pending = null;
          reject(new DetectorError('TIMEOUT', `Quá thời gian nhận diện ${timeoutMs} ms cho khung ${frameId}.`));
        }, timeoutMs);
        pending = { id, frameId, resolve, reject, timer };
        const message: WorkerDetectMessage = {
          type: 'detect',
          id,
          frameId,
          image: { data: copy, width: imageData.width, height: imageData.height },
        };
        try {
          worker?.postMessage(message, [copy.buffer]);
        } catch (error) {
          if (pending && pending.id === id) {
            pending = null;
            clearTimeout(timer);
            reject(new DetectorError('WORKER_ERROR', `Không gửi được khung cho worker: ${(error as Error)?.message ?? error}`));
          }
        }
      });
    },

    dispose(): void {
      if (pending) {
        const current = pending;
        pending = null;
        clearTimeout(current.timer);
        current.resolve(droppedResult(current.frameId));
      }
      if (loadPending) {
        const current = loadPending;
        loadPending = null;
        clearTimeout(current.timer);
        current.reject(new DetectorError('WORKER_ERROR', 'Đã đóng worker.'));
      }
      closeWorker();
      loaded = false;
      fatal = null;
    },
  };
}
