// POST /api/violations/:id/transition — chuyển trạng thái theo vòng đời (M1-FUNCTIONS).
// Luật cạnh/vai trò/hiệu ứng lấy nguyên từ shared/rules (không viết lại).
import { applyTransition, TransitionError } from '../../shared/rules/index.ts';
import type { ViolationRecord } from '../../shared/rules/index.ts';
import { requireActor } from '../lib/auth.ts';
import { HttpError, json, readJson, requireString, stripUndefined } from '../lib/http.ts';
import { getFirebase } from '../lib/firebase.ts';
import { prepareEventCounter, readNextEventSeq, writeEventInTransaction } from '../lib/events.ts';

function mapTransitionError(error: TransitionError): HttpError {
  if (error.code === 'ROLE_FORBIDDEN') {
    return new HttpError(403, 'FORBIDDEN', error.message, { from: error.from, to: error.to, role: error.role });
  }
  return new HttpError(409, 'CONFLICT', error.message, { from: error.from, to: error.to });
}

export async function transitionViolation(request: Request, id: string): Promise<Response> {
  const actor = await requireActor(request);
  if (!actor.role) {
    throw new HttpError(403, 'FORBIDDEN', 'Vai trò hiện tại không có quyền thực hiện thao tác này');
  }
  const body = await readJson(request);
  const to = requireString(body.to ?? body.status ?? body.target, 'to', { max: 32 });
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 1000) : '';
  // Biên lai là bản ghi payments; mọi lần nộp phạt đi qua POST /api/payments.
  if (to === 'paid') {
    throw new HttpError(409, 'CONFLICT', 'Dùng POST /api/payments để ghi nhận nộp phạt', {
      reason_code: 'PAYMENT_ENDPOINT_REQUIRED',
    });
  }

  const { db } = getFirebase();
  const prepared = await prepareEventCounter(db);
  const now = new Date().toISOString();

  const result = await db.runTransaction(async tx => {
    const violationRef = db.collection('violations').doc(id);
    const violationSnap = await tx.get(violationRef);
    if (!violationSnap.exists) throw new HttpError(404, 'NOT_FOUND', 'Không có vi phạm');
    const violation = { ...violationSnap.data(), id, status: String(violationSnap.get('status') ?? '') } as ViolationRecord;

    if (actor.role === 'citizen') {
      const profileSnap = await tx.get(db.collection('profiles').doc(actor.uid));
      const plates = profileSnap.exists && Array.isArray(profileSnap.get('linkedPlates'))
        ? profileSnap.get('linkedPlates') as unknown[] : [];
      if (!plates.includes(violation.plate)) {
        throw new HttpError(403, 'FORBIDDEN', 'Không có quyền thao tác vi phạm này');
      }
    }

    const seq = await readNextEventSeq(tx, prepared);
    let applied;
    try {
      applied = applyTransition(violation, to, { id: actor.uid, role: actor.role }, now);
    } catch (error) {
      if (error instanceof TransitionError) throw mapTransitionError(error);
      throw error;
    }
    const next = applied.record;
    const review = stripUndefined({ ...(next.review || {}), ...(note ? { note } : {}) });
    tx.update(violationRef, {
      status: next.status,
      points_deducted: next.points_deducted ?? 0,
      updated_at: now,
      review,
    });
    writeEventInTransaction(tx, prepared, seq, {
      type: `violation.${to}`,
      at: now,
      actor: actor.uid,
      role: actor.role,
      target_type: 'violation',
      target_id: id,
      payload: stripUndefined({
        from: violation.status,
        to,
        effects: applied.effects,
        ...(note ? { note } : {}),
      }),
    }, now);
    return {
      id,
      from: violation.status,
      status: next.status,
      points_deducted: next.points_deducted ?? 0,
      effects: applied.effects,
      review,
      seq,
    };
  });

  return json(200, result);
}
