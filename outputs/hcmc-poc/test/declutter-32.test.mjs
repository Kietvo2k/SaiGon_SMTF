// Test M2-DECLUTTER — ô chữ nhật khu Bắc, dữ liệu không còn nhà thường, xe chỉ chạy trong ô, bố cục smart.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  NORTH_SQUARE_32, squareContains32, squareBbox32, squareCenter32, squarePolygon32, squareRegionOf32,
  northCameraLimits32, CAMERA_MAX_DISTANCE_32
} from '../city-lock-32.js?v=32a';
import { lockNorthRegion32, buildNorthViews32, NORTH_BAC_VIEW_32 } from '../smart-app-32.js?v=32a';
import { lockSummary32, LOCK_CHIP_TEXT_32 } from '../smart-shell-32.js?v=32a';
import { decodeBacTile32 } from '../asset-loader-32.js?v=32a';

const POC = join(dirname(fileURLToPath(import.meta.url)), '..');
const BAC = join(POC, 'data', 'bac');
const manifest = JSON.parse(readFileSync(join(BAC, 'manifest.json'), 'utf8'));
const readJson = rel => JSON.parse(readFileSync(join(BAC, rel), 'utf8'));

test('ô khu Bắc: chữ nhật căn trục, bao tâm đa giác khu Bắc trong phạm vi dữ liệu thành phố', async () => {
  const { x0, z0, x1, z1 } = NORTH_SQUARE_32;
  assert.ok(x1 > x0 && z1 > z0);
  const poly = squarePolygon32();
  assert.equal(poly.length, 4);
  for (let i = 0; i < 4; i++) assert.ok(poly[i][0] === poly[(i + 1) % 4][0] || poly[i][1] === poly[(i + 1) % 4][1], 'cạnh căn trục');
  assert.deepEqual(squareBbox32(), [x0, z0, x1, z1]);
  assert.deepEqual(squareCenter32(), [(x0 + x1) / 2, (z0 + z1) / 2]);
  assert.equal(squareRegionOf32(0, -2000), 'bac');
  assert.equal(squareRegionOf32(0, 500), null);
  assert.equal(squareContains32(x0, z0), true);
  assert.equal(squareContains32(x1 + 0.01, z0), false);
  // Đa giác khu Bắc nằm trong ô khi cắt theo phạm vi dữ liệu thành phố (|x| ≤ 3007, |z| ≤ 3206).
  const region = await import(pathToFileURL(join(POC, 'city-region-31.js')).href);
  for (const [x, z] of region.regionById('bac').polygon) {
    const cx = Math.max(-3007, Math.min(3007, x)), cz = Math.max(-3206, Math.min(3206, z));
    assert.ok(squareContains32(cx + Math.sign(-cx) * 10 * (Math.abs(cx) > 2990 ? 1 : 0), cz + Math.sign(-cz) * 10 * (Math.abs(cz) > 3190 ? 1 : 0)), `đỉnh ${x},${z} (cắt theo dữ liệu, dung sai 10 m ở mép dữ liệu) phải nằm trong ô`);
  }
});

test('manifest dữ liệu ghi ô và không còn nhà thường (chỉ signature + neo)', () => {
  assert.deepEqual(manifest.square.bbox, squareBbox32());
  assert.deepEqual(manifest.square.size, [NORTH_SQUARE_32.x1 - NORTH_SQUARE_32.x0, NORTH_SQUARE_32.z1 - NORTH_SQUARE_32.z0]);
  assert.ok(manifest.counts.ordinaryBuildingsDropped > 1000, 'phải ghi số nhà thường đã bỏ');
  assert.ok(manifest.counts.buildings <= 40, `còn ${manifest.counts.buildings} công trình`);
  const anchors = readJson('scene/anchors.json').buildings;
  const tiles = manifest.layers.buildings.map(t => {
    const bytes = readFileSync(join(BAC, t.file));
    return decodeBacTile32({ kind: 'buildings', format: t.format }, new Uint8Array(bytes)).buildings;
  }).flat();
  assert.equal(anchors.length + tiles.length, manifest.counts.buildings);
  assert.ok(tiles.some(b => /Landmark 81/.test(b.name || '')), 'Landmark 81 phải còn');
  assert.ok(tiles.every(b => /Landmark 81|Vincom/.test(b.name || '') || b.type === 'illustrative-landmark-part' || b.type === 'illustrative-landmark-spire' || b.name), 'chỉ giữ công trình có tên/nhận diện');
  assert.ok(tiles.length <= 20, `chỉ còn công trình nhận diện, không phải ${tiles.length} nhà`);
});

