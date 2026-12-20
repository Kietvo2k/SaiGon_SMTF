// CATALOG-01 · một nguồn dữ liệu dùng chung (đặc tả CATALOG-01).
// Đọc thật: đủ tệp catalog và schema, version.json, codegen khớp, và mọi quan hệ catalog hợp lệ.
// Ca lỗi có chủ đích: catalog trùng ID phải bị validateCatalogRelations báo.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const FILES = ['version', 'junctions', 'cameras', 'violations', 'penalties', 'vms', 'roles', 'ui-strings', 'scenarios', 'treasury-account', 'endpoints', 'violation-lifecycle'];

export function missingCatalogFiles() {
  return FILES.flatMap(name => [`shared/catalog/${name}.json`, `shared/catalog/schema/${name}.schema.json`])
    .filter(rel => !existsSync(join(ROOT, rel)));
}

test('CATALOG-01 · đủ tệp catalog, schema và version.json', () => {
  assert.deepEqual(missingCatalogFiles(), []);
  const version = JSON.parse(readFileSync(join(ROOT, 'shared/catalog/version.json'), 'utf8'));
  assert.ok(version.catalogVersion || version.version, 'version.json thiếu số phiên bản catalog');
});

test('CATALOG-01 · codegen khớp tệp đã commit và schema/quan hệ hợp lệ', async () => {
  const out = execFileSync(process.execPath, ['shared/scripts/gen-catalog.mjs', '--check'], { cwd: ROOT, encoding: 'utf8' });
  assert.match(out, /khớp: .*catalog\.ts/);
  const mod = await import(pathToFileURL(join(ROOT, 'shared/scripts/gen-catalog.mjs')).href);
  const data = {};
  for (const name of FILES) data[name] = JSON.parse(readFileSync(join(ROOT, `shared/catalog/${name}.json`), 'utf8'));
  assert.deepEqual(mod.validateCatalogRelations(data), []);
});

test('CATALOG-01-META · ca lỗi có chủ đích: nút trùng ID bị bắt', async () => {
  const mod = await import(pathToFileURL(join(ROOT, 'shared/scripts/gen-catalog.mjs')).href);
  const data = {};
  for (const name of FILES) data[name] = JSON.parse(readFileSync(join(ROOT, `shared/catalog/${name}.json`), 'utf8'));
  data.junctions.junctions = [...data.junctions.junctions, data.junctions.junctions[0]];
  const errors = mod.validateCatalogRelations(data);
  assert.ok(errors.some(e => /trùng/.test(e)), `phải báo trùng, nhận: ${errors.join(' | ')}`);
});
