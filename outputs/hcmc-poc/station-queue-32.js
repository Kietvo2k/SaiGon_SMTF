// Hàng đợi vi phạm của trạm (đặc tả mục 8): FIFO bất đồng bộ, tối đa QUEUE_MAX bản ghi,
// bản ghi cũ nhất bị bỏ khi đầy. Store được inject (IndexedDB ở trình duyệt, Map trong test).
// M2-STATION thêm createBatchQueue32: gom lô ghi theo ngưỡng (mặc định 20 bản ghi hoặc 2 giây),
// thử lại có backoff, không gửi trùng bản ghi (khoá nhận diện), dùng chung cho vi phạm/số liệu đoạn.
// Không dùng `process`; chạy được trong Node và trình duyệt.
export const QUEUE_32_VERSION = 'queue-32b';
export const QUEUE_MAX = 2000;

// Ngưỡng gom lô của trạm (PLAN-2026-12 §3, §5; brief M2-STATION): tối đa 20 bản ghi hoặc 2 giây.
export const BATCH_MAX_RECORDS = 20;
export const BATCH_MAX_AGE_MS = 2000;
export const BATCH_RETRY_MIN_MS = 1000;
export const BATCH_RETRY_MAX_MS = 30000;

// Store bất đồng bộ: { get(key) -> Promise<any>, set(key, value) -> Promise<void> }.
// Mọi thao tác được xếp tuần tự (khóa chuỗi promise) nên push/shift không đè nhau khi store chậm.
export function createQueue32({ store, max = QUEUE_MAX, key = 'queue' } = {}) {
  if (!store) throw new TypeError('createQueue32 cần store');
  let items = null;            // null = chưa nạp từ store
  let chain = Promise.resolve();
  const locked = fn => {
    const run = chain.then(fn);
    chain = run.catch(() => {});
    return run;
  };
  const load = async () => {
    if (items === null) {
      const saved = await store.get(key);
      items = Array.isArray(saved) ? saved : [];
    }
    return items;
  };
  return {
    max,
    // Trả về số bản ghi cũ nhất đã bị bỏ để nhường chỗ (0 khi còn chỗ).
    push: record => locked(async () => {
      await load();
      items.push(record);
      let dropped = 0;
      while (items.length > max) { items.shift(); dropped++; }
      await store.set(key, items);
      return dropped;
    }),
    shift: () => locked(async () => {
      await load();
      if (!items.length) return undefined;
      const head = items.shift();
      await store.set(key, items);
      return head;
    }),
    size: () => locked(async () => (await load()).length),
    peekAll: () => locked(async () => (await load()).slice())
  };
}

// Store trong bộ nhớ: dùng khi trình duyệt không có IndexedDB (chế độ riêng tư) và trong test.
export function createMemoryStore32() {
  const m = new Map();
  return {
    get: async k => (m.has(k) ? m.get(k) : undefined),
    set: async (k, v) => { m.set(k, v); }
  };
}

// Adapter IndexedDB thật: mở kết nối một lần (cache), mỗi thao tác là một transaction ngắn.
export function createIndexedDbStore32({ name = 'smart-station-32', storeName = 'kv' } = {}) {
  let dbP = null;
  const open = () => {
    if (!dbP) {
      dbP = new Promise((resolve, reject) => {
        const req = indexedDB.open(name, 1);
        req.onupgradeneeded = () => {
          if (!req.result.objectStoreNames.contains(storeName)) req.result.createObjectStore(storeName);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }).catch(err => { dbP = null; throw err; });   // lỗi mở → lần sau thử lại
    }
    return dbP;
  };
  return {
    async get(key) {
      const db = await open();
      return new Promise((resolve, reject) => {
        const req = db.transaction(storeName, 'readonly').objectStore(storeName).get(key);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    },
    async set(key, value) {
      const db = await open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('IndexedDB abort'));
      });
    }
  };
}

