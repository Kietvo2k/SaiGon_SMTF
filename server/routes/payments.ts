// POST /api/payments — ghi nhận nộp phạt mẫu (M1-FUNCTIONS, PLAN §4.1).
// Chỉ khi notified; chuyển paid, tạo payments/{id} và events/{seq} trong cùng transaction.
import { randomUUID } from 'node:crypto';
import { applyTransition, canPay, fineAmountOf, TransitionError } from '../../shared/rules/index.ts';
import type { ViolationRecord } from '../../shared/rules/index.ts';
import { TREASURY_ACCOUNT } from '../../shared/gen/catalog.ts';
import { requireActor } from '../lib/auth.ts';
import { HttpError, json, optionalString, readJson, requireString, stripUndefined } from '../lib/http.ts';
import { getFirebase } from '../lib/firebase.ts';
import { prepareEventCounter, readNextEventSeq, writeEventInTransaction } from '../lib/events.ts';

const PAYMENT_ID_PATTERN = /^[A-Za-z0-9_-]{3,80}$/;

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
  let paymentId: string;
  if (rawTransaction !== undefined && rawTransaction !== null && String(rawTransaction).trim() !== '') {
    paymentId = requireString(rawTransaction, 'transaction_id', { max: 80, pattern: PAYMENT_ID_PATTERN });
  } else {
    paymentId = `PAY-${randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase()}`;
  }

  const { db } = getFirebase();
  const prepared = await prepareEventCounter(db);
  const now = new Date().toISOString();

  const result = await db.runTransaction(async tx => {
    const violationRef = db.collection('violations').doc(violationId);
    const profileRef = db.collection('profiles').doc(actor.uid);
    const paymentRef = db.collection('payments').doc(paymentId);

    const violationSnap = await tx.get(violationRef);
    const profileSnap = await tx.get(profileRef);
    const paymentSnap = await tx.get(paymentRef);

    if (!violationSnap.exists) throw new HttpError(404, 'NOT_FOUND', 'Không có vi phạm');
    const violation = { ...violationSnap.data(), id: violationId, status: String(violationSnap.get('status') ?? '') } as ViolationRecord;
    const plates = profileSnap.exists && Array.isArray(profileSnap.get('linkedPlates'))
      ? profileSnap.get('linkedPlates') as unknown[] : [];
    if (!plates.includes(violation.plate)) {
      throw new HttpError(403, 'FORBIDDEN', 'Không có quyền nộp phạt cho vi phạm này');
    }

    // Dedup theo định danh giao dịch: gửi lại cùng mã cho cùng hồ sơ trả kết quả đã lưu.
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
    const amount = fineAmountOf(violation);
    const payment = stripUndefined({
      id: paymentId,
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
      updated_at: now,
      review: applied.record.review,
    });
    tx.create(paymentRef, payment);
    writeEventInTransaction(tx, prepared, seq, {
      type: 'payment.received',
      at: now,
      actor: actor.uid,
      role: 'citizen',
      target_type: 'payment',
      target_id: paymentId,
      payload: { violation_id: violationId, amount_vnd: amount },
    }, now);
    return {
      deduplicated: false,
      payment,
      violation: { id: violationId, status: 'paid' },
      effects: applied.effects,
      seq,
    };
  });

  return json(200, {
    id: paymentId,
    violation_id: violationId,
    status: result.violation.status,
    payment: result.payment,
    deduplicated: result.deduplicated,
    ...(result.seq !== null ? { seq: result.seq } : {}),
  });
}
