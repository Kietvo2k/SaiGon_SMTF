// Render-to-texture camera theo registry cameras.json: khung stream + ảnh bằng chứng.
// Thuần toán ở đầu file chạy được trong Node; phần render chỉ chạy trong trình duyệt (THREE truyền vào).
export const CAPTURE_32_VERSION = 'capture-32a';
export const EVIDENCE_W = 1280;
export const EVIDENCE_H = 720;
export const ORIENTATION_BAND = 0.15;   // dải hàng trên/dưới (15 %) để QA kiểm hướng khung: trời phải ở trên
export const PLATE_CROP_W = 320;
export const PLATE_CROP_H = 120;
export const VEHICLE_Y_32 = 1.8;        // m: tâm xe = mặt đường (y = 1,0 của cảnh, groundY) + 0,8 m (điểm chiếu cắt ô biển số)
const FACE_MIN_DOT_32 = 0;              // mặt đèn chỉ được giữ khi nhìn về phía camera (dot > 0)

export function projectToCamera32(x, z, cam) {
  const dx = x - cam.x, dz = z - cam.z;
  const distance = Math.hypot(dx, dz);
  const toPoint = Math.atan2(dz, dx);
  const yaw = cam.yaw_deg * Math.PI / 180;
  let d = toPoint - yaw;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return { distance_m: distance, angle_rad: d };
}

// Chiếu xe (x, z) xuống pixel khung (dùng cho `plate_crop` theo xe) bằng đúng phép chiếu phối cảnh
// của camera chụp: vị trí và pitch/yaw từ cam, FOV là góc ĐỨNG (như PerspectiveCamera của three.js),
// tỉ lệ khung w/h. Tâm xe ở VEHICLE_Y_32. Trả về { px, py, distance_m }; py đo từ đỉnh khung xuống.
export function projectXyz32(x, y, z, cam, w, h) {
  const yaw = cam.yaw_deg * Math.PI / 180, pitch = (cam.pitch_deg || 0) * Math.PI / 180;
  const f = [Math.cos(pitch) * Math.cos(yaw), Math.sin(pitch), Math.cos(pitch) * Math.sin(yaw)];   // hướng nhìn
  const r = [-Math.sin(yaw), 0, Math.cos(yaw)];                                                    // sang phải
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];     // hướng lên = r × f
  const d = [x - cam.x, y - cam.height_m, z - cam.z];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const xc = dot(d, r), yc = dot(d, u), zc = dot(d, f);
  const th = Math.tan((cam.fov_deg * Math.PI / 180) / 2), tw = th * (w / h);
  const nx = xc / (zc * tw), ny = yc / (zc * th);   // -1..1 trong khung khi |nx|,|ny| ≤ 1 và zc > 0
  return { px: (nx * 0.5 + 0.5) * w, py: (0.5 - ny * 0.5) * h, zc };
}
// M5b-1: khung bao quanh xe (px) theo hướng đi (hx, hz), kích thước (len, wid, h) và đáy đường Y0 (groundY của cảnh).
// Trả về null khi cả hộp nằm sau camera; hộp được cắt theo khung hình.
export const GROUND_Y_32 = 1.0;
export function vehicleBoxPx32(vehicle, cam, w, h) {
  const len = vehicle.len ?? 4.5, wid = vehicle.wid ?? 1.8, H = vehicle.h ?? 1.5;
  const L = Math.hypot(vehicle.hx ?? 0, vehicle.hz ?? 1) || 1, hx = (vehicle.hx ?? 0) / L, hz = (vehicle.hz ?? 1) / L;
  const lx = -hz, lz = hx;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, n = 0;
  for (const a of [-len / 2, len / 2]) for (const b of [-wid / 2, wid / 2]) for (const y of [GROUND_Y_32, GROUND_Y_32 + H]) {
    const p = projectXyz32(vehicle.x + hx * a + lx * b, y, vehicle.z + hz * a + lz * b, cam, w, h);
    if (p.zc <= 0) continue;
    n++; x0 = Math.min(x0, p.px); x1 = Math.max(x1, p.px); y0 = Math.min(y0, p.py); y1 = Math.max(y1, p.py);
  }
  if (!n) return null;
  const cl = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const bx = cl(x0, 0, w), by = cl(y0, 0, h), bw = cl(x1, 0, w) - bx, bh = cl(y1, 0, h) - by;
  return { x: Math.round(bx), y: Math.round(by), w: Math.round(bw), h: Math.round(bh) };
}

export function projectToPixel32(x, z, cam, w, h) {
  const { distance_m } = projectToCamera32(x, z, cam);
  const p = projectXyz32(x, VEHICLE_Y_32, z, cam, w, h);
  return { px: p.px, py: p.py, distance_m };
}

