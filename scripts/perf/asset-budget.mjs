#!/usr/bin/env node
// M2-ASSETS — Kiểm ngân sách gói tĩnh public theo allowlist public-manifest.json (PUB-01, ASSET-BUDGET).
// Cộng kích thước các tệp được phép; báo lỗi khi vượt 80 MB, khi allowlist chứa tệp bị cấm
// (tiles-18, dữ liệu toàn thành phố, Proj_SmartTraffic, research, work, var, DB, khoá cục bộ…),
// khi thiếu giấy phép/ghi công nguồn, khi manifest dữ liệu khu Bắc không khớp SHA-256,
// hoặc khi HTML/CSS trỏ tài nguyên ra ngoài origin.
//
// Chạy: node scripts/perf/asset-budget.mjs [--json] [--manifest <path>] [--root <dir>] [--budget <bytes>]

import { createHash } from 'node:crypto';
import { existsSync, globSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = resolve(HERE, '../..');

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const toPosix = p => p.split(sep).join('/');

function listFiles(dir) {
  const out = [];
  const walk = current => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) out.push(full);
    }
  };
  walk(dir);
  return out;
}

function collectPath(root, rel, violations, missingLabel = 'allowlist') {
  const full = join(root, rel);
  if (!existsSync(full)) { violations.push(`Thiếu tệp được phép (${missingLabel}): ${rel}`); return []; }
  const stat = statSync(full);
  if (stat.isDirectory()) return listFiles(full).map(file => toPosix(relative(root, file)));
  return [toPosix(rel)];
}

function globFiles(root, pattern) {
  const normalized = toPosix(pattern);
  const results = globSync(normalized, { cwd: root });
  return [...new Set(results.map(p => toPosix(p)).filter(p => existsSync(join(root, p)) && statSync(join(root, p)).isFile()))];
}

function forbiddenTokenMatch(path, token) {
  const lower = path.toLowerCase();
  const t = token.toLowerCase();
  const segments = lower.split('/');
  if (t.endsWith('/')) return segments.includes(t.slice(0, -1));
  if (t === '.db' || t === '.sqlite') return segments.some(s => s.endsWith(t));
  if (t.startsWith('.')) return segments.some(s => s === t || s.startsWith(`${t}.`) || s.startsWith(`${t}-`));
  if (t.includes('.')) return segments.some(s => s === t || s.includes(t));
  return segments.some(s => s === t || s.includes(t));
}

