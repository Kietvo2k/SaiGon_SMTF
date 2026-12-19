#!/usr/bin/env node
// `npm run model:eval <tên>` — chấm một mô hình trong models/<tên>/ trên bộ ground truth
// độc lập models/gt/ bằng onnxruntime-node (PLAN-2026-12 §8, đặc tả AI-01/INTEG-01).
// Thiếu model.onnx: in "chưa có mô hình, xem models/README.md" và thoát mã 2.
// Có --compare <tên khác> để so hai mô hình trên cùng bộ.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { postProcess, preprocessImage, validateManifest } from '../../shared/ai/detector.ts';
import { computeMetrics } from './metrics.mjs';
import { decodePng } from './png.mjs';

export const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
export const MISSING_MODEL_MESSAGE = 'chưa có mô hình, xem models/README.md';

export const USAGE = `Cách dùng: npm run model:eval <tên> [--compare <tên khác>] [tuỳ chọn]
  <tên>               thư mục mô hình models/<tên>/ (có manifest.json và model.onnx)
  --compare <tên>     chấm thêm mô hình khác trên cùng bộ ground truth rồi so sánh
  --gt <thư mục>      bộ ground truth (mặc định models/gt)
  --models-dir <dir>  thư mục gốc các mô hình (mặc định models)
  --conf <0..1>       ngưỡng tin cậy cho precision/recall (mặc định 0.25)
  --iou <0..1>        ngưỡng IoU khớp hộp và NMS (mặc định 0.5)
  --help              in hướng dẫn này
Mã thoát: 0 xong (kể cả ground truth rỗng), 2 thiếu mô hình/manifest, 1 lỗi khác.`;

export function parseArgs(argv) {
  const result = { model: null, compare: null, gt: null, modelsDir: null, conf: 0.25, iou: 0.5, help: false };
  const needValue = (flag, index) => {
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`Thiếu giá trị cho ${flag}.`);
    return value;
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      result.help = true;
    } else if (arg === '--compare') {
      result.compare = needValue(arg, i);
      i += 1;
    } else if (arg === '--gt') {
      result.gt = needValue(arg, i);
      i += 1;
    } else if (arg === '--models-dir') {
      result.modelsDir = needValue(arg, i);
      i += 1;
    } else if (arg === '--conf') {
      result.conf = Number(needValue(arg, i));
      i += 1;
      if (!Number.isFinite(result.conf) || result.conf < 0 || result.conf > 1) throw new Error('--conf phải nằm trong 0..1.');
    } else if (arg === '--iou') {
      result.iou = Number(needValue(arg, i));
      i += 1;
      if (!Number.isFinite(result.iou) || result.iou <= 0 || result.iou > 1) throw new Error('--iou phải nằm trong (0, 1].');
    } else if (arg.startsWith('--')) {
      throw new Error(`Tuỳ chọn không hỗ trợ: ${arg}.`);
    } else if (result.model === null) {
      result.model = arg;
    } else {
      throw new Error(`Tham số thừa: ${arg}.`);
    }
  }
  return result;
}

function displayPath(path) {
  const rel = relative(repoRoot, path).split(sep).join('/');
  return rel && !rel.startsWith('..') ? rel : path;
}

