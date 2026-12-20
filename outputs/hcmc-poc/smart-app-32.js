// Vỏ app=smart — chỉ tải khi có ?app=smart. Không sửa file 31A; mọi ghi đè nhãn làm tại đây.
// CHỮ KÝ CHUẨN: initSmartApp32({ scene, camera, renderer, traffic, status, root, mode }).
// Các task sau (T9/T10/T11/T14) KHÔNG đổi chữ ký — chỉ mở rộng qua app.registerSmartModule32(name, mod).
import { buildSignalPlan32 } from './signal-plan-32.js?v=32c';
import { createSignalController32 } from './traffic-controller-32.js?v=32c';
import { regionById } from './city-region-31.js?v=31a';
import { squareCenter32 } from './city-lock-32.js?v=32c';
// T9 — đèn 3D Hàng Xanh: tái xuất để webgpu-materials-24.js gọi qua `smartMod.installSignals32`.
export { createTrafficSignals32, installSignals32 } from './traffic-signals-32.js?v=32c';
// T10 — camera render-to-texture: tái xuất để webgpu-materials-24.js gọi `smartMod.installCameraCapture32`
// (đặt `window.__smartCapture`). Giữ chữ ký initSmartApp32 không đổi.
export { createCameraCapture32, installCameraCapture32, projectToCamera32, projectToPixel32 } from './camera-capture-32.js?v=32c';
// T11 — client trạm: TrafficTransport v2 (qua transport-bridge-32.js), gom lô ghi, lease, lệnh/ack, HUD A/B/KPI.
import { createPerception32 } from './violation-perception-32.js?v=32a';
import { ZONE_SPEC_32 } from './violation-zones-32.js?v=32a';
import { NODE_MAP_32, CAMERAS_32, DEFAULT_API_BASE } from './catalog-gen.js?v=1';
import { ALL_CODES_32, restrictedNodeIndices32 } from './violation-rules-32.js?v=32a';
import { startStationLoop32, createStationClient32, mountStationModeUi32, STATION_ID_32 } from './station-client-32.js?v=32a';
import {
  resolveStationConfig32, createStationTransport32, loadSharedTransport32, createOfflineRequestHandler32,
  STATION_OFFLINE_LABEL,
} from './transport-bridge-32.js?v=1';
import { installHud32 } from './kpi-panel-32.js?v=32a';
export { installHud32 } from './kpi-panel-32.js?v=32a';
// Cấu hình API một chỗ vẫn đọc từ catalog-gen.js (shared/catalog/endpoints.json).
export { DEFAULT_API_BASE };
export { mountTestLab32 } from './test-lab-32.js?v=32c';
export { mountSignalInspector32 } from './signal-inspector-panel-32.js?v=32c';
export { junctionRows32, previewSignals32 } from './signal-preview-32.js?v=32c';
// M4b1 — bản đồ nhiệt, dự báo kẹt, lệch tuyến và bảng VMS (heat-live-32.js, heat-scene-32.js).
import { createHeatLive32, createRouteBias32, chooseVmsBoards32, expandHeatHistory32, createVmsBus32 } from './heat-live-32.js?v=32a';
import { createHeatScene32, mountHeatPanel32 } from './heat-scene-32.js?v=32a';
// M5a — kịch bản (scenarios-32.js) và lệnh trạm (station-client-32.js: cmd.scenario, cmd.vms).
import { createScenarios32, mountScenarioPanel32, createBlockProps32 } from './scenarios-32.js?v=32a';
import { createEmergency32, createEmergencyVisual32 } from './emergency-32.js?v=32a';
import { createCommandRouter32 } from './station-client-32.js?v=32a';
export { createRouteBias32, createVmsBus32, vmsDisplay32 } from './heat-live-32.js?v=32a';
export { createScenarios32, findLaneBlock32, findFloodEdges32, SCENARIO_KEYS_32, SCENARIO_LABELS_32 } from './scenarios-32.js?v=32a';
export { createCommandRouter32 } from './station-client-32.js?v=32a';
// M4b2 — đồng hồ trong ngày + tua (clock-32.js) và tua trước trong Worker (forecast-client-32.js).
export { installClock32, clockAt32, lightOf32, demandOfHour32 } from './clock-32.js?v=32a';
export { installForecast32 } from './forecast-client-32.js?v=32a';
// M5a — nhu cầu khu Bắc: cùng tâm/bán kính/thiên hướng/trọng số làn như PEAK_HANG_XANH_DEMAND của kịch bản A1
// (scripts/a1-metric-32.mjs; test so khớp) NHƯNG poolScale 5 thay vì 10: đo ở 17:30 (300 s, cùng seed) lưu lượng TB 6 nút
// Hàng Xanh = 5,7 xe/phút (đèn cố định; A1 poolScale 10 cho 4,8), xe quanh HX ~440, xe trên cầu Sài Gòn ~370, pool nhẹ hơn.
// Pool dựng một lần; mật độ theo giờ (DEMAND_BY_HOUR_32) và kịch bản cao điểm chỉ đổi tỉ lệ xe hiện.
export const NORTH_DEMAND_32 = Object.freeze({ center: Object.freeze([-130, -2540]), radius_m: 1500, turnBias: 15, spawnBias: 200, poolScale: 5 });
// M5a — cầu Sài Gòn (~1 km) vắt ranh: cho phép xe trên nhịp cầu (biên nới 1200 m, chỉ cạnh tên "Cầu Sài Gòn").
// Mọi đường khác giữ biên 0 (M2a: 0 xe ngoài khu Bắc).
export const NORTH_BRIDGE_OPTS_32 = Object.freeze({ bridgeMargin: 1200, bridgeNames: Object.freeze(['Cầu Sài Gòn']) });
export const NORTH_BRIDGE_NAME_32 = 'Cầu Sài Gòn';
// M5a — khóa khu Bắc cho xe: mọi lần đặt khu của sim đều đưa về đúng khu Bắc (biên 0 + ngoại lệ cầu Sài Gòn).
// Lý do: mô-đun mật độ đặt khu cho xe lúc nạp (previewRegion cho từng khu, rồi khôi phục) bằng regionTrafficPayload
// (biên 250, không ngoại lệ cầu) — sau đó cầu Sài Gòn mất hết xe và khu có thể đổi sang khu bị khóa. Trả về hàm gỡ khóa.
// M2-DECLUTTER: bridgeOpts mặc định giữ ngoại lệ cầu Sài Gòn (đa giác khu Bắc); cảnh ô chữ nhật truyền {} để xe không ra ngoài ô.
export function lockNorthRegion32(traffic, polygon, bridgeOpts = NORTH_BRIDGE_OPTS_32) {
  if (!traffic || typeof traffic.setRegion !== 'function' || !Array.isArray(polygon)) return null;
  const orig = traffic.setRegion;
  const payload = () => ({ id: 'bac', polygon: polygon.map(p => [p[0], p[1]]), margin: 0, ...bridgeOpts });
  traffic.setRegion = () => orig(payload());
  const out = traffic.setRegion();
  return { out, restore() { traffic.setRegion = orig; } };
}
export function isNorthBridgeException32(net, e) {
  if (!net || !net.bridgeEdge || !net.bridgeEdge[e]) return false;
  const road = net.E && net.E[e] ? net.G.roads[net.E[e].road] : null;
  return !!road && road.name === NORTH_BRIDGE_NAME_32;
}
export const HEAT_TICK_MS_32 = 250;   // ms thực: nhịp gọi engine (việc nặng chỉ chạy theo giây sim)

