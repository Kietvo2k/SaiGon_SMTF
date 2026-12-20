// Ghi nhật ký `events/{seq}` với bộ đếm transaction (PLAN-2026-12 §4.2, §5; M1-FUNCTIONS, M1-HARDEN).
// Mọi thay đổi có ý nghĩa ghi một bản events, seq tăng liên tục kể cả khi ghi đồng thời.
import type { Firestore, DocumentReference, Transaction } from 'firebase-admin/firestore';
import { stripUndefined } from './http.ts';
import { addFirestoreReads, addFirestoreWrites } from './metrics.ts';
import { runTransactionWithRetry } from './transactions.ts';

export interface EventInput {
  type: string;
  at: string;
  actor: string;
  role: string;
  target_type?: string;
  target_id?: string;
  payload?: unknown;
}

export interface PreparedEventCounter {
  db: Firestore;
  counterRef: DocumentReference;
  fallback: number;
}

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
      const value = Number(latest.docs[0].get('seq'));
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

export function writeEventInTransaction(
  tx: Transaction,
  prepared: PreparedEventCounter,
  seq: number,
  event: EventInput,
  now: string,
  options: { writeCounter?: boolean } = {},
): void {
  const record = stripUndefined({
    seq,
    type: event.type,
    at: event.at,
    actor: event.actor,
    role: event.role,
    ...(event.target_type !== undefined ? { target_type: event.target_type } : {}),
    ...(event.target_id !== undefined ? { target_id: event.target_id } : {}),
    ...(event.payload !== undefined ? { payload: event.payload } : {}),
  });
  if (options.writeCounter !== false) {
    tx.set(prepared.counterRef, { value: seq, updated_at: now }, { merge: true });
    addFirestoreWrites(1);
  }
  tx.create(prepared.db.collection('events').doc(eventDocId(seq)), record);
  addFirestoreWrites(1);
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
