#!/usr/bin/env node
// Sinh bản ESM đóng gói sẵn của shared/transport (kèm Firebase JS SDK) cho trang 3D không bundler (M2-STATION).
// Nguồn: shared/transport/index.ts (M1-TRANSPORT) + helper đọc RTDB commands/{id} cho trạm.
// Đích: outputs/hcmc-poc/vendor/transport-v2-32.js (ESM, trình duyệt, không cần importmap cho Firebase).
// Dùng: node scripts/build-transport-esm.mjs [--out <tệp>] [--minify] [--check]
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_OUT = resolve(ROOT, 'outputs/hcmc-poc/vendor/transport-v2-32.js');

export const ENTRY_SOURCE = `
export * from './shared/transport/index.ts';
import { get as rtdbGet, ref as rtdbRef, set as rtdbSet, update as rtdbUpdate } from 'firebase/database';
// Đọc một nhánh RTDB qua transport Firebase đang giữ (dùng cho commands/{command_id} của trạm).
export async function readRtdbPath32(transport, path) {
  const db = transport && typeof transport.databaseInstance === 'function' ? transport.databaseInstance() : null;
  if (!db) return null;
  const snapshot = await rtdbGet(rtdbRef(db, path));
  return snapshot.val();
}
// Ghi một nhánh RTDB qua transport Firebase đang giữ (metrics/số liệu đoạn của trạm → live/segments).
export async function writeRtdbPath32(transport, path, value, options = {}) {
  const db = transport && typeof transport.databaseInstance === 'function' ? transport.databaseInstance() : null;
  if (!db) return false;
  const target = rtdbRef(db, path);
  if (options && options.update) await rtdbUpdate(target, value);
  else await rtdbSet(target, value);
  return true;
}
`;

export async function buildTransportEsm32({ outfile = DEFAULT_OUT, minify = true, write = true } = {}) {
  const result = await build({
    stdin: { contents: ENTRY_SOURCE, resolveDir: ROOT, loader: 'ts', sourcefile: 'transport-v2-entry.ts' },
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: ['es2022'],
    minify,
    legalComments: 'none',
    define: { 'process.env.NODE_ENV': '"production"' },
    banner: { js: '// TỆP SINH TỰ ĐỘNG — chạy node scripts/build-transport-esm.mjs (M2-STATION). Không sửa tay.' },
    outfile,
    write: false,
    logLevel: 'silent',
  });
  const text = result.outputFiles[0].text;
  if (write) {
    mkdirSync(dirname(outfile), { recursive: true });
    writeFileSync(outfile, text, 'utf8');
  }
  return { outfile, bytes: Buffer.byteLength(text), text };
}

export async function checkTransportEsm32({ outfile = DEFAULT_OUT, minify = true } = {}) {
  const built = await buildTransportEsm32({ outfile, minify, write: false });
  let existing = null;
  try { existing = readFileSync(outfile, 'utf8'); } catch { existing = null; }
  if (existing === built.text) {
    console.log(`build-transport-esm: khớp ${outfile} (${built.bytes} byte)`);
    return true;
  }
  console.error(`build-transport-esm: bundle cũ hoặc thiếu tại ${outfile}; chạy lại node scripts/build-transport-esm.mjs`);
  return false;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const outIndex = args.indexOf('--out');
  const outfile = outIndex >= 0 && args[outIndex + 1] ? resolve(args[outIndex + 1]) : DEFAULT_OUT;
  const minify = !args.includes('--no-minify');
  if (args.includes('--check')) {
    const ok = await checkTransportEsm32({ outfile, minify });
    if (!ok) process.exitCode = 1;
  } else {
    const summary = await buildTransportEsm32({ outfile, minify });
    console.log(`build-transport-esm: ${summary.outfile} (${summary.bytes} byte)`);
    if (!statSync(summary.outfile).isFile()) process.exitCode = 1;
  }
}
