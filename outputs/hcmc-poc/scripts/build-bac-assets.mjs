#!/usr/bin/env node
// M2-ASSETS — Sinh dữ liệu khu Bắc offline vào outputs/hcmc-poc/data/bac/.
// M2-DECLUTTER: cảnh app=smart là một ô chữ nhật căn trục bao khu Bắc (NORTH_SQUARE_32 ở city-lock-32.js, nguồn duy nhất):
// đường/nước/cây lấy theo ô này, nhà thường bỏ hết (chỉ giữ công trình neo + công trình signature trong ô, vd. Landmark 81).
// Lọc theo ô khu Bắc (city-lock-32.js; đa giác city-region-31.js chỉ còn dùng để ghi lại), giữ đoạn nối và cầu biên,
// kiểm không còn tham chiếu treo, chia ô theo lưới, chọn định dạng nhỏ hơn (JSON rút gọn / nhị phân
// Float32 + chỉ mục JSON), nén texture WebP chất lượng 82 và ghi manifest đường dẫn + kích thước + SHA-256.
//
// Chạy: node outputs/hcmc-poc/scripts/build-bac-assets.mjs
// Không sửa tệp nguồn, không gọi mạng. Chỉ ghi trong data/bac/.

import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';

const HERE = dirname(fileURLToPath(import.meta.url));
const POC = resolve(HERE, '..');
const REPO = resolve(POC, '../..');
const DATA = join(POC, 'data');
const OUT = join(DATA, 'bac');
const TILE_M = 1000;

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const r2 = v => Number.isFinite(v) ? Math.round(v * 100) / 100 : v;

function fail(message) { throw new Error(`build-bac-assets: ${message}`); }
function ensure(condition, message) { if (!condition) fail(message); }

function loadWindowScript(name) {
  const file = join(DATA, name);
  ensure(existsSync(file), `thiếu ${relative(REPO, file)}`);
  const context = { window: {} };
  vm.runInNewContext(readFileSync(file, 'utf8'), context, { filename: name });
  return context.window;
}

function compactBuilding(b) {
  const out = { ...b };
  if (b.center) out.center = [r2(b.center[0]), r2(b.center[1])];
  if (b.c) out.c = [r2(b.c[0]), r2(b.c[1])];
  if (Array.isArray(b.r)) out.r = b.r.map(ring => ring.map(([x, z]) => [r2(x), r2(z)]));
  for (const key of ['h', 'min', 'rawHeight', 'roofHeight', 'baselineHeight']) {
    if (typeof out[key] === 'number') out[key] = r2(out[key]);
  }
  return out;
}

const roundNested = value => {
  if (typeof value === 'number') return r2(value);
  if (Array.isArray(value)) return value.map(roundNested);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = roundNested(v);
    return out;
  }
  return value;
};

function makeGrid(bbox) {
  const [minX, minZ, maxX, maxZ] = bbox;
  const cols = Math.max(1, Math.ceil((maxX - minX) / TILE_M));
  const rows = Math.max(1, Math.ceil((maxZ - minZ) / TILE_M));
  const cellOf = (x, z) => {
    const i = Math.max(0, Math.min(cols - 1, Math.floor((x - minX) / TILE_M)));
    const j = Math.max(0, Math.min(rows - 1, Math.floor((z - minZ) / TILE_M)));
    return [i, j, j * cols + i];
  };
  const centerOf = (i, j) => [Math.min(maxX, minX + (i + 0.5) * TILE_M), Math.min(maxZ, minZ + (j + 0.5) * TILE_M)];
  return { minX, minZ, maxX, maxZ, tileM: TILE_M, cols, rows, cellOf, centerOf };
}

// Sutherland–Hodgman: cắt vòng đa giác vào hình chữ nhật (miền cắt lồi).
function clipRingToRect(ring, rect) {
  const [x0, z0, x1, z1] = rect;
  const edges = [
    { inside: p => p[0] >= x0, intersect: (a, b) => [x0, a[1] + (b[1] - a[1]) * (x0 - a[0]) / (b[0] - a[0])] },
    { inside: p => p[0] <= x1, intersect: (a, b) => [x1, a[1] + (b[1] - a[1]) * (x1 - a[0]) / (b[0] - a[0])] },
    { inside: p => p[1] >= z0, intersect: (a, b) => [a[0] + (b[0] - a[0]) * (z0 - a[1]) / (b[1] - a[1]), z0] },
    { inside: p => p[1] <= z1, intersect: (a, b) => [a[0] + (b[0] - a[0]) * (z1 - a[1]) / (b[1] - a[1]), z1] }
  ];
  let out = ring.map(p => [p[0], p[1]]);
  for (const edge of edges) {
    if (!out.length) break;
    const input = out; out = [];
    let prev = input[input.length - 1];
    for (const cur of input) {
      const curIn = edge.inside(cur), prevIn = edge.inside(prev);
      if (curIn) { if (!prevIn) out.push(edge.intersect(prev, cur)); out.push(cur); }
      else if (prevIn) out.push(edge.intersect(prev, cur));
      prev = cur;
    }
  }
  const cleaned = [];
  for (const p of out) {
    const last = cleaned[cleaned.length - 1];
    if (!last || Math.hypot(last[0] - p[0], last[1] - p[1]) > 1e-6) cleaned.push([r2(p[0]), r2(p[1])]);
  }
  if (cleaned.length > 1) {
    const a = cleaned[0], b = cleaned[cleaned.length - 1];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) <= 1e-6) cleaned.pop();
  }
  return cleaned.length >= 3 ? cleaned : null;
}

function clipPolygons(polygons, rect) {
  const kept = [];
  for (const polygon of polygons) {
    const rings = [];
    for (const ring of polygon) {
      const clipped = clipRingToRect(ring, rect);
      if (clipped) rings.push(clipped);
    }
    if (rings.length) kept.push(rings);
  }
  return kept;
}

