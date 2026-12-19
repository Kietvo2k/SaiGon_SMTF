// M2-BENCH: đo hiệu năng cảnh 3D không dependency.
// Chỉ dùng Node 24 chuẩn: WebSocket toàn cục (CDP), child_process, node:http.
//
// Chạy:
//   node scripts/perf/bench-3d.mjs --quality high --width 1920 --height 1080
//   node scripts/perf/bench-3d.mjs --width 1366 --height 768 --headed
//
// Tham số: --url (đường dẫn + query, mặc định trang smart khu Bắc), --quality lite|high|auto,
// --width, --height, --warmup (giây, mặc định 20), --window (giây, mặc định 60),
// --timeout (giây chờ sẵn sàng, mặc định 180), --out (mặc định work/perf/bench-<thời gian>.json),
// --headed (bỏ headless). Biến môi trường CHROME ghi đè đường dẫn Chrome.

import { execFileSync, spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { cpus, release, tmpdir, totalmem } from 'node:os';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DEFAULT_URL = '/outputs/hcmc-poc/webgpu-materials-24.html?v=32a&app=smart&region=bac';
export const DEFAULT_CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
export const SLOW_FRAME_MS = 100;
const QUALITIES = ['lite', 'high', 'auto'];

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json',
  '.wasm': 'application/wasm', '.ktx2': 'application/octet-stream', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
  '.hdr': 'application/octet-stream', '.bin': 'application/octet-stream', '.csv': 'text/csv; charset=utf-8',
};

const sleep = ms => new Promise(done => setTimeout(done, ms));
const round = (value, digits = 1) => (value === null || value === undefined ? null : Number(value.toFixed(digits)));

// ---------- Hàm thuần: thống kê và URL (có test riêng) ----------

// Trung vị chuẩn: số chẵn lấy trung bình hai giá trị giữa.
export function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Phân vị theo hạng gần nhất (nearest-rank): p95 = phần tử thứ ceil(0.95·n).
export function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank - 1))];
}

// Khoảng cách giữa các khung liên tiếp trong cửa sổ [startMs, endMs].
export function windowDeltas(frameTimes, startMs, endMs) {
  const inWindow = frameTimes.filter(t => t >= startMs && t <= endMs);
  const deltas = [];
  for (let i = 1; i < inWindow.length; i++) deltas.push(inWindow[i] - inWindow[i - 1]);
  return deltas;
}

// FPS trung vị = 1000 / trung vị thời gian khung (không lấy trung vị của FPS từng khung).
export function frameStats(deltas, slowMs = SLOW_FRAME_MS) {
  const medianFrameMs = median(deltas);
  return {
    frameCount: deltas.length,
    medianFrameMs: round(medianFrameMs, 2),
    medianFps: medianFrameMs ? round(1000 / medianFrameMs, 1) : null,
    p95FrameMs: round(percentile(deltas, 95), 2),
    maxFrameMs: deltas.length ? round(Math.max(...deltas), 2) : null,
    slowFrames: deltas.filter(d => d > slowMs).length,
    slowThresholdMs: slowMs,
  };
}

export function buildUrl(origin, { url = DEFAULT_URL, quality = null } = {}) {
  const target = new URL(url, origin);
  if (quality) target.searchParams.set('quality', quality);
  return target.href;
}

