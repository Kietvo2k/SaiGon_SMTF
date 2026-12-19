// M2-LOOP + M2-PERF — scheduler khung duy nhất cho vòng vẽ 3D.
// Thuần JS, không đụng DOM: đồng hồ và trạng thái tab ẩn truyền qua tham số để test bằng đồng hồ giả.
// Tầng tác vụ:
//   - 'every-frame': chạy mỗi khung (trừ khi tab ẩn: hạ còn 1 Hz);
//   - 'hz:N'       : chạy mỗi 1000/N ms (tab ẩn: giãn khoảng × hiddenIntervalScale);
//   - 'idle'       : chạy khi còn ngân sách frameBudgetMs trong khung.
// Tác vụ đăng ký thêm { draw: true } (vòng vẽ chính) chịu trần FPS từ getCap().
// M2-PERF: lịch tích luỹ nextDue += interval (bám lại khi lỡ quá một khung) để trần 30 FPS trên
// màn 100 Hz cho ra 28–30 FPS thay vì 25 FPS; đo từng tác vụ bằng performance.mark/measure và
// cung cấp stats() cho window.__perf32.summary().

export const FRAME_SCHEDULER_32_VERSION = 'frame-scheduler-32a';
export const DEFAULT_FRAME_BUDGET_MS_32 = 6;
export const HIDDEN_EVERY_FRAME_MS_32 = 1000;
export const HIDDEN_INTERVAL_SCALE_32 = 4;
export const PERF_RING_32 = 240;   // số mẫu giữ lại cho thống kê FPS/p95/tác vụ
const TIME_EPS_MS = 1e-6;

const HZ_LEVEL_RE = /^hz:(\d+(?:\.\d+)?)$/;

function parseLevel(level) {
  if (level === 'every-frame' || level === 'idle') return { kind: level, hz: 0 };
  if (typeof level === 'string') {
    const match = HZ_LEVEL_RE.exec(level);
    if (match) {
      const hz = Number(match[1]);
      if (Number.isFinite(hz) && hz > 0) return { kind: 'hz', hz };
    }
  }
  throw new RangeError(`frame-scheduler-32: tầng không hợp lệ "${String(level)}" (dùng every-frame, hz:N hoặc idle)`);
}

const roundMs = value => Math.round(value * 1000) / 1000;

function percentileSorted(sorted, p) {
  if (!sorted.length) return null;
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank - 1))];
}

