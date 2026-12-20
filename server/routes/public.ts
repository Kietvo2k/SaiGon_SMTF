// GET /api/public/lookup?plate=... — tra cứu biển số công khai (M3-WIRE).
// Firestore Rules không cho khách đọc `violations`, nên tra biển đi qua Function (Admin SDK).
// - Cần ID token hợp lệ (kể cả ẩn danh): khách web đăng nhập ẩn danh trước khi gọi.
// - Chỉ trả vi phạm đã được cán bộ xác nhận (confirmed, notified, paid, appealed, upheld) và
//   chỉ các trường công khai: không chủ xe, không số điện thoại, không uid, không ghi chú duyệt.
// - Quota: một lượt gọi = 1 truy vấn Firestore một trường (`plate ==`), tối đa 50 lượt đọc.
import { requireActor } from '../lib/auth.ts';
import { HttpError, json, requireString } from '../lib/http.ts';
import { getFirebase } from '../lib/firebase.ts';
import { addFirestoreReads } from '../lib/metrics.ts';

export const PUBLIC_LOOKUP_LIMIT = 50;
export const PUBLIC_LOOKUP_STATUSES = ['confirmed', 'notified', 'paid', 'appealed', 'upheld'] as const;
const PLATE_PATTERN = /^[0-9A-Za-z .\-]{4,16}$/;

function textOf(value: unknown): string | null {
  if (typeof value === 'string' && value) return value;
  if (value && typeof value === 'object' && typeof (value as { toDate?: unknown }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return null;
}

export async function publicLookup(request: Request): Promise<Response> {
  await requireActor(request);
  const url = new URL(request.url);
  const plate = requireString(url.searchParams.get('plate'), 'plate', { max: 16, pattern: PLATE_PATTERN }).toUpperCase();
  const { db } = getFirebase();
  const snap = await db.collection('violations').where('plate', '==', plate).limit(PUBLIC_LOOKUP_LIMIT).get();
  addFirestoreReads(Math.max(1, snap.docs.length));
  const allowed = new Set<string>(PUBLIC_LOOKUP_STATUSES);
  const items = snap.docs
    .map(doc => ({ id: doc.id, ...(doc.data() as Record<string, unknown>) }) as Record<string, unknown> & { id: string })
    .filter(item => allowed.has(String(item.status ?? '')))
    .map(item => ({
      id: item.id,
      violation_code: String(item.violation_code ?? ''),
      status: String(item.status),
      plate: String(item.plate ?? plate),
      vehicle_class: typeof item.vehicle_class === 'string' ? item.vehicle_class : null,
      occurred_at: textOf(item.occurred_at),
      camera_id: typeof item.camera_id === 'string' ? item.camera_id : null,
      node_id: typeof item.node_id === 'string' ? item.node_id : null,
      excess_kmh: typeof item.excess_kmh === 'number' ? item.excess_kmh : null,
      fine_vnd: typeof item.fine_vnd === 'number' ? item.fine_vnd : null,
    }))
    .sort((a, b) => String(b.occurred_at ?? '').localeCompare(String(a.occurred_at ?? '')));
  if (items.length > PUBLIC_LOOKUP_LIMIT) throw new HttpError(500, 'INTERNAL', 'Kết quả vượt giới hạn');
  return json(200, { plate, items, total: items.length });
}
