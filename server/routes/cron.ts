// GET /api/cron/cleanup — dọn sessions/* cũ hơn 24 giờ (M1-FUNCTIONS, PLAN §3, §4.2).
// Xác thực bằng CRON_SECRET (Vercel Cron) hoặc ID token của admin; không có token trả 401.
import { timingSafeEqual } from 'node:crypto';
import { actorFromToken, bearerToken } from '../lib/auth.ts';
import { HttpError, json } from '../lib/http.ts';
import { getFirebase } from '../lib/firebase.ts';

export const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const SESSION_TIME_FIELDS = ['updated_at', 'updatedAt', 'created_at', 'createdAt', 'last_seen_at', 'at', 'ts'];

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left, 'utf8');
  const b = Buffer.from(right, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

async function authorizeCleanup(request: Request): Promise<void> {
  const token = bearerToken(request);
  if (!token) throw new HttpError(401, 'UNAUTHORIZED', 'Thiếu token xác thực');
  const secret = process.env.SMTF_CRON_SECRET || process.env.CRON_SECRET || '';
  if (secret && safeEqual(token, secret)) return;
  const actor = await actorFromToken(token);
  if (actor.role !== 'admin') {
    throw new HttpError(403, 'FORBIDDEN', 'Chỉ admin hoặc cron được dọn phiên');
  }
}

function toMillis(value: unknown): number | null {
  if (value && typeof value === 'object' && typeof (value as { toMillis?: unknown }).toMillis === 'function') {
    const ms = (value as { toMillis: () => number }).toMillis();
    return Number.isFinite(ms) ? ms : null;
  }
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null;
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value > 1e12 ? value : value * 1000;
  }
  if (typeof value === 'string' && value.trim()) {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

function sessionTimestamp(data: Record<string, unknown> | undefined): number | null {
  if (!data) return null;
  for (const field of SESSION_TIME_FIELDS) {
    if (!(field in data)) continue;
    const ms = toMillis(data[field]);
    if (ms !== null) return ms;
  }
  return null;
}

export async function cleanupSessions(request: Request): Promise<Response> {
  await authorizeCleanup(request);
  const { db, rtdb } = getFirebase();
  const nowMs = Date.now();
  const cutoffMs = nowMs - SESSION_TTL_MS;
  const cutoff = new Date(cutoffMs).toISOString();

  const sessions = await db.collection('sessions').get();
  let sessionsDeleted = 0;
  for (const doc of sessions.docs) {
    const stamp = sessionTimestamp(doc.data() as Record<string, unknown>);
    if (stamp === null || stamp >= cutoffMs) continue;
    if (typeof db.recursiveDelete === 'function') await db.recursiveDelete(doc.ref);
    else await doc.ref.delete();
    sessionsDeleted += 1;
  }

  // Dọn thêm các lệnh pending đã quá hạn ack (không dồn rác trên RTDB).
  let commandsExpired = 0;
  const commandSnap = await rtdb.ref('commands').once('value');
  const commands = (commandSnap.val() || {}) as Record<string, Record<string, unknown>>;
  for (const [commandId, command] of Object.entries(commands)) {
    if (!command || command.status !== 'pending') continue;
    if (typeof command.expires_at !== 'number' || command.expires_at > nowMs) continue;
    const ref = rtdb.ref(`commands/${commandId}`);
    const outcome = await ref.transaction(current => {
      const value = current ?? command;
      if (!value || value.status !== 'pending') return;
      if (typeof value.expires_at === 'number' && value.expires_at > nowMs) return;
      return {
        ...value,
        status: 'expired',
        reason_code: 'COMMAND_EXPIRED',
        updated_at: new Date(nowMs).toISOString(),
      };
    });
    if (outcome.committed) commandsExpired += 1;
  }

  return json(200, {
    ok: true,
    cutoff,
    sessions_deleted: sessionsDeleted,
    commands_expired: commandsExpired,
  });
}