// M5b-1b — cận cảnh đầu người lái (bằng chứng NO-HELMET): đầu nằm 0,26 m phía sau tâm xe (local x = −0,26, xem city-traffic-31.js),
// cao 1,44 m trên mặt đường. Camera cận cảnh đặt cách đầu CLOSE_DIST_32 m, hướng về phía camera chụp, nhìn vào đầu.
// Cạnh ảnh đọc pixel phải chia hết 64 (WebGPU: hàng 256 byte): 384 px; 360 px làm lệch hàng (vằn ngang).
export const CLOSE_PX_32 = 384, CLOSE_FOV_32 = 32, CLOSE_DIST_32 = 3.2, HEAD_BACK_M_32 = -0.26, HEAD_H_M_32 = 1.44, BODY_H_M_32 = 0.9;
export function headWorldOf32(vehicle) {
  const hx = vehicle.hx ?? 0, hz = vehicle.hz ?? 1, L = Math.hypot(hx, hz) || 1;
  return { x: vehicle.x + (hx / L) * HEAD_BACK_M_32, y: GROUND_Y_32 + HEAD_H_M_32, z: vehicle.z + (hz / L) * HEAD_BACK_M_32 };
}
// Tâm thân xe (cho bằng chứng WRONG-WAY): giữa xe, cao 0,9 m trên mặt đường.
export function bodyWorldOf32(vehicle) {
  return { x: vehicle.x, y: GROUND_Y_32 + BODY_H_M_32, z: vehicle.z };
}
export function closeCamPoseOf32(head, cam) {
  let dx = cam.x - head.x, dz = cam.z - head.z;
  const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
  const pos = [head.x + dx * CLOSE_DIST_32, head.y + 0.5, head.z + dz * CLOSE_DIST_32];
  return { pos, target: [head.x, head.y, head.z] };
}

// Hàng đầu của buffer đọc từ render target: WebGPU trả hàng TRÊN-XUỐNG (không lật);
// WebGL readPixels trả hàng DƯỚI-LÊN (phải lật để trời ở trên). Chọn theo backend THỰC TẾ của renderer:
// WebGPURenderer vẫn có readRenderTargetPixelsAsync khi chạy backend WebGL2, nên không suy từ hàm.
export function readbackFlip32(renderer) {
  const backend = renderer && renderer.backend;
  if (backend && backend.isWebGPUBackend === true) return false;
  if (backend && backend.isWebGLBackend === true) return true;
  return !renderer || typeof renderer.readRenderTargetPixelsAsync !== 'function';
}

// Khung bằng chứng chỉ giữ MỘT đầu đèn: đầu đèn của nút camera giám sát có mặt nhìn về camera nhất.
// Các hướng có pha khác nhau; chọn mặt nhìn về camera để khung bằng chứng không lẫn pha hướng khác.
// cam: { node_id, x, z }; heads: [{ node_id, x, z, yaw }] với yaw = rotation.y của Group đầu đèn.
// Trả về chỉ số đầu đèn được giữ, hoặc -1 nếu không mặt nào nhìn về camera.
export function pickCaptureHeads32(cam, heads) {
  let best = -1, bestDot = -Infinity;
  heads.forEach((h, i) => {
    if (h.node_id !== cam.node_id) return;
    const tx = cam.x - h.x, tz = cam.z - h.z, len = Math.hypot(tx, tz) || 1;
    const dot = (Math.sin(h.yaw) * tx + Math.cos(h.yaw) * tz) / len;   // pháp tuyến mặt = (sin yaw, cos yaw)
    if (dot > bestDot) { best = i; bestDot = dot; }
  });
  return best >= 0 && bestDot > FACE_MIN_DOT_32 ? best : -1;
}

// Đo độ sáng + độ xanh trung bình theo băng hàng (độ rộng 15% trên / dưới) để QA assert hướng khung.
// 'sky' = trời (sáng + thiên xanh); 'road' = mặt đường (tối, ít xanh).
export function rowBandStats32(buf, w, h, band = ORIENTATION_BAND) {
  const rows = Math.max(1, Math.round(h * band));
  const stats = (from, to) => {
    let lum = 0, blue = 0, n = 0;
    for (let y = from; y < to; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const r = buf[i], g = buf[i + 1], b = buf[i + 2];
        lum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
        blue += b - 0.5 * (r + g);
        n++;
      }
    }
    return n ? { lum: +(lum / n).toFixed(2), blue: +(blue / n).toFixed(2) } : { lum: 0, blue: 0 };
  };
  return { top: stats(0, rows), bottom: stats(h - rows, h), rows };
}

// true khi khung có dấu hiệu: băng trên sáng + thiên xanh hơn băng dưới.
export function skyAboveRoad32(stats) {
  return stats.top.lum > stats.bottom.lum + 2 && stats.top.blue > stats.bottom.blue;
}

