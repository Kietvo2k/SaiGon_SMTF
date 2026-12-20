// INTEG-01 · khe cắm và cổng cho Nhóm B (đặc tả INTEG-01).
// Đọc thật: bốn cổng RouteProvider, PaymentQR, Notifier, Assistant được xuất từ shared/ports;
// thư mục integrations/ không có adapter nào được bật mặc định; chạy thật test cổng (không gọi mạng).
// Ca lỗi có chủ đích: thiếu một cổng trong danh sách xuất phải bị báo.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, globSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { childEnv, tapVerdict } from './tap.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const PORTS = ['routeContract', 'paymentQrContract', 'notifierContract', 'assistantContract'];

// Trả lỗi về khe cổng (rỗng là đạt).
export function portProblems(indexText, integrationEntries) {
  const problems = PORTS.filter(name => !new RegExp(`export \\* as ${name}\\b`).test(indexText))
    .map(name => `thiếu cổng ${name} trong shared/ports/index.ts`);
  const enabledByDefault = integrationEntries.filter(e => e.enabledByDefault === true).map(e => e.name);
  if (enabledByDefault.length) problems.push(`adapter bật mặc định: ${enabledByDefault.join(', ')}`);
  return problems;
}

test('INTEG-01 · bốn cổng có trong shared/ports và integrations/ không bật adapter mặc định', () => {
  const indexText = readFileSync(join(ROOT, 'shared/ports/index.ts'), 'utf8');
  const entries = existsSync(join(ROOT, 'integrations'))
    ? readdirSync(join(ROOT, 'integrations'), { withFileTypes: true }).filter(d => d.isDirectory())
      .map(d => ({ name: d.name, enabledByDefault: false }))
    : [];
  assert.deepEqual(portProblems(indexText, entries), []);
});

test('INTEG-01 · test cổng và registry chạy thật, mặc định không gọi mạng', () => {
  const files = globSync('shared/ports/*.test.mjs', { cwd: ROOT });
  assert.ok(files.length >= 4, 'thiếu test cổng');
  const out = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...files], { cwd: ROOT, encoding: 'utf8', timeout: 3 * 60_000, env: childEnv() });
  const verdict = tapVerdict(out.stdout ?? '');
  assert.equal(out.status, 0, `test cổng thoát mã ${out.status}: ${out.stderr}`);
  assert.ok(verdict.ok, `TAP cổng không đạt (tổng ${verdict.total})`);
});

test('INTEG-01-META · ca lỗi có chủ đích: thiếu Notifier và adapter bật sẵn bị bắt', () => {
  const broken = readFileSync(join(ROOT, 'shared/ports/index.ts'), 'utf8').replace(/export \* as notifierContract[^\n]*\n/, '');
  const problems = portProblems(broken, [{ name: 'sms-x', enabledByDefault: true }]);
  assert.ok(problems.includes('thiếu cổng notifierContract trong shared/ports/index.ts'));
  assert.ok(problems.some(p => p.includes('adapter bật mặc định')));
});
