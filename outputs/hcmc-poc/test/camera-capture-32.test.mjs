import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { projectToCamera32, projectToPixel32, createCameraCapture32, CAPTURE_32_VERSION, readbackFlip32, rowBandStats32, skyAboveRoad32, pickCaptureHeads32, ORIENTATION_BAND, VEHICLE_Y_32, createCaptureScheduler32, STATION_FRAME_MS_32 } from '../camera-capture-32.js?v=32a';

const cam = { camera_id: 'CAM-HX-001', x: -231, z: -2422, height_m: 8, yaw_deg: 222, pitch_deg: -12, fov_deg: 60, range_m: 60 };

test('projectToCamera32: xe trước mặt camera nằm trong FOV, sau lưng thì không', () => {
  assert.equal(CAPTURE_32_VERSION, 'capture-32a');
  const front = projectToCamera32(-251, -2440, cam);   // HX-01, trước mặt
  assert.ok(front.distance_m <= cam.range_m);
  assert.ok(Math.abs(front.angle_rad) <= (cam.fov_deg * Math.PI / 180) / 2);
  const back = projectToCamera32(-100, -2000, cam);
  assert.ok(Math.abs(back.angle_rad) > (cam.fov_deg * Math.PI / 180) / 2 || back.distance_m > cam.range_m);
});

test('projectToPixel32: px ti lệ góc lệch (giữa khung khi thẳng trước, lệch khi sang bên)', () => {
  const center = projectToPixel32(cam.x + Math.cos(cam.yaw_deg * Math.PI / 180) * 10, cam.z + Math.sin(cam.yaw_deg * Math.PI / 180) * 10, cam, 1280, 720);
  assert.ok(Math.abs(center.px - 640) < 1);
  const left = projectToPixel32(-251, -2440, cam, 1280, 720);
  assert.ok(left.px > 0 && left.px < 1280);
});

// THREE + document + renderer giả để kiểm hợp đồng createCameraCapture32 (chạy Node, không cần GPU).
function stubEnv() {
  const readCalls = [], cropDraws = [];
  const THREE = {
    SRGBColorSpace: 'srgb',
    PerspectiveCamera: class { constructor(fov, aspect, near, far) { this.fov = fov; this.aspect = aspect; this.rotation = { order: 'XYZ', x: 0, y: 0 }; this.position = { set() {} }; } },
    WebGLRenderTarget: class { constructor(w, h, opts) { this.width = w; this.height = h; this.options = opts; this.textures = [{}]; } dispose() {} }
  };
  const renderer = {
    setRenderTarget() {},
    render() {},
    // chữ ký WebGPU: (renderTarget, x, y, width, height, textureIndex, faceIndex) → Promise<Uint8Array>
    readRenderTargetPixelsAsync(rt, x, y, w, h, ti, fi) { readCalls.push([rt, x, y, w, h, ti, fi]); return Promise.resolve(new Uint8Array(w * h * 4)); }
  };
  const scene = { traverse: fn => fn({ userData: { countdown: true }, visible: true }) };
  const doc = { createElement: () => ({
    width: 0, height: 0,
    getContext: () => ({ createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {}, drawImage(...a) { cropDraws.push(a); } }),
    toBlob: (cb, type) => cb(new Blob(['STUB'], { type: type || 'image/jpeg' }))
  }) };
  return { THREE, renderer, scene, doc, readCalls, cropDraws };
}

