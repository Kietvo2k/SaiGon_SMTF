#!/usr/bin/env node
// Kiểm trước khi phát hành Vercel + Firebase (M5-DEPLOY).
// Các bước: cấu hình vercel.json, .env.example, ngân sách gói public ≤ 80 MB (dùng lại
// scripts/perf/asset-budget.mjs), không có khoá bí mật trong bundle, không gọi domain ngoài
// danh sách cho phép (origin của mình + Firebase), test Security Rules trên Firebase Emulator
// với cổng riêng (KHÔNG dùng cổng mặc định), rồi `npm run check` (bỏ qua bằng --skip-check).
//
// Chạy: node scripts/release/preflight.mjs [--skip-check]
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateBudget } from '../perf/asset-budget.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const BUNDLE_DIR = join(ROOT, 'dist', 'public-demo');
const LFS_POINTER_PREFIX = 'version https://git-lfs.github.com/spec/v1';

// Domain Firebase hợp lệ cho bản public (Auth, Firestore, RTDB). Chỉ dùng giao thức bảo mật.
export const ALLOWED_FIREBASE_HOST_PATTERNS = [
  /^([a-z0-9-]+\.)*firebaseapp\.com$/i,
  /^([a-z0-9-]+\.)*firebaseio\.com$/i,
  /^([a-z0-9-]+\.)*firebasedatabase\.app$/i,
  /^(?:firestore|identitytoolkit|securetoken|firebaseinstallations|firebaseremoteconfig|firebase)\.googleapis\.com$/i,
];

export function isAllowedExternalHost(host) {
  if (typeof host !== 'string' || !host.trim()) return false;
  const value = host.trim().toLowerCase().replace(/\.$/, '');
  return ALLOWED_FIREBASE_HOST_PATTERNS.some(pattern => pattern.test(value));
}

