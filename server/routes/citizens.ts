// Tự đăng ký công dân, gắn và bỏ gắn biển số (M3-ROUTES; PLAN §5, §7; CONTRACT §2).
// - Đăng ký: token email/mật khẩu (không ẩn danh) chưa có vai trò → hồ sơ `profiles/{uid}` và claim `role=citizen`.
// - Gắn biển: ghi `profiles/{uid}.linkedPlates` trong transaction; một biển chỉ thuộc một chủ (truy vấn
//   `linkedPlates array-contains` ngay trong transaction nên hai người gắn cùng lúc chỉ một người thắng).
// - Sự kiện công khai không mang uid hay biển số (M1-LIVE-FIX); Firestore events chỉ lưu uid của chính người gọi.
import { requireActor } from '../lib/auth.ts';
import { HttpError, json, readJson, requireString } from '../lib/http.ts';
import { getFirebase } from '../lib/firebase.ts';
import { addFirestoreReads, addFirestoreWrites } from '../lib/metrics.ts';
import { prepareEventCounter, readNextEventSeq, writeEventInTransaction } from '../lib/events.ts';
import { ensureLiveSummary, syncLiveAfterCommit } from '../lib/live.ts';
import { setClaimWithRetry } from './officers.ts';
import { PLATE_PATTERNS, plateLookupCandidates } from '../../shared/rules/plates.ts';

// Catalog chưa có giới hạn biển mỗi người; giữ 5 như web (ghi trong tasks/M3-ROUTES/STATUS.md).
export const MAX_LINKED_PLATES = 5;
// Điểm giấy phép ban đầu của hồ sơ công dân mới (khớp hồ sơ mẫu tối đa 12 điểm).
export const INITIAL_LICENSE_POINTS = 12;

/** Chuẩn hoá biển người dùng nhập về dạng chuẩn của catalog (51K-123.45 hoặc 59-X1 234.56). */
export function canonicalPlate(value: unknown): string {
  const raw = requireString(value, 'plate', { max: 20 }).toUpperCase().replace(/\s+/g, ' ');
  if (PLATE_PATTERNS.car.test(raw) || PLATE_PATTERNS.motorbike.test(raw)) return raw;
  let candidates: readonly string[];
  try {
    candidates = plateLookupCandidates(raw);
  } catch {
    throw new HttpError(422, 'VALIDATION', 'Biển số không hợp lệ; ví dụ: 51K-123.45 hoặc 59-X1 234.56', {
      reason_code: 'PLATE_FORMAT',
    });
  }
  if (candidates.length !== 1) {
    throw new HttpError(422, 'VALIDATION', 'Biển số chưa rõ ô tô hay xe máy; nhập đúng dạng 51K1-123.45 hoặc 59-X1 234.56', {
      reason_code: 'PLATE_FORMAT',
    });
  }
  return candidates[0];
}

function plateList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

async function publishCitizenEvent(
  rtdb: ReturnType<typeof getFirebase>['rtdb'],
  seq: number,
  type: string,
  now: string,
): Promise<void> {
  await syncLiveAfterCommit(rtdb, {
    items: [{ seq, type, code: null, node: null, at: now }],
    delta: null,
    lastSeq: seq,
    now,
  });
}

export async function registerCitizen(request: Request): Promise<Response> {
  const actor = await requireActor(request);
  if (actor.anonymous) {
    throw new HttpError(403, 'FORBIDDEN', 'Tài khoản ẩn danh không được đăng ký công dân', {
      reason_code: 'ANONYMOUS_FORBIDDEN',
    });
  }
  if (actor.role && actor.role !== 'citizen') {
    throw new HttpError(409, 'CONFLICT', 'Tài khoản đã có vai trò khác; không đăng ký công dân qua form');
  }
  const body = await readJson(request);
  const displayName = requireString(body.display_name ?? body.displayName, 'display_name', { max: 120 });

  const { db, auth, rtdb } = getFirebase();
  const prepared = await prepareEventCounter(db);
  const now = new Date().toISOString();
  await ensureLiveSummary(db, rtdb, now);

  const result = await db.runTransaction(async tx => {
    const profileRef = db.collection('profiles').doc(actor.uid);
    const officerRef = db.collection('officers').doc(actor.uid);
    const [profileSnap, officerSnap] = await Promise.all([tx.get(profileRef), tx.get(officerRef)]);
    addFirestoreReads(2);
    // Hồ sơ cán bộ chờ duyệt thì không đồng thời xin vai trò công dân (hồ sơ bị từ chối thì được).
    if (officerSnap.exists && officerSnap.get('status') === 'pending') {
      throw new HttpError(409, 'CONFLICT', 'Tài khoản đang có hồ sơ cán bộ chờ duyệt');
    }
    if (profileSnap.exists) {
      // Hồ sơ đã có (gọi lại, hoặc lần trước đặt claim lỗi): không ghi đè, chỉ bảo đảm claim bên dưới.
      return { ok: true, uid: actor.uid, role: 'citizen', created: false, seq: 0 };
    }
    const seq = await readNextEventSeq(tx, prepared);
    tx.create(profileRef, {
      uid: actor.uid,
      fullName: displayName,
      ...(actor.email ? { email: actor.email } : {}),
      points: INITIAL_LICENSE_POINTS,
      linkedPlates: [],
      createdAt: now,
      updatedAt: now,
    });
    addFirestoreWrites(1);
    writeEventInTransaction(tx, prepared, seq, {
      type: 'citizen.registered',
      at: now,
      actor: actor.uid,
      role: 'citizen',
      target_type: 'profile',
      target_id: actor.uid,
      live: { code: null, node: null },
    }, now);
    return { ok: true, uid: actor.uid, role: 'citizen', created: true, seq };
  });

  // Claim đặt SAU khi hồ sơ commit; lỗi Auth thì báo 503 và gọi lại là hoàn tất (hồ sơ đã có).
  if (actor.role !== 'citizen') {
    try {
      const user = await auth.getUser(actor.uid);
      await setClaimWithRetry(auth, actor.uid, { ...(user.customClaims || {}), role: 'citizen' });
    } catch (error) {
      console.error('Không đặt được custom claim công dân:', error);
      throw new HttpError(503, 'SERVICE_UNAVAILABLE', 'Chưa đặt được vai trò công dân; thử đăng ký lại', {
        uid: actor.uid,
      });
    }
  }
  if (result.seq) await publishCitizenEvent(rtdb, result.seq, 'citizen.registered', now);
  return json(200, result);
}

