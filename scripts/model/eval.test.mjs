// Test Node cho scripts/model/eval.mjs, manifest, bộ ground truth mẫu và script sinh ảnh
// (M4-MODEL-SLOT). Không tải mô hình thật; onnxruntime chỉ được nạp khi có ảnh ground truth.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateManifest } from '../../shared/ai/detector.ts';
import { MISSING_MODEL_MESSAGE, loadGroundTruth, parseArgs, repoRoot } from './eval.mjs';
import { decodePng } from './png.mjs';

const evalScript = fileURLToPath(new URL('./eval.mjs', import.meta.url));
const nodeArgs = ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON'];

function runCli(args, options = {}) {
  return spawnSync(process.execPath, [...nodeArgs, evalScript, ...args], {
    cwd: repoRoot,
    encoding: 'utf8',
    ...options,
  });
}

function sampleManifest(name, overrides = {}) {
  return {
    name,
    version: '1.0.0',
    task: 'detect',
    input: {
      width: 64,
      height: 64,
      layout: 'NCHW',
      normalization: { scale: 1, mean: [0, 0, 0], std: [1, 1, 1] },
      letterbox: { enabled: true, padValue: 114, center: true },
    },
    classes: [
      { index: 0, name: 'person', catalog: null },
      { index: 1, name: 'car', catalog: 'car' },
    ],
    output: { format: 'yolox', strides: [8, 16, 32] },
    sha256: 'b'.repeat(64),
    license: 'Apache-2.0',
    source: 'https://example.invalid/model.onnx',
    trainedBy: 'test suite',
    ...overrides,
  };
}

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'smtf-model-slot-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function makeModelDir(root, name, manifest, modelBytes = null) {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  if (modelBytes !== null) writeFileSync(join(dir, 'model.onnx'), modelBytes);
  return dir;
}

const modelSha = bytes => createHash('sha256').update(bytes).digest('hex');

test('models/yolox-nano/manifest.json hợp lệ theo AI-01', () => {
  const manifest = JSON.parse(readFileSync(join(repoRoot, 'models', 'yolox-nano', 'manifest.json'), 'utf8'));
  assert.deepEqual(validateManifest(manifest), { ok: true, errors: [] });
  assert.equal(manifest.name, 'yolox-nano');
  assert.equal(manifest.task, 'detect');
  assert.equal(manifest.input.width, 416);
  assert.equal(manifest.input.height, 416);
  assert.equal(manifest.output.format, 'yolox');
  assert.equal(manifest.sha256, 'c789161ed43c8269fcd4e67c67eeeb4e80c622da2eb296a20bc6007bd18a0b7d');
  assert.equal(manifest.license, 'Apache-2.0');
  assert.ok(manifest.source.startsWith('https://github.com/Megvii-BaseDetection/YOLOX/releases/0.1.1rc0') || manifest.source.includes('/0.1.1rc0/'));
  const mapped = manifest.classes.filter(entry => entry.catalog !== null).map(entry => entry.catalog).sort();
  assert.deepEqual(mapped, ['bus', 'car', 'motorbike', 'truck']);
  assert.equal(manifest.classes.length, 80);
});

test('lược đồ manifest, .gitattributes LFS và tài liệu có mặt', () => {
  const schema = JSON.parse(readFileSync(join(repoRoot, 'models', 'manifest.schema.json'), 'utf8'));
  for (const field of ['name', 'version', 'task', 'input', 'classes', 'output', 'sha256', 'license', 'source', 'trainedBy']) {
    assert.ok(schema.required.includes(field), `lược đồ thiếu trường bắt buộc ${field}`);
  }
  const attrs = readFileSync(join(repoRoot, 'models', '.gitattributes'), 'utf8');
  assert.ok(attrs.includes('**/*.onnx filter=lfs'));
  for (const file of ['models/README.md', 'models/gt/README.md', 'scripts/model/fetch-yolox.mjs', 'shared/ai/onnx-worker.ts']) {
    assert.equal(existsSync(join(repoRoot, file)), true, `thiếu ${file}`);
  }
  const fetchScript = readFileSync(join(repoRoot, 'scripts/model/fetch-yolox.mjs'), 'utf8');
  assert.ok(fetchScript.includes('Megvii-BaseDetection/YOLOX/releases/'));
  assert.ok(fetchScript.includes('createHash'));
});

