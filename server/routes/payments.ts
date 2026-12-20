// POST /api/payments — ghi nhận nộp phạt mẫu (M1-FUNCTIONS, M1-HARDEN; PLAN §4.1).
// Chỉ khi notified và fine_vnd > 0; chuyển paid, tạo payments/{uid}_{transaction_id} và events/{seq}
// trong cùng transaction. Hai lần nộp song song cho một vi phạm chỉ một lần thành công.
import { randomUUID } from 'node:crypto';
import { applyTransition, canPay, fineAmountOf, TransitionError } from '../../shared/rules/index.ts';
import type { ViolationRecord } from '../../shared/rules/index.ts';
import { TREASURY_ACCOUNT } from '../../shared/gen/catalog.ts';
import { normalizeViolationAmounts } from '../lib/amounts.ts';
import { requireActor } from '../lib/auth.ts';
import { HttpError, json, optionalString, readJson, requireString, stripUndefined } from '../lib/http.ts';
import { getFirebase } from '../lib/firebase.ts';
import { addFirestoreReads, addFirestoreWrites } from '../lib/metrics.ts';
import {
  prepareEventCounter,
  readNextEventSeq,
  writeEventInTransaction,
  liveSummariesOf,
} from '../lib/events.ts';
import type { EventEntry, EventInput } from '../lib/events.ts';
import {
  applyLiveSummaryDelta,
  ensureLiveSummary,
  publishLiveEvents,
} from '../lib/live.ts';
import { liveSummaryDelta } from '../../shared/transport/live.ts';
import type { LiveSummaryDelta } from '../../shared/transport/live.ts';

const TRANSACTION_ID_PATTERN = /^[A-Za-z0-9_-]{3,80}$/;

