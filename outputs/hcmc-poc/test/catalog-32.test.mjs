import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import {
  VIOLATION_CODES as CATALOG_CODES,
  VIOLATION_LABELS as CATALOG_LABELS,
  VIOLATION_BEHAVIOR_CODES as CATALOG_BEHAVIOR,
  VIOLATION_TRAIT_CODES as CATALOG_TRAIT,
  VIOLATION_AGENT_CODES as CATALOG_AGENT,
  SIGNAL_PLAN_32 as CATALOG_SIGNAL_PLAN,
  DEFAULT_API_BASE,
  VMS_IDS as CATALOG_VMS,
  SCENARIO_LANE_BLOCK_JUNCTION_ID,
  NODE_MAP_32,
  CAMERAS_32,
} from '../catalog-gen.js?v=1';
import { SIGNAL_PLAN_32, SIGNAL_PLAN_32_VERSION } from '../signal-plan-32.js?v=32a';
import {
  ALL_CODES_32, CODE_LABEL_32, BEHAVIOR_CODES_32, TRAIT_CODES_32, AGENT_CODES_32,
  BEHAVIOR_IDX_32, RESTRICTED_NODE_IDS_32, penaltyOf32,
} from '../violation-rules-32.js?v=32a';
import { VMS_IDS_32, resolveApiBase32 } from '../station-client-32.js?v=32a';
import { BLOCK_HX_NODE_32 } from '../scenarios-32.js?v=32a';
import { prepareSmart32 } from '../smart-app-32.js?v=32c';

const require = createRequire(import.meta.url);
globalThis.window = globalThis;
require(path.resolve('outputs/hcmc-poc/data/road-graph-31.js'));
const G = globalThis.ROAD_GRAPH_31;

test('kế hoạch đèn 3D lấy nguyên từ catalog, giữ 6 nút HX và thêm 6 nút khu Bắc', () => {
  assert.equal(SIGNAL_PLAN_32_VERSION, 'signal-plan-32a');
  assert.equal(SIGNAL_PLAN_32.length, 12);
  assert.deepEqual(SIGNAL_PLAN_32.map(r => ({ ...r })), CATALOG_SIGNAL_PLAN.map(r => ({ ...r })));
  assert.equal(SIGNAL_PLAN_32[0].name, 'Ngã tư Hàng Xanh');
  assert.equal(SIGNAL_PLAN_32[5].osm_id, 1497276515);
  assert.deepEqual(SIGNAL_PLAN_32.slice(6).map(r => r.node_id), ['BC-01', 'BC-02', 'BC-03', 'BC-04', 'BC-05', 'BC-06']);
});

test('3D biết đủ 12 mã vi phạm, có STOP-LINE và NO-PRIORITY, nhãn khớp catalog', () => {
  assert.equal(ALL_CODES_32.length, 12);
  assert.deepEqual([...ALL_CODES_32], [...CATALOG_CODES]);
  for (const code of ['STOP-LINE', 'NO-PRIORITY']) assert.ok(ALL_CODES_32.includes(code), code);
  for (const code of ALL_CODES_32) {
    assert.equal(CODE_LABEL_32[code], CATALOG_LABELS[code], code);
    assert.ok(CODE_LABEL_32[code] && CODE_LABEL_32[code].length > 0, code);
  }
  assert.equal(new Set(ALL_CODES_32.map(c => CODE_LABEL_32[c])).size, 12);
  assert.deepEqual([...BEHAVIOR_CODES_32], [...CATALOG_BEHAVIOR]);
  assert.deepEqual([...TRAIT_CODES_32], [...CATALOG_TRAIT]);
  assert.deepEqual([...AGENT_CODES_32], [...CATALOG_AGENT]);
  assert.deepEqual(BEHAVIOR_IDX_32, { LANE: 1, SPEED: 2, PARK: 3, 'WRONG-TURN': 4 });
});

test('mức phạt 3D đọc từ catalog: giữ giá trị cũ và mã mới chưa xác minh', () => {
  const red = penaltyOf32('RED-LIGHT', 'car');
  assert.deepEqual([red.vnd_min, red.vnd_max, red.license_deduction_points, red.verified], [18000000, 20000000, 4, true]);
  assert.equal(penaltyOf32('LANE', 'car').verified, false);
  assert.equal(penaltyOf32('SPEED', 'car', 7).vnd_min, 800000);
  assert.equal(penaltyOf32('SPEED', 'car', 12).vnd_min, 4000000);
  assert.equal(penaltyOf32('SPEED', 'car', 40).license_deduction_points, 6);
  assert.equal(penaltyOf32('NO-HELMET', 'motorbike').vnd_max, 600000);
  assert.equal(penaltyOf32('WRONG-WAY', 'motorbike').license_deduction_points, 2);
  for (const code of ['STOP-LINE', 'NO-PRIORITY']) {
    const penalty = penaltyOf32(code, 'car');
    assert.equal(penalty.verified, false, code);
    assert.equal(penalty.vnd_min, null, code);
    assert.ok(penalty.source.length > 0, code);
  }
  const unknown = penaltyOf32('KHONG-CO', 'car');
  assert.equal(unknown.verified, false);
  assert.equal(unknown.vnd_min, null);
});

test('nút cấm rẽ, VMS, API mặc định và nút kịch bản đều lấy từ catalog', () => {
  assert.deepEqual([...RESTRICTED_NODE_IDS_32], ['HX-04']);
  assert.deepEqual([...VMS_IDS_32], [...CATALOG_VMS]);
  assert.equal(resolveApiBase32('', 'http://localhost:5173').baseUrl, DEFAULT_API_BASE);
  assert.equal(resolveApiBase32('', 'http://localhost:5173').fallback, false);
  const bad = resolveApiBase32('?api=http://192.168.1.2:8900', 'http://localhost:5173');
  assert.equal(bad.baseUrl, DEFAULT_API_BASE);
  assert.equal(bad.fallback, true);
  assert.equal(BLOCK_HX_NODE_32, SCENARIO_LANE_BLOCK_JUNCTION_ID);
  assert.equal(BLOCK_HX_NODE_32, 'HX-01');
});

test('prepareSmart32 không gọi mạng, trả nodeMap và camera từ catalog với tên nút ×', async () => {
  assert.equal(NODE_MAP_32.length, 12);
  assert.equal(CAMERAS_32.length, 15);
  const savedFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = () => { fetchCalls++; throw new Error('không được gọi fetch nhịp này'); };
  let prep;
  try {
    prep = await prepareSmart32({ graph: G });
  } finally {
    globalThis.fetch = savedFetch;
  }
  assert.equal(fetchCalls, 0);
  assert.equal(prep.nodeMap.length, 12);
  assert.equal(prep.cameras.length, 15);
  for (const node of prep.nodeMap) {
    assert.ok(!String(node.label).includes('∩'), node.node_id);
    assert.ok(String(node.label).includes('×'), node.node_id);
  }
  const junctionIds = new Set(prep.nodeMap.map(n => n.node_id));
  for (const cam of prep.cameras) {
    assert.ok(junctionIds.has(cam.junction_id), cam.camera_id);
    assert.equal(cam.node_id, cam.junction_id, cam.camera_id);
    assert.ok(!String(cam.label).includes('∩'), cam.camera_id);
  }
  assert.equal(prep.signalPlan.signalNodes.length, 12);
  assert.equal(prep.signalPlan.clusters.length, 10);
});
