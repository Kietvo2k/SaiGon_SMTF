// POST /api/violations/:id/transition — chuyển trạng thái theo vòng đời (M1-FUNCTIONS, M1-HARDEN).
// Luật cạnh/vai trò/hiệu ứng lấy nguyên từ shared/rules (không viết lại).
// appealed → upheld/cancelled chỉ đi qua /api/complaints/:id/resolve; vào appealed thì tạo/giữ
// một complaint đang mở trong cùng transaction.
import { applyTransition, TransitionError } from '../../shared/rules/index.ts';
import type { ViolationRecord } from '../../shared/rules/index.ts';
import { normalizeViolationAmounts } from '../lib/amounts.ts';
import { requireActor } from '../lib/auth.ts';
import { HttpError, json, readJson, requireString, stripUndefined } from '../lib/http.ts';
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
  // Kết quả khiếu nại chỉ qua endpoint resolve (kèm complaint + lý do bắt buộc).
  if (to === 'upheld' || to === 'cancelled') {
    throw new HttpError(409, 'CONFLICT', 'Dùng POST /api/complaints/:id/resolve để xử lý kháng cáo', {
      reason_code: 'COMPLAINT_ENDPOINT_REQUIRED',
    });
  }

  const { db, rtdb } = getFirebase();
  const prepared = await prepareEventCounter(db);
  const now = new Date().toISOString();
  await ensureLiveSummary(db, rtdb, now);

  const result = await db.runTransaction(async tx => {
    const violationRef = db.collection('violations').doc(id);
    const violationSnap = await tx.get(violationRef);
    addFirestoreReads(1);
    if (!violationSnap.exists) throw new HttpError(404, 'NOT_FOUND', 'Không có vi phạm');
    const violation = { ...violationSnap.data(), id, status: String(violationSnap.get('status') ?? '') } as ViolationRecord;

    if (actor.role === 'citizen') {
      const profileSnap = await tx.get(db.collection('profiles').doc(actor.uid));
      addFirestoreReads(1);
      const plates = profileSnap.exists && Array.isArray(profileSnap.get('linkedPlates'))
        ? profileSnap.get('linkedPlates') as unknown[] : [];
      if (!plates.includes(violation.plate)) {
        throw new HttpError(403, 'FORBIDDEN', 'Không có quyền thao tác vi phạm này');
      }
    }

    let complaintId: string | null = null;
    let createComplaint = false;
    if (to === 'appealed') {
      const openComplaints = await tx.get(
        db.collection('complaints').where('violation_id', '==', id).where('status', '==', 'open'),
      );
      addFirestoreReads(1 + openComplaints.docs.length);
      if (!openComplaints.empty) {
        complaintId = openComplaints.docs[0].id;
      } else {
        complaintId = `CMP-${id}`.slice(0, 80);
        createComplaint = true;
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
    const amounts = normalizeViolationAmounts(violation);
    tx.update(violationRef, {
      status: next.status,
      points_deducted: next.points_deducted ?? 0,
      fine_vnd: amounts.fine_vnd,
      points: amounts.points,
      updated_at: now,
      review,
      seq,
    });
    addFirestoreWrites(1);

    if (createComplaint && complaintId) {
      const complaintRef = db.collection('complaints').doc(complaintId);
      tx.set(complaintRef, stripUndefined({
        id: complaintId,
        violation_id: id,
        user_id: actor.uid,
        kind: 'other',
        message: note || 'Kháng cáo vi phạm',
        status: 'open',
        created_at: now,
        updated_at: now,
      }));
      addFirestoreWrites(1);
    }

    const event: EventInput = {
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
        ...(complaintId ? { complaint_id: complaintId } : {}),
      }),
      live: {
        id,
        code: typeof violation.violation_code === 'string' ? violation.violation_code : null,
        node: typeof violation.node_id === 'string' ? violation.node_id : null,
      },
    };
    writeEventInTransaction(tx, prepared, seq, event, now);
    const nextRecord = {
      status: next.status,
      points_deducted: next.points_deducted ?? 0,
      fine_vnd: amounts.fine_vnd,
      points: amounts.points,
    };
    const delta: LiveSummaryDelta = liveSummaryDelta(violation, nextRecord);
    const entry: EventEntry = { seq, event };
    return {
      id,
      from: violation.status,
      status: next.status,
      points_deducted: next.points_deducted ?? 0,
      effects: applied.effects,
      review,
      seq,
      ...(complaintId ? { complaint_id: complaintId } : {}),
      __live: { entry, delta },
    };
  });

  const live = (result as { __live?: { entry: EventEntry; delta: LiveSummaryDelta } }).__live;
  delete (result as { __live?: unknown }).__live;
  if (live) {
    await publishLiveEvents(rtdb, liveSummariesOf([live.entry]));
    await applyLiveSummaryDelta(rtdb, live.delta, live.entry.seq, now);
  }

  return json(200, result);
}
