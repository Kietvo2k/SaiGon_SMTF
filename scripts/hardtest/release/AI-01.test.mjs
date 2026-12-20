// AI-01 · nhận diện ảnh (đặc tả AI-01): YOLOX-Nano ONNX 416×416, SHA-256 cố định, có giấy phép.
// Đọc tệp thật trong models/yolox-nano/. Thiếu model.onnx thì ca FAIL với lý do cụ thể
// (lệnh tái hiện: npm run model:fetch, cần mạng tới GitHub release).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SPEC_SHA256 = 'c789161ed43c8269fcd4e67c67eeeb4e80c622da2eb296a20bc6007bd18a0b7d';
const GT_CASES = ['vehicles-day', 'empty-night', 'edge-letterbox'];

// Trả danh sách lỗi của manifest và tệp mô hình (rỗng là đạt).
export function modelProblems(manifest, modelBytes) {
  const problems = [];
  if (manifest.name !== 'yolox-nano') problems.push('tên mô hình không phải yolox-nano');
  if (manifest.version !== '0.1.1rc0') problems.push(`phiên bản ${manifest.version} khác 0.1.1rc0`);
  if (manifest.input?.width !== 416 || manifest.input?.height !== 416) problems.push('đầu vào không phải 416×416');
  if (manifest.sha256 !== SPEC_SHA256) problems.push('manifest sha256 khác đặc tả');
  if (!manifest.license) problems.push('thiếu giấy phép');
  if (!modelBytes) problems.push('thiếu tệp model.onnx (chạy npm run model:fetch)');
  else if (createHash('sha256').update(modelBytes).digest('hex') !== SPEC_SHA256) problems.push('model.onnx sai SHA-256');
  return problems;
}

const dir = join(ROOT, 'models/yolox-nano');
const manifest = () => JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
const modelBytes = () => (existsSync(join(dir, 'model.onnx')) ? readFileSync(join(dir, 'model.onnx')) : null);

test('AI-01 · YOLOX-Nano 0.1.1rc0 có model.onnx đúng SHA-256 và manifest đầy đủ', () => {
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
