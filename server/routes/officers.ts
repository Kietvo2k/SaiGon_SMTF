// Đăng ký và duyệt cán bộ (M1-FUNCTIONS, PLAN §2, CONTRACT §2).
// Chỉ admin được duyệt và đặt custom claim `role`; form không bao giờ nâng quyền.
import { requireActor } from '../lib/auth.ts';
import { HttpError, json, optionalString, readJson, requireString, stripUndefined } from '../lib/http.ts';
import { getFirebase } from '../lib/firebase.ts';
import { prepareEventCounter, readNextEventSeq, writeEventInTransaction } from '../lib/events.ts';

const GRANTABLE_ROLES = ['officer', 'commander'] as const;
const STAFF_ROLES = ['officer', 'commander', 'admin'];

export async function registerOfficer(request: Request): Promise<Response> {
  const actor = await requireActor(request);
  if (STAFF_ROLES.includes(actor.role)) {
    throw new HttpError(409, 'CONFLICT', 'Tài khoản đã có vai trò cán bộ; không đăng ký lại qua form');
  }
  const body = await readJson(request);
  const identityNumber = requireString(body.identityNumber ?? body.identity_number, 'identityNumber', { max: 64 });
  const fullName = optionalString(body.fullName ?? body.full_name, 'fullName', { max: 120 })
    || actor.name || actor.email || actor.uid;
  const stationId = optionalString(body.stationId ?? body.station_id, 'stationId', { max: 64 });

  const { db } = getFirebase();
  const prepared = await prepareEventCounter(db);
  const now = new Date().toISOString();

  const result = await db.runTransaction(async tx => {
    const ref = db.collection('officers').doc(actor.uid);
    const snap = await tx.get(ref);
    if (snap.exists && snap.get('status') === 'approved') {
      throw new HttpError(409, 'CONFLICT', 'Hồ sơ cán bộ đã được duyệt');
    }
    const seq = await readNextEventSeq(tx, prepared);
    const createdAt = snap.exists && typeof snap.get('createdAt') === 'string' ? snap.get('createdAt') : now;
    const record = stripUndefined({
      uid: actor.uid,
      fullName,
      identityNumber,
      role: 'officer',
      status: 'pending',
      ...(stationId ? { stationId } : {}),
      createdAt,
      updatedAt: now,
    });
    tx.set(ref, record);
    writeEventInTransaction(tx, prepared, seq, {
      type: 'officer.registered',
      at: now,
      actor: actor.uid,
      role: actor.role || 'citizen',
      target_type: 'officer',
      target_id: actor.uid,
      payload: { identity_number: identityNumber },
    }, now);
    return { ok: true, uid: actor.uid, status: 'pending', role: 'officer', updated_at: now, seq };
  });

  return json(200, result);
}

export async function approveOfficer(request: Request, uid: string): Promise<Response> {
  const actor = await requireActor(request, ['admin']);
  const body = await readJson(request);
  const requestedRole = body.role === undefined || body.role === null ? undefined : requireString(body.role, 'role', { max: 32 });
  if (requestedRole !== undefined && !(GRANTABLE_ROLES as readonly string[]).includes(requestedRole)) {
    throw new HttpError(422, 'VALIDATION', 'Chỉ duyệt được vai trò officer hoặc commander');
  }

  const { db, auth } = getFirebase();
  const ref = db.collection('officers').doc(uid);
  const current = await ref.get();
  if (!current.exists) throw new HttpError(404, 'NOT_FOUND', 'Không có hồ sơ cán bộ');
  if (current.get('status') !== 'pending') {
    throw new HttpError(409, 'CONFLICT', `Hồ sơ cán bộ đang ở trạng thái ${String(current.get('status'))}`);
  }
  const storedRole = String(current.get('role') || '');
  const role = requestedRole ?? ((GRANTABLE_ROLES as readonly string[]).includes(storedRole) ? storedRole : 'officer');

  let user;
  try {
    user = await auth.getUser(uid);
  } catch {
    throw new HttpError(404, 'NOT_FOUND', 'Không có tài khoản Firebase Auth cho hồ sơ này');
  }
  await auth.setCustomUserClaims(uid, { ...(user.customClaims || {}), role });

  const prepared = await prepareEventCounter(db);
  const now = new Date().toISOString();
  const result = await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpError(404, 'NOT_FOUND', 'Không có hồ sơ cán bộ');
    if (snap.get('status') !== 'pending') {
      throw new HttpError(409, 'CONFLICT', 'Hồ sơ cán bộ đã được xử lý');
    }
    const seq = await readNextEventSeq(tx, prepared);
    tx.update(ref, {
      status: 'approved',
      role,
      approved_by: actor.uid,
      approved_at: now,
      updatedAt: now,
    });
    writeEventInTransaction(tx, prepared, seq, {
      type: 'officer.approved',
      at: now,
      actor: actor.uid,
      role: actor.role,
      target_type: 'officer',
      target_id: uid,
      payload: { role },
    }, now);
    return { ok: true, uid, role, status: 'approved', approved_by: actor.uid, approved_at: now, seq };
  });

  return json(200, result);
}
