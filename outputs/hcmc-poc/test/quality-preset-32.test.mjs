// M2-QUALITY — test logic thuần của preset Lite/High/auto, độ phân giải động (hysteresis)
// và chọn 600 xe gần nhất. Các hàm này không import lõi mô phỏng nên hash 31A không phụ thuộc preset.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  QUALITY_PRESET_32_VERSION, QUALITY_PRESETS_32, LEGACY_QUALITY_PRESET_32, QUALITY_STORAGE_KEY,
  AUTO_FPS_WINDOW_S, AUTO_LITE_BELOW_FPS, LITE_VEHICLE_LIMIT,
  activeQualityPreset32, activeQualityRuntime32, applyQualityDom32, classifyAdapter32,
  createAutoQualityMonitor32, createDynamicResolution32, createNearestVehicles32, decideAutoPreset32,
  normalizeQualityChoice, onQualityPresetChange32, readStoredQualityChoice32, rememberQualityChoice32,
  resetQualityPreset32, resolveQualityChoice32, resolveQualityPreset32, sampleAutoQuality32,
  selectNearestVehicles32, setActiveQualityPreset32, startQualityRuntime32
} from '../quality-preset-32.js';

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    dump: () => Object.fromEntries(map)
  };
}
function throwingStorage() {
  return {
    getItem() { throw new Error('storage bị chặn'); },
    setItem() { throw new Error('storage bị chặn'); }
  };
}
function feed(controller, seconds, fps, options) {
  const dt = 1 / fps;
  const frames = Math.round(seconds * fps);
  let last = null;
  for (let i = 0; i < frames; i++) last = controller.sample(dt, options);
  return last;
}
function feedUntilChange(controller, fps, maxSeconds = 20, options) {
  const dt = 1 / fps;
  const maxFrames = Math.round(maxSeconds * fps);
  for (let i = 0; i < maxFrames; i++) {
    const result = controller.sample(dt, options);
    if (result.changed) return { ...result, frames: i + 1, seconds: (i + 1) * dt };
  }
  return null;
}

test('preset Lite/High có đúng cờ và ngân sách theo brief', () => {
  assert.equal(QUALITY_PRESET_32_VERSION, 'quality-preset-32a');
  const lite = QUALITY_PRESETS_32.lite, high = QUALITY_PRESETS_32.high;
  assert.equal(lite.maxDevicePixelRatio, 1);
  assert.equal(lite.pixelRatioMin, 0.6);
  assert.equal(lite.pixelRatioMax, 0.75);
  assert.equal(lite.gtao, false);
  assert.equal(lite.shadows, false);
  assert.equal(lite.rainCanvas, false);
  assert.equal(lite.maxVehicles, LITE_VEHICLE_LIMIT);
  assert.equal(LITE_VEHICLE_LIMIT, 600);
  assert.ok(lite.treeLodScale < high.treeLodScale && lite.detailLodScale < high.detailLodScale);
  assert.equal(high.maxDevicePixelRatio, 1.5);
  assert.equal(high.pixelRatioMax, 1.5);
  assert.equal(high.gtao, true);
  assert.equal(high.shadows, true);
  assert.equal(high.rainCanvas, true);
  assert.equal(high.maxVehicles, Infinity);
  assert.equal(high.treeLodScale, 1);
  assert.equal(high.detailLodScale, 1);
  // Hồ sơ cũ không bị cắt trần xe / LOD / bóng / mưa.
  assert.equal(LEGACY_QUALITY_PRESET_32.maxVehicles, Infinity);
  assert.equal(LEGACY_QUALITY_PRESET_32.shadows, true);
  assert.equal(LEGACY_QUALITY_PRESET_32.rainCanvas, true);
  assert.equal(LEGACY_QUALITY_PRESET_32.treeLodScale, 1);
});

test('chuẩn hoá lựa chọn và tên quality cũ', () => {
  assert.equal(normalizeQualityChoice('lite'), 'lite');
  assert.equal(normalizeQualityChoice('high'), 'high');
  assert.equal(normalizeQualityChoice('auto'), 'auto');
  assert.equal(normalizeQualityChoice('presentation'), null);
  assert.equal(normalizeQualityChoice(''), null);
});