function checkExternalResources(root, files, violations) {
  const pattern = /(?:<(?:script|link|img|iframe|source|video|audio)[^>]+(?:src|href)\s*=\s*["']([^"']+)["'])|(?:url\(\s*["']?([^"')]+)["']?\s*\))/gi;
  for (const file of files) {
    if (!/\.(html?|css)$/i.test(file)) continue;
    const text = readFileSync(join(root, file), 'utf8');
    for (const match of text.matchAll(pattern)) {
      const value = (match[1] || match[2] || '').trim();
      if (!value || value.startsWith('#') || value.startsWith('data:') || value.startsWith('./') || value.startsWith('../') || value.startsWith('/')) continue;
      if (/^(?:https?:)?\/\//i.test(value)) violations.push(`Tài nguyên ngoài origin trong ${file}: ${value}`);
    }
  }
}

function verifyDataManifest(root, rel, violations) {
  const full = join(root, rel);
  if (!existsSync(full)) { violations.push(`Thiếu manifest dữ liệu: ${rel}`); return null; }
  let manifest;
  try { manifest = JSON.parse(readFileSync(full, 'utf8')); }
  catch (error) { violations.push(`Manifest dữ liệu không đọc được: ${rel}`); return null; }
  if (!Array.isArray(manifest.files)) { violations.push(`Manifest dữ liệu thiếu danh sách files: ${rel}`); return null; }
  const baseDir = dirname(full);
  const listed = new Set();
  let verifiedBytes = 0;
  for (const entry of manifest.files) {
    const target = join(baseDir, entry.path);
    listed.add(toPosix(relative(baseDir, target)));
    if (!existsSync(target)) { violations.push(`manifest ${rel} thiếu tệp ${entry.path}`); continue; }
    const bytes = readFileSync(target);
    if (bytes.length !== entry.bytes) violations.push(`manifest ${rel}: kích thước ${entry.path} lệch (${bytes.length} ≠ ${entry.bytes})`);
    if (sha256(bytes) !== entry.sha256) violations.push(`manifest ${rel}: SHA-256 ${entry.path} lệch`);
    verifiedBytes += bytes.length;
  }
  for (const disk of listFiles(baseDir)) {
    const relToBase = toPosix(relative(baseDir, disk));
    if (relToBase === 'manifest.json') continue;
    if (!listed.has(relToBase)) violations.push(`data/bac có tệp không khai báo trong manifest: ${relToBase}`);
  }
  return { files: manifest.files.length, verifiedBytes, version: manifest.version, generatedBy: manifest.generatedBy };
}

export function loadManifest({ root = DEFAULT_ROOT, manifestPath = 'public-manifest.json' } = {}) {
  const full = manifestPath.startsWith('/') || /^[A-Za-z]:/.test(manifestPath) ? manifestPath : join(root, manifestPath);
  if (!existsSync(full)) throw new Error(`Không thấy manifest: ${full}`);
  return JSON.parse(readFileSync(full, 'utf8'));
}

export function evaluateBudget({ root = DEFAULT_ROOT, manifest = null, manifestPath = 'public-manifest.json', budgetBytes = null } = {}) {
  const spec = manifest || loadManifest({ root, manifestPath });
  const violations = [];
  const budget = Number(budgetBytes ?? spec.budgetBytes ?? 80 * 1024 * 1024);
  const fileMeta = new Map();
  const categoryBytes = {};
  const dataManifests = [];

  for (const entry of spec.entries || []) {
    const category = entry.id || entry.role || 'entry';
    const add = (rel, source) => {
      if (!fileMeta.has(rel)) fileMeta.set(rel, { path: rel, bytes: statSync(join(root, rel)).size, id: category, role: entry.role || '', source });
      categoryBytes[category] = (categoryBytes[category] || 0) + 0;
    };
    if (entry.path) for (const rel of collectPath(root, toPosix(entry.path), violations)) add(rel, entry.path);
    for (const p of entry.paths || []) for (const rel of collectPath(root, toPosix(p), violations)) add(rel, p);
    if (entry.glob) {
      const found = globFiles(root, entry.glob);
      if (!found.length) violations.push(`Glob không khớp tệp nào: ${entry.glob}`);
      for (const rel of found) add(rel, entry.glob);
    }
    if (entry.webBuild) {
      const dist = toPosix(entry.webBuild.dir || '');
      const distFull = dist ? join(root, dist) : '';
      const hasDist = dist && existsSync(distFull) && statSync(distFull).isDirectory() && listFiles(distFull).length > 0;
      if (hasDist) {
        for (const rel of collectPath(root, dist, violations, 'web build dist')) add(rel, dist);
      } else {
        const used = [];
        for (const p of entry.webBuild.fallback || []) {
          const rels = collectPath(root, toPosix(p), violations, 'web nguồn');
          for (const rel of rels) { add(rel, p); used.push(rel); }
        }
        if (!used.length) violations.push('Web 2D không có dist và cũng không có tệp nguồn nào trong fallback');
      }
    }
    if (entry.verifyDataManifest) {
      const result = verifyDataManifest(root, toPosix(entry.verifyDataManifest), violations);
      if (result) dataManifests.push({ manifest: toPosix(entry.verifyDataManifest), ...result });
    }
  }

  // Cộng theo loại.
  for (const meta of fileMeta.values()) categoryBytes[meta.id] = (categoryBytes[meta.id] || 0) + meta.bytes;

  // Cấm các đường dẫn trong danh sách forbidden (khớp tệp/thư mục hoặc mẫu tên).
  const forbidden = spec.forbidden || [];
  for (const meta of fileMeta.values()) {
    for (const token of forbidden) {
      const t = toPosix(token);
      const direct = !t.includes('*') && (meta.path === t || meta.path.startsWith(`${t.replace(/\/$/, '')}/`));
      if (direct || forbiddenTokenMatch(meta.path, token)) {
        violations.push(`Allowlist chứa tệp bị cấm (${token}): ${meta.path}`);
      }
    }
  }

  // Giấy phép/ghi công nguồn phải có và nằm trong gói.
  for (const rel of spec.attribution || []) {
    const p = toPosix(rel);
    if (!existsSync(join(root, p))) violations.push(`Thiếu tệp giấy phép/ghi công: ${p}`);
    else if (!fileMeta.has(p)) violations.push(`Tệp giấy phép/ghi công chưa nằm trong allowlist: ${p}`);
  }

  checkExternalResources(root, [...fileMeta.keys()].sort(), violations);

  let totalBytes = 0;
  const files = [];
  for (const meta of [...fileMeta.values()].sort((a, b) => a.path.localeCompare(b.path))) {
    const buffer = readFileSync(join(root, meta.path));
    totalBytes += buffer.length;
    files.push({ ...meta, bytes: buffer.length, sha256: sha256(buffer) });
  }
  if (totalBytes > budget) violations.push(`Vượt ngân sách: ${totalBytes} byte > ${budget} byte (${(totalBytes / 1048576).toFixed(2)} MB > ${(budget / 1048576).toFixed(2)} MB)`);

  return {
    ok: violations.length === 0,
    version: spec.version || null,
    totalBytes, budgetBytes: budget,
    fileCount: files.length,
    categoryBytes,
    files,
    dataManifests,
    violations
  };
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const item = argv[i];
    if (!item.startsWith('--')) continue;
    const key = item.slice(2);
    if (key === 'json') { args.json = true; continue; }
    const value = argv[++i];
    if (value === undefined) throw new Error(`Thiếu giá trị cho --${key}`);
    args[key] = value;
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const root = args.root ? resolve(args.root) : DEFAULT_ROOT;
  const budgetBytes = args.budget !== undefined ? Number(args.budget) : null;
  if (budgetBytes !== null && !Number.isFinite(budgetBytes)) throw new Error('--budget phải là số byte');
  const result = evaluateBudget({ root, manifestPath: args.manifest || 'public-manifest.json', budgetBytes });
  if (args.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    const mb = bytes => `${(bytes / 1048576).toFixed(2)} MB`;
    for (const [id, bytes] of Object.entries(result.categoryBytes)) console.log(`  ${id.padEnd(22)} ${mb(bytes)}`);
    if (result.ok) console.log(`ASSET-BUDGET OK · ${result.fileCount} tệp · ${mb(result.totalBytes)} / ${mb(result.budgetBytes)}`);
    else {
      for (const violation of result.violations) console.error(`ASSET-BUDGET VIOLATION: ${violation}`);
      console.log(`ASSET-BUDGET FAIL · ${result.fileCount} tệp · ${mb(result.totalBytes)} / ${mb(result.budgetBytes)} · ${result.violations.length} lỗi`);
    }
  }
  if (!result.ok) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (error) { console.error(`asset-budget: ${error.message}`); process.exitCode = 1; }
}
