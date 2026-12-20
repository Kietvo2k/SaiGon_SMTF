// Dạng dữ liệu sống công khai trên RTDB: live/events (vòng đệm N mục, không dữ liệu cá nhân)
// và live/summary (bộ đếm theo trạng thái + tổng tiền cập nhật bằng increment) (M1-QUOTA).
import { VIOLATION_LIFECYCLE } from '../gen/catalog.ts';
import { fineAmountOf } from '../rules/counters.ts';
import type { CounterViolation, ViolationCounters } from '../rules/counters.ts';
import { licensePointsUsed } from '../rules/penalty.ts';

export const LIVE_EVENTS_PATH = 'live/events';
export const LIVE_SUMMARY_PATH = 'live/summary';
export const LIVE_SEGMENTS_PATH = 'live/segments';

// Mẫu id vi phạm được phép hiện trong tóm tắt công khai (VIO-...). Không để id cán bộ/lệnh/uid lọt ra.
export const LIVE_EVENT_ID_PATTERN = /^VIO-[A-Za-z0-9_-]{1,80}$/;
// Server chỉ nhận id vi phạm do trạm gửi khi khớp mẫu này (M1-LIVE-FIX).
export const STATION_VIOLATION_ID_PATTERN = /^VIO-[A-Za-z0-9_-]{6,80}$/;

export interface LiveEventSummary {
  /** Chỉ có khi khớp mẫu id vi phạm VIO-...; sự kiện cán bộ/lệnh không mang id. */
  id?: string;
  seq: number;
  type: string;
  code: string | null;
  node: string | null;
  at: string;
}

export interface LiveSummary {
  byStatus: Record<string, number>;
  totalAmount: number;
  dueAmount: number;
  paidAmount: number;
  licensePointsUsed: number;
  last_seq: number;
  updated_at: string | null;
  /** Có sai lệch (giá trị âm bất thường hoặc lần đồng bộ sau commit lỗi) cần đối soát. */
  dirty: boolean;
}

export interface LiveSummaryDelta {
  byStatus: Record<string, number>;
  totalAmount: number;
  dueAmount: number;
  paidAmount: number;
  licensePointsUsed: number;
}

const STATES = VIOLATION_LIFECYCLE.states;
const STATE_BY_ID = new Map(STATES.map(state => [state.id, state]));
const INITIAL_STATE = VIOLATION_LIFECYCLE.initialState;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

// Tóm tắt sự kiện công khai: danh sách trắng trường seq, type, code, node (node_id), at;
// id chỉ giữ khi khớp mẫu id vi phạm VIO-... Tuyệt đối không biển số/hồ sơ/uid.
export function buildLiveEventSummary(value: unknown): LiveEventSummary | null {
  const raw = asRecord(value);
  if (!raw) return null;
  const seq = finiteNumber(raw.seq);
  if (seq === null || !Number.isInteger(seq) || seq <= 0) return null;
  const type = asNonEmptyString(raw.type) ?? asNonEmptyString(raw.event);
  if (!type) return null;
  const rawId = asNonEmptyString(raw.id);
  const at = asNonEmptyString(raw.at) ?? asNonEmptyString(raw.t) ?? new Date(0).toISOString();
  const summary: LiveEventSummary = {
    seq,
    type,
    code: asNonEmptyString(raw.code),
    node: asNonEmptyString(raw.node_id) ?? asNonEmptyString(raw.node),
    at,
  };
  // id chỉ có mặt khi khớp mẫu id vi phạm VIO-... (không bao giờ copy uid/id cán bộ/lệnh).
  if (rawId && LIVE_EVENT_ID_PATTERN.test(rawId)) summary.id = rawId;
  return summary;
}

