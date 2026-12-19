// M2-QUALITY · preset chất lượng hiển thị 3D (Lite/High + tự chọn auto).
// Thuần JS, chạy được trong Node (test) và trình duyệt. Module chỉ quyết định cách vẽ:
// DPR/độ phân giải động, hiệu ứng hậu kỳ, bóng, mưa canvas, trần xe vẽ và LOD.
// Không import hay chạm vào lõi mô phỏng (city-traffic-sim-31.js): số xe, tốc độ,
// luật đèn và vi phạm giữ nguyên theo preset; hash 31A c05ce91e không phụ thuộc preset.

export const QUALITY_PRESET_32_VERSION = 'quality-preset-32a';

export const QUALITY_URL_PARAM = 'quality';
export const QUALITY_STORAGE_KEY = 'citylab.32.quality';
export const QUALITY_CHOICES = Object.freeze(['lite', 'high', 'auto']);
export const LEGACY_QUALITY_NAMES = Object.freeze(['performance', 'balanced', 'presentation']);

// auto: đo FPS trung bình trong 5 giây đầu. Ở app=smart vòng vẽ tự trần 30 FPS nên ngưỡng
// hạ Lite phải thấp hơn trần đó một khoảng (26) để máy khoẻ không bị hạ nhầm vì trần FPS.
export const AUTO_FPS_WINDOW_S = 5;
export const AUTO_LITE_BELOW_FPS = 26;

export const LITE_VEHICLE_LIMIT = 600;

export const QUALITY_PRESETS_32 = Object.freeze({
  lite: Object.freeze({
    id: 'lite', label: 'Lite',
    maxDevicePixelRatio: 1,
    pixelRatioMin: 0.6, pixelRatioMax: 0.75,
    pixelStepDown: 0.05, pixelStepUp: 0.05,
    targetLowFps: 26, targetHighFps: 34,
    gtao: false, temporalAA: false, bloom: false,
    shadows: false, rainCanvas: false,
    maxVehicles: LITE_VEHICLE_LIMIT, farVehicles: 'skip',
    treeLodScale: 0.5, detailLodScale: 0.35
  }),
  high: Object.freeze({
    id: 'high', label: 'High',
    maxDevicePixelRatio: 1.5,
    pixelRatioMin: 1.0, pixelRatioMax: 1.5,
    pixelStepDown: 0.12, pixelStepUp: 0.08,
    targetLowFps: 40, targetHighFps: 52,
    gtao: true, temporalAA: true, bloom: true,
    shadows: true, rainCanvas: true,
    maxVehicles: Infinity, farVehicles: 'full',
    treeLodScale: 1, detailLodScale: 1
  })
});

// Giá trị quality cũ (performance/balanced/presentation) giữ hồ sơ pipeline cũ;
// các cờ ngoài pipeline (trần xe, LOD, mưa, bóng) giữ nguyên như trước.
export const LEGACY_QUALITY_PRESET_32 = Object.freeze({
  id: 'legacy', label: 'Legacy',
  maxDevicePixelRatio: 1.5,
  pixelRatioMin: null, pixelRatioMax: null,
  pixelStepDown: 0.12, pixelStepUp: 0.08,
  targetLowFps: null, targetHighFps: null,
  gtao: null, temporalAA: null, bloom: null,
  shadows: true, rainCanvas: true,
  maxVehicles: Infinity, farVehicles: 'full',
  treeLodScale: 1, detailLodScale: 1
});

export function safeStorage32() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

export function normalizeQualityChoice(value) {
  return QUALITY_CHOICES.includes(value) ? value : null;
}

export function isLegacyQuality(value) {
  return LEGACY_QUALITY_NAMES.includes(value);
}

export function readStoredQualityChoice32(storage = safeStorage32()) {
  try { return normalizeQualityChoice(storage?.getItem?.(QUALITY_STORAGE_KEY)); } catch { return null; }
}

export function rememberQualityChoice32(choice, storage = safeStorage32()) {
  const normalized = normalizeQualityChoice(choice);
  if (!normalized) return false;
  try { storage?.setItem?.(QUALITY_STORAGE_KEY, normalized); return true; } catch { return false; }
}