test('captureFrame/captureEvidence: gọi readRenderTargetPixelsAsync đúng chữ ký, trả đủ 3 ảnh + plate_crop theo vị trí xe', async () => {
  const env = stubEnv();
  const prevDoc = globalThis.document;
  globalThis.document = env.doc;
  try {
    const capture = createCameraCapture32({ renderer: env.renderer, scene: env.scene, THREE: env.THREE, cameras: [cam] });
    assert.deepEqual(capture.cameraIds(), ['CAM-HX-001']);
    const frame = await capture.captureFrame('CAM-HX-001');
    assert.ok(frame.blob instanceof Blob, 'khung là Blob JPEG');
    assert.equal(frame.blob.type, 'image/jpeg');
    assert.match(String(frame.url), /^blob:/, 'khung có object URL');
    assert.equal(frame.jpeg, undefined, 'không còn data URL');
    assert.equal(frame.w, 1280); assert.equal(frame.h, 720);
    assert.equal(capture.latestFrame('CAM-HX-001').seq, 1);
    assert.equal(env.readCalls.length, 1);
    assert.equal(env.readCalls[0].length, 7);            // (rt,x,y,w,h,textureIndex,faceIndex)
    assert.equal(env.readCalls[0][5], 0);
    assert.equal(env.readCalls[0][6], 0);
    const ev = await capture.captureEvidence('CAM-HX-001', { x: -251, z: -2440 }, 12);
    assert.equal(ev.before.kind, 'before');
    assert.equal(ev.after.kind, 'after');
    assert.equal(ev.plate_crop.kind, 'plate_crop');
    assert.ok(ev.after.blob instanceof Blob, 'bằng chứng sau là Blob');
    assert.match(ev.after.jpeg, /^data:image\/jpeg;base64,/, 'bằng chứng vẫn có chuỗi data URL cho transport');
    assert.match(ev.plate_crop.jpeg, /^data:image\/jpeg;base64,/);
    assert.equal(ev.plate_crop.w, 320); assert.equal(ev.plate_crop.h, 120);
    const { px } = projectToPixel32(-251, -2440, cam, 1280, 720);
    assert.equal(ev.px, Math.round(px));
    // hộp cắt theo vị trí xe (không phải giữa khung): sx = px - 160 (kẹp biên)
    assert.equal(env.cropDraws[0][1], Math.max(0, Math.min(1280 - 320, Math.round(px) - 160)));
    assert.equal(env.cropDraws[0][3], 320);
    assert.equal(env.cropDraws[0][4], 120);
    assert.equal(capture.latestFrame('CAM-HX-999'), null);
    assert.deepEqual(await capture.captureEvidence('CAM-HX-999', { x: 0, z: 0 }, 0), { before: null, after: null, plate_crop: null });
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
  }
});

// --- T10b: hướng ảnh (trời phải ở trên) ---

test('projectToPixel32 theo phép chiếu phối cảnh: xa hơn thì cao hơn trong khung; sang phải thì px lớn hơn', () => {
  const c = { camera_id: 'T', node_id: 'N', x: 0, z: 0, height_m: 7, yaw_deg: 0, pitch_deg: -20, fov_deg: 60, range_m: 60 };
  const d0 = (7 - VEHICLE_Y_32) / Math.tan(20 * Math.PI / 180);   // điểm đúng tâm khung (tia nhìn cắt tâm xe)
  const mid = projectToPixel32(d0, 0, c, 1280, 720);
  assert.ok(Math.abs(mid.px - 640) < 1 && Math.abs(mid.py - 360) < 1, `tâm: ${mid.px},${mid.py}`);
  const near = projectToPixel32(10, 0, c, 1280, 720), far = projectToPixel32(40, 0, c, 1280, 720);
  assert.ok(far.py < near.py, `xa hơn lên trên (${far.py} < ${near.py})`);
  const right = projectToPixel32(d0, 5, c, 1280, 720);           // yaw 0 → bên phải là +z
  assert.ok(right.px > 640, `sang phải thì px > 640 (${right.px})`);
});