export const SMART_APP_32_VERSION = 'smart-app-32a';
export const SMART_BREAKER_S = 180;   // M2a: ngắt chu kỳ đèn/thải xe 180 s trong app smart
export const BANNED_STRINGS = ['giả lập', 'mô phỏng', 'minh họa', 'illustrative', 'simulated', 'demo', 'fake'];
// Giữ DOM cổ điển để các listener dùng chung còn hoạt động; chỉ ẩn khỏi app smart.
export const HIDDEN_PANELS_32 = ['#story', '#controls', '#floodLab'];
export const SMART_LABELS_32 = [
  { selector: '#regionTitle', from: 'Khu mô phỏng', to: 'Khu vực' },
  { selector: '#runFloodScenario span', from: 'Chạy mô phỏng 1D/2D', to: 'Chạy tính toán 1D/2D' },
  { selector: '#floodState span', from: 'Không nạp được registry · mô phỏng đã khóa', to: 'Không nạp được registry · chế độ đã khóa' }
];

const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function sanitizeStatusText32(text) {
  let out = String(text ?? '');
  for (const bad of BANNED_STRINGS) out = out.replace(new RegExp(escapeRe(bad), 'gi'), '');
  return out.replace(/\s{2,}/g, ' ').replace(/\s+([,.:;])/g, '$1').trim();
}

export function applySmartLabels32(root) {
  let n = 0;
  for (const item of SMART_LABELS_32) {
    const el = root.querySelector(item.selector);
    if (el && el.textContent === item.from) { el.textContent = item.to; n++; }
    else if (el && BANNED_STRINGS.some(b => el.textContent.toLowerCase().includes(b.toLowerCase()))) {
      el.textContent = sanitizeStatusText32(el.textContent); n++;
    }
  }
  return n;
}

// flood-ui-25.js ghi đè `#floodState` bằng innerHTML mỗi lần đổi kịch bản → áp lại nhãn sau khi nó ghi.
export function observeSmartLabels32(root) {
  const target = root.querySelector ? root.querySelector('#floodState') : null;
  if (!target || typeof MutationObserver === 'undefined') return null;
  const obs = new MutationObserver(() => applySmartLabels32(root));
  obs.observe(target, { childList: true, subtree: true, characterData: true });
  return obs;
}

export function lockRegions32(root) {
  for (const btn of root.querySelectorAll('[data-region]')) {
    const id = btn.dataset.region;
    if (id === 'bac') { btn.disabled = false; btn.setAttribute('aria-checked', 'true'); continue; }
    btn.disabled = true;
    btn.setAttribute('aria-disabled', 'true');
    btn.title = 'Khu vực này tạm khóa';
  }
  for (const sel of HIDDEN_PANELS_32) {
    const el = root.querySelector(sel);
    if (el) el.hidden = true;
  }
}

// Quét DOM app=smart: chỉ sửa node/attribute THẬT SỰ chứa chuỗi cấm (các chú thích do module 31A sinh,
// ví dụ ghi chú cầu của city-bridges-31.js) — không đụng chuỗi nào khác. Không sửa file 31A.
const hasBanned32 = s => BANNED_STRINGS.some(b => String(s).toLowerCase().includes(b.toLowerCase()));
export function sanitizeSmartDom32(root) {
  const walk = node => {
    if (node.nodeType === 3) {
      if (hasBanned32(node.nodeValue)) node.nodeValue = sanitizeStatusText32(node.nodeValue);
      return;
    }
    if (node.nodeType !== 1) return;
    for (const a of ['aria-label', 'title', 'placeholder', 'alt']) {
      const v = node.getAttribute && node.getAttribute(a);
      if (v && hasBanned32(v)) node.setAttribute(a, sanitizeStatusText32(v));
    }
    for (const child of Array.from(node.childNodes)) walk(child);
  };
  const start = root.documentElement || root.body || root;
  if (start) walk(start);
  return true;
}

// M5b-1 — hành vi xe phạm lỗi của app smart (truyền vào createTraffic31 → sim): nút cấm rẽ trái theo dữ liệu, và các nút
// đỗ sai = nút có camera (lỗi nằm trong khung ghi hình). Chỉ số nút theo graph.nodes; không có nút thì mảng rỗng.
export function smartBehavior32({ graph, nodeMap, cameras = null }) {
  // M5b-1b: vùng cấm đỗ/điểm đo tốc độ/tuyến ngược chiều dựng từ camera registry (violation-zones-32.js), không từ nút.
  return { restrictedNodes: restrictedNodeIndices32(graph, nodeMap), cameras, zoneSpec: ZONE_SPEC_32 };
}

export async function prepareSmart32({ graph }) {
  const nodeMap = NODE_MAP_32;
  const cameras = CAMERAS_32;
  return { signalPlan: buildSignalPlan32({ graph, nodeMap }), nodeMap, cameras };
}