// M5b-1 — chú thích ảnh bằng chứng (chỉ trình duyệt): khung xe, nhãn lỗi, thời gian, mã camera; ảnh cắt có biển vẽ lại từ OCR.
const FONT_32 = '"Segoe UI", Arial, "Helvetica Neue", sans-serif';
const AMBER_32 = '#ffb000', RED_32 = '#e5484d';
function chip32(g, text, x, y, { bg = 'rgba(12,16,22,0.82)', fg = '#ffffff', size = 20, align = 'left' } = {}) {
  g.font = 'bold ' + size + 'px ' + FONT_32;
  const tw = g.measureText(text).width, padX = 10, hh = size + 12;
  const left = align === 'right' ? x - tw - padX * 2 : x;
  g.fillStyle = bg; g.fillRect(left, y, tw + padX * 2, hh);
  g.fillStyle = fg; g.textBaseline = 'middle'; g.fillText(text, left + padX, y + hh / 2);
  return { w: tw + padX * 2, h: hh };
}
// Ảnh toàn cảnh có chú thích: khung xe + nhãn lỗi trên khung, góc trên (lỗi, camera), góc dưới (giờ, đèn, tốc độ).
function annotateFrame32(srcCanvas, w, h, meta, box, inset = null) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.drawImage(srcCanvas, 0, 0, w, h);
  if (box && box.w > 0 && box.h > 0) {
    g.lineWidth = 4; g.strokeStyle = AMBER_32; g.strokeRect(box.x, box.y, box.w, box.h);
    const plate = meta.plate ? String(meta.plate) : '';
    chip32(g, (meta.code || '') + (plate ? ' · ' + plate : ''), box.x, Math.max(0, box.y - 34), { bg: AMBER_32, fg: '#111111' });
    if (meta.code === 'NO-HELMET') {   // khoanh vùng đầu người lái (xe máy)
      const cx = box.x + box.w * 0.5, cy = box.y + box.h * 0.16, rr = Math.max(10, box.w * 0.14);
      g.beginPath(); g.ellipse(cx, cy, rr, rr * 1.1, 0, 0, Math.PI * 2); g.lineWidth = 3; g.strokeStyle = RED_32; g.stroke();
      chip32(g, 'KHÔNG MŨ', box.x + box.w + 8, cy - 14, { bg: RED_32 });
    }
    if (meta.code === 'OVERLOAD') chip32(g, 'CHỞ ' + (meta.persons || 3) + ' NGƯỜI', box.x + box.w + 8, box.y + 4, { bg: RED_32 });
    if (meta.code === 'PHONE') chip32(g, 'DÙNG ĐIỆN THOẠI', box.x + box.w + 8, box.y + 4, { bg: RED_32 });
    if (meta.code === 'NO-SEATBELT') chip32(g, 'KHÔNG THẮT DÂY', box.x + box.w + 8, box.y + 4, { bg: RED_32 });
    if (meta.code === 'WRONG-WAY') chip32(g, 'NGƯỢC CHIỀU', box.x + box.w + 8, box.y + 4, { bg: RED_32 });
  }
  if (inset) {   // cận cảnh đầu người lái (không mũ), góc phải phía trên, dưới nhãn camera
    const S = Math.round(Math.min(w, h) * 0.42), ix = w - S - 16, iy = 100;
    g.drawImage(inset, ix, iy, S, S);
    g.lineWidth = 4; g.strokeStyle = RED_32; g.strokeRect(ix, iy, S, S);
    chip32(g, inset.label || 'CẬN CẢNH', ix, iy - 36, { bg: RED_32 });
  }
  if (meta.label) chip32(g, meta.label, 16, 16, { bg: 'rgba(160,20,28,0.9)', size: 22 });
  if (meta.cameraText) chip32(g, meta.cameraText, w - 16, 16, { align: 'right', size: 20 });
  const info = [meta.timeText, meta.phaseText, meta.speedText].filter(Boolean).join('   ·   ');
  if (info) chip32(g, info, 16, h - 44, { size: 20 });
  return c;
}
// Ảnh cắt biển số: vùng xe quanh điểm chiếu, khung nhận diện vàng, biển vẽ lại (nền trắng, chữ đen, kiểu biển VN).
function plateCrop32(srcCanvas, sx, sy, meta) {
  const c = document.createElement('canvas'); c.width = PLATE_CROP_W; c.height = PLATE_CROP_H;
  const g = c.getContext('2d');
  g.drawImage(srcCanvas, sx, sy, PLATE_CROP_W, PLATE_CROP_H, 0, 0, PLATE_CROP_W, PLATE_CROP_H);
  const plate = String(meta.plate || '').trim();
  const twoLines = meta.plate_format === 'motorbike' && plate.includes(' ');
  const lines = twoLines ? plate.split(' ') : [plate];
  const pw = 206, ph = twoLines ? 92 : 56, px0 = Math.round((PLATE_CROP_W - pw) / 2), py0 = PLATE_CROP_H - ph - 10;
  g.fillStyle = '#ffffff'; g.fillRect(px0, py0, pw, ph);
  g.lineWidth = 3; g.strokeStyle = '#111111'; g.strokeRect(px0 + 1.5, py0 + 1.5, pw - 3, ph - 3);
  g.fillStyle = '#111111'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = 'bold ' + (twoLines ? 40 : 38) + 'px ' + FONT_32;
  lines.forEach((t, k) => g.fillText(t, px0 + pw / 2, py0 + (twoLines ? 28 + k * 38 : ph / 2 + 2)));
  g.textAlign = 'left';
  g.lineWidth = 3; g.strokeStyle = AMBER_32; g.strokeRect(px0 - 5, py0 - 5, pw + 10, ph + 10);
  chip32(g, (meta.code || '') + ' · ' + Math.round((meta.confidence || 0) * 100) + '%', 4, 4, { size: 16 });
  return c;
}

// ===== M2-CAPTURE: hàng đợi chụp theo nhu cầu + nén JPEG trong worker =====
// Mỗi camera chỉ được chụp khi (a) đến lượt gửi khung lên trạm (trải đều cách nhau) hoặc
// (b) camera đang được người xem mở (2–5 khung/giây theo preset). Mỗi khung chỉ tối đa một lần chụp.
export const STATION_FRAME_MS_32 = 5000;
export const VIEW_FPS_MIN_32 = 2;
export const VIEW_FPS_MAX_32 = 5;
export const HIDDEN_STRETCH_32 = 4;
export const LOW_FPS_32 = 24;
export const CAPTURE_DEBUG_KEY_32 = '__captureDebug32';