test('rowBandStats32 + skyAboveRoad32: khung trời-trên nhận true, khung lật dọc nhận false', () => {
  const w = 20, h = 100;
  const sky = new Uint8Array(w * h * 4);     // trời xanh sáng 2/3 trên, đường tối 1/3 dưới
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, top = y < 66;
      sky[i] = top ? 120 : 50; sky[i + 1] = top ? 180 : 48; sky[i + 2] = top ? 235 : 46; sky[i + 3] = 255;
    }
  }
  const s1 = rowBandStats32(sky, w, h);
  assert.equal(s1.rows, Math.round(h * ORIENTATION_BAND));
  assert.ok(s1.top.lum > s1.bottom.lum + 2, `trên sáng hơn dưới (${s1.top.lum} > ${s1.bottom.lum})`);
  assert.ok(s1.top.blue > s1.bottom.blue);
  assert.equal(skyAboveRoad32(s1), true);
  const flipped = new Uint8Array(sky.length);   // ảnh lộn ngược: hàng trên = hàng dưới cũ
  for (let y = 0; y < h; y++) flipped.set(sky.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
  assert.equal(skyAboveRoad32(rowBandStats32(flipped, w, h)), false, 'ảnh lộn ngược phải bị phát hiện');
});

test('readbackFlip32 theo backend thật: WebGPU không lật; WebGL (kể cả WebGPURenderer chạy backend WebGL2) lật', () => {
  const read = () => {};
  assert.equal(readbackFlip32({ backend: { isWebGPUBackend: true }, readRenderTargetPixelsAsync: read }), false);
  assert.equal(readbackFlip32({ backend: { isWebGLBackend: true }, readRenderTargetPixelsAsync: read }), true);
  assert.equal(readbackFlip32({ readRenderTargetPixelsAsync: read }), false);
  assert.equal(readbackFlip32({ readRenderTargetPixels() { } }), true);
  assert.equal(readbackFlip32(null), true);
});

// Hàm dựng khung giả: renderer + document + ảnh; trả về ImageData đã ghi (để đo hàng trên/dưới).
function frameEnv(backend, buf) {
  const env = stubEnv();
  env.renderer.backend = backend;
  env.renderer.readRenderTargetPixelsAsync = () => Promise.resolve(buf);
  const put = [];
  env.doc.createElement = () => ({
    width: 0, height: 0,
    getContext: () => ({ createImageData: (a, b) => ({ data: new Uint8ClampedArray(a * b * 4) }), putImageData(img) { put.push(img); }, drawImage() { } }),
    toBlob: (cb, type) => cb(new Blob(['STUB'], { type: type || 'image/jpeg' }))
  });
  return { env, put };
}

// Khung giả: 2/3 trên là trời sáng xanh, 1/3 dưới là mặt đường tối (theo thứ tự hàng "trên-xuống").
function skyTopFirst(w, h) {
  const buf = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, top = y < h * 2 / 3;
    buf[i] = top ? 120 : 50; buf[i + 1] = top ? 180 : 48; buf[i + 2] = top ? 235 : 46; buf[i + 3] = 255;
  }
  return buf;
}

test('captureFrame (WebGPU): không lật dọc — hàng đầu của buffer là hàng trên khung', async () => {
  const w = 1280, h = 720;
  const { env, put } = frameEnv({ isWebGPUBackend: true }, skyTopFirst(w, h));
  const prevDoc = globalThis.document;
  globalThis.document = env.doc;
  try {
    const capture = createCameraCapture32({ renderer: env.renderer, scene: env.scene, THREE: env.THREE, cameras: [cam] });
    await capture.captureFrame('CAM-HX-001');
    const d = put[0].data;
    assert.ok(d[1] > d[(h - 1) * w * 4 + 1], `hàng trên phải sáng hơn hàng dưới (${d[1]} > ${d[(h - 1) * w * 4 + 1]})`);
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
  }
});