test('chọn preset: URL > mode lite > localStorage > auto; lưu lựa chọn có bọc try/catch', () => {
  const empty = memoryStorage();
  assert.deepEqual(resolveQualityChoice32({ search: '', storage: empty }), {
    mode: 'preset', choice: 'auto', legacy: null, source: 'default'
  });
  assert.equal(empty.getItem(QUALITY_STORAGE_KEY), null);

  const storedLite = memoryStorage({ [QUALITY_STORAGE_KEY]: 'lite' });
  assert.equal(resolveQualityChoice32({ search: '', storage: storedLite }).choice, 'lite');
  assert.equal(resolveQualityChoice32({ search: '', storage: storedLite }).source, 'storage');

  // URL thắng localStorage và ghi lại lựa chọn mới.
  const stored = memoryStorage({ [QUALITY_STORAGE_KEY]: 'high' });
  const fromUrl = resolveQualityChoice32({ search: '?quality=lite', storage: stored });
  assert.equal(fromUrl.choice, 'lite');
  assert.equal(fromUrl.source, 'url');
  assert.equal(readStoredQualityChoice32(stored), 'lite');
  assert.equal(rememberQualityChoice32('high', stored), true);
  assert.equal(readStoredQualityChoice32(stored), 'high');
  assert.equal(rememberQualityChoice32('khong-hop-le', stored), false);

  // quality=auto cũng được lưu.
  const autoStore = memoryStorage();
  assert.equal(resolveQualityChoice32({ search: '?quality=auto', storage: autoStore }).choice, 'auto');
  assert.equal(readStoredQualityChoice32(autoStore), 'auto');

  // Tên cũ giữ đường legacy, không ghi đè localStorage.
  const legacyStore = memoryStorage({ [QUALITY_STORAGE_KEY]: 'lite' });
  const legacy = resolveQualityChoice32({ search: '?quality=presentation', storage: legacyStore });
  assert.deepEqual(legacy, { mode: 'legacy', choice: null, legacy: 'presentation', source: 'url' });
  assert.equal(readStoredQualityChoice32(legacyStore), 'lite');

  // mode=lite thắng quality đã lưu khi URL không có quality.
  assert.equal(resolveQualityChoice32({ search: '?mode=lite', storage: storedLite, mode: 'lite' }).choice, 'lite');
  assert.equal(resolveQualityChoice32({ search: '?mode=lite', storage: memoryStorage({ [QUALITY_STORAGE_KEY]: 'high' }), mode: 'lite' }).source, 'mode');
  // Giá trị URL lạ bị bỏ qua.
  assert.equal(resolveQualityChoice32({ search: '?quality=ultra', storage: storedLite }).choice, 'lite');

  // localStorage lỗi không làm hỏng khởi động.
  assert.equal(resolveQualityChoice32({ search: '', storage: throwingStorage() }).choice, 'auto');
  assert.equal(rememberQualityChoice32('lite', throwingStorage()), false);
  assert.equal(readStoredQualityChoice32(throwingStorage()), null);
});

test('phân loại adapter: iGPU, phần mềm, GPU rời, không rõ', () => {
  assert.equal(classifyAdapter32('Intel(R) UHD Graphics 620'), 'integrated');
  assert.equal(classifyAdapter32('ANGLE (Intel, Intel(R) HD Graphics 520 Direct3D11 vs_5_0 ps_5_0)'), 'integrated');
  assert.equal(classifyAdapter32('AMD Radeon(TM) Graphics'), 'integrated');
  assert.equal(classifyAdapter32('Apple M2'), 'integrated');
  assert.equal(classifyAdapter32('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)'), 'software');
  assert.equal(classifyAdapter32('llvmpipe (LLVM 15.0.7, 256 bits)'), 'software');
  assert.equal(classifyAdapter32('NVIDIA GeForce RTX 3060/PCIe/SSE2'), 'discrete');
  assert.equal(classifyAdapter32('AMD Radeon RX 6600'), 'discrete');
  assert.equal(classifyAdapter32('Intel Arc A770'), 'discrete');
  assert.equal(classifyAdapter32('nvidia rtx 4090', { fallback: true }), 'software');
  assert.equal(classifyAdapter32(''), 'unknown');
  assert.equal(classifyAdapter32('GPU bí ẩn'), 'unknown');
});

