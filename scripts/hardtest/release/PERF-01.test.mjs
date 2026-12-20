// PERF-01 · hiệu năng và tải tài nguyên (đặc tả PERF-01). Phần thủ công: số đo máy thật.
// Hồ sơ evidence phải có artifact perf/summary.json với mảng `runs`, mỗi mục:
//   { preset, hardware, resolution, medianFps, slowFrames }
// (medianFps và slowFrames lấy từ bench-3d.mjs: frames.medianFps, frames.slowFrames).
// Ngưỡng theo đặc tả: Lite trên Intel HD 520 ở 1366×768 median ≥ 30; High trên RTX 3060 ở 1920×1080
// median ≥ 50 và không khung nào > 100 ms (slowFrames = 0). Thiếu máy thật thì ca BLOCKED, không xanh giả.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evidenceCheck, readArtifactJson } from './evidence-helpers.mjs';

// Trả lỗi so với ngưỡng đặc tả (rỗng là đạt).
export function perfProblems(summary) {
  const runs = Array.isArray(summary?.runs) ? summary.runs : [];
  const problems = [];
  const lite = runs.find(r => /HD ?520/i.test(r.hardware ?? '') && r.resolution === '1366x768' && r.preset === 'lite');
  const high = runs.find(r => /RTX ?3060/i.test(r.hardware ?? '') && r.resolution === '1920x1080' && r.preset === 'high');
  if (!lite) problems.push('thiếu số đo Lite trên HD 520 ở 1366x768');
  else if (!(lite.medianFps >= 30)) problems.push(`Lite HD 520 median ${lite.medianFps} < 30`);
  if (!high) problems.push('thiếu số đo High trên RTX 3060 ở 1920x1080');
  else {
    if (!(high.medianFps >= 50)) problems.push(`High RTX 3060 median ${high.medianFps} < 50`);
    if (high.slowFrames !== 0) problems.push(`High RTX 3060 có ${high.slowFrames} khung > 100 ms`);
  }
  return problems;
}

test('PERF-01 · số đo máy thật đạt ngưỡng Lite HD 520 và High RTX 3060', () => {
  const check = evidenceCheck('PERF-01');
  assert.deepEqual(perfProblems(readArtifactJson(check, 'perf/summary.json')), []);
});

test('PERF-01-META · ca lỗi có chủ đích: Lite dưới 30 FPS bị bắt', () => {
  const summary = {
    runs: [
      { preset: 'lite', hardware: 'Intel HD 520', resolution: '1366x768', medianFps: 22, slowFrames: 0 },
      { preset: 'high', hardware: 'NVIDIA RTX 3060', resolution: '1920x1080', medianFps: 61, slowFrames: 0 },
    ],
  };
  assert.ok(perfProblems(summary).some(p => p.includes('Lite HD 520 median 22')));
});