test('nước và cây cắt đúng mép ô; đường chạm ô', () => {
  const sceneMeta = readJson('scene/meta.json');
  assert.deepEqual(sceneMeta.subset.clipRect, squareBbox32());
  const eps = 0.02;
  const inside = ([x, z]) => x >= NORTH_SQUARE_32.x0 - eps && x <= NORTH_SQUARE_32.x1 + eps && z >= NORTH_SQUARE_32.z0 - eps && z <= NORTH_SQUARE_32.z1 + eps;
  for (const layer of [sceneMeta.water, sceneMeta.green]) {
    assert.ok(layer.length > 0);
    for (const polygon of layer) for (const ring of polygon) for (const point of ring) assert.ok(inside(point), `điểm ${point} ngoài ô`);
  }
  let roads = 0, touching = 0;
  for (const info of manifest.layers.graphTiles) {
    const tile = readJson(info.file);
    for (const road of tile.dRoads) { roads++; if (road.c.some(inside)) touching++; }
  }
  assert.ok(roads > 4000);
  assert.equal(touching, roads, 'mọi đường trong dữ liệu phải chạm ô');
});

test('lockNorthRegion32: truyền đa giác ô + {} thì xe không có ngoại lệ cầu (biên 0)', () => {
  const calls = [];
  const traffic = { setRegion: payload => { calls.push(payload); return 1; } };
  const handle = lockNorthRegion32(traffic, squarePolygon32(), {});
  assert.ok(handle);
  traffic.setRegion({ id: 'khac' });   // mọi lần đặt khu đều bị ép về ô
  const last = calls[calls.length - 1];
  assert.equal(last.id, 'bac');
  assert.equal(last.margin, 0);
  assert.equal('bridgeMargin' in last, false);
  assert.deepEqual(last.polygon, squarePolygon32());
  // Mặc định vẫn giữ ngoại lệ cầu Sài Gòn (đa giác cũ).
  const t2 = { setRegion: payload => payload };
  lockNorthRegion32(t2, squarePolygon32());
  assert.equal(t2.setRegion().bridgeMargin, 1200);
});

test('góc "Toàn khu Bắc" nhìn trọn ô và nằm trong giới hạn camera', () => {
  const { views } = buildNorthViews32({});
  assert.deepEqual(views.bac.target, [...NORTH_BAC_VIEW_32.target]);
  const limits = northCameraLimits32(squareBbox32());
  assert.ok(views.bac.distance <= CAMERA_MAX_DISTANCE_32);
  assert.ok(views.bac.target[0] >= limits.minX && views.bac.target[0] <= limits.maxX);
  assert.ok(views.bac.target[2] >= limits.minZ && views.bac.target[2] <= limits.maxZ);
  // Tâm nằm lệch ≤ 400 m so với tâm ô (nhường chỗ cho bảng điều khiển).
  const [cx, cz] = squareCenter32();
  assert.ok(Math.abs(views.bac.target[0] - cx) <= 400 && Math.abs(views.bac.target[2] - cz) <= 400);
});

test('thanh trạng thái: chú thích gộp ba khu đang khóa vào một dòng', () => {
  const empty = lockSummary32([]);
  assert.equal(empty.count, 0);
  assert.equal(empty.chip, '');
  const three = lockSummary32([{ label: 'Lõi Quận 1 · Bến Nghé' }, { short: 'Ven sông' }, { id: 'nam' }]);
  assert.equal(three.count, 3);
  assert.equal(three.chip, LOCK_CHIP_TEXT_32(3));
  assert.match(three.title, /Lõi Quận 1/);
  assert.match(three.title, /Ven sông/);
  assert.match(three.title, /nam/);
});

test('mã nguồn smart không còn tạo hộp nhà trắng hay huy hiệu khóa nổi', () => {
  const main = readFileSync(join(POC, 'webgpu-materials-24.js'), 'utf8');
  assert.equal(/lock32\.boxes\.push\(/.test(main), false, 'không còn đẩy nhà vào danh sách hộp');
  assert.ok(existsSync(join(POC, 'smart-shell-32.js')));
  assert.match(main, /if\(!isSmart32\)lockLabelItems32\.forEach/);
});
