#!/usr/bin/env node
// Server HTTP cục bộ gọi cùng handler Vercel Function (M1-FUNCTIONS).
// - Mặc định: chỉ mở API dev trên cổng PORT (mặc định 8900), tự đọc emulator hosts trong env.
// - `--all` (npm run dev): dựng emulator + seed + API dev + web Vite cùng lúc bằng node:child_process,
//   không thêm dependency ngoài.
import { createServer } from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = new Set(process.argv.slice(2));
const ALL_MODE = args.has('--all');

function firebaseConfig() {
  const file = process.env.SMTF_FIREBASE_CONFIG
    ? (process.env.SMTF_FIREBASE_CONFIG.startsWith('/') || /^[A-Za-z]:/.test(process.env.SMTF_FIREBASE_CONFIG)
      ? process.env.SMTF_FIREBASE_CONFIG : join(ROOT, process.env.SMTF_FIREBASE_CONFIG))
    : join(ROOT, 'firebase.json');
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return { emulators: {} };
  }
}

function emulatorPorts() {
  const emulators = firebaseConfig().emulators || {};
  return {
    auth: Number(emulators.auth?.port || 9099),
    firestore: Number(emulators.firestore?.port || 8180),
    database: Number(emulators.database?.port || 9000),
  };
}

async function loadHandler() {
  const moduleUrl = pathToFileURL(join(ROOT, 'api', 'index.ts')).href;
  const imported = await import(moduleUrl);
  const handler = imported.default;
  if (!handler || typeof handler.fetch !== 'function') {
    throw new Error('api/index.ts không xuất default handler có fetch(request).');
  }
  return handler;
}

async function readRequestBody(req) {
  const method = (req.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD') return undefined;
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (!chunks.length) return undefined;
  return Buffer.concat(chunks);
}

export async function startApiServer({ port = Number(process.env.PORT || 8900), host = process.env.HOST || '127.0.0.1' } = {}) {
  const handler = await loadHandler();
  const server = createServer(async (req, res) => {
    try {
      const authority = req.headers.host || `${host}:${port}`;
      const url = new URL(req.url || '/', `http://${authority}`);
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (value === undefined) continue;
        if (Array.isArray(value)) for (const item of value) headers.append(key, item);
        else headers.set(key, value);
      }
      const method = (req.method || 'GET').toUpperCase();
      const body = await readRequestBody(req);
      const request = new Request(url, { method, headers, ...(body ? { body } : {}) });
      const response = await handler.fetch(request);
      const outHeaders = {};
      response.headers.forEach((value, key) => { outHeaders[key] = value; });
      res.writeHead(response.status, outHeaders);
      const buffer = Buffer.from(await response.arrayBuffer());
      res.end(buffer);
    } catch (error) {
      console.error('api-dev lỗi:', error);
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: { code: 'INTERNAL', message: 'Lỗi máy chủ' } }));
    }
  });
  await new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(port, host, () => {
      server.off('error', rejectListen);
      resolveListen();
    });
  });
  return server;
}

function canConnect(port, host = '127.0.0.1', timeoutMs = 500) {
  return new Promise(resolveCheck => {
    const socket = connect({ port, host });
    let settled = false;
    const done = value => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolveCheck(value);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

async function waitForPorts(ports, timeoutMs = 60_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const checks = await Promise.all(ports.map(port => canConnect(port)));
    if (checks.every(Boolean)) return true;
    await new Promise(resolveWait => setTimeout(resolveWait, 500));
  }
  return false;
}

function killTree(child) {
  if (!child || child.exitCode !== null) return;
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    } else {
      child.kill('SIGTERM');
    }
  } catch {
    /* tiến trình đã tắt */
  }
}

