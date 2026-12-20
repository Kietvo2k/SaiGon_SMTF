// QUOTA-01 · ngân sách quota trên emulator (đặc tả QUOTA-01). Chạy thật shared/test/transport-quota.test.mjs
// dưới firebase emulators với cấu hình cổng riêng (scripts/hardtest/firebase.m5-gate.json, hoặc HARDTEST_FIREBASE_CONFIG).
// Ca lỗi có chủ đích: TAP có ca hỏng hoặc thiếu thống kê phải bị coi là đỏ (dùng tapVerdict của SYNC-01).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { childEnv, tapVerdict } from './tap.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const DEFAULT_CONFIG = 'scripts/hardtest/firebase.m5-gate.json';

// Test quota đọc cổng từ SMTF_AUTH_PORT, SMTF_FIRESTORE_PORT, SMTF_RTDB_PORT và project từ SMTF_TRANSPORT_PROJECT.
// Lấy các cổng này từ cùng cấu hình emulator để không lệch với lúc khởi động emulator.
function quotaEnv(config) {
  const emu = JSON.parse(readFileSync(resolve(ROOT, config), 'utf8')).emulators;
  return childEnv({
    HARDTEST_FIREBASE_CONFIG: config,
    SMTF_AUTH_PORT: String(emu.auth.port),
    SMTF_FIRESTORE_PORT: String(emu.firestore.port),
    SMTF_RTDB_PORT: String(emu.database.port),
    SMTF_TRANSPORT_PROJECT: 'demo-smtf',
  });
}

test('QUOTA-01 · kịch bản 30 phút nén trên emulator nằm trong ngân sách ngày demo', () => {
  const config = process.env.HARDTEST_FIREBASE_CONFIG ?? DEFAULT_CONFIG;
  const out = spawnSync(process.execPath, ['scripts/hardtest/emulator-exec.mjs', 'shared/test/transport-quota.test.mjs'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 11 * 60_000,
    env: quotaEnv(config),
  });
  const verdict = tapVerdict(out.stdout ?? '');
  assert.equal(out.status, 0, `QUOTA-01 thoát mã ${out.status}: ${(out.stderr ?? '').slice(-2000)}`);
  assert.ok(verdict.ok, `TAP QUOTA-01 không đạt (tổng ${verdict.total})`);
});

test('QUOTA-01-META · ca lỗi có chủ đích: ca quota hỏng làm TAP đỏ', () => {
  assert.equal(tapVerdict('TAP version 13\n1..2\nok 1 - a\nnot ok 2 - QUOTA-01 vượt ngân sách\n# tests 2\n# fail 1\n').ok, false);
});