export async function createPayment(request: Request): Promise<Response> {
  const actor = await requireActor(request, ['citizen']);
  const body = await readJson(request);
  const violationId = requireString(body.violation_id ?? body.violationId, 'violation_id', {
    max: 120,
    pattern: /^[A-Za-z0-9_-]+$/,
  });
  const method = optionalString(body.method, 'method', { max: 32, pattern: /^[A-Za-z0-9_-]+$/ }) || 'vietqr';
  const rawTransaction = body.transaction_id ?? body.transactionId ?? body.payment_id ?? body.paymentId
    ?? request.headers.get('idempotency-key');
  let transactionId: string;
  if (rawTransaction !== undefined && rawTransaction !== null && String(rawTransaction).trim() !== '') {
    transactionId = requireString(rawTransaction, 'transaction_id', { max: 80, pattern: TRANSACTION_ID_PATTERN });
  } else {
    transactionId = `PAY-${randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase()}`;
  }
  // Mã tài liệu cố định theo (uid, transaction_id): một giao dịch chỉ tạo một biên lai.
  const paymentDocId = `${actor.uid}_${transactionId}`;

  const { db, rtdb } = getFirebase();
  const prepared = await prepareEventCounter(db);
  const now = new Date().toISOString();
  await ensureLiveSummary(db, rtdb, now);

  const result = await db.runTransaction(async tx => {
    const violationRef = db.collection('violations').doc(violationId);
    const profileRef = db.collection('profiles').doc(actor.uid);
    const paymentRef = db.collection('payments').doc(paymentDocId);

    const violationSnap = await tx.get(violationRef);
    addFirestoreReads(1);
    const profileSnap = await tx.get(profileRef);
    addFirestoreReads(1);
    const paymentSnap = await tx.get(paymentRef);
    addFirestoreReads(1);

    if (!violationSnap.exists) throw new HttpError(404, 'NOT_FOUND', 'Không có vi phạm');
    const violation = { ...violationSnap.data(), id: violationId, status: String(violationSnap.get('status') ?? '') } as ViolationRecord;
    const plates = profileSnap.exists && Array.isArray(profileSnap.get('linkedPlates'))
      ? profileSnap.get('linkedPlates') as unknown[] : [];
    if (!plates.includes(violation.plate)) {
      throw new HttpError(403, 'FORBIDDEN', 'Không có quyền nộp phạt cho vi phạm này');
    }

    // Dedup theo (uid, mã giao dịch): gửi lại cùng mã cho cùng vi phạm trả kết quả đã lưu.
    if (paymentSnap.exists) {
      const existing = paymentSnap.data() as Record<string, unknown>;
      if (existing.violation_id === violationId && existing.user_id === actor.uid) {
        return {
          deduplicated: true,
          payment: existing,
          violation: { id: violationId, status: violation.status },
          seq: null as number | null,
        };
      }
      throw new HttpError(409, 'CONFLICT', 'Mã giao dịch đã dùng cho hồ sơ khác');
    }

    const amount = fineAmountOf(violation);
    if (!(amount > 0)) {
      throw new HttpError(422, 'VALIDATION', 'Vi phạm chưa có mức phạt đã xác minh (fine_vnd bằng 0)', {
        reason_code: 'FINE_ZERO',
        fine_vnd: amount,
      });
    }

    if (!canPay(violation, 'citizen')) {
      throw new HttpError(409, 'CONFLICT', 'Chỉ nộp phạt được khi vi phạm ở trạng thái đã thông báo (notified)', {
        status: violation.status,
      });
    }

    let applied;
    try {
      applied = applyTransition(violation, 'paid', { id: actor.uid, role: 'citizen' }, now);
    } catch (error) {
      if (error instanceof TransitionError) throw new HttpError(409, 'CONFLICT', error.message, { from: error.from, to: error.to });
      throw error;
    }

    const seq = await readNextEventSeq(tx, prepared);
    const amounts = normalizeViolationAmounts(violation);
    const payment = stripUndefined({
      id: paymentDocId,
      transaction_id: transactionId,
      violation_id: violationId,
      user_id: actor.uid,
      amount_vnd: amount,
      currency: TREASURY_ACCOUNT.currency,
      method,
      status: 'received',
      paid_at: now,
      created_at: now,
    }) as Record<string, unknown>;

    tx.update(violationRef, {
      status: 'paid',
      points_deducted: applied.record.points_deducted ?? 0,
      fine_vnd: amounts.fine_vnd,
      points: amounts.points,
      updated_at: now,
      review: applied.record.review,
      seq,
    });
    addFirestoreWrites(1);
    tx.create(paymentRef, payment);
    addFirestoreWrites(1);
    const event: EventInput = {
      type: 'payment.received',
      at: now,
      actor: actor.uid,
      role: 'citizen',
      target_type: 'payment',
      target_id: paymentDocId,
      payload: { violation_id: violationId, amount_vnd: amount, transaction_id: transactionId },
      live: {
        id: violationId,
        code: typeof violation.violation_code === 'string' ? violation.violation_code : null,
        node: typeof violation.node_id === 'string' ? violation.node_id : null,
      },
    };
    writeEventInTransaction(tx, prepared, seq, event, now);
    const nextRecord = {
      status: 'paid',
      points_deducted: applied.record.points_deducted ?? 0,
      fine_vnd: amounts.fine_vnd,
      points: amounts.points,
    };
    const delta: LiveSummaryDelta = liveSummaryDelta(violation, nextRecord);
    const entry: EventEntry = { seq, event };
    return {
      deduplicated: false,
      payment,
      violation: { id: violationId, status: 'paid' },
      effects: applied.effects,
      seq,
      __live: { entry, delta },
    };
  });

  const live = (result as { __live?: { entry: EventEntry; delta: LiveSummaryDelta } }).__live;
  delete (result as { __live?: unknown }).__live;
  if (live) {
    await publishLiveEvents(rtdb, liveSummariesOf([live.entry]));
    await applyLiveSummaryDelta(rtdb, live.delta, live.entry.seq, now);
  }

  return json(200, {
    id: paymentDocId,
    transaction_id: transactionId,
    violation_id: violationId,
    status: result.violation.status,
    payment: result.payment,
    deduplicated: result.deduplicated,
    ...(result.seq !== null ? { seq: result.seq } : {}),
  });
}