async function runAll() {
  const projectId = process.env.SMTF_FIREBASE_PROJECT || 'demo-smtf';
  if (!projectId.startsWith('demo-')) {
    console.error(`Từ chối npm run dev: chỉ dùng Firebase Emulator với project demo-* (nhận ${projectId}).`);
    process.exitCode = 1;
    return;
  }
  const ports = emulatorPorts();
  const apiPort = Number(process.env.PORT || 8900);
  const apiHost = process.env.HOST || '127.0.0.1';
  const vitePort = Number(process.env.VITE_PORT || 5173);
  const firebaseBin = process.platform === 'win32' ? 'firebase.cmd' : 'firebase';
  const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';

  Object.assign(process.env, {
    FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST || `127.0.0.1:${ports.firestore}`,
    FIREBASE_AUTH_EMULATOR_HOST: process.env.FIREBASE_AUTH_EMULATOR_HOST || `127.0.0.1:${ports.auth}`,
    FIREBASE_DATABASE_EMULATOR_HOST: process.env.FIREBASE_DATABASE_EMULATOR_HOST || `127.0.0.1:${ports.database}`,
    GCLOUD_PROJECT: process.env.GCLOUD_PROJECT || projectId,
    FIREBASE_PROJECT_ID: process.env.FIREBASE_PROJECT_ID || projectId,
  });

  let emulator = null;
  let web = null;
  let server = null;
  let shuttingDown = false;
  const shutdown = code => {
    if (shuttingDown) return;
    shuttingDown = true;
    try { server?.close(); } catch { /* bỏ qua */ }
    killTree(web);
    killTree(emulator);
    process.exit(code);
  };
  process.once('SIGINT', () => shutdown(0));
  process.once('SIGTERM', () => shutdown(0));

  const alreadyRunning = (await Promise.all([canConnect(ports.auth), canConnect(ports.firestore), canConnect(ports.database)])).every(Boolean);
  if (!alreadyRunning) {
    console.log(`Khởi động Firebase Emulator (${projectId})…`);
    const emulatorOptions = {
      cwd: ROOT,
      env: process.env,
      stdio: 'inherit',
      windowsHide: true,
    };
    const configArgs = process.env.SMTF_FIREBASE_CONFIG ? ['--config', process.env.SMTF_FIREBASE_CONFIG] : [];
    emulator = process.platform === 'win32'
      ? spawn(`${firebaseBin} emulators:start --project ${projectId}${process.env.SMTF_FIREBASE_CONFIG ? ` --config "${process.env.SMTF_FIREBASE_CONFIG}"` : ''}`, { ...emulatorOptions, shell: true })
      : spawn(firebaseBin, ['emulators:start', '--project', projectId, ...configArgs], emulatorOptions);
    emulator.once('exit', code => {
      if (!shuttingDown) {
        console.error(`Emulator đã dừng (mã ${code ?? 0}).`);
        shutdown(code ?? 1);
      }
    });
    const ready = await waitForPorts([ports.auth, ports.firestore, ports.database]);
    if (!ready) {
      console.error('Emulator không sẵn sàng sau 60 giây.');
      shutdown(1);
      return;
    }
  } else {
    console.log('Emulator đã chạy sẵn trên cổng cấu hình, dùng lại và seed lại dữ liệu mẫu.');
  }

  console.log('Seed dữ liệu mẫu vào emulator…');
  const seeded = spawnSync(process.execPath, [join(ROOT, 'firebase', 'seed.mjs')], {
    cwd: ROOT, env: process.env, stdio: 'inherit', windowsHide: true,
  });
  if (seeded.status !== 0) {
    console.error('Seed thất bại.');
    shutdown(seeded.status ?? 1);
    return;
  }

  try {
    server = await startApiServer({ port: apiPort, host: apiHost });
  } catch (error) {
    console.error(`Không mở được API dev trên cổng ${apiPort}: ${error.message}`);
    shutdown(1);
    return;
  }
  const browserHost = apiHost === '0.0.0.0' ? '127.0.0.1' : apiHost;
  console.log(`API dev nghe http://${browserHost}:${apiPort} (dùng Firebase Emulator)`);

  const webDir = join(ROOT, 'outputs', 'smart-traffic', 'web');
  const webHost = apiHost === '0.0.0.0' ? '0.0.0.0' : '127.0.0.1';
  const webOptions = {
    cwd: ROOT,
    env: {
      ...process.env,
      // Web gọi /api/... cùng origin; Vite proxy sang API dev. Nối Firebase Emulator theo cổng của firebase.json.
      VITE_API_BASE: '',
      VITE_API_PROXY: `http://${browserHost}:${apiPort}`,
      VITE_USE_EMULATOR: '1',
      VITE_EMULATOR_HOST: browserHost,
      VITE_EMULATOR_AUTH_PORT: String(ports.auth),
      VITE_EMULATOR_FIRESTORE_PORT: String(ports.firestore),
      VITE_EMULATOR_DATABASE_PORT: String(ports.database),
      VITE_PORT: String(vitePort),
    },
    stdio: 'inherit',
    windowsHide: true,
  };
  const webArgs = ['--prefix', webDir, 'run', 'dev', '--', '--host', webHost];
  web = process.platform === 'win32'
    ? spawn(`${npmBin} --prefix "${webDir}" run dev -- --host ${webHost}`, { ...webOptions, shell: true })
    : spawn(npmBin, webArgs, webOptions);
  web.once('exit', code => {
    if (!shuttingDown) {
      console.error(`Web dev đã dừng (mã ${code ?? 0}).`);
      shutdown(code ?? 1);
    }
  });
}

async function main() {
  if (ALL_MODE) {
    await runAll();
    return;
  }
  const port = Number(process.env.PORT || 8900);
  const host = process.env.HOST || '127.0.0.1';
  const server = await startApiServer({ port, host });
  console.log(`API dev nghe http://${host}:${port} (handler api/index.ts, cổng Function cục bộ)`);
  const stop = () => server.close(() => process.exit(0));
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : '';
if (invokedPath && invokedPath === import.meta.url) {
  main().catch(error => {
    console.error(`Lỗi api-dev: ${error.message}`);
    process.exitCode = 1;
  });
}
