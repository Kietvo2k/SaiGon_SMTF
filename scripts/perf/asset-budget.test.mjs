// Test ASSET-BUDGET — kiểm ngân sách gói tĩnh theo allowlist public-manifest.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { evaluateBudget, loadManifest } from './asset-budget.mjs';

function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), 'smtf-budget-'));
  for (const [rel, content] of Object.entries(files)) {
    const full = join(root, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, typeof content === 'string' ? content : JSON.stringify(content));
  }
  return root;
}

const baseManifest = (entries, extra = {}) => ({
  version: 'test', budgetBytes: 1024 * 1024, entries, ...extra
});

test('allowlist thật của repo đạt ≤ 80 MB, phủ 3D smart + web và loại dữ liệu toàn thành phố', () => {
  const spec = loadManifest();
  const result = evaluateBudget();
  assert.equal(result.ok, true, result.violations.join('; '));
  assert.ok(result.totalBytes <= spec.budgetBytes, `${result.totalBytes} > ${spec.budgetBytes}`);
  assert.ok(result.totalBytes <= 80 * 1024 * 1024);
  const paths = result.files.map(f => f.path);
  assert.ok(paths.includes('outputs/hcmc-poc/webgpu-materials-24.html'));
  assert.ok(paths.includes('outputs/hcmc-poc/asset-loader-32.js'));
  assert.ok(paths.includes('outputs/hcmc-poc/webgpu-materials-24.js'));
  assert.ok(paths.some(p => p.startsWith('outputs/hcmc-poc/data/bac/') && p.endsWith('manifest.json')));
  assert.ok(paths.some(p => p.startsWith('outputs/hcmc-poc/data/bac/textures/') && p.endsWith('.webp')));
  assert.ok(paths.some(p => p.startsWith('outputs/hcmc-poc/vendor/three186/')));
  assert.ok(paths.some(p => p.startsWith('outputs/smart-traffic/web/')));
  // Không có dữ liệu toàn thành phố, tiles-18, backend runtime DB hay kết quả agent.
  assert.equal(paths.some(p => p.includes('data/tiles-18')), false);
  assert.equal(paths.some(p => p === 'outputs/hcmc-poc/data/scene.js' || p === 'outputs/hcmc-poc/data/road-graph-31.js'), false);
  assert.equal(paths.some(p => p.includes('/scripts/qa-')), false);
  assert.equal(paths.some(p => /(^|\/)(work|var|research|node_modules)\//.test(p)), false);
  assert.equal(paths.some(p => p.includes('plates.json')), false);
  // Mọi tệp có SHA-256 và kích thước khớp danh sách.
  assert.ok(result.files.every(f => /^[0-9a-f]{64}$/.test(f.sha256) && Number.isInteger(f.bytes)));
  // Manifest dữ liệu khu Bắc đã được đối chiếu SHA-256.
  assert.equal(result.dataManifests.length, 1);
  assert.ok(result.dataManifests[0].files > 10);
  assert.ok(result.dataManifests[0].verifiedBytes > 1024 * 1024);
});

test('vượt ngân sách báo lỗi', () => {
  const root = fixture({ 'a.txt': 'x'.repeat(200) });
  const manifest = baseManifest([{ id: 'a', path: 'a.txt' }], { budgetBytes: 100 });
  const result = evaluateBudget({ root, manifest });
  assert.equal(result.ok, false);
  assert.ok(result.violations.some(v => v.includes('Vượt ngân sách')));
  assert.equal(result.totalBytes, 200);
});

test('allowlist chứa tệp bị cấm (tiles-18, dữ liệu toàn thành phố, work, DB) báo lỗi', () => {
  const root = fixture({
    'outputs/hcmc-poc/data/tiles-18/a.glb': 'glb',
    'outputs/hcmc-poc/data/scene.js': 'window.CITY_DATA={}',
    'work/smtf-agent/results/r.json': '{}',
    'outputs/smart-traffic/backend/plates.json': '[]'
  });
  const manifest = baseManifest([
    { id: 'a', path: 'outputs/hcmc-poc/data/tiles-18' },
    { id: 'b', path: 'outputs/hcmc-poc/data/scene.js' },
    { id: 'c', path: 'work/smtf-agent/results/r.json' },
    { id: 'd', path: 'outputs/smart-traffic/backend/plates.json' }
  ], {
    forbidden: ['outputs/hcmc-poc/data/tiles-18', 'outputs/hcmc-poc/data/scene.js', 'work/', 'plates.json']
  });
  const result = evaluateBudget({ root, manifest });
  assert.equal(result.ok, false);
  assert.equal(result.violations.filter(v => v.includes('Allowlist chứa tệp bị cấm')).length, 4);
});

test('web build dùng dist khi đã có, không cộng thêm nguồn', () => {
  const root = fixture({
    'outputs/smart-traffic/web/dist/index.html': '<html></html>',
    'outputs/smart-traffic/web/dist/assets/app.js': 'x'.repeat(300),
    'outputs/smart-traffic/web/src/main.ts': 'x'.repeat(2000)
  });
  const manifest = baseManifest([{
    id: 'web', webBuild: {
      dir: 'outputs/smart-traffic/web/dist',
      fallback: ['outputs/smart-traffic/web/src']
    }
  }]);
  const result = evaluateBudget({ root, manifest });
  assert.equal(result.ok, true, result.violations.join('; '));
  assert.deepEqual(result.files.map(f => f.path).sort(), [
    'outputs/smart-traffic/web/dist/assets/app.js',
    'outputs/smart-traffic/web/dist/index.html'
  ]);
  assert.equal(result.totalBytes, 300 + '<html></html>'.length);
});

test('web build chưa có dist thì tính tệp nguồn có sẵn', () => {
  const root = fixture({
    'outputs/smart-traffic/web/src/main.ts': 'x'.repeat(2000),
    'outputs/smart-traffic/web/package.json': '{}'
  });
  const manifest = baseManifest([{
    id: 'web', webBuild: {
      dir: 'outputs/smart-traffic/web/dist',
      fallback: ['outputs/smart-traffic/web/src', 'outputs/smart-traffic/web/package.json']
    }
  }]);
  const result = evaluateBudget({ root, manifest });
  assert.equal(result.ok, true, result.violations.join('; '));
  assert.equal(result.files.length, 2);
  assert.equal(result.totalBytes, 2002);
});

test('thiếu tệp được phép, thiếu giấy phép và tài nguyên ngoài origin đều báo lỗi', () => {
  const root = fixture({
    'outputs/hcmc-poc/page.html': '<script src="https://cdn.example.com/x.js"></script>',
    'outputs/hcmc-poc/a.js': 'ok'
  });
  const manifest = baseManifest([{ id: 'a', paths: ['outputs/hcmc-poc/a.js', 'outputs/hcmc-poc/missing.js', 'outputs/hcmc-poc/page.html'] }], {
    attribution: ['outputs/hcmc-poc/LICENSE.txt']
  });
  const result = evaluateBudget({ root, manifest });
  assert.equal(result.ok, false);
  assert.ok(result.violations.some(v => v.includes('Thiếu tệp được phép') && v.includes('missing.js')));
  assert.ok(result.violations.some(v => v.includes('Thiếu tệp giấy phép')));
  assert.ok(result.violations.some(v => v.includes('Tài nguyên ngoài origin')));
});

test('manifest dữ liệu khu Bắc lệch SHA-256 hoặc có tệp thừa báo lỗi', () => {
  const data = '{"x":1}';
  const root = fixture({
    'data/bac/tile.json': data,
    'data/bac/extra.json': '{}',
    'data/bac/manifest.json': {
      version: 'test',
      files: [{ path: 'tile.json', bytes: Buffer.byteLength(data), sha256: createHash('sha256').update(data).digest('hex') }, {
        path: 'ghost.json', bytes: 1, sha256: '0'.repeat(64)
      }]
    }
  });
  const manifest = baseManifest([{
    id: 'data', path: 'data/bac', verifyDataManifest: 'data/bac/manifest.json'
  }]);
  const result = evaluateBudget({ root, manifest });
  assert.equal(result.ok, false);
  assert.ok(result.violations.some(v => v.includes('thiếu tệp ghost.json')));
  assert.ok(result.violations.some(v => v.includes('không khai báo trong manifest') && v.includes('extra.json')));
  // Sửa nội dung tệp sau khi ký manifest → lệch SHA.
  writeFileSync(join(root, 'data/bac/tile.json'), '{"x":2}');
  const tampered = evaluateBudget({ root, manifest });
  assert.ok(tampered.violations.some(v => v.includes('SHA-256 tile.json lệch')));
});

test('glob chỉ mở rộng đúng mẫu và không kéo thư mục con', () => {
  const root = fixture({
    'outputs/hcmc-poc/a.js': 'a',
    'outputs/hcmc-poc/b.js': 'b',
    'outputs/hcmc-poc/scripts/c.js': 'c',
    'outputs/hcmc-poc/readme.txt': 'd'
  });
  const manifest = baseManifest([{ id: 'js', glob: 'outputs/hcmc-poc/*.js' }]);
  const result = evaluateBudget({ root, manifest });
  assert.equal(result.ok, true, result.violations.join('; '));
  assert.deepEqual(result.files.map(f => f.path), ['outputs/hcmc-poc/a.js', 'outputs/hcmc-poc/b.js']);
});

test.after(() => { /* các fixture nằm trong tmpdir; dọn theo từng lần chạy OS */ });