test('resolveQualityPreset32: rõ lite/high, legacy, auto theo adapter', () => {
  const lite = resolveQualityPreset32({ qualityChoice: { mode: 'preset', choice: 'lite', source: 'url' } });
  assert.deepEqual(lite, { presetId: 'lite', profileName: 'lite', resolvedBy: 'url', pendingAuto: false });
  const high = resolveQualityPreset32({ qualityChoice: { mode: 'preset', choice: 'high', source: 'storage' } });
  assert.deepEqual(high, { presetId: 'high', profileName: 'high', resolvedBy: 'storage', pendingAuto: false });
  const legacy = resolveQualityPreset32({ qualityChoice: { mode: 'legacy', legacy: 'presentation', source: 'url' } });
  assert.deepEqual(legacy, { presetId: 'legacy', profileName: 'presentation', resolvedBy: 'legacy', pendingAuto: false });

  const autoChoice = { mode: 'preset', choice: 'auto', source: 'default' };
  assert.deepEqual(resolveQualityPreset32({ qualityChoice: autoChoice, adapterClass: 'integrated' }),
    { presetId: 'lite', profileName: 'lite', resolvedBy: 'auto-adapter', pendingAuto: false });
  assert.deepEqual(resolveQualityPreset32({ qualityChoice: autoChoice, adapterClass: 'software' }),
    { presetId: 'lite', profileName: 'lite', resolvedBy: 'auto-adapter', pendingAuto: false });
  assert.deepEqual(resolveQualityPreset32({ qualityChoice: autoChoice, adapterClass: 'discrete' }),
    { presetId: 'high', profileName: 'high', resolvedBy: 'auto-pending-fps', pendingAuto: true });
  assert.deepEqual(resolveQualityPreset32({ qualityChoice: autoChoice, adapterClass: 'unknown' }),
    { presetId: 'high', profileName: 'high', resolvedBy: 'auto-pending-fps', pendingAuto: true });
});

test('auto: iGPU/phần mềm → Lite ngay; GPU rời/không rõ đo FPS 5 giây đầu', () => {
  assert.equal(AUTO_FPS_WINDOW_S, 5);
  assert.ok(AUTO_LITE_BELOW_FPS < 30, 'ngưỡng Lite phải dưới trần 30 FPS của app=smart');
  assert.equal(decideAutoPreset32({ adapterClass: 'integrated', fps: 120, measuredS: 5 }), 'lite');
  assert.equal(decideAutoPreset32({ adapterClass: 'software', fps: 120, measuredS: 5 }), 'lite');
  assert.equal(decideAutoPreset32({ adapterClass: 'discrete', fps: 25, measuredS: 5 }), 'lite');
  assert.equal(decideAutoPreset32({ adapterClass: 'discrete', fps: 25, measuredS: 4.9 }), 'high');
  assert.equal(decideAutoPreset32({ adapterClass: 'discrete', fps: 30, measuredS: 5 }), 'high');
  assert.equal(decideAutoPreset32({ adapterClass: 'discrete', fps: 60, measuredS: 5 }), 'high');

  // Monitor tắt không bao giờ chốt.
  const off = createAutoQualityMonitor32({ enabled: false, adapterClass: 'discrete' });
  assert.equal(off.sample(1), null);
  assert.equal(off.decided, false);

  // Đủ 5 giây, FPS thấp → lite; chỉ chốt một lần.
  const low = createAutoQualityMonitor32({ enabled: true, adapterClass: 'discrete' });
  for (let i = 0; i < 99; i++) assert.equal(low.sample(0.05), null);
  const lowDecision = low.sample(0.05);
  assert.equal(lowDecision.presetId, 'lite');
  assert.ok(Math.abs(lowDecision.fps - 20) < 1e-6);
  assert.equal(lowDecision.reason, 'fps');
  assert.equal(low.sample(0.05), null);

  // Đủ 5 giây, FPS cao → high.
  const ok = createAutoQualityMonitor32({ enabled: true, adapterClass: 'discrete' });
  let highDecision = null;
  for (let i = 0; i < 300; i++) highDecision = ok.sample(1 / 60);
  assert.equal(highDecision.presetId, 'high');
  assert.ok(Math.abs(highDecision.fps - 60) < 1e-6);
});