// URL (&quality=) > mode lite > localStorage > mặc định auto.
// Giá trị cũ performance/balanced/presentation trả mode:'legacy' để giữ hồ sơ cũ.
export function resolveQualityChoice32({
  search = '', storage = safeStorage32(), mode = null, remember = true
} = {}) {
  let fromUrl = null;
  try { fromUrl = new URLSearchParams(search).get(QUALITY_URL_PARAM); } catch { fromUrl = null; }
  if (isLegacyQuality(fromUrl)) return { mode: 'legacy', choice: null, legacy: fromUrl, source: 'url' };
  const urlChoice = normalizeQualityChoice(fromUrl);
  if (urlChoice) {
    if (remember) rememberQualityChoice32(urlChoice, storage);
    return { mode: 'preset', choice: urlChoice, legacy: null, source: 'url' };
  }
  if (mode === 'lite') return { mode: 'preset', choice: 'lite', legacy: null, source: 'mode' };
  const stored = readStoredQualityChoice32(storage);
  if (stored) return { mode: 'preset', choice: stored, legacy: null, source: 'storage' };
  return { mode: 'preset', choice: 'auto', legacy: null, source: 'default' };
}

const SOFTWARE_ADAPTER_RE = /swiftshader|llvmpipe|softpipe|software|basic render|microsoft basic|mesa offscreen|lavapipe|warp/i;
const DISCRETE_ADAPTER_RE = /nvidia|geforce|rtx|gtx|quadro|titan|radeon\s+(?:rx|pro|vii|r9|r7|hd\s*[5-9]\d{3})|\brx\s*\d{3,4}\b|intel\s+arc|arc\s+[ab]\d/i;
const INTEGRATED_ADAPTER_RE = /intel|uhd|iris|hd graphics|radeon(?:\(tm\))?\s+graphics|radeon\s+vega|vega\s*\d+|\bapu\b|mali|adreno|powervr|qualcomm|apple\s+m\d|apple\s+gpu/i;

// Phân loại adapter từ chuỗi mô tả (WebGPU adapter.info hoặc WEBGL_debug_renderer_info).
export function classifyAdapter32(descriptor = '', { fallback = false } = {}) {
  if (fallback) return 'software';
  const text = String(descriptor || '').trim();
  if (!text) return 'unknown';
  if (SOFTWARE_ADAPTER_RE.test(text)) return 'software';
  if (DISCRETE_ADAPTER_RE.test(text)) return 'discrete';
  if (INTEGRATED_ADAPTER_RE.test(text)) return 'integrated';
  return 'unknown';
}

export function decideAutoPreset32({
  adapterClass = 'unknown', fps = Infinity, measuredS = AUTO_FPS_WINDOW_S, threshold = AUTO_LITE_BELOW_FPS
} = {}) {
  if (adapterClass === 'integrated' || adapterClass === 'software') return 'lite';
  if (measuredS >= AUTO_FPS_WINDOW_S && Number.isFinite(fps) && fps < threshold) return 'lite';
  return 'high';
}

export function resolveQualityPreset32({ qualityChoice = null, adapterClass = 'unknown' } = {}) {
  if (!qualityChoice) return { presetId: 'high', profileName: 'high', resolvedBy: 'default', pendingAuto: false };
  if (qualityChoice.mode === 'legacy') {
    return { presetId: 'legacy', profileName: qualityChoice.legacy, resolvedBy: 'legacy', pendingAuto: false };
  }
  const choice = qualityChoice.choice;
  const source = qualityChoice.source || 'default';
  if (choice === 'lite') return { presetId: 'lite', profileName: 'lite', resolvedBy: source, pendingAuto: false };
  if (choice === 'high') return { presetId: 'high', profileName: 'high', resolvedBy: source, pendingAuto: false };
  if (adapterClass === 'integrated' || adapterClass === 'software') {
    return { presetId: 'lite', profileName: 'lite', resolvedBy: 'auto-adapter', pendingAuto: false };
  }
  return { presetId: 'high', profileName: 'high', resolvedBy: 'auto-pending-fps', pendingAuto: true };
}

