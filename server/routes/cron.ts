// GET /api/cron/cleanup — dọn sessions/* cũ hơn 24 giờ, thiếu mốc hoặc mốc tương lai
// (M1-FUNCTIONS, M1-HARDEN; PLAN §3, §4.2). Xoá theo lô song song có giới hạn.
// Xác thực bằng CRON_SECRET (Vercel Cron) hoặc ID token của admin; không có token trả 401.
import { timingSafeEqual } from 'node:crypto';
import { actorFromToken, bearerToken } from '../lib/auth.ts';
import { HttpError, json } from '../lib/http.ts';
import { getFirebase } from '../lib/firebase.ts';
import { addFirestoreReads, addFirestoreWrites } from '../lib/metrics.ts';

export const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const SESSION_TIME_FIELDS = ['updated_at', 'updatedAt', 'created_at', 'createdAt', 'last_seen_at', 'at', 'ts'];
const DELETE_CONCURRENCY = 8;

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left, 'utf8');
  const b = Buffer.from(right, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

// Dùng chung cho route cron hằng ngày và admin (GET /api/cron/cleanup, GET /api/live/reconcile).
export async function authorizeCronOrAdmin(request: Request): Promise<void> {
  const token = bearerToken(request);
  if (!token) throw new HttpError(401, 'UNAUTHORIZED', 'Thiếu token xác thực');
  const secret = process.env.SMTF_CRON_SECRET || process.env.CRON_SECRET || '';
  if (secret && safeEqual(token, secret)) return;
  const actor = await actorFromToken(token);
  if (actor.role !== 'admin') {
    throw new HttpError(403, 'FORBIDDEN', 'Chỉ admin hoặc cron được chạy tác vụ định kỳ');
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

export async function runLimited<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const size = Math.max(1, Math.min(limit, items.length));
  const runners = Array.from({ length: size }, async () => {
    while (true) {
      const index = next;
      next += 1;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

export async function cleanupSessions(request: Request): Promise<Response> {
  await authorizeCronOrAdmin(request);
  const { db, rtdb } = getFirebase();
  const nowMs = Date.now();
  const cutoffMs = nowMs - SESSION_TTL_MS;
  const cutoff = new Date(cutoffMs).toISOString();

  const sessions = await db.collection('sessions').get();
  addFirestoreReads(Math.max(1, sessions.docs.length));
  // Xoá phiên quá cũ, thiếu mốc thời gian hoặc có mốc ở tương lai (đồng hồ lệch/rác).
  const stale = sessions.docs.filter(doc => {
    const stamp = sessionTimestamp(doc.data() as Record<string, unknown>);
    if (stamp === null) return true;
    if (stamp > nowMs) return true;
    return stamp < cutoffMs;
  });
  await runLimited(stale, DELETE_CONCURRENCY, async doc => {
    if (typeof db.recursiveDelete === 'function') await db.recursiveDelete(doc.ref);
    else await doc.ref.delete();
    addFirestoreWrites(1);
  });
  const sessionsDeleted = stale.length;

  // Dọn thêm các lệnh pending đã quá hạn ack (không dồn rác trên RTDB).
  let commandsExpired = 0;
  const commandSnap = await rtdb.ref('commands').once('value');
  const commands = (commandSnap.val() || {}) as Record<string, Record<string, unknown>>;
  const overdue = Object.entries(commands).filter(([, command]) => {
    if (!command || command.status !== 'pending') return false;
    return typeof command.expires_at === 'number' && command.expires_at <= nowMs;
  });
  const expiredFlags = await runLimited(overdue, DELETE_CONCURRENCY, async ([commandId, command]) => {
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
    return outcome.committed;
  });
  commandsExpired = expiredFlags.filter(Boolean).length;

  return json(200, {
    ok: true,
    cutoff,
    sessions_deleted: sessionsDeleted,
    commands_expired: commandsExpired,
  });
}