test('độ phân giải động: hysteresis hạ/nâng, vùng chết, cooldown, kẹp biên', () => {
  const make = (over = {}) => createDynamicResolution32({
    min: 0.6, max: 0.75, initial: 0.75, lowFps: 26, highFps: 34,
    windowS: 1, lowSustainS: 1, highSustainS: 1,
    cooldownDownS: 2, cooldownUpS: 3, stepDown: 0.05, stepUp: 0.05, quantum: 0.05, ...over
  });

  // FPS thấp ngắn (chưa đủ cửa sổ + duy trì) chưa hạ; đủ ~2 giây mới hạ một bậc.
  const c = make();
  feed(c, 1.5, 20);
  assert.equal(c.ratio, 0.75, 'chưa đủ hysteresis: không hạ sớm');
  const firstDrop = feedUntilChange(c, 20, 5);
  assert.ok(firstDrop && firstDrop.direction === 'down' && firstDrop.ratio === 0.7, JSON.stringify(firstDrop));
  const firstDropAt = 1.5 + firstDrop.seconds;
  assert.ok(firstDropAt >= 1.9 && firstDropAt <= 2.1, `hạ ở ${firstDropAt}s`);

  // Cooldown 2 s: sau khi hạ không hạ ngay lập tức; hết cooldown mới hạ tiếp; kẹp ở 0.6.
  const secondDrop = feedUntilChange(c, 20, 5);
  assert.ok(secondDrop && secondDrop.ratio === 0.65 && secondDrop.seconds >= 1.9, JSON.stringify(secondDrop));
  feed(c, 15, 20);
  assert.equal(c.ratio, 0.6, 'không hạ dưới biên min');

  // Vùng chết giữa lowFps..highFps: không hạ, không nâng.
  const dead = make({ initial: 0.65 });
  feed(dead, 12, 30);
  assert.equal(dead.ratio, 0.65, 'FPS trong vùng chết không đổi độ phân giải');

  // Nâng: cần đủ hysteresis rồi mới nâng; cooldown nâng chặn nâng liên tiếp; allowUp=false không nâng.
  const up = make({ initial: 0.6 });
  feed(up, 1.5, 60);
  assert.equal(up.ratio, 0.6, 'nâng sớm khi chưa đủ hysteresis');
  const firstUp = feedUntilChange(up, 60, 5);
  assert.ok(firstUp && firstUp.direction === 'up' && firstUp.ratio === 0.65, JSON.stringify(firstUp));
  const firstUpAt = 1.5 + firstUp.seconds;
  assert.ok(firstUpAt >= 1.9 && firstUpAt <= 2.1, `nâng ở ${firstUpAt}s`);
  // Trong cooldown nâng (3 s) không được đổi tiếp.
  feed(up, 2.5, 60);
  assert.equal(up.ratio, 0.65, 'cooldown nâng phải chặn đổi liên tiếp');
  const secondUp = feedUntilChange(up, 60, 5);
  assert.ok(secondUp && secondUp.ratio === 0.7, JSON.stringify(secondUp));

  const blocked = make({ initial: 0.6 });
  feed(blocked, 8, 120, { allowUp: false });
  assert.equal(blocked.ratio, 0.6, 'allowUp=false (đang kéo camera) không nâng');

  // Đảo ngắn low/high không tích đủ thời gian duy trì → không đổi.
  const noisy = make({ initial: 0.75 });
  for (let k = 0; k < 6; k++) { feed(noisy, 1.5, 20); feed(noisy, 0.5, 60); }
  assert.equal(noisy.ratio, 0.75, 'dao động ngắn không gây đổi độ phân giải');

  // dt không hợp lệ bị bỏ qua.
  const invalid = make();
  assert.equal(invalid.sample(0).changed, false);
  assert.equal(invalid.sample(-1).changed, false);
  assert.equal(invalid.sample(NaN).changed, false);
  assert.equal(invalid.ratio, 0.75);

  // reset() trả về trạng thái ban đầu.
  c.reset();
  assert.equal(c.ratio, 0.75);
  assert.equal(c.cooldown, 0);
});