test('CLI: thiếu model.onnx in đúng thông báo và thoát mã 2', t => {
  const models = tempDir(t);
  makeModelDir(models, 'yolox-nano', sampleManifest('yolox-nano'));
  const result = runCli(['yolox-nano', '--models-dir', models]);
  assert.equal(result.status, 2);
  assert.ok(result.stdout.includes(MISSING_MODEL_MESSAGE), `stdout: ${result.stdout}`);
  assert.ok(result.stdout.includes('chưa có mô hình, xem models/README.md'));
  assert.equal(result.stdout.includes('Error'), false);
});

test('CLI: thiếu manifest, JSON hỏng, manifest sai schema, tên lệch → mã 2', t => {
  const models = tempDir(t);
  mkdirSync(join(models, 'khong-manifest'), { recursive: true });
  const missing = runCli(['khong-manifest', '--models-dir', models]);
  assert.equal(missing.status, 2);
  assert.ok(missing.stdout.includes('không thấy manifest'));

  mkdirSync(join(models, 'json-hong'), { recursive: true });
  writeFileSync(join(models, 'json-hong', 'manifest.json'), '{ không phải json', 'utf8');
  const broken = runCli(['json-hong', '--models-dir', models]);
  assert.equal(broken.status, 2);
  assert.ok(broken.stdout.includes('không phải JSON hợp lệ'));

  makeModelDir(models, 'sai-schema', sampleManifest('sai-schema', { task: 'classify' }));
  const schema = runCli(['sai-schema', '--models-dir', models]);
  assert.equal(schema.status, 2);
  assert.ok(schema.stdout.includes('không hợp lệ'));
  assert.ok(schema.stdout.includes('task'));

  makeModelDir(models, 'ten-lech', sampleManifest('ten-khac'));
  const mismatch = runCli(['ten-lech', '--models-dir', models]);
  assert.equal(mismatch.status, 2);
  assert.ok(mismatch.stdout.includes('khác tên thư mục'));
});

test('CLI: SHA-256 lệch manifest → thoát mã 1', t => {
  const models = tempDir(t);
  makeModelDir(models, 'lep', sampleManifest('lep'), Buffer.from('trọng số giả'));
  const result = runCli(['lep', '--models-dir', models]);
  assert.equal(result.status, 1);
  assert.ok(result.stderr.includes('SHA-256'));
});

test('CLI: thư mục ground truth rỗng → báo 0 ảnh, thoát mã 0, không cần onnxruntime', t => {
  const models = tempDir(t);
  const gt = tempDir(t);
  const bytes = Buffer.from('mô hình giả cho ca rỗng');
  makeModelDir(models, 'rong', sampleManifest('rong', { sha256: modelSha(bytes) }), bytes);
  const result = runCli(['rong', '--models-dir', models, '--gt', gt]);
  assert.equal(result.status, 0, `stderr: ${result.stderr}`);
  assert.ok(result.stdout.includes('0 ảnh'), `stdout: ${result.stdout}`);
  assert.ok(result.stdout.includes('Ground truth rỗng'));
});

test('CLI: thiếu thư mục GT → mã 1; --compare thiếu mô hình → mã 2; tham số sai → mã 1', t => {
  const models = tempDir(t);
  const bytes = Buffer.from('mô hình giả');
  makeModelDir(models, 'chinh', sampleManifest('chinh', { sha256: modelSha(bytes) }), bytes);
  const missingGt = runCli(['chinh', '--models-dir', models, '--gt', join(models, 'khong-co')]);
  assert.equal(missingGt.status, 1);
  assert.ok(missingGt.stderr.includes('không tồn tại'));

  const gt = tempDir(t);
  makeModelDir(models, 'phu', sampleManifest('phu'));
  const missingCompare = runCli(['chinh', '--models-dir', models, '--gt', gt, '--compare', 'phu']);
  assert.equal(missingCompare.status, 2);
  assert.ok(missingCompare.stdout.includes(MISSING_MODEL_MESSAGE));
  assert.ok(missingCompare.stdout.includes('phu'));

  const badFlag = runCli(['chinh', '--khong-co']);
  assert.equal(badFlag.status, 1);
  assert.ok(badFlag.stderr.includes('không hỗ trợ'));

  const badConf = runCli(['chinh', '--conf', '2']);
  assert.equal(badConf.status, 1);
  assert.ok(badConf.stderr.includes('--conf'));

  const noModel = runCli([]);
  assert.equal(noModel.status, 1);
  const help = runCli(['--help']);
  assert.equal(help.status, 0);
  assert.ok(help.stdout.includes('model:eval'));
});

