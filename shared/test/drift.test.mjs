import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const GEN_SCRIPT = join(ROOT, 'shared/scripts/gen-catalog.mjs');
const TS_OUT = join(ROOT, 'shared/gen/catalog.ts');
const JS_OUT = join(ROOT, 'outputs/hcmc-poc/catalog-gen.js');
const HEADER = 'TỆP SINH TỰ ĐỘNG — sửa shared/catalog rồi chạy npm run gen:catalog';
const CODE_NAMES = [
  'RED-LIGHT', 'STOP-LINE', 'LANE', 'WRONG-WAY', 'SPEED', 'PARK',
  'NO-HELMET', 'NO-PRIORITY', 'OVERLOAD', 'WRONG-TURN', 'PHONE', 'NO-SEATBELT',
];

function sourceFiles() {
  const files = [];
  for (const name of readdirSync(join(ROOT, 'outputs/hcmc-poc'))) {
    if (!name.endsWith('.js') && !name.endsWith('.html')) continue;
    if (name === 'catalog-gen.js') continue;
    files.push(join(ROOT, 'outputs/hcmc-poc', name));
  }
  const walk = dir => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) { walk(full); continue; }
      if (!/\.(?:ts|tsx)$/.test(entry.name) || /\.test\.(?:ts|tsx)$/.test(entry.name)) continue;
      files.push(full);
    }
  };
  walk(join(ROOT, 'outputs/smart-traffic/web/src'));
  return files;
}

test('chạy lại codegen ra tệp tạm khớp tuyệt đối tệp đã commit; --check xanh', () => {
  const sameText = (a, b) => a.replace(/\r\n/g, '\n') === b.replace(/\r\n/g, '\n');
  const temp = mkdtempSync(join(tmpdir(), 'smtf-catalog-'));
  try {
    const tsOut = join(temp, 'catalog.ts');
    const jsOut = join(temp, 'catalog-gen.js');
    execFileSync(process.execPath, [GEN_SCRIPT, '--ts', tsOut, '--js', jsOut], { cwd: ROOT, encoding: 'utf8' });
    assert.ok(sameText(readFileSync(tsOut, 'utf8'), readFileSync(TS_OUT, 'utf8')), 'shared/gen/catalog.ts lệch codegen');
    assert.ok(sameText(readFileSync(jsOut, 'utf8'), readFileSync(JS_OUT, 'utf8')), 'outputs/hcmc-poc/catalog-gen.js lệch codegen');
    const checked = execFileSync(process.execPath, [GEN_SCRIPT, '--check'], { cwd: ROOT, encoding: 'utf8' });
    assert.match(checked, /khớp/);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test('cả hai tệp sinh có dòng đầu là chú thích TỆP SINH TỰ ĐỘNG', () => {
  for (const file of [TS_OUT, JS_OUT]) {
    const firstLine = readFileSync(file, 'utf8').split(/\r?\n/, 1)[0];
    assert.ok(firstLine.includes(HEADER), `${file}: dòng đầu thiếu "${HEADER}"`);
  }
});

test('không còn khai báo VMS_IDS, RESTRICTED_NODE_IDS_32 hay CAMERA_ID gán cứng trong mã 3D/web', () => {
  const failures = [];
  const patterns = [
    ['VMS_IDS khai báo mảng', /(?:^|\n)\s*(?:export\s+)?(?:const|let|var)\s+VMS_IDS(?:_32)?\s*=\s*(?:Object\.freeze\(\s*)?\[/],
    ['RESTRICTED_NODE_IDS khai báo mảng', /(?:^|\n)\s*(?:export\s+)?(?:const|let|var)\s+RESTRICTED_NODE_IDS(?:_32)?\s*=\s*(?:Object\.freeze\(\s*)?\[/],
    ['CAMERA_ID gán cứng CAM-', /CAMERA_ID\s*=\s*['"`]CAM-/],
    ['mã VMS viết tay', /['"`]VMS-0[1-9]['"`]/],
  ];
  for (const file of sourceFiles()) {
    const text = readFileSync(file, 'utf8');
    for (const [label, pattern] of patterns) {
      if (pattern.test(text)) failures.push(`${file}: ${label}`);
    }
  }
  assert.deepEqual(failures, []);
});

test('không còn danh sách 10 hoặc 12 mã vi phạm viết tay trong mã 3D/web', () => {
  const failures = [];
  const keyPattern = new RegExp(`(?:^|[,{\\s])['"\`]?(${CODE_NAMES.join('|')})['"\`]?\\s*:`, 'g');
  const codePattern = new RegExp(`['"\`](${CODE_NAMES.join('|')})['"\`]`, 'g');
  for (const file of sourceFiles()) {
    if (file.endsWith('catalog-gen.js') || file.endsWith('catalog.ts')) continue;
    const text = readFileSync(file, 'utf8');
    const keyCount = new Set([...text.matchAll(keyPattern)].map(m => m[1])).size;
    if (keyCount >= 5) failures.push(`${file}: ${keyCount} mã làm khoá nhãn viết tay`);
    for (const match of text.matchAll(/\[[^[\]]*\]/g)) {
      const codes = new Set([...match[0].matchAll(codePattern)].map(m => m[1]));
      if (codes.size >= 5) failures.push(`${file}: mảng mã viết tay (${[...codes].join(', ')})`);
    }
  }
  assert.deepEqual(failures, []);
});

test('3D và web dùng tệp sinh, không đọc JSON seed backend trong mã 3D', () => {
  for (const rel of [
    'outputs/hcmc-poc/signal-plan-32.js',
    'outputs/hcmc-poc/violation-rules-32.js',
    'outputs/hcmc-poc/station-client-32.js',
    'outputs/hcmc-poc/scenarios-32.js',
    'outputs/hcmc-poc/smart-app-32.js',
  ]) {
    assert.match(readFileSync(join(ROOT, rel), 'utf8'), /from '\.\/catalog-gen\.js/, `${rel} chưa import catalog-gen`);
  }
  assert.match(readFileSync(join(ROOT, 'outputs/hcmc-poc/webgpu-materials-24.html'), 'utf8'), /import '\.\/catalog-gen\.js/, 'HTML chưa import catalog-gen');
  for (const rel of [
    'outputs/smart-traffic/web/src/lib/labels.ts',
    'outputs/smart-traffic/web/src/entries/officer/ViolationsTab.tsx',
  ]) {
    assert.match(readFileSync(join(ROOT, rel), 'utf8'), /shared\/gen\/catalog/, `${rel} chưa import catalog sinh`);
  }
  const seedReads = [];
  for (const name of readdirSync(join(ROOT, 'outputs/hcmc-poc'))) {
    if (!name.endsWith('.js') || name === 'catalog-gen.js') continue;
    const codeOnly = readFileSync(join(ROOT, 'outputs/hcmc-poc', name), 'utf8')
      .split(/\r?\n/).map(line => line.replace(/\/\/.*$/, '') + (line.trimStart().startsWith('*') ? '' : '')).join('\n');
    if (/backend\/app\/seed/.test(codeOnly)) seedReads.push(name);
  }
  assert.deepEqual(seedReads, [], 'còn đọc JSON seed backend trong 3D');
});