test('chọn 600 xe gần nhất: so khớp tham chiếu, thứ tự tất định, ít hơn giới hạn', () => {
  const candidates = [];
  for (let i = 0; i < 2000; i++) {
    // Có nhiều khoảng cách trùng nhau để kiểm tie-break theo chỉ số.
    candidates.push({ index: i, distance: (i * 73) % 1500 });
  }
  const reference = candidates.slice()
    .sort((a, b) => a.distance - b.distance || a.index - b.index)
    .slice(0, LITE_VEHICLE_LIMIT);
  const selected = selectNearestVehicles32(candidates);
  assert.equal(selected.length, 600);
  assert.deepEqual(selected, reference);
  for (let k = 1; k < selected.length; k++) {
    const prev = selected[k - 1], cur = selected[k];
    assert.ok(prev.distance < cur.distance || (prev.distance === cur.distance && prev.index < cur.index));
  }
  // Mảng [index, distance] cũng nhận.
  const pairs = selectNearestVehicles32([[5, 1], [2, 1], [9, 0]], 2);
  assert.deepEqual(pairs, [{ index: 9, distance: 0 }, { index: 2, distance: 1 }]);
  // Ít hơn giới hạn → trả đủ, vẫn sắp xếp.
  const small = selectNearestVehicles32([{ index: 3, distance: 4 }, { index: 1, distance: 2 }], 600);
  assert.deepEqual(small, [{ index: 1, distance: 2 }, { index: 3, distance: 4 }]);
  // Giới hạn 0 → rỗng.
  assert.deepEqual(selectNearestVehicles32(candidates, 0), []);
});

test('collector tối đa N: streaming khớp select, worstDistance, bỏ giá trị không hữu hạn', () => {
  const collector = createNearestVehicles32(5);
  const input = [
    [10, 50], [11, 10], [12, 30], [13, 20], [14, 40], [15, 5], [16, 25], [17, 15]
  ];
  for (const [index, distance] of input) collector.consider(index, distance);
  assert.equal(collector.size, 5);
  assert.equal(collector.full, true);
  const entries = collector.entries();
  const expected = input.map(([index, distance]) => ({ index, distance }))
    .sort((a, b) => a.distance - b.distance || a.index - b.index).slice(0, 5);
  assert.deepEqual(entries, expected);
  assert.deepEqual([...collector.orderedIndices()], expected.map(item => item.index));
  assert.equal(collector.worstDistance, Math.max(...entries.map(item => item.distance)));

  const invalid = createNearestVehicles32(2);
  invalid.consider(1, Infinity);
  invalid.consider(2, NaN);
  invalid.consider(3, 4);
  assert.equal(invalid.size, 1);
  assert.equal(invalid.worstDistance, Infinity);
  invalid.reset();
  assert.equal(invalid.size, 0);
  // Collector lớn 600 khớp hàm thuần trên cùng dữ liệu.
  const big = createNearestVehicles32(LITE_VEHICLE_LIMIT);
  const candidates = [];
  for (let i = 0; i < 1500; i++) { const d = ((i * 97) % 777); candidates.push({ index: i, distance: d }); big.consider(i, d); }
  assert.deepEqual(big.entries(), selectNearestVehicles32(candidates, LITE_VEHICLE_LIMIT));
});

