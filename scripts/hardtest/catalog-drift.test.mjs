// CATALOG-DRIFT · kiểm lệch catalog (đặc tả §CATALOG-DRIFT, CATALOG-01).
// Đọc mã thật: chạy codegen --check (so với tệp đã commit) và quét 3D/web tìm định nghĩa chép tay
// cho các hằng số dùng chung đã chuyển vào shared/catalog. Ca lỗi có chủ đích được kiểm ở cuối.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const NAMES = ['VMS_IDS', 'VMS_IDS_32', 'RESTRICTED_NODE_IDS', 'RESTRICTED_NODE_IDS_32', 'BLOCK_HX_NODE_32', 'DEFAULT_API_32', 'CAMERA_ID'];
const SCAN_DIRS = ['outputs/hcmc-poc', 'outputs/smart-traffic/web/src'];
const GENERATED = /catalog-gen\.js$|gen[\\/]catalog\.ts$|\.test\.[cm]?[jt]sx?$|__tests__/;

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (['node_modules', 'dist', 'data'].includes(entry)) continue;
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(m?js|ts|tsx)$/.test(entry)) out.push(full);
  }
  return out;
}

// Trả danh sách "tệp:dòng NAME" nơi NAME được định nghĩa tay (const/let/var NAME = ...), không tính tệp sinh.
export function handWrittenDefinitions(files, names = NAMES) {
  const hits = [];
  const pattern = new RegExp(`\\b(?:const|let|var)\\s+(${names.join('|')})\\s*=`);
  for (const file of files) {
    if (GENERATED.test(file.replaceAll(sep, '/'))) continue;
    readFileSync(file, 'utf8').split(/\r?\n/).forEach((line, i) => {
      const match = pattern.exec(line);
      if (match) hits.push(`${relative(ROOT, file).replaceAll(sep, '/')}:${i + 1} ${match[1]}`);
    });
  }
  return hits;
}

const sourceFiles = () => SCAN_DIRS.flatMap(dir => walk(join(ROOT, dir)));

test('CATALOG-DRIFT · codegen khớp tệp đã commit (gen:catalog --check không diff)', () => {
  const out = execFileSync(process.execPath, ['shared/scripts/gen-catalog.mjs', '--check'], { cwd: ROOT, encoding: 'utf8' });
  assert.match(out, /khớp: .*catalog\.ts/);
  assert.match(out, /khớp: .*catalog-gen\.js/);
});

test('CATALOG-DRIFT · không còn định nghĩa tay hằng số dùng chung ngoài catalog', () => {
  const hits = handWrittenDefinitions(sourceFiles());
  assert.deepEqual(hits, [], `Còn định nghĩa chép tay: ${hits.join('; ')}`);
});

test('CATALOG-DRIFT-META · ca lỗi có chủ đích: định nghĩa tay bị phát hiện', () => {
  const dir = mkdtempSync(join(tmpdir(), 'drift-meta-'));
  try {
    const probe = join(dir, 'probe.js');
    writeFileSync(probe, 'export const VMS_IDS = ["VMS-1", "VMS-2"];\n', 'utf8');
    const hits = handWrittenDefinitions([probe]);
    assert.equal(hits.length, 1, 'Phải bắt đúng một định nghĩa chép tay VMS_IDS.');
    assert.match(hits[0], /VMS_IDS$/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
