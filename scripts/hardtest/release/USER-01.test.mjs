// USER-01 · luồng người dùng và trạng thái lỗi (đặc tả USER-01). Phần thủ công: trace browser và nhật ký.
// Phần đọc mã thật: bốn lối vào /citizen, /officer, /admin, /3d có trong router; SOS dạng tel:115.
// Ca lỗi có chủ đích: router thiếu lối /admin phải bị báo.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { evidenceCheck } from './evidence-helpers.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const ENTRIES = ['citizen', 'officer', 'admin', '3d'];

// Trả lỗi về lối vào và SOS (rỗng là đạt). Router khai báo `path: 'citizen/*'` hoặc `path: '3d'`, không có dấu /.
export function entryProblems(routerText, sosText) {
  const problems = ENTRIES.filter(name => !new RegExp(`path:\\s*['"\`]/?${name}(?:/[^'"\`]*)?['"\`]`).test(routerText))
    .map(name => `thiếu lối vào /${name}`);
  if (!sosText.includes('tel:115')) problems.push('thiếu liên kết SOS tel:115');
  return problems;
}

const webSrc = rel => readFileSync(join(ROOT, 'outputs/smart-traffic/web/src', rel), 'utf8');

test('USER-01 · bốn lối vào và SOS 115 có trong mã web', () => {
  const router = webSrc('app/router.tsx');
  const sos = webSrc('routes/officer/SosLink.tsx');
  assert.deepEqual(entryProblems(router, sos), []);
});

test('USER-01 · hồ sơ QA có trace browser và nhật ký từng bước', () => {
  const check = evidenceCheck('USER-01');
  const paths = check.artifacts.map(a => a.path.toLowerCase());
  assert.ok(paths.some(p => /\.(zip|json|har)$/.test(p)), 'thiếu trace browser');
  assert.ok(paths.some(p => p.endsWith('.md')), 'thiếu nhật ký kết quả từng bước');
});

test('USER-01-META · ca lỗi có chủ đích: router thiếu /admin bị bắt', () => {
  const router = webSrc('app/router.tsx').replace("path: 'admin/*'", "path: 'x/*'");
  const sos = webSrc('routes/officer/SosLink.tsx');
  assert.ok(entryProblems(router, sos).includes('thiếu lối vào /admin'));
});
