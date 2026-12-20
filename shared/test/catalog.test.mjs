import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateSchema } from '../scripts/schema-validator.mjs';
import { validateCatalogRelations } from '../scripts/gen-catalog.mjs';

const DIR = fileURLToPath(new URL('../catalog/', import.meta.url));
const NAMES = ['version', 'junctions', 'cameras', 'violations', 'penalties', 'vms', 'roles', 'ui-strings', 'scenarios', 'treasury-account', 'endpoints', 'violation-lifecycle'];
const read = (name, ext) => JSON.parse(readFileSync(join(DIR, `${name}.${ext}`), 'utf8'));
const catalog = Object.fromEntries(NAMES.map(name => [name, read(name, 'json')]));
const uniq = values => new Set(values).size === values.length;

test('mỗi tệp catalog hợp lệ theo JSON Schema của nó; đủ và không thừa schema', () => {
  const devSchema = readFileSync(join(DIR, 'schema', 'violations.schema.json'), 'utf8');
  assert.match(devSchema, /json-schema\.org\/draft\/2020-12\/schema/);
  const schemaFiles = readdirSync(join(DIR, 'schema')).filter(name => name.endsWith('.schema.json')).sort();
  assert.deepEqual(schemaFiles, NAMES.map(name => `${name}.schema.json`).sort());
  for (const name of NAMES) {
    const schema = JSON.parse(readFileSync(join(DIR, 'schema', `${name}.schema.json`), 'utf8'));
    assert.equal(schema.type, 'object', `${name}.schema.json`);
    const errors = validateSchema(schema, catalog[name]);
    assert.deepEqual(errors, [], `${name}.json`);
  }
});

test('validator tối giản bắt được lỗi kiểu, trường thiếu và trường lạ', () => {
  const schema = JSON.parse(readFileSync(join(DIR, 'schema', 'version.schema.json'), 'utf8'));
  assert.deepEqual(validateSchema(schema, { version: 1, updatedAt: '2026-12-20' }), []);
  assert.ok(validateSchema(schema, { version: '1', updatedAt: '2026-12-20' }).length > 0);
  assert.ok(validateSchema(schema, { version: 1 }).some(e => e.includes('updatedAt')));
  assert.ok(validateSchema(schema, { version: 1, updatedAt: '2026-12-20', extra: true }).some(e => e.includes('extra')));
  assert.ok(validateSchema(schema, { version: 0, updatedAt: '2026-12-20' }).length > 0);
});

test('phiên bản catalog là số nguyên dương và có ngày cập nhật', () => {
  assert.ok(Number.isInteger(catalog.version.version) && catalog.version.version >= 1);
  assert.match(catalog.version.updatedAt, /^\d{4}-\d{2}-\d{2}$/);
});

test('ID trong từng loại không trùng nhau', () => {
  const { junctions, clusters, nameSeparator } = catalog.junctions;
  assert.equal(nameSeparator, '×');
  assert.ok(uniq(clusters.map(c => c.id)), 'cluster id');
  assert.ok(uniq(junctions.map(j => j.id)), 'junction id');
  assert.ok(uniq(catalog.cameras.cameras.map(c => c.camera_id)), 'camera id');
  assert.ok(uniq(catalog.violations.codes.map(c => c.code)), 'violation code');
  assert.ok(uniq(catalog.violations.codes.map(c => c.label)), 'violation label');
  assert.ok(uniq(catalog.vms.boards), 'VMS board');
  assert.ok(uniq(catalog.roles.roles.map(r => r.id)), 'role id');
  assert.ok(uniq(catalog.scenarios.plates.map(p => p.plate)), 'scenario plate');
  assert.ok(uniq(catalog.scenarios.plates.map(p => `${p.slot}|${p.gen}|${p.vehicle_class}`)), 'scenario plate key');
  assert.deepEqual(validateCatalogRelations(catalog), []);
});

test('mọi camera trỏ nút có thật; cameraIds của nút khớp chiều ngược lại', () => {
  const junctionById = new Map(catalog.junctions.junctions.map(j => [j.id, j]));
  const byJunction = new Map(catalog.junctions.junctions.map(j => [j.id, []]));
  for (const cam of catalog.cameras.cameras) {
    assert.ok(junctionById.has(cam.junction_id), `${cam.camera_id} trỏ ${cam.junction_id}`);
    byJunction.get(cam.junction_id).push(cam.camera_id);
  }
  for (const junction of catalog.junctions.junctions) {
    const expected = byJunction.get(junction.id).sort();
    assert.deepEqual([...junction.cameraIds].sort(), expected, junction.id);
    if (expected.length === 0) assert.deepEqual(junction.cameraIds, [], `${junction.id} không camera phải rỗng`);
  }
});