// Đồng hồ đo FPS 5 giây đầu cho auto (chỉ định một lần).
export function createAutoQualityMonitor32({
  enabled = false, adapterClass = 'unknown', windowS = AUTO_FPS_WINDOW_S, threshold = AUTO_LITE_BELOW_FPS
} = {}) {
  let elapsed = 0, frames = 0, decision = null;
  return {
    get enabled() { return enabled; },
    get elapsedS() { return elapsed; },
    get decided() { return decision !== null; },
    get decision() { return decision; },
    sample(dt) {
      if (!enabled || decision) return null;
      const step = Number(dt);
      if (!Number.isFinite(step) || step <= 0) return null;
      elapsed += step;
      frames++;
      if (elapsed < windowS - 1e-9) return null;
      const fps = frames / elapsed;
      const presetId = decideAutoPreset32({ adapterClass, fps, measuredS: windowS, threshold });
      const adapterLite = adapterClass === 'integrated' || adapterClass === 'software';
      decision = { presetId, fps, elapsedS: elapsed, reason: adapterLite ? 'adapter' : 'fps' };
      return decision;
    }
  };
}

// Độ phân giải động theo FPS trượt, có hysteresis:
// - cửa sổ FPS trượt dài windowS (không đổi theo từng khung đơn lẻ);
// - hạ khi FPS < lowFps liên tục lowSustainS, nâng khi FPS > highFps liên tục highSustainS;
// - khoảng giữa lowFps..highFps là vùng chết, không đổi;
// - cooldown sau mỗi lần đổi (hạ/nâng khác nhau) chống dao động lên xuống liên tiếp.
// Giá trị trả về của sample(): { changed, ratio, fps, direction }.
export function createDynamicResolution32(options = {}) {
  const toNumber = (value, fallback) => { const n = Number(value); return Number.isFinite(n) ? n : fallback; };
  const lo = Math.max(0.05, toNumber(options.min, 0.6));
  const hi = Math.max(lo, toNumber(options.max, 0.75));
  const quantum = Math.max(0.01, toNumber(options.quantum, 0.05));
  const lowFps = toNumber(options.lowFps, 26);
  const highFps = Math.max(lowFps + 1, toNumber(options.highFps, 34));
  const windowS = Math.max(0.05, toNumber(options.windowS, 1));
  const lowSustainS = Math.max(0, toNumber(options.lowSustainS, windowS));
  const highSustainS = Math.max(0, toNumber(options.highSustainS, windowS));
  const cooldownDownS = Math.max(0, toNumber(options.cooldownDownS, 2));
  const cooldownUpS = Math.max(0, toNumber(options.cooldownUpS, 3));
  const stepDown = Math.max(quantum, toNumber(options.stepDown, 0.05));
  const stepUp = Math.max(quantum, toNumber(options.stepUp, 0.05));
  const snap = value => {
    const clamped = Math.max(lo, Math.min(hi, value));
    return Math.round(Math.round(clamped / quantum) * quantum * 1e6) / 1e6;
  };
  const initial = snap(toNumber(options.initial, hi));
  let ratio = initial;
  let fps = 60, cooldown = 0, lowDwell = 0, highDwell = 0;
  const frames = [];
  let span = 0;
  const clearDwell = () => { lowDwell = 0; highDwell = 0; };

  function sample(dt, { allowUp = true } = {}) {
    const step = Number(dt);
    if (!Number.isFinite(step) || step <= 0) return { changed: false, ratio, fps, direction: null };
    frames.push(step);
    span += step;
    // Cửa sổ trượt: bỏ khung cũ nhất khi tổng thời gian vẫn ≥ windowS sau khi bỏ.
    while (frames.length > 0 && span - frames[0] >= windowS - 1e-9) span -= frames.shift();
    cooldown = Math.max(0, cooldown - step);
    let changed = false, direction = null;
    if (span >= windowS - 1e-9) {
      fps = frames.length / span;
      if (ratio > lo + 1e-9 && fps < lowFps) { lowDwell += step; highDwell = 0; }
      else if (ratio < hi - 1e-9 && fps > highFps && allowUp) { highDwell += step; lowDwell = 0; }
      else clearDwell();
      if (cooldown <= 0) {
        if (ratio > lo + 1e-9 && lowDwell >= lowSustainS - 1e-9) {
          const next = snap(Math.max(lo, ratio - stepDown));
          if (next < ratio - 1e-9) {
            ratio = next; clearDwell(); cooldown = cooldownDownS; changed = true; direction = 'down';
          }
        } else if (ratio < hi - 1e-9 && highDwell >= highSustainS - 1e-9 && allowUp) {
          const next = snap(Math.min(hi, ratio + stepUp));
          if (next > ratio + 1e-9) {
            ratio = next; clearDwell(); cooldown = cooldownUpS; changed = true; direction = 'up';
          }
        }
      }
    }
    return { changed, ratio, fps, direction };
  }

  return {
    get ratio() { return ratio; },
    get fps() { return fps; },
    get min() { return lo; },
    get max() { return hi; },
    get cooldown() { return cooldown; },
    get lowDwell() { return lowDwell; },
    get highDwell() { return highDwell; },
    get windowSamples() { return frames.length; },
    sample,
    reset() { ratio = initial; fps = 60; cooldown = 0; clearDwell(); frames.length = 0; span = 0; }
  };
}

