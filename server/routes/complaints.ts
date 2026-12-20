// POST /api/complaints/:id/resolve — cán bộ xử lý khiếu nại (M1-FUNCTIONS, M1-HARDEN).
// confirm: giữ vi phạm (appealed → upheld, khiếu nại rejected);
// dismiss: gỡ vi phạm (appealed → cancelled, hoàn điểm theo shared/rules, khiếu nại resolved).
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

export async function resolveComplaint(request: Request, id: string): Promise<Response> {
  const actor = await requireActor(request, ['officer', 'commander', 'admin']);
  const body = await readJson(request);
  const action = requireString(body.action, 'action', { max: 16 });
  if (action !== 'confirm' && action !== 'dismiss') {
    throw new HttpError(422, 'VALIDATION', 'action phải là confirm hoặc dismiss');
  }
  const note = requireString(body.note, 'note', { max: 1000 });
  const target = action === 'confirm' ? 'upheld' : 'cancelled';
  const complaintStatus = action === 'confirm' ? 'rejected' : 'resolved';

  const { db, rtdb } = getFirebase();
  const prepared = await prepareEventCounter(db);
  const now = new Date().toISOString();
  await ensureLiveSummary(db, rtdb, now);

  const result = await db.runTransaction(async tx => {
    const complaintRef = db.collection('complaints').doc(id);
    const complaintSnap = await tx.get(complaintRef);
    addFirestoreReads(1);
    if (!complaintSnap.exists) throw new HttpError(404, 'NOT_FOUND', 'Không có khiếu nại');
    const complaint = complaintSnap.data() as Record<string, unknown>;
    if (complaint.status !== 'open') {
      throw new HttpError(409, 'CONFLICT', `Khiếu nại đã ${String(complaint.status)}`);
    }
    const violationId = typeof complaint.violation_id === 'string' ? complaint.violation_id : '';
    if (!violationId) throw new HttpError(409, 'CONFLICT', 'Khiếu nại thiếu vi phạm liên quan');

    const violationRef = db.collection('violations').doc(violationId);
    const violationSnap = await tx.get(violationRef);
    addFirestoreReads(1);
    if (!violationSnap.exists) throw new HttpError(404, 'NOT_FOUND', 'Không có vi phạm của khiếu nại');
    const violation = { ...violationSnap.data(), id: violationId, status: String(violationSnap.get('status') ?? '') } as ViolationRecord;

    const seq = await readNextEventSeq(tx, prepared);
    let applied;
    try {
      applied = applyTransition(violation, target, { id: actor.uid, role: actor.role }, now);
    } catch (error) {
      if (error instanceof TransitionError) {
        if (error.code === 'ROLE_FORBIDDEN') throw new HttpError(403, 'FORBIDDEN', error.message, { from: error.from, to: error.to });
        throw new HttpError(409, 'CONFLICT', error.message, { from: error.from, to: error.to });
      }
      throw error;
    }
    const next = applied.record;
    const review = stripUndefined({ ...(next.review || {}), note });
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
    tx.update(complaintRef, stripUndefined({
      status: complaintStatus,
      resolution: note,
      resolved_at: now,
      resolved_by: actor.uid,
      updated_at: now,
    }));
    addFirestoreWrites(1);
    const event: EventInput = {
      type: 'complaint.resolved',
      at: now,
      actor: actor.uid,
      role: actor.role,
      target_type: 'complaint',
      target_id: id,
      payload: stripUndefined({
        violation_id: violationId,
        action,
        violation_status: next.status,
        effects: applied.effects,
      }),
      live: {
        id: violationId,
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
      status: complaintStatus,
      resolution: note,
      resolved_at: now,
      resolved_by: actor.uid,
      violation: { id: violationId, status: next.status, points_deducted: next.points_deducted ?? 0 },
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

  return json(200, result);
}
