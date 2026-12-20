#!/usr/bin/env node
// Chạy bộ test Node dưới `firebase emulators:exec` và chỉ in lại phần TAP sạch cho cổng hardtest.
// Dùng: node server/test/emulator-runner.mjs <tệp test> [...]
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const files = process.argv.slice(2);
if (!files.length) {
  console.error('Cách dùng: node server/test/emulator-runner.mjs <tệp test> [...]');
  process.exit(2);
}
const projectId = process.env.SMTF_FUNC_PROJECT || 'demo-smtf';
if (!projectId.startsWith('demo-')) {
  console.error(`Từ chối chạy: chỉ dùng emulator với project demo-* (nhận ${projectId}).`);
  process.exit(2);
}
const inner = [
  'node',
  '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON',
  '--test',
  '--test-reporter=tap',
  ...files,
].join(' ');
const firebaseBin = process.platform === 'win32' ? 'firebase.cmd' : 'firebase';
const result = process.platform === 'win32'
  ? spawnSync(`${firebaseBin} emulators:exec --project ${projectId} "${inner}"`, {
    cwd: ROOT,
    env: process.env,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    shell: true,
    windowsHide: true,
  })
  : spawnSync(firebaseBin, ['emulators:exec', '--project', projectId, inner], {
    cwd: ROOT,
    env: process.env,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
  });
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
