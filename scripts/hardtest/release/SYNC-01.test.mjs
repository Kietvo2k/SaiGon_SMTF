// SYNC-01 · đồng bộ, sự kiện, lệnh và lease trạm (đặc tả SYNC-01).
// Đọc mã thật: COMMAND_TTL_MS = 10 s (server/routes/commands.ts), LEASE_RENEW_MS = 5 s,
// LEASE_TTL_MS = 15 s (định nghĩa trong shared/transport). Chạy thật các test không cần emulator
// cho resync/seq và tóm tắt live: shared/test/transport-memory.test.mjs, transport-live.test.mjs.
// Ca lỗi có chủ đích: TAP có "not ok" hoặc thiếu thống kê phải bị coi là đỏ.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, globSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { childEnv, tapVerdict } from './tap.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const FILES = ['shared/test/transport-memory.test.mjs', 'shared/test/transport-live.test.mjs'];

// Đọc giá trị hằng số số học `NAME = <số>` (cho phép `_` và `*`) trong nguồn TypeScript/JS.
export function constantValue(name, sourceTexts) {
  for (const text of sourceTexts) {
    const match = new RegExp(`(?:const|let)\\s+${name}\\s*=\\s*([\\d_\\s*]+);`).exec(text);
    if (match) return match[1].replace(/_/g, '').split('*').map(s => Number(s.trim())).reduce((a, b) => a * b, 1);
  }
  return undefined;
}

// Trả lỗi giá trị lease và lệnh so với đặc tả (rỗng là đạt).
export function syncProblems({ commandTtlMs, leaseRenewMs, leaseTtlMs }) {
  const problems = [];
  if (commandTtlMs !== 10_000) problems.push(`COMMAND_TTL_MS ${commandTtlMs} ≠ 10000`);
  if (leaseRenewMs !== 5_000) problems.push(`LEASE_RENEW_MS ${leaseRenewMs} ≠ 5000`);
  if (leaseTtlMs !== 15_000) problems.push(`LEASE_TTL_MS ${leaseTtlMs} ≠ 15000`);
  return problems;
}

function sourceTexts() {
  const files = globSync('shared/transport/*.ts', { cwd: ROOT }).concat(globSync('server/**/*.ts', { cwd: ROOT }), globSync('shared/*/*.ts', { cwd: ROOT }));
  return files.filter(f => existsSync(join(ROOT, f))).map(f => readFileSync(join(ROOT, f), 'utf8'));
}

test('SYNC-01 · lệnh 10 s, lease gia hạn 5 s và hết hạn 15 s theo đặc tả', () => {
  const texts = sourceTexts();
  assert.deepEqual(syncProblems({
    commandTtlMs: constantValue('COMMAND_TTL_MS', texts),
    leaseRenewMs: constantValue('LEASE_RENEW_MS', texts),
    leaseTtlMs: constantValue('LEASE_TTL_MS', texts),
  }), []);
});

test('SYNC-01 · resync theo seq và tóm tắt live chạy thật không cần emulator', () => {
  const out = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...FILES], { cwd: ROOT, encoding: 'utf8', timeout: 3 * 60_000, env: childEnv() });
  const verdict = tapVerdict(out.stdout ?? '');
  assert.equal(out.status, 0, `test SYNC-01 thoát mã ${out.status}: ${out.stderr}`);
  assert.ok(verdict.ok, `TAP không đạt (tổng ${verdict.total})`);
});

test('SYNC-01-META · ca lỗi có chủ đích: TAP có ca hỏng bị coi là đỏ', () => {
  assert.equal(tapVerdict('TAP version 13\n1..1\nnot ok 1 - x\n# tests 1\n# fail 1\n').ok, false);
  assert.equal(tapVerdict('TAP version 13\n').ok, false, 'thiếu thống kê phải đỏ');
  assert.ok(syncProblems({ commandTtlMs: 30_000, leaseRenewMs: 5_000, leaseTtlMs: 15_000 }).length === 1);
});