test('ca biên: nút không camera hợp lệ nhưng camera trỏ nút không tồn tại bị chặn', () => {
  const noCamera = structuredClone(catalog);
  noCamera.cameras.cameras = noCamera.cameras.cameras.filter(cam => cam.junction_id !== 'HX-05');
  noCamera.junctions.junctions.find(j => j.id === 'HX-05').cameraIds = [];
  assert.deepEqual(validateCatalogRelations(noCamera), []);

  const bad = structuredClone(noCamera);
  bad.cameras.cameras.push({ ...bad.cameras.cameras[0], camera_id: 'CAM-HX-099', junction_id: 'HX-99' });
  const errors = validateCatalogRelations(bad);
  assert.ok(errors.some(e => e.includes('CAM-HX-099') && e.includes('HX-99')), errors.join('\n'));
});

test('12 mã vi phạm gồm STOP-LINE và NO-PRIORITY, nhãn tiếng Việt duy nhất', () => {
  const codes = catalog.violations.codes;
  assert.equal(codes.length, 12);
  const names = codes.map(c => c.code);
  for (const needed of ['STOP-LINE', 'NO-PRIORITY']) assert.ok(names.includes(needed), needed);
  assert.equal(catalog.violations.fallbackLabel, 'Vi phạm giao thông khác');
  for (const item of codes) {
    assert.ok(item.label.length > 0 && item.label !== item.code, item.code);
    assert.ok(!item.label.includes('∩'), item.code);
  }
});

test('mức phạt: mọi mã đủ hai nhóm xe, nguồn NĐ 168/2024, chưa xác minh ghi verified false', () => {
  const { rules, unverified, vehicleClassGroups } = catalog.penalties;
  assert.equal(catalog.penalties.currency, 'VND');
  assert.equal(unverified.verified, false);
  assert.equal(unverified.source, 'chưa đối chiếu điều, khoản, điểm (cần xác minh)');
  assert.deepEqual([...vehicleClassGroups.car].sort(), ['bus', 'car', 'truck']);
  assert.deepEqual(vehicleClassGroups.motorbike, ['motorbike']);
  const codes = catalog.violations.codes.map(c => c.code);
  assert.deepEqual(Object.keys(rules).sort(), [...codes].sort());
  for (const code of codes) {
    const rule = rules[code];
    for (const group of ['car', 'motorbike']) {
      assert.ok(rule[group], `${code}/${group} thiếu`);
      const leaves = rule[group].tiers ?? [rule[group]];
      assert.ok(leaves.length > 0, `${code}/${group} rỗng`);
      for (const leaf of leaves) {
        assert.equal(typeof leaf.source, 'string');
        assert.ok(leaf.source.length > 0, `${code}/${group} thiếu nguồn`);
        assert.equal(typeof leaf.verified, 'boolean');
        if (leaf.verified) {
          assert.match(leaf.source, /^NĐ 168\/2024 · Điều /, `${code}/${group}`);
          assert.equal(typeof leaf.vnd_min, 'number');
          assert.equal(typeof leaf.vnd_max, 'number');
          assert.ok(leaf.vnd_min <= leaf.vnd_max);
        }
      }
    }
  }
  assert.equal(rules['RED-LIGHT'].car.vnd_min, 18000000);
  assert.equal(rules['RED-LIGHT'].car.license_deduction_points, 4);
  assert.equal(rules['LANE'].car.verified, false);
  for (const code of ['STOP-LINE', 'NO-PRIORITY']) {
    assert.equal(rules[code].car.verified, false);
    assert.equal(rules[code].motorbike.verified, false);
  }
});

