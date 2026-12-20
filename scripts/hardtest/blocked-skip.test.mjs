// Meta: ca test bỏ qua có lý do "BLOCKED: …" làm suite BLOCKED (không FAIL); bỏ qua thường vẫn FAIL.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runCheck } from './checks.mjs';

function runSample(body) {
  const dir = mkdtempSync(join(tmpdir(), 'smtf-blocked-skip-'));
  try {
    const file = join(dir, 'sample.test.mjs');
    writeFileSync(file, `import test from 'node:test';\ntest('đạt', () => {});\n${body}\n`, 'utf8');
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    return runCheck({
      id: 'META-BLOCKED-SKIP', command: process.execPath, args: ['--test', '--test-reporter=tap', file],
      cwd: dir, env, timeoutMs: 60_000, reporter: 'tap',
    }, { outputDir: dir });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('ca bỏ qua có lý do BLOCKED làm suite BLOCKED kèm lý do', () => {
  const r = runSample("test('mô hình', { skip: 'BLOCKED: chờ mô hình Nhóm B' }, () => {});");
  assert.equal(r.status, 'BLOCKED');
  assert.match(r.message, /chờ mô hình Nhóm B/);
});

test('ca bỏ qua thường vẫn làm suite FAIL', () => {
  const r = runSample("test('khác', { skip: 'thiếu dữ liệu' }, () => {});");
  assert.equal(r.status, 'FAIL');
});

test('ca BLOCKED không che ca đỏ', () => {
  const r = runSample("test('mô hình', { skip: 'BLOCKED: chờ' }, () => {});\ntest('đỏ', () => { throw new Error('x'); });");
  assert.equal(r.status, 'FAIL');
});