test('áp DOM: Lite ẩn hẳn canvas mưa, High bật lại; không ném lỗi khi thiếu DOM', () => {
  const el = { hidden: false, style: { display: 'block' }, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
  const doc = { body: { dataset: {} }, getElementById: id => (id === 'rainFx' ? el : null) };
  assert.equal(applyQualityDom32(doc, QUALITY_PRESETS_32.lite), true);
  assert.equal(doc.body.dataset.qualityPreset, 'lite');
  assert.equal(doc.body.dataset.rainCanvas, 'off');
  assert.equal(el.hidden, true);
  assert.equal(el.style.display, 'none');
  assert.equal(el.attrs['aria-hidden'], 'true');
  assert.equal(applyQualityDom32(doc, QUALITY_PRESETS_32.high), true);
  assert.equal(doc.body.dataset.qualityPreset, 'high');
  assert.equal(doc.body.dataset.rainCanvas, 'on');
  assert.equal(el.hidden, false);
  assert.equal(el.style.display, '');
  assert.equal(applyQualityDom32(null, QUALITY_PRESETS_32.lite), false);
  const broken = { body: { get dataset() { throw new Error('hỏng'); } }, getElementById() { throw new Error('hỏng'); } };
  assert.equal(applyQualityDom32(broken, QUALITY_PRESETS_32.lite), false);
});

test('trạng thái preset chạy chung: listener, legacy, auto chuyển Lite sau 5 giây FPS thấp', () => {
  resetQualityPreset32();
  try {
    assert.equal(activeQualityPreset32().id, 'high');
    const events = [];
    const off = onQualityPresetChange32(preset => events.push(preset.id));
    const started = startQualityRuntime32({
      presetId: 'lite', choice: 'lite', source: 'url', resolvedBy: 'url', adapterClass: 'discrete'
    });
    assert.equal(started.id, 'lite');
    assert.equal(activeQualityPreset32().id, 'lite');
    assert.equal(activeQualityRuntime32().choice, 'lite');
    assert.deepEqual(events, ['lite']);

    setActiveQualityPreset32('high');
    assert.equal(activeQualityPreset32().id, 'high');
    assert.deepEqual(events, ['lite', 'high']);

    // Giá trị cũ: không cắt xe/LOD/bóng/mưa.
    setActiveQualityPreset32('legacy');
    const legacy = activeQualityPreset32();
    assert.equal(legacy.id, 'legacy');
    assert.equal(legacy.maxVehicles, Infinity);
    assert.equal(legacy.treeLodScale, 1);
    assert.equal(legacy.detailLodScale, 1);
    assert.equal(legacy.shadows, true);
    assert.equal(legacy.rainCanvas, true);
    off();
    setActiveQualityPreset32('lite');
    assert.deepEqual(events, ['lite', 'high', 'legacy'], 'sau khi hủy listener không nhận thêm');

    // auto chờ đo FPS: GPU rời, 5 giây đầu FPS ~20 < 26 → tự hạ Lite.
    resetQualityPreset32();
    startQualityRuntime32({
      presetId: 'high', choice: 'auto', source: 'default', resolvedBy: 'auto-pending-fps',
      adapterClass: 'discrete', pendingAuto: true
    });
    assert.equal(activeQualityPreset32().id, 'high');
    assert.equal(activeQualityRuntime32().pendingAuto, true);
    let decision = null;
    for (let i = 0; i < 100; i++) decision = sampleAutoQuality32(0.05);
    assert.ok(decision && decision.presetId === 'lite', JSON.stringify(decision));
    assert.equal(activeQualityPreset32().id, 'lite');
    assert.equal(activeQualityRuntime32().resolvedBy, 'auto-fps');
    assert.equal(activeQualityRuntime32().pendingAuto, false);
    assert.ok(Math.abs(activeQualityRuntime32().autoFps - 20) < 1e-6);
    assert.equal(sampleAutoQuality32(0.05), null, 'auto chỉ chốt một lần');

    // auto chờ đo FPS nhưng FPS cao → giữ High.
    resetQualityPreset32();
    startQualityRuntime32({
      presetId: 'high', choice: 'auto', source: 'default', resolvedBy: 'auto-pending-fps',
      adapterClass: 'unknown', pendingAuto: true
    });
    let okDecision = null;
    for (let i = 0; i < 300; i++) okDecision = sampleAutoQuality32(1 / 60);
    assert.ok(okDecision && okDecision.presetId === 'high', JSON.stringify(okDecision));
    assert.equal(activeQualityPreset32().id, 'high');
    assert.equal(activeQualityRuntime32().pendingAuto, false);
    assert.equal(activeQualityRuntime32().resolvedBy, 'auto-fps');
  } finally {
    resetQualityPreset32();
  }
});
