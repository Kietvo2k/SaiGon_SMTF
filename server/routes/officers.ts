// Đăng ký và duyệt cán bộ (M1-FUNCTIONS, M1-HARDEN; PLAN §2, CONTRACT §2).
// - Token ẩn danh không được đăng ký; mỗi uid đăng ký tối đa 1 lần/10 phút.
// - Chỉ admin được duyệt; custom claim `role` đặt SAU khi transaction commit, có thử lại.
// - Form không bao giờ nâng quyền.
import type { Auth } from 'firebase-admin/auth';
import { requireActor } from '../lib/auth.ts';
import { HttpError, json, optionalString, readJson, requireString, stripUndefined } from '../lib/http.ts';
import { getFirebase } from '../lib/firebase.ts';
import { addFirestoreReads, addFirestoreWrites } from '../lib/metrics.ts';
import { prepareEventCounter, readNextEventSeq, writeEventInTransaction } from '../lib/events.ts';
import { ensureLiveSummary, syncLiveAfterCommit } from '../lib/live.ts';

const GRANTABLE_ROLES = ['officer', 'commander'] as const;
const STAFF_ROLES = ['officer', 'commander', 'admin'];
export const REGISTER_COOLDOWN_MS = 10 * 60 * 1000;

function stampMillis(value: unknown): number {
  if (typeof value === 'string') {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : NaN;
  }
  if (value && typeof value === 'object' && typeof (value as { toMillis?: unknown }).toMillis === 'function') {
    return (value as { toMillis: () => number }).toMillis();
  }
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return NaN;
}

export async function setClaimWithRetry(
  auth: Auth,
  uid: string,
  claims: Record<string, unknown>,
  attempts = 3,
): Promise<void> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      await auth.setCustomUserClaims(uid, claims);
      return;
    } catch (error) {
      lastError = error;
      if (attempt < attempts) await new Promise(resolve => setTimeout(resolve, 50 * attempt));
    }
  }
  throw lastError;
}

