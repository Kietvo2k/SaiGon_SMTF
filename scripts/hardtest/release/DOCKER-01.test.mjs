// DOCKER-01 · môi trường dev và test Firebase Emulator (đặc tả DOCKER-01).
// Đọc thật: cổng emulator mặc định theo đặc tả (Auth 9099, Firestore 8080, RTDB 9000, project demo-smtf),
// script npm bắt buộc, và có Dockerfile. Smoke container (dừng/chạy lại giữ volume) chưa làm được khi chưa có Dockerfile.
// Ca lỗi có chủ đích: cổng Firestore lệch đặc tả phải bị báo.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SPEC_PORTS = { auth: 9099, firestore: 8080, database: 9000 };
const SCRIPTS = ['emu', 'emu:seed', 'emu:test', 'dev'];

// Trả lỗi cấu hình emulator và script (rỗng là đạt).
export function dockerProblems({ firebase, scripts, hasDockerfile }) {
  const problems = [];
  const emu = firebase.emulators ?? {};
  for (const [name, port] of Object.entries(SPEC_PORTS)) {
    if (emu[name]?.port !== port) problems.push(`cổng ${name} ${emu[name]?.port} ≠ ${port}`);
  }
  for (const s of SCRIPTS) if (!scripts[s]) problems.push(`thiếu script npm ${s}`);
  if (!hasDockerfile) problems.push('thiếu Dockerfile (lớp bọc tuỳ chọn chưa dựng)');
  return problems;
}

test('DOCKER-01 · cổng emulator theo đặc tả, script npm và Dockerfile có sẵn', () => {
  const firebase = JSON.parse(readFileSync(join(ROOT, 'firebase.json'), 'utf8'));
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.deepEqual(dockerProblems({ firebase, scripts: pkg.scripts, hasDockerfile: existsSync(join(ROOT, 'Dockerfile')) }), []);
});

test('DOCKER-01-META · ca lỗi có chủ đích: Firestore lệch 8180 bị bắt', () => {
  const firebase = { emulators: { auth: { port: 9099 }, firestore: { port: 8180 }, database: { port: 9000 } } };
  const pkg = { scripts: { emu: 'x', 'emu:seed': 'x', 'emu:test': 'x', dev: 'x' } };
  assert.ok(dockerProblems({ firebase, scripts: pkg.scripts, hasDockerfile: true }).includes('cổng firestore 8180 ≠ 8080'));
});
