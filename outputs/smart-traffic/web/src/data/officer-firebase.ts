// Adapter cán bộ và quản trị nối Firebase (M3-WIRE).
// - Hàng đợi vi phạm, khiếu nại, nhật ký, hồ sơ cán bộ đọc Firestore có `limit` (Rules cho cán bộ đọc).
// - Chuyển trạng thái: POST /api/violations/:id/transition; xử lý khiếu nại: POST /api/complaints/:id/resolve.
// - Lệnh đèn/VMS/kịch bản: POST /api/commands rồi theo dõi pending → applied/rejected/expired qua transport.
// - Sự kiện: transport.subscribe() (RTDB live/events), không polling Firestore.
// - Trạng thái đèn và KPI: transport.snapshot() (RTDB live/*).

import {
  collection,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  where,
  type Query,
} from 'firebase/firestore';
import { CAMERAS, JUNCTIONS } from '../../../../../shared/gen/catalog';
import { callApi, currentSession, getTransport, subscribeLive } from '../lib/backend';
import { toApiError } from '../lib/api';
import type {
  AuditRow,
  ControlsState,
  Kpi,
  OfficerComplaint,
  OfficerViolation,
  Page,
  SignalNodeState,
  Stats,
  VmsItem,
} from '../lib/types';
import {
  OFFICER_VMS_TEXT_MAX,
  OfficerDataError,
  actionAllowed,
  computeOfficerStats,
  defaultActionNote,
  resolveOfficerPenalty,
  targetStatusForAction,
  validateOverrideDuration,
  validateVmsInput,
  type AdminPort,
  type AuditQuery,
  type ComplaintQuery,
  type ComplaintResolution,
  type OfficerAccount,
  type OfficerApplication,
  type OfficerDataPort,
  type OfficerDecision,
  type OfficerEvent,
  type OfficerEventListener,
  type SignalMode,
  type SignalOverrideInput,
  type StatsRange,
  type ViolationAction,
  type ViolationQuery,
  type VmsSaveInput,
  type ScenarioChoice,
} from './officer';

const FETCH_LIMIT = 100;

type Doc = Record<string, unknown> & { id: string };

