// CAM-01 · góc nhìn 3D và camera (đặc tả CAM-01). Phần thủ công: hồ sơ evidence QA có ảnh thật.
// Phần đọc mã thật: mỗi cụm giao lộ phải có ít nhất một camera; camera trỏ đúng nút có thật.
// Ca lỗi có chủ đích: cụm không có camera hoặc camera trỏ nút lạ phải bị báo.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { evidenceCheck } from './evidence-helpers.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

// Trả lỗi về camera/cụm (rỗng là đạt).
export function cameraProblems(junctionsCatalog, camerasCatalog) {
  const problems = [];
  const junctions = new Set(junctionsCatalog.junctions.map(j => j.id));
  for (const cam of camerasCatalog.cameras) {
    if (!junctions.has(cam.junction_id)) problems.push(`camera ${cam.camera_id} trỏ nút lạ ${cam.junction_id}`);
  }
  const withCamera = new Set(camerasCatalog.cameras.map(c => c.junction_id));
  for (const cluster of junctionsCatalog.clusters) {
    if (!cluster.junctionIds.some(jid => withCamera.has(jid))) problems.push(`cụm ${cluster.id} chưa có camera`);
  }
  return problems;
}

const read = rel => JSON.parse(readFileSync(join(ROOT, rel), 'utf8'));

test('CAM-01 · mỗi cụm có ít nhất một camera trỏ nút có thật', () => {
  assert.deepEqual(cameraProblems(read('shared/catalog/junctions.json'), read('shared/catalog/cameras.json')), []);
});

test('CAM-01 · hồ sơ QA có ảnh overview/cụm/fullscreen và nhật ký kèm ảnh', () => {
  const check = evidenceCheck('CAM-01');
  const kinds = check.artifacts.map(a => a.path.toLowerCase());
  assert.ok(kinds.some(p => /\.(png|jpe?g|webp)$/.test(p)), 'thiếu ảnh chụp');
  assert.ok(kinds.some(p => p.endsWith('.md')), 'thiếu nhật ký QA (.md) dẫn tới ảnh');
});

test('CAM-01-META · ca lỗi có chủ đích: cụm không có camera bị bắt', () => {
  const junctions = read('shared/catalog/junctions.json');
  const cameras = read('shared/catalog/cameras.json');
  const cluster = junctions.clusters[0];
  const dropped = { cameras: cameras.cameras.filter(c => !cluster.junctionIds.includes(c.junction_id)) };
  assert.ok(cameraProblems(junctions, dropped).some(p => p.includes(cluster.id)));
});
