// AI-01 · nhận diện ảnh (đặc tả AI-01). Hai phần tách bạch:
// 1) Bản code (mặc định, không cần mô hình): perception mô phỏng đọc xe, biển số và vị trí từ cảnh mẫu
//    (outputs/hcmc-poc/violation-perception-32.js). Chạy thật trong 60 s sim, không gọi mạng.
// 2) Mô hình YOLOX-Nano ONNX trong khe models/yolox-nano/: thiếu model.onnx thì ca BLOCKED
//    (chờ mô hình Nhóm B), không FAIL. Có tệp thì kiểm SHA-256 và manifest như đặc tả.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildTrafficNetwork31, createTrafficSim31, SEED } from '../../../outputs/hcmc-poc/city-traffic-sim-31.js?v=32a';
import { buildSignalPlan32 } from '../../../outputs/hcmc-poc/signal-plan-32.js?v=32a';
import { createSignalController32 } from '../../../outputs/hcmc-poc/traffic-controller-32.js?v=32a';
import { createPerception32, plateFormatOk32 } from '../../../outputs/hcmc-poc/violation-perception-32.js?v=32a';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SPEC_SHA256 = 'c789161ed43c8269fcd4e67c67eeeb4e80c622da2eb296a20bc6007bd18a0b7d';
const GT_CASES = ['vehicles-day', 'empty-night', 'edge-letterbox'];
const BLOCKED_REASON = 'BLOCKED: chờ mô hình Nhóm B (models/yolox-nano/model.onnx); xem models/README.md';

// Trả danh sách lỗi của manifest và tệp mô hình (rỗng là đạt).
export function modelProblems(manifest, modelBytes) {
  const problems = [];
  if (manifest.name !== 'yolox-nano') problems.push('tên mô hình không phải yolox-nano');
  if (manifest.version !== '0.1.1rc0') problems.push(`phiên bản ${manifest.version} khác 0.1.1rc0`);
  if (manifest.input?.width !== 416 || manifest.input?.height !== 416) problems.push('đầu vào không phải 416×416');
  if (manifest.sha256 !== SPEC_SHA256) problems.push('manifest sha256 khác đặc tả');
  if (!manifest.license) problems.push('thiếu giấy phép');
  if (!modelBytes) problems.push('thiếu tệp model.onnx (chờ mô hình Nhóm B)');
  else if (createHash('sha256').update(modelBytes).digest('hex') !== SPEC_SHA256) problems.push('model.onnx sai SHA-256');
  return problems;
}

const dir = join(ROOT, 'models/yolox-nano');
const manifest = () => JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
const modelPath = join(dir, 'model.onnx');
const modelBytes = () => (existsSync(modelPath) ? readFileSync(modelPath) : null);

// --- Bản code: cảnh mẫu giống perception-32.test.mjs (nạp dữ liệu đường qua require, không mạng) ---
const require = createRequire(import.meta.url);
globalThis.window = globalThis;
require(join(ROOT, 'outputs/hcmc-poc/data/road-graph-31.js'));
require(join(ROOT, 'outputs/hcmc-poc/data/scene.js'));
const G = globalThis.ROAD_GRAPH_31, D = globalThis.CITY_DATA;
const nodeMap = JSON.parse(readFileSync(join(ROOT, 'shared/fixtures/legacy-seed/node_map.json'), 'utf8'));
const WIDTHS = { motorway: 16, trunk: 15, primary: 14, secondary: 11, tertiary: 8, residential: 5, living_street: 4, service: 3.5, unclassified: 5, footway: 2.5, pedestrian: 12, cycleway: 2, path: 1.5 };
const widthOf = i => D.roads[i].lanes ? Math.max(WIDTHS[D.roads[i].type] || 4, D.roads[i].lanes * 3.1) : WIDTHS[D.roads[i].type] || 4;
const drawn = i => !D.roads[i].tunnel && G.roads[i].skipRender !== 'hide';
const CAMERA = { camera_id: 'CAM-T0', node_id: 'HX-01', x: -231, z: -2422, height_m: 8, yaw_deg: 222, pitch_deg: -12, fov_deg: 179, range_m: 800, label: 'test' };

// Chạy 60 s sim cảnh mẫu (mọi xe vượt đèn đỏ để chắc có phát hiện) và trả các bản ghi của bản code.
export function runCodeDetector() {
  const signalPlan = buildSignalPlan32({ graph: G, nodeMap });
  const net = buildTrafficNetwork31({ graph: G, roads: D.roads, widthOf, drawn, signalPlan });
  const controller = createSignalController32({ net, sim: null, mode: 'fixed', redRun: () => true });
  const sim = createTrafficSim31(net, { signalPlan, controller, breakerS: Infinity, seed: SEED });
  const per = createPerception32({ net, sim, controller, nodeMap, cameras: [CAMERA], seed: SEED });
  for (let k = 0; k < 600; k++) {
    sim.step();
    if (k % 5 === 0) per.scan(sim.counters.t);
  }
  return per.drainViolations();
}

test('AI-01 · bản code (mặc định) trên cảnh mẫu cho ra phát hiện có xe, biển số và vị trí', () => {
  const found = runCodeDetector();
  assert.ok(found.length >= 1, 'bản code phải có ít nhất 1 phát hiện trên cảnh mẫu');
  for (const d of found) {
    assert.equal(typeof d.plate, 'string', 'thiếu biển số');
    assert.ok(d.plate.length > 0, 'biển số rỗng');
    assert.equal(typeof d.vehicle_class, 'string', 'thiếu loại xe');
    assert.equal(typeof d.node_id, 'string', 'thiếu nút (vị trí)');
    assert.equal(d.camera_id, CAMERA.camera_id, 'phát hiện không gắn đúng camera');
    assert.ok(Number.isFinite(d.detection.distance_m), 'thiếu khoảng cách tới camera (vị trí)');
    assert.ok(d.confidence >= 0 && d.confidence <= 1, 'độ tin cậy ngoài [0,1]');
  }
  assert.ok(found.some(d => plateFormatOk32(d.plate, d.plate_format)), 'không có biển nào đúng định dạng VN');
});

test('AI-01 · bản code tất định: cùng seed cho cùng biển và cùng nút', () => {
  const key = list => list.map(v => `${v.vehicle_id}|${v.plate}|${v.node_id}`);
  assert.deepEqual(key(runCodeDetector()), key(runCodeDetector()));
});

// --- Mô hình Nhóm B: khi chưa có tệp thì ca này BLOCKED (skip có lý do), không FAIL ---
test('AI-01 · YOLOX-Nano 0.1.1rc0 có model.onnx đúng SHA-256 và manifest đầy đủ', { skip: existsSync(modelPath) ? false : BLOCKED_REASON }, () => {
  assert.deepEqual(modelProblems(manifest(), modelBytes()), []);
});

test('AI-01 · bộ ground truth độc lập đủ ca bắt buộc (xe, trống, biên, letterbox)', () => {
  for (const name of GT_CASES) {
    assert.ok(existsSync(join(ROOT, 'models/gt', `${name}.png`)), `thiếu ảnh ${name}.png`);
    assert.ok(existsSync(join(ROOT, 'models/gt', `${name}.json`)), `thiếu nhãn ${name}.json`);
  }
});

test('AI-01-META · ca lỗi có chủ đích: manifest sai SHA-256 bị bắt', () => {
  const broken = { ...manifest(), sha256: '0'.repeat(64) };
  assert.ok(modelProblems(broken, null).some(p => p.includes('manifest sha256')));
});