// T9b — Panel "Tham quan" của app smart: 5 góc nhìn khu Bắc. Toạ độ suy từ node_map / signature registry / road graph,
// không đoán tay. Trả về toạ độ mảng [x,y,z] để webgpu-materials-24.js tự bọc THREE.Vector3 (file này chạy được Node).
export const NORTH_TOUR_32 = [
  { key: 'hx', label: 'Ngã tư Hàng Xanh' },
  { key: 'l81', label: 'Landmark 81' },
  { key: 'csg', label: 'Cầu Sài Gòn' },
  { key: 'ctn', label: 'Cầu Thị Nghè' },
  { key: 'bac', label: 'Toàn khu Bắc' }
];
// M2-DECLUTTER: góc "Toàn khu Bắc" nhìn trọn ô chữ nhật (4720 × 2300 m) trên màn 16:9; tâm = tâm ô.
// Tâm lệch +300 m về phía đông (ô lệch trái, nhường bảng phải) và 250 m về phía bắc (ô thấp xuống, nhường khối điều hướng trái trên).
export const NORTH_BAC_VIEW_32 = Object.freeze({ target: Object.freeze([squareCenter32()[0] + 300, 0, squareCenter32()[1] - 250]), distance: 4700, az: 0, polar: 0.34 });
export const NORTH_CONE_KEY_32 = 'hx';   // góc cận cảnh: bật "Vùng quan sát camera" mặc định

const centerOf32 = values => {
  const list = (values || []).filter(Number.isFinite);
  return list.length ? list.reduce((a, b) => a + b, 0) / list.length : null;
};
const placeAnchor32 = (registry, key) => {
  const entries = registry && Array.isArray(registry.entries) ? registry.entries : [];
  const entry = entries.find(e => e && e.key === key);
  return entry && Array.isArray(entry.anchor) ? [entry.anchor[0], 0, entry.anchor[1]] : null;
};
function roadCenter32(graph, pred) {
  if (!graph || !Array.isArray(graph.roads) || !Array.isArray(graph.nodes)) return null;
  const byId = new Map(graph.nodes.map(n => [n.id, n]));
  let x = 0, z = 0, n = 0;
  for (const road of graph.roads) {
    if (!pred(road)) continue;
    for (const id of road.nodes || []) { const nd = byId.get(id); if (nd) { x += nd.x; z += nd.z; n++; } }
  }
  return n ? [x / n, 0, z / n] : null;
}

export function buildNorthViews32({ graph = null, nodeMap = [], registry = null } = {}) {
  // Góc cận cảnh Hàng Xanh lấy tâm các nút HX, không tính nút khu Bắc khác trong NODE_MAP_32.
  const hxNodes = (nodeMap || []).filter(m => m && /^HX-/.test(String(m.node_id || '')));
  const centerNodes = hxNodes.length ? hxNodes : (nodeMap || []);
  const hx = [centerOf32(centerNodes.map(m => m.x)) ?? -130, 0, centerOf32(centerNodes.map(m => m.z)) ?? -2450];
  const l81 = placeAnchor32(registry, 'place-landmark-81') || [1137.3, 0, -1758.13];
  const sgIds = new Set(((registry && registry.entries) || [])
    .filter(e => e && e.kind === 'bridge' && /^Cầu Sài Gòn/.test(e.label || ''))
    .flatMap(e => e.ids || []).map(Number));
  const csg = (sgIds.size ? roadCenter32(graph, r => sgIds.has(Number(r.id))) : null)
    || roadCenter32(graph, r => /Cầu Sài Gòn/.test(r.name || '')) || [1713, 0, -2201];
  const ctn = roadCenter32(graph, r => /Cầu Thị Nghè/.test(r.name || '')) || [-800, 0, -350];
  const region = regionById('bac');
  // M2-DECLUTTER: "Toàn khu Bắc" nhìn trọn ô chữ nhật (NORTH_SQUARE_32): tâm ô, hướng nhìn căn trục.
  const [sqx, sqz] = squareCenter32();
  const bacView = NORTH_BAC_VIEW_32 || (region && region.view) || { target: [sqx, 0, sqz], distance: 5000, az: 0, polar: .5 };
  const views = {
    hx: { target: hx, distance: 120, az: 0.6, polar: 1.1, label: 'Ngã tư Hàng Xanh · cận cảnh' },
    l81: { target: l81, distance: 420, az: 0.6, polar: 1.02, label: 'LANDMARK 81' },
    csg: { target: csg, distance: 340, az: 0.95, polar: 1.05, label: 'CẦU SÀI GÒN' },
    ctn: { target: ctn, distance: 300, az: 0.7, polar: 1.05, label: 'CẦU THỊ NGHÈ' },
    bac: { target: [...bacView.target], distance: bacView.distance, az: bacView.az, polar: bacView.polar, label: 'KHU · PHÍA BẮC · THỊ NGHÈ · BÌNH THẠNH' }
  };
  return { views, tour: NORTH_TOUR_32 };
}

// Vùng quan sát là công cụ kiểm tra: chỉ bật khi người dùng chọn checkbox.
export function installNorthTour32(app, { views = {}, onSelect = null } = {}) {
  const root = app.root || document;
  const doc = root.documentElement ? root : document;
  const nav = root.querySelector('#cityNav');
  if (nav) { const h = nav.querySelector('.nav-head h2'); if (h) h.textContent = 'Khu Bắc'; }
  const box = nav && nav.querySelector('.nav-views');
  const buttons = [];
  if (box) {
    box.setAttribute('aria-label', 'Chọn góc nhìn khu Bắc');
    box.textContent = '';
    for (const item of NORTH_TOUR_32) {
      if (!views[item.key]) continue;
      const button = doc.createElement('button');
      button.type = 'button';
      button.dataset.view = item.key;
      button.textContent = item.label;
      buttons.push(button);
      box.append(button);
    }
  }
  const signals = app.modules && app.modules.signals;
  let toggle = null;
  const setCone = on => { if (signals && typeof signals.setConeVisible === 'function') signals.setConeVisible(!!on); };
  const pick = key => {
    if (onSelect) onSelect(key);
  };
  setCone(false);
  for (const button of buttons) button.onclick = () => pick(button.dataset.view);
  const body = nav && nav.querySelector('.nav-body');
  if (body) {
    const label = doc.createElement('label');
    label.className = 'nav-cone';
    const input = doc.createElement('input');
    input.type = 'checkbox';
    input.id = 'coneToggle';
    label.append(input, doc.createTextNode(' Vùng quan sát camera'));
    body.append(label);
    toggle = input;
    input.addEventListener('change', () => setCone(input.checked));
  }
  return { buttons, setCone, pick, get toggle() { return toggle; }, toggleEl: toggle };
}