test('captureFrame (WebGPURenderer chạy backend WebGL2): buffer dưới-lên nên ảnh vẽ ra phải lật lại để trời ở trên', async () => {
  const w = 1280, h = 720;
  const raw = new Uint8Array(w * h * 4);      // theo quy ước WebGL: hàng 0 = DƯỚI (đường tối)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, roadHalf = y < h / 3;
    raw[i] = roadHalf ? 50 : 120; raw[i + 1] = roadHalf ? 48 : 180; raw[i + 2] = roadHalf ? 46 : 235; raw[i + 3] = 255;
  }
  const { env, put } = frameEnv({ isWebGLBackend: true }, raw);
  const prevDoc = globalThis.document;
  globalThis.document = env.doc;
  try {
    const capture = createCameraCapture32({ renderer: env.renderer, scene: env.scene, THREE: env.THREE, cameras: [cam] });
    await capture.captureFrame('CAM-HX-001');
    const d = put[0].data;
    assert.ok(d[1] > d[(h - 1) * w * 4 + 1], `WebGL phải lật để trời lên (${d[1]} > ${d[(h - 1) * w * 4 + 1]})`);
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
  }
});

// --- T10b: chỉ giữ MỘT đầu đèn của nút camera (đỏ và xanh không sáng cùng lúc trong khung) ---

test('pickCaptureHeads32: chỉ xét đầu đèn của đúng nút camera; chọn mặt nhìn về camera nhất; không mặt nào nhìn về camera → -1', () => {
  const c = { node_id: 'HX-06', x: 0, z: -30 };   // camera ở phía nam (z âm) của nút HX-06 tại (0,0)
  const heads = [
    { node_id: 'HX-06', x: 0, z: 0, yaw: 0 },                 // mặt quay đi: dot -1
    { node_id: 'HX-06', x: 0, z: 0, yaw: Math.PI },           // mặt nhìn thẳng camera: dot 1  → chọn
    { node_id: 'HX-06', x: 0, z: 0, yaw: 2 * Math.PI / 3 },   // khác nhóm, nhìn lệch: dot 0,5 → loại
    { node_id: 'HX-01', x: 0, z: 0, yaw: Math.PI }            // nút khác: bỏ qua
  ];
  assert.equal(pickCaptureHeads32(c, heads), 1);
  assert.equal(pickCaptureHeads32(c, [heads[0], heads[3]]), -1, 'không mặt nào nhìn về camera');
  assert.equal(pickCaptureHeads32({ node_id: 'HX-99', x: 0, z: -30 }, heads), -1, 'nút không có đèn');
});

// Cảnh giả: nút HX-06 có 2 nhóm, mỗi nhóm 2 mặt đối nhau; một nút HX-05 gần đó; HUD đếm ngược và quầng.
function signalFrameScene() {
  const obj = () => ({
    visible: true, position: { x: 0, y: 0, z: 0 }, rotation: { y: 0 }, userData: {}, material: null, children: [],
    traverse(fn) { fn(this); for (const c of this.children) c.traverse(fn); }
  });
  const lamp = (name, emissiveIntensity) => Object.assign(obj(), { userData: { lampName: name }, material: { emissiveIntensity } });
  const halo = () => Object.assign(obj(), { userData: { haloGlow: true }, material: { color: {} } });
  const head = (node_id, x, z, yaw, group, litName) => {
    const h = Object.assign(obj(), { position: { x, y: 5, z }, rotation: { y: yaw }, userData: { signalHead: true, signalNode: node_id, signalGroup: group } });
    const box = obj();
    box.children.push(lamp('green', litName === 'green' ? 1.6 : 0), lamp('yellow', 0), lamp('red', litName === 'red' ? 1.6 : 0), halo());
    h.children.push(box);
    return h;
  };
  const root = obj();
  const facing = head('HX-06', 0, 0, Math.PI, 1, 'red');        // nhìn camera (z âm), nhóm 1, đèn đỏ sáng
  const back = head('HX-06', 0, 0, 0, 1, 'green');              // quay đi, cùng nhóm
  const cross = head('HX-06', 0, 0, 2 * Math.PI / 3, 0, 'green'); // nhóm 0 nhìn lệch: phải bị ẩn
  const other = head('HX-05', 0, 0, Math.PI, 0, 'green');       // nút khác gần đó: phải bị ẩn
  const countdown = Object.assign(obj(), { userData: { countdown: true } });
  root.children.push(facing, back, cross, other, countdown);
  return { root, facing, back, cross, other, countdown };
}

