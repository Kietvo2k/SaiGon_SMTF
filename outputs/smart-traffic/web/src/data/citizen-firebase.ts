// Adapter công dân nối Firebase (M3-WIRE): hồ sơ, vi phạm, biên lai, khiếu nại đọc Firestore theo Rules hiện có;
// nộp phạt gọi POST /api/payments, khiếu nại ghi complaints rồi POST /api/violations/:id/transition (to: appealed).
// Gắn/bỏ gắn biển: POST /api/citizens/plates, DELETE /api/citizens/plates/:plate; tự đăng ký: POST /api/citizens/register (M3-ROUTES).
// Bộ đếm luôn dựng từ cùng danh sách vi phạm bằng shared/rules (summarizeCounters), không tự cộng.
// Thông báo dựng từ trạng thái vi phạm (chưa có collection riêng); trạng thái đã đọc lưu theo uid ở localStorage.

import { collection, doc, getDoc, getDocs, limit, query, setDoc, where } from 'firebase/firestore';
import { SCENARIO_PLATES, VIOLATION_LABELS, type ViolationCode } from '../../../../../shared/gen/catalog';
import { isDue, summarizeCounters } from '@smtf/shared/rules';
import { callApi, getTransport } from '../lib/backend';
import { apiUrl } from '../lib/config';
import { toApiError } from '../lib/api';
import {
  CitizenDataError,
  PLATE_RE,
  buildPaymentQr,
  cloneData,
  nodeLabelOf,
  paymentRefText,
  payableAmount,
  resolveCatalogPenalty,
  validateComplaintInput,
  type BindPlateInput,
  type CitizenComplaint,
  type CitizenDashboardData,
  type CitizenDataPort,
  type CitizenNotification,
  type CitizenPayment,
  type CitizenPaymentQr,
  type CitizenProfile,
  type CitizenProfileSummary,
  type CitizenViolation,
  type CreateComplaintInput,
  type LinkedPlate,
} from './citizen';

// Khớp MAX_LINKED_PLATES của server/routes/citizens.ts (catalog chưa có giới hạn này).
const MAX_PLATES = 5;
const QUERY_LIMIT = 100;
const NOTIFY_STATUSES: readonly string[] = ['notified', 'appealed', 'upheld'];

type Doc = Record<string, unknown> & { id: string };

