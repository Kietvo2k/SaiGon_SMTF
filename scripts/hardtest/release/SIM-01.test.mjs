// SIM-01 · lõi giao thông và hình học, mở rộng mạng (đặc tả SIM-01, bảng 5 cụm Bac-01..05).
// Đọc mã và dữ liệu thật: shared/catalog/junctions.json và outputs/hcmc-poc/data/road-graph-31.json.
// Ca lỗi có chủ đích: catalog thiếu một cụm mới phải bị báo.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
// Bảng cụm mới theo đặc tả SIM-01: ID cụm, các OSM ID của giao lộ.
const NEW_CLUSTERS = [
  { id: 'Bac-01', osm: [12310895540, 2351201590] },
  { id: 'Bac-02', osm: [366376129] },
  { id: 'Bac-03', osm: [366416151] },
  { id: 'Bac-04', osm: [7975327079] },
  { id: 'Bac-05', osm: [2028465981] },
];

// Trả danh sách lỗi của catalog so với bảng cụm mới (rỗng là đạt).
export function clusterProblems(catalog) {
  const problems = [];
  const clusters = new Map((catalog.clusters ?? []).map(c => [c.id, c]));
  const junctions = new Map((catalog.junctions ?? []).map(j => [j.id, j]));
  for (const { id, osm } of NEW_CLUSTERS) {
    const cluster = clusters.get(id);
    if (!cluster) {
      problems.push(`thiếu cụm ${id}`);
      continue;
    }
    const members = (cluster.junctionIds ?? []).map(jid => junctions.get(jid)).filter(Boolean);
    for (const o of osm) {
      if (!members.some(j => j.osmId === o)) problems.push(`cụm ${id} thiếu OSM ${o}`);
    }
  }
  return problems;
}

// Trả danh sách OSM ID không có trong đồ thị đường đã kiểm (rỗng là đạt).
export function graphProblems(graphText) {
  return NEW_CLUSTERS.flatMap(({ osm }) => osm)
    .filter(o => !graphText.includes(String(o)))
    .map(o => `đồ thị không có OSM ${o}`);
}

const catalog = () => JSON.parse(readFileSync(join(ROOT, 'shared/catalog/junctions.json'), 'utf8'));
const graph = () => readFileSync(join(ROOT, 'outputs/hcmc-poc/data/road-graph-31.json'), 'utf8');

test('SIM-01 · năm cụm Bac-01..05 có trong catalog với đúng OSM ID', () => {
  assert.deepEqual(clusterProblems(catalog()), []);
});

test('SIM-01 · đồ thị đường khu Bắc chứa đủ OSM ID của cụm mới', () => {
  assert.deepEqual(graphProblems(graph()), []);
});

test('SIM-01-META · ca lỗi có chủ đích: catalog thiếu cụm Bac-03 bị bắt', () => {
  const broken = catalog();
  broken.clusters = broken.clusters.filter(c => c.id !== 'Bac-03');
  assert.ok(clusterProblems(broken).includes('thiếu cụm Bac-03'));
});
