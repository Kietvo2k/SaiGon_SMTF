// M2-ASSETS — Bộ nạp bất đồng bộ dữ liệu khu Bắc cho chế độ ?app=smart.
// Đọc manifest data/bac/manifest.json, tải theo thứ tự ô gần camera trước, giải mã bằng Worker khi
// gói > 1 MB, báo tiến độ lên màn hình nạp, đặt các biến toàn cục mà webgpu-materials-24.js đọc
// (CITY_DATA, ROAD_GRAPH_31, STREET_FURNITURE_31, SIGNATURE_REGISTRY_31, BRIDGE_CORRECTIONS_31,
// SEMANTIC_MATERIALS_08, BA_SON_BRIDGE, BACH_DANG_FOOTBRIDGE, WEBGPU_CORRECTIONS_24).
// Chế độ cổ điển (không app=smart) không gọi tệp này và giữ nguyên đường nạp <script> cũ.

export const BAC_ASSETS_VERSION_32 = 'bac-assets-32a';
export const BAC_WORKER_THRESHOLD_BYTES_32 = 1_000_000;
export const BAC_NEAR_TILE_RADIUS_M_32 = 1600;

const decoder32 = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8') : null;

// Hàm thuần, tự đứng vững để có thể chuyển nguyên văn vào Worker qua Blob.
export function decodeBacTile32(info, buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (info.format === 'json') {
    const text = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8').decode(bytes) : Buffer.from(bytes).toString('utf8');
    return JSON.parse(text);
  }
  if (info.format === 'binary' && (info.kind === 'buildings' || info.kind === 'building-tile')) {
    if (bytes.length < 8 || bytes[0] !== 0x42 || bytes[1] !== 0x41 || bytes[2] !== 0x43 || bytes[3] !== 0x42) throw new Error('BACB magic không hợp lệ');
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const headerLen = view.getUint32(4, true);
    const headerText = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8').decode(bytes.subarray(8, 8 + headerLen)) : Buffer.from(bytes.subarray(8, 8 + headerLen)).toString('utf8');
    const header = JSON.parse(headerText);
    if (header.kind !== 'buildings' || header.v !== 1) throw new Error('Header nhị phân không hợp lệ');
    const floatCount = header.coordFloats + header.centerFloats;
    const copy = bytes.slice(8 + headerLen, 8 + headerLen + floatCount * 4);
    const floats = new Float32Array(copy.buffer, copy.byteOffset, floatCount);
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
  throw new Error(`Định dạng không hỗ trợ: ${info.kind}/${info.format}`);
}

// Ghép các ô đồ thị đã giải mã thành ROAD_GRAPH_31 + CITY_DATA.roads.
// Thứ tự ghép cố định theo tileIndex để kết quả không phụ thuộc thứ tự tải.
export function assembleBacGraph32({ meta, tiles }) {
  const ordered = [...tiles].sort((a, b) => (a.tileIndex ?? 0) - (b.tileIndex ?? 0));
  const roads = [], edges = [], roadsD = [];
  const nodesById = new Map();
  let roadBase = 0, edgeBase = 0;
  for (const tile of ordered) {
    for (const road of tile.roads) {
      roads.push({ ...road, index: roads.length, edges: road.edges.map(local => edgeBase + local) });
    }
    for (const edge of tile.edges) {
      edges.push({ ...edge, id: edges.length, road: roadBase + edge.road });
    }
    for (const node of tile.nodes) {
      let target = nodesById.get(node.id);
      if (!target) {
        target = { id: node.id, x: node.x, z: node.z, y: node.y, kind: node.kind, degree: 0, adj: [] };
        nodesById.set(node.id, target);
      }
      for (const entry of node.adj) target.adj.push([edgeBase + entry[0], ...entry.slice(1)]);
    }
    for (const road of tile.dRoads || []) roadsD.push(road);
    roadBase += tile.roads.length;
    edgeBase += tile.edges.length;
  }
  const nodes = [...nodesById.values()].sort((a, b) => a.id - b.id);
  for (const node of nodes) node.degree = node.adj.length;
  const graph = {
    version: meta.version, batch: meta.batch, seed: meta.seed, attribution: meta.attribution, source: meta.source,
    frame: meta.frame, schema: meta.schema, stats: meta.stats, roads, nodes, edges, bridges: meta.bridges
  };
  return { graph, roads: roadsD };
}

function setLoaderUI(progress, text) {
  if (typeof document === 'undefined') return;
  const bar = document.getElementById('loaderProgress');
  const label = document.getElementById('loaderText');
  if (bar) bar.style.width = `${Math.max(3, Math.min(100, progress))}%`;
  if (label && text) label.textContent = text;
}

function makeWorkerClient32() {
  if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) return null;
  let worker = null, url = null, nextId = 1;
  const pending = new Map();
  const source = `const decodeBacTile32 = ${decodeBacTile32.toString()};
self.onmessage = event => {
  const { id, info, buffer } = event.data;
  try { self.postMessage({ id, ok: true, data: decodeBacTile32(info, new Uint8Array(buffer)) }); }
  catch (error) { self.postMessage({ id, ok: false, error: String(error && error.message || error) }); }
};`;
  function ensure() {
    if (worker) return;
    url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    worker = new Worker(url);
    worker.onmessage = event => {
      const { id, ok, data, error } = event.data || {};
      const entry = pending.get(id);
      if (!entry) return;
      pending.delete(id);
      if (ok) entry.resolve(data); else entry.reject(new Error(error || 'Worker giải mã lỗi'));
    };
    worker.onerror = event => {
      for (const entry of pending.values()) entry.reject(new Error(event.message || 'Worker lỗi'));
      pending.clear();
    };
  }
  return {
    available: () => true,
    parse(info, buffer) {
      ensure();
      const id = nextId++;
      return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); worker.postMessage({ id, info, buffer }, [buffer]); });
    },
    terminate() {
      if (worker) worker.terminate();
      if (url) URL.revokeObjectURL(url);
      worker = null; url = null; pending.clear();
    }
  };
}