// Chấp nhận object theo seq hoặc mảng (giữ tương thích dữ liệu cũ), sắp xếp tăng theo seq.
export function liveEventList(value: unknown): LiveEventSummary[] {
  const rawItems = Array.isArray(value)
    ? value
    : Object.entries(asRecord(value) ?? {}).map(([key, item]) => {
      const record = asRecord(item);
      if (!record) return null;
      if (record.seq === undefined && /^\d+$/.test(key)) return { ...record, seq: Number(key) };
      return record;
    });
  const items: LiveEventSummary[] = [];
  for (const item of rawItems) {
    const summary = buildLiveEventSummary(item);
    if (summary) items.push(summary);
  }
  items.sort((a, b) => a.seq - b.seq);
  return items;
}

export function emptyLiveSummary(): LiveSummary {
  const byStatus: Record<string, number> = {};
  for (const state of STATES) byStatus[state.id] = 0;
  return {
    byStatus,
    totalAmount: 0,
    dueAmount: 0,
    paidAmount: 0,
    licensePointsUsed: 0,
    last_seq: 0,
    updated_at: null,
    dirty: false,
  };
}

function warnNegative(field: string, value: number, dirty: boolean): boolean {
  if (value < 0) {
    try {
      console.warn(`live/summary có giá trị âm ở ${field}: ${value}; đánh dấu dirty để đối soát`);
    } catch {
      // Bỏ qua lỗi log.
    }
    return true;
  }
  return dirty;
}

// Không ép số âm về 0: giữ nguyên giá trị để thấy sai lệch, log cảnh báo và đánh dấu dirty.
export function normalizeLiveSummary(value: unknown): LiveSummary | null {
  const raw = asRecord(value);
  if (!raw) return null;
  const rawByStatus = asRecord(raw.byStatus ?? raw.by_status);
  if (!rawByStatus) return null;
  let dirty = raw.dirty === true;
  const summary = emptyLiveSummary();
  for (const [status, count] of Object.entries(rawByStatus)) {
    const numeric = finiteNumber(count) ?? 0;
    dirty = warnNegative(`byStatus/${status}`, numeric, dirty);
    summary.byStatus[status] = numeric;
  }
  const readField = (field: string, rawValue: unknown): number => {
    const numeric = finiteNumber(rawValue) ?? 0;
    dirty = warnNegative(field, numeric, dirty);
    return numeric;
  };
  summary.totalAmount = readField('totalAmount', raw.totalAmount ?? raw.total_amount);
  summary.dueAmount = readField('dueAmount', raw.dueAmount ?? raw.due_amount);
  summary.paidAmount = readField('paidAmount', raw.paidAmount ?? raw.paid_amount);
  summary.licensePointsUsed = readField('licensePointsUsed', raw.licensePointsUsed ?? raw.license_points_used);
  const lastSeq = finiteNumber(raw.last_seq ?? raw.lastSeq);
  if (lastSeq !== null) {
    const floored = Math.floor(lastSeq);
    dirty = warnNegative('last_seq', floored, dirty);
    summary.last_seq = floored;
  }
  summary.updated_at = asNonEmptyString(raw.updated_at ?? raw.updatedAt);
  summary.dirty = dirty;
  return summary;
}

export function countersFromLiveSummary(value: unknown): ViolationCounters | null {
  const summary = normalizeLiveSummary(value);
  if (!summary) return null;
  const byStatus: Record<string, number> = {};
  let due = 0;
  let completed = 0;
  for (const state of STATES) {
    const count = summary.byStatus[state.id] ?? 0;
    if (count > 0) byStatus[state.id] = count;
    if (state.paymentAllowed) due += Math.max(0, count);
    if (state.terminal) completed += Math.max(0, count);
  }
  const maxPoints = VIOLATION_LIFECYCLE.licensePointsMax;
  const used = Math.max(0, Math.trunc(summary.licensePointsUsed));
  return {
    due,
    pendingReview: Math.max(0, summary.byStatus[INITIAL_STATE] ?? 0),
    completed,
    totalAmount: Math.max(0, Math.trunc(summary.totalAmount)),
    dueAmount: Math.max(0, Math.trunc(summary.dueAmount)),
    paidAmount: Math.max(0, Math.trunc(summary.paidAmount)),
    licensePointsUsed: used,
    licensePointsRemaining: Math.max(0, maxPoints - used),
    licensePointsMax: maxPoints,
    byStatus,
  };
}