// Bộ lập lịch thuần toán, chạy được trong Node với đồng hồ giả:
//   start(at) → đặt pha trải đều (mỗi camera lệch nửa khe) cho lượt gửi trạm;
//   setViewer(id, on, fps, at) → camera đang xem, fps kẹp trong [2, 5];
//   next(now, frameKey, { hidden, fps }) → trả camera_id cần chụp hoặc null. Cùng frameKey chỉ trả tối đa một lần.
export function createCaptureScheduler32({
  cameras = [], stationPeriodMs = STATION_FRAME_MS_32, lowFps = LOW_FPS_32, hiddenStretch = HIDDEN_STRETCH_32
} = {}) {
  const entries = [];
  const byId = new Map();
  for (const c of cameras) {
    const id = typeof c === 'string' ? c : (c && c.camera_id);
    if (!id || byId.has(id)) continue;
    const e = { id, index: entries.length, lastStationAt: 0, lastViewAt: -Infinity, viewFps: 0, captured: 0 };
    entries.push(e); byId.set(id, e);
  }
  let basePeriod = Math.max(1, Number(stationPeriodMs) || STATION_FRAME_MS_32);
  let started = false, stationOn = true, lastFrameKey = null, total = 0;
  const byCamera = Object.create(null);
  const layout = at => {
    const n = Math.max(1, entries.length);
    for (const e of entries) {
      const offset = (e.index + 0.5) * basePeriod / n;   // trải đều, lệch pha với nhịp xem 0,5 s
      e.lastStationAt = at + offset - basePeriod;        // hạn trạm đầu tiên: at + offset
    }
  };
  const stretchOf = (hidden, fps) => {
    let s = hidden ? hiddenStretch : 1;
    if (fps != null && Number.isFinite(fps) && fps > 0 && fps < lowFps) s *= Math.min(4, lowFps / Math.max(1, fps));
    return s;
  };
  return {
    start(at = 0) {
      if (started) return;
      started = true; layout(at);
    },
    setPeriod(ms) {
      const v = Number(ms);
      if (Number.isFinite(v) && v > 0) basePeriod = v;
    },
    setStation(on, at = null) {
      const prev = stationOn;
      stationOn = !!on;
      if (stationOn && !prev && at != null) layout(at);
    },
    setViewer(id, on, fps = VIEW_FPS_MIN_32, at = 0) {
      const e = byId.get(id);
      if (!e) return false;
      if (!on) { e.viewFps = 0; e.lastViewAt = -Infinity; return true; }
      const f = Math.min(VIEW_FPS_MAX_32, Math.max(VIEW_FPS_MIN_32, Number(fps) || VIEW_FPS_MIN_32));
      e.viewFps = f;
      e.lastViewAt = at - 1000 / f;   // đến hạn ngay ở khung kế tiếp
      return true;
    },
    next(now, frameKey = null, { hidden = false, fps = null } = {}) {
      if (!started) { started = true; layout(now); }
      if (frameKey != null && frameKey === lastFrameKey) return null;
      const stretch = stretchOf(hidden, fps);
      const period = basePeriod * stretch;
      let best = null, bestDue = Infinity, bestStation = false, bestView = false;
      for (const e of entries) {
        let dueAt = Infinity, station = false, view = false;
        if (stationOn) {
          const d = e.lastStationAt + period;
          if (d <= now + 1e-6) { dueAt = d; station = true; }
        }
        if (!hidden && e.viewFps > 0) {
          const d = e.lastViewAt + (1000 / e.viewFps) * stretch;
          if (d <= now + 1e-6) { if (d < dueAt) dueAt = d; view = true; }
        }
        if (!station && !view) continue;
        if (best === null || dueAt < bestDue || (dueAt === bestDue && e.index < best.index)) {
          best = e; bestDue = dueAt; bestStation = station; bestView = view;
        }
      }
      if (!best) return null;
      if (bestStation) best.lastStationAt = now;
      if (bestView) best.lastViewAt = now;
      best.captured++; total++; byCamera[best.id] = (byCamera[best.id] || 0) + 1;
      if (frameKey != null) lastFrameKey = frameKey;
      return best.id;
    },
    stats() { return { captures: total, byCamera: { ...byCamera }, stationOn, started }; }
  };
}

export async function blobToBase64_32(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  return btoa(bin);
}

export async function blobToDataUrl32(blob) {
  const type = (blob && blob.type) || 'image/jpeg';
  return `data:${type};base64,${await blobToBase64_32(blob)}`;
}

export function canvasToJpegBlob32(canvas, quality = 0.8) {
  return new Promise((resolve, reject) => {
    if (!canvas || typeof canvas.toBlob !== 'function') { reject(new Error('canvas.toBlob không khả dụng')); return; }
    try {
      canvas.toBlob(blob => { if (blob) resolve(blob); else reject(new Error('nén JPEG thất bại')); }, 'image/jpeg', quality);
    } catch (e) { reject(e); }
  });
}