export function createFrameScheduler32(options = {}) {
  let frameBudgetMs = Number.isFinite(options.frameBudgetMs) ? options.frameBudgetMs : DEFAULT_FRAME_BUDGET_MS_32;
  let now = typeof options.now === 'function'
    ? options.now
    : () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  let isHidden = typeof options.isHidden === 'function' ? options.isHidden : () => false;
  let getCap = options.getCap ?? null;
  let hiddenEveryFrameMs = Number.isFinite(options.hiddenEveryFrameMs) ? options.hiddenEveryFrameMs : HIDDEN_EVERY_FRAME_MS_32;
  let hiddenIntervalScale = Number.isFinite(options.hiddenIntervalScale) ? options.hiddenIntervalScale : HIDDEN_INTERVAL_SCALE_32;
  let drawDtClampS = Number.isFinite(options.drawDtClampS) ? options.drawDtClampS : 0.25;
  let onError = typeof options.onError === 'function'
    ? options.onError
    : (error, info) => { if (typeof console !== 'undefined' && typeof console.warn === 'function') console.warn(`[frame-scheduler-32] tác vụ ${info.level} lỗi:`, error); };
  const onDispose = typeof options.onDispose === 'function' ? options.onDispose : null;
  const perfClock = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());
  const perfApi = (typeof performance !== 'undefined' && typeof performance.mark === 'function' && typeof performance.measure === 'function') ? performance : null;

  const tasks = new Map();
  const taskSamples = new Map();   // tên tác vụ → mảng thời lượng (ms), vòng PERF_RING_32
  const drawTimes = [];            // mốc đồng hồ khung của các lần vẽ, vòng PERF_RING_32
  let nextId = 1;
  let disposed = false;
  let lastTick = null;
  let lastDraw = null;
  let nextDue = null;
  let lastInterval = null;
  let hiddenState = false;

  function reportError(error, level) {
    try { onError(error, { level }); } catch { /* không để lỗi báo lỗi làm dừng khung */ }
  }

  function callTask(task, timestamp, info) {
    try { task.fn(timestamp, info); } catch (error) { reportError(error, task.level); }
  }

  function pushRing(list, value) {
    list.push(value);
    if (list.length > PERF_RING_32) list.shift();
  }

  function recordTask(name, duration) {
    let list = taskSamples.get(name);
    if (!list) { list = []; taskSamples.set(name, list); }
    pushRing(list, duration);
  }

  // Chạy fn, đo thời lượng; nếu có tên thì thêm performance.mark/measure (tự dọn entry cũ để bộ đệm không phình).
  function runMeasured(name, fn, timestamp = null) {
    const prefix = `perf32:${name}`;
    const startMark = `${prefix}:start`, endMark = `${prefix}:end`;
    const start = perfClock();
    if (perfApi) {
      try {
        perfApi.clearMarks(startMark); perfApi.clearMarks(endMark); perfApi.clearMeasures(prefix);
        perfApi.mark(startMark);
      } catch { /* bỏ qua lỗi API đo */ }
    }
    try {
      return fn();
    } finally {
      const duration = Math.max(0, perfClock() - start);
      if (perfApi) {
        try {
          perfApi.mark(endMark);
          perfApi.measure(prefix, startMark, endMark);
        } catch { /* bỏ qua lỗi API đo */ }
      }
      recordTask(name, duration);
      if (timestamp !== null) pushRing(drawTimes, timestamp);
    }
  }

  function capWaitMs() {
    if (typeof getCap !== 'function') return 0;
    let cap;
    try { cap = getCap(); } catch (error) { reportError(error, 'cap'); return 0; }
    if (cap == null) return 0;
    if (typeof cap === 'number') return cap > 0 ? 1000 / cap : 0;
    const wait = Number(cap.waitMs);
    if (Number.isFinite(wait) && wait > 0) return wait;
    const fps = Number(cap.fps);
    return Number.isFinite(fps) && fps > 0 ? 1000 / fps : 0;
  }

  function frame(timestamp) {
    if (disposed) return;
    const t = typeof timestamp === 'number' && Number.isFinite(timestamp) ? timestamp : now();
    const rawDt = lastTick === null ? 0 : Math.max(0, (t - lastTick) / 1000);
    lastTick = t;
    const budgetStart = now();
    try { hiddenState = !!isHidden(); } catch { hiddenState = false; }

    const snapshot = [...tasks.values()];
    let hasDraw = false;
    for (const task of snapshot) if (task.draw) { hasDraw = true; break; }

    let drawDue = false;
    let drawDt = 0;
    let interval = 0;
    if (hasDraw) {
      interval = capWaitMs();
      if (hiddenState) interval = Math.max(interval, hiddenEveryFrameMs);
      if (interval <= 0) {
        // Không trần (High mặc định): vẽ mỗi rAF.
        drawDue = true;
        nextDue = null;
        lastInterval = null;
      } else {
        if (lastDraw === null) {
          // Khung đầu (hoặc sau khi bỏ trần): vẽ ngay rồi neo lịch theo khung này.
          nextDue = t;
          lastInterval = interval;
        } else if (lastInterval !== interval) {
          // Đổi trần (preset/tiết kiệm/rảnh/tab ẩn): neo lại theo lần vẽ trước để không bắn dồn.
          nextDue = lastDraw + interval;
          lastInterval = interval;
        }
        if (t + TIME_EPS_MS >= nextDue) {
          drawDue = true;
          nextDue += interval;
          // Lỡ quá một khung (hitch, tab vừa hiện): bỏ phần dồn, bám lại đồng hồ từ khung hiện tại.
          if (t - nextDue >= interval - TIME_EPS_MS) nextDue = t + interval;
        }
      }
      if (drawDue) {
        const delta = lastDraw === null ? 0 : (t - lastDraw) / 1000;
        drawDt = Math.min(drawDtClampS, Math.max(0, delta));
        lastDraw = t;
        if (interval > 0) lastInterval = interval;
      }
    }
    const info = { rawDt, draw: drawDue, drawDt, hidden: hiddenState };

    // 1. every-frame (vòng vẽ chính chịu trần FPS; tab ẩn hạ còn 1 Hz).
    for (const task of snapshot) {
      if (task.kind !== 'every-frame' || !tasks.has(task.id)) continue;
      if (task.draw) {
        if (!drawDue) continue;
        task.lastRun = t;
        if (task.name) runMeasured(task.name, () => callTask(task, t, info), t);
        else { pushRing(drawTimes, t); callTask(task, t, info); }
        continue;
      }
      if (hiddenState && task.lastRun !== null && t - task.lastRun < hiddenEveryFrameMs) continue;
      task.lastRun = t;
      if (task.name) runMeasured(task.name, () => callTask(task, t, info));
      else callTask(task, t, info);
    }

    // 2. hz:N (lần đầu chỉ lấy mốc; tab ẩn giãn khoảng × hiddenIntervalScale).
    for (const task of snapshot) {
      if (task.kind !== 'hz' || !tasks.has(task.id)) continue;
      if (task.lastRun === null) { task.lastRun = t; continue; }
      const base = 1000 / task.hz;
      const taskInterval = hiddenState ? base * hiddenIntervalScale : base;
      if (t - task.lastRun >= taskInterval - 0.5) {
        task.lastRun = t;
        if (task.name) runMeasured(task.name, () => callTask(task, t, info));
        else callTask(task, t, info);
      }
    }

    // 3. idle: chỉ khi còn ngân sách thời gian tính từ đầu khung, và không chạy khi tab ẩn.
    if (!hiddenState && frameBudgetMs > 0) {
      for (const task of snapshot) {
        if (task.kind !== 'idle' || !tasks.has(task.id)) continue;
        if (now() - budgetStart >= frameBudgetMs) break;
        task.lastRun = t;
        if (task.name) runMeasured(task.name, () => callTask(task, t, info));
        else callTask(task, t, info);
      }
    }
  }

  function add(level, fn, taskOptions = {}) {
    if (disposed) return () => {};
    if (typeof fn !== 'function') throw new TypeError('frame-scheduler-32: tác vụ phải là hàm');
    const parsed = parseLevel(level);
    const task = {
      id: nextId++, kind: parsed.kind, hz: parsed.hz, level,
      name: taskOptions && typeof taskOptions.name === 'string' && taskOptions.name.trim() ? taskOptions.name.trim() : null,
      fn, draw: !!(taskOptions && taskOptions.draw), lastRun: null
    };
    tasks.set(task.id, task);
    return () => { tasks.delete(task.id); };
  }

  // Đo một tác vụ con (sim, nhãn, camera, vẽ) bằng performance.mark/measure và ghi vào thống kê.
  function mark(name, fn) {
    if (disposed || typeof fn !== 'function') return typeof fn === 'function' ? fn() : undefined;
    return runMeasured(String(name || 'task'), fn);
  }

  function stats() {
    const tasksOut = {};
    let heaviestTask = null;
    for (const [name, samples] of taskSamples) {
      if (!samples.length) continue;
      const sorted = [...samples].sort((a, b) => a - b);
      const total = samples.reduce((sum, value) => sum + value, 0);
      const entry = {
        count: samples.length,
        avgMs: roundMs(total / samples.length),
        p95Ms: roundMs(percentileSorted(sorted, 95)),
        maxMs: roundMs(sorted[sorted.length - 1])
      };
      tasksOut[name] = entry;
      if (!heaviestTask || entry.p95Ms > heaviestTask.p95Ms || (entry.p95Ms === heaviestTask.p95Ms && entry.avgMs > heaviestTask.avgMs)) {
        heaviestTask = { name, ...entry };
      }
    }
    const intervals = [];
    for (let i = 1; i < drawTimes.length; i++) intervals.push(Math.max(0, drawTimes[i] - drawTimes[i - 1]));
    const sortedIntervals = [...intervals].sort((a, b) => a - b);
    const span = drawTimes.length >= 2 ? drawTimes[drawTimes.length - 1] - drawTimes[0] : 0;
    const fps = drawTimes.length >= 2 && span > 0 ? roundMs(((drawTimes.length - 1) * 1000) / span) : null;
    const p95FrameMs = intervals.length ? roundMs(percentileSorted(sortedIntervals, 95)) : null;
    return {
      fps,
      p95FrameMs,
      p95Ms: p95FrameMs,
      slowFrames: intervals.filter(value => value > 100).length,
      drawCount: drawTimes.length,
      heaviestTask,
      tasks: tasksOut
    };
  }

  function resetStats() {
    taskSamples.clear();
    drawTimes.length = 0;
  }

  function configure(patch = {}) {
    if (disposed || !patch) return;
    if (Number.isFinite(patch.frameBudgetMs)) frameBudgetMs = patch.frameBudgetMs;
    if (typeof patch.now === 'function') now = patch.now;
    if (typeof patch.isHidden === 'function') isHidden = patch.isHidden;
    if ('getCap' in patch) getCap = patch.getCap;
    if (Number.isFinite(patch.drawDtClampS)) drawDtClampS = Math.max(0, patch.drawDtClampS);
    if (Number.isFinite(patch.hiddenEveryFrameMs)) hiddenEveryFrameMs = Math.max(0, patch.hiddenEveryFrameMs);
    if (Number.isFinite(patch.hiddenIntervalScale)) hiddenIntervalScale = Math.max(0, patch.hiddenIntervalScale);
    if (typeof patch.onError === 'function') onError = patch.onError;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    tasks.clear();
    if (onDispose) { try { onDispose(); } catch { /* bỏ qua */ } }
  }

  return {
    add, configure, dispose, frame, mark, stats, resetStats,
    get disposed() { return disposed; },
    get hidden() { return hiddenState; },
    taskCount() { return tasks.size; },
    lastDrawAt() { return lastDraw; }
  };
}

let sharedScheduler32 = null;

// Một scheduler dùng chung cho các module trình duyệt. Chạy trong renderer.setAnimationLoop của main.
export function getSharedFrameScheduler32() {
  if (sharedScheduler32 && !sharedScheduler32.disposed) return sharedScheduler32;
  const doc = typeof document !== 'undefined' ? document : null;
  let hidden = !!(doc && doc.hidden);
  let scheduler = null;
  const onVisibility = () => { hidden = !!(doc && doc.hidden); };
  if (doc && typeof doc.addEventListener === 'function') doc.addEventListener('visibilitychange', onVisibility);
  scheduler = createFrameScheduler32({
    frameBudgetMs: DEFAULT_FRAME_BUDGET_MS_32,
    now: () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
    isHidden: () => hidden,
    onDispose() {
      if (doc && typeof doc.removeEventListener === 'function') doc.removeEventListener('visibilitychange', onVisibility);
      if (globalThis.__smtfFrameScheduler32 === scheduler) globalThis.__smtfFrameScheduler32 = null;
    }
  });
  sharedScheduler32 = scheduler;
  globalThis.__smtfFrameScheduler32 = scheduler;
  return scheduler;
}