// Mã hoá nhị phân ô công trình: Float32Array (toạ độ và tâm) + JSON chỉ mục.
function encodeBuildingsBinary(buildings) {
  const meta = [];
  const rShape = [];
  let coordFloats = 0;
  for (const b of buildings) {
    const { r, center, ...rest } = b;
    meta.push(rest);
    const lens = (r || []).map(ring => ring.length);
    rShape.push(lens);
    for (const len of lens) coordFloats += len * 2;
  }
  const header = { kind: 'buildings', v: 1, count: buildings.length, meta, rShape, coordFloats, centerFloats: buildings.length * 2 };
  const headerBytes = Buffer.from(JSON.stringify(header), 'utf8');
  const pad = (4 - (headerBytes.length % 4)) % 4;
  const padded = Buffer.concat([headerBytes, Buffer.alloc(pad, 0x20)]);
  const payload = Buffer.alloc((coordFloats + buildings.length * 2) * 4);
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  let offset = 0;
  for (const b of buildings) for (const ring of (b.r || [])) for (const [x, z] of ring) { view.setFloat32(offset, x, true); offset += 4; view.setFloat32(offset, z, true); offset += 4; }
  for (const b of buildings) { const c = b.center || b.c || [0, 0]; view.setFloat32(offset, c[0], true); offset += 4; view.setFloat32(offset, c[1], true); offset += 4; }
  const out = Buffer.alloc(8 + padded.length + payload.length);
  out.write('BACB', 0, 'ascii');
  out.writeUInt32LE(padded.length, 4);
  padded.copy(out, 8);
  payload.copy(out, 8 + padded.length);
  return out;
}

function encodeBuildingsJSON(buildings) {
  return Buffer.from(JSON.stringify({ kind: 'buildings', v: 1, buildings }), 'utf8');
}

function decodeBuildingsBinary(buffer) {
  ensure(buffer.length >= 8 && buffer.toString('ascii', 0, 4) === 'BACB', 'magic nhị phân không hợp lệ');
  const headerLen = buffer.readUInt32LE(4);
  const header = JSON.parse(buffer.toString('utf8', 8, 8 + headerLen));
  ensure(header.kind === 'buildings' && header.v === 1, 'header nhị phân không hợp lệ');
  const start = buffer.byteOffset + 8 + headerLen;
  const floats = new Float32Array(buffer.buffer.slice(start, start + (header.coordFloats + header.centerFloats) * 4));
  const centerBase = header.coordFloats;
  const buildings = [];
  let ci = 0;
  for (let i = 0; i < header.count; i++) {
    const r = [];
    for (const len of header.rShape[i]) {
      const ring = [];
      for (let k = 0; k < len; k++) { ring.push([floats[ci], floats[ci + 1]]); ci += 2; }
      r.push(ring);
    }
    const center = [floats[centerBase + i * 2], floats[centerBase + i * 2 + 1]];
    buildings.push({ ...header.meta[i], center, r });
  }
  return { kind: 'buildings', v: 1, buildings };
}

