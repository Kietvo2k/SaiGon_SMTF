// Xác thực Firebase ID token và kiểm vai trò từ custom claim `role` (M1-FUNCTIONS, M1-HARDEN).
// Client không bao giờ tự đặt claim; Function đọc claim do Firebase Auth phát hành.
// verifyIdToken(token, true) kiểm thu hồi token (route admin/cán bộ và mọi route có token).
import { HttpError } from './http.ts';
import { getFirebase } from './firebase.ts';

export interface Actor {
  uid: string;
  role: string;
  email: string | null;
  name: string | null;
  anonymous: boolean;
  claims: Record<string, unknown>;
}

export function bearerToken(request: Request): string | null {
  const header = request.headers.get('authorization') || request.headers.get('Authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match) return null;
  const token = match[1].trim();
  return token || null;
}

export async function actorFromToken(token: string): Promise<Actor> {
  const { auth } = getFirebase();
  let decoded: Record<string, unknown>;
  try {
    decoded = await auth.verifyIdToken(token, true) as unknown as Record<string, unknown>;
  } catch {
    throw new HttpError(401, 'UNAUTHORIZED', 'Token không hợp lệ hoặc đã hết hạn');
  }
  const claims = decoded as Record<string, unknown>;
  const uid = typeof decoded.uid === 'string' ? decoded.uid : '';
  if (!uid) throw new HttpError(401, 'UNAUTHORIZED', 'Token thiếu định danh người dùng');
  const firebaseClaim = claims.firebase && typeof claims.firebase === 'object'
    ? claims.firebase as Record<string, unknown> : {};
  const provider = typeof firebaseClaim.sign_in_provider === 'string' ? firebaseClaim.sign_in_provider : '';
  return {
    uid,
    role: typeof decoded.role === 'string' ? decoded.role : '',
    email: typeof decoded.email === 'string' ? decoded.email : null,
    name: typeof decoded.name === 'string' ? decoded.name : null,
    anonymous: provider === 'anonymous',
    claims,
  };
}

export async function requireActor(request: Request, roles?: readonly string[]): Promise<Actor> {
  const token = bearerToken(request);
  if (!token) throw new HttpError(401, 'UNAUTHORIZED', 'Thiếu token xác thực');
  const actor = await actorFromToken(token);
  if (roles && !roles.includes(actor.role)) {
    throw new HttpError(403, 'FORBIDDEN', 'Vai trò hiện tại không có quyền thực hiện thao tác này', {
      role: actor.role || null,
      allowed: roles,
    });
  }
  return actor;
}