function text(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && typeof (value as { toDate?: unknown }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return '';
}

function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function readKey(uid: string): string {
  return `smtf.citizen.notifications.read.${uid}`;
}

function loadRead(uid: string): Record<string, string> {
  try {
    const raw = localStorage.getItem(readKey(uid));
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function saveRead(uid: string, map: Record<string, string>): void {
  try {
    localStorage.setItem(readKey(uid), JSON.stringify(map));
  } catch {
    /* bộ nhớ bị chặn: trạng thái đọc chỉ giữ trong phiên */
  }
}

function violationOf(row: Doc): CitizenViolation {
  const code = text(row.violation_code);
  const vehicleClass = text(row.vehicle_class) || 'car';
  const excess = num(row.excess_kmh);
  const cameraId = text(row.camera_id) || null;
  const status = text(row.status);
  const violation: CitizenViolation = {
    id: row.id,
    violation_code: code,
    violation_label: VIOLATION_LABELS[code as ViolationCode] || code,
    status,
    plate: text(row.plate),
    vehicle_class: vehicleClass,
    occurred_at: text(row.occurred_at),
    node_label: nodeLabelOf(cameraId, text(row.node_id) || null),
    camera_id: cameraId,
    penalty: resolveCatalogPenalty(code, vehicleClass, excess),
    evidence: [],
    ...(excess != null ? { excess_kmh: excess } : {}),
    ...(num(row.fine_vnd) != null ? { fine_vnd: num(row.fine_vnd) } : {}),
    ...(num(row.points) != null ? { points: num(row.points) } : {}),
    ...(num(row.points_deducted) != null ? { points_deducted: num(row.points_deducted) } : {}),
    can_pay: false,
    can_complain: status === 'notified',
  };
  violation.can_pay = isDue(violation) && payableAmount(violation) > 0;
  return violation;
}

function complaintOf(row: Doc): CitizenComplaint {
  const message = text(row.message);
  const [reason, ...rest] = message.split('\n');
  return {
    id: row.id,
    violation_id: text(row.violation_id),
    kind: text(row.kind) || 'other',
    reason: reason.trim(),
    message: rest.join('\n').trim() || null,
    status: text(row.status) || 'open',
    resolution: text(row.resolution) || null,
    created_at: text(row.created_at),
    resolved_at: text(row.resolved_at) || null,
  };
}

function paymentOf(row: Doc, violations: readonly CitizenViolation[]): CitizenPayment {
  const violationId = text(row.violation_id);
  const violation = violations.find(item => item.id === violationId);
  return {
    id: row.id,
    violation_id: violationId,
    amount_vnd: num(row.amount_vnd) ?? (violation ? payableAmount(violation) : 0),
    status: 'recorded',
    created_at: text(row.paid_at) || text(row.created_at),
    method: 'vietqr',
    ref: paymentRefText(violationId),
  };
}

function notificationsOf(violations: readonly CitizenViolation[], uid: string, rows: Map<string, Doc>): CitizenNotification[] {
  const read = loadRead(uid);
  return violations
    .filter(item => NOTIFY_STATUSES.includes(item.status))
    .map(item => {
      const at = text(rows.get(item.id)?.updated_at) || item.occurred_at;
      const id = `NT-${item.id}-${item.status}`;
      return {
        id,
        violation_id: item.id,
        kind: `violation.${item.status}`,
        title: 'Thông báo vi phạm giao thông',
        body: `Biển số ${item.plate} có vi phạm tại ${item.node_label || 'nút giao'}. Mở hồ sơ để xem bằng chứng, nộp phạt hoặc khiếu nại.`,
        read_at: read[id] ?? null,
        created_at: at,
      };
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

function transactionId(): string {
  const random = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `TX-${Date.now().toString(36).toUpperCase()}${random}`;
}

export function createFirebaseCitizenAdapter(): CitizenDataPort {
  const transport = getTransport();
  const db = () => transport.firestoreInstance();
  const uidOrThrow = (): string => {
    const uid = transport.currentUid();
    if (!uid) throw new CitizenDataError('SESSION', 'Phiên đăng nhập đã hết hạn.');
    return uid;
  };

  async function loadAccountDashboard(): Promise<CitizenDashboardData> {
    const uid = uidOrThrow();
    try {
      const profileSnap = await getDoc(doc(db(), 'profiles', uid));
      const profileData: Record<string, unknown> = profileSnap.exists() ? (profileSnap.data() as Record<string, unknown>) : {};
      const linked = Array.isArray(profileData.linkedPlates)
        ? (profileData.linkedPlates as unknown[]).filter((item): item is string => typeof item === 'string')
        : [];

      const violationRows = new Map<string, Doc>();
      // Một truy vấn `plate ==` mỗi biển đã liên kết: đúng điều kiện Rules, không cần composite index.
      const perPlate = await Promise.all(linked.map(plate =>
        getDocs(query(collection(db(), 'violations'), where('plate', '==', plate), limit(QUERY_LIMIT)))));
      for (const snap of perPlate) {
        for (const item of snap.docs) violationRows.set(item.id, { id: item.id, ...item.data() });
      }
      const violations = [...violationRows.values()].map(violationOf)
        .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));

      const [paymentSnap, complaintSnap] = await Promise.all([
        getDocs(query(collection(db(), 'payments'), where('user_id', '==', uid), limit(QUERY_LIMIT))),
        getDocs(query(collection(db(), 'complaints'), where('user_id', '==', uid), limit(QUERY_LIMIT))),
      ]);
      const payments = paymentSnap.docs
        .map(item => paymentOf({ id: item.id, ...item.data() }, violations))
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      const complaints = complaintSnap.docs
        .map(item => complaintOf({ id: item.id, ...item.data() }))
        .sort((a, b) => b.created_at.localeCompare(a.created_at));

      const user = transport.authInstance().currentUser;
      const plates: LinkedPlate[] = linked.map(plate => {
        const fromViolation = violations.find(item => item.plate === plate)?.vehicle_class;
        const scenario = SCENARIO_PLATES.find(item => item.plate === plate)?.vehicle_class;
        return {
          plate,
          vehicle_class: fromViolation || scenario || 'car',
          bound_at: text(profileData.createdAt) || text(profileData.updatedAt),
        };
      });
      const profile: CitizenProfile = {
        id: 'self',
        full_name: text(profileData.fullName) || user?.displayName || user?.email || uid,
        display_name: user?.displayName ?? null,
        username: user?.email ?? null,
        phone: text(profileData.phone) || null,
        email: text(profileData.email) || user?.email || null,
        plates,
        max_plates: MAX_PLATES,
      };
      const data: CitizenDashboardData = {
        profile,
        violations,
        payments,
        complaints,
        notifications: notificationsOf(violations, uid, violationRows),
        counters: summarizeCounters(violations),
      };
      return data;
    } catch (error) {
      throw toApiError(error);
    }
  }

  return {
    canManagePlates: true,
    requiresRegistrationCode: false,

    async listProfiles(): Promise<CitizenProfileSummary[]> {
      return [{ id: 'self', full_name: '', sample_id_number: null }];
    },

    loadDashboard: () => loadAccountDashboard(),

    async bindPlate(_profileId: string, input: BindPlateInput): Promise<CitizenDashboardData> {
      const plate = String(input.plate ?? '').trim().toUpperCase();
      if (!PLATE_RE.test(plate)) throw new CitizenDataError('PLATE_FORMAT', 'Biển số chưa đúng định dạng');
      uidOrThrow();
      await callApi('POST', '/api/citizens/plates', { plate });
      return loadAccountDashboard();
    },

    async unbindPlate(_profileId: string, plate: string): Promise<CitizenDashboardData> {
      uidOrThrow();
      try {
        await transport.request({ method: 'DELETE', path: apiUrl(`/api/citizens/plates/${encodeURIComponent(plate)}`) });
      } catch (error) {
        throw toApiError(error);
      }
      return loadAccountDashboard();
    },

    async payViolation(_profileId: string, violationId: string): Promise<{ data: CitizenDashboardData; payment: CitizenPayment }> {
      const before = await loadAccountDashboard();
      const violation = before.violations.find(item => item.id === violationId);
      if (!violation) throw new CitizenDataError('NOT_FOUND', 'Không tìm thấy vi phạm');
      if (violation.status !== 'notified') throw new CitizenDataError('NOT_PAYABLE', 'Chỉ nộp được khi vi phạm đã được thông báo');
      if (payableAmount(violation) <= 0) throw new CitizenDataError('PENALTY_UNAVAILABLE', 'Mức phạt chưa được xác minh');
      const res = await callApi<{ id: string; transaction_id: string }>('POST', '/api/payments', {
        violation_id: violationId,
        transaction_id: transactionId(),
        method: 'vietqr',
      });
      const data = await loadAccountDashboard();
      const payment = data.payments.find(item => item.id === res.id)
        ?? data.payments.find(item => item.violation_id === violationId);
      if (!payment) throw new CitizenDataError('NOT_FOUND', 'Không tìm thấy biên lai vừa ghi.');
      return { data, payment: cloneData(payment) };
    },

    async createComplaint(_profileId: string, input: CreateComplaintInput): Promise<{ data: CitizenDashboardData; complaint: CitizenComplaint }> {
      const uid = uidOrThrow();
      const before = await loadAccountDashboard();
      const violation = before.violations.find(item => item.id === input.violation_id);
      if (!violation) throw new CitizenDataError('NOT_FOUND', 'Không tìm thấy vi phạm');
      if (violation.status !== 'notified' || !violation.can_complain) {
        throw new CitizenDataError('NOT_COMPLAINABLE', 'Chỉ có thể gửi khiếu nại khi vi phạm đã được thông báo');
      }
      const { reason, message } = validateComplaintInput(input);
      const complaintId = `CMP-${violation.id}-${Date.now().toString(36).toUpperCase()}`.slice(0, 80);
      const now = new Date().toISOString();
      try {
        // Rules cho công dân tạo khiếu nại `open` của chính mình cho biển đã liên kết.
        await setDoc(doc(db(), 'complaints', complaintId), {
          id: complaintId,
          violation_id: violation.id,
          user_id: uid,
          kind: input.kind,
          message: (message ? `${reason}\n${message}` : reason).slice(0, 2000),
          status: 'open',
          created_at: now,
        });
      } catch (error) {
        throw toApiError(error);
      }
      // Chuyển notified → appealed qua Function; route tìm complaint đang mở của vi phạm này.
      await callApi('POST', `/api/violations/${encodeURIComponent(violation.id)}/transition`, { to: 'appealed', note: reason });
      const data = await loadAccountDashboard();
      const complaint = data.complaints.find(item => item.id === complaintId)
        ?? data.complaints.find(item => item.violation_id === violation.id && item.status === 'open');
      if (!complaint) throw new CitizenDataError('NOT_FOUND', 'Không tìm thấy khiếu nại vừa gửi.');
      return { data, complaint: cloneData(complaint) };
    },

    async markNotificationsRead(_profileId: string, ids: string[]): Promise<CitizenDashboardData> {
      const uid = uidOrThrow();
      const read = loadRead(uid);
      const now = new Date().toISOString();
      for (const id of ids) read[id] = read[id] ?? now;
      saveRead(uid, read);
      return loadAccountDashboard();
    },

    async createPaymentQr(_profileId: string, violationId: string): Promise<CitizenPaymentQr> {
      const data = await loadAccountDashboard();
      const violation = data.violations.find(item => item.id === violationId);
      if (!violation) throw new CitizenDataError('NOT_FOUND', 'Không tìm thấy vi phạm');
      if (violation.status !== 'notified') throw new CitizenDataError('NOT_PAYABLE', 'Chỉ nộp được khi vi phạm đã được thông báo');
      const amount = payableAmount(violation);
      if (amount <= 0) throw new CitizenDataError('PENALTY_UNAVAILABLE', 'Mức phạt chưa được xác minh');
      return buildPaymentQr(amount, `NP ${violation.id}`);
    },
  };
}

/** Cấp hồ sơ và vai trò công dân cho tài khoản Firebase vừa tạo (POST /api/citizens/register). */
export async function registerCitizenOnServer(input: { displayName: string }): Promise<void> {
  await callApi('POST', '/api/citizens/register', { display_name: input.displayName });
}
