#!/usr/bin/env node
// Sinh dữ liệu bản đồ 2D khu Bắc (M3-MAP) từ dữ liệu của chính repo, không gọi mạng.
// Nguồn:
//   - outputs/smart-traffic/web/public/north-roads-32.json (road graph khu Bắc + bbox, toạ độ cảnh mét)
//   - shared/catalog/junctions.json, shared/catalog/cameras.json (cùng ID với 3D và catalog)
//   - outputs/hcmc-poc/data/heat-history-32.json (mức nhiệt tĩnh 24 giờ theo cạnh)
//   - outputs/hcmc-poc/data/scene.json (lớp nước và mảng xanh)
// Phép chiếu lấy từ outputs/hcmc-poc/scripts/prepare_scene.py:
//   lon0,lat0=106.7115,10.779; sx=111320*cos(lat0); sy=110574; xy(lon,lat)=((lon-lon0)*sx,(lat0-lat)*sy)
// Ra: outputs/smart-traffic/web/public/map/{roads,junctions,cameras,boundary,water,green}.geojson,
//     heat.json, route-graph.json, manifest.json. Tổng kích thước phải < 3 MB.
// Chạy: node scripts/build-map-geojson.mjs
import { readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const web = join(root, 'outputs', 'smart-traffic', 'web');
const outDir = join(web, 'public', 'map');
const MAX_TOTAL_BYTES = 3 * 1024 * 1024;

const readJson = path => JSON.parse(readFileSync(join(root, path), 'utf8'));

// Đọc phép chiếu trực tiếp từ prepare_scene.py để không chép hằng số.
function readProjection() {
  const py = readFileSync(join(root, 'outputs', 'hcmc-poc', 'scripts', 'prepare_scene.py'), 'utf8');
  const match = py.match(/lon0,lat0=([\d.]+),([\d.]+);\s*sx=111320\*math\.cos\(math\.radians\(lat0\)\);\s*sy=(\d+)/);
  if (!match) throw new Error('Không tìm thấy phép chiếu trong outputs/hcmc-poc/scripts/prepare_scene.py');
  const lon0 = Number(match[1]);
  const lat0 = Number(match[2]);
  const sx = 111320 * Math.cos((lat0 * Math.PI) / 180);
  const sy = Number(match[3]);
  return { lon0, lat0, sx, sy };
}
const PROJ = readProjection();
const round6 = v => Math.round(v * 1e6) / 1e6;
function toLonLat(x, z) {
  return [round6(PROJ.lon0 + x / PROJ.sx), round6(PROJ.lat0 - z / PROJ.sy)];
}

const roadsDoc = readJson('outputs/smart-traffic/web/public/north-roads-32.json');
const junctionsDoc = readJson('shared/catalog/junctions.json');
const camerasDoc = readJson('shared/catalog/cameras.json');
const heatDoc = readJson('outputs/hcmc-poc/data/heat-history-32.json');
const sceneDoc = readJson('outputs/hcmc-poc/data/scene.json');

mkdirSync(outDir, { recursive: true });

function writeJson(name, value, pretty = false) {
  const text = pretty ? JSON.stringify(value, null, 2) + '\n' : JSON.stringify(value) + '\n';
  const path = join(outDir, name);
  writeFileSync(path, text, 'utf8');
  return statSync(path).size;
}

// --- roads.geojson ---
const roadFeatures = roadsDoc.edges.map(edge => ({
  type: 'Feature',
  id: edge.edge,
  properties: { edge: edge.edge, name: edge.name || '', highway: edge.highway },
  geometry: { type: 'LineString', coordinates: edge.coords.map(([x, z]) => toLonLat(x, z)) }
}));
const roadsGeo = { type: 'FeatureCollection', name: 'north-roads', attribution: roadsDoc.attribution, features: roadFeatures };

// --- junctions.geojson ---
const junctionsGeo = {
  type: 'FeatureCollection',
  name: 'north-junctions',
  features: junctionsDoc.junctions.map(j => ({
    type: 'Feature',
    id: j.id,
    properties: {
      id: j.id,
      name: j.name,
      shortName: j.shortName,
      clusterId: j.clusterId,
      cameraIds: j.cameraIds,
      osmId: j.osmId,
      hasVms: j.hasVms
    },
    geometry: { type: 'Point', coordinates: toLonLat(j.x, j.z) }
  }))
};

// --- cameras.geojson ---
const camerasGeo = {
  type: 'FeatureCollection',
  name: 'north-cameras',
  features: camerasDoc.cameras.map(c => ({
    type: 'Feature',
    id: c.camera_id,
    properties: {
      camera_id: c.camera_id,
      junction_id: c.junction_id,
      label: c.label,
      height_m: c.height_m,
      yaw_deg: c.yaw_deg,
      pitch_deg: c.pitch_deg,
      fov_deg: c.fov_deg,
      range_m: c.range_m
    },
    geometry: { type: 'Point', coordinates: toLonLat(c.x, c.z) }
  }))
};

// --- boundary.geojson ---
const [bx0, bz0, bx1, bz1] = roadsDoc.bbox;
const boundaryRing = [
  toLonLat(bx0, bz0),
  toLonLat(bx1, bz0),
  toLonLat(bx1, bz1),
  toLonLat(bx0, bz1),
  toLonLat(bx0, bz0)
];
const boundaryGeo = {
  type: 'FeatureCollection',
  name: 'north-boundary',
  features: [
    {
      type: 'Feature',
      id: 'north-boundary',
      properties: { id: 'north-boundary', name: 'Khu Bắc', bboxScene: roadsDoc.bbox },
      geometry: { type: 'Polygon', coordinates: [boundaryRing] }
    }
  ]
};

// --- water.geojson / green.geojson: cắt theo bbox khu Bắc, làm tròn 5 chữ số ---
const round5 = v => Math.round(v * 1e5) / 1e5;
function lonLat5(x, z) {
  return [round5(PROJ.lon0 + x / PROJ.sx), round5(PROJ.lat0 - z / PROJ.sy)];
}
function clipRingToBbox(ring) {
  // Sutherland–Hodgman với hình chữ nhật bbox; ring đầu vào chưa cần đóng.
  let pts = ring.slice();
  if (pts.length && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts = pts.slice(0, -1);
  const clipEdge = (points, inside, intersect) => {
    const out = [];
    for (let i = 0; i < points.length; i++) {
      const cur = points[i];
      const prev = points[(i + points.length - 1) % points.length];
      const curIn = inside(cur);
      const prevIn = inside(prev);
      if (curIn) {
        if (!prevIn) out.push(intersect(prev, cur));
        out.push(cur);
      } else if (prevIn) {
        out.push(intersect(prev, cur));
      }
    }
    return out;
  };
  pts = clipEdge(pts, p => p[0] >= bx0, (a, b) => [bx0, a[1] + ((b[1] - a[1]) * (bx0 - a[0])) / (b[0] - a[0])]);
  pts = clipEdge(pts, p => p[0] <= bx1, (a, b) => [bx1, a[1] + ((b[1] - a[1]) * (bx1 - a[0])) / (b[0] - a[0])]);
  pts = clipEdge(pts, p => p[1] >= bz0, (a, b) => [a[0] + ((b[0] - a[0]) * (bz0 - a[1])) / (b[1] - a[1]), bz0]);
  pts = clipEdge(pts, p => p[1] <= bz1, (a, b) => [a[0] + ((b[0] - a[0]) * (bz1 - a[1])) / (b[1] - a[1]), bz1]);
  return pts;
}
function polygonFeatures(list, prefix) {
  const features = [];
  (list || []).forEach((rings, index) => {
    if (!Array.isArray(rings) || !rings.length) return;
    const clipped = rings.map(clipRingToBbox).filter(r => r.length >= 3);
    if (!clipped.length) return;
    const coords = clipped.map((ring, ri) => {
      const mapped = ring.map(([x, z]) => lonLat5(x, z));
      const first = mapped[0];
      const last = mapped[mapped.length - 1];
      if (first[0] !== last[0] || first[1] !== last[1]) mapped.push([first[0], first[1]]);
      // Vòng lỗ phải khác hướng vòng ngoài để MapLibre vẽ đúng; đảo nếu cần.
      if (ri > 0) mapped.reverse();
      return mapped;
    });
    features.push({
      type: 'Feature',
      id: `${prefix}-${index}`,
      properties: { id: `${prefix}-${index}` },
      geometry: { type: 'Polygon', coordinates: coords }
    });
  });
  return { type: 'FeatureCollection', name: prefix, features };
}
const waterGeo = polygonFeatures(sceneDoc.water, 'water');
const greenGeo = polygonFeatures(sceneDoc.green, 'green');

// --- route-graph.json: đồ thị đi đường từ north-roads, chỉ giữ thành phần liên thông lớn nhất ---
const QUANT = 0.1;
const coordKey = ([x, z]) => `${Math.round(x / QUANT) * QUANT},${Math.round(z / QUANT) * QUANT}`;
function dist(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}
const nodeMap = new Map(); // key -> { x, z, neighbors:Set, junctionId? }
const ensureNode = point => {
  const key = coordKey(point);
  if (!nodeMap.has(key)) {
    nodeMap.set(key, { key, x: point[0], z: point[1], adj: new Set() });
  }
  return nodeMap.get(key);
};
const graphEdges = [];
const junctionByKey = new Map();
for (const j of junctionsDoc.junctions) {
  const key = coordKey([j.x, j.z]);
  junctionByKey.set(key, j);
}
for (const edge of roadsDoc.edges) {
  const first = edge.coords[0];
  const last = edge.coords[edge.coords.length - 1];
  const a = ensureNode(first);
  const b = ensureNode(last);
  a.adj.add(b.key);
  b.adj.add(a.key);
  let length = 0;
  for (let i = 1; i < edge.coords.length; i++) length += dist(edge.coords[i - 1], edge.coords[i]);
  graphEdges.push({
    edge: edge.edge,
    fromKey: a.key,
    toKey: b.key,
    distanceM: Math.round(length * 10) / 10,
    name: edge.name || '',
    highway: edge.highway
  });
}
// Thành phần liên thông lớn nhất.
const seen = new Set();
let mainComp = new Set();
for (const key of nodeMap.keys()) {
  if (seen.has(key)) continue;
  const stack = [key];
  const comp = new Set([key]);
  seen.add(key);
  while (stack.length) {
    const cur = stack.pop();
    for (const next of nodeMap.get(cur).adj) {
      if (!seen.has(next)) {
        seen.add(next);
        comp.add(next);
        stack.push(next);
      }
    }
  }
  if (comp.size > mainComp.size) mainComp = comp;
}
// ID nút: nút giao catalog dùng đúng ID catalog; còn lại là N:<x>,<z> (một chữ số thập phân).
const nodeId = node => {
  const j = junctionByKey.get(node.key);
  if (j) return j.id;
  return `N:${node.x.toFixed(1)},${node.z.toFixed(1)}`;
};
const routeNodes = [];
for (const key of mainComp) {
  const node = nodeMap.get(key);
  const j = junctionByKey.get(key);
  const [lon, lat] = toLonLat(node.x, node.z);
  routeNodes.push({
    id: nodeId(node),
    x: node.x,
    z: node.z,
    lon,
    lat,
    ...(j ? { name: j.shortName || j.name, junctionId: j.id } : {})
  });
}
routeNodes.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
const routeEdges = graphEdges
  .filter(e => mainComp.has(e.fromKey) && mainComp.has(e.toKey))
  .map(e => ({
    id: String(e.edge),
    edge: e.edge,
    from: nodeId(nodeMap.get(e.fromKey)),
    to: nodeId(nodeMap.get(e.toKey)),
    distanceM: e.distanceM,
    name: e.name,
    highway: e.highway
  }));
const routeGraph = {
  version: 'map-route-graph-1',
  source: 'north-roads-32',
  nodes: routeNodes,
  edges: routeEdges
};

// --- heat.json: mức nhiệt tĩnh theo giờ cho các cạnh khu Bắc ---
const heatHourCount = Number(heatDoc.hours) || 24;
const heatEdgeIndex = new Map();
heatDoc.edges.forEach((edgeId, i) => heatEdgeIndex.set(edgeId, i));
const northEdgeIds = roadsDoc.edges.map(e => e.edge);
const heatEdges = [];
const heatLevels = [];
for (const edgeId of northEdgeIds) {
  const idx = heatEdgeIndex.get(edgeId);
  if (idx === undefined) continue;
  heatEdges.push(edgeId);
  const row = [];
  for (let h = 0; h < heatHourCount; h++) {
    const value = Number(heatDoc.levels[idx * heatHourCount + h]);
    row.push(Number.isFinite(value) ? Math.round(Math.min(1, Math.max(0, value)) * 1000) / 1000 : 0);
  }
  heatLevels.push(row);
}
const heat = {
  version: 'map-heat-1',
  source: heatDoc.version || 'heat-history-32a',
  method: heatDoc.method || '',
  hours: heatHourCount,
  edges: heatEdges,
  levels: heatLevels
};

const sizes = {};
sizes['roads.geojson'] = writeJson('roads.geojson', roadsGeo);
sizes['junctions.geojson'] = writeJson('junctions.geojson', junctionsGeo, true);
sizes['cameras.geojson'] = writeJson('cameras.geojson', camerasGeo, true);
sizes['boundary.geojson'] = writeJson('boundary.geojson', boundaryGeo, true);
sizes['water.geojson'] = writeJson('water.geojson', waterGeo);
sizes['green.geojson'] = writeJson('green.geojson', greenGeo);
sizes['heat.json'] = writeJson('heat.json', heat);
sizes['route-graph.json'] = writeJson('route-graph.json', routeGraph);
const manifest = {
  version: 'map-geojson-1',
  generatedBy: 'scripts/build-map-geojson.mjs',
  projection: { lon0: PROJ.lon0, lat0: PROJ.lat0, sx: Number(PROJ.sx.toFixed(4)), sy: PROJ.sy, source: 'outputs/hcmc-poc/scripts/prepare_scene.py' },
  attribution: roadsDoc.attribution,
  counts: {
    roads: roadFeatures.length,
    junctions: junctionsGeo.features.length,
    cameras: camerasGeo.features.length,
    water: waterGeo.features.length,
    green: greenGeo.features.length,
    graphNodes: routeNodes.length,
    graphEdges: routeEdges.length,
    heatEdges: heatEdges.length
  },
  files: sizes
};
sizes['manifest.json'] = writeJson('manifest.json', manifest, true);

const total = Object.values(sizes).reduce((sum, n) => sum + n, 0);
console.log(`Đã sinh ${Object.keys(sizes).length} tệp vào ${outDir}`);
for (const [name, size] of Object.entries(sizes)) console.log(`  ${name.padEnd(20)} ${(size / 1024).toFixed(1)} KB`);
console.log(`Tổng: ${(total / 1024).toFixed(1)} KB (${total} bytes), giới hạn ${MAX_TOTAL_BYTES} bytes`);
if (total >= MAX_TOTAL_BYTES) {
  console.error('Vượt giới hạn 3 MB.');
  process.exitCode = 1;
}
// Kiểm nhanh: mọi nút giao catalog phải có trong đồ thị đi đường.
for (const j of junctionsDoc.junctions) {
  if (!routeNodes.some(n => n.id === j.id)) {
    console.error(`Thiếu nút giao ${j.id} trong route-graph.json`);
    process.exitCode = 1;
  }
}