export function initSmartApp32({ scene, camera, renderer, traffic, status, root = document, mode = 'smart' }) {
  applySmartLabels32(root);
  lockRegions32(root);
  observeSmartLabels32(root);
  sanitizeSmartDom32(root);
  const controller = createSignalController32({ net: traffic.net, sim: traffic.sim, mode });
  traffic.sim.attachController(controller);
  const modules = {};
  const app = {
    controller, traffic, scene, camera, renderer, status, root, modules,
    vms: createVmsBus32(),   // M5a: nội dung bảng VMS (cán bộ từ trạm / kịch bản ngập / cảnh báo kẹt)
    registerSmartModule32(name, mod) { modules[name] = mod; return mod; },
    dispose() { for (const m of Object.values(modules)) if (m && typeof m.dispose === 'function') m.dispose(); }
  };
  return app;
}

// M2-STATION — nối trạm qua TrafficTransport v2: perception → gom lô vi phạm gửi POST /api/station/events,
// metrics/số liệu đoạn ghi thẳng RTDB live/segments (mỗi 5 s, không gọi Function); lease quyết định tab ghi
// hay chỉ đọc ("Đang xem"); lệnh commands → áp dụng → ack; không có emulator/API thì dùng transport memory
// với nhãn "Ngoại tuyến". Gọi SAU installCameraCapture32 (cần app.modules.capture). Không đổi chữ ký initSmartApp32.
export function installStation32(app, {
  cameras = CAMERAS_32, nodeMap = NODE_MAP_32,
  search = (typeof location !== 'undefined' ? location.search : ''),
  storage = (typeof sessionStorage !== 'undefined' ? sessionStorage : null),
  root = (typeof document !== 'undefined' ? document : null),
  config = null, credentials = undefined, fetchImpl = undefined, probe = true,
  requestPath = undefined, onReady = null,
} = {}) {
  const capture = app.modules && app.modules.capture;
  if (!capture) throw new Error('installStation32 cần camera capture (gọi installCameraCapture32 trước)');
  const cfgBase = config || resolveStationConfig32({ search, storage });
  const cfg = credentials ? { ...cfgBase, credentials } : cfgBase;
  // Ngữ cảnh lệnh đọc muộn để installScenarios32/installHeat32 gắn sau vẫn áp dụng được lệnh.
  const ctx = {
    get controller() { return app.controller || null; },
    get scenarios() { return (app.modules && app.modules.scenarios && app.modules.scenarios.scenarios) || null; },
    get vms() { return app.vms || null; },
    get emergency() { return (app.modules && app.modules.emergency) || null; },
    tSim: () => (app.traffic && app.traffic.sim && app.traffic.sim.counters ? app.traffic.sim.counters.t : 0),
  };
  const station = createStationClient32({
    transport: null, mode: 'booting', stationId: STATION_ID_32, ctx,
    requestPath: requestPath || undefined,
    log: msg => { try { console.warn(msg); } catch (e) { /* bỏ qua */ } },
  });
  // M5b-1: mọi mã vi phạm; mã hành vi chỉ ghi khi sim bật behavior (sim.behaviorOn).
  const perception = createPerception32({ net: app.traffic.net, sim: app.traffic.sim, controller: app.controller, nodeMap, cameras,
    zones: app.traffic.zones || null, ghosts: app.traffic.ghosts || null,
    codes: ALL_CODES_32, restrictedNodes: restrictedNodeIndices32(app.traffic.net.G, nodeMap) });
  const hud = installHud32(app, { transport: station });
  const ui = mountStationModeUi32(station, { root, host: '#smartHud32' });
  // streamAll: gửi khung luân phiên MỌI camera (1 khung / 5 s / camera) qua hàng đợi chụp chung;
  // camera đang mở xem 2 fps, camera khác không chụp mỗi giây.
  const loop = startStationLoop32(app, { perception, capture, transport: station, cameras, streamAll: true });
  const ready = (async () => {
    try {
      const conn = await createStationTransport32({
        config: cfg, fetchImpl, storage,
        eventTarget: (typeof window !== 'undefined' ? window : null),
        onLeaseLost: ev => station.handleLeaseLost(ev), probe,
      });
      station.attachTransport(conn.transport, {
        mode: conn.mode,
        label: conn.mode === 'offline' ? STATION_OFFLINE_LABEL : null,
        reason: conn.reason,
        dispose: conn.dispose,
      });
    } catch (error) {
      try { console.warn(`station32: ${error && error.message}`); } catch (e) { /* bỏ qua */ }
      try {
        const shared = await loadSharedTransport32();
        const memory = shared.createMemoryTransport({
          eventTarget: (typeof window !== 'undefined' ? window : null),
          requestHandler: createOfflineRequestHandler32(),
        });
        station.attachTransport(memory, { mode: 'offline', label: STATION_OFFLINE_LABEL, reason: 'error', dispose: () => memory.dispose() });
      } catch (e2) {
        try { console.warn(`station32 ngoại tuyến: ${e2 && e2.message}`); } catch (e3) { /* bỏ qua */ }
      }
    }
    station.start();
    if (typeof onReady === 'function') { try { onReady(station); } catch (e) { /* bỏ qua */ } }
    return station;
  })();
  const baseStop = station.stop;
  station.dispose = async () => { try { ui.dispose(); } catch (e) { /* bỏ qua */ } loop.stop(); await baseStop(); };
  app.registerSmartModule32('perception', perception);
  app.registerSmartModule32('transport', station);
  app.registerSmartModule32('station-loop', loop);
  return { transport: station, station, perception, loop, hud, ui, ready };
}

