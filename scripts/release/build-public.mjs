#!/usr/bin/env node
// Dựng gói public Vercel từ commit hiện tại (M5-DEPLOY).
// - Build SPA web (outputs/smart-traffic/web) bằng Vite.
// - Lấy đúng các tệp trong allowlist public-manifest.json đã kiểm ngân sách ASSET-BUDGET
//   (qua scripts/perf/asset-budget.mjs): web dist ra gốc gói, outputs/hcmc-poc → /hcmc-poc/,
//   tệp shared/ giữ nguyên đường dẫn tương đối.
// - Không chép bất kỳ tệp nào ngoài allowlist. Ghi manifest phát hành ở
//   work/smtf-agent/release/release-manifest.json (ngoài thư mục phục vụ tĩnh, bị gitignore,
//   để gói public chỉ chứa tệp được phép).
//
// Chạy: node scripts/release/build-public.mjs
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateBudget, loadManifest } from '../perf/asset-budget.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const WEB_ROOT = join(ROOT, 'outputs', 'smart-traffic', 'web');
const OUTPUT_DIR = join(ROOT, 'dist', 'public-demo');
const MANIFEST_PATH = join(ROOT, 'work', 'smtf-agent', 'release', 'release-manifest.json');
const LFS_POINTER_PREFIX = 'version https://git-lfs.github.com/spec/v1';

const sha256 = value => createHash('sha256').update(value).digest('hex');
const toPosix = value => value.split(sep).join('/');

function findVite() {
  const candidates = [
    join(WEB_ROOT, 'node_modules', 'vite', 'bin', 'vite.js'),
    join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'),
  ];
  return candidates.find(file => existsSync(file)) ?? null;
}

function buildWeb() {
  const vite = findVite();
  if (!vite) throw new Error('Không thấy vite (chạy npm ci ở thư mục gốc trước).');
  const result = spawnSync(process.execPath, [vite, 'build'], {
    cwd: WEB_ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
  });
  if (result.status !== 0) {
    process.stderr.write(result.stdout ?? '');
    process.stderr.write(result.stderr ?? '');
    throw new Error(`vite build thất bại (mã ${result.status ?? 'null'}).`);
  }
  const dist = join(WEB_ROOT, 'dist');
  if (!existsSync(join(dist, 'index.html'))) throw new Error('vite build không sinh ra outputs/smart-traffic/web/dist/index.html.');
  return dist;
}

function destinationFor(relPath) {
  const path = toPosix(relPath);
  if (path.startsWith('outputs/smart-traffic/web/dist/')) {
    return path.slice('outputs/smart-traffic/web/dist/'.length);
  }
  if (path.startsWith('outputs/hcmc-poc/')) {
    return `hcmc-poc/${path.slice('outputs/hcmc-poc/'.length)}`;
  }
  return path;
}

function listFiles(dir, base = dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full, base));
    else if (entry.isFile()) out.push(toPosix(relative(base, full)));
  }
  return out;
}

function gitHead() {
  const result = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
  return result.status === 0 ? result.stdout.trim() : null;
}

function digestFile(relPath) {
  const full = join(ROOT, relPath);
  return existsSync(full) ? sha256(readFileSync(full)) : null;
}

function main() {
  console.log('Dựng web SPA…');
  buildWeb();

  const budget = evaluateBudget({ root: ROOT });
  if (!budget.ok) {
    for (const violation of budget.violations) console.error(`ASSET-BUDGET VIOLATION: ${violation}`);
    throw new Error(`Allowlist/ngân sách không đạt (${budget.violations.length} lỗi).`);
  }

  rmSync(OUTPUT_DIR, { recursive: true, force: true });
  mkdirSync(OUTPUT_DIR, { recursive: true });

  const files = [];
  let totalBytes = 0;
  for (const meta of budget.files) {
    const bytes = readFileSync(join(ROOT, meta.path));
    if (bytes.subarray(0, LFS_POINTER_PREFIX.length).toString('utf8') === LFS_POINTER_PREFIX) {
      throw new Error(`Tệp trong gói vẫn là con trỏ Git LFS (chưa kéo nội dung): ${meta.path}`);
    }
    const dest = destinationFor(meta.path);
    const target = join(OUTPUT_DIR, dest);
    if (relative(OUTPUT_DIR, target).startsWith('..')) throw new Error(`Đích ngoài thư mục gói: ${meta.path}`);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(ROOT, meta.path), target);
    files.push({ path: dest, bytes: bytes.length, sha256: sha256(bytes), source: meta.path });
    totalBytes += bytes.length;
  }

  // Đối chiếu: thư mục gói chỉ chứa đúng các tệp đã chép, không thừa.
  const expected = new Set(files.map(file => file.path));
  const extra = listFiles(OUTPUT_DIR).filter(file => !expected.has(file));
  if (extra.length) throw new Error(`Gói có tệp ngoài allowlist: ${extra.slice(0, 10).join(', ')}`);

  const manifest = {
    schemaVersion: 1,
    commit: gitHead(),
    contractDigest: digestFile('docs/agent/CONTRACT-PUBLIC-DEMO.md'),
    specDigest: digestFile('docs/agent/PUBLIC-DEMO-SPEC.md'),
    generatedAt: new Date().toISOString(),
    manifestVersion: loadManifest({ root: ROOT }).version ?? null,
    artifacts: {
      vercel: {
        totalBytes,
        budgetBytes: budget.budgetBytes,
        fileCount: files.length,
        files: files.sort((a, b) => a.path.localeCompare(b.path)),
      },
    },
  };
  mkdirSync(dirname(MANIFEST_PATH), { recursive: true });
  writeFileSync(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);

  console.log(`BUILD-PUBLIC OK · ${files.length} tệp · ${(totalBytes / 1048576).toFixed(2)} MB / ${(budget.budgetBytes / 1048576).toFixed(2)} MB · ${toPosix(relative(ROOT, OUTPUT_DIR))}`);
  console.log(`Manifest: ${toPosix(relative(ROOT, MANIFEST_PATH))}`);
}

try {
  main();
} catch (error) {
  console.error(`build-public: ${error.message}`);
  process.exitCode = 1;
}