// Bộ chọn tối đa `limit` xe gần nhất bằng max-heap kích thước cố định (O(n log limit), không cấp phát theo n).
// distance chỉ cần là đại lượng đơn điệu theo khoảng cách (browser dùng bình phương khoảng cách).
// Hòa khoảng cách → chỉ số nhỏ hơn đứng trước để kết quả tất định.
export function createNearestVehicles32(limit = LITE_VEHICLE_LIMIT) {
  const numeric = Number(limit);
  const cap = Math.max(0, Math.floor(Number.isFinite(numeric) ? numeric : LITE_VEHICLE_LIMIT));
  const indices = new Int32Array(cap);
  const distances = new Float64Array(cap);
  let size = 0;
  const worse = (iA, dA, iB, dB) => dA > dB || (dA === dB && iA > iB);
  const swap = (a, b) => {
    const ti = indices[a]; indices[a] = indices[b]; indices[b] = ti;
    const td = distances[a]; distances[a] = distances[b]; distances[b] = td;
  };
  function siftUp(pos) {
    while (pos > 0) {
      const parent = (pos - 1) >> 1;
      if (!worse(indices[pos], distances[pos], indices[parent], distances[parent])) break;
      swap(pos, parent);
      pos = parent;
    }
  }
  function siftDown(pos) {
    for (;;) {
      let worst = pos;
      const left = pos * 2 + 1, right = left + 1;
      if (left < size && worse(indices[left], distances[left], indices[worst], distances[worst])) worst = left;
      if (right < size && worse(indices[right], distances[right], indices[worst], distances[worst])) worst = right;
      if (worst === pos) break;
      swap(pos, worst);
      pos = worst;
    }
  }
  function orderedPositions() {
    return Array.from({ length: size }, (_, i) => i)
      .sort((a, b) => distances[a] - distances[b] || indices[a] - indices[b]);
  }
  return {
    get limit() { return cap; },
    get size() { return size; },
    get full() { return cap > 0 && size >= cap; },
    // Ngưỡng hiện tại (đại lượng xấu nhất đang giữ); Infinity khi chưa đủ chỗ.
    get worstDistance() { return cap > 0 && size >= cap ? distances[0] : Infinity; },
    reset() { size = 0; },
    consider(index, distance) {
      if (cap === 0) return false;
      const idx = Number(index);
      const d = Number(distance);
      if (!Number.isFinite(idx) || !Number.isFinite(d)) return false;
      if (size < cap) {
        indices[size] = idx; distances[size] = d; siftUp(size); size++;
        return true;
      }
      if (!worse(indices[0], distances[0], idx, d)) return false;
      indices[0] = idx; distances[0] = d; siftDown(0);
      return true;
    },
    orderedIndices() {
      const order = orderedPositions();
      const out = new Int32Array(order.length);
      for (let k = 0; k < order.length; k++) out[k] = indices[order[k]];
      return out;
    },
    entries() {
      return orderedPositions().map(pos => ({ index: indices[pos], distance: distances[pos] }));
    }
  };
}

// Hàm thuần cho test và chỗ gọi không cần collector dùng lại.
export function selectNearestVehicles32(items = [], limit = LITE_VEHICLE_LIMIT) {
  const collector = createNearestVehicles32(limit);
  for (const item of items || []) {
    if (Array.isArray(item)) collector.consider(item[0], item[1]);
    else if (item && typeof item === 'object') collector.consider(item.index, item.distance ?? item.d);
    else collector.consider(item, item);
  }
  return collector.entries();
}