// M4b1 — nối lớp nhiệt/dự báo/VMS vào app smart. Cần installStation32 trước (để gửi /station/heat qua transport).
// routing = createRouteBias32() đã truyền cho createTraffic31 (routeBias), để cảnh báo đổi hướng xe thật.
export function installHeat32(app, { THREE, routing = null, nodeMap = [], root = (typeof document !== 'undefined' ? document : null),
  historyUrl = 'data/heat-history-32.json?v=32a' } = {}) {
  if (!THREE) throw new TypeError('installHeat32 cần THREE');
  const traffic = app.traffic, net = traffic.net, sim = traffic.sim;
  const transport = app.modules && app.modules.transport;
  // M4b2: giờ của lịch sử theo đồng hồ trong ngày (nếu đã cài đồng hồ), không thì theo giây sim.
  const live = createHeatLive32({
    net, sim, routing,
    clockOf: () => (app.modules && app.modules.clock ? app.modules.clock.heatTime() : sim.counters.t),
    onPayload: payload => { if (transport && typeof transport.sendHeat === 'function') transport.sendHeat(payload); }
  });
  // Lịch sử offline (scripts/build-heat-history-32.mjs) làm nền cho dự báo thống kê ngay từ đầu. Lỗi tải → chỉ cảnh báo.
  if (typeof fetch === 'function' && historyUrl) {
    fetch(historyUrl).then(r => (r.ok ? r.json() : null)).then(j => {
      const hist = j ? expandHeatHistory32(j, net.NE) : null;
      if (hist) live.loadHistory(hist);
      else console.warn('heat-history-32: không nạp được lịch sử (sai số cạnh hoặc định dạng)');
    }).catch(e => console.warn('heat-history-32:', e && e.message));
  }
  const boards = chooseVmsBoards32({ net, nodeMap, max: 4 });
  const scene = createHeatScene32({ THREE, scene: app.scene, traffic, net, sim, boards, vmsBus: app.vms || null });
  const host = root && (root.querySelector ? root.querySelector('#smartHud32') : null);
  const panel = host ? mountHeatPanel32(host, { onToggle: on => { scene.setHeatVisible(on); } }) : null;
  let shown = '';
  // M2-LOOP: heat chạy trên scheduler khung chung ở tầng hz:4 (250 ms); scheduler tự giãn nhịp khi tab ẩn.
  const heatTick = () => {
    live.tick();
    scene.update(sim.counters.t, live);
    if (panel) {
      const alerts = live.alerts();
      const key = alerts.map(a => `${a.edge}:${a.horizonMin}`).join(',');
      if (key !== shown) { shown = key; panel.setAlerts(alerts); }
    }
  };
  const scheduler = globalThis.__smtfFrameScheduler32;
  const stopHeat = scheduler && typeof scheduler.add === 'function' ? scheduler.add('hz:4', heatTick) : null;
  const mod = {
    live, scene, boards, panel,
    dispose() { if (typeof stopHeat === 'function') stopHeat(); scene.dispose(); if (panel) panel.dispose(); }
  };
  return app.registerSmartModule32('heat', mod);
}

// M5a — kịch bản (scenarios-32.js): panel "Kịch bản" trong #smartHud32, lệnh trạm (cmd.scenario, cmd.vms) và trường
// vms/scenario/flow_per_min_per_node của /station/metrics (qua app.metricsExtra32). Gọi SAU installHeat32 và installClock32.
export function installScenarios32(app, { THREE = null, nodeMap = [], routing = null, root = (typeof document !== 'undefined' ? document : null), log = (m => console.info(m)) } = {}) {
  const traffic = app.traffic, net = traffic.net;
  const heat = app.modules && app.modules.heat ? app.modules.heat : null;
  const clock = app.modules && app.modules.clock ? app.modules.clock : null;
  const transport = app.modules && app.modules.transport ? app.modules.transport : null;
  const vms = app.vms;
  const boards = heat && heat.boards ? heat.boards : chooseVmsBoards32({ net, nodeMap, max: 4 });
  const props = THREE && app.scene ? createBlockProps32({ THREE, scene: app.scene, traffic, net }) : null;
  const emergency = createEmergency32({ sim: traffic.sim, net, controller: app.controller, nodeMap,
    visual: THREE && app.scene ? createEmergencyVisual32({ THREE, scene: app.scene, traffic }) : null });
  app.registerSmartModule32('emergency', emergency);
  const scn = createScenarios32({ traffic, clock, routing, vms, nodeMap, boards, props, emergency, log });
  const host = root && root.querySelector ? root.querySelector('#smartHud32') : null;
  const panel = host ? mountScenarioPanel32(host, {
    onFocus: () => app.focusTraffic32?.(emergency.currentSlot()),
    onPick: (k, p) => { try { scn.start(k, p); } catch (e) { panel.setActive('none', `Không chạy được: ${e.message}`); } },
    onStop: () => { scn.stop(); }
  }) : null;
  const describe32 = st => {
    if (!st.active) return st.lastError || undefined;
    if (st.key === 'priority-run') {
      const e = emergency.status();
      return `${e.label} · ${e.vehicle_id || ''} · ${e.distance_m || 0} m · qua ${e.passed || 0} nút · ${e.yielded || 0} xe nhường${e.blocked ? ' · chờ ghi đè của cán bộ' : e.node_id ? ` · ưu tiên ${e.node_id}` : ''}`;
    }
    if (st.key === 'lane-block' && st.remainingS !== null) return `Đang chạy: ${st.label} · còn ${Math.ceil(st.remainingS / 60)} phút sim`;
    return `Đang chạy: ${st.label} · ${Math.floor(st.simElapsedS / 60)} phút sim`;
  };
  // PERF-2: khi tab ẩn chậm nhịp kịch bản (1 s → 5 s) để bớt CPU; khi hiện lại quay về nhịp cũ.
  const scnInterval = () => (tabHidden32.hidden ? SMART_SLOW_TICK_MS_32 * 5 : 1000);
  let timer = 0;
  const scnTick = () => {
    scn.tick();
    if (panel) { const st = scn.status(); panel.setActive(st.key, describe32(st)); }
    timer = typeof setTimeout === 'function' ? setTimeout(scnTick, scnInterval()) : 0;
  };
  if (typeof setTimeout === 'function') timer = setTimeout(scnTick, 1000);
  // M2-STATION: transport v2 tự định tuyến lệnh (kể cả cmd.scenario/cmd.vms) rồi ack; chỉ bản cũ cần listener này.
  const off = transport && typeof transport.onCommand === 'function' && !transport.handlesCommands32
    ? transport.onCommand(createCommandRouter32({ scenarios: scn, vms, log })) : null;
  app.metricsExtra32 = () => ({
    vms: vms.snapshot(boards, heat && heat.live ? heat.live.alerts() : []),
    scenario: scn.metricsStatus(),
    flow_per_min_per_node: app.controller ? app.controller.metrics(traffic.sim.counters.t).flow_per_node_min : 0
  });
  const mod = {
    scenarios: scn, panel, props, boards,
    dispose() { if (timer) clearTimeout(timer); if (off) off(); scn.dispose(); if (props) props.remove(); if (panel) panel.dispose(); }
  };
  return app.registerSmartModule32('scenarios', mod);
}