const SECRET_PATTERNS = [
  { name: 'khối private key PEM', re: /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/ },
  { name: 'service account JSON (private_key)', re: /["']type["']\s*:\s*["']service_account["']|["']private_key["']\s*:/ },
  { name: 'khoá truy cập AWS', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'token GitHub', re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b/ },
  { name: 'khoá dạng sk-', re: /\bsk-[A-Za-z0-9_-]{24,}\b/ },
  { name: 'token Slack', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}/ },
  { name: 'giá trị SMTF_CRON_SECRET gán cứng', re: /\bSMTF_CRON_SECRET\s*=\s*["']?[A-Za-z0-9_-]{8,}/ },
  { name: 'giá trị CRON_SECRET gán cứng', re: /\bCRON_SECRET\s*=\s*["']?[A-Za-z0-9_-]{8,}/ },
];

export function scanTextForSecrets(text) {
  const found = [];
  for (const { name, re } of SECRET_PATTERNS) {
    const match = re.exec(text);
    if (match) found.push({ name, sample: match[0].slice(0, 40) });
  }
  return found;
}

export function isSecretFileName(relPath) {
  const base = relPath.split('/').pop().toLowerCase();
  if (base === '.env' || (base.startsWith('.env.') && base !== '.env.example')) return true;
  if (/\.(?:pem|key|p12|pfx)$/i.test(base)) return true;
  if (/service[-_]?account.*\.json$/i.test(base)) return true;
  if (/credential.*\.json$/i.test(base)) return true;
  return false;
}

const HTML_ATTR = /<(?:script|link|img|iframe|source|video|audio|form|embed|object)[^>]+(?:src|href|data|action)\s*=\s*["']([^"']+)["']|url\(\s*["']?([^"')]+)["']?\s*\)|@import\s+(?:url\(\s*)?["']([^"']+)["']/gi;
const META_REFRESH = /http-equiv\s*=\s*["']refresh["'][^>]*content\s*=\s*["'][^"']*url=([^"';]+)/gi;
const JS_NETWORK_PATTERNS = [
  /\b(?:fetch|EventSource|importScripts|sendBeacon)\s*\(\s*["'`]([^"'`]+)["'`]/g,
  /\bWebSocket\s*\(\s*["'`]([^"'`]+)["'`]/g,
  /\.open\s*\(\s*["'][A-Za-z]+["']\s*,\s*["'`]([^"'`]+)["'`]/g,
  /location\.(?:href|assign|replace)\s*(?:=|\()\s*["'`]([^"'`]+)["'`]/g,
  /\.src\s*=\s*["'`]([^"'`]+)["'`]/g,
];

function rawUrls(text, kind) {
  const urls = [];
  if (kind === 'html' || kind === 'css') {
    for (const match of text.matchAll(HTML_ATTR)) urls.push(match[1] || match[2] || match[3] || '');
  }
  if (kind === 'html') {
    for (const match of text.matchAll(META_REFRESH)) urls.push(match[1] || '');
  }
  if (kind === 'js' || kind === 'html') {
    for (const pattern of JS_NETWORK_PATTERNS) {
      for (const match of text.matchAll(pattern)) urls.push(match[1] || '');
    }
  }
  return urls.map(value => value.trim()).filter(Boolean);
}

export function findExternalReferences({ relPath, text }) {
  const ext = extname(relPath).toLowerCase();
  const kind = ext === '.html' || ext === '.htm' ? 'html' : ext === '.css' ? 'css' : (ext === '.js' || ext === '.mjs' ? 'js' : null);
  if (!kind) return [];
  const external = [];
  for (const raw of rawUrls(text, kind)) {
    if (raw.startsWith('data:') || raw.startsWith('blob:') || raw.startsWith('#') || raw.includes('${')) continue;
    if (raw.startsWith('/') && !raw.startsWith('//')) continue;
    if (raw.startsWith('./') || raw.startsWith('../')) continue;
    let url;
    try {
      url = new URL(raw.startsWith('//') ? `https:${raw}` : raw);
    } catch {
      continue;
    }
    if (!['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol)) continue;
    if (isAllowedExternalHost(url.hostname)) continue;
    external.push({ url: raw, host: url.hostname });
  }
  return external;
}

function toPosix(value) {
  return value.split(sep).join('/');
}

function destinationFor(relPath) {
  const path = toPosix(relPath);
  if (path.startsWith('outputs/smart-traffic/web/dist/')) return path.slice('outputs/smart-traffic/web/dist/'.length);
  if (path.startsWith('outputs/hcmc-poc/')) return `hcmc-poc/${path.slice('outputs/hcmc-poc/'.length)}`;
  return path;
}

function listFiles(dir, base = dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full, base));
    else if (entry.isFile()) out.push(toPosix(relative(base, full)));
  }
  return out.sort();
}

function isBinary(buffer) {
  const limit = Math.min(buffer.length, 8192);
  for (let i = 0; i < limit; i++) if (buffer[i] === 0) return true;
  return false;
}

// Tập tệp bundle: ưu tiên dist/public-demo nếu đã dựng, không thì ánh xạ allowlist từ repo.
function bundleEntries(budget) {
  if (existsSync(BUNDLE_DIR) && statSync(BUNDLE_DIR).isDirectory() && listFiles(BUNDLE_DIR).length > 0) {
    return {
      source: 'dist/public-demo',
      entries: listFiles(BUNDLE_DIR).map(rel => ({ rel, full: join(BUNDLE_DIR, rel) })),
    };
  }
  return {
    source: 'allowlist trong repo (chưa có dist/public-demo)',
    entries: budget.files.map(meta => ({ rel: destinationFor(meta.path), full: join(ROOT, meta.path) })),
  };
}

function checkVercelConfig(results) {
  const file = join(ROOT, 'vercel.json');
  if (!existsSync(file)) return results.push({ id: 'VERCEL-CONFIG', ok: false, detail: 'thiếu vercel.json' });
  let config;
  try {
    config = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    return results.push({ id: 'VERCEL-CONFIG', ok: false, detail: `vercel.json không phải JSON: ${error.message}` });
  }
  const problems = [];
  if (config.outputDirectory !== 'dist/public-demo') problems.push('outputDirectory phải là dist/public-demo');
  if (!String(config.buildCommand || '').includes('scripts/release/build-public.mjs')) problems.push('buildCommand phải gọi scripts/release/build-public.mjs');
  const rewrites = config.rewrites || [];
  if (!rewrites.some(item => item.source === '/api/(.*)' && item.destination === '/api')) problems.push('thiếu rewrite /api/(.*) → /api');
  if (!rewrites.some(item => String(item.destination || '').endsWith('/index.html') && item.source !== '/index.html')) problems.push('thiếu rewrite SPA → /index.html');
  const headers = config.headers || [];
  const globalHeaders = headers.filter(item => item.source === '/(.*)' || item.source === '/(.*)' ).flatMap(item => item.headers || []);
  const csp = globalHeaders.find(header => header.key.toLowerCase() === 'content-security-policy')?.value || '';
  if (!csp) problems.push('thiếu header Content-Security-Policy');
  else {
    if (!/default-src\s+'self'/.test(csp)) problems.push("CSP thiếu default-src 'self'");
    if (!/connect-src[^;]*wss:\/\/\*\.firebaseio\.com/.test(csp)) problems.push('CSP connect-src thiếu wss://*.firebaseio.com');
    if (!/connect-src[^;]*firestore\.googleapis\.com/.test(csp)) problems.push('CSP connect-src thiếu Firebase Firestore');
    if (/connect-src[^;]*\s\*/.test(csp)) problems.push('CSP connect-src không được mở wildcard chung');
  }
  const immutable = headers.some(item => item.source === '/assets/(.*)'
    && (item.headers || []).some(header => header.key.toLowerCase() === 'cache-control' && /immutable/.test(header.value)));
  if (!immutable) problems.push('thiếu cache immutable cho tài sản có hash /assets/(.*)');
  results.push({
    id: 'VERCEL-CONFIG',
    ok: problems.length === 0,
    detail: problems.length ? problems.join('; ') : 'rewrite SPA + /api, CSP chỉ origin mình + Firebase, cache asset hash',
  });
}

function checkEnvExample(results) {
  const file = join(ROOT, '.env.example');
  if (!existsSync(file)) return results.push({ id: 'ENV-EXAMPLE', ok: false, detail: 'thiếu .env.example' });
  const text = readFileSync(file, 'utf8');
  const required = [
    'VITE_FIREBASE_API_KEY', 'VITE_FIREBASE_AUTH_DOMAIN', 'VITE_FIREBASE_PROJECT_ID',
    'VITE_FIREBASE_DATABASE_URL', 'VITE_FIREBASE_APP_ID', 'FIREBASE_SERVICE_ACCOUNT_JSON',
    'SMTF_ENABLE_EXTERNAL_ADAPTERS', 'SMTF_ALLOWED_ORIGINS', 'SMTF_CRON_SECRET',
  ];
  const missing = required.filter(key => !new RegExp(`^${key}=`, 'm').test(text));
  const problems = missing.map(key => `thiếu ${key}`);
  if (!/^SMTF_ENABLE_EXTERNAL_ADAPTERS=false\s*$/m.test(text)) problems.push('SMTF_ENABLE_EXTERNAL_ADAPTERS phải mặc định false');
  if (!/^VITE_USE_FIREBASE_EMULATOR=false\s*$/m.test(text)) problems.push('VITE_USE_FIREBASE_EMULATOR phải mặc định false');
  results.push({
    id: 'ENV-EXAMPLE',
    ok: problems.length === 0,
    detail: problems.length ? problems.join('; ') : 'đủ biến web, Function (service account JSON một biến), cờ adapter Nhóm B mặc định tắt',
  });
}

function checkBudget(results) {
  const budget = evaluateBudget({ root: ROOT });
  const problems = [...budget.violations];
  if (!budget.ok || budget.totalBytes > budget.budgetBytes) {
    if (!problems.length) problems.push(`tổng ${budget.totalBytes} byte vượt ngân sách ${budget.budgetBytes}`);
  }
  let bundleInfo = '';
  if (existsSync(BUNDLE_DIR) && listFiles(BUNDLE_DIR).length > 0) {
    const bundleFiles = listFiles(BUNDLE_DIR);
    const expected = new Set(budget.files.map(meta => destinationFor(meta.path)));
    const extra = bundleFiles.filter(file => !expected.has(file));
    const absent = [...expected].filter(file => !bundleFiles.includes(file));
    if (extra.length) problems.push(`dist/public-demo có tệp ngoài allowlist: ${extra.slice(0, 5).join(', ')}`);
    if (absent.length) problems.push(`dist/public-demo thiếu tệp so với allowlist: ${absent.slice(0, 5).join(', ')}`);
    let bundleBytes = 0;
    for (const file of bundleFiles) bundleBytes += statSync(join(BUNDLE_DIR, file)).size;
    if (bundleBytes > budget.budgetBytes) problems.push(`gói dist/public-demo ${bundleBytes} byte vượt ${budget.budgetBytes}`);
    bundleInfo = ` · gói dựng ${bundleFiles.length} tệp ${(bundleBytes / 1048576).toFixed(2)} MB`;
  }
  results.push({
    id: 'PUBLIC-BUDGET',
    ok: problems.length === 0,
    detail: problems.length ? problems.join('; ')
      : `${budget.fileCount} tệp · ${(budget.totalBytes / 1048576).toFixed(2)} MB / ${(budget.budgetBytes / 1048576).toFixed(2)} MB${bundleInfo}`,
  });
  return budget;
}

function checkBundle(results, budget) {
  const { source, entries } = bundleEntries(budget);
  const secretHits = [];
  const domainHits = [];
  const lfsHits = [];
  let textFiles = 0;
  for (const { rel, full } of entries) {
    if (isSecretFileName(rel)) secretHits.push(`${rel} (tên tệp bí mật)`);
    const buffer = readFileSync(full);
    if (buffer.subarray(0, LFS_POINTER_PREFIX.length).toString('utf8') === LFS_POINTER_PREFIX) lfsHits.push(rel);
    if (isBinary(buffer)) continue;
    textFiles += 1;
    const text = buffer.toString('utf8');
    for (const hit of scanTextForSecrets(text)) secretHits.push(`${rel}: ${hit.name}`);
    for (const ref of findExternalReferences({ relPath: rel, text })) domainHits.push(`${rel}: ${ref.url}`);
  }
  results.push({
    id: 'BUNDLE-SECRETS',
    ok: secretHits.length === 0 && lfsHits.length === 0,
    detail: secretHits.length || lfsHits.length
      ? [...secretHits, ...lfsHits.map(file => `${file} (con trỏ Git LFS chưa kéo)` )].slice(0, 10).join('; ')
      : `${entries.length} tệp (${textFiles} văn bản) từ ${source} · không có khoá bí mật/con trỏ LFS`,
  });
  results.push({
    id: 'BUNDLE-DOMAINS',
    ok: domainHits.length === 0,
    detail: domainHits.length
      ? `gọi domain ngoài allowlist: ${domainHits.slice(0, 10).join('; ')}`
      : `không có network tới domain ngoài origin mình + Firebase trong ${entries.length} tệp`,
  });
}

async function isPortFree(port) {
  return new Promise(resolve => {
    const server = createServer();
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
  });
}

async function pickFreePorts(count, min = 8850, max = 8899) {
  const candidates = [];
  for (let port = min; port <= max; port++) candidates.push(port);
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }
  const picked = [];
  for (const port of candidates) {
    if (picked.length >= count) break;
    if (await isPortFree(port)) picked.push(port);
  }
  if (picked.length < count) throw new Error(`không đủ ${count} cổng trống trong ${min}–${max}`);
  return picked;
}

async function checkRules(results) {
  const rulesTest = join(ROOT, 'firebase', 'test', 'rules.test.mjs');
  const rulesFile = join(ROOT, 'firebase', 'firestore.rules');
  const dbRulesFile = join(ROOT, 'firebase', 'database.rules.json');
  const indexesFile = join(ROOT, 'firebase', 'firestore.indexes.json');
  for (const file of [rulesTest, rulesFile, dbRulesFile, indexesFile]) {
    if (!existsSync(file)) {
      results.push({ id: 'RULES-TEST', ok: false, detail: `thiếu tệp ${toPosix(relative(ROOT, file))}` });
      return;
    }
  }
  let tempDir;
  try {
    const [auth, firestore, database, hub, logging, ui] = await pickFreePorts(6);
    tempDir = mkdtempSync(join(tmpdir(), 'smtf-preflight-rules-'));
    const configPath = join(tempDir, 'firebase.json');
    const project = 'demo-smtf-rules';
    writeFileSync(configPath, JSON.stringify({
      firestore: { rules: rulesFile, indexes: indexesFile },
      database: { rules: dbRulesFile },
      emulators: {
        auth: { port: auth },
        firestore: { port: firestore },
        database: { port: database },
        hub: { port: hub },
        logging: { port: logging },
        ui: { enabled: false, port: ui },
        singleProjectMode: true,
      },
    }, null, 2));
    const env = { ...process.env };
    for (const key of ['FIRESTORE_EMULATOR_HOST', 'FIREBASE_AUTH_EMULATOR_HOST', 'FIREBASE_DATABASE_EMULATOR_HOST', 'GCLOUD_PROJECT', 'FIREBASE_PROJECT_ID', 'FIREBASE_PROJECT']) delete env[key];
    env.SMTF_RULES_PROJECT = project;
    const inner = 'node --test --test-reporter=tap firebase/test/rules.test.mjs';
    const onWin = process.platform === 'win32';
    const result = onWin
      ? spawnSync(`firebase.cmd emulators:exec --config "${configPath}" --project ${project} "${inner}"`, {
        cwd: ROOT, env, encoding: 'utf8', shell: true, maxBuffer: 64 * 1024 * 1024, windowsHide: true, timeout: 6 * 60 * 1000,
      })
      : spawnSync('firebase', ['emulators:exec', '--config', configPath, '--project', project, inner], {
        cwd: ROOT, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true, timeout: 6 * 60 * 1000,
      });
    const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
    const pass = /(?:^|\n)(?:#|ℹ)\s*pass\s+(\d+)/.exec(output)?.[1] ?? null;
    const fail = /(?:^|\n)(?:#|ℹ)\s*fail\s+(\d+)/.exec(output)?.[1] ?? null;
    const ok = result.status === 0 && fail === '0' && pass !== null && Number(pass) > 0;
    let detail;
    if (ok) detail = `rules.test.mjs trên emulator (project ${project}, cổng riêng auth:${auth} firestore:${firestore} database:${database}) · pass ${pass}, fail ${fail}`;
    else {
      const tail = output.trim().split(/\r?\n/).slice(-15).join('\n');
      detail = `emulator/rules test thất bại (mã ${result.status ?? 'null'}${result.error ? `, ${result.error.message}` : ''})\n${tail}`;
    }
    results.push({ id: 'RULES-TEST', ok, detail });
  } catch (error) {
    results.push({ id: 'RULES-TEST', ok: false, detail: error.message });
  } finally {
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  }
}

function checkNpmCheck(results, skipCheck) {
  if (skipCheck) {
    results.push({ id: 'NPM-CHECK', ok: true, skipped: true, detail: 'bỏ qua theo --skip-check' });
    return;
  }
  const onWin = process.platform === 'win32';
  const result = onWin
    ? spawnSync('npm.cmd run check', { cwd: ROOT, encoding: 'utf8', shell: true, maxBuffer: 128 * 1024 * 1024, windowsHide: true, timeout: 60 * 60 * 1000 })
    : spawnSync('npm', ['run', 'check'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 128 * 1024 * 1024, windowsHide: true, timeout: 60 * 60 * 1000 });
  const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
  const tail = output.trim().split(/\r?\n/).filter(Boolean).slice(-4).join(' | ');
  const ok = result.status === 0;
  results.push({
    id: 'NPM-CHECK',
    ok,
    detail: ok ? `npm run check xanh · ${tail}` : `npm run check thất bại (mã ${result.status ?? 'null'}${result.error ? `, ${result.error.message}` : ''})\n${output.trim().split(/\r?\n/).slice(-30).join('\n')}`,
  });
}

function parseArgs(argv) {
  const args = { skipCheck: false };
  for (const item of argv) {
    if (item === '--skip-check') args.skipCheck = true;
    else if (item === '--help' || item === '-h') args.help = true;
    else throw new Error(`Tham số không hỗ trợ: ${item}`);
  }
  return args;
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
    return;
  }
  if (args.help) {
    console.log('Cách dùng: node scripts/release/preflight.mjs [--skip-check]');
    return;
  }
  const results = [];
  console.log('Preflight phát hành (M5-DEPLOY)');
  checkVercelConfig(results);
  checkEnvExample(results);
  const budget = checkBudget(results);
  checkBundle(results, budget);
  await checkRules(results);
  checkNpmCheck(results, args.skipCheck);

  for (const item of results) {
    const tag = item.skipped ? 'SKIP' : (item.ok ? 'PASS' : 'FAIL');
    console.log(`[${tag}] ${item.id} · ${item.detail}`);
  }
  const failed = results.filter(item => !item.ok && !item.skipped);
  const skipped = results.filter(item => item.skipped);
  const passed = results.filter(item => item.ok && !item.skipped);
  if (failed.length) {
    console.log(`PREFLIGHT FAIL · ${passed.length} đạt · ${failed.length} lỗi${skipped.length ? ` · ${skipped.length} bỏ qua` : ''}`);
    process.exitCode = 1;
  } else {
    console.log(`PREFLIGHT OK · ${passed.length} đạt${skipped.length ? ` · ${skipped.length} bỏ qua` : ''}`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(`preflight: ${error.message}`);
    process.exitCode = 1;
  });
}

export { checkVercelConfig, checkEnvExample };