// Áp phần DOM của preset: cờ body và canvas mưa (#rainFx ẩn hẳn ở Lite).
export function applyQualityDom32(doc, preset = QUALITY_PRESETS_32.high) {
  if (!doc) return false;
  const rainOff = preset?.rainCanvas === false;
  try {
    if (doc.body?.dataset) {
      doc.body.dataset.qualityPreset = preset?.id || 'high';
      doc.body.dataset.rainCanvas = rainOff ? 'off' : 'on';
    }
    const rain = doc.getElementById ? doc.getElementById('rainFx') : null;
    if (rain) {
      if (rainOff) {
        rain.hidden = true;
        if (rain.style) rain.style.display = 'none';
        if (rain.setAttribute) rain.setAttribute('aria-hidden', 'true');
      } else {
        rain.hidden = false;
        if (rain.style) rain.style.display = '';
      }
    }
    return true;
  } catch { return false; }
}

// ---- Trạng thái preset đang chạy dùng chung giữa các module (cùng URL ?v=32a).
let activePresetId = 'high';
let qualityRuntime = Object.freeze({
  version: QUALITY_PRESET_32_VERSION,
  choice: 'high', source: 'default', resolvedBy: 'default',
  adapterClass: 'unknown', adapterDescriptor: '',
  pendingAuto: false, autoFps: null
});
let autoMonitor = null;
const presetListeners = new Set();

function normalizePresetId32(presetId) {
  if (presetId === 'lite' || presetId === 'legacy') return presetId;
  return 'high';
}

export function activeQualityPreset32() {
  if (activePresetId === 'legacy') return LEGACY_QUALITY_PRESET_32;
  return QUALITY_PRESETS_32[activePresetId] || QUALITY_PRESETS_32.high;
}

export function activeQualityRuntime32() {
  return qualityRuntime;
}

export function setActiveQualityPreset32(presetId, meta = null) {
  const next = normalizePresetId32(presetId);
  const changed = next !== activePresetId;
  activePresetId = next;
  if (meta) qualityRuntime = Object.freeze({ ...qualityRuntime, ...meta, presetId: next });
  else if (changed) qualityRuntime = Object.freeze({ ...qualityRuntime, presetId: next });
  if (changed) {
    const preset = activeQualityPreset32();
    for (const listener of [...presetListeners]) {
      try { listener(preset, qualityRuntime); } catch { /* listener lỗi không chặn vòng vẽ */ }
    }
  }
  return activeQualityPreset32();
}

export function onQualityPresetChange32(listener) {
  if (typeof listener !== 'function') return () => {};
  presetListeners.add(listener);
  return () => presetListeners.delete(listener);
}

export function startQualityRuntime32({
  presetId = 'high', choice = 'high', source = 'default', resolvedBy = 'default',
  adapterClass = 'unknown', adapterDescriptor = '', pendingAuto = false
} = {}) {
  setActiveQualityPreset32(presetId, {
    choice, source, resolvedBy, adapterClass, adapterDescriptor,
    pendingAuto: !!pendingAuto, autoFps: null
  });
  autoMonitor = createAutoQualityMonitor32({
    enabled: !!pendingAuto && choice === 'auto' && presetId !== 'lite',
    adapterClass
  });
  return activeQualityPreset32();
}

// Gọi mỗi khung vẽ (cùng dt với adaptiveQuality): hết 5 giây đầu thì auto chốt Lite/High một lần.
export function sampleAutoQuality32(dt) {
  if (!autoMonitor) return null;
  const decision = autoMonitor.sample(dt);
  if (!decision) return null;
  const patch = { resolvedBy: 'auto-fps', pendingAuto: false, autoFps: decision.fps };
  if (decision.presetId === 'lite') setActiveQualityPreset32('lite', patch);
  else qualityRuntime = Object.freeze({ ...qualityRuntime, ...patch });
  return decision;
}

export function resetQualityPreset32() {
  activePresetId = 'high';
  autoMonitor = null;
  qualityRuntime = Object.freeze({
    version: QUALITY_PRESET_32_VERSION,
    choice: 'high', source: 'default', resolvedBy: 'default',
    adapterClass: 'unknown', adapterDescriptor: '',
    pendingAuto: false, autoFps: null
  });
}