// ---- PERF-2: trần FPS, chạy sim khi tab ẩn, công tắc tiết kiệm tài nguyên ----
// Các hàm thuần ở đây để test Node gọi trực tiếp; vòng vẽ (webgpu-materials-24.js) gọi qua smartMod.
// CHỈ chạy khi có app=smart (vòng vẽ bọc trong isSmart32); không đổi hành vi 31A cổ điển.

export const SMART_FPS_HIGH_DEFAULT_32 = Infinity; // High mặc định không trần (vẽ mỗi rAF)
export const SMART_FPS_LITE_32 = 30;      // trần FPS của preset Lite
export const SMART_FPS_IDLE_32 = 15;      // trần FPS khi không thao tác 60 s hoặc bật tiết kiệm
export const SMART_FPS_PARAM_CHOICES_32 = Object.freeze([60, 120]); // trần High tuỳ chọn qua ?fps=
export const SMART_FPS_DEFAULT_32 = SMART_FPS_LITE_32; // giữ tên cũ: trần mặc định của Lite
export const SMART_IDLE_MS_32 = 60000;    // không thao tác chuột/phím 60 s → hạ FPS
export const SMART_DT_CLAMP_32 = 0.25;    // giữ kẹp dt của city-traffic-31.js
export const SMART_HIDDEN_STEP_MS_32 = 1000; // nhịp chạy sim khi tab ẩn
export const SMART_SLOW_TICK_MS_32 = 1000;  // nhịp chậm (đồng hồ/heat) khi tab ẩn
export const SMART_SAVE_KEY_32 = 'citylab.32i.resourceSaver';
export const SMART_SAVE_LABEL_32 = 'Tiết kiệm tài nguyên';

// Đọc ?fps= cho High: chỉ nhận 60 hoặc 120; giá trị khác bị bỏ qua (về mặc định không trần).
export function parseSmartFpsParam32(value) {
  if (value === null || value === undefined || value === '') return null;
  const fps = Number(value);
  return SMART_FPS_PARAM_CHOICES_32.includes(fps) ? fps : null;
}

// Trần FPS theo preset: High mặc định không trần (hoặc ?fps=60|120), Lite 30,
// bật tiết kiệm hoặc không thao tác ≥ 60 s → 15. Trả về {fps, waitMs}; fps = Infinity khi không trần.
export function smartFpsCap32({ preset = 'high', fpsParam = null, savePower = false, idleMs = 0 } = {}) {
  let fps;
  if (savePower || idleMs >= SMART_IDLE_MS_32) fps = SMART_FPS_IDLE_32;
  else if (preset === 'lite') fps = SMART_FPS_LITE_32;
  else fps = parseSmartFpsParam32(fpsParam) ?? SMART_FPS_HIGH_DEFAULT_32;
  return { fps, waitMs: Number.isFinite(fps) ? 1000 / fps : 0 };
}

// dt khung: tính dt THỰC từ lần vẽ trước, kẹp 0,25 s (giữ kẹp của city-traffic-31.js) để sim không chậm
// khi FPS thấp. lastTime = null (khung đầu) → dt = 0. now < lastTime → dt = 0.
export function smartFrameDt32(now, lastTime, clamp = SMART_DT_CLAMP_32) {
  const raw = lastTime == null ? 0 : (now - lastTime) / 1000;
  const dt = Math.min(clamp, Math.max(0, raw));
  return { dt, lastTime: now };
}

// Số bước sim (STEP = 0,1 s) tương ứng một khoảng thời gian thực khi tab ẩn, theo tốc độ chạy.
export function smartHiddenSteps32(realSeconds, timeScale = 1, step = 0.1) {
  return Math.max(0, Math.round((Math.max(0, realSeconds) * timeScale) / step));
}

// Số lát thời gian thực cần chia khi chạy sim không vẽ. city-traffic-31.js kẹp dt 0,25 s và tối đa
// MAX_STEPS_PER_FRAME = 5 bước (0,5 s sim) mỗi lần update → mỗi lát phải ≤ 0,25 s thực và ≤ 0,5 s sim.
const SIM_STEP_S = 0.1, SIM_MAX_STEPS = 5;
export function smartHiddenSlices32(realSeconds, timeScale = 1, maxRealSlice = SMART_DT_CLAMP_32) {
  const span = Math.max(0, Number(realSeconds) || 0);
  if (span <= 0) return 0;
  const perSliceSim = SIM_STEP_S * SIM_MAX_STEPS;               // 0,5 s sim tối đa mỗi lần update
  const budgetReal = perSliceSim / Math.max(1, timeScale);     // s thực tối đa để không vượt 0,5 s sim
  const slice = Math.min(maxRealSlice, Math.max(0.01, budgetReal));
  return Math.max(1, Math.ceil(span / slice));
}

// Tab ẩn: rAF đã dừng nên phải chạy sim bằng setInterval 1 s, mỗi lần chạy số bước theo đồng hồ.
// KHÔNG vẽ (traffic.update(..., drawFrame = false)). Khi hiện lại quay về vòng vẽ.
export function installHiddenTab32(app, { traffic = null, doc = (typeof document !== 'undefined' ? document : null),
  intervalMs = SMART_HIDDEN_STEP_MS_32 } = {}) {
  const target = traffic || (app && app.traffic) || null;
  if (!target || typeof target.update !== 'function') return { dispose() {}, isHidden() { return tabHidden32.hidden; } };
  let timer = 0, lastTick = 0;
  const advance = () => {
    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const elapsed = lastTick ? (now - lastTick) / 1000 : intervalMs / 1000;
    lastTick = now;
    const timeScale = typeof target.getTimeScale === 'function' ? target.getTimeScale() : 1;
    const slices = smartHiddenSlices32(elapsed, timeScale);
    const dtReal = elapsed / slices;
    let t = now - elapsed * 1000;
    for (let i = 0; i < slices; i++) { t += dtReal * 1000; target.update(t, 2000, false); }
  };
  const onVisibility = () => {
    const hidden = !!(doc && doc.hidden);
    tabHidden32.hidden = hidden;
    if (hidden) { lastTick = 0; if (!timer && typeof setInterval === 'function') timer = setInterval(advance, intervalMs); }
    else { if (timer) { clearInterval(timer); timer = 0; } lastTick = 0; }
  };
  if (doc && typeof doc.addEventListener === 'function') doc.addEventListener('visibilitychange', onVisibility);
  if (doc && doc.hidden) onVisibility();
  return {
    isHidden() { return tabHidden32.hidden; },
    dispose() { if (timer) { clearInterval(timer); timer = 0; } if (doc && typeof doc.removeEventListener === 'function') doc.removeEventListener('visibilitychange', onVisibility); tabHidden32.hidden = false; }
  };
}

