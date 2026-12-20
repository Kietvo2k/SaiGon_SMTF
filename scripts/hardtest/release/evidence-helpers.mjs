// Tiện ích dùng chung cho các suite có evidence thủ công (CAM-01, USER-01, PERF-01).
// Đọc HARDTEST_RELEASE_EVIDENCE do cổng cấp, tìm đúng một mục theo mã yêu cầu. Không tự cấp kết quả.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export function evidenceCheck(id) {
  assert.ok(process.env.HARDTEST_RELEASE_EVIDENCE, `Cần HARDTEST_RELEASE_EVIDENCE để kiểm ${id}.`);
  const path = resolve(process.env.HARDTEST_RELEASE_EVIDENCE);
  const evidence = JSON.parse(readFileSync(path, 'utf8'));
  const matches = (evidence.checks ?? []).filter(check => check?.id === id);
  assert.equal(matches.length, 1, `${id} phải có đúng một mục trong evidence.`);
  const [check] = matches;
  assert.ok(Array.isArray(check.artifacts) && check.artifacts.length > 0, `${id} thiếu artifacts.`);
  return { ...check, baseDir: dirname(path) };
}

// Đọc artifact JSON có đường dẫn kết thúc bằng `suffix` (ví dụ `perf/summary.json`).
export function readArtifactJson(check, suffix) {
  const found = check.artifacts.find(a => typeof a.path === 'string' && a.path.endsWith(suffix));
  assert.ok(found, `${check.id} thiếu artifact ${suffix}.`);
  return JSON.parse(readFileSync(resolve(check.baseDir, found.path), 'utf8'));
}