test('renderTo: chỉ đầu đèn được chọn hiện khi render; HUD và quầng ẩn; trạng thái trả lại đúng sau chụp', async () => {
  const sig = signalFrameScene();
  sig.back.visible = false;                 // trạng thái gốc khác nhau để kiểm khôi phục nguyên vẹn
  const seen = [];
  const { env } = frameEnv({ isWebGPUBackend: true }, skyTopFirst(1280, 720));
  env.renderer.render = () => seen.push({
    facing: sig.facing.visible, back: sig.back.visible, cross: sig.cross.visible, other: sig.other.visible,
    countdown: sig.countdown.visible, halo: sig.facing.children[0].children[3].visible
  });
  sig.facing.children[0].children[3].visible = true;   // quầng đang hiện trước khi chụp
  const prevDoc = globalThis.document;
  globalThis.document = env.doc;
  try {
    const capture = createCameraCapture32({ renderer: env.renderer, scene: sig.root, THREE: env.THREE, cameras: [{ camera_id: 'CAM-T', node_id: 'HX-06', x: 0, z: -30, height_m: 7, yaw_deg: 90, pitch_deg: -20, fov_deg: 60, range_m: 60 }] });
    await capture.captureFrame('CAM-T');
    assert.equal(seen.length, 1, 'render được gọi 1 lần');
    assert.deepEqual(seen[0], { facing: true, back: false, cross: false, other: false, countdown: false, halo: false });
    assert.equal(sig.facing.visible, true);
    assert.equal(sig.back.visible, false, 'trạng thái gốc (ẩn) được giữ nguyên sau chụp');
    assert.equal(sig.cross.visible, true, 'sau chụp: đầu đèn hiện lại');
    assert.equal(sig.other.visible, true, 'sau chụp: đầu đèn nút khác hiện lại');
    assert.equal(sig.countdown.visible, true, 'sau chụp: HUD hiện lại');
    assert.equal(sig.facing.children[0].children[3].visible, true, 'sau chụp: quầng hiện lại đúng trạng thái trước chụp');
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
  }
});

test('visibleHeadsOf: báo đúng đầu đèn sẽ hiện trong khung và đèn đang sáng của nó', () => {
  const sig = signalFrameScene();
  const { env } = frameEnv({ isWebGPUBackend: true }, skyTopFirst(1280, 720));
  const capture = createCameraCapture32({ renderer: env.renderer, scene: sig.root, THREE: env.THREE, cameras: [{ camera_id: 'CAM-T', node_id: 'HX-06', x: 0, z: -30, height_m: 7, yaw_deg: 90, pitch_deg: -20, fov_deg: 60, range_m: 60 }] });
  assert.deepEqual(capture.visibleHeadsOf('CAM-T'), [{ node_id: 'HX-06', group: 1, lit: ['red'] }]);
  assert.deepEqual(capture.visibleHeadsOf('CAM-KHONG-CO'), []);
});

test('camera chụp chỉ đọc layer 0 (helper không render vào ảnh)', () => {
  const THREE = {
    PerspectiveCamera: class { constructor() { this.rotation = { order: 'XYZ', x: 0, y: 0 }; this.position = { set() {} }; this.layers = { mask: 0xffff, set(v) { this.mask = 1 << v; } }; } },
    WebGLRenderTarget: class { constructor() { this.textures = [{}]; } dispose() {} }
  };
  const capture = createCameraCapture32({ renderer: { setRenderTarget() {}, render() {} }, scene: { traverse() {} }, THREE, cameras: [cam] });
  assert.equal(capture.rigOf(cam.camera_id).camera.layers.mask, 1, 'chỉ layer 0');
});


// --- M2-CAPTURE: bộ lập lịch chụp theo nhu cầu (đồng hồ giả) ---