export async function startBacAssets32({
  baseUrl = new URL('./data/bac/', import.meta.url).href,
  fetchImpl = typeof fetch === 'function' ? fetch.bind(globalThis) : null,
  camera = null,
  onProgress = null,
  workerThreshold = BAC_WORKER_THRESHOLD_BYTES_32,
  nearRadiusM = BAC_NEAR_TILE_RADIUS_M_32
} = {}) {
  if (!fetchImpl) throw new Error('asset-loader-32: thiếu fetch');
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const stats = {
    version: BAC_ASSETS_VERSION_32,
    startedAt: typeof performance !== 'undefined' ? performance.now() : Date.now(),
    baseAt: null, readyAt: null,
    bytes: 0, files: 0, workerParses: 0, mainParses: 0,
    baseBuildingTiles: [], detailBuildingTiles: [], baseBuildings: 0, totalBuildings: 0,
    errors: []
  };
  const now = () => typeof performance !== 'undefined' ? performance.now() : Date.now();
  const worker = makeWorkerClient32();
  const progress = (value, text) => { setLoaderUI(value, text); if (onProgress) onProgress({ value, text }); };
  let manifest;
  let totalFiles = 0;
  let bytesLoaded = 0;

  const fetchBuffer = async rel => {
    const response = await fetchImpl(new URL(rel, base).href);
    if (!response.ok) throw new Error(`Không tải được ${rel}: HTTP ${response.status}`);
    const buffer = await response.arrayBuffer();
    bytesLoaded += buffer.byteLength; stats.bytes += buffer.byteLength; stats.files++;
    return buffer;
  };
  const parseAsync = async (info, buffer) => {
    const big = buffer.byteLength > workerThreshold;
    if (big && worker) {
      try { stats.workerParses++; return await worker.parse(info, buffer.slice(0)); }
      catch (error) { stats.errors.push(`worker:${String(error?.message || error)}`); return decodeBacTile32(info, new Uint8Array(buffer)); }
    }
    stats.mainParses++;
    return decodeBacTile32(info, new Uint8Array(buffer));
  };
  const fetchJson = async rel => decodeBacTile32({ kind: 'json', format: 'json' }, new Uint8Array(await fetchBuffer(rel)));

  progress(2, 'Đang đọc manifest dữ liệu khu Bắc…');
  manifest = await fetchJson('manifest.json');
  if (manifest.version !== BAC_ASSETS_VERSION_32) throw new Error(`manifest khu Bắc phiên bản lạ: ${manifest.version}`);
  for (const file of manifest.files || []) totalFiles++;
  const loadedBytes = (done, phaseText, basePct, span) => {
    const ratio = totalFiles ? Math.min(1, done / totalFiles) : 1;
    progress(basePct + span * ratio, phaseText);
  };

  const cameraXZ = camera && Number.isFinite(camera.x) && Number.isFinite(camera.z)
    ? [camera.x, camera.z]
    : [manifest.bbox[0] / 2 + manifest.bbox[2] / 2, manifest.bbox[1] / 2 + manifest.bbox[3] / 2];
  const distOf = tile => {
    const [cx, cz] = tile.center || [0, 0];
    return Math.hypot(cx - cameraXZ[0], cz - cameraXZ[1]);
  };
  const buildingsByDistance = [...(manifest.layers.buildings || [])].sort((a, b) => distOf(a) - distOf(b) || a.tileIndex - b.tileIndex);
  const nearTiles = buildingsByDistance.filter(tile => distOf(tile) <= nearRadiusM);
  const baseTileSet = new Set((nearTiles.length ? nearTiles : buildingsByDistance.slice(0, 2)).map(t => t.file));
  const baseBuildingFiles = buildingsByDistance.filter(t => baseTileSet.has(t.file)).map(t => t.file);
  const detailBuildingFiles = buildingsByDistance.filter(t => !baseTileSet.has(t.file)).map(t => t.file);
  stats.baseBuildingTiles = baseBuildingFiles;
  stats.detailBuildingTiles = detailBuildingFiles;

  // --- Lớp nền: meta cảnh + meta đồ thị + anchors + cầu nhỏ + ô đồ thị ---
  progress(4, 'Đang tải lớp nền khu Bắc…');
  const [
    sceneMetaRaw, graphMeta, anchorsRaw, baSon, bachDang, webgpuCorrections
  ] = await Promise.all([
    fetchJson(manifest.layers.sceneMeta),
    fetchJson(manifest.layers.graphMeta),
    fetchJson(manifest.layers.anchors),
    fetchJson(manifest.layers.baSonBridge),
    fetchJson(manifest.layers.bachDangFootbridge),
    fetchJson(manifest.layers.webgpuCorrections)
  ]);
  const graphTileSpecs = manifest.layers.graphTiles || [];
  const graphTilesDecoded = new Array(graphTileSpecs.length);
  {
    let doneTiles = 0;
    const concurrency = 4;
    let cursor = 0;
    const run = async () => {
      while (cursor < graphTileSpecs.length) {
        const index = cursor++;
        const spec = graphTileSpecs[index];
        const parsed = await parseAsync({ kind: 'graph-tile', format: spec.format || 'json' }, await fetchBuffer(spec.file));
        graphTilesDecoded[index] = parsed;
        doneTiles++;
        loadedBytes(doneTiles * 2, `Đang tải đường khu Bắc ${doneTiles}/${graphTileSpecs.length}…`, 5, 20);
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, graphTileSpecs.length) }, run));
  }
  const assembled = assembleBacGraph32({ meta: graphMeta, tiles: graphTilesDecoded });

  // --- Lớp cơ bản: công trình gần camera trước ---
  const baseBuildings = [...(anchorsRaw.buildings || [])];
  {
    let done = 0;
    const concurrency = 2;
    let cursor = 0;
    const decoded = [];
    const run = async () => {
      while (cursor < baseBuildingFiles.length) {
        const index = cursor++;
        const spec = manifest.layers.buildings.find(item => item.file === baseBuildingFiles[index]);
        const parsed = await parseAsync({ kind: 'buildings', format: spec.format }, await fetchBuffer(spec.file));
        decoded[index] = parsed.buildings;
        done++;
        loadedBytes(graphTileSpecs.length * 2 + done, `Đang tải nhà gần camera ${done}/${baseBuildingFiles.length} ô…`, 25, 20);
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, baseBuildingFiles.length)) }, run));
    for (const list of decoded) if (list) for (const b of list) baseBuildings.push(b);
  }
  const cityData = {
    meta: sceneMetaRaw.meta,
    buildings: baseBuildings.slice(),
    roads: assembled.roads,
    water: sceneMetaRaw.water || [],
    green: sceneMetaRaw.green || []
  };
  const semanticPlaceholder = { records: {}, directTaggedBuildings: 0, directCoveragePercent: 0 };
  if (typeof globalThis !== 'undefined') {
    globalThis.CITY_DATA = cityData;
    globalThis.ROAD_GRAPH_31 = assembled.graph;
    globalThis.WEBGPU_CORRECTIONS_24 = webgpuCorrections;
    globalThis.BA_SON_BRIDGE = baSon;
    globalThis.BACH_DANG_FOOTBRIDGE = bachDang;
    globalThis.SEMANTIC_MATERIALS_08 = semanticPlaceholder;
    globalThis.__bacAssets32 = stats;
    globalThis.webgpuBacAssets32 = stats;
  }
  stats.baseBuildings = cityData.buildings.length;
  stats.baseAt = now() - stats.startedAt;
  progress(48, `Đã có đường và ${cityData.buildings.length} nhà gần · đang nạp lớp chi tiết…`);
  const baseDone = Promise.resolve();

  // --- Lớp chi tiết: ô nhà còn lại + street furniture + signature + bridge corrections + semantic ---
  let resolveReady, rejectReady;
  const readyPromise = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
  const details = (async () => {
    const resultsByFile = new Map();
    let doneDetails = 0;
    const detailFiles = [
      ...detailBuildingFiles,
      manifest.layers.streetFurniture,
      manifest.layers.signatureRegistry,
      manifest.layers.bridgeCorrections,
      manifest.layers.semanticMaterials
    ];
    const totalDetails = detailFiles.length;
    const concurrency = 3;
    let cursor = 0;
    const runDetail = async () => {
      while (cursor < totalDetails) {
        const index = cursor++;
        const entry = detailFiles[index];
        if (detailBuildingFiles.includes(entry)) {
          const spec = manifest.layers.buildings.find(item => item.file === entry);
          const parsed = await parseAsync({ kind: 'buildings', format: spec.format }, await fetchBuffer(spec.file));
          const buildings = parsed.buildings || [];
          resultsByFile.set(entry, buildings);
          doneDetails++;
          loadedBytes(graphTileSpecs.length * 2 + baseBuildingFiles.length + doneDetails, `Đang tải nhà còn lại ${doneDetails}/${detailBuildingFiles.length} ô…`, 48, 46);
        } else if (entry === manifest.layers.streetFurniture) {
          const value = await fetchJson(entry);
          if (globalThis) globalThis.STREET_FURNITURE_31 = value;
          doneDetails++;
          loadedBytes(graphTileSpecs.length * 2 + baseBuildingFiles.length + doneDetails, 'Đang nạp chi tiết đường phố…', 48, 46);
        } else if (entry === manifest.layers.signatureRegistry) {
          const value = await fetchJson(entry);
          if (globalThis) globalThis.SIGNATURE_REGISTRY_31 = value;
          doneDetails++;
          loadedBytes(graphTileSpecs.length * 2 + baseBuildingFiles.length + doneDetails, 'Đang nạp danh mục nhận diện…', 48, 46);
        } else if (entry === manifest.layers.bridgeCorrections) {
          const value = await fetchJson(entry);
          if (globalThis) globalThis.BRIDGE_CORRECTIONS_31 = value;
          doneDetails++;
          loadedBytes(graphTileSpecs.length * 2 + baseBuildingFiles.length + doneDetails, 'Đang nạp hiệu chỉnh cầu…', 48, 46);
        } else if (entry === manifest.layers.semanticMaterials) {
          const value = await fetchJson(entry);
          Object.assign(semanticPlaceholder, value);
          doneDetails++;
          loadedBytes(graphTileSpecs.length * 2 + baseBuildingFiles.length + doneDetails, 'Đang nạp vật liệu công trình…', 48, 46);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, totalDetails) }, runDetail));
    // Gộp công trình còn thiếu theo thứ tự tileIndex cho kết quả xác định.
    const detailSpecs = (manifest.layers.buildings || []).filter(spec => detailBuildingFiles.includes(spec.file)).sort((a, b) => a.tileIndex - b.tileIndex);
    for (const spec of detailSpecs) {
      for (const b of resultsByFile.get(spec.file) || []) cityData.buildings.push(b);
    }
    stats.totalBuildings = cityData.buildings.length;
    stats.readyAt = now() - stats.startedAt;
    progress(100, 'Sẵn sàng');
    resolveReady();
  })().catch(error => {
    stats.errors.push(String(error?.stack || error));
    rejectReady(error);
  });

  return {
    manifest,
    stats,
    whenBase: baseDone,
    whenReady: readyPromise,
    dispose() { worker?.terminate(); }
  };
}

// Tiện dụng: chờ cả lớp nền lẫn lớp chi tiết (dùng cho kiểm thử Node).
export async function loadBacAssets32(options = {}) {
  const controller = await startBacAssets32(options);
  await controller.whenReady;
  return controller;
}