function text(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && typeof (value as { toDate?: unknown }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return '';
}

function num(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function nodeOfCamera(cameraId: string): string {
  return CAMERAS.find(item => item.camera_id === cameraId)?.junction_id ?? '';
}

function violationOf(row: Doc): OfficerViolation {
  const code = text(row.violation_code);
  const vehicleClass = text(row.vehicle_class) || 'car';
  const cameraId = text(row.camera_id);
  const penalty = resolveOfficerPenalty(code, vehicleClass);
  return {
    id: row.id,
    violation_code: code,
    status: text(row.status),
    plate: text(row.plate),
    vehicle_class: vehicleClass,
    occurred_at: text(row.occurred_at),
    node_id: text(row.node_id) || nodeOfCamera(cameraId),
    camera_id: cameraId,
    confidence: num(row.confidence, 0),
    penalty,
    priority_flag: row.priority_flag === true,
    priority_reason: text(row.priority_reason) || null,
    auto: row.auto === true,
  };
}

function docsOf(snapshot: { docs: { id: string; data: () => Record<string, unknown> }[] }): Doc[] {
  return snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
}

const ROLE_ORDER = ['admin', 'commander', 'officer'];

export function createFirebaseOfficerAdapter(): OfficerDataPort {
  const transport = getTransport();
  const db = () => transport.firestoreInstance();

  async function recentViolations(status?: string): Promise<OfficerViolation[]> {
    const base = collection(db(), 'violations');
    // Có bộ lọc trạng thái: một trường `status ==` (không cần composite index), sắp xếp phía client.
    const q: Query = status && status !== 'all'
      ? query(base, where('status', '==', status), limit(FETCH_LIMIT))
      : query(base, orderBy('occurred_at', 'desc'), limit(FETCH_LIMIT));
    const rows = docsOf(await getDocs(q)).map(violationOf);
    return rows.sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
  }

  async function runCommand(type: string, payload: Record<string, unknown>): Promise<void> {
    try {
      const result = await transport.sendCommand({ body: { type, payload } });
      if (result.status === 'expired') {
        throw new OfficerDataError('COMMAND_EXPIRED', 'Trạm không phản hồi trong 10 giây (lệnh hết hạn). Mở trang 3D để chạy trạm.');
      }
      if (result.status === 'rejected') {
        throw new OfficerDataError('COMMAND_REJECTED', `Trạm từ chối lệnh${result.reason_code ? ` (${result.reason_code})` : ''}.`);
      }
    } catch (error) {
      if (error instanceof OfficerDataError) throw error;
      const api = toApiError(error);
      if (api.code === 'STATION_UNAVAILABLE') {
        throw new OfficerDataError('STATION_UNAVAILABLE', 'Chưa có trạm giữ lease. Mở trang 3D để chạy trạm.');
      }
      throw api;
    }
  }

  const port: OfficerDataPort = {
    kind: 'api',

    async getMe(): Promise<OfficerAccount> {
      const session = await currentSession(true);
      if (!session) throw toApiError({ status: 401, code: 'UNAUTHENTICATED', message: 'Cần đăng nhập.' });
      const snap = await getDoc(doc(db(), 'officers', session.uid)).catch(() => null);
      const record: Record<string, unknown> = snap && snap.exists() ? (snap.data() as Record<string, unknown>) : {};
      const status = text(record.status);
      const fullName = text(record.fullName) || session.displayName || session.email || session.uid;
      const identity = text(record.identityNumber) || null;
      if (ROLE_ORDER.includes(session.role)) {
        return {
          uid: session.uid,
          username: session.email ?? session.uid,
          displayName: fullName,
          role: session.role,
          status: 'active',
          sampleIdNumber: identity,
          email: session.email,
        };
      }
      // Chưa có claim cán bộ: đang chờ duyệt hoặc bị từ chối; không có hồ sơ thì không phải cán bộ.
      if (status === 'pending' || status === 'rejected' || status === 'approved') {
        return {
          uid: session.uid,
          username: session.email ?? session.uid,
          displayName: fullName,
          role: 'citizen',
          status: status === 'rejected' ? 'rejected' : 'pending',
          sampleIdNumber: identity,
          email: session.email,
        };
      }
      return {
        uid: session.uid,
        username: session.email ?? session.uid,
        displayName: fullName,
        role: session.role || 'citizen',
        status: 'active',
        email: session.email,
      };
    },

    async getKpi(): Promise<Kpi> {
      const snap = await transport.snapshot();
      return {
        wait_avg_s: snap.kpi.wait_avg_s,
        queue_max: snap.kpi.queue_max,
        flow_per_min: snap.kpi.flow_per_min,
        mode: snap.simulation.mode,
      };
    },

    async listViolations(q: ViolationQuery): Promise<Page<OfficerViolation>> {
      const page = q.page ?? 1;
      const pageSize = q.pageSize ?? 50;
      try {
        const rows = await recentViolations(q.status);
        const base = collection(db(), 'violations');
        const countQuery = q.status && q.status !== 'all' ? query(base, where('status', '==', q.status)) : base;
        const total = (await getCountFromServer(countQuery)).data().count;
        return { items: rows.slice((page - 1) * pageSize, page * pageSize), total, page };
      } catch (error) {
        throw toApiError(error);
      }
    },

    async transitionViolation(
      id: string,
      action: ViolationAction,
      options: { fromStatus: string; note?: string },
    ): Promise<{ status: string }> {
      if (!actionAllowed(action, options.fromStatus)) {
        throw new OfficerDataError(
          'INVALID_TRANSITION',
          `Không thể chuyển vi phạm từ ${options.fromStatus} bằng thao tác ${action}.`,
        );
      }
      const res = await callApi<{ status?: string }>('POST', `/api/violations/${encodeURIComponent(id)}/transition`, {
        to: targetStatusForAction(action),
        note: options.note ?? defaultActionNote(action),
      });
      return { status: res?.status ?? targetStatusForAction(action) };
    },

    async listComplaints(q: ComplaintQuery): Promise<Page<OfficerComplaint>> {
      const page = q.page ?? 1;
      const pageSize = q.pageSize ?? 20;
      try {
        const base = collection(db(), 'complaints');
        const snap = await getDocs(q.status && q.status !== 'all'
          ? query(base, where('status', '==', q.status), limit(FETCH_LIMIT))
          : query(base, limit(FETCH_LIMIT)));
        const all = docsOf(snap).sort((a, b) => text(b.created_at).localeCompare(text(a.created_at)));
        const slice = all.slice((page - 1) * pageSize, page * pageSize);
        const items = await Promise.all(slice.map(async row => {
          const violationId = text(row.violation_id);
          const vSnap = await getDoc(doc(db(), 'violations', violationId)).catch(() => null);
          const violation: Record<string, unknown> = vSnap && vSnap.exists() ? (vSnap.data() as Record<string, unknown>) : {};
          const [reason, ...rest] = text(row.message).split('\n');
          const item: OfficerComplaint = {
            id: row.id,
            violation_id: violationId,
            kind: text(row.kind) || 'other',
            reason: reason.trim(),
            message: rest.join('\n').trim() || null,
            status: text(row.status) || 'open',
            resolution: text(row.resolution) || null,
            created_at: text(row.created_at),
            resolved_at: text(row.resolved_at) || null,
            plate: text(violation.plate),
            violation_code: text(violation.violation_code),
            violation_status: text(violation.status),
            priority_flag: violation.priority_flag === true,
            priority_reason: text(violation.priority_reason) || null,
          };
          return item;
        }));
        return { items, total: all.length, page };
      } catch (error) {
        throw toApiError(error);
      }
    },

    async resolveComplaint(id: string, resolution: ComplaintResolution, note: string): Promise<void> {
      const cleanNote = String(note ?? '').trim();
      if (!cleanNote) throw new OfficerDataError('NOTE_REQUIRED', 'Vui lòng nhập lý do xử lý.');
      if (resolution !== 'confirm' && resolution !== 'dismiss') {
        throw new OfficerDataError('VALIDATION', 'Kết quả xử lý không hợp lệ.');
      }
      await callApi('POST', `/api/complaints/${encodeURIComponent(id)}/resolve`, { action: resolution, note: cleanNote });
    },

    async getStats(range: StatsRange): Promise<Stats> {
      // Thống kê tính từ cùng danh sách vi phạm gần nhất (tối đa 100) bằng một hàm với bản mẫu.
      try {
        return computeOfficerStats(await recentViolations('all'), range);
      } catch (error) {
        throw toApiError(error);
      }
    },

    async getControlsState(): Promise<ControlsState> {
      const snap = await transport.snapshot();
      const signals: SignalNodeState[] = snap.junctions.map(item => {
        const catalog = JUNCTIONS.find(j => j.id === item.junction_id);
        return {
          node_id: item.junction_id,
          label: item.label || catalog?.shortName || null,
          cluster_id: catalog?.clusterId ?? null,
          phase: item.phase,
          group: item.group,
          t_sim: item.decision?.t_sim ?? null,
          mode: snap.simulation.mode,
          override_by: null,
          reason: item.decision?.reason_code ?? null,
        };
      });
      return { mode: snap.simulation.mode, overrides: [], scenario: null, signals };
    },

    async setSignalMode(mode: SignalMode): Promise<void> {
      if (mode !== 'fixed' && mode !== 'smart') throw new OfficerDataError('VALIDATION', 'Chế độ đèn không hợp lệ.');
      await runCommand('signal.plan', { mode });
    },

    async overrideSignal(input: SignalOverrideInput): Promise<void> {
      if (input.group !== null) validateOverrideDuration(input.duration_s);
      await runCommand('signal.phase', {
        node_id: input.node_id,
        group: input.group,
        duration_s: input.group === null ? 0 : input.duration_s,
        reason: (input.reason ?? '').trim(),
      });
    },

    async runScenario(choice: ScenarioChoice, params?: { kind?: string }): Promise<void> {
      await runCommand('signal.plan', {
        scenario: choice,
        params: choice === 'priority-run' ? { kind: params?.kind ?? 'ambulance' } : {},
      });
    },

    async getVms(): Promise<VmsItem[]> {
      // Bảng VMS lấy từ catalog; nội dung đang hiển thị do trạm báo (chưa có thì để trống).
      const { VMS_IDS } = await import('../../../../../shared/gen/catalog');
      return VMS_IDS.map(id => ({
        vms_id: id,
        mode: 'auto' as const,
        text: '',
        set_by: null,
        set_at: null,
        shown: null,
        shown_mode: null,
        reported_at: null,
      }));
    },

    async saveVms(vmsId: string, input: VmsSaveInput): Promise<void> {
      const { text: value, mode } = validateVmsInput(input);
      if (value.length > OFFICER_VMS_TEXT_MAX) {
        throw new OfficerDataError('VMS_TEXT_TOO_LONG', `Nội dung tối đa ${OFFICER_VMS_TEXT_MAX} ký tự.`);
      }
      await runCommand('vms.message', { vms_id: vmsId, text: value, mode });
    },

    async listAudit(q: AuditQuery): Promise<Page<AuditRow>> {
      try {
        const snap = await getDocs(query(collection(db(), 'events'), orderBy('seq', 'desc'), limit(20)));
        const rows: AuditRow[] = [];
        for (const item of docsOf(snap)) {
          const events = Array.isArray(item.events) ? (item.events as Record<string, unknown>[]) : [item];
          for (const event of events) {
            const payload = (event.payload && typeof event.payload === 'object' ? event.payload : null) as Record<string, unknown> | null;
            rows.push({
              id: num(event.seq, 0),
              actor: text(event.actor),
              role: text(event.role) || null,
              action: text(event.type),
              target_type: text(event.target_type) || null,
              target_id: text(event.target_id) || null,
              from_state: payload && typeof payload.from === 'string' ? payload.from : null,
              to_state: payload && typeof payload.to === 'string' ? payload.to : null,
              reason: payload && typeof payload.note === 'string' ? payload.note : null,
              payload,
              created_at: text(event.at),
            });
          }
        }
        const target = q.targetId?.trim() ?? '';
        const items = rows
          .filter(row => !target || (row.target_id ?? '').includes(target))
          .sort((a, b) => b.id - a.id)
          .slice(0, q.limit ?? 100);
        return { items, total: items.length, page: 1 };
      } catch (error) {
        throw toApiError(error);
      }
    },

    listOfficerApplications: () => listApplications(),
    decideOfficerApplication: (uid: string, decision: OfficerDecision) => decideApplication(uid, decision),

    subscribe(listener: OfficerEventListener): () => void {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const pending = new Set<string>();
      const flush = () => {
        timer = undefined;
        const types = [...pending];
        pending.clear();
        const emit = (event: OfficerEvent) => listener(event);
        if (types.some(type => type.startsWith('violation.') || type.startsWith('payment.'))) emit({ type: 'violation.updated' });
        if (types.some(type => type.startsWith('complaint.'))) emit({ type: 'complaint.updated' });
        if (types.some(type => type.startsWith('officer.'))) {
          emit({ type: 'officers.updated' });
          emit({ type: 'account.updated' });
        }
        if (types.some(type => type.startsWith('command.'))) emit({ type: 'controls.updated' });
        emit({ type: 'audit.updated' });
      };
      const stop = subscribeLive(event => {
        pending.add(event);
        if (!timer) timer = setTimeout(flush, 120);
      });
      return () => {
        if (timer) clearTimeout(timer);
        stop();
      };
    },
  };
  return port;
}

// ---------- Hồ sơ đăng ký cán bộ (route officers) ----------

function applicationOf(row: Doc): OfficerApplication {
  const status = text(row.status);
  return {
    uid: row.id,
    username: row.id,
    displayName: text(row.fullName) || row.id,
    email: null,
    sampleIdNumber: text(row.identityNumber),
    status: status === 'approved' ? 'approved' : status === 'rejected' ? 'rejected' : 'pending',
    role: status === 'approved' ? text(row.role) || 'officer' : 'citizen',
    createdAt: text(row.createdAt),
    decidedAt: text(row.approved_at) || text(row.rejected_at) || null,
  };
}

async function listApplications(): Promise<OfficerApplication[]> {
  try {
    const snap = await getDocs(query(collection(getTransport().firestoreInstance(), 'officers'), limit(FETCH_LIMIT)));
    const order = (status: OfficerApplication['status']) => (status === 'pending' ? 0 : status === 'approved' ? 1 : 2);
    return docsOf(snap).map(applicationOf)
      .sort((a, b) => order(a.status) - order(b.status) || b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    throw toApiError(error);
  }
}

// Lý do mặc định khi quản trị viên từ chối bằng nút (giao diện chưa có ô nhập lý do).
export const DEFAULT_REJECT_REASON = 'Hồ sơ chưa đủ điều kiện duyệt';

async function decideApplication(uid: string, decision: OfficerDecision, reason?: string): Promise<OfficerApplication> {
  if (decision === 'approve') {
    await callApi('POST', `/api/officers/${encodeURIComponent(uid)}/approve`, {});
  } else {
    await callApi('POST', `/api/officers/${encodeURIComponent(uid)}/reject`, { reason: reason?.trim() || DEFAULT_REJECT_REASON });
  }
  const list = await listApplications();
  const updated = list.find(item => item.uid === uid);
  if (!updated) throw new OfficerDataError('NOT_FOUND', 'Không tìm thấy hồ sơ đăng ký.');
  return updated;
}

export function createFirebaseAdminPort(): AdminPort & { subscribe(listener: () => void): () => void } {
  return {
    listOfficerApplications: listApplications,
    decideOfficerApplication: decideApplication,
    subscribe(listener: () => void): () => void {
      return subscribeLive(event => {
        if (event.startsWith('officer.')) listener();
      });
    },
  };
}

/** Gửi hồ sơ đăng ký cán bộ cho tài khoản Firebase vừa tạo (POST /api/officers/register). */
export async function registerOfficerOnServer(input: { identityNumber: string; fullName: string }): Promise<void> {
  await callApi('POST', '/api/officers/register', {
    identityNumber: input.identityNumber,
    fullName: input.fullName,
  });
}