function rawToCanvas32(buf, w, h, flip) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    const s = (flip ? (h - 1 - y) : y) * w * 4, dst = y * w * 4;
    img.data.set(buf.subarray(s, s + w * 4), dst);
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function makeObjectUrl32(blob) {
  try {
    return blob && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
      ? URL.createObjectURL(blob) : null;
  } catch (e) { return null; }
}
function revokeUrl32(url) {
  if (!url) return;
  try {
    if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url);
  } catch (e) { /* bỏ qua */ }
}
function revokeFrame32(frame) {
  if (!frame) return;
  if (frame.url) { revokeUrl32(frame.url); frame.url = null; }
}

// Bộ nén JPEG: ưu tiên Worker + OffscreenCanvas.convertToBlob; không có OffscreenCanvas thì nén trên main thread bằng canvas.toBlob.
function createJpegEncoder32() {
  let worker = null, workerBroken = false, seq = 0;
  const pending = new Map();
  const workerSupported = () => typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' && typeof ImageData !== 'undefined';
  const failPending = err => {
    for (const p of pending.values()) p.reject(err);
    pending.clear();
  };
  const ensureWorker = () => {
    if (worker || workerBroken || !workerSupported()) return worker;
    try {
      const url = new URL('./camera-encode-worker-32.js?v=32a', import.meta.url);
      worker = new Worker(url);
      worker.onmessage = ev => {
        const d = ev.data || {};
        const p = pending.get(d.id);
        if (!p) return;
        pending.delete(d.id);
        if (d.ok && d.blob) p.resolve(d.blob);
        else p.reject(new Error(d.error || 'worker nén JPEG lỗi'));
      };
      worker.onerror = ev => {
        workerBroken = true;
        try { if (worker) worker.terminate(); } catch (e) { /* bỏ qua */ }
        worker = null;
        failPending(new Error('worker nén JPEG lỗi' + (ev && ev.message ? ': ' + ev.message : '')));
      };
    } catch (e) { workerBroken = true; worker = null; }
    return worker;
  };
  const encodeFallback = (buf, w, h, quality, flip) => canvasToJpegBlob32(rawToCanvas32(buf, w, h, flip), quality);
  return {
    encode(buf, w, h, { quality = 0.8, flip = false } = {}) {
      const wk = ensureWorker();
      if (wk) {
        const p = new Promise((resolve, reject) => {
          const id = ++seq;
          pending.set(id, { resolve, reject });
          try {
            const view = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
            const copy = view.slice().buffer;   // giữ buffer gốc để còn đường lùi main-thread nếu worker lỗi
            wk.postMessage({ id, buffer: copy, width: w, height: h, quality, flip }, [copy]);
          } catch (e) { pending.delete(id); reject(e); }
        });
        return p.catch(() => encodeFallback(buf, w, h, quality, flip));
      }
      return encodeFallback(buf, w, h, quality, flip);
    },
    dispose() {
      if (worker) { try { worker.terminate(); } catch (e) { /* bỏ qua */ } worker = null; }
      failPending(new Error('encoder đã đóng'));
    }
  };
}

function defaultViewerFps32() {
  try {
    const q = typeof window !== 'undefined' && window.__quality;
    const v = q && Number(q.streamFps);
    if (Number.isFinite(v) && v >= VIEW_FPS_MIN_32 && v <= VIEW_FPS_MAX_32) return v;
  } catch (e) { /* bỏ qua */ }
  return VIEW_FPS_MIN_32;
}

