// Ghi nhật ký `events/{batch}` theo lô (một tài liệu chứa mảng ≤ 20 sự kiện, khoá bắt đầu bằng seq đầu)
// với bộ đếm counters/events một lần cho cả lô và seq ghi vào chính tài liệu vi phạm (M1-QUOTA).
import type { Firestore, DocumentReference, Transaction } from 'firebase-admin/firestore';
import { stripUndefined } from './http.ts';
import { addFirestoreReads, addFirestoreWrites } from './metrics.ts';
import { runTransactionWithRetry } from './transactions.ts';
import type { LiveEventSummary } from '../../shared/transport/live.ts';

export interface EventInput {
  type: string;
  at: string;
  actor: string;
  role: string;
  target_type?: string;
  target_id?: string;
  payload?: unknown;
  /** Tóm tắt công khai cho live/events: chỉ id, mã, nút; không biển số/hồ sơ. */
  live?: { id?: string; code?: string | null; node?: string | null };
}

export interface PreparedEventCounter {
  db: Firestore;
  counterRef: DocumentReference;
  fallback: number;
}

export interface EventEntry {
  seq: number;
  event: EventInput;
}

export const EVENTS_BATCH_MAX = 20;

// Đọc trước bộ đếm; nếu chưa có thì lấy seq lớn nhất hiện có làm mốc (seed có sẵn 1..8).
export async function prepareEventCounter(db: Firestore): Promise<PreparedEventCounter> {
  const counterRef = db.collection('counters').doc('events');
  let fallback = 0;
  const counterSnap = await counterRef.get();
  addFirestoreReads(1);
  if (!counterSnap.exists) {
    const latest = await db.collection('events').orderBy('seq', 'desc').limit(1).get();
    addFirestoreReads(Math.max(1, latest.docs.length));
    if (!latest.empty) {
      const doc = latest.docs[0];
      const value = Number(doc.get('seq_max') ?? doc.get('seq') ?? doc.id);
      fallback = Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
    }
  }
  return { db, counterRef, fallback };
}

// Phải gọi trong pha đọc của transaction (trước mọi lệnh ghi).
export async function readNextEventSeq(tx: Transaction, prepared: PreparedEventCounter): Promise<number> {
  const snap = await tx.get(prepared.counterRef);
  addFirestoreReads(1);
  const current = snap.exists ? Number(snap.get('value')) || 0 : prepared.fallback;
  return Math.max(0, Math.floor(current)) + 1;
}

export function eventDocId(seq: number): string {
  return String(seq).padStart(4, '0');
}

function eventRecord(seq: number, event: EventInput): Record<string, unknown> {
  return stripUndefined({
    seq,
    type: event.type,
    at: event.at,
    actor: event.actor,
    role: event.role,
    ...(event.target_type !== undefined ? { target_type: event.target_type } : {}),
    ...(event.target_id !== undefined ? { target_id: event.target_id } : {}),
    ...(event.payload !== undefined ? { payload: event.payload } : {}),
  });
}

// Ghi cả lô vào một tài liệu events duy nhất; bộ đếm chỉ ghi một lần cho lô.
export function writeEventsInTransaction(
  tx: Transaction,
  prepared: PreparedEventCounter,
  entries: EventEntry[],
  now: string,
  options: { writeCounter?: boolean } = {},
): void {
  if (!entries.length) return;
  const sorted = [...entries].sort((a, b) => a.seq - b.seq).slice(0, EVENTS_BATCH_MAX);
  const firstSeq = sorted[0].seq;
  const lastSeq = sorted[sorted.length - 1].seq;
  if (options.writeCounter !== false) {
    tx.set(prepared.counterRef, { value: lastSeq, updated_at: now }, { merge: true });
    addFirestoreWrites(1);
  }
  const batch = stripUndefined({
    seq: firstSeq,
    seq_max: lastSeq,
    count: sorted.length,
    events: sorted.map(entry => eventRecord(entry.seq, entry.event)),
    created_at: now,
  });
  tx.create(prepared.db.collection('events').doc(eventDocId(firstSeq)), batch);
  addFirestoreWrites(1);
}

export function writeEventInTransaction(
  tx: Transaction,
  prepared: PreparedEventCounter,
  seq: number,
  event: EventInput,
  now: string,
  options: { writeCounter?: boolean } = {},
): void {
  writeEventsInTransaction(tx, prepared, [{ seq, event }], now, options);
}

// Ghi một sự kiện độc lập (dùng cho lệnh RTDB). Trả về seq đã cấp.
export async function appendEvent(db: Firestore, event: EventInput, now: string): Promise<number> {
  const prepared = await prepareEventCounter(db);
  return runTransactionWithRetry(db, async tx => {
    const seq = await readNextEventSeq(tx, prepared);
    writeEventInTransaction(tx, prepared, seq, event, now);
    return seq;
  });
}

// Tóm tắt công khai cho live/events: chỉ giữ id, seq, loại, mã, nút, thời điểm.
export function liveSummaryOf(entry: EventEntry): LiveEventSummary {
  const event = entry.event;
  const payload = event.payload && typeof event.payload === 'object' && !Array.isArray(event.payload)
    ? event.payload as Record<string, unknown>
    : {};
  const code = event.live?.code
    ?? (typeof payload.violation_code === 'string' ? payload.violation_code : null);
  const node = event.live?.node
    ?? (typeof payload.node_id === 'string' ? payload.node_id : null);
  // Không rơi về target_id: với sự kiện cán bộ/lệnh, target_id có thể là uid hoặc id nội bộ.
  // Chỉ id vi phạm VIO-... (do buildLiveEventSummary kiểm mẫu) mới được phép ra công khai.
  const summary: LiveEventSummary = {
    seq: entry.seq,
    type: event.type,
    code: code ?? null,
    node: node ?? null,
    at: event.at,
  };
  if (typeof event.live?.id === 'string' && event.live.id) summary.id = event.live.id;
  return summary;
}

export function liveSummariesOf(entries: EventEntry[]): LiveEventSummary[] {
  return entries.map(liveSummaryOf);
}