export function parseOptions(argv) {
  const { values } = parseArgs({
    args: argv,
    strict: true,
    options: {
      url: { type: 'string' }, quality: { type: 'string' }, width: { type: 'string' }, height: { type: 'string' },
      warmup: { type: 'string' }, window: { type: 'string' }, timeout: { type: 'string' }, out: { type: 'string' },
      headed: { type: 'boolean' }, idle: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
    },
  });
  const int = (raw, name, fallback, min) => {
    if (raw === undefined) return fallback;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < min) throw new Error(`--${name} phải là số nguyên ≥ ${min}.`);
    return n;
  };
  const quality = values.quality ?? null;
  if (quality !== null && !QUALITIES.includes(quality)) throw new Error(`--quality phải là ${QUALITIES.join('|')}.`);
  return {
    help: Boolean(values.help),
    url: values.url ?? DEFAULT_URL,
    quality,
    width: int(values.width, 'width', 1920, 320),
    height: int(values.height, 'height', 1080, 240),
    warmupSec: int(values.warmup, 'warmup', 20, 0),
    windowSec: int(values.window, 'window', 60, 1),
    timeoutMs: int(values.timeout, 'timeout', 300, 1) * 1000,
    out: values.out ? resolve(values.out) : null,
    headed: Boolean(values.headed),
    idle: Boolean(values.idle),
  };
}

// ---------- Hạ tầng: server tĩnh, CDP, Chrome ----------

export function startStaticServer(root) {
  return new Promise((done, fail) => {
    const server = createServer((req, res) => {
      let pathname;
      try {
        pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      } catch {
        res.writeHead(400).end();
        return;
      }
      let target = resolve(root, `.${pathname}`);
      if (target !== root && !target.startsWith(root + sep)) {
        res.writeHead(403).end();
        return;
      }
      if (existsSync(target) && statSync(target).isDirectory()) target = join(target, 'index.html');
      if (!existsSync(target) || !statSync(target).isFile()) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { 'Content-Type': MIME[extname(target).toLowerCase()] ?? 'application/octet-stream' });
      createReadStream(target).pipe(res);
    });
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => done(server));
  });
}

// Mã khởi tạo chạy trước mọi script trang:
// - lắng nghe sự kiện sẵn sàng và ghi mốc khung hình (rAF);
// - đếm khung THẬT được vẽ: app smart bỏ khung để giới hạn FPS (smartFpsCap32), nên nhịp rAF không phản ánh
//   số khung được vẽ. Mỗi lần GPUQueue.submit đánh dấu một khung vẽ; khung rAF kế tiếp ghi nhận mốc đó;
// - activity: phát pointermove mỗi 2 s để app coi như có người thao tác (tránh hạ xuống 15 FPS sau 60 s rảnh).
function initScript({ activity }) {
  return `(() => {
  const b = (window.__bench = { readyAt: null, firstFrameAt: null, frames: [], renderFrames: [], marks: {} });
  let submitted = false;
  if (typeof GPUQueue !== 'undefined') {
    const submit = GPUQueue.prototype.submit;
    GPUQueue.prototype.submit = function (commands) { submitted = true; return submit.call(this, commands); };
  }
  window.addEventListener('citylab:renderer-ready', () => { if (b.readyAt === null) b.readyAt = performance.now(); }, { once: true });
  const tick = t => {
    b.frames.push(t);
    if (submitted) { b.renderFrames.push(t); submitted = false; }
    if (b.readyAt !== null && b.firstFrameAt === null) b.firstFrameAt = t;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  if (${activity ? 'true' : 'false'}) setInterval(() => window.dispatchEvent(new Event('pointermove')), 2000);
})();`;
}

const GPU_EXPR = `(async () => {
  const out = { webgpu: false, adapter: null, webgl: null, error: null };
  try {
    if (navigator.gpu) {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter) {
        const info = adapter.info || (adapter.requestAdapterInfo ? await adapter.requestAdapterInfo() : null) || {};
        out.webgpu = true;
        out.adapter = { vendor: info.vendor || '', architecture: info.architecture || '', device: info.device || '', description: info.description || '' };
      }
    }
  } catch (e) { out.error = String(e); }
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (gl) {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      out.webgl = {
        vendor: gl.getParameter(dbg ? dbg.UNMASKED_VENDOR_WEBGL : gl.VENDOR),
        renderer: gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
      };
      const lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
    }
  } catch (e) { out.error = (out.error || '') + String(e); }
  return out;
})()`;

function connectCdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  const pending = new Map();
  let nextId = 0;
  ws.onmessage = event => {
    const message = JSON.parse(event.data);
    const waiter = pending.get(message.id);
    if (!waiter) return;
    pending.delete(message.id);
    if (message.error) waiter.reject(new Error(`CDP ${message.error.message}`));
    else waiter.resolve(message.result);
  };
  const ready = new Promise((done, fail) => {
    ws.onopen = () => done();
    ws.onerror = () => fail(new Error('Không mở được WebSocket CDP.'));
  });
  return {
    ready,
    send(method, params = {}) {
      const id = ++nextId;
      ws.send(JSON.stringify({ id, method, params }));
      return new Promise((resolveSend, rejectSend) => pending.set(id, { resolve: resolveSend, reject: rejectSend }));
    },
    close() {
      try { ws.close(); } catch { /* đã đóng */ }
    },
  };
}

async function evaluate(cdp, expression, awaitPromise = false) {
  const result = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (result.exceptionDetails) {
    const detail = result.exceptionDetails.exception?.description ?? result.exceptionDetails.text;
    throw new Error(`Runtime: ${detail}`);
  }
  return result.result.value;
}

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status} tại ${url}`);
  return response.json();
}

function launchChrome(opts, profileDir, chromePath) {
  const args = [
    '--remote-debugging-port=0',
    `--user-data-dir=${profileDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--enable-unsafe-webgpu',
    '--enable-gpu',
    '--ignore-gpu-blocklist',
    '--use-angle=d3d11',
    `--window-size=${opts.width},${opts.height}`,
  ];
  if (!opts.headed) args.push('--headless=new');
  args.push('about:blank');
  return spawn(chromePath, args, { stdio: 'ignore', windowsHide: true });
}

// Chế độ hiện hành: có/không thao tác mô phỏng.
function modeLabel(opts) {
  return `${opts.headed ? 'headed' : 'headless-new'}${opts.idle ? '' : ' + thao tác mô phỏng'}`;
}

// Chrome với cổng 0 ghi cổng thật vào DevToolsActivePort trong thư mục hồ sơ.
async function readDevToolsPort(profileDir, chrome) {
  const file = join(profileDir, 'DevToolsActivePort');
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (chrome.exitCode !== null) throw new Error(`Chrome thoát sớm (mã ${chrome.exitCode}).`);
    if (existsSync(file)) {
      const port = Number(readFileSync(file, 'utf8').split(/\r?\n/)[0]);
      if (Number.isInteger(port) && port > 0) return port;
    }
    await sleep(100);
  }
  throw new Error('Chrome không mở cổng DevTools trong 20 giây.');
}

function stopChrome(chrome) {
  if (!chrome || chrome.exitCode !== null || !chrome.pid) return;
  if (process.platform === 'win32') {
    try { execFileSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* đã thoát */ }
  } else {
    chrome.kill('SIGKILL');
  }
}

function removeDir(dir) {
  try {
    // Chrome nhả khoá tệp chậm sau khi thoát, nên thử lại nhiều lần.
    rmSync(dir, { recursive: true, force: true, maxRetries: 30, retryDelay: 500 });
  } catch (error) {
    console.warn(`Không xoá được thư mục tạm ${dir}: ${error.message}`);
  }
}

// ---------- Đo ----------

function gitInfo() {
  const git = args => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  return {
    commit: git(['rev-parse', 'HEAD']).trim(),
    dirty: git(['status', '--porcelain', '--untracked-files=no']).trim().length > 0,
  };
}

function hardwareInfo() {
  const cpu = cpus();
  return {
    cpu: cpu[0]?.model ?? null,
    cores: cpu.length,
    ramGB: round(totalmem() / 2 ** 30, 1),
    os: `${process.platform} ${release()}`,
  };
}