test('parseArgs đọc vị trí và tuỳ chọn', () => {
  const parsed = parseArgs(['yolox-nano', '--compare', 'khac', '--conf', '0.3', '--iou', '0.4', '--gt', 'gt']);
  assert.deepEqual(parsed, { model: 'yolox-nano', compare: 'khac', gt: 'gt', modelsDir: null, conf: 0.3, iou: 0.4, help: false });
  assert.throws(() => parseArgs(['--conf']), /Thiếu giá trị/);
  assert.throws(() => parseArgs(['a', 'b']), /Tham số thừa/);
});

test('models/gt: 3 ảnh tổng hợp hợp lệ, < 50 KB, có khung trống và xe sát biên', () => {
  const gtDir = join(repoRoot, 'models', 'gt');
  const jsonFiles = readdirSync(gtDir).filter(name => name.endsWith('.json')).sort();
  assert.equal(jsonFiles.length, 3);
  let sawEmpty = false;
  let sawEdge = false;
  for (const file of jsonFiles) {
    const annotation = JSON.parse(readFileSync(join(gtDir, file), 'utf8'));
    const imagePath = join(gtDir, annotation.image);
    assert.equal(existsSync(imagePath), true);
    const size = statSync(imagePath).size;
    assert.ok(size < 50 * 1024, `${annotation.image} dài ${size} byte, vượt 50 KB`);
    const png = decodePng(readFileSync(imagePath));
    assert.equal(png.width, annotation.width);
    assert.equal(png.height, annotation.height);
    for (const entry of annotation.boxes) {
      assert.ok(['car', 'motorbike', 'bus', 'truck'].includes(entry.label), `nhãn lạ ${entry.label}`);
      const [x1, y1, x2, y2] = entry.box;
      assert.ok(x1 >= 0 && y1 >= 0 && x2 <= 1 && y2 <= 1 && x1 < x2 && y1 < y2);
      if (x1 === 0 || x2 === 1 || y1 === 0 || y2 === 1) sawEdge = true;
    }
    if (annotation.boxes.length === 0) sawEmpty = true;
  }
  assert.equal(sawEmpty, true, 'cần ít nhất một khung trống');
  assert.equal(sawEdge, true, 'cần ít nhất một xe sát biên');
  const loaded = loadGroundTruth(gtDir);
  assert.equal(loaded.ok, true);
  assert.equal(loaded.frames.length, 3);
  assert.equal(loaded.gtCount, 5);
});

test('loadGroundTruth báo lỗi rõ với nhãn hỏng và chấp nhận thư mục rỗng', t => {
  const empty = tempDir(t);
  const emptyResult = loadGroundTruth(empty);
  assert.deepEqual({ ok: emptyResult.ok, frames: emptyResult.frames.length }, { ok: true, frames: 0 });

  const bad = tempDir(t);
  writeFileSync(join(bad, 'loi.json'), '{ hỏng', 'utf8');
  assert.equal(loadGroundTruth(bad).ok, false);
  assert.ok(loadGroundTruth(bad).message.includes('không phải JSON hợp lệ'));

  const missingImage = tempDir(t);
  writeFileSync(join(missingImage, 'a.json'), JSON.stringify({ image: 'khong-co.png', boxes: [] }), 'utf8');
  assert.equal(loadGroundTruth(missingImage).ok, false);
  assert.ok(loadGroundTruth(missingImage).message.includes('không tồn tại'));
});

test('make-gt-fixtures sinh lại được 3 ảnh nhỏ vào thư mục tạm', t => {
  const out = tempDir(t);
  const script = fileURLToPath(new URL('./make-gt-fixtures.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [script, out], { cwd: repoRoot, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const files = readdirSync(out);
  assert.equal(files.filter(name => name.endsWith('.png')).length, 3);
  assert.equal(files.filter(name => name.endsWith('.json')).length, 3);
  for (const name of files.filter(file => file.endsWith('.png'))) {
    assert.ok(statSync(join(out, name)).size < 50 * 1024);
  }
  const loaded = loadGroundTruth(out);
  assert.equal(loaded.ok, true);
  assert.equal(loaded.frames.length, 3);
});
