// Trạng thái sống công khai trên RTDB: live/events (vòng đệm 200 tóm tắt, không dữ liệu cá nhân)
// và live/summary (bộ đếm theo trạng thái + tổng tiền, cập nhật bằng ServerValue.increment) (M1-QUOTA).
import { AggregateField } from 'firebase-admin/firestore';
import type { Firestore, Query } from 'firebase-admin/firestore';
import { ServerValue } from 'firebase-admin/database';
import type { Database } from 'firebase-admin/database';
import { VIOLATION_LIFECYCLE } from '../../shared/gen/catalog.ts';
import { LIVE_EVENTS_LIMIT } from '../../shared/transport/budget.ts';
import {
  LIVE_EVENTS_PATH,
  LIVE_SUMMARY_PATH,
  buildLiveEventSummary,
  emptyLiveSummary,
  liveEventList,
  normalizeLiveSummary,
} from '../../shared/transport/live.ts';
import type { LiveEventSummary, LiveSummary, LiveSummaryDelta } from '../../shared/transport/live.ts';
import {
  addFirestoreReads,
  addRtdbBytesDownloaded,
  addRtdbReads,
  addRtdbWrites,
} from './metrics.ts';

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function finiteOrZero(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function byteLength(value: unknown): number {
  try {
    return Buffer.byteLength(JSON.stringify(value ?? null), 'utf8');
  } catch {
    return 0;
  }
}

export async function readLatestEventSeqFromFirestore(db: Firestore): Promise<number> {
  const latest = await db.collection('events').orderBy('seq', 'desc').limit(1).get();
  addFirestoreReads(Math.max(1, latest.docs.length));
  if (latest.empty) return 0;
  const data = latest.docs[0].data() as Record<string, unknown>;
  const raw = data.seq_max ?? data.seq ?? latest.docs[0].id;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

async function countStatus(db: Firestore, status: string): Promise<number> {
  const snap = await db.collection('violations').where('status', '==', status).count().get();
  addFirestoreReads(1);
  return finiteOrZero((snap.data() as { count?: number }).count);
}

async function sumField(query: Query, field: string): Promise<number> {
  const snap = await query.aggregate({ total: AggregateField.sum(field) }).get();
  addFirestoreReads(1);
  return finiteOrZero((snap.data() as { total?: number | null }).total ?? 0);
}

// Dựng live/summary từ count()/sum() trên Firestore: 8 count + 7 sum (tiền/điểm) + 1 đọc seq cuối,
// không quét toàn bộ danh sách vi phạm (M1-LIVE-FIX). Điểm GPLX tính đúng ngữ nghĩa shared/rules:
// ưu tiên points_deducted khi có (kể cả 0, kẹp âm về 0), thiếu trường thì dùng points.
async function readLiveBaseline(db: Firestore, now: string): Promise<LiveSummary> {
  const states = VIOLATION_LIFECYCLE.states;
  const counts = await Promise.all(states.map(state => countStatus(db, state.id)));
  const summary = emptyLiveSummary();
  states.forEach((state, index) => {
    summary.byStatus[state.id] = counts[index];
  });
  const pointStatuses = states.filter(state => state.pointsDeducted).map(state => state.id);
  const dueStatuses = states.filter(state => state.paymentAllowed).map(state => state.id);
  const violations = db.collection('violations');
  const pointQuery = () => violations.where('status', 'in', pointStatuses);
  const [totalRaw, dueRaw, paidRaw, deductedSum, pointsWithDeducted, pointsWithNegative, pointsAll] = await Promise.all([
    pointStatuses.length
      ? sumField(pointQuery(), 'fine_vnd')
      : Promise.resolve(0),
    dueStatuses.length
      ? sumField(violations.where('status', 'in', dueStatuses), 'fine_vnd')
      : Promise.resolve(0),
    sumField(violations.where('status', '==', 'paid'), 'fine_vnd'),
    pointStatuses.length
      ? sumField(pointQuery().where('points_deducted', '>=', 0), 'points_deducted')
      : Promise.resolve(0),
    pointStatuses.length
      ? sumField(pointQuery().where('points_deducted', '>=', 0), 'points')
      : Promise.resolve(0),
    pointStatuses.length
      ? sumField(pointQuery().where('points_deducted', '<', 0), 'points')
      : Promise.resolve(0),
    pointStatuses.length
      ? sumField(pointQuery(), 'points')
      : Promise.resolve(0),
  ]);
  // Tài liệu thiếu points_deducted (không khớp bộ lọc >=0 hay <0): cộng points như licensePointsUsed.
  const pointsMissingField = Math.max(0, pointsAll - pointsWithDeducted - pointsWithNegative);
  const pointsUsed = deductedSum + pointsMissingField;
  summary.totalAmount = totalRaw;
  summary.dueAmount = dueRaw;
  summary.paidAmount = paidRaw;
  summary.licensePointsUsed = pointsUsed;
  summary.last_seq = await readLatestEventSeqFromFirestore(db);
  summary.updated_at = now;
  // Giá trị âm bất thường vẫn giữ nguyên để thấy sai lệch, log cảnh báo và đánh dấu dirty.
  const normalized = normalizeLiveSummary(summary);
  summary.dirty = normalized ? normalized.dirty : false;
  return summary;
}

export interface LiveSyncInput {
  items?: Array<Partial<LiveEventSummary> | null | undefined>;
  delta?: LiveSummaryDelta | null;
  lastSeq?: number | null;
  now?: string;
}

// Đánh dấu live/summary cần đối soát sau khi đồng bộ sau commit lỗi.
export async function markLiveSummaryDirty(rtdb: Database, now = new Date().toISOString()): Promise<void> {
  try {
    await rtdb.ref(LIVE_SUMMARY_PATH).update({ dirty: true, updated_at: now });
    addRtdbWrites(1);
  } catch (error) {
    console.error('Không đánh dấu được live/summary dirty:', error);
  }
}

// Đẩy sự kiện + tăng summary sau khi Firestore đã commit. Lỗi RTDB không được làm route trả 500:
// ghi log và đánh dấu dirty để cron/admin đối soát lại sau (M1-LIVE-FIX).
export async function syncLiveAfterCommit(rtdb: Database, input: LiveSyncInput): Promise<boolean> {
  const now = input.now ?? new Date().toISOString();
  try {
    if (input.items && input.items.length) await publishLiveEvents(rtdb, input.items);
    if (input.delta || (typeof input.lastSeq === 'number' && Number.isFinite(input.lastSeq) && input.lastSeq > 0)) {
      await applyLiveSummaryDelta(rtdb, input.delta ?? null, input.lastSeq ?? null, now);
    }
    return true;
  } catch (error) {
    console.error('Không đồng bộ được live/summary sau commit:', error);
    await markLiveSummaryDirty(rtdb, now);
    return false;
  }
}

// Dựng lại live/summary từ count()/sum() (không quét toàn bộ), dùng cho cron/admin đối soát.
export async function rebuildLiveSummary(
  db: Firestore,
  rtdb: Database,
  now = new Date().toISOString(),
): Promise<LiveSummary> {
  const baseline = await readLiveBaseline(db, now);
  await rtdb.ref(LIVE_SUMMARY_PATH).set(baseline);
  addRtdbWrites(1);
  return baseline;
}

// Bảo đảm live/summary có số nền trước khi áp các phép tăng của lượt ghi hiện tại.
// Gọi trước transaction Firestore để số nền là trạng thái trước lượt ghi.
export async function ensureLiveSummary(
  db: Firestore,
  rtdb: Database,
  now = new Date().toISOString(),
): Promise<void> {
  const ref = rtdb.ref(LIVE_SUMMARY_PATH);
  const current = await ref.once('value');
  addRtdbReads(1);
  addRtdbBytesDownloaded(byteLength(current.val()));
  if (normalizeLiveSummary(current.val())) return;
  const baseline = await readLiveBaseline(db, now);
  await ref.transaction(value => {
    if (normalizeLiveSummary(value)) return value;
    return baseline;
  });
  addRtdbWrites(1);
}

export async function applyLiveSummaryDelta(
  rtdb: Database,
  delta: LiveSummaryDelta | null | undefined,
  lastSeq: number | null | undefined,
  now = new Date().toISOString(),
): Promise<void> {
  const updates: Record<string, unknown> = {};
  if (delta) {
    for (const [status, value] of Object.entries(delta.byStatus)) {
      if (!value) continue;
      updates[`byStatus/${status}`] = ServerValue.increment(value);
    }
    for (const field of ['totalAmount', 'dueAmount', 'paidAmount', 'licensePointsUsed'] as const) {
      const value = delta[field];
      if (value) updates[field] = ServerValue.increment(value);
    }
  }
  if (Object.keys(updates).length) {
    updates.updated_at = now;
    await rtdb.ref(LIVE_SUMMARY_PATH).update(updates);
    addRtdbWrites(1);
  }
  if (typeof lastSeq === 'number' && Number.isFinite(lastSeq) && lastSeq > 0) {
    await rtdb.ref(`${LIVE_SUMMARY_PATH}/last_seq`).transaction(current => {
      const currentValue = typeof current === 'number' && Number.isFinite(current) ? current : 0;
      return Math.max(currentValue, Math.floor(lastSeq));
    });
    addRtdbWrites(1);
  }
}

// Vòng đệm giữ N=200 mục cuối, khoá theo seq, cắt mục cũ nhất khi vượt N.
export async function publishLiveEvents(
  rtdb: Database,
  items: Array<Partial<LiveEventSummary> | null | undefined>,
): Promise<void> {
  const summaries = items
    .map(item => buildLiveEventSummary(item))
    .filter((item): item is LiveEventSummary => item !== null);
  if (!summaries.length) return;
  const ref = rtdb.ref(LIVE_EVENTS_PATH);
  await ref.transaction(current => {
    const map: Record<string, LiveEventSummary> = {};
    for (const item of liveEventList(current)) {
      map[String(item.seq)] = item;
    }
    for (const item of summaries) map[String(item.seq)] = item;
    const seqs = Object.keys(map).map(Number)
      .filter(value => Number.isInteger(value) && value > 0)
      .sort((a, b) => a - b);
    while (seqs.length > LIVE_EVENTS_LIMIT) {
      const dropped = seqs.shift();
      if (dropped !== undefined) delete map[String(dropped)];
    }
    return map;
  });
  addRtdbReads(1);
  addRtdbWrites(1);
}

export interface LiveFeedPayload {
  summary: LiveSummary | null;
  events: LiveEventSummary[];
  last_seq: number;
}

export async function readLiveFeed(rtdb: Database): Promise<LiveFeedPayload> {
  const [summarySnap, eventsSnap] = await Promise.all([
    rtdb.ref(LIVE_SUMMARY_PATH).once('value'),
    rtdb.ref(LIVE_EVENTS_PATH).once('value'),
  ]);
  addRtdbReads(2);
  addRtdbBytesDownloaded(byteLength(summarySnap.val()) + byteLength(eventsSnap.val()));
  const summary = normalizeLiveSummary(summarySnap.val());
  const events = liveEventList(eventsSnap.val());
  const lastSeq = Math.max(
    summary?.last_seq ?? 0,
    events.length ? events[events.length - 1].seq : 0,
  );
  return { summary, events, last_seq: lastSeq };
}

export function latestLiveEventSeq(events: LiveEventSummary[]): number {
  return events.reduce((max, item) => Math.max(max, item.seq), 0);
}

// Trả về bản summary mới sau khi cộng delta (dùng cho test hoặc nơi cần đọc lại).
export function applyDeltaToSummary(
  summary: LiveSummary,
  delta: LiveSummaryDelta,
  lastSeq?: number,
  now?: string,
): LiveSummary {
  const next: LiveSummary = {
    ...summary,
    byStatus: { ...summary.byStatus },
    updated_at: now ?? summary.updated_at,
  };
  for (const [status, value] of Object.entries(delta.byStatus)) {
    next.byStatus[status] = (next.byStatus[status] ?? 0) + value;
  }
  next.totalAmount += delta.totalAmount;
  next.dueAmount += delta.dueAmount;
  next.paidAmount += delta.paidAmount;
  next.licensePointsUsed += delta.licensePointsUsed;
  if (typeof lastSeq === 'number' && Number.isFinite(lastSeq)) {
    next.last_seq = Math.max(next.last_seq, Math.floor(lastSeq));
  }
  return next;
}

export function liveFeedCacheControl(): string {
  return 's-maxage=5, stale-while-revalidate=25';
}

export type { LiveEventSummary, LiveSummary, LiveSummaryDelta };