test('VMS, vai trò, chuỗi giao diện, kịch bản và tài khoản kho bạc mẫu đủ dữ liệu', () => {
  assert.deepEqual(catalog.vms.boards, ['VMS-01', 'VMS-02', 'VMS-03', 'VMS-04']);
  assert.deepEqual(catalog.vms.modes, ['auto', 'manual']);
  assert.equal(catalog.vms.textMax, 60);

  const roles = Object.fromEntries(catalog.roles.roles.map(r => [r.id, r.label]));
  for (const id of ['citizen', 'officer', 'commander', 'admin', 'station', 'system']) {
    assert.ok(roles[id] && roles[id].length > 0, id);
  }
  assert.equal(catalog.roles.fallbackLabel, 'Không rõ vai trò');

  const ui = catalog['ui-strings'];
  assert.equal(ui.violationStatusLabels.notified, 'Đã thông báo');
  assert.equal(ui.evidenceKindLabels.plate_crop, 'Ảnh biển số');
  assert.equal(ui.evidenceKindFallback, 'Bằng chứng');
  assert.equal(ui.complaintStatusLabels.officer.rejected, 'Đã giữ vi phạm');
  assert.notEqual(ui.complaintStatusLabels.citizen.rejected, ui.complaintStatusLabels.officer.rejected);

  assert.equal(catalog.scenarios.laneBlockJunctionId, 'HX-01');
  assert.equal(catalog.scenarios.plates.length, 6);
  assert.ok(catalog.junctions.junctions.some(j => j.id === catalog.scenarios.laneBlockJunctionId));

  const treasury = catalog['treasury-account'];
  assert.equal(treasury.isSample, true);
  assert.equal(treasury.currency, 'VND');
  assert.match(treasury.bankBin, /^0{6}$/);
  assert.match(treasury.accountNumber, /^0+[0-9]+$/);
  assert.ok(!/^[0-9]/.test(treasury.beneficiaryName));

  assert.match(catalog.endpoints.apiBase, /^http:\/\/127\.0\.0\.1:\d+$/);
});

test('tên nút lấy từ node_map (đã đổi ∩ sang ×), tên ngắn 3D là shortName', () => {
  const byId = Object.fromEntries(catalog.junctions.junctions.map(j => [j.id, j]));
  assert.equal(byId['HX-01'].name, 'Cầu vượt Hàng Xanh × Điện Biên Phủ');
  assert.equal(byId['HX-01'].shortName, 'Ngã tư Hàng Xanh');
  assert.equal(byId['HX-06'].name, 'Ngã tư Hàng Xanh × Xô Viết Nghệ Tĩnh');
  assert.equal(byId['HX-06'].shortName, 'Hàng Xanh × Xô Viết Nghệ Tĩnh');
  for (const junction of catalog.junctions.junctions) {
    assert.ok(!junction.name.includes('∩') && !junction.shortName.includes('∩'), junction.id);
  }
  for (const cam of catalog.cameras.cameras) {
    assert.ok(!cam.label.includes('∩'), cam.camera_id);
  }
  const restricted = catalog.junctions.junctions.filter(j => j.restrictedLeftTurn).map(j => j.id);
  assert.deepEqual(restricted, ['HX-04']);
});

const BAC_CLUSTERS = [
  { id: 'Bac-01', name: 'Phan Đăng Lưu × Lê Quang Định', osm: [12310895540, 2351201590] },
  { id: 'Bac-02', name: 'Ung Văn Khiêm × Nguyễn Gia Trí', osm: [366376129] },
  { id: 'Bac-03', name: 'Ung Văn Khiêm × Nguyễn Văn Thương', osm: [366416151] },
  { id: 'Bac-04', name: 'Điện Biên Phủ × Nguyễn Văn Thương', osm: [7975327079] },
  { id: 'Bac-05', name: 'Điện Biên Phủ × Nguyễn Hữu Cảnh', osm: [2028465981] }
];

const ROAD_GRAPH = JSON.parse(readFileSync(fileURLToPath(new URL('../../outputs/hcmc-poc/data/road-graph-31.json', import.meta.url)), 'utf8'));