export async function runBench(opts) {
  const chromePath = process.env.CHROME || DEFAULT_CHROME;
  if (!existsSync(chromePath)) throw new Error(`Không thấy Chrome tại ${chromePath} (đặt biến CHROME).`);
  const server = await startStaticServer(ROOT);
  const origin = `http://127.0.0.1:${server.address().port}`;
  const url = buildUrl(origin, opts);
  const profileDir = mkdtempSync(join(tmpdir(), 'bench3d-'));
  let chrome = null;
  let cdp = null;
  const result = {
    schema: 'bench-3d/1',
    at: new Date().toISOString(),
    ...gitInfo(),
    path: new URL(url).pathname + new URL(url).search,
    params: {
      quality: opts.quality, width: opts.width, height: opts.height,
      warmupSec: opts.warmupSec, windowSec: opts.windowSec, mode: modeLabel(opts),
    },
    hardware: hardwareInfo(),
    status: 'failed',
  };
  try {
    chrome = launchChrome(opts, profileDir, chromePath);
    const port = await readDevToolsPort(profileDir, chrome);
    const version = await fetchJson(`http://127.0.0.1:${port}/json/version`);
    const page = (await fetchJson(`http://127.0.0.1:${port}/json/list`)).find(item => item.type === 'page');
    if (!page) throw new Error('Không tìm thấy tab trang trong Chrome.');
    result.browser = version.Browser;

    cdp = connectCdp(page.webSocketDebuggerUrl);
    await cdp.ready;
    await cdp.send('Page.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: opts.width, height: opts.height, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: initScript({ activity: !opts.idle }) });

    const navigated = await cdp.send('Page.navigate', { url });
    if (navigated.errorText) throw new Error(`Điều hướng lỗi: ${navigated.errorText}`);

    // Sẵn sàng = sự kiện citylab:renderer-ready (webgpu-materials-24.js, sau khi biên dịch pipeline).
    const readyDeadline = Date.now() + opts.timeoutMs;
    let readyAt = null;
    while (readyAt === null) {
      if (Date.now() > readyDeadline) throw new Error(`Quá ${opts.timeoutMs / 1000}s chưa có citylab:renderer-ready.`);
      try {
        readyAt = await evaluate(cdp, 'window.__bench ? window.__bench.readyAt : null');
      } catch { /* trang đang chuyển tài liệu */ }
      if (readyAt === null) await sleep(250);
    }

    const saverState = `document.querySelector('#saveToggle32') ? document.querySelector('#saveToggle32').checked : null`;
    await sleep(opts.warmupSec * 1000);
    await evaluate(cdp, 'window.__bench.marks.start = performance.now()');
    const saverAtStart = await evaluate(cdp, saverState);
    await sleep(opts.windowSec * 1000);
    await evaluate(cdp, 'window.__bench.marks.end = performance.now()');
    const data = await evaluate(cdp, `({
      frames: window.__bench.frames,
      renderFrames: window.__bench.renderFrames,
      start: window.__bench.marks.start,
      end: window.__bench.marks.end,
      readyAt: window.__bench.readyAt,
      firstFrameAt: window.__bench.firstFrameAt,
      backend: document.body.dataset.backend || null,
      quality: document.body.dataset.quality || null,
      smartApp: Boolean(window.__smartApp),
      viewport: { width: innerWidth, height: innerHeight },
      heapBytes: performance.memory ? performance.memory.usedJSHeapSize : null,
      saverAtEnd: ${saverState},
    })`);
    const gpu = await evaluate(cdp, GPU_EXPR, true);

    const deltas = windowDeltas(data.frames, data.start, data.end);
    const drawnDeltas = windowDeltas(data.renderFrames, data.start, data.end);
    const software = /swiftshader/i.test(JSON.stringify(gpu));
    Object.assign(result, {
      status: deltas.length >= 2 ? 'ok' : 'failed',
      gpu,
      software,
      backend: data.backend,
      bodyQuality: data.quality,
      smartApp: data.smartApp,
      viewport: data.viewport,
      entry: {
        signal: 'citylab:renderer-ready',
        readyMs: round(data.readyAt, 0),
        firstFrameMs: round(data.firstFrameAt, 0),
        enterMs: round(data.firstFrameAt ?? data.readyAt, 0),
      },
      // Nhịp rAF (theo brief). Không phải số khung app vẽ: xem drawn.
      frames: { windowMs: round(data.end - data.start, 0), ...frameStats(deltas) },
      // Khung app THỰC vẽ (có GPUQueue.submit). Đây là số dùng cho FPS hiệu năng; null nếu không phải WebGPU.
      drawn: drawnDeltas.length >= 2 ? frameStats(drawnDeltas) : null,
      saver: { atStart: saverAtStart, atEnd: data.saverAtEnd },
      activity: !opts.idle,
      heapMB: data.heapBytes === null ? null : round(data.heapBytes / 2 ** 20, 1),
    });
    if (deltas.length < 2) result.error = 'Cửa sổ đo có dưới 2 khung.';
  } catch (error) {
    result.error = error.message;
  } finally {
    cdp?.close();
    stopChrome(chrome);
    server.closeAllConnections?.();
    server.close();
    removeDir(profileDir);
  }
  return result;
}

export function formatSummary(result, outPath) {
  const lines = [
    `Bench 3D · ${result.params.mode} · quality=${result.params.quality ?? 'mặc định'} · ${result.viewport?.width ?? result.params.width}×${result.viewport?.height ?? result.params.height}`,
    `Trạng thái: ${result.status}${result.error ? ` (${result.error})` : ''}`,
    `Backend: ${result.backend ?? 'không rõ'} · GPU: ${result.gpu?.webgl?.renderer ?? result.gpu?.adapter?.description ?? 'không rõ'}${result.software ? ' · CẢNH BÁO: SwiftShader (phần mềm), chạy lại với --headed' : ''}`,
    `Vào cảnh: ${result.entry?.enterMs ?? '—'} ms từ điều hướng (tín hiệu ${result.entry?.signal ?? '—'})`,
    `Khung app vẽ thật: median ${result.drawn?.medianFps ?? '—'} FPS · p95 ${result.drawn?.p95FrameMs ?? '—'} ms · khung >${SLOW_FRAME_MS} ms: ${result.drawn?.slowFrames ?? '—'} · số khung ${result.drawn?.frameCount ?? 0}`,
    `Nhịp rAF: median ${result.frames?.medianFps ?? '—'} FPS · p95 ${result.frames?.p95FrameMs ?? '—'} ms · khung >${SLOW_FRAME_MS} ms: ${result.frames?.slowFrames ?? '—'} · khung đo: ${result.frames?.frameCount ?? 0}`,
    `Tiết kiệm tài nguyên: đầu cửa sổ ${result.saver?.atStart ?? '—'}, cuối cửa sổ ${result.saver?.atEnd ?? '—'}`,
    `Heap JS: ${result.heapMB ?? '—'} MB · commit ${result.commit?.slice(0, 12)}${result.dirty ? ' (có sửa chưa commit)' : ''}`,
  ];
  if (outPath) lines.push(`Kết quả: ${outPath}`);
  return lines.join('\n');
}

async function main() {
  const opts = parseOptions(process.argv.slice(2));
  if (opts.help) {
    console.log('node scripts/perf/bench-3d.mjs [--quality lite|high|auto] [--width N] [--height N] [--warmup 20] [--window 60] [--timeout 300] [--url /path?query] [--out file.json] [--headed] [--idle]');
    return 0;
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outPath = opts.out ?? join(ROOT, 'work', 'perf', `bench-${stamp}.json`);
  const result = await runBench(opts);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
  console.log(formatSummary(result, outPath));
  return result.status === 'ok' ? 0 : 1;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().then(code => { process.exitCode = code; }, error => {
    console.error(`bench-3d: ${error.message}`);
    process.exitCode = 1;
  });
}