function recordStatus(record: Record<string, unknown> | null): string | null {
  if (!record) return null;
  return asNonEmptyString(record.status);
}

// Delta dùng đúng hàm shared/rules (fineAmountOf, licensePointsUsed): không tự đọc fine_vnd/points_deducted.
function effectiveFine(record: Record<string, unknown> | null): number {
  if (!record) return 0;
  const state = STATE_BY_ID.get(recordStatus(record) ?? '');
  if (!state?.pointsDeducted) return 0;
  return fineAmountOf(record as CounterViolation);
}

function dueFine(record: Record<string, unknown> | null): number {
  if (!record) return 0;
  const state = STATE_BY_ID.get(recordStatus(record) ?? '');
  if (!state?.paymentAllowed) return 0;
  return fineAmountOf(record as CounterViolation);
}

function paidFine(record: Record<string, unknown> | null): number {
  if (!record || recordStatus(record) !== 'paid') return 0;
  return fineAmountOf(record as CounterViolation);
}

function usedPoints(record: Record<string, unknown> | null): number {
  if (!record) return 0;
  const status = recordStatus(record);
  if (!status || !STATE_BY_ID.get(status)?.pointsDeducted) return 0;
  return licensePointsUsed([{ ...record, status }]);
}

// Chênh lệch bộ đếm khi một vi phạm đổi trạng thái (oldRecord null = tạo mới).
export function liveSummaryDelta(
  oldRecord: Record<string, unknown> | null | undefined,
  newRecord: Record<string, unknown> | null | undefined,
): LiveSummaryDelta {
  const delta: LiveSummaryDelta = {
    byStatus: {},
    totalAmount: 0,
    dueAmount: 0,
    paidAmount: 0,
    licensePointsUsed: 0,
  };
  const oldRaw = oldRecord ? asRecord(oldRecord) : null;
  const newRaw = newRecord ? asRecord(newRecord) : null;
  const oldStatus = recordStatus(oldRaw);
  const newStatus = recordStatus(newRaw);
  if (oldStatus) delta.byStatus[oldStatus] = (delta.byStatus[oldStatus] ?? 0) - 1;
  if (newStatus) delta.byStatus[newStatus] = (delta.byStatus[newStatus] ?? 0) + 1;
  delta.totalAmount = effectiveFine(newRaw) - effectiveFine(oldRaw);
  delta.dueAmount = dueFine(newRaw) - dueFine(oldRaw);
  delta.paidAmount = paidFine(newRaw) - paidFine(oldRaw);
  delta.licensePointsUsed = usedPoints(newRaw) - usedPoints(oldRaw);
  return delta;
}

export function mergeLiveSummaryDeltas(deltas: LiveSummaryDelta[]): LiveSummaryDelta {
  const merged: LiveSummaryDelta = {
    byStatus: {},
    totalAmount: 0,
    dueAmount: 0,
    paidAmount: 0,
    licensePointsUsed: 0,
  };
  for (const delta of deltas) {
    for (const [status, value] of Object.entries(delta.byStatus)) {
      if (!value) continue;
      merged.byStatus[status] = (merged.byStatus[status] ?? 0) + value;
    }
    merged.totalAmount += delta.totalAmount;
    merged.dueAmount += delta.dueAmount;
    merged.paidAmount += delta.paidAmount;
    merged.licensePointsUsed += delta.licensePointsUsed;
  }
  for (const status of Object.keys(merged.byStatus)) {
    if (merged.byStatus[status] === 0) delete merged.byStatus[status];
  }
  return merged;
}