function simulateScheduler({ seconds = 60, cameraCount = 10, tickMs = 1000 / 60, viewer = null, hidden = false, fps = null, stationPeriodMs = STATION_FRAME_MS_32 } = {}) {
  const ids = Array.from({ length: cameraCount }, (_, i) => `CAM-${String(i + 1).padStart(3, '0')}`);
  const sched = createCaptureScheduler32({ cameras: ids, stationPeriodMs });
  sched.start(0);
  if (viewer) sched.setViewer(viewer.id, true, viewer.fps, 0);
  const frames = Math.round(seconds * 1000 / tickMs);
  const hitsByFrame = [];
  const byCamera = {};
  let total = 0;
  for (let f = 0; f < frames; f++) {
    const now = f * tickMs;
    const id = sched.next(now, f, { hidden, fps });
    const again = sched.next(now, f, { hidden, fps });   // cùng khung render: không được chụp lần hai
    assert.equal(again, null, `khung ${f} chỉ tối đa một lần chụp`);
    if (!id) continue;
    total++;
    byCamera[id] = (byCamera[id] || 0) + 1;
    hitsByFrame.push(f);
  }
  for (let i = 1; i < hitsByFrame.length; i++) assert.ok(hitsByFrame[i] > hitsByFrame[i - 1], 'mỗi khung tối đa một lần chụp');
  return { total, byCamera, hitsByFrame, sched };
}

test('scheduler: 60 s, 10 camera, không ai xem → ~120 lần chụp (±10 %), trải đều, không 2 lần một khung', () => {
  const r = simulateScheduler({ seconds: 60, cameraCount: 10 });
  const expected = 10 * (60 / 5);   // 120
  assert.ok(r.total >= expected * 0.9 && r.total <= expected * 1.1, `tổng ${r.total} phải trong ±10 % của ${expected}`);
  assert.equal(r.total, 120);
  for (let i = 0; i < 10; i++) {
    const id = `CAM-${String(i + 1).padStart(3, '0')}`;
    assert.equal(r.byCamera[id], 12, `${id} đúng 12 khung/60 s`);
  }
  assert.equal(new Set(r.hitsByFrame).size, r.hitsByFrame.length);
});

test('scheduler: 1 camera đang xem 2 fps → cộng thêm ~120 lần chụp trong 60 s', () => {
  const base = simulateScheduler({ seconds: 60, cameraCount: 10 });
  const viewed = simulateScheduler({ seconds: 60, cameraCount: 10, viewer: { id: 'CAM-001', fps: 2 } });
  const extra = viewed.total - base.total;
  assert.ok(extra >= 120 * 0.9 && extra <= 120 * 1.1, `phần cộng thêm ${extra} phải trong ±10 % của 120`);
  assert.equal(extra, 120);
  assert.equal(viewed.byCamera['CAM-001'], base.byCamera['CAM-001'] + 120);
});

test('scheduler: nhiều camera cùng đến hạn vẫn tối đa 1 lần chụp mỗi khung render', () => {
  // Chu kỳ trạm nhỏ (100 ms) với 10 camera: 10 khe 10 ms < 16,7 ms nên có lúc nhiều camera đến hạn trong một khung.
  const r = simulateScheduler({ seconds: 2, cameraCount: 10, tickMs: 1000 / 60, stationPeriodMs: 100 });
  assert.ok(r.total > 0);
  assert.equal(r.total, r.hitsByFrame.length, 'mỗi lần chụp một khung riêng');
  assert.ok(r.total <= Math.round(2 * 1000 / (1000 / 60)), 'không vượt số khung render');
});

test('scheduler: tab ẩn chỉ còn lịch trạm và nhịp giảm ×4; camera đang xem không chụp khi ẩn', () => {
  const visible = simulateScheduler({ seconds: 60, cameraCount: 10 });
  const hidden = simulateScheduler({ seconds: 60, cameraCount: 10, hidden: true });
  const hiddenViewed = simulateScheduler({ seconds: 60, cameraCount: 10, hidden: true, viewer: { id: 'CAM-001', fps: 2 } });
  assert.ok(hidden.total <= Math.ceil(visible.total / 4) + 2, `ẩn ${hidden.total} phải giảm ~4 lần so với ${visible.total}`);
  assert.ok(hidden.total >= Math.floor(visible.total / 4) - 2, `ẩn ${hidden.total} không giảm quá 4 lần`);
  assert.equal(hiddenViewed.total, hidden.total, 'ẩn thì camera đang xem không tạo thêm lượt chụp');
});

