// Lệnh điều khiển qua RTDB commands/{command_id} (M1-FUNCTIONS, PLAN §4.3, §5).
// Tạo lệnh pending hết hạn sau 10 giây; lệnh trùng command_id trả kết quả đã lưu;
// không có trạm giữ lease thì từ chối STATION_UNAVAILABLE và không phát lệnh.
import { randomUUID } from 'node:crypto';
import { requireActor } from '../lib/auth.ts';
import { HttpError, json, readJson, requireString } from '../lib/http.ts';
import { getFirebase } from '../lib/firebase.ts';
import { appendEvent } from '../lib/events.ts';
import {
  applyLiveSummaryDelta,
  ensureLiveSummary,
  publishLiveEvents,
} from '../lib/live.ts';

export const COMMAND_TTL_MS = 10_000;
export const COMMAND_TYPES = ['signal.phase', 'signal.plan', 'vms.message', 'lane.restrict'] as const;
export const COMMAND_PAYLOAD_MAX_BYTES = 2048;
const COMMAND_ID_PATTERN = /^[A-Za-z0-9_-]{3,80}$/;

function commandView(data: Record<string, unknown>): Record<string, unknown> {
  return {
    command_id: data.command_id,
    status: data.status,
    reason_code: data.reason_code ?? null,
    applied_t_sim: data.applied_t_sim ?? null,
    ...(data.type !== undefined ? { type: data.type } : {}),
    ...(data.expires_at !== undefined ? { expires_at: data.expires_at } : {}),
  };
}

export async function createCommand(request: Request): Promise<Response> {
  const actor = await requireActor(request, ['commander', 'admin']);
  const body = await readJson(request);
  const type = requireString(body.type ?? body.action ?? body.kind, 'type', { max: 64 });
  if (!(COMMAND_TYPES as readonly string[]).includes(type)) {
    throw new HttpError(422, 'VALIDATION', `type phải là một trong: ${COMMAND_TYPES.join(', ')}`);
  }
  const rawId = body.command_id ?? body.commandId;
  const commandId = rawId === undefined || rawId === null || rawId === ''
    ? `cmd-${randomUUID().replace(/-/g, '').slice(0, 12)}`
    : requireString(rawId, 'command_id', { max: 80, pattern: COMMAND_ID_PATTERN });
  let payload: unknown = null;
  if (body.payload !== undefined && body.payload !== null) {
    if (typeof body.payload !== 'object' || Array.isArray(body.payload)) {
      throw new HttpError(422, 'VALIDATION', 'payload phải là đối tượng JSON');
    }
    payload = body.payload;
  }
  const payloadBytes = Buffer.byteLength(JSON.stringify(payload ?? {}), 'utf8');
  if (payloadBytes > COMMAND_PAYLOAD_MAX_BYTES) {
    throw new HttpError(422, 'VALIDATION', `payload vượt quá ${COMMAND_PAYLOAD_MAX_BYTES} byte`, {
      payload_bytes: payloadBytes,
      max_bytes: COMMAND_PAYLOAD_MAX_BYTES,
    });
  }

  const { db, rtdb } = getFirebase();
  const leaseSnap = await rtdb.ref('station/lease').once('value');
  const lease = leaseSnap.val();
  const nowMs = Date.now();
  if (!lease || typeof lease.holder !== 'string' || !lease.holder
      || typeof lease.expires_at !== 'number' || lease.expires_at <= nowMs) {
    throw new HttpError(409, 'STATION_UNAVAILABLE', 'Mở trang 3D để chạy trạm', {
      reason_code: 'STATION_UNAVAILABLE',
    });
  }

  const now = new Date(nowMs).toISOString();
  const newCommand = {
    command_id: commandId,
    type,
    payload,
    status: 'pending',
    reason_code: null,
    applied_t_sim: null,
    created_at: now,
    expires_at: nowMs + COMMAND_TTL_MS,
    requested_by: actor.uid,
    role: actor.role,
  };
  const ref = rtdb.ref(`commands/${commandId}`);
  const outcome = await ref.transaction(current => {
    if (current !== null) return; // lệnh trùng command_id: giữ nguyên kết quả đã lưu
    return newCommand;
  });
  const command = outcome.committed ? newCommand : (outcome.snapshot.val() || newCommand) as Record<string, unknown>;
  const deduplicated = !outcome.committed;

  if (!deduplicated) {
    await ensureLiveSummary(db, rtdb, now);
    const seq = await appendEvent(db, {
      type: 'command.created',
      at: now,
      actor: actor.uid,
      role: actor.role,
      target_type: 'command',
      target_id: commandId,
      payload: { command_id: commandId, type },
      live: { id: commandId, code: null, node: null },
    }, now);
    await publishLiveEvents(rtdb, [{
      id: commandId, seq, type: 'command.created', code: null, node: null, at: now,
    }]);
    await applyLiveSummaryDelta(rtdb, null, seq, now);
  }

  return json(200, { ok: true, deduplicated, ...commandView(command) });
}

export async function getCommand(request: Request, commandId: string): Promise<Response> {
  await requireActor(request, ['officer', 'commander', 'admin']);
  const { db, rtdb } = getFirebase();
  const ref = rtdb.ref(`commands/${commandId}`);
  const snap = await ref.once('value');
  if (!snap.exists()) throw new HttpError(404, 'NOT_FOUND', 'Không có lệnh');
  let data = snap.val() as Record<string, unknown>;

  // Lệnh pending quá 10 giây không có ack được đánh expired (kể cả khi tab quay lại sau đó).
  const nowMs = Date.now();
  if (data.status === 'pending' && typeof data.expires_at === 'number' && data.expires_at <= nowMs) {
    const now = new Date(nowMs).toISOString();
    const known = data;
    // RTDB transaction gọi callback trước với cache cục bộ (có thể null); dùng bản đã đọc
    // làm giá trị khởi đầu rồi để server kiểm CAS, retry với trạng thái thật nếu ack đã tới.
    const outcome = await ref.transaction(current => {
      const value = current ?? known;
      if (!value || value.status !== 'pending') return; // ack đã tới: giữ nguyên
      if (typeof value.expires_at === 'number' && value.expires_at > nowMs) return;
      return { ...value, status: 'expired', reason_code: 'COMMAND_EXPIRED', updated_at: now };
    });
    if (outcome.committed) {
      data = (outcome.snapshot.val() || { ...known, status: 'expired', reason_code: 'COMMAND_EXPIRED' }) as Record<string, unknown>;
      try {
        await ensureLiveSummary(db, rtdb, now);
        const seq = await appendEvent(db, {
          type: 'command.updated',
          at: now,
          actor: 'system',
          role: 'system',
          target_type: 'command',
          target_id: commandId,
          payload: { command_id: commandId, status: 'expired', reason_code: 'COMMAND_EXPIRED' },
          live: { id: commandId, code: null, node: null },
        }, now);
        await publishLiveEvents(rtdb, [{
          id: commandId, seq, type: 'command.updated', code: null, node: null, at: now,
        }]);
        await applyLiveSummaryDelta(rtdb, null, seq, now);
      } catch (error) {
        console.error('Không ghi được sự kiện hết hạn lệnh:', error);
      }
    } else {
      data = (outcome.snapshot.val() || known) as Record<string, unknown>;
    }
  }

  return json(200, commandView(data));
}
