// M2-STATION-LINK: bundle vendor/transport-v2-32.js phải khớp shared/transport hiện tại.
// Gọi node scripts/build-transport-esm.mjs --check; bundle cũ/thiếu hoặc lệch shared/transport đều đỏ.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SCRIPT = resolve(ROOT, 'scripts/build-transport-esm.mjs');
const BUNDLE = resolve(ROOT, 'outputs/hcmc-poc/vendor/transport-v2-32.js');

function runCheck(out = null) {
  const args = [SCRIPT, '--check', ...(out ? ['--out', out] : [])];
  return spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', windowsHide: true });
}

test('bundle drift: vendor/transport-v2-32.js khớp shared/transport hiện tại (build-transport-esm --check)', () => {
  const result = runCheck();
  assert.equal(result.status, 0, `bundle lệch: ${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /khớp/);
  const bundle = readFileSync(BUNDLE, 'utf8');
  assert.ok(bundle.includes('writeRtdbPath32'), 'bundle phải có helper ghi RTDB cho live/segments');
  assert.ok(bundle.includes('readRtdbPath32'), 'bundle phải có helper đọc commands/{id}');
});

test('bundle drift: --check phát hiện bundle cũ (sai/thiếu) và trả mã lỗi khác 0', () => {
  const dir = mkdtempSync(join(tmpdir(), 'smtf-bundle-drift-'));
  try {
    const stale = join(dir, 'transport-v2-32.js');
    writeFileSync(stale, '// bundle cũ\n', 'utf8');
    const bad = runCheck(stale);
    assert.notEqual(bad.status, 0, 'bundle cũ phải đỏ');
    assert.match(`${bad.stdout}\n${bad.stderr}`, /bundle cũ|thiếu/);
    const missing = join(dir, 'khong-co.js');
    const absent = runCheck(missing);
    assert.notEqual(absent.status, 0, 'bundle thiếu phải đỏ');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
