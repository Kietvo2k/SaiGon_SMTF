#!/usr/bin/env node
// Chạy bộ test Node dưới `firebase emulators:exec` cho cổng hardtest (M5-GATE).
// Giống server/test/emulator-runner.mjs, thêm HARDTEST_FIREBASE_CONFIG: tệp JSON chỉ chứa khối
// "emulators" (cổng riêng). Firebase CLI chỉ nhận đường dẫn rules nằm trong thư mục cấu hình, nên
// script ghi một cấu hình tạm ở gốc repo (rules trỏ firebase/...), chạy, rồi xoá tệp tạm.
// Không đặt biến này thì dùng firebase.json mặc định.
// Dùng: node scripts/hardtest/emulator-exec.mjs <tệp test> [...]
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const files = process.argv.slice(2);
if (!files.length) {
  console.error('Cách dùng: node scripts/hardtest/emulator-exec.mjs <tệp test> [...]');
  process.exit(2);
}
const projectId = process.env.SMTF_FUNC_PROJECT || 'demo-smtf';
if (!projectId.startsWith('demo-')) {
  console.error(`Từ chối chạy: chỉ dùng emulator với project demo-* (nhận ${projectId}).`);
  process.exit(2);
}

// Cấu hình tạm: rules và indexes lấy từ firebase/ của repo, cổng lấy từ HARDTEST_FIREBASE_CONFIG.
let tempConfig = null;
const portsPath = process.env.HARDTEST_FIREBASE_CONFIG ? resolve(ROOT, process.env.HARDTEST_FIREBASE_CONFIG) : null;
if (portsPath) {
  if (!existsSync(portsPath)) {
    console.error(`Không thấy HARDTEST_FIREBASE_CONFIG: ${portsPath}`);
    process.exit(2);
  }
  const ports = JSON.parse(readFileSync(portsPath, 'utf8'));
  if (!ports.emulators) {
    console.error('HARDTEST_FIREBASE_CONFIG phải có khối "emulators".');
    process.exit(2);
  }
  tempConfig = join(ROOT, `.hardtest-firebase-${process.pid}.json`);
  writeFileSync(tempConfig, `${JSON.stringify({
    firestore: { rules: 'firebase/firestore.rules', indexes: 'firebase/firestore.indexes.json' },
    database: { rules: 'firebase/database.rules.json' },
    emulators: ports.emulators,
  }, null, 2)}\n`, 'utf8');
}

// Bỏ NODE_TEST_CONTEXT để tiến trình test bên trong in TAP đầy đủ (giống checks.mjs).
const childEnv = { ...process.env };
delete childEnv.NODE_TEST_CONTEXT;
const inner = [
  'node',
  '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON',
  '--test',
  '--test-reporter=tap',
  ...files,
].join(' ');
const configArgs = tempConfig ? ['--config', tempConfig] : [];
const firebaseBin = process.platform === 'win32' ? 'firebase.cmd' : 'firebase';
let result;
try {
  result = process.platform === 'win32'
    ? spawnSync(`${firebaseBin} emulators:exec ${configArgs.map(a => `"${a}"`).join(' ')} --project ${projectId} "${inner}"`, {
      cwd: ROOT,
      env: childEnv,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      shell: true,
      windowsHide: true,
    })
    : spawnSync(firebaseBin, ['emulators:exec', ...configArgs, '--project', projectId, inner], {
      cwd: ROOT,
      env: childEnv,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      windowsHide: true,
    });
} finally {
  if (tempConfig && existsSync(tempConfig)) unlinkSync(tempConfig);
}
const stdout = result.stdout ?? '';
const stderr = result.stderr ?? '';
const start = stdout.lastIndexOf('TAP version 13');
if (start === -1) {
  if (stderr) process.stderr.write(stderr);
  if (stdout) process.stdout.write(stdout);
  process.exit(result.status ?? 1);
}
const tail = stdout.slice(start);
const summary = /^# duration_ms [\d.]+$/m.exec(tail);
const body = summary ? `${tail.slice(0, summary.index + summary[0].length)}\n` : tail;
process.stdout.write(body);
if (result.status !== 0 && stderr) process.stderr.write(stderr);
process.exit(result.status ?? 0);
