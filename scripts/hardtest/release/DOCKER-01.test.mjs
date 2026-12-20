// DOCKER-01 · môi trường dev và test Firebase Emulator (đặc tả DOCKER-01).
// Đọc thật: cổng emulator theo đặc tả (Auth 9099, Firestore 8180, RTDB 9000, project demo-smtf),
// script npm bắt buộc, docker/dev.Dockerfile và compose.yaml có sẵn, compose không còn FastAPI hay SQLite.
// Smoke container (dừng/chạy lại giữ volume) cần Docker trên máy; phần đó ghi BLOCKED trong STATUS, không nằm ở test tĩnh này.
// Ca lỗi có chủ đích: cổng Firestore lệch đặc tả (8080) phải bị báo.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SPEC_PORTS = { auth: 9099, firestore: 8180, database: 9000 };
const SCRIPTS = ['emu', 'emu:seed', 'emu:test', 'dev'];
const LEGACY = /fastapi|sqlite/i;

// Trả lỗi cấu hình emulator, script và Docker (rỗng là đạt).
export function dockerProblems({ firebase, scripts, hasDockerfile, hasCompose, composeText = '' }) {
  const problems = [];
  const emu = firebase.emulators ?? {};
  for (const [name, port] of Object.entries(SPEC_PORTS)) {
    if (emu[name]?.port !== port) problems.push(`cổng ${name} ${emu[name]?.port} ≠ ${port}`);
  }
  for (const s of SCRIPTS) if (!scripts[s]) problems.push(`thiếu script npm ${s}`);
  if (!hasDockerfile) problems.push('thiếu docker/dev.Dockerfile (lớp bọc tuỳ chọn chưa dựng)');
  if (!hasCompose) problems.push('thiếu compose.yaml');
  // Chỉ xét dòng cấu hình, bỏ dòng comment (comment có thể nhắc FastAPI như lịch sử).
  const active = composeText.split(/\r?\n/).filter(line => !/^\s*#/.test(line)).join('\n');
  if (LEGACY.test(active)) problems.push('compose.yaml còn FastAPI hoặc SQLite');
  return problems;
}

test('DOCKER-01 · cổng emulator theo đặc tả, script npm, docker/dev.Dockerfile và compose.yaml có sẵn', () => {
  const firebase = JSON.parse(readFileSync(join(ROOT, 'firebase.json'), 'utf8'));
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  const composePath = join(ROOT, 'compose.yaml');
  const hasCompose = existsSync(composePath);
  assert.deepEqual(dockerProblems({
    firebase,
    scripts: pkg.scripts,
    hasDockerfile: existsSync(join(ROOT, 'docker', 'dev.Dockerfile')),
    hasCompose,
    composeText: hasCompose ? readFileSync(composePath, 'utf8') : '',
  }), []);
});

test('DOCKER-01-META · ca lỗi có chủ đích: Firestore lệch 8180 bị bắt', () => {
  const firebase = { emulators: { auth: { port: 9099 }, firestore: { port: 8080 }, database: { port: 9000 } } };
  const pkg = { scripts: { emu: 'x', 'emu:seed': 'x', 'emu:test': 'x', dev: 'x' } };
  assert.ok(dockerProblems({ firebase, scripts: pkg.scripts, hasDockerfile: true, hasCompose: true, composeText: '' })
    .includes('cổng firestore 8080 ≠ 8180'));
});

test('DOCKER-01-META · ca lỗi có chủ đích: thiếu Dockerfile và compose còn FastAPI bị bắt', () => {
  const firebase = { emulators: { auth: { port: 9099 }, firestore: { port: 8180 }, database: { port: 9000 } } };
  const pkg = { scripts: { emu: 'x', 'emu:seed': 'x', 'emu:test': 'x', dev: 'x' } };
  const problems = dockerProblems({ firebase, scripts: pkg.scripts, hasDockerfile: false, hasCompose: true, composeText: 'image: fastapi' });
  assert.ok(problems.includes('thiếu docker/dev.Dockerfile (lớp bọc tuỳ chọn chưa dựng)'));
  assert.ok(problems.includes('compose.yaml còn FastAPI hoặc SQLite'));
});