export async function registerOfficer(request: Request): Promise<Response> {
  const actor = await requireActor(request);
  if (actor.anonymous) {
    throw new HttpError(403, 'FORBIDDEN', 'Tài khoản ẩn danh không được đăng ký cán bộ', {
      reason_code: 'ANONYMOUS_FORBIDDEN',
    });
  }
  if (STAFF_ROLES.includes(actor.role)) {
    throw new HttpError(409, 'CONFLICT', 'Tài khoản đã có vai trò cán bộ; không đăng ký lại qua form');
  }
  const body = await readJson(request);
  const identityNumber = requireString(body.identityNumber ?? body.identity_number, 'identityNumber', { max: 64 });
  const fullName = optionalString(body.fullName ?? body.full_name, 'fullName', { max: 120 })
    || actor.name || actor.email || actor.uid;
  const stationId = optionalString(body.stationId ?? body.station_id, 'stationId', { max: 64 });

  const { db, rtdb } = getFirebase();
  const prepared = await prepareEventCounter(db);
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  await ensureLiveSummary(db, rtdb, now);

  const result = await db.runTransaction(async tx => {
    const ref = db.collection('officers').doc(actor.uid);
    const snap = await tx.get(ref);
    addFirestoreReads(1);
    if (snap.exists && snap.get('status') === 'approved') {
      throw new HttpError(409, 'CONFLICT', 'Hồ sơ cán bộ đã được duyệt');
    }
    if (snap.exists) {
      const lastMs = stampMillis(snap.get('updatedAt') ?? snap.get('createdAt'));
      if (Number.isFinite(lastMs) && nowMs - lastMs < REGISTER_COOLDOWN_MS) {
        throw new HttpError(429, 'RATE_LIMITED', 'Mỗi tài khoản chỉ đăng ký cán bộ tối đa một lần mỗi 10 phút', {
          retry_after_ms: Math.max(0, REGISTER_COOLDOWN_MS - (nowMs - lastMs)),
        });
      }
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
    addFirestoreWrites(1);
    writeEventInTransaction(tx, prepared, seq, {
      type: 'officer.registered',
      at: now,
      actor: actor.uid,
      role: actor.role || 'citizen',
      target_type: 'officer',
      target_id: actor.uid,
      payload: { identity_number: identityNumber },
      // Sự kiện công khai không mang uid cán bộ (M1-LIVE-FIX).
      live: { code: null, node: null },
    }, now);
    return { ok: true, uid: actor.uid, status: 'pending', role: 'officer', updated_at: now, seq };
  });

  await syncLiveAfterCommit(rtdb, {
    items: [{ seq: result.seq, type: 'officer.registered', code: null, node: null, at: now }],
    delta: null,
    lastSeq: result.seq,
    now,
  });
  return json(200, result);
}

export async function rejectOfficer(request: Request, uid: string): Promise<Response> {
  const actor = await requireActor(request, ['admin']);
  const body = await readJson(request);
  const reason = requireString(body.reason, 'reason', { max: 500 });

  const { db, rtdb } = getFirebase();
  const ref = db.collection('officers').doc(uid);
  const prepared = await prepareEventCounter(db);
  const now = new Date().toISOString();
  await ensureLiveSummary(db, rtdb, now);
  const result = await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    addFirestoreReads(1);
    if (!snap.exists) throw new HttpError(404, 'NOT_FOUND', 'Không có hồ sơ cán bộ');
    if (snap.get('status') !== 'pending') {
      throw new HttpError(409, 'CONFLICT', `Hồ sơ cán bộ đang ở trạng thái ${String(snap.get('status'))}`);
    }
    const seq = await readNextEventSeq(tx, prepared);
    // Từ chối không đụng custom claim: người đăng ký giữ nguyên vai trò hiện có (công dân hoặc chưa có).
    tx.update(ref, {
      status: 'rejected',
      rejected_by: actor.uid,
      rejected_at: now,
      reject_reason: reason,
      updatedAt: now,
    });
    addFirestoreWrites(1);
    writeEventInTransaction(tx, prepared, seq, {
      type: 'officer.rejected',
      at: now,
      actor: actor.uid,
      role: actor.role,
      target_type: 'officer',
      target_id: uid,
      payload: { reason },
      // Sự kiện công khai không mang uid cán bộ (M1-LIVE-FIX).
      live: { code: null, node: null },
    }, now);
    return { ok: true, uid, status: 'rejected', rejected_by: actor.uid, rejected_at: now, reason, seq };
  });

  await syncLiveAfterCommit(rtdb, {
    items: [{ seq: result.seq, type: 'officer.rejected', code: null, node: null, at: now }],
    delta: null,
    lastSeq: result.seq,
    now,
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

  const { db, auth, rtdb } = getFirebase();
  const ref = db.collection('officers').doc(uid);
  const current = await ref.get();
  addFirestoreReads(1);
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

  const prepared = await prepareEventCounter(db);
  const now = new Date().toISOString();
  await ensureLiveSummary(db, rtdb, now);
  const result = await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    addFirestoreReads(1);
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
    addFirestoreWrites(1);
    writeEventInTransaction(tx, prepared, seq, {
      type: 'officer.approved',
      at: now,
      actor: actor.uid,
      role: actor.role,
      target_type: 'officer',
      target_id: uid,
      payload: { role },
      // Sự kiện công khai không mang uid cán bộ (M1-LIVE-FIX).
      live: { code: null, node: null },
    }, now);
    return { ok: true, uid, role, status: 'approved', approved_by: actor.uid, approved_at: now, seq };
  });

  await syncLiveAfterCommit(rtdb, {
    items: [{ seq: result.seq, type: 'officer.approved', code: null, node: null, at: now }],
    delta: null,
    lastSeq: result.seq,
    now,
  });

  // Chỉ đặt custom claim sau khi hồ sơ đã commit; lỗi Auth thì thử lại (tối đa 3 lần).
  try {
    await setClaimWithRetry(auth, uid, { ...(user.customClaims || {}), role });
  } catch (error) {
    console.error('Không đặt được custom claim sau khi duyệt cán bộ:', error);
    // Trả hồ sơ về pending để admin thử duyệt lại thay vì kẹt ở approved thiếu claim.
    try {
      await ref.update({ status: 'pending', updatedAt: new Date().toISOString() });
      addFirestoreWrites(1);
    } catch (revertError) {
      console.error('Không trả được hồ sơ cán bộ về pending:', revertError);
    }
    throw new HttpError(
      503,
      'SERVICE_UNAVAILABLE',
      'Chưa đặt được custom claim sau khi duyệt; hồ sơ đã trả về pending để thử lại',
      { uid, role },
    );
  }

  return json(200, result);
}