function sha256File(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

/**
 * Đọc manifest và kiểm tệp model.onnx của một mô hình.
 * Trả { ok, exitCode, message } hoặc { ok: true, manifest, modelPath }.
 */
export function loadModelEntry(modelsDir, name) {
  const dir = join(modelsDir, name);
  const manifestPath = join(dir, 'manifest.json');
  const modelPath = join(dir, 'model.onnx');
  if (!existsSync(manifestPath)) {
    return {
      ok: false,
      exitCode: 2,
      message: `Mô hình ${name}: không thấy manifest ${displayPath(manifestPath)} — xem models/README.md.`,
    };
  }
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch (error) {
    return { ok: false, exitCode: 2, message: `Manifest của ${name} không phải JSON hợp lệ: ${error.message}` };
  }
  const checked = validateManifest(manifest);
  if (!checked.ok) {
    return { ok: false, exitCode: 2, message: `Manifest của ${name} không hợp lệ: ${checked.errors.join('; ')}` };
  }
  if (manifest.name !== name) {
    return { ok: false, exitCode: 2, message: `Tên trong manifest (${manifest.name}) khác tên thư mục (${name}).` };
  }
  if (!existsSync(modelPath) || statSync(modelPath).size === 0) {
    return {
      ok: false,
      exitCode: 2,
      message: `Mô hình ${name}: ${MISSING_MODEL_MESSAGE} (thiếu ${displayPath(modelPath)}).`,
    };
  }
  const actual = sha256File(modelPath);
  if (actual !== manifest.sha256) {
    return {
      ok: false,
      exitCode: 1,
      message: `Tệp ${displayPath(modelPath)} có SHA-256 ${actual}, khác manifest ${manifest.sha256} — từ chối đánh giá.`,
    };
  }
  return { ok: true, manifest, modelPath };
}

function validateTruths(boxes, file) {
  if (!Array.isArray(boxes)) throw new Error(`Nhãn ${file}: boxes phải là mảng.`);
  return boxes.map((item, index) => {
    if (typeof item !== 'object' || item === null) throw new Error(`Nhãn ${file}: boxes[${index}] phải là đối tượng.`);
    if (typeof item.label !== 'string' || item.label.trim() === '') {
      throw new Error(`Nhãn ${file}: boxes[${index}].label phải là chuỗi không rỗng.`);
    }
    const box = item.box;
    if (!Array.isArray(box) || box.length !== 4 || !box.every(Number.isFinite)) {
      throw new Error(`Nhãn ${file}: boxes[${index}].box phải là [x1, y1, x2, y2] gồm 4 số.`);
    }
    const [x1, y1, x2, y2] = box;
    if (!(x1 >= 0 && y1 >= 0 && x2 <= 1 && y2 <= 1 && x1 < x2 && y1 < y2)) {
      throw new Error(`Nhãn ${file}: boxes[${index}].box phải chuẩn hoá 0..1 với x1 < x2, y1 < y2.`);
    }
    return { label: item.label, box: [x1, y1, x2, y2] };
  });
}

/**
 * Đọc models/gt/: mỗi tệp <tên>.json tả một ảnh PNG cùng các hộp chuẩn hoá.
 * Trả { ok: false, message } khi thư mục không tồn tại/lỗi; { ok: true, frames, gtCount }.
 * Thư mục rỗng → frames = [] (không phải lỗi).
 */
export function loadGroundTruth(gtDir) {
  if (!existsSync(gtDir) || !statSync(gtDir).isDirectory()) {
    return { ok: false, message: `Thư mục ground truth không tồn tại: ${displayPath(gtDir)}.` };
  }
  const labelFiles = readdirSync(gtDir).filter(name => name.toLowerCase().endsWith('.json')).sort();
  const frames = [];
  let gtCount = 0;
  for (const file of labelFiles) {
    const labelPath = join(gtDir, file);
    let annotation;
    try {
      annotation = JSON.parse(readFileSync(labelPath, 'utf8'));
    } catch (error) {
      return { ok: false, message: `Nhãn ${displayPath(labelPath)} không phải JSON hợp lệ: ${error.message}` };
    }
    if (typeof annotation !== 'object' || annotation === null || Array.isArray(annotation)) {
      return { ok: false, message: `Nhãn ${displayPath(labelPath)} phải là đối tượng JSON.` };
    }
    if (typeof annotation.image !== 'string' || annotation.image.trim() === '') {
      return { ok: false, message: `Nhãn ${displayPath(labelPath)} thiếu trường image.` };
    }
    if (!/\.png$/i.test(annotation.image)) {
      return { ok: false, message: `Nhãn ${displayPath(labelPath)}: chỉ hỗ trợ ảnh PNG (.png).` };
    }
    const imagePath = join(gtDir, annotation.image);
    if (!existsSync(imagePath)) {
      return { ok: false, message: `Nhãn ${displayPath(labelPath)} trỏ tới ảnh không tồn tại: ${annotation.image}.` };
    }
    let image;
    try {
      image = decodePng(readFileSync(imagePath));
    } catch (error) {
      return { ok: false, message: `Ảnh ${displayPath(imagePath)} không đọc được: ${error.message}` };
    }
    if (annotation.width !== undefined && annotation.width !== image.width) {
      return { ok: false, message: `Nhãn ${displayPath(labelPath)}: width ${annotation.width} khác ảnh ${image.width}.` };
    }
    if (annotation.height !== undefined && annotation.height !== image.height) {
      return { ok: false, message: `Nhãn ${displayPath(labelPath)}: height ${annotation.height} khác ảnh ${image.height}.` };
    }
    let truths;
    try {
      truths = validateTruths(annotation.boxes ?? [], displayPath(labelPath));
    } catch (error) {
      return { ok: false, message: error.message };
    }
    gtCount += truths.length;
    frames.push({ id: annotation.image, width: image.width, height: image.height, image, truths });
  }
  return { ok: true, frames, gtCount };
}

function formatMetric(value) {
  return Number.isFinite(value) ? value.toFixed(3) : '0.000';
}

/**
 * Chạy onnxruntime-node trên một mô hình đã kiểm và bộ ground truth đã đọc.
 * Trả { ok, message } hoặc { ok: true, result }.
 */
export async function evaluateModel(name, entry, frames, gtDisplay, flags) {
  let ort;
  try {
    ort = await import('onnxruntime-node');
  } catch (error) {
    return {
      ok: false,
      message: `Không nạp được onnxruntime-node (${error.message}). Chạy npm install để cài devDependency rồi thử lại.`,
    };
  }
  let session;
  try {
    session = await ort.InferenceSession.create(readFileSync(entry.modelPath), { executionProviders: ['cpu'] });
  } catch (error) {
    return { ok: false, message: `Không tạo được phiên ONNX cho ${name}: ${error.message}` };
  }
  const manifest = entry.manifest;
  const inputName = manifest.output.inputName ?? session.inputNames[0];
  const outputName = manifest.output.outputName ?? session.outputNames[0];
  const evaluated = [];
  let totalMs = 0;
  for (const frame of frames) {
    const started = performance.now();
    try {
      const preprocessed = preprocessImage(
        { data: frame.image.data, width: frame.width, height: frame.height, channels: frame.image.channels },
        manifest.input,
      );
      const tensor = new ort.Tensor('float32', preprocessed.data, preprocessed.dims);
      const feeds = {};
      feeds[inputName] = tensor;
      const raw = await session.run(feeds);
      const output = raw[outputName] ?? raw[session.outputNames[0]];
      if (!output) return { ok: false, message: `Không thấy tensor đầu ra ${outputName} cho ảnh ${frame.id}.` };
      const detections = postProcess(
        manifest,
        { data: output.data, dims: output.dims },
        {
          originalWidth: frame.width,
          originalHeight: frame.height,
          frameId: frame.id,
          transform: preprocessed.transform,
        },
        { scoreThreshold: 0.001, iouThreshold: flags.iou, maxDetections: 300 },
      );
      evaluated.push({
        predictions: detections.map(detection => ({
          label: detection.label,
          score: detection.score,
          box: [detection.box.x, detection.box.y, detection.box.x + detection.box.w, detection.box.y + detection.box.h],
        })),
        truths: frame.truths,
      });
    } catch (error) {
      return { ok: false, message: `Lỗi chạy ${name} trên ảnh ${frame.id}: ${error.message}` };
    }
    totalMs += performance.now() - started;
  }
  const metrics = computeMetrics(evaluated, { iouThreshold: flags.iou, confThreshold: flags.conf });
  const result = {
    name,
    version: manifest.version,
    license: manifest.license,
    frames: frames.length,
    gtDisplay,
    metrics,
    avgMs: frames.length > 0 ? totalMs / frames.length : 0,
  };
  return { ok: true, result };
}

export function formatReport(result, flags) {
  const lines = [
    `Mô hình: ${result.name} ${result.version} · giấy phép ${result.license}`,
    `Ground truth: ${result.frames} ảnh, ${result.metrics.gtCount} hộp tại ${result.gtDisplay} · ngưỡng conf ${flags.conf}, IoU ${flags.iou}`,
    `mAP@0.5: ${formatMetric(result.metrics.mAP50)}`,
    `Precision: ${formatMetric(result.metrics.precision)}`,
    `Recall: ${formatMetric(result.metrics.recall)}`,
    `Thời gian trung bình: ${result.avgMs.toFixed(1)} ms/ảnh`,
  ];
  return lines.join('\n');
}

function formatCompare(primary, secondary, frames, gtDisplay) {
  const header = ['Mô hình', 'mAP@0.5', 'Precision', 'Recall', 'ms/ảnh'];
  const rows = [primary, secondary].map(item => [
    item.name,
    formatMetric(item.metrics.mAP50),
    formatMetric(item.metrics.precision),
    formatMetric(item.metrics.recall),
    item.avgMs.toFixed(1),
  ]);
  const widths = header.map((title, column) => Math.max(title.length, ...rows.map(row => row[column].length)));
  const line = row => row.map((cell, column) => cell.padEnd(widths[column])).join(' | ').trimEnd();
  const delta = primary.metrics.mAP50 - secondary.metrics.mAP50;
  let verdict;
  if (Math.abs(delta) < 1e-9) verdict = `Hai mô hình hoà mAP@0.5 trên ${frames} ảnh (${gtDisplay}).`;
  else verdict = `${delta > 0 ? primary.name : secondary.name} thắng theo mAP@0.5 trên ${frames} ảnh (${gtDisplay}), chênh ${Math.abs(delta).toFixed(3)}.`;
  return [`So sánh trên ${frames} ảnh (${gtDisplay}):`, line(header), widths.map(width => '-'.repeat(width)).join('-|-'), ...rows.map(line), verdict].join('\n');
}

export async function run(argv, io = { log: console.log, error: console.error }) {
  let flags;
  try {
    flags = parseArgs(argv);
  } catch (error) {
    io.error(`Lỗi model:eval: ${error.message}`);
    io.error(USAGE);
    return 1;
  }
  if (flags.help) {
    io.log(USAGE);
    return 0;
  }
  if (!flags.model) {
    io.error('Lỗi model:eval: chưa nêu tên mô hình.');
    io.error(USAGE);
    return 1;
  }
  const modelsDir = flags.modelsDir ? resolve(flags.modelsDir) : join(repoRoot, 'models');
  const gtDir = flags.gt ? resolve(flags.gt) : join(repoRoot, 'models', 'gt');
  const primaryEntry = loadModelEntry(modelsDir, flags.model);
  if (!primaryEntry.ok) {
    (primaryEntry.exitCode === 2 ? io.log : io.error)(primaryEntry.message);
    return primaryEntry.exitCode;
  }
  let secondaryEntry = null;
  if (flags.compare) {
    secondaryEntry = loadModelEntry(modelsDir, flags.compare);
    if (!secondaryEntry.ok) {
      (secondaryEntry.exitCode === 2 ? io.log : io.error)(secondaryEntry.message);
      return secondaryEntry.exitCode;
    }
  }
  const groundTruth = loadGroundTruth(gtDir);
  if (!groundTruth.ok) {
    io.error(`Lỗi model:eval: ${groundTruth.message}`);
    return 1;
  }
  if (groundTruth.frames.length === 0) {
    io.log(`Ground truth rỗng: 0 ảnh trong ${displayPath(gtDir)} — chưa có gì để chấm cho ${flags.model}. Thêm ảnh PNG và nhãn JSON theo models/gt/README.md.`);
    return 0;
  }
  const gtDisplay = displayPath(gtDir);
  const primary = await evaluateModel(flags.model, primaryEntry, groundTruth.frames, gtDisplay, flags);
  if (!primary.ok) {
    io.error(`Lỗi model:eval: ${primary.message}`);
    return 1;
  }
  if (!flags.compare) {
    io.log(formatReport(primary.result, flags));
    return 0;
  }
  const secondary = await evaluateModel(flags.compare, secondaryEntry, groundTruth.frames, gtDisplay, flags);
  if (!secondary.ok) {
    io.error(`Lỗi model:eval: ${secondary.message}`);
    return 1;
  }
  io.log(formatReport(primary.result, flags));
  io.log('');
  io.log(formatReport(secondary.result, flags));
  io.log('');
  io.log(formatCompare(primary.result, secondary.result, groundTruth.frames.length, gtDisplay));
  return 0;
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : '';
if (invokedPath === resolve(fileURLToPath(import.meta.url))) {
  run(process.argv.slice(2)).then(code => {
    process.exitCode = code;
  });
}
