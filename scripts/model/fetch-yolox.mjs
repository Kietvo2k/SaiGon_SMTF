#!/usr/bin/env node
// Tải trọng số YOLOX-Nano 416×416 từ release chính thức Megvii-BaseDetection/YOLOX 0.1.1rc0
// vào models/yolox-nano/model.onnx rồi kiểm SHA-256 đúng manifest trước khi lưu (M4-MODEL-SLOT).
// Script này KHÔNG tự chạy trong lát; chủ repo duyệt việc tải rồi chạy `npm run model:fetch`.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const manifestPath = join(repoRoot, 'models', 'yolox-nano', 'manifest.json');
const targetPath = join(repoRoot, 'models', 'yolox-nano', 'model.onnx');

function fail(message, code = 1) {
  console.error(`fetch-yolox: ${message}`);
  process.exitCode = code;
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const force = args.has('--force');
  if (args.has('--help') || args.has('-h')) {
    console.log('Cách dùng: npm run model:fetch [-- --force]\nTải models/yolox-nano/model.onnx từ release chính thức và kiểm SHA-256 theo manifest.');
    return;
  }
  if (!existsSync(manifestPath)) {
    fail(`không thấy ${manifestPath}.`);
    return;
  }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const { source, sha256: expected, license, version } = manifest;
  if (typeof source !== 'string' || typeof expected !== 'string' || !/^[0-9a-f]{64}$/.test(expected)) {
    fail('manifest không có source/sha256 hợp lệ.');
    return;
  }
  if (!source.startsWith('https://github.com/Megvii-BaseDetection/YOLOX/releases/')) {
    fail(`nguồn ${source} không phải release chính thức của Megvii-BaseDetection/YOLOX — từ chối tải.`);
    return;
  }
  if (existsSync(targetPath)) {
    const existing = sha256(readFileSync(targetPath));
    if (existing === expected) {
      console.log(`Đã có models/yolox-nano/model.onnx, SHA-256 khớp manifest — không tải lại.`);
      return;
    }
    if (!force) {
      fail(`models/yolox-nano/model.onnx đã tồn tại nhưng SHA-256 ${existing} khác manifest ${expected}. Dùng --force để tải lại.`);
      return;
    }
  }
  console.log(`Đang tải YOLOX-Nano ${version} (${license}) từ ${source} …`);
  let response;
  try {
    response = await fetch(source, { redirect: 'follow' });
  } catch (error) {
    fail(`không kết nối được: ${error.message}`);
    return;
  }
  if (!response.ok) {
    fail(`máy chủ trả HTTP ${response.status}.`);
    return;
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  const actual = sha256(bytes);
  if (actual !== expected) {
    fail(`SHA-256 tải về ${actual} khác manifest ${expected} — không lưu tệp.`);
    return;
  }
  mkdirSync(dirname(targetPath), { recursive: true });
  const temporary = `${targetPath}.download`;
  writeFileSync(temporary, bytes);
  renameSync(temporary, targetPath);
  console.log(`Đã lưu models/yolox-nano/model.onnx (${bytes.length} byte), SHA-256 khớp manifest, giấy phép ${license}.`);
  console.log(`Ghi nhớ: tệp .onnx thuộc Git LFS (models/.gitattributes); chạy \`git lfs install\` trước khi commit.`);
}

main().catch(error => {
  try {
    rmSync(`${targetPath}.download`, { force: true });
  } catch {
    // bỏ qua
  }
  fail(error instanceof Error ? error.message : String(error));
});
