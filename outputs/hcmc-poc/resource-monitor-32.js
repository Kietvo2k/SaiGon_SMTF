// Giám sát tài nguyên và TỰ ĐỘNG bật/tắt "Tiết kiệm tài nguyên" (PERF-2, M2-PERF) khi vượt ngưỡng.
// Ngưỡng do người dùng chốt: CPU > 80 %, GPU > 70 %, RAM > 85 %.
// JS trình duyệt không đo trực tiếp GPU; dùng 3 đại lượng đo được:
//   - RAM: performance.memory (Chrome) → % heap đã dùng.
//   - CPU: tổng thời lượng long-task (> 50 ms) trong cửa sổ 2 s → % thời gian luồng chính bận.
//   - GPU: tỉ lệ thời gian khung thực so với ngân sách khung ở FPS trần hiện tại
//     (không có trần thì tham chiếu 60 Hz).
// Trễ: vượt ngưỡng liên tục 3 s mới bật; mọi chỉ số về dưới ngưỡng − 5 điểm liên tục 5 s mới tắt.
// Chính sách: trong cửa sổ làm nóng (High 15 s đầu sau renderer-ready) không tự bật;
// người dùng chọn High thủ công thì không tự hạ, chỉ gọi onSuggest để hiện gợi ý.

export const RESOURCE_LIMITS_32 = Object.freeze({ cpuPct: 80, gpuPct: 70, ramPct: 85 });
export const RESOURCE_MARGIN_32 = 5;                 // ngưỡng tắt = ngưỡng bật − 5 điểm
export const RESOURCE_OVER_MS_32 = 3000;             // vượt ngưỡng liên tục 3 s mới bật
export const RESOURCE_UNDER_MS_32 = 5000;            // dưới ngưỡng an toàn liên tục 5 s mới tắt
export const RESOURCE_WINDOW_MS_32 = 2000;           // cửa sổ đo tổng thời lượng long-task
export const RESOURCE_REF_FPS_32 = 60;               // FPS tham chiếu khi không có trần
export const RESOURCE_MONITOR_KEY_32 = 'citylab.32i.autoSave';

// Đổi mẫu đo thành phần trăm tài nguyên. Thành phần thiếu = 0 (không phạt).
// longTaskMs: tổng thời lượng long-task trong windowMs (ms bận / ms cửa sổ), không phải đếm × 20.
export function resourceSample32({
  heapUsed = 0, heapLimit = 0, longTaskMs = 0, windowMs = RESOURCE_WINDOW_MS_32,
  frameMs = 0, capFps = 30
} = {}) {
  const ramPct = heapLimit > 0 ? (heapUsed / heapLimit) * 100 : 0;
  const windowValue = Number.isFinite(windowMs) && windowMs > 0 ? windowMs : RESOURCE_WINDOW_MS_32;
  const busyMs = Number.isFinite(longTaskMs) && longTaskMs > 0 ? longTaskMs : 0;
  const cpuPct = Math.min(100, (busyMs / windowValue) * 100);
  const fps = Number.isFinite(capFps) && capFps > 0 ? capFps : RESOURCE_REF_FPS_32;
  const budgetMs = 1000 / Math.max(1, fps);
  const gpuPct = Math.min(100, (frameMs / budgetMs) * 100);
  return { cpuPct, gpuPct, ramPct };
}

export function resourceOver32(s, limits = RESOURCE_LIMITS_32) {
  return s.cpuPct > limits.cpuPct || s.gpuPct > limits.gpuPct || s.ramPct > limits.ramPct;
}

export function resourceUnder32(s, limits = RESOURCE_LIMITS_32, margin = RESOURCE_MARGIN_32) {
  return s.cpuPct <= limits.cpuPct - margin && s.gpuPct <= limits.gpuPct - margin && s.ramPct <= limits.ramPct - margin;
}

// Máy trạng thái: trả về 'save' | 'normal'. Gọi định kỳ với mẫu đo mới và thời gian trôi qua dtMs.
// - isWarmup(): đang làm nóng (High 15 s đầu sau renderer-ready) → bỏ qua, reset bộ đếm, không bật.
// - canAutoSave(): false (người dùng chọn High thủ công) → không tự bật, gọi onSuggest một lần mỗi đợt vượt.
// - autoPersist: ghi localStorage khi tự bật/tắt (để lần mở sau nhớ trạng thái tự động).
export function createResourceWatch32({
  limits = RESOURCE_LIMITS_32, margin = RESOURCE_MARGIN_32,
  overMs = RESOURCE_OVER_MS_32, underMs = RESOURCE_UNDER_MS_32,
  autoPersist = null, onSave = null, onNormal = null, onSuggest = null,
  canAutoSave = null, isWarmup = null, log = (m => console.info(m))
} = {}) {
  let mode = 'normal', overElapsed = 0, underElapsed = 0, suggested = false;
  const persist = on => { try { if (autoPersist) autoPersist.setItem(RESOURCE_MONITOR_KEY_32, on ? 'true' : 'false'); } catch { /* bỏ qua */ } };
  const setSave = on => {
    if (mode === 'save' && !on) { mode = 'normal'; underElapsed = 0; overElapsed = 0; suggested = false; persist(false); try { onNormal && onNormal(); } catch (e) { log('bỏ tiết kiệm: ' + (e && e.message)); } }
    else if (mode === 'normal' && on) { mode = 'save'; overElapsed = 0; underElapsed = 0; suggested = false; persist(true); try { onSave && onSave(); } catch (e) { log('bật tiết kiệm: ' + (e && e.message)); } }
  };
  const allowed = () => {
    if (typeof canAutoSave !== 'function') return true;
    try { return !!canAutoSave(); } catch { return true; }
  };
  const warm = () => {
    if (typeof isWarmup !== 'function') return false;
    try { return !!isWarmup(); } catch { return false; }
  };
  return {
    mode: () => mode,
    suggested: () => suggested,
    tick(sample, dtMs = 1000) {
      const dt = Number.isFinite(dtMs) && dtMs > 0 ? dtMs : 0;
      if (warm()) { overElapsed = 0; underElapsed = 0; suggested = false; return mode; }
      if (resourceOver32(sample, limits)) {
        underElapsed = 0;
        overElapsed += dt;
        if (mode === 'normal' && overElapsed >= overMs - 1e-9) {
          if (allowed()) setSave(true);
          else if (!suggested) {
            suggested = true;
            try { onSuggest && onSuggest(sample); } catch (e) { log('gợi ý tiết kiệm: ' + (e && e.message)); }
          }
        }
      } else if (resourceUnder32(sample, limits, margin)) {
        overElapsed = 0;
        suggested = false;
        underElapsed += dt;
        if (mode === 'save' && underElapsed >= underMs - 1e-9) setSave(false);
      } else {
        overElapsed = 0; underElapsed = 0; suggested = false;
      }
      return mode;
    }
  };
}