// Trạng thái tab ẩn dùng chung: clock-32.js khai báo (file lá), smart-app-32.js tái xuất để vòng vẽ truy cập qua smartMod.
export { tabHidden32 } from './clock-32.js?v=32a';
import { tabHidden32 } from './clock-32.js?v=32a';

// Công tắc "Tiết kiệm tài nguyên" trong #smartHud32: bật thì trần FPS 15, mode lite, pixelRatio ≤ 1.
// Lưu localStorage, bọc try/catch. Trả về {dispose}. Gọi SAU khi #smartHud32 đã tạo (installStation32).
export function installResourceSaver32(app, { root = (typeof document !== 'undefined' ? document : null),
  storage = (typeof localStorage !== 'undefined' ? localStorage : null),
  onApply = null, log = (m => console.info(m)) } = {}) {
  const host = root && root.querySelector ? root.querySelector('#smartPerformanceBody32') || root.querySelector('#smartHud32') : null;
  if (!host) return { dispose() {}, enabled() { return false; } };
  const saved = () => { try { return storage && storage.getItem(SMART_SAVE_KEY_32) === 'true'; } catch { return false; } };
  const persist = on => { try { if (storage) storage.setItem(SMART_SAVE_KEY_32, on ? 'true' : 'false'); } catch { /* bỏ qua */ } };
  let on = saved();
  const section = root.createElement ? root.createElement('section') : null;
  if (!section) return { dispose() {}, enabled() { return false; } };
  section.className = 'save-sec32';
  section.setAttribute('aria-label', 'Tiết kiệm tài nguyên');
  const label = root.createElement('label');
  label.className = 'hud-switch';
  const input = root.createElement('input');
  input.type = 'checkbox';
  input.id = 'saveToggle32';
  input.setAttribute('aria-label', SMART_SAVE_LABEL_32);
  input.checked = on;
  label.append(input, root.createTextNode(' ' + SMART_SAVE_LABEL_32));
  section.append(label);
  host.append(section);
  const apply = next => {
    on = !!next;
    input.checked = on;
    persist(on);
    if (typeof onApply === 'function') { try { onApply(on); } catch (e) { log('tiết kiệm: ' + (e && e.message)); } }
    log(on ? 'Đã bật tiết kiệm tài nguyên (FPS 15, chế độ Lite, độ phân giải thấp)' : 'Đã tắt tiết kiệm tài nguyên');
  };
  const onChange = () => apply(input.checked);
  input.addEventListener('change', onChange);
  apply(on);
  return { enabled: () => on, set: apply, dispose() { input.removeEventListener('change', onChange); if (section && section.remove) section.remove(); } };
}

import { createResourceWatch32, resourceSample32, resourceOver32, RESOURCE_LIMITS_32, RESOURCE_WINDOW_MS_32 } from './resource-monitor-32.js?v=32a';
export { createResourceWatch32, resourceSample32, resourceOver32, resourceUnder32, RESOURCE_LIMITS_32 } from './resource-monitor-32.js?v=32a';