// beforeRender(camera) (tùy chọn): gọi trước mỗi lần render góc chụp, để giao thông vẽ đúng xe trong góc đó.
export function createCameraCapture32({ renderer, scene, THREE, cameras, beforeRender = null }) {
  if (!THREE) throw new TypeError('createCameraCapture32 cần THREE (truyền từ app, không import tĩnh)');
  const rigs = new Map();   // camera_id → {camera, target, latest, buffer}
  for (const cam of cameras || []) {
    const camera = new THREE.PerspectiveCamera(cam.fov_deg, EVIDENCE_W / EVIDENCE_H, 0.5, 3000);
    const yaw = cam.yaw_deg * Math.PI / 180, pitch = (cam.pitch_deg || 0) * Math.PI / 180;
    camera.position.set(cam.x, cam.height_m, cam.z);
    camera.rotation.order = 'YXZ';
    // Hướng nhìn Three.js: -Z cục bộ. Cần `rotation.y = -yaw - π/2`, `rotation.x = pitch`
    // (pitch âm = cúi) để khớp perception `(cos yaw, sin yaw)` và `yaw_deg` trong cameras.json.
    camera.rotation.y = -yaw - Math.PI / 2;
    camera.rotation.x = pitch;
    // Chụp chỉ layer 0: helper (nón FOV, cột camera, bảng đếm ngược) đã gắn layer 1 để không lọt vào ảnh.
    if (camera.layers) { camera.layers.set(0); camera.layers.mask |= 1; }
    // colorSpace sRGB để ảnh đọc ra khớp độ sáng khung chính (mặc định NoColorSpace cho ra ảnh tối).
    const target = new THREE.WebGLRenderTarget(EVIDENCE_W, EVIDENCE_H,
      THREE.SRGBColorSpace ? { colorSpace: THREE.SRGBColorSpace } : {});
    rigs.set(cam.camera_id, { cam, camera, target, latest: null, buffer: null });
  }
  // Quét scene một lần: HUD (bảng đếm ngược, quầng đèn) và đầu đèn 3D (Group có userData.signalHead).
  let captureTargets = null;   // { hud: [...], heads: [...] }
  const targetsOf = () => {
    if (!captureTargets) {
      captureTargets = { hud: [], heads: [] };
      scene.traverse(o => {
        const u = o.userData || {};
        if (u.countdown || u.haloGlow) captureTargets.hud.push(o);
        if (u.signalHead) captureTargets.heads.push(o);
      });
    }
    return captureTargets;
  };
  const headDescriptors = () => targetsOf().heads.map(o => ({
    node_id: o.userData.signalNode, x: o.position.x, z: o.position.z, yaw: o.rotation.y
  }));
  // Trước khi chụp: ẩn HUD và quầng (không che xe/đèn); chỉ giữ MỘT đầu đèn của nút camera (xem pickCaptureHeads32).
  // Trạng thái cũ được lưu để khôi phục nguyên vẹn, vì update() của đèn đặt lại visible mỗi khung.
  const hideForCapture = rig => {
    const { hud, heads } = targetsOf();
    const all = [...hud, ...heads];
    const saved = all.map(o => o.visible);
    for (const o of hud) o.visible = false;
    const keep = pickCaptureHeads32(rig.cam, headDescriptors());
    heads.forEach((o, i) => { o.visible = i === keep; });
    return { all, saved };
  };
  const restoreAfterCapture = ({ all, saved }) => all.forEach((o, i) => { o.visible = saved[i]; });

  const encoder = createJpegEncoder32();
  const nowMs = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());
  const scheduler = createCaptureScheduler32({ cameras: [...rigs.keys()] });
  const stats = { captures: 0, evidence: 0, scheduled: 0, captureErrors: 0, byCamera: Object.create(null),
    lastCameraId: null, lastCaptureAt: 0, viewers: [], stationEnabled: false };
  if (typeof window !== 'undefined') window[CAPTURE_DEBUG_KEY_32] = stats;
  const viewers = new Set();
  let stationEnabled = false;

  // Đọc pixel bất đồng bộ từ render target (WebGPU readRenderTargetPixelsAsync; WebGL dùng fallback sync bọc Promise).
  const readTargetRaw32 = (target, w, h) => {
    const flip = readbackFlip32(renderer);
    const read = renderer.readRenderTargetPixelsAsync
      ? Promise.resolve(renderer.readRenderTargetPixelsAsync(target, 0, 0, w, h, 0, 0))
      : Promise.resolve().then(() => {
        const pixels = new Uint8Array(w * h * 4);
        renderer.readRenderTargetPixels(target, 0, 0, w, h, pixels);
        return pixels;
      });
    return read.then(buf => ({ buf, w, h, flip }));
  };
  // render góc chụp rồi đọc pixel; trả {buf, w, h, flip} (chưa dựng canvas main-thread).
  const renderRaw = rig => {
    if (beforeRender) beforeRender(rig.camera);
    const hidden = hideForCapture(rig);
    renderer.setRenderTarget(rig.target);
    renderer.render(scene, rig.camera);
    renderer.setRenderTarget(null);
    restoreAfterCapture(hidden);
    return readTargetRaw32(rig.target, EVIDENCE_W, EVIDENCE_H);
  };
  // render + nén JPEG thành Blob (worker nếu có OffscreenCanvas, còn lại main-thread); tạo object URL cho khung.
  const renderTo = rig => renderRaw(rig).then(raw =>
    encoder.encode(raw.buf, raw.w, raw.h, { quality: 0.8, flip: raw.flip }).then(blob => ({
      blob, url: makeObjectUrl32(blob), w: raw.w, h: raw.h
    })));

  let closeRig = null;   // camera cận cảnh dùng chung (dựng lần đầu khi cần)
  const renderCloseUp = (rig, vehicle, focus) => {
    if (!closeRig) {
      closeRig = { camera: new THREE.PerspectiveCamera(CLOSE_FOV_32, 1, 0.2, 200),
        target: new THREE.WebGLRenderTarget(CLOSE_PX_32, CLOSE_PX_32, THREE.SRGBColorSpace ? { colorSpace: THREE.SRGBColorSpace } : {}) };
    }
    const head = focus === 'body' ? bodyWorldOf32(vehicle) : headWorldOf32(vehicle), pose = closeCamPoseOf32(head, rig.cam), cam = closeRig.camera;
    cam.position.set(pose.pos[0], pose.pos[1], pose.pos[2]);
    cam.lookAt(pose.target[0], pose.target[1], pose.target[2]);
    cam.updateMatrixWorld();
    if (cam.layers) { cam.layers.set(0); cam.layers.mask |= 1; }
    if (beforeRender) beforeRender(cam);
    const hidden = hideForCapture(rig);
    renderer.setRenderTarget(closeRig.target);
    renderer.render(scene, cam);
    renderer.setRenderTarget(null);
    restoreAfterCapture(hidden);
    const label = focus === 'body' ? 'CẬN CẢNH · NGƯỢC CHIỀU' : 'CẬN CẢNH · ĐẦU KHÔNG MŨ';
    return readTargetRaw32(closeRig.target, CLOSE_PX_32, CLOSE_PX_32).then(raw => {
      const c = rawToCanvas32(raw.buf, raw.w, raw.h, raw.flip);
      c.label = label;
      return c;
    });
  };

  const evidenceItem32 = async (kind, frameLike, w, h) => {
    if (!frameLike) return null;
    let blob = frameLike.blob || null;
    let jpeg = frameLike.jpeg || null;
    if (blob && !jpeg) jpeg = await blobToDataUrl32(blob);
    if (!jpeg && !blob) return null;
    const item = { kind, w, h };
    if (blob) item.blob = blob;
    if (jpeg) item.jpeg = jpeg;
    return item;
  };

  // Hàng đợi chụp duy nhất (một vòng rAF/timer): mỗi khung render tối đa một lần chụp, không đặt interval riêng cho từng camera.
  let queueRunning = false, queueRaf = null, queueTimer = null, queueFrame = 0, scheduledInFlight = false;
  const hiddenNow = () => { try { return typeof document !== 'undefined' && document.hidden === true; } catch (e) { return false; } };
  const fpsNow = () => {
    try {
      const q = typeof window !== 'undefined' && window.__quality;
      const v = q && Number(q.fps);
      return Number.isFinite(v) && v > 0 ? v : null;
    } catch (e) { return null; }
  };
  const scheduleQueueNext = hidden => {
    if (!queueRunning) return;
    if (!hidden && typeof requestAnimationFrame === 'function') queueRaf = requestAnimationFrame(stepQueue);
    else queueTimer = setTimeout(stepQueue, hidden ? 250 : 16);
  };
  const stepQueue = () => {
    queueRaf = null; queueTimer = null;
    if (!queueRunning) return;
    const hidden = hiddenNow();
    queueFrame++;
    if (!scheduledInFlight) {
      const id = scheduler.next(nowMs(), queueFrame, { hidden, fps: fpsNow() });
      if (id && rigs.has(id)) {
        scheduledInFlight = true;
        stats.scheduled++;
        captureFrame(id).catch(() => { stats.captureErrors++; }).finally(() => { scheduledInFlight = false; });
      }
    }
    scheduleQueueNext(hidden);
  };
  const ensureQueue = () => {
    if (queueRunning) return;
    queueRunning = true;
    scheduler.start(nowMs());
    scheduleQueueNext(hiddenNow());
  };
  const stopQueue = () => {
    queueRunning = false;
    if (queueRaf != null && typeof cancelAnimationFrame === 'function') { try { cancelAnimationFrame(queueRaf); } catch (e) { /* bỏ qua */ } }
    if (queueTimer != null) clearTimeout(queueTimer);
    queueRaf = null; queueTimer = null;
  };
  const maybeStopQueue = () => { if (!stationEnabled && viewers.size === 0) stopQueue(); };

  const setViewerInternal = (cameraId, on, fps) => {
    if (!rigs.has(cameraId)) return;
    if (on) {
      viewers.add(cameraId);
      const preset = defaultViewerFps32();
      const requested = Number(fps);
      const f = preset !== VIEW_FPS_MIN_32 ? preset
        : Math.min(VIEW_FPS_MAX_32, Math.max(VIEW_FPS_MIN_32, Number.isFinite(requested) ? requested : preset));
      scheduler.setViewer(cameraId, true, f, nowMs());
      stats.viewers = [...viewers];
      ensureQueue();
    } else {
      viewers.delete(cameraId);
      scheduler.setViewer(cameraId, false);
      stats.viewers = [...viewers];
      maybeStopQueue();
    }
  };

  function captureFrame(cameraId) {
    const rig = rigs.get(cameraId);
    if (!rig) return Promise.resolve(null);
    stats.captures++;
    stats.byCamera[cameraId] = (stats.byCamera[cameraId] || 0) + 1;
    stats.lastCameraId = cameraId;
    stats.lastCaptureAt = Date.now();
    return renderTo(rig).then(frame => {
      revokeFrame32(rig.buffer);
      rig.buffer = rig.latest;   // giữ khung kế-trước làm `before` cho vi phạm
      rig.latest = { blob: frame.blob, url: frame.url, seq: (rig.latest?.seq ?? 0) + 1, t: Date.now(), w: frame.w, h: frame.h };
      return rig.latest;
    });
  }

  return {
    cameraIds: () => [...rigs.keys()],
    rigOf: cameraId => { const r = rigs.get(cameraId); return r ? { cam: r.cam, camera: r.camera } : null; },
    captureFrame,
    // meta (tùy chọn, M5b-1): { code, label, plate, plate_format, confidence, persons, timeText, phaseText, speedText,
    //   cameraText } + kích thước/hướng xe { len, wid, h, hx, hz }. Không truyền meta → ảnh không chú thích (như trước).
    // Bằng chứng luôn chụp ngay (không xếp sau hàng đợi gửi trạm).
    captureEvidence(cameraId, vehicle, tSim, beforeFrame = null, meta = null) {
      const rig = rigs.get(cameraId);
      if (!rig) return Promise.resolve({ before: null, after: null, plate_crop: null });
      stats.evidence++;
      const before = beforeFrame || rig.buffer;   // khung TRƯỚC vạch (vòng trạm giữ)
      return renderRaw(rig).then(async raw => {
        const afterCanvas = rawToCanvas32(raw.buf, raw.w, raw.h, raw.flip);
        const { px, py } = projectToPixel32(vehicle.x, vehicle.z, rig.cam, raw.w, raw.h);
        // Cắt ô biển: hộp 320×120 căn theo điểm CHIẾU của xe (không phải giữa khung).
        const sx = Math.max(0, Math.min(raw.w - PLATE_CROP_W, Math.round(px) - PLATE_CROP_W / 2));
        const sy = Math.max(0, Math.min(raw.h - PLATE_CROP_H, Math.round(py) - PLATE_CROP_H / 2));
        const closeFocus = meta && meta.code === 'NO-HELMET' ? 'head' : meta && meta.code === 'WRONG-WAY' ? 'body' : null;
        const inset = closeFocus ? await renderCloseUp(rig, vehicle, closeFocus).catch(() => null) : null;
        let afterCanvasOut = afterCanvas, plateCanvas;
        if (meta) {
          const box = vehicleBoxPx32(vehicle, rig.cam, raw.w, raw.h);
          afterCanvasOut = annotateFrame32(afterCanvas, raw.w, raw.h, meta, box, inset);
          plateCanvas = plateCrop32(afterCanvas, sx, sy, meta);
        } else {
          plateCanvas = document.createElement('canvas');
          plateCanvas.width = PLATE_CROP_W; plateCanvas.height = PLATE_CROP_H;
          plateCanvas.getContext('2d').drawImage(afterCanvas, sx, sy, PLATE_CROP_W, PLATE_CROP_H, 0, 0, PLATE_CROP_W, PLATE_CROP_H);
        }
        const rawAfterBlob = await canvasToJpegBlob32(afterCanvas, 0.8);
        const afterBlob = meta ? await canvasToJpegBlob32(afterCanvasOut, 0.85) : rawAfterBlob;
        const plateBlob = await canvasToJpegBlob32(plateCanvas, 0.9);
        const b = before || { blob: rawAfterBlob, w: raw.w, h: raw.h };
        const [beforeItem, afterItem, plateItem] = await Promise.all([
          evidenceItem32('before', b, b.w || raw.w, b.h || raw.h),
          evidenceItem32('after', { blob: afterBlob }, raw.w, raw.h),
          evidenceItem32('plate_crop', { blob: plateBlob }, PLATE_CROP_W, PLATE_CROP_H)
        ]);
        return {
          before: beforeItem,
          after: afterItem,
          plate_crop: plateItem,
          px: Math.round(px),
          t_sim: +Number(tSim).toFixed(1)
        };
      });
    },
    // Đèn sẽ hiện trong khung chụp của camera (không render): [{ node_id, group, lit: [tên đèn sáng] }] hoặc [].
    visibleHeadsOf(cameraId) {
      const rig = rigs.get(cameraId);
      if (!rig) return [];
      const { heads } = targetsOf();
      const keep = pickCaptureHeads32(rig.cam, headDescriptors());
      if (keep < 0) return [];
      const o = heads[keep], lit = [];
      o.traverse(c => { if (c.userData && c.userData.lampName && c.material && c.material.emissiveIntensity > 1) lit.push(c.userData.lampName); });
      return [{ node_id: o.userData.signalNode, group: o.userData.signalGroup, lit }];
    },
    latestFrame: cameraId => rigs.get(cameraId)?.latest ?? null,
    // Đăng ký camera đang được người xem mở (2–5 fps). fps < 2 (dạng streamAll cũ) không tạo thêm lượt chụp.
    setStream(cameraId, on, fps) {
      const f = Number(fps);
      if (!(f >= VIEW_FPS_MIN_32)) return;
      setViewerInternal(cameraId, on, f);
    },
    // API mới cho camera đang xem (dùng khi streamAll bật): fps kẹp 2–5.
    setViewer(cameraId, on, fps) { setViewerInternal(cameraId, on, fps); },
    // Bật/tắt lịch gửi trạm (mỗi camera 1 khung / periodMs, trải đều, tối đa 1 lần chụp mỗi khung render).
    setStationSchedule(on, periodMs) {
      if (periodMs != null) scheduler.setPeriod(periodMs);
      if (on) {
        stationEnabled = true;
        scheduler.start(nowMs());
        scheduler.setStation(true, nowMs());
        ensureQueue();
      } else {
        stationEnabled = false;
        scheduler.setStation(false);
        maybeStopQueue();
      }
      stats.stationEnabled = stationEnabled;
    },
    stats: () => ({ ...stats, byCamera: { ...stats.byCamera }, viewers: [...viewers],
      stationEnabled, queueRunning, scheduler: scheduler.stats() }),
    dispose() {
      stopQueue();
      encoder.dispose();
      if (closeRig && closeRig.target) closeRig.target.dispose();
      for (const rig of rigs.values()) {
        revokeFrame32(rig.latest);
        revokeFrame32(rig.buffer);
        rig.latest = null; rig.buffer = null;
        if (rig.target && typeof rig.target.dispose === 'function') rig.target.dispose();
      }
      viewers.clear();
    }
  };
}

// T10 — cài capture vào app smart (app = initSmartApp32 của T8). Chỉ gọi trong trình duyệt (cần renderer + THREE).
export function installCameraCapture32(app, { cameras = [], THREE = null } = {}) {
  const capture = createCameraCapture32({ renderer: app.renderer, scene: app.scene, THREE, cameras,
    beforeRender: cam => { const t = app.traffic; if (t && typeof t.drawFor === 'function') t.drawFor(cam); } });
  app.registerSmartModule32('capture', capture);
  if (typeof window !== 'undefined') window.__smartCapture = capture;
  return capture;
}