// M2-STATION — hàng đợi gom lô ghi. Mỗi bản ghi là một mục có `key` (nếu có): khi khoá còn trong hàng đợi
// hoặc đang gửi thì tuỳ chế độ `modeOf(record)`:
//   - 'drop' (mặc định): bỏ bản ghi mới, không bao giờ gửi trùng;
//   - 'replace': thay bản ghi cũ bằng bản mới nhất (số liệu đoạn/metrics chỉ cần giá trị mới nhất).
// Lô được gửi khi đủ `maxRecords` bản ghi hoặc bản ghi cũ nhất đã chờ `maxAgeMs`; chỉ một lô bay tại một thời điểm.
// Gửi lỗi (không phải lỗi vĩnh viễn) thì trả bản ghi về đầu hàng đợi theo đúng thứ tự và thử lại với backoff
// retryMinMs → retryMaxMs. Lỗi vĩnh viễn (isPermanentError) đưa vào dead-letter, không thử lại.
// Không dùng `process`; chạy được trong Node và trình duyệt.
export function createBatchQueue32({
  send, maxRecords = BATCH_MAX_RECORDS, maxAgeMs = BATCH_MAX_AGE_MS,
  now = () => Date.now(), keyOf = null, modeOf = null,
  retryMinMs = BATCH_RETRY_MIN_MS, retryMaxMs = BATCH_RETRY_MAX_MS,
  isPermanentError = () => false, onPermanentError = null, log = null,
  setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = id => clearTimeout(id)
} = {}) {
  if (typeof send !== 'function') throw new TypeError('createBatchQueue32 cần send');
  if (!(maxRecords >= 1) || !(maxAgeMs >= 0)) throw new TypeError('createBatchQueue32: maxRecords/maxAgeMs không hợp lệ');
  let pending = [];                       // [{record, key}]
  let inFlight = [];                      // lô đang gửi
  let flushing = null;
  let stopped = false, paused = false;
  let timer = null, timerAt = 0;
  let retryBackoff = retryMinMs, retryAt = 0;
  const pendingKeys = new Map();          // key → entry trong pending
  const inFlightKeys = new Map();         // key → entry đang gửi
  const stats = { enqueued: 0, duplicates: 0, replaced: 0, sentBatches: 0, sentRecords: 0, failedBatches: 0, retries: 0, deadLetters: 0 };
  const keyFor = record => (typeof keyOf === 'function' ? keyOf(record) : null);
  const modeFor = record => (typeof modeOf === 'function' ? modeOf(record) : (record && record.dedupe === 'replace' ? 'replace' : 'drop'));
  const safeLog = msg => { try { if (typeof log === 'function') log(msg); } catch (e) { /* bỏ qua */ } };

  const clearScheduled = () => {
    if (timer !== null) { try { clearTimer(timer); } catch (e) { /* bỏ qua */ } }
    timer = null; timerAt = 0;
  };
  const schedule = delayMs => {
    if (stopped || paused) return;
    const at = now() + Math.max(0, delayMs);
    if (timer !== null && timerAt <= at) return;
    clearScheduled();
    timerAt = at;
    timer = setTimer(() => { timer = null; timerAt = 0; void flush(); }, Math.max(0, at - now()));
  };
  const afterFailureDelay = () => {
    const delay = retryBackoff;
    retryBackoff = Math.min(retryMaxMs, Math.max(retryMinMs, retryBackoff * 2));
    retryAt = now() + delay;
    stats.retries++;
    return delay;
  };
  const scheduleForPending = () => {
    if (stopped || paused) return;
    if (retryAt > now()) { schedule(retryAt - now()); return; }
    if (!pending.length) return;
    if (pending.length >= maxRecords) { schedule(0); return; }
    // Tuổi bản ghi cũ nhất: nếu đã quá maxAgeMs thì gửi ngay; chưa thì chờ nốt.
    const age = pending[0].enqueuedAt === undefined ? maxAgeMs : now() - pending[0].enqueuedAt;
    schedule(Math.max(0, maxAgeMs - age));
  };

  const restore = entries => {
    const front = [];
    for (const entry of entries) {
      const existing = entry.key !== null ? pendingKeys.get(entry.key) : null;
      if (existing) continue;   // bản mới hơn cùng khoá đã ở trong hàng đợi: giữ bản mới, không nhân đôi
      front.push(entry);
      if (entry.key !== null) pendingKeys.set(entry.key, entry);
    }
    pending = front.concat(pending);
  };

  const runFlush = async () => {
    if (stopped || paused) return { sent: 0, ok: true, deferred: true };
    if (!pending.length) return { sent: 0, ok: true };
    if (retryAt > now()) { scheduleForPending(); return { sent: 0, ok: true, deferred: true }; }
    const batch = pending.splice(0, maxRecords);
    const batchKeys = [];
    for (const entry of batch) {
      if (entry.key !== null) {
        pendingKeys.delete(entry.key);
        if (modeFor(entry.record) !== 'replace') inFlightKeys.set(entry.key, entry);
        else inFlightKeys.set(entry.key, entry);
        batchKeys.push(entry.key);
      }
    }
    inFlight = batch;
    let ok = false;
    let permanent = false;
    let outcome = null;
    try {
      outcome = await send(batch.map(entry => entry.record), { count: batch.length });
      ok = true;
    } catch (error) {
      if (isPermanentError(error)) {
        permanent = true;
        stats.deadLetters += batch.length;
        try { if (typeof onPermanentError === 'function') onPermanentError(error, batch.map(entry => entry.record)); } catch (e) { /* bỏ qua */ }
        safeLog(`[station] bỏ lô ${batch.length} bản ghi (lỗi vĩnh viễn): ${error && error.message}`);
        ok = true;   // coi như đã xử lý xong lô: không thử lại
      } else {
        stats.failedBatches += 1;
        restore(batch);
        const delay = afterFailureDelay();
        inFlight = [];
        for (const key of batchKeys) inFlightKeys.delete(key);
        schedule(delay);
        safeLog(`[station] gửi lô ${batch.length} lỗi, thử lại sau ${Math.round(delay / 1000)} s: ${error && error.message}`);
        return { sent: 0, ok: false, error };
      }
    }
    // Lô hoãn (ví dụ 409 LEASE_REQUIRED): trả nguyên lô về đầu hàng đợi, không tính lỗi/backoff.
    if (ok && outcome && typeof outcome === 'object' && outcome.deferred === true) {
      restore(batch);
      inFlight = [];
      for (const key of batchKeys) inFlightKeys.delete(key);
      if (!stopped && !paused && pending.length && pending.length >= maxRecords) schedule(0);
      return { sent: 0, ok: true, deferred: true };
    }
    // Kết quả chi tiết { sent, deadLetters } cho lô được chấp nhận một phần / đưa dead-letter.
    let sentCount = batch.length;
    let deadCount = 0;
    if (ok && outcome && typeof outcome === 'object'
      && (typeof outcome.sent === 'number' || typeof outcome.deadLetters === 'number')) {
      deadCount = Number.isFinite(outcome.deadLetters) ? Math.max(0, outcome.deadLetters) : 0;
      sentCount = Number.isFinite(outcome.sent) ? Math.max(0, outcome.sent) : Math.max(0, batch.length - deadCount);
      if (deadCount) stats.deadLetters += deadCount;
    }
    inFlight = [];
    for (const key of batchKeys) inFlightKeys.delete(key);
    if (ok) {
      if (!permanent) {
        if (sentCount > 0) stats.sentBatches += 1;
        stats.sentRecords += permanent ? 0 : sentCount;
      }
      retryBackoff = retryMinMs;
      retryAt = 0;
      if (pending.length) scheduleForPending();
    }
    return { sent: sentCount, ok: true };
  };

  // Tuần tự hoá: mỗi lúc chỉ một lô bay; yêu cầu gọi trong lúc đang gửi dùng chung promise đó.
  const flush = () => {
    if (flushing) return flushing;
    flushing = (async () => {
      const outcomes = [];
      for (;;) {
        const result = await runFlush();
        outcomes.push(result);
        if (stopped || paused || !result.ok || result.deferred) break;
        if (!pending.length || retryAt > now()) break;
      }
      const last = outcomes[outcomes.length - 1] || { sent: 0, ok: true };
      return outcomes.every(r => r.ok) ? { sent: outcomes.reduce((n, r) => n + r.sent, 0), ok: true } : last;
    })().finally(() => { flushing = null; });
    return flushing;
  };

  return {
    maxRecords, maxAgeMs,
    enqueue(record) {
      if (stopped) return { queued: false, reason: 'stopped' };
      const key = keyFor(record);
      if (key !== null && key !== undefined && key !== '') {
        const existing = pendingKeys.get(key);
        if (existing) {
          if (modeFor(record) === 'replace') {
            existing.record = record;
            stats.replaced += 1;
            scheduleForPending();
            return { queued: true, replaced: true, key };
          }
          stats.duplicates += 1;
          return { queued: false, duplicate: true, key };
        }
        if (inFlightKeys.has(key)) {
          if (modeFor(record) !== 'replace') {
            stats.duplicates += 1;
            return { queued: false, duplicate: true, key };
          }
          // Bản mới hơn cùng khoá chờ lô sau (lô đang bay giữ nguyên).
        }
      }
      const entry = { record, key: key === undefined || key === '' ? null : key, enqueuedAt: now() };
      pending.push(entry);
      if (entry.key !== null) pendingKeys.set(entry.key, entry);
      stats.enqueued += 1;
      if (pending.length >= maxRecords) schedule(0);
      else if (timer === null && retryAt <= now()) schedule(maxAgeMs);
      else if (retryAt > now()) schedule(retryAt - now());
      return { queued: true, key: entry.key };
    },
    flush,
    pause() { paused = true; clearScheduled(); },
    resume() { if (!paused) return; paused = false; scheduleForPending(); },
    isPaused: () => paused,
    pending: () => pending.length,
    inFlight: () => inFlight.length,
    size: () => pending.length + inFlight.length,
    atCapacity: () => pending.length >= maxRecords,
    backoffMs: () => retryBackoff,
    stats: () => ({ ...stats }),
    stop() {
      stopped = true;
      clearScheduled();
      return pending.splice(0);
    }
  };
}