test('scheduler: FPS tụt dưới ngưỡng thì giãn lịch; preset xem kẹp trong 2–5 fps', () => {
  const normal = simulateScheduler({ seconds: 60, cameraCount: 10 });
  const low = simulateScheduler({ seconds: 60, cameraCount: 10, fps: 12 });   // < 24 → giãn ×2
  assert.ok(low.total < normal.total * 0.75, `FPS thấp phải giãn lịch (${low.total} < ${normal.total})`);
  const sched = createCaptureScheduler32({ cameras: ['CAM-A', 'CAM-B'] });
  sched.start(0);
  sched.setViewer('CAM-A', true, 1, 0);    // dưới 2 → kẹp 2
  sched.setViewer('CAM-B', true, 9, 0);    // trên 5 → kẹp 5
  let a = 0, b = 0;
  for (let f = 0; f < 1000; f++) {   // 10 s, nhịp 10 ms
    const id = sched.next(f * 10, f);
    if (id === 'CAM-A') a++;
    if (id === 'CAM-B') b++;
  }
  // CAM-A: 2 fps × 10 s + vài lượt trạm; CAM-B: 5 fps × 10 s + vài lượt trạm.
  assert.ok(a >= 19 && a <= 24, `CAM-A kẹp 2 fps + lịch trạm trong 10 s: ${a}`);
  assert.ok(b >= 49 && b <= 56, `CAM-B kẹp 5 fps + lịch trạm trong 10 s: ${b}`);
});

test('M2-CAPTURE: nguồn không còn gọi toDataURL; worker dùng OffscreenCanvas.convertToBlob; có Blob + object URL và thu hồi', async () => {
  const dir = fileURLToPath(new URL('..', import.meta.url));
  const src = readFileSync(`${dir}camera-capture-32.js`, 'utf8');
  const worker = readFileSync(`${dir}camera-encode-worker-32.js`, 'utf8');
  assert.equal(/toDataURL\s*\(/.test(src), false, 'camera-capture-32.js còn gọi toDataURL');
  assert.equal(/toDataURL\s*\(/.test(worker), false, 'worker còn gọi toDataURL');
  assert.ok(/convertToBlob/.test(worker), 'worker phải dùng OffscreenCanvas.convertToBlob');
  assert.ok(/new Worker\(/.test(src) && /createObjectURL/.test(src) && /revokeObjectURL/.test(src), 'có Worker + object URL + thu hồi');

  const env = stubEnv();
  const prevDoc = globalThis.document;
  const origRevoke = URL.revokeObjectURL;
  const revoked = [];
  URL.revokeObjectURL = u => { revoked.push(u); if (origRevoke) origRevoke.call(URL, u); };
  globalThis.document = env.doc;
  try {
    const capture = createCameraCapture32({ renderer: env.renderer, scene: env.scene, THREE: env.THREE, cameras: [cam] });
    const f1 = await capture.captureFrame('CAM-HX-001');
    assert.ok(f1.url);
    const u1 = f1.url;
    const f2 = await capture.captureFrame('CAM-HX-001');
    const u2 = f2.url;
    const f3 = await capture.captureFrame('CAM-HX-001');
    const u3 = f3.url;
    assert.ok(revoked.includes(u1), 'URL của khung cũ bị thu hồi khi trượt khỏi latest/buffer');
    capture.dispose();
    assert.ok(revoked.includes(u2) && revoked.includes(u3), 'dispose thu hồi URL còn giữ');
  } finally {
    URL.revokeObjectURL = origRevoke;
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
  }
});