test('năm cụm Bac-01..05 đúng OSM ID đặc tả SIM-01, giữ nguyên HX-C1..C5', () => {
  const clusters = new Map(catalog.junctions.clusters.map(c => [c.id, c]));
  const junctions = new Map(catalog.junctions.junctions.map(j => [j.id, j]));
  assert.deepEqual(catalog.junctions.clusters.slice(0, 5).map(c => c.id), ['HX-C1', 'HX-C2', 'HX-C3', 'HX-C4', 'HX-C5']);
  for (const expected of BAC_CLUSTERS) {
    const cluster = clusters.get(expected.id);
    assert.ok(cluster, `thiếu cụm ${expected.id}`);
    assert.equal(cluster.name, expected.name, expected.id);
    const members = cluster.junctionIds.map(jid => junctions.get(jid)).filter(Boolean);
    assert.equal(members.length, cluster.junctionIds.length, `${expected.id} trỏ nút lạ`);
    assert.deepEqual(members.map(j => j.osmId).sort((a, b) => a - b), [...expected.osm].sort((a, b) => a - b), expected.id);
    for (const j of members) {
      assert.equal(j.clusterId, expected.id, j.id);
      assert.equal(j.signal.offsetS, cluster.offsetS, j.id);
      assert.equal(j.name, expected.name, j.id);
    }
  }
});

test('mỗi cụm Bac có ít nhất một camera mới, ID theo quy ước; giữ đủ 10 camera HX', () => {
  const legacy = catalog.cameras.cameras.filter(c => c.camera_id.startsWith('CAM-HX-'));
  assert.equal(legacy.length, 10);
  for (const id of ['CAM-HX-001', 'CAM-HX-005', 'CAM-HX-010']) assert.ok(legacy.some(c => c.camera_id === id), id);
  const cameras = catalog.cameras.cameras.filter(c => /^CAM-BC-[0-9]{3}$/.test(c.camera_id));
  assert.equal(cameras.length, 5);
  assert.equal(new Set(cameras.map(c => c.camera_id)).size, cameras.length, 'camera_id trùng');
  const clusters = new Map(catalog.junctions.clusters.map(c => [c.id, c]));
  const junctions = new Map(catalog.junctions.junctions.map(j => [j.id, j]));
  for (const expected of BAC_CLUSTERS) {
    const cluster = clusters.get(expected.id);
    const cams = cameras.filter(c => cluster.junctionIds.includes(c.junction_id));
    assert.ok(cams.length >= 1, `cụm ${expected.id} thiếu camera mới`);
    for (const cam of cams) {
      const j = junctions.get(cam.junction_id);
      assert.ok(j, `${cam.camera_id} trỏ nút lạ ${cam.junction_id}`);
      assert.ok(j.cameraIds.includes(cam.camera_id), `${cam.camera_id} thiếu trong cameraIds của ${j.id}`);
    }
  }
});

test('toạ độ nút Bac lấy từ road graph (làm tròn mét); camera mới hướng vào nút', () => {
  const graphNodes = new Map(ROAD_GRAPH.nodes.map(n => [n.id, n]));
  const junctions = new Map(catalog.junctions.junctions.map(j => [j.id, j]));
  const bacClusterIds = new Set(BAC_CLUSTERS.map(c => c.id));
  const bacJunctions = catalog.junctions.junctions.filter(j => bacClusterIds.has(j.clusterId));
  assert.equal(bacJunctions.length, 6);
  for (const j of bacJunctions) {
    const node = graphNodes.get(j.osmId);
    assert.ok(node, `${j.id} thiếu OSM ${j.osmId} trong road graph`);
    assert.equal(j.x, Math.round(node.x), `${j.id} x lệch road graph`);
    assert.equal(j.z, Math.round(node.z), `${j.id} z lệch road graph`);
    assert.ok(j.signal.groupAxisDeg >= 0 && j.signal.groupAxisDeg <= 180, `${j.id} groupAxisDeg`);
  }
  const cameras = catalog.cameras.cameras.filter(c => c.camera_id.startsWith('CAM-BC-'));
  for (const cam of cameras) {
    const j = junctions.get(cam.junction_id);
    assert.ok(j, cam.camera_id);
    const dist = Math.hypot(cam.x - j.x, cam.z - j.z);
    assert.ok(dist >= 15 && dist <= 50, `${cam.camera_id} cách nút ${dist.toFixed(1)} m`);
    const want = ((Math.atan2(j.z - cam.z, j.x - cam.x) * 180) / Math.PI + 360) % 360;
    const diff = Math.abs(((cam.yaw_deg - want + 540) % 360) - 180);
    assert.ok(diff <= 0.15, `${cam.camera_id} yaw ${cam.yaw_deg} lệch hướng vào nút ${want.toFixed(1)} (${diff.toFixed(2)}°)`);
    assert.ok(cam.label.includes(j.name), cam.camera_id);
  }
});