async function main() {
  const region = await import(pathToFileURL(join(POC, 'city-region-31.js')).href);
  const north = region.regionById('bac');
  ensure(north && Array.isArray(north.polygon), 'city-region-31.js thiếu khu bac');
  const polygon = north.polygon;
  const bbox = north.bbox;
  const lockMod = await import(pathToFileURL(join(POC, 'city-lock-32.js')).href);
  const SQ = lockMod.NORTH_SQUARE_32;
  const square = [SQ.x0, SQ.z0, SQ.x1, SQ.z1];
  const contains = (x, z) => lockMod.squareContains32(x, z);
  const trafficContains = contains;
  const grid = makeGrid(bbox);

  const W = {
    scene: loadWindowScript('scene.js'),
    graph: loadWindowScript('road-graph-31.js'),
    furniture: loadWindowScript('street-furniture-31.js'),
    signature: loadWindowScript('signature-registry-31.js'),
    corrections: loadWindowScript('bridge-corrections-31.js'),
    semantic: loadWindowScript('semantic-materials-08.js'),
    baSon: loadWindowScript('ba-son-bridge-detail.js'),
    bachDang: loadWindowScript('bach-dang-footbridge.js'),
    materials: loadWindowScript('webgpu-corrections-24.js')
  };
  const D = W.scene.CITY_DATA;
  const G = W.graph.ROAD_GRAPH_31;
  const SF = W.furniture.STREET_FURNITURE_31;
  const SR = W.signature.SIGNATURE_REGISTRY_31;
  const BC = W.corrections.BRIDGE_CORRECTIONS_31;
  const SM = W.semantic.SEMANTIC_MATERIALS_08;
  ensure(D && G && SF && SR && BC && SM, 'tệp dữ liệu nguồn không đầy đủ');
  ensure(D.roads.length === G.roads.length, 'CITY_DATA.roads và ROAD_GRAPH_31.roads không song song');
  ensure(SR.version === '31A' && Array.isArray(SR.entries), 'SIGNATURE_REGISTRY_31 không hợp lệ');

  // --- Công trình ---
  const anchorIds = new Set(['801710792', '2000032897', '39598465']);
  for (const entry of SR.entries) {
    if (entry.kind === 'building' && (entry.key.startsWith('hero-corridor-') || entry.key.startsWith('identity-facade-'))) {
      for (const id of entry.ids || []) anchorIds.add(String(id));
    }
  }
  // Công trình signature (registry, kind 'building') có tâm trong ô: Landmark 81... Nhà thường không đưa vào dữ liệu smart.
  const signatureBuildingIds = new Set();
  for (const entry of SR.entries) if (entry.kind === 'building') for (const id of entry.ids || []) signatureBuildingIds.add(String(id));
  const inNorthBuilding = b => {
    if (!signatureBuildingIds.has(String(b.id))) return false;
    const center = b.center || b.c;
    return !!center && contains(center[0], center[1]);
  };
  const anchors = [];
  const regularBuildings = [];
  let droppedOrdinary = 0;
  for (const b of D.buildings) {
    if (anchorIds.has(String(b.id))) anchors.push(compactBuilding(b));
    else if (inNorthBuilding(b)) regularBuildings.push(compactBuilding(b));
    else { const c = b.center || b.c; if (c && contains(c[0], c[1])) droppedOrdinary++; }
  }
  const keptBuildingIds = new Set([...anchors, ...regularBuildings].map(b => Number(b.id)));
  const oldIndexById = new Map();
  D.buildings.forEach((b, i) => oldIndexById.set(Number(b.id), i));
  const newBuildingIndex = new Map(); // chỉ số gốc D.buildings -> chỉ số mới
  [...anchors, ...regularBuildings].forEach((b, i) => newBuildingIndex.set(oldIndexById.get(Number(b.id)), i));

  // --- Đường + đồ thị ---
  const roadTouchesNorth = c => {
    for (let i = 0; i < c.length; i++) {
      if (trafficContains(c[i][0], c[i][1])) return true;
      if (i + 1 < c.length) {
        const dx = c[i + 1][0] - c[i][0], dz = c[i + 1][1] - c[i][1];
        const len = Math.hypot(dx, dz), steps = Math.ceil(len / 50);
        for (let s = 1; s < steps; s++) {
          const t = s / steps;
          if (trafficContains(c[i][0] + dx * t, c[i][1] + dz * t)) return true;
        }
      }
    }
    return false;
  };
  const keptRoadOrig = [];
  for (let i = 0; i < D.roads.length; i++) if (roadTouchesNorth(D.roads[i].c)) keptRoadOrig.push(i);

  const roadTileOf = new Map();
  for (const orig of keptRoadOrig) {
    const c = D.roads[orig].c;
    let mx = 0, mz = 0;
    for (const [x, z] of c) { mx += x; mz += z; }
    const [i, j, index] = grid.cellOf(mx / c.length, mz / c.length);
    roadTileOf.set(orig, { i, j, index });
  }
  const keptRoadOrigSorted = [...keptRoadOrig].sort((a, b) => {
    const ta = roadTileOf.get(a).index, tb = roadTileOf.get(b).index;
    return ta - tb || a - b;
  });
  const oldRoadToNew = new Map(keptRoadOrigSorted.map((orig, i) => [orig, i]));

  const oldEdgeToNew = new Map();
  const newEdges = [];
  for (let newRoad = 0; newRoad < keptRoadOrigSorted.length; newRoad++) {
    const origRoad = keptRoadOrigSorted[newRoad];
    for (const oldEdge of G.roads[origRoad].edges) {
      if (oldEdgeToNew.has(oldEdge)) fail(`cạnh ${oldEdge} thuộc hai đường`);
      oldEdgeToNew.set(oldEdge, newEdges.length);
      const e = G.edges[oldEdge];
      const out = {
        id: newEdges.length, from: e.from, to: e.to, road: newRoad, way: e.way,
        v0: e.v0, v1: e.v1, c: e.c.map(r2), length: r2(e.length), oneway: e.oneway,
        lanes: e.lanes, elevationClass: e.elevationClass
      };
      if (e.y) out.y = e.y.map(r2);
      if (e.profile) out.profile = e.profile.map(r2);
      if (e.rampOf !== undefined && oldRoadToNew.has(e.rampOf)) out.rampOf = oldRoadToNew.get(e.rampOf);
      newEdges.push(out);
    }
  }

  const usedNodeIds = new Set();
  for (const e of newEdges) { usedNodeIds.add(e.from); usedNodeIds.add(e.to); }
  const nodeById = new Map();
  for (const n of G.nodes) if (usedNodeIds.has(n.id)) nodeById.set(n.id, n);
  for (const id of usedNodeIds) ensure(nodeById.has(id), `cạnh tham chiếu nút ${id} không có trong graph.nodes`);
  const nodeOrder = [...usedNodeIds].sort((a, b) => a - b);
  const flatNodeById = new Map();
  for (const id of nodeOrder) {
    const n = nodeById.get(id);
    const adj = [];
    for (const entry of n.adj) {
      const oldEdge = entry[0];
      if (!oldEdgeToNew.has(oldEdge)) continue;
      adj.push([oldEdgeToNew.get(oldEdge), ...entry.slice(1)]);
    }
    flatNodeById.set(id, { id: n.id, x: r2(n.x), z: r2(n.z), y: r2(n.y), kind: n.kind, degree: adj.length, adj });
  }
  const flatNodes = nodeOrder.map(id => flatNodeById.get(id));

  const newGraphRoads = [], newDataRoads = [];
  for (let newRoad = 0; newRoad < keptRoadOrigSorted.length; newRoad++) {
    const origRoad = keptRoadOrigSorted[newRoad];
    const grOld = G.roads[origRoad], drOld = D.roads[origRoad];
    ensure(Number(grOld.id) === Number(drOld.id), `lệch id đường ${origRoad}`);
    newGraphRoads.push({ ...grOld, index: newRoad, edges: grOld.edges.map(e => oldEdgeToNew.get(e)) });
    newDataRoads.push({ ...drOld, c: drOld.c.map(([x, z]) => [r2(x), r2(z)]) });
  }

  // --- Chia ô đồ thị: đường + cạnh + nút cục bộ ---
  const buckets = new Map();
  for (let newRoad = 0; newRoad < newGraphRoads.length; newRoad++) {
    const orig = keptRoadOrigSorted[newRoad];
    const t = roadTileOf.get(orig);
    if (!buckets.has(t.index)) buckets.set(t.index, { i: t.i, j: t.j, index: t.index, roadIndices: [] });
    buckets.get(t.index).roadIndices.push(newRoad);
  }
  const graphTiles = [...buckets.values()].sort((a, b) => a.index - b.index);
  for (const tile of graphTiles) {
    tile.roads = []; tile.edges = [];
    const edgeStart = newEdges.length === 0 ? 0 : newGraphRoads[tile.roadIndices[0]].edges[0] ?? 0;
    for (const globalRoad of tile.roadIndices) {
      const gr = newGraphRoads[globalRoad];
      const localRoad = tile.roads.length;
      const globalEdges = gr.edges;
      const localEdgeBase = tile.edges.length;
      for (let k = 0; k < globalEdges.length; k++) {
        const e = newEdges[globalEdges[k]];
        tile.edges.push({ ...e, id: localEdgeBase + k, road: localRoad });
      }
      tile.roads.push({ ...gr, index: globalRoad, edges: globalEdges.map((_, k) => localEdgeBase + k) });
    }
    const edgeGlobalStart = tile.edges.length ? (tile.edges[0].id - 0) : 0; // id cục bộ; tính dải toàn cục ở dưới
    const firstRoadEdges = newGraphRoads[tile.roadIndices[0]].edges;
    const globalStart = firstRoadEdges.length ? firstRoadEdges[0] : 0;
    const globalEnd = globalStart + tile.edges.length;
    for (const e of tile.edges) { /* giữ id cục bộ */ }
    const used = new Set();
    for (const e of tile.edges) { used.add(e.from); used.add(e.to); }
    tile.nodes = [...used].sort((a, b) => a - b).map(id => {
      const n = flatNodeById.get(id);
      const adj = n.adj.filter(entry => entry[0] >= globalStart && entry[0] < globalEnd)
        .map(entry => [entry[0] - globalStart, ...entry.slice(1)]);
      return { id: n.id, x: n.x, z: n.z, y: n.y, kind: n.kind, degree: adj.length, adj };
    });
    void edgeGlobalStart;
  }

  // --- Cầu trong đồ thị: lọc + đánh lại chỉ số ---
  const roadMap = r => oldRoadToNew.has(r) ? oldRoadToNew.get(r) : null;
  const edgeMap = e => oldEdgeToNew.has(e) ? oldEdgeToNew.get(e) : null;
  const keepRoads = list => (list || []).map(roadMap).filter(r => r !== null);
  const B = G.bridges;
  const newBridges = { ...B };
  newBridges.clusters = (B.clusters || []).map(c => { const roads = keepRoads(c.roads); return roads.length ? { ...c, roads } : null; }).filter(Boolean);
  newBridges.signature = (B.signature || []).map(c => { const roads = keepRoads(c.roads); return roads.length ? { ...c, roads } : null; }).filter(Boolean);
  if (B.issue03) {
    const roads = keepRoads(B.issue03.roads);
    newBridges.issue03 = (roads.length || keptBuildingIds.has(Number(B.issue03.roofBuilding))) ? { ...B.issue03, roads } : null;
    if (!newBridges.issue03) delete newBridges.issue03;
  }
  newBridges.conflicts = (B.conflicts || []).map(c => {
    const road = roadMap(c.road);
    if (road === null) return null;
    const entry = { ...c, road };
    if (c.buildingIndex !== undefined) {
      const ni = newBuildingIndex.get(c.buildingIndex);
      if (ni === undefined) return null;
      entry.buildingIndex = ni;
    }
    return entry;
  }).filter(Boolean);
  newBridges.crossings = (B.crossings || []).map(c => {
    const edge = edgeMap(c.edge), other = edgeMap(c.other);
    if (edge === null || other === null) return null;
    return { ...c, edge, other, x: r2(c.x), z: r2(c.z), y: r2(c.y), otherY: r2(c.otherY) };
  }).filter(Boolean);
  if (B.stacking) {
    newBridges.stacking = {
      ...B.stacking,
      raised: (B.stacking.raised || []).map(x => { const edge = edgeMap(x.edge); return edge === null ? null : { ...x, edge, x: r2(x.x), z: r2(x.z) }; }).filter(Boolean),
      levelled: (B.stacking.levelled || []).map(x => { const edge = edgeMap(x.edge); return edge === null ? null : { ...x, edge, x: r2(x.x), z: r2(x.z) }; }).filter(Boolean),
      hiddenFootbridges: (B.stacking.hiddenFootbridges || []).map(x => { const road = roadMap(x.road); return road === null ? null : { ...x, road }; }).filter(Boolean)
    };
  }

  // --- Street furniture ---
  const SFout = {
    ...SF,
    crossings: (SF.crossings || []).map(c => { const road = oldRoadToNew.get(c.road); if (road === undefined || Number(newDataRoads[road].id) !== Number(c.way)) return null; return { ...c, road }; }).filter(Boolean),
    hiddenFootways: (SF.hiddenFootways || []).map(c => { const road = oldRoadToNew.get(c.road); if (road === undefined || Number(newDataRoads[road].id) !== Number(c.way)) return null; return { ...c, road }; }).filter(Boolean)
  };
  SFout.stats = { ...SF.stats, crossings: SFout.crossings.length, zebraCrossings: SFout.crossings.filter(c => c.zebra).length, hiddenFootways: SFout.hiddenFootways.length };
  SFout.subset = { region: 'bac', source: 'data/street-furniture-31.js' };

  // --- Signature registry ---
  const keptRoadIds = new Set(newDataRoads.map(r => Number(r.id)));
  const filterIds = ids => (ids || []).filter(id => keptBuildingIds.has(Number(id)) || keptRoadIds.has(Number(id)));
  const SRout = { ...SR, entries: [] };
  for (const entry of SR.entries) {
    if (entry.kind === 'zone') {
      const clipRect = [square[0] - 400, square[1] - 400, square[2] + 400, square[3] + 400];
      const polygons = (entry.zone?.polygons || []).map(ring => clipRingToRect(ring, clipRect)).filter(Boolean);
      if (!polygons.length) continue;
      SRout.entries.push({ ...entry, zone: { ...entry.zone, polygons } });
      continue;
    }
    if (entry.kind === 'module') { SRout.entries.push({ ...entry, ids: entry.ids || [] }); continue; }
    const ids = filterIds(entry.ids);
    if (!ids.length) continue;
    const outEntry = { ...entry, ids };
    if (Array.isArray(entry.offScene)) {
      const offScene = entry.offScene.filter(id => keptRoadIds.has(Number(id)));
      if (offScene.length) outEntry.offScene = offScene; else delete outEntry.offScene;
    }
    SRout.entries.push(outEntry);
  }
  SRout.subset = { region: 'bac', source: 'data/signature-registry-31.js', anchors: anchors.length };

  // --- Bridge corrections ---
  const fwWays = (BC.footbridges?.ways || []).map(w => {
    const road = oldRoadToNew.get(w.road);
    if (road === undefined || Number(newDataRoads[road].id) !== Number(w.way)) return null;
    return { ...w, road, stairs: (w.stairs || []).map(s => ({ ...s, points: (s.points || []).map(([x, z]) => [r2(x), r2(z)]) })) };
  }).filter(Boolean);
  const BCout = {
    ...BC,
    buildings: (BC.buildings || []).filter(b => keptBuildingIds.has(Number(b.id))),
    signatureSkipped: (BC.signatureSkipped || []).filter(b => keptBuildingIds.has(Number(b.id))),
    nguyenHueReported: [],
    footbridges: { ...BC.footbridges, ways: fwWays }
  };
  const byRule = {}, byAction = {};
  for (const entry of BCout.buildings) { byRule[entry.rule] = (byRule[entry.rule] || 0) + 1; byAction[entry.action] = (byAction[entry.action] || 0) + 1; }
  BCout.stats = { ...BC.stats, entries: BCout.buildings.length, byAction, byRule };
  BCout.subset = { region: 'bac', source: 'data/bridge-corrections-31.js' };

  // --- Semantic materials ---
  const records = {};
  for (const [id, value] of Object.entries(SM.records || {})) if (keptBuildingIds.has(Number(id))) records[id] = value;
  let tagged = 0;
  for (const b of [...anchors, ...regularBuildings]) if (records[String(b.id)]) tagged++;
  const SMout = { ...SM, records, directTaggedBuildings: tagged, subset: { region: 'bac', source: 'data/semantic-materials-08.js' } };

  // --- Mặt nước + cây xanh: cắt đúng mép ô vuông khu Bắc (không nới) ---
  const clipRect = square;
  const water = clipPolygons(D.water || [], clipRect);
  const green = clipPolygons(D.green || [], clipRect);
  const sceneMeta = { kind: 'scene-meta', v: 1, meta: D.meta, water, green, subset: { region: 'bac', clipRect, waterPolygons: water.length, greenPolygons: green.length } };

  // --- Ghi tệp ---
  if (existsSync(OUT)) rmSync(OUT, { recursive: true, force: true });
  mkdirSync(join(OUT, 'scene'), { recursive: true });
  mkdirSync(join(OUT, 'graph'), { recursive: true });
  mkdirSync(join(OUT, 'layers'), { recursive: true });
  mkdirSync(join(OUT, 'textures'), { recursive: true });

  const files = [];
  const writeFile = (rel, buffer, meta = {}) => {
    const abs = join(OUT, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, buffer);
    files.push({ path: rel, bytes: buffer.length, sha256: sha256(buffer), ...meta });
    return buffer;
  };
  const writeJson = (rel, value, meta = {}) => writeFile(rel, Buffer.from(JSON.stringify(value) + '\n', 'utf8'), { format: 'json', ...meta });

  // Ô công trình
  const buildingTiles = new Map();
  for (const b of regularBuildings) {
    const c = b.center || b.c;
    const [i, j, index] = grid.cellOf(c[0], c[1]);
    if (!buildingTiles.has(index)) buildingTiles.set(index, { i, j, index, buildings: [] });
    buildingTiles.get(index).buildings.push(b);
  }
  const buildingTileList = [...buildingTiles.values()].sort((a, b) => a.index - b.index);
  const formatDecision = [];
  for (const tile of buildingTileList) {
    const jsonBuf = encodeBuildingsJSON(tile.buildings);
    const binBuf = encodeBuildingsBinary(tile.buildings);
    const time = fn => { const t0 = performance.now(); for (let k = 0; k < 3; k++) fn(); return (performance.now() - t0) / 3; };
    const jsonMs = time(() => JSON.parse(jsonBuf.toString('utf8')));
    const binMs = time(() => decodeBuildingsBinary(binBuf));
    let format, buf;
    if (binBuf.length < jsonBuf.length * 0.9) { format = 'binary'; buf = binBuf; }
    else if (jsonBuf.length < binBuf.length * 0.9) { format = 'json'; buf = jsonBuf; }
    else { format = jsonMs <= binMs ? 'json' : 'binary'; buf = format === 'json' ? jsonBuf : binBuf; }
    const chosen = format === 'json' ? jsonBuf : binBuf;
    const rel = `scene/tile-${tile.i}_${tile.j}.${format === 'json' ? 'json' : 'bin'}`;
    writeFile(rel, chosen, { layer: 'buildings', tile: [tile.i, tile.j], tileIndex: tile.index, format, count: tile.buildings.length, center: grid.centerOf(tile.i, tile.j).map(r2) });
    formatDecision.push({ file: rel, count: tile.buildings.length, jsonBytes: jsonBuf.length, binaryBytes: binBuf.length, jsonParseMs: +jsonMs.toFixed(3), binaryParseMs: +binMs.toFixed(3), chosen: format });
    tile.file = rel; tile.format = format;
  }
  writeJson('scene/meta.json', sceneMeta, { layer: 'scene-meta' });
  writeJson('scene/anchors.json', { kind: 'buildings', v: 1, buildings: anchors }, { layer: 'anchors', format: 'json', count: anchors.length });

  // Ô đồ thị
  let roadCursor = 0;
  for (const tile of graphTiles) {
    const dRoads = newDataRoads.slice(roadCursor, roadCursor + tile.roads.length);
    roadCursor += tile.roads.length;
    const rel = `graph/tile-${tile.i}_${tile.j}.json`;
    writeJson(rel, { kind: 'graph-tile', v: 1, tile: [tile.i, tile.j], tileIndex: tile.index, roads: tile.roads, dRoads, edges: tile.edges, nodes: tile.nodes },
      { layer: 'graph', tile: [tile.i, tile.j], tileIndex: tile.index, format: 'json' });
  }
  writeJson('graph/meta.json', {
    kind: 'graph-meta', v: 1,
    version: G.version, batch: G.batch, seed: G.seed, attribution: G.attribution, source: G.source,
    frame: G.frame, schema: G.schema,
    stats: { ...G.stats, roads: newGraphRoads.length, nodes: flatNodes.length, edges: newEdges.length, subset: 'bac' },
    bridges: newBridges
  }, { layer: 'graph-meta' });

  // Lớp nhỏ
  writeJson('layers/street-furniture.json', SFout, { layer: 'street-furniture', format: 'json' });
  writeJson('layers/signature-registry.json', SRout, { layer: 'signature-registry', format: 'json' });
  writeJson('layers/bridge-corrections.json', BCout, { layer: 'bridge-corrections', format: 'json' });
  writeJson('layers/semantic-materials.json', SMout, { layer: 'semantic-materials', format: 'json' });
  writeJson('layers/ba-son-bridge.json', W.baSon.BA_SON_BRIDGE, { layer: 'ba-son-bridge', format: 'json' });
  writeJson('layers/bach-dang-footbridge.json', W.bachDang.BACH_DANG_FOOTBRIDGE, { layer: 'bach-dang-footbridge', format: 'json' });
  writeJson('layers/webgpu-corrections.json', W.materials.WEBGPU_CORRECTIONS_24, { layer: 'webgpu-corrections', format: 'json' });

  // --- Texture: nén WebP chất lượng 82 các texture dùng cho khu Bắc ---
  const textureSources = [
    ['ground-sentinel', 'data/sentinel-2016.jpg'],
    ['ground-sentinel-lite', 'data/sentinel-2016-lite.jpg'],
    ['facade-atlas', 'assets/facades15/facade-atlas.jpg'],
    ['facade-atlas-lite', 'assets/facades15/facade-atlas-lite.jpg'],
    ['facade-mask', 'assets/facades15/facade-mask.png'],
    ['facade-mask-lite', 'assets/facades15/facade-mask-lite.png']
  ];
  const textureReport = [];
  const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  // Ảnh màu: WebP chất lượng 82. Mặt nạ xám (L, alphaMap): WebP lossless để không hỏng biên alpha và nhỏ hơn PNG gốc.
  const pyCode = 'import sys\nfrom PIL import Image\nsrc,dst=sys.argv[1],sys.argv[2]\nim=Image.open(src)\nif im.mode=="L":\n    im.save(dst,"WEBP",lossless=True,method=6)\nelse:\n    if im.mode not in ("RGB","RGBA"): im=im.convert("RGBA" if "A" in im.getbands() else "RGB")\n    im.save(dst,"WEBP",quality=82,method=6)\n';
  for (const [name, rel] of textureSources) {
    const src = join(POC, rel);
    if (!existsSync(src)) { textureReport.push({ name, source: rel, skipped: 'missing source' }); continue; }
    const dstRel = `textures/${name}.webp`;
    const dst = join(OUT, dstRel);
    const result = spawnSync(python, ['-c', pyCode, src, dst], { encoding: 'utf8' });
    if (result.status === 0 && existsSync(dst)) {
      const buffer = readFileSync(dst);
      const quality = name.includes('mask') ? 'lossless' : 82;
      writeFile(dstRel, buffer, { layer: 'texture', format: 'webp', quality, source: `outputs/hcmc-poc/${rel}`, sourceBytes: statSync(src).size });
      textureReport.push({ name, source: rel, bytes: buffer.length, sourceBytes: statSync(src).size, quality });
    } else {
      textureReport.push({ name, source: rel, skipped: String(result.error || result.stderr || 'python/PIL không khả dụng').replace(/\s+/g, ' ').slice(0, 160) });
    }
  }

  // --- Kiểm tra tham chiếu treo ---
  validateAll({ D, G, newDataRoads, newGraphRoads, newEdges, flatNodes, flatNodeById, anchors, regularBuildings, keptBuildingIds, keptRoadIds, SFout, SRout, BCout, SMout, newBridges, water, green, buildingTileList });

  // --- Manifest ---
  const sourceHashes = {};
  for (const name of ['scene.js', 'road-graph-31.js', 'street-furniture-31.js', 'signature-registry-31.js', 'bridge-corrections-31.js', 'semantic-materials-08.js', 'ba-son-bridge-detail.js', 'bach-dang-footbridge.js', 'webgpu-corrections-24.js']) {
    sourceHashes[name] = sha256(readFileSync(join(DATA, name)));
  }
  const manifest = {
    version: 'bac-assets-32a',
    region: 'bac',
    polygon,
    bbox: [grid.minX, grid.minZ, grid.maxX, grid.maxZ],
    square: { bbox: square, size: [square[2] - square[0], square[3] - square[1]], note: 'Ô chữ nhật căn trục bao khu Bắc (city-lock-32.js NORTH_SQUARE_32); ngoài ô là nền trơn.' },
    grid: { tileM: grid.tileM, origin: [grid.minX, grid.minZ], cols: grid.cols, rows: grid.rows },
    units: 'm',
    generatedBy: 'outputs/hcmc-poc/scripts/build-bac-assets.mjs',
    sourceHashes,
    counts: {
      buildings: anchors.length + regularBuildings.length,
      ordinaryBuildingsDropped: droppedOrdinary,
      anchorBuildings: anchors.length,
      buildingTiles: buildingTileList.length,
      roads: newDataRoads.length,
      edges: newEdges.length,
      nodes: flatNodes.length,
      water: water.length,
      green: green.length,
      streetCrossings: SFout.crossings.length,
      streetHiddenFootways: SFout.hiddenFootways.length,
      signatureEntries: SRout.entries.length,
      bridgeCorrectionBuildings: BCout.buildings.length,
      semanticRecords: Object.keys(SMout.records).length
    },
    formatDecision,
    textures: textureReport,
    layers: {
      sceneMeta: 'scene/meta.json',
      anchors: 'scene/anchors.json',
      buildings: buildingTileList.map(t => ({ file: t.file, format: t.format, tile: [t.i, t.j], tileIndex: t.index, center: grid.centerOf(t.i, t.j).map(r2), count: t.buildings.length })),
      graphMeta: 'graph/meta.json',
      graphTiles: graphTiles.map(t => ({ file: `graph/tile-${t.i}_${t.j}.json`, tile: [t.i, t.j], tileIndex: t.index, roads: t.roads.length, edges: t.edges.length, nodes: t.nodes.length })),
      streetFurniture: 'layers/street-furniture.json',
      signatureRegistry: 'layers/signature-registry.json',
      bridgeCorrections: 'layers/bridge-corrections.json',
      semanticMaterials: 'layers/semantic-materials.json',
      baSonBridge: 'layers/ba-son-bridge.json',
      bachDangFootbridge: 'layers/bach-dang-footbridge.json',
      webgpuCorrections: 'layers/webgpu-corrections.json'
    },
    files,
    totalBytes: files.reduce((sum, f) => sum + f.bytes, 0)
  };
  writeFileSync(join(OUT, 'manifest.json'), Buffer.from(JSON.stringify(manifest, null, 2) + '\n', 'utf8'));

  // --- Tự kiểm vòng khứ bằng bộ giải mã của asset-loader-32.js ---
  const loaderPath = join(POC, 'asset-loader-32.js');
  let roundTrip = null;
  if (existsSync(loaderPath)) {
    const loader = await import(pathToFileURL(loaderPath).href);
    let decodedCount = 0;
    for (const t of buildingTileList) {
      const parsed = loader.decodeBacTile32({ kind: 'buildings', format: t.format }, readFileSync(join(OUT, t.file)));
      ensure(parsed.buildings.length === t.buildings.length, `giải mã ${t.file} lệch số công trình`);
      decodedCount += parsed.buildings.length;
    }
    ensure(decodedCount === regularBuildings.length, 'tổng công trình giải mã lệch');
    const graphMeta = JSON.parse(readFileSync(join(OUT, 'graph/meta.json'), 'utf8'));
    const tilesData = graphTiles.map(t => loader.decodeBacTile32({ kind: 'graph-tile', format: 'json' }, readFileSync(join(OUT, `graph/tile-${t.i}_${t.j}.json`))));
    const assembled = loader.assembleBacGraph32({ meta: graphMeta, tiles: tilesData });
    ensure(assembled.graph.roads.length === newGraphRoads.length && assembled.graph.edges.length === newEdges.length && assembled.graph.nodes.length === flatNodes.length, 'đồ thị giải mã lệch kích thước');
    ensure(assembled.roads.length === newDataRoads.length, 'D.roads giải mã lệch');
    for (let i = 0; i < assembled.graph.roads.length; i++) {
      ensure(assembled.graph.roads[i].index === i, `road.index lệch tại ${i}`);
      ensure(assembled.graph.roads[i].edges.every(e => e >= 0 && e < assembled.graph.edges.length), `road.edges treo tại ${i}`);
    }
    const nodeIds = new Set(assembled.graph.nodes.map(n => n.id));
    for (let e = 0; e < assembled.graph.edges.length; e++) {
      const edge = assembled.graph.edges[e];
      ensure(edge.id === e, `edge.id lệch tại ${e}`);
      ensure(edge.road >= 0 && edge.road < assembled.graph.roads.length, `edge.road treo tại ${e}`);
      ensure(nodeIds.has(edge.from) && nodeIds.has(edge.to), `edge.from/to treo tại ${e}`);
    }
    for (const node of assembled.graph.nodes) for (const entry of node.adj) ensure(entry[0] >= 0 && entry[0] < assembled.graph.edges.length, `node ${node.id} adj treo`);
    roundTrip = { buildings: decodedCount, roads: assembled.graph.roads.length, edges: assembled.graph.edges.length, nodes: assembled.graph.nodes.length };
  }

  console.log(JSON.stringify({
    out: relative(REPO, OUT),
    files: files.length + 1,
    totalBytes: manifest.totalBytes,
    counts: manifest.counts,
    formatDecision,
    textures: textureReport,
    roundTrip
  }, null, 2));
}