// Giám sát tài nguyên: mỗi 1 s đo CPU (tổng thời lượng long-task trong cửa sổ 2 s), GPU proxy
// (thời gian khung so ngân sách của FPS trần), RAM (performance.memory). Vượt ngưỡng liên tục 3 s →
// TỰ bật "Tiết kiệm tài nguyên"; về dưới ngưỡng − 5 điểm liên tục 5 s → tự tắt (chỉ tắt nếu chính
// monitor bật, không cưỡng công tắc thủ công). High không tự bật trong 15 s đầu sau renderer-ready;
// người dùng chọn High thủ công thì không tự hạ, chỉ hiện gợi ý.
// CHỈ chạy khi app=smart (webgpu-materials-24.js gọi trong nhánh isSmart32).
export function installResourceMonitor32(app, { root = (typeof document !== 'undefined' ? document : null),
  saver = null, capFpsOf = () => 30, storage = (typeof localStorage !== 'undefined' ? localStorage : null),
  intervalMs = 1000, windowMs = RESOURCE_WINDOW_MS_32, warmupMs = 15000,
  presetOf = () => 'high', manualHigh = false,
  eventTarget = (typeof window !== 'undefined' ? window : null),
  now = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now()),
  log = (m => console.info(m)) } = {}) {
  let readyAt = null;
  const onReady = () => { readyAt = now(); };
  if (eventTarget && typeof eventTarget.addEventListener === 'function') {
    try { eventTarget.addEventListener('citylab:renderer-ready', onReady, { once: true }); } catch { try { eventTarget.addEventListener('citylab:renderer-ready', onReady); } catch { /* bỏ qua */ } }
  }
  const currentPreset = () => { try { return presetOf() || 'high'; } catch { return 'high'; } };
  // Chưa có renderer-ready: đang nạp/biên dịch pipeline (mọi preset) → chưa giám sát tự bật.
  // Sau renderer-ready: High chờ thêm 15 s (biên dịch pipeline) rồi mới xét; Lite xét ngay.
  const isWarmup = () => {
    if (readyAt === null) return true;
    if (currentPreset() !== 'high') return false;
    return (now() - readyAt) < warmupMs;
  };
  let autoSet = false, saveActivations = 0, suggestCount = 0;
  let hint = null;
  const watch = createResourceWatch32({
    autoPersist: storage,
    isWarmup,
    canAutoSave: () => !manualHigh,
    onSuggest: () => { suggestCount++; if (hint) hint.hidden = false; },
    onSave: () => {
      const alreadyOn = !!(saver && typeof saver.enabled === 'function' && saver.enabled());
      if (alreadyOn) { autoSet = false; return; }
      autoSet = true; saveActivations++;
      if (saver && typeof saver.set === 'function') saver.set(true);
    },
    onNormal: () => { if (autoSet) { autoSet = false; if (saver && typeof saver.set === 'function' && saver.enabled()) saver.set(false); } }
  });
  let longTasks = [], frames = 0, frameMs = 0, lastFrame = null;
  const host = root && root.querySelector ? root.querySelector('#smartHud32') : null;
  const banner = host && root.createElement ? root.createElement('p') : null;
  if (banner) {
    banner.className = 'save-note';
    banner.setAttribute('role', 'status');
    banner.textContent = 'Tài nguyên máy đang cao, đã tự bật tiết kiệm tài nguyên (FPS 15, chế độ Lite).';
    banner.style.cssText = 'margin:.4em 0;padding:.4em .6em;border-radius:6px;background:#5a4a12;color:#ffe9a8;font:12px system-ui;';
    banner.hidden = true;
    host.append(banner);
  }
  if (host && root.createElement) {
    hint = root.createElement('p');
    hint.className = 'save-hint';
    hint.setAttribute('role', 'status');
    hint.textContent = 'Tài nguyên máy đang cao — bạn đang chọn High thủ công. Cân nhắc bật Tiết kiệm tài nguyên.';
    hint.style.cssText = 'margin:.4em 0;padding:.4em .6em;border-radius:6px;background:#1f3a4a;color:#cfe9f7;font:12px system-ui;';
    hint.hidden = true;
    host.append(hint);
  }
  // Long-task: > 50 ms — đo TỔNG thời lượng trong cửa sổ 2 s (không phải đếm × 20).
  let observer = null;
  if (typeof PerformanceObserver === 'function') {
    try {
      observer = new PerformanceObserver(list => {
        for (const entry of list.getEntries()) {
          const duration = Number(entry.duration);
          if (!Number.isFinite(duration) || duration <= 0) continue;
          const start = Number(entry.startTime);
          longTasks.push({ start: Number.isFinite(start) ? start : now(), duration });
        }
      });
      observer.observe({ entryTypes: ['longtask'] });
    } catch { observer = null; }
  }
  const longTaskMsInWindow = t => {
    const cutoff = t - windowMs;
    let sum = 0;
    const kept = [];
    for (const item of longTasks) {
      const end = item.start + item.duration;
      if (end <= cutoff) continue;
      kept.push(item);
      const overlap = Math.min(end, t) - Math.max(item.start, cutoff);
      if (overlap > 0) sum += overlap;
    }
    longTasks = kept;
    return sum;
  };
  // Thời gian khung trung bình (đại lượng thay cho GPU vì JS không đọc được mức dùng GPU).
  // M2-LOOP: đo trên scheduler khung chung (tầng every-frame), không mở rAF riêng.
  const onFrame = frameNow => {
    if (lastFrame !== null) { frames++; frameMs += Math.max(0, frameNow - lastFrame); }
    lastFrame = frameNow;
  };
  const scheduler = globalThis.__smtfFrameScheduler32;
  let stopFrame = scheduler && typeof scheduler.add === 'function' ? scheduler.add('every-frame', onFrame) : null;
  const timer = typeof setInterval === 'function' ? setInterval(() => {
    const t = now();
    let capFps = 30;
    try { capFps = capFpsOf(); } catch { capFps = 30; }
    const sample = resourceSample32({
      heapUsed: typeof performance !== 'undefined' && performance.memory ? performance.memory.usedJSHeapSize : 0,
      heapLimit: typeof performance !== 'undefined' && performance.memory ? performance.memory.jsHeapSizeLimit : 0,
      longTaskMs: longTaskMsInWindow(t),
      windowMs,
      frameMs: frames > 0 ? frameMs / frames : 0,
      capFps
    });
    frames = 0; frameMs = 0;
    const mode = watch.tick(sample, intervalMs);
    if (banner) banner.hidden = mode !== 'save';
    if (hint && (mode === 'save' || !resourceOver32(sample, RESOURCE_LIMITS_32))) hint.hidden = true;
    return mode;
  }, intervalMs) : 0;
  return {
    watch, mode: () => watch.mode(), limits: RESOURCE_LIMITS_32,
    isWarmup,
    stats: () => ({ saveActivations, suggestCount, autoSet, warmup: isWarmup(), manualHigh: !!manualHigh, readyAt }),
    dispose() {
      if (timer) clearInterval(timer);
      if (typeof stopFrame === 'function') stopFrame();
      if (observer) observer.disconnect();
      if (banner && banner.remove) banner.remove();
      if (hint && hint.remove) hint.remove();
      if (eventTarget && typeof eventTarget.removeEventListener === 'function') { try { eventTarget.removeEventListener('citylab:renderer-ready', onReady); } catch { /* bỏ qua */ } }
    }
  };
}
// Trả về {dispose}. onApply được bọc try/catch ở installResourceSaver32 nên không cần bắt thêm.
export function applyResourceSaver32({ renderer = null, modeController = null, setSave = null, innerWidth: iw = 0, innerHeight: ih = 0 } = {}) {
  const out = { on: true, mode: null };
  try { if (typeof setSave === 'function') setSave(true); } catch { /* bỏ qua */ }
  try { if (renderer && typeof renderer.setPixelRatio === 'function') { renderer.setPixelRatio(1); if (iw && ih && typeof renderer.setSize === 'function') renderer.setSize(iw, ih, false); } } catch { /* bỏ qua */ }
  if (modeController && typeof modeController.choose === 'function') {
    try { if (modeController.choose('lite')) out.mode = 'lite'; } catch { /* bỏ qua */ }
  }
  return out;
}

export function clearResourceSaver32({ renderer = null, modeController = null, setSave = null, pixelRatio = 1, innerWidth: iw = 0, innerHeight: ih = 0 } = {}) {
  try { if (typeof setSave === 'function') setSave(false); } catch { /* bỏ qua */ }
  try { if (renderer && typeof renderer.setPixelRatio === 'function') { renderer.setPixelRatio(pixelRatio); if (iw && ih && typeof renderer.setSize === 'function') renderer.setSize(iw, ih, false); } } catch { /* bỏ qua */ }
  return { on: false };
}

