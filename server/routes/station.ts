// POST /api/station/events — trạm giữ lease gửi lô bản ghi (≤ 20) (M1-HARDEN).
// Cùng bộ đếm counters/events trong một transaction nên chỉ Function cấp seq cho events;
// vi phạm được ghi needs_review kèm fine_vnd/points chuẩn hoá bằng shared/rules.
import { requireActor } from '../lib/auth.ts';
import { HttpError, json, readJson, requireString, stripUndefined } from '../lib/http.ts';
import { getFirebase } from '../lib/firebase.ts';
import { normalizeViolationAmounts } from '../lib/amounts.ts';
import { addFirestoreReads, addFirestoreWrites } from '../lib/metrics.ts';
import { runTransactionWithRetry } from '../lib/transactions.ts';
import {
  prepareEventCounter,
  readNextEventSeq,
  writeEventInTransaction,
} from '../lib/events.ts';

export const STATION_EVENTS_MAX_BATCH = 20;
const ID_PATTERN = /^[A-Za-z0-9_-]{1,120}$/;
const VIOLATION_ALLOWED_KEYS = [
  'id', 'violation_code', 'plate', 'plate_format', 'vehicle_class', 'vehicle_color',
  'vehicle_id', 'cycle_id', 'owner_name', 'owner_phone', 'is_scenario_plate',
  'occurred_at', 'node_id', 'node_osm_id', 'node_label', 'camera_id', 'confidence',
  'penalty', 'sim', 'excess_kmh', 'signal',
] as const;

interface StationEventItem {
  violation: Record<string, unknown>;
  type: string;
  at: string;
  payload: unknown;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}

function sanitizeViolation(raw: Record<string, unknown>, now: string): Record<string, unknown> {
  const id = requireString(raw.id, 'violation.id', { max: 120, pattern: ID_PATTERN });
  const violationCode = requireString(raw.violation_code ?? raw.code, 'violation.violation_code', { max: 32 });
  const plate = requireString(raw.plate, 'violation.plate', { max: 24 });
  const vehicleClass = requireString(raw.vehicle_class, 'violation.vehicle_class', { max: 32 });
  const occurredAt = requireString(raw.occurred_at, 'violation.occurred_at', { max: 40 });
  const nodeId = requireString(raw.node_id, 'violation.node_id', { max: 32 });
  const cameraId = requireString(raw.camera_id, 'violation.camera_id', { max: 32 });

  const picked: Record<string, unknown> = {};
  for (const key of VIOLATION_ALLOWED_KEYS) {
    if (raw[key] !== undefined) picked[key] = raw[key];
  }
  const base: Record<string, unknown> = {
    ...picked,
    id,
    violation_code: violationCode,
    status: 'needs_review',
    plate,
    vehicle_class: vehicleClass,
    occurred_at: occurredAt,
    node_id: nodeId,
    camera_id: cameraId,
    created_at: now,
    updated_at: now,
  };
  const penalty = picked.penalty;
  if (penalty !== undefined && !asRecord(penalty)) delete base.penalty;
  const amounts = normalizeViolationAmounts(base as unknown as Parameters<typeof normalizeViolationAmounts>[0]);
  base.fine_vnd = amounts.fine_vnd;
  base.points = amounts.points;
  return stripUndefined(base);
}

function parseItem(raw: unknown, now: string, index: number): StationEventItem {
  const item = asRecord(raw);
  if (!item) throw new HttpError(422, 'VALIDATION', `Bản ghi ${index} phải là đối tượng JSON`);
  const violationRaw = asRecord(item.violation) ?? (item.id !== undefined ? item : null);
  if (!violationRaw) throw new HttpError(422, 'VALIDATION', `Bản ghi ${index} thiếu violation`);
  const type = item.type === undefined
    ? 'violation.created'
    : requireString(item.type, `events[${index}].type`, { max: 64 });
  const at = item.at === undefined
    ? now
    : requireString(item.at, `events[${index}].at`, { max: 40 });
  const payload = item.payload !== undefined && item.payload !== null
    ? item.payload
    : {
      violation_id: violationRaw.id,
      violation_code: violationRaw.violation_code ?? violationRaw.code ?? null,
      plate: violationRaw.plate ?? null,
    };
  return {
    violation: sanitizeViolation(violationRaw, now),
    type,
    at,
    payload,
  };
}

export async function postStationEvents(request: Request): Promise<Response> {
  const actor = await requireActor(request, ['station']);
  const body = await readJson(request);
  const rawList = body.events ?? body.records;
  if (!Array.isArray(rawList)) {
    throw new HttpError(422, 'VALIDATION', 'Thiếu mảng events');
  }
  if (rawList.length === 0) {
    throw new HttpError(422, 'VALIDATION', 'Lô events rỗng');
  }
  if (rawList.length > STATION_EVENTS_MAX_BATCH) {
    throw new HttpError(422, 'VALIDATION', `Lô events tối đa ${STATION_EVENTS_MAX_BATCH} bản ghi`);
  }

  const { db, rtdb } = getFirebase();
  const leaseSnap = await rtdb.ref('station/lease').once('value');
  const lease = leaseSnap.val() as Record<string, unknown> | null;
  const nowMs = Date.now();
  if (!lease || lease.holder !== actor.uid || typeof lease.expires_at !== 'number' || lease.expires_at <= nowMs) {
    throw new HttpError(409, 'LEASE_REQUIRED', 'Cần giữ lease trạm để gửi lô vi phạm', {
      reason_code: 'LEASE_REQUIRED',
    });
  }

  const now = new Date(nowMs).toISOString();
  const items = rawList.map((raw, index) => parseItem(raw, now, index));
  const prepared = await prepareEventCounter(db);

  const outcome = await runTransactionWithRetry(db, async tx => {
    const refs = items.map(item => db.collection('violations').doc(String(item.violation.id)));
    const existing: boolean[] = [];
    for (const ref of refs) {
      const snap = await tx.get(ref);
      addFirestoreReads(1);
      existing.push(snap.exists);
    }
    const pending = items
      .map((item, index) => ({ item, ref: refs[index], index }))
      .filter(entry => !existing[entry.index]);
    const skipped = items.filter((_, index) => existing[index]).map(item => String(item.violation.id));
    if (!pending.length) return { created: [] as Array<{ id: string; seq: number }>, skipped };
    const baseSeq = await readNextEventSeq(tx, prepared);
    const created: Array<{ id: string; seq: number }> = [];
    for (let i = 0; i < pending.length; i += 1) {
      const { item, ref } = pending[i];
      const seq = baseSeq + i;
      const id = String(item.violation.id);
      tx.set(ref, item.violation);
      addFirestoreWrites(1);
      writeEventInTransaction(tx, prepared, seq, {
        type: item.type,
        at: item.at,
        actor: actor.uid,
        role: 'station',
        target_type: 'violation',
        target_id: id,
        payload: item.payload,
      }, now, { writeCounter: i === pending.length - 1 });
      created.push({ id, seq });
    }
    return { created, skipped };
  });

  return json(200, {
    ok: true,
    created: outcome.created.length,
    skipped: outcome.skipped,
    first_seq: outcome.created.length ? outcome.created[0].seq : null,
    last_seq: outcome.created.length ? outcome.created[outcome.created.length - 1].seq : null,
    items: outcome.created,
  });
}