function validateAll({ D, G, newDataRoads, newGraphRoads, newEdges, flatNodes, flatNodeById, anchors, regularBuildings, keptBuildingIds, keptRoadIds, SFout, SRout, BCout, SMout, newBridges, water, green, buildingTileList }) {
  ensure(newDataRoads.length === newGraphRoads.length, 'độ dài D.roads và graph.roads khác nhau');
  for (let i = 0; i < newDataRoads.length; i++) {
    ensure(Number(newDataRoads[i].id) === Number(newGraphRoads[i].id), `lệch id đường ${i}`);
    for (const e of newGraphRoads[i].edges) ensure(e >= 0 && e < newEdges.length, `đường ${i} tham chiếu cạnh mất`);
  }
  for (let i = 0; i < newEdges.length; i++) {
    const e = newEdges[i];
    ensure(e.id === i, `edge.id lệch ${i}`);
    ensure(e.road >= 0 && e.road < newGraphRoads.length, `edge ${i} tham chiếu đường mất`);
    ensure(flatNodeById.has(e.from) && flatNodeById.has(e.to), `edge ${i} tham chiếu nút mất`);
  }
  for (const n of flatNodes) for (const entry of n.adj) ensure(entry[0] >= 0 && entry[0] < newEdges.length, `nút ${n.id} adj tham chiếu cạnh mất`);
  // Cầu: mọi chỉ số đường/cạnh xếp lại phải còn.
  for (const c of newBridges.clusters) for (const r of c.roads) ensure(r >= 0 && r < newGraphRoads.length, `bridge cluster đường mất`);
  for (const c of newBridges.signature) for (const r of c.roads) ensure(r >= 0 && r < newGraphRoads.length, `bridge signature đường mất`);
  for (const c of newBridges.conflicts) ensure(c.road >= 0 && c.road < newGraphRoads.length, `bridge conflict đường mất`);
  for (const c of newBridges.crossings) ensure(Number.isInteger(c.edge) && Number.isInteger(c.other), `bridge crossing cạnh mất`);
  if (newBridges.stacking) for (const key of ['raised', 'levelled']) for (const x of newBridges.stacking[key]) ensure(x.edge >= 0 && x.edge < newEdges.length, `bridge stacking cạnh mất`);
  if (newBridges.stacking) for (const x of newBridges.stacking.hiddenFootbridges) ensure(x.road >= 0 && x.road < newGraphRoads.length, `bridge hiddenFootbridge đường mất`);
  // Street furniture
  for (const c of SFout.crossings) { const road = newDataRoads[c.road]; ensure(road && Number(road.id) === Number(c.way), 'street crossing tham chiếu đường/way mất'); }
  for (const c of SFout.hiddenFootways) { const road = newDataRoads[c.road]; ensure(road && Number(road.id) === Number(c.way), 'hidden footway tham chiếu đường/way mất'); }
  // Signature registry
  for (const entry of SRout.entries) {
    for (const id of entry.ids || []) ensure(keptBuildingIds.has(Number(id)) || keptRoadIds.has(Number(id)), `signature ${entry.key} tham chiếu ID ${id} đã lọc mất`);
    for (const id of entry.offScene || []) ensure(keptRoadIds.has(Number(id)), `signature ${entry.key} offScene ${id} đã lọc mất`);
  }
  // Bridge corrections
  for (const b of BCout.buildings) ensure(keptBuildingIds.has(Number(b.id)), `bridge correction ${b.id} tham chiếu công trình mất`);
  for (const w of BCout.footbridges.ways) { const road = newDataRoads[w.road]; ensure(road && Number(road.id) === Number(w.way), `footbridge ${w.road} tham chiếu way mất`); }
  // Semantic
  for (const id of Object.keys(SMout.records)) ensure(keptBuildingIds.has(Number(id)), `semantic record ${id} tham chiếu công trình mất`);
  // Ô công trình phủ đủ
  const inTiles = buildingTileList.reduce((s, t) => s + t.buildings.length, 0);
  ensure(inTiles === regularBuildings.length, 'số công trình trong ô không khớp');
  ensure(anchors.length > 0, 'thiếu công trình neo để khóa khu');
  // Camera + node_map + signal plan
  const seedDir = join(REPO, 'shared/fixtures/legacy-seed');
  if (existsSync(join(seedDir, 'cameras.json')) && existsSync(join(seedDir, 'node_map.json'))) {
    const cameras = JSON.parse(readFileSync(join(seedDir, 'cameras.json'), 'utf8'));
    const nodeMap = JSON.parse(readFileSync(join(seedDir, 'node_map.json'), 'utf8'));
    const byNodeId = new Map(nodeMap.map(m => [m.node_id, m]));
    const graphNodeIds = new Set(flatNodes.map(n => n.id));
    for (const m of nodeMap) ensure(graphNodeIds.has(m.osm_id), `node_map ${m.node_id} osm_id ${m.osm_id} không có trong graph khu Bắc`);
    for (const cam of cameras) {
      const m = byNodeId.get(cam.node_id);
      ensure(m, `camera ${cam.camera_id} trỏ node_id ${cam.node_id} không có trong node_map`);
      ensure(graphNodeIds.has(m.osm_id), `camera ${cam.camera_id} gián tiếp trỏ nút đã lọc mất`);
    }
  } else {
    console.warn('build-bac-assets: không thấy seed cameras/node_map để kiểm tham chiếu camera');
  }
  ensure(Array.isArray(water) && Array.isArray(green), 'water/green không hợp lệ');
}

await main().catch(error => { console.error(error?.stack || String(error)); process.exitCode = 1; });
