// Dạng dữ liệu sống công khai trên RTDB: live/events (vòng đệm N mục, không dữ liệu cá nhân)
// và live/summary (bộ đếm theo trạng thái + tổng tiền cập nhật bằng increment) (M1-QUOTA).
import { VIOLATION_LIFECYCLE } from '../gen/catalog.ts';
import type { ViolationCounters } from '../rules/counters.ts';

export const LIVE_EVENTS_PATH = 'live/events';
export const LIVE_SUMMARY_PATH = 'live/summary';
export const LIVE_SEGMENTS_PATH = 'live/segments';

export interface LiveEventSummary {
  id: string;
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

function finiteNonNegative(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

// Tóm tắt sự kiện công khai: chỉ id, seq, loại, mã, nút, thời điểm. Tuyệt đối không biển số/hồ sơ.
export function buildLiveEventSummary(value: unknown): LiveEventSummary | null {
  const raw = asRecord(value);
  if (!raw) return null;
  const seq = finiteNumber(raw.seq);
  if (seq === null || !Number.isInteger(seq) || seq <= 0) return null;
  const type = asNonEmptyString(raw.type) ?? asNonEmptyString(raw.event);
  if (!type) return null;
  const id = asNonEmptyString(raw.id) ?? '';
  const at = asNonEmptyString(raw.at) ?? asNonEmptyString(raw.t) ?? new Date(0).toISOString();
  return {
    id,
    seq,
    type,
    code: asNonEmptyString(raw.code),
    node: asNonEmptyString(raw.node),
    at,
  };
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
  };
}

export function normalizeLiveSummary(value: unknown): LiveSummary | null {
  const raw = asRecord(value);
  if (!raw) return null;
  const rawByStatus = asRecord(raw.byStatus ?? raw.by_status);
  if (!rawByStatus) return null;
  const summary = emptyLiveSummary();
  for (const [status, count] of Object.entries(rawByStatus)) {
    summary.byStatus[status] = finiteNonNegative(count);
  }
  summary.totalAmount = finiteNonNegative(raw.totalAmount ?? raw.total_amount);
  summary.dueAmount = finiteNonNegative(raw.dueAmount ?? raw.due_amount);
  summary.paidAmount = finiteNonNegative(raw.paidAmount ?? raw.paid_amount);
  summary.licensePointsUsed = finiteNonNegative(raw.licensePointsUsed ?? raw.license_points_used);
  const lastSeq = finiteNumber(raw.last_seq ?? raw.lastSeq);
  summary.last_seq = lastSeq !== null && lastSeq >= 0 ? Math.floor(lastSeq) : 0;
  summary.updated_at = asNonEmptyString(raw.updated_at ?? raw.updatedAt);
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
    if (state.paymentAllowed) due += count;
    if (state.terminal) completed += count;
  }
  const maxPoints = VIOLATION_LIFECYCLE.licensePointsMax;
  const used = Math.max(0, Math.trunc(summary.licensePointsUsed));
  return {
    due,
    pendingReview: summary.byStatus[INITIAL_STATE] ?? 0,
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

function effectiveFine(record: Record<string, unknown> | null): number {
  if (!record) return 0;
  const state = STATE_BY_ID.get(recordStatus(record) ?? '');
  if (!state?.pointsDeducted) return 0;
  return finiteNonNegative(record.fine_vnd);
}

function dueFine(record: Record<string, unknown> | null): number {
  if (!record) return 0;
  const state = STATE_BY_ID.get(recordStatus(record) ?? '');
  if (!state?.paymentAllowed) return 0;
  return finiteNonNegative(record.fine_vnd);
}

function paidFine(record: Record<string, unknown> | null): number {
  if (!record || recordStatus(record) !== 'paid') return 0;
  return finiteNonNegative(record.fine_vnd);
}

function usedPoints(record: Record<string, unknown> | null): number {
  if (!record) return 0;
  const state = STATE_BY_ID.get(recordStatus(record) ?? '');
  if (!state?.pointsDeducted) return 0;
  const deducted = finiteNumber(record.points_deducted);
  if (deducted !== null && deducted > 0) return deducted;
  const points = finiteNumber(record.points);
  return points !== null && points > 0 ? points : 0;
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