export async function bindPlate(request: Request): Promise<Response> {
  const actor = await requireActor(request, ['citizen']);
  const body = await readJson(request);
  const plate = canonicalPlate(body.plate);

  const { db, rtdb } = getFirebase();
  const prepared = await prepareEventCounter(db);
  const now = new Date().toISOString();
  await ensureLiveSummary(db, rtdb, now);

  const result = await db.runTransaction(async tx => {
    const profileRef = db.collection('profiles').doc(actor.uid);
    const profileSnap = await tx.get(profileRef);
    // Truy vấn chủ hiện tại của biển (tối đa 2 tài liệu: đủ để thấy có chủ khác).
    const owners = await tx.get(db.collection('profiles').where('linkedPlates', 'array-contains', plate).limit(2));
    addFirestoreReads(1 + Math.max(1, owners.docs.length));
    const mine = plateList(profileSnap.get('linkedPlates'));
    if (mine.includes(plate)) {
      throw new HttpError(409, 'CONFLICT', 'Biển này đã được gắn vào tài khoản', { reason_code: 'PLATE_ALREADY_BOUND' });
    }
    if (owners.docs.some(doc => doc.id !== actor.uid)) {
      throw new HttpError(409, 'CONFLICT', 'Biển số đã thuộc về một tài khoản khác', { reason_code: 'PLATE_TAKEN' });
    }
    if (mine.length >= MAX_LINKED_PLATES) {
      throw new HttpError(409, 'CONFLICT', `Tài khoản đã gắn tối đa ${MAX_LINKED_PLATES} biển`, {
        reason_code: 'PLATE_LIMIT',
        max: MAX_LINKED_PLATES,
      });
    }
    const seq = await readNextEventSeq(tx, prepared);
    const linkedPlates = [...mine, plate];
    if (profileSnap.exists) {
      tx.update(profileRef, { linkedPlates, updatedAt: now });
    } else {
      tx.create(profileRef, {
        uid: actor.uid,
        fullName: actor.name || actor.email || actor.uid,
        ...(actor.email ? { email: actor.email } : {}),
        points: INITIAL_LICENSE_POINTS,
        linkedPlates,
        createdAt: now,
        updatedAt: now,
      });
    }
    addFirestoreWrites(1);
    writeEventInTransaction(tx, prepared, seq, {
      type: 'citizen.plate_linked',
      at: now,
      actor: actor.uid,
      role: actor.role,
      target_type: 'profile',
      target_id: actor.uid,
      live: { code: null, node: null },
    }, now);
    return { ok: true, plate, linked_plates: linkedPlates, max_plates: MAX_LINKED_PLATES, seq };
  });

  await publishCitizenEvent(rtdb, result.seq, 'citizen.plate_linked', now);
  return json(200, result);
}

export async function unbindPlate(request: Request, rawPlate: string): Promise<Response> {
  const actor = await requireActor(request, ['citizen']);
  const plate = canonicalPlate(rawPlate);

  const { db, rtdb } = getFirebase();
  const prepared = await prepareEventCounter(db);
  const now = new Date().toISOString();
  await ensureLiveSummary(db, rtdb, now);

  const result = await db.runTransaction(async tx => {
    const profileRef = db.collection('profiles').doc(actor.uid);
    const profileSnap = await tx.get(profileRef);
    addFirestoreReads(1);
    const mine = plateList(profileSnap.get('linkedPlates'));
    // Chỉ chủ của biển được bỏ gắn: biển không nằm trong hồ sơ của người gọi thì 404, không lộ chủ khác.
    if (!profileSnap.exists || !mine.includes(plate)) {
      throw new HttpError(404, 'NOT_FOUND', 'Biển này chưa được gắn vào tài khoản', { reason_code: 'PLATE_NOT_BOUND' });
    }
    const seq = await readNextEventSeq(tx, prepared);
    const linkedPlates = mine.filter(item => item !== plate);
    tx.update(profileRef, { linkedPlates, updatedAt: now });
    addFirestoreWrites(1);
    writeEventInTransaction(tx, prepared, seq, {
      type: 'citizen.plate_unlinked',
      at: now,
      actor: actor.uid,
      role: actor.role,
      target_type: 'profile',
      target_id: actor.uid,
      live: { code: null, node: null },
    }, now);
    return { ok: true, plate, linked_plates: linkedPlates, max_plates: MAX_LINKED_PLATES, seq };
  });

  await publishCitizenEvent(rtdb, result.seq, 'citizen.plate_unlinked', now);
  return json(200, result);
}
