// Adapter dữ liệu công dân: hồ sơ, biển liên kết, vi phạm, thanh toán, khiếu nại, thông báo.
// Giai đoạn này: hồ sơ mẫu dùng kho cục bộ trong bộ nhớ; tài khoản đăng nhập gọi API cũ qua lib/api.ts.
// Mọi component chỉ nói chuyện với CitizenDataPort để sau này thay bằng TrafficTransport + Vercel Function.
// Không chép hằng số dùng chung: nhãn vi phạm, mức phạt, điểm GPLX và tài khoản kho bạc đọc từ shared/catalog.

import {
  EVIDENCE_KIND_LABELS,
  JUNCTIONS,
  PENALTY_RULES,
  PENALTY_VEHICLE_CLASS_GROUPS,
  SCENARIO_PLATES,
  TREASURY_ACCOUNT,
  VIOLATION_CODES,
  VIOLATION_LABELS,
  type PenaltyPolicy,
  type PenaltyTier,
  type TreasuryAccount,
  type VehicleClassGroup,
  type ViolationCode,
} from '../../../../../shared/gen/catalog';
import { makeApi, mediaUrl, login as apiLogin } from '../lib/api';
import type {
  CitizenAccount,
  CitizenComplaintDetail,
  CitizenViolationDetail,
  CitizenViolationItem,
  NotificationPage,
  Page,
} from '../lib/types';
import { normalizeLookupPlate } from '../lib/lookup';
import type { PublicAlertsView } from '../lib/alerts';
import {
  createLocalPaymentQR,
  type PaymentAccount,
  type PaymentQRResult,
} from '../routes/citizen/payment-qr-bridge.mjs';

export type VehicleClassId = 'car' | 'motorbike' | (string & {});

export type CitizenPenalty = {
  vnd_min: number | null;
  vnd_max: number | null;
  license_deduction_points: number | null;
  source: string;
  verified: boolean;
};

export type CitizenEvidence = {
  kind: string;
  url: string;
};

export type CitizenProfile = {
  id: string;
  full_name: string;
  display_name?: string | null;
  username?: string | null;
  phone?: string | null;
  email?: string | null;
  sample_id_number?: string | null;
  date_of_birth?: string | null;
  address?: string | null;
  issued_at?: string | null;
  issued_place?: string | null;
  plates: LinkedPlate[];
  max_plates: number;
};

export type LinkedPlate = {
  plate: string;
  vehicle_class: VehicleClassId;
  bound_at: string;
};

export type CitizenViolation = {
  id: string;
  violation_code: string;
  violation_label: string;
  status: string;
  plate: string;
  vehicle_class: VehicleClassId;
  occurred_at: string;
  node_label: string;
  camera_id: string | null;
  penalty: CitizenPenalty;
  evidence: CitizenEvidence[];
  can_pay: boolean;
  can_complain: boolean;
};

export type CitizenPayment = {
  id: string;
  violation_id: string;
  amount_vnd: number;
  status: string;
  created_at: string;
  method: 'vietqr';
  ref: string;
};

export type CitizenComplaint = {
  id: string;
  violation_id: string;
  kind: string;
  reason: string;
  message: string | null;
  status: string;
  resolution: string | null;
  created_at: string;
  resolved_at: string | null;
};

export type CitizenNotification = {
  id: string;
  violation_id: string | null;
  kind: string;
  title: string;
  body: string;
  read_at: string | null;
  created_at: string;
};

export type CitizenCounters = {
  need_pay: number;
  pending_review: number;
  completed: number;
  total_amount: number;
  points_deducted: number;
  points_remaining: number;
  total_violations: number;
};

export type CitizenDashboardData = {
  profile: CitizenProfile;
  violations: CitizenViolation[];
  payments: CitizenPayment[];
  complaints: CitizenComplaint[];
  notifications: CitizenNotification[];
  counters: CitizenCounters;
};

export type CitizenProfileSummary = {
  id: string;
  full_name: string;
  sample_id_number: string | null;
  index?: number;
};

export type BindPlateInput = {
  plate: string;
  vehicle_class: VehicleClassId;
  registration_code: string;
};

export type CreateComplaintInput = {
  violation_id: string;
  kind: string;
  reason: string;
  message?: string;
};

export type CitizenPaymentQr = PaymentQRResult;

export interface CitizenDataPort {
  listProfiles(): Promise<CitizenProfileSummary[]>;
  loadDashboard(profileId: string): Promise<CitizenDashboardData>;
  bindPlate(profileId: string, input: BindPlateInput): Promise<CitizenDashboardData>;
  unbindPlate(profileId: string, plate: string): Promise<CitizenDashboardData>;
  payViolation(profileId: string, violationId: string): Promise<{ data: CitizenDashboardData; payment: CitizenPayment }>;
  createComplaint(profileId: string, input: CreateComplaintInput): Promise<{ data: CitizenDashboardData; complaint: CitizenComplaint }>;
  markNotificationsRead(profileId: string, ids: string[]): Promise<CitizenDashboardData>;
  createPaymentQr(profileId: string, violationId: string): Promise<CitizenPaymentQr>;
}

export class CitizenDataError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'CitizenDataError';
    this.code = code;
  }
}

export const PLATE_RE = /^(?:[0-9]{2}[A-Z][0-9]?-[0-9]{3}\.[0-9]{2}|[0-9]{2}-[A-Z][0-9] [0-9]{3}\.[0-9]{2})$/;

/** Mã đăng ký mẫu của sáu biển kịch bản (tất định theo seed 31031 của backend cũ). */
const SAMPLE_REGISTRATION_CODES: Readonly<Record<string, string>> = {
  '51K-888.88': '67242361',
  '59-X9 999.99': '65664371',
  '51K-111.11': '65501293',
  '59-A1 222.22': '46660612',
  '51G-333.33': '93289083',
  '59-B2 444.44': '72318619',
};

export function sampleRegistrationHints(): { plate: string; code: string }[] {
  return SCENARIO_PLATES.map(item => ({ plate: item.plate, code: SAMPLE_REGISTRATION_CODES[item.plate] ?? '' }));
}

export function treasuryAccount(): TreasuryAccount {
  return TREASURY_ACCOUNT;
}

export function penaltyGroupFor(vehicleClass: string): VehicleClassGroup {
  return (PENALTY_VEHICLE_CLASS_GROUPS.motorbike as readonly string[]).includes(vehicleClass) ? 'motorbike' : 'car';
}

function toPenalty(policy: PenaltyPolicy | PenaltyTier): CitizenPenalty {
  return {
    vnd_min: policy.vnd_min,
    vnd_max: policy.vnd_max,
    license_deduction_points: policy.license_deduction_points,
    source: policy.source,
    verified: policy.verified,
  };
}

function pickTier(tiers: readonly PenaltyTier[], excessKmh?: number | null): PenaltyTier {
  if (excessKmh != null && Number.isFinite(excessKmh)) {
    for (const tier of tiers) {
      if (tier.min_excess_kmh == null) continue;
      if (tier.exclusive ? excessKmh > tier.min_excess_kmh : excessKmh >= tier.min_excess_kmh) return tier;
    }
  }
  return tiers.find(tier => tier.min_excess_kmh == null) ?? tiers[tiers.length - 1];
}

export function resolveCatalogPenalty(code: string, vehicleClass: string, excessKmh?: number | null): CitizenPenalty {
  const perClass = PENALTY_RULES[code as ViolationCode];
  if (!perClass) {
    return { vnd_min: null, vnd_max: null, license_deduction_points: null, source: '', verified: false };
  }
  const rule = perClass[penaltyGroupFor(vehicleClass)];
  if (!rule) {
    return { vnd_min: null, vnd_max: null, license_deduction_points: null, source: '', verified: false };
  }
  if ('tiers' in rule) return toPenalty(pickTier(rule.tiers, excessKmh));
  return toPenalty(rule);
}

/** Số tiền thu theo mức thấp nhất của khung phạt đã xác minh trong catalog. */
export function payableAmount(penalty: CitizenPenalty | null | undefined): number {
  if (!penalty || penalty.verified !== true) return 0;
  const min = penalty.vnd_min;
  if (typeof min !== 'number' || !Number.isFinite(min) || min <= 0) return 0;
  return Math.trunc(min);
}

export function isPayableStatus(status: string): boolean {
  return status === 'notified';
}

// TODO(M1-RULES): thay bằng bộ đếm/truy vấn chung trong shared/rules/counters khi lát M1-RULES có trên main.
// Mọi bộ đếm trên giao diện (cần nộp, chờ xác minh, hoàn tất, tổng tiền, điểm GPLX) chỉ đi qua hàm này.
export function computeCounters(violations: readonly CitizenViolation[], payments: readonly CitizenPayment[]): CitizenCounters {
  let needPay = 0;
  let pendingReview = 0;
  let totalAmount = 0;
  let pointsDeducted = 0;
  const chargedStatuses = new Set(['confirmed', 'notified', 'paid', 'disputed', 'appealed', 'upheld']);
  for (const violation of violations) {
    if (violation.status === 'notified') {
      needPay += 1;
      totalAmount += payableAmount(violation.penalty);
    }
    if (violation.status === 'needs_review') pendingReview += 1;
    if (chargedStatuses.has(violation.status)) {
      const points = violation.penalty.license_deduction_points;
      if (typeof points === 'number' && Number.isFinite(points) && points > 0) pointsDeducted += points;
    }
  }
  return {
    need_pay: needPay,
    pending_review: pendingReview,
    completed: payments.length,
    total_amount: totalAmount,
    points_deducted: pointsDeducted,
    points_remaining: Math.max(0, 12 - pointsDeducted),
    total_violations: violations.length,
  };
}

export type PenaltyScheduleTier = 'over' | 'from' | 'low' | null;

export type PenaltyScheduleRow = {
  id: string;
  code: ViolationCode;
  fine: CitizenPenalty;
  tier: PenaltyScheduleTier;
  tierValue: number | null;
};

export function penaltyScheduleRows(vehicleClass: 'car' | 'motorbike'): PenaltyScheduleRow[] {
  const group = penaltyGroupFor(vehicleClass);
  const rows: PenaltyScheduleRow[] = [];
  for (const code of VIOLATION_CODES) {
    const rule = PENALTY_RULES[code]?.[group];
    if (!rule) continue;
    if ('tiers' in rule) {
      rule.tiers.forEach((tier, index) => {
        rows.push({
          id: `${code}-${index}`,
          code,
          fine: toPenalty(tier),
          tier: tier.min_excess_kmh == null ? 'low' : tier.exclusive ? 'over' : 'from',
          tierValue: tier.min_excess_kmh,
        });
      });
    } else {
      rows.push({ id: code, code, fine: toPenalty(rule), tier: null, tierValue: null });
    }
  }
  return rows;
}

// ---------- Hồ sơ mẫu cục bộ ----------

interface SampleProfileState {
  profile: CitizenProfile;
  violations: CitizenViolation[];
  payments: CitizenPayment[];
  complaints: CitizenComplaint[];
  notifications: CitizenNotification[];
}

function cloneData<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function xmlEscape(value: string): string {
  return value.replace(/[<>&'"]/g, char => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[char] as string));
}

function sampleEvidenceSvg(kind: string, plate: string, cameraId: string, occurredAt: string): string {
  const kindLabel = EVIDENCE_KIND_LABELS[kind] ?? 'Bằng chứng';
  const stamp = occurredAt.slice(0, 16).replace('T', ' ');
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">',
    '<rect width="640" height="360" fill="#0f172a"/>',
    '<rect y="236" width="640" height="124" fill="#1e293b"/>',
    '<path d="M0 310 H640" stroke="#e2e8f0" stroke-width="4" stroke-dasharray="26 18"/>',
    '<rect x="352" y="168" width="214" height="92" rx="18" fill="#38bdf8" opacity="0.88"/>',
    '<circle cx="396" cy="262" r="22" fill="#0b1220"/><circle cx="522" cy="262" r="22" fill="#0b1220"/>',
    '<circle cx="396" cy="262" r="9" fill="#94a3b8"/><circle cx="522" cy="262" r="9" fill="#94a3b8"/>',
    `<text x="28" y="46" fill="#f8fafc" font-family="Arial, sans-serif" font-size="21" font-weight="700">${xmlEscape(kindLabel)}</text>`,
    `<text x="28" y="86" fill="#7dd3fc" font-family="Consolas, monospace" font-size="28">${xmlEscape(plate)}</text>`,
    `<text x="28" y="120" fill="#cbd5e1" font-family="Arial, sans-serif" font-size="15">${xmlEscape(cameraId)}</text>`,
    `<text x="28" y="342" fill="#94a3b8" font-family="Arial, sans-serif" font-size="14">${xmlEscape(stamp)}</text>`,
    '</svg>',
  ].join('');
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function makeEvidence(plate: string, cameraId: string, occurredAt: string, kinds: readonly string[]): CitizenEvidence[] {
  return kinds.map(kind => ({ kind, url: sampleEvidenceSvg(kind, plate, cameraId, occurredAt) }));
}

interface SampleViolationInput {
  id: string;
  code: ViolationCode;
  status: string;
  plate: string;
  vehicleClass: VehicleClassId;
  occurredAt: string;
  junctionId: string;
  cameraId: string;
  excessKmh?: number;
  evidenceKinds?: readonly string[];
}

function makeSampleViolation(input: SampleViolationInput): CitizenViolation {
  const junction = JUNCTIONS.find(item => item.id === input.junctionId);
  const penalty = resolveCatalogPenalty(input.code, input.vehicleClass, input.excessKmh);
  const evidenceKinds = input.evidenceKinds ?? ['before', 'after', 'plate_crop'];
  return {
    id: input.id,
    violation_code: input.code,
    violation_label: VIOLATION_LABELS[input.code] ?? input.code,
    status: input.status,
    plate: input.plate,
    vehicle_class: input.vehicleClass,
    occurred_at: input.occurredAt,
    node_label: junction?.shortName ?? junction?.name ?? input.junctionId,
    camera_id: input.cameraId,
    penalty,
    evidence: makeEvidence(input.plate, input.cameraId, input.occurredAt, evidenceKinds),
    can_pay: isPayableStatus(input.status) && payableAmount(penalty) > 0,
    can_complain: isPayableStatus(input.status),
  };
}

function scenarioPlate(plate: string, boundAt: string): LinkedPlate {
  const match = SCENARIO_PLATES.find(item => item.plate === plate);
  return { plate, vehicle_class: match?.vehicle_class ?? 'car', bound_at: boundAt };
}

function makeSamplePayment(id: string, violation: CitizenViolation, createdAt: string): CitizenPayment {
  return {
    id,
    violation_id: violation.id,
    amount_vnd: payableAmount(violation.penalty),
    status: 'recorded',
    created_at: createdAt,
    method: 'vietqr',
    ref: `NOP PHAT ${violation.id}`,
  };
}

function buildInitialSampleStore(): Record<string, SampleProfileState> {
  const p1Violations: CitizenViolation[] = [
    makeSampleViolation({
      id: 'VI-S01-01',
      code: 'RED-LIGHT',
      status: 'notified',
      plate: '51K-888.88',
      vehicleClass: 'car',
      occurredAt: '2026-12-18T01:15:00Z',
      junctionId: 'HX-01',
      cameraId: 'CAM-HX-001',
    }),
    makeSampleViolation({
      id: 'VI-S01-02',
      code: 'SPEED',
      status: 'needs_review',
      plate: '51K-888.88',
      vehicleClass: 'car',
      occurredAt: '2026-12-19T06:30:00Z',
      junctionId: 'HX-02',
      cameraId: 'CAM-HX-005',
      excessKmh: 12,
      evidenceKinds: ['after', 'plate_crop'],
    }),
    makeSampleViolation({
      id: 'VI-S01-03',
      code: 'PARK',
      status: 'paid',
      plate: '51K-888.88',
      vehicleClass: 'car',
      occurredAt: '2026-12-10T03:20:00Z',
      junctionId: 'HX-03',
      cameraId: 'CAM-HX-007',
      evidenceKinds: ['before', 'after'],
    }),
    makeSampleViolation({
      id: 'VI-S01-04',
      code: 'WRONG-TURN',
      status: 'confirmed',
      plate: '51K-888.88',
      vehicleClass: 'car',
      occurredAt: '2026-12-15T09:45:00Z',
      junctionId: 'HX-06',
      cameraId: 'CAM-HX-002',
      evidenceKinds: ['after', 'plate_crop'],
    }),
    makeSampleViolation({
      id: 'VI-S01-05',
      code: 'PHONE',
      status: 'dismissed',
      plate: '51K-888.88',
      vehicleClass: 'car',
      occurredAt: '2026-12-08T11:00:00Z',
      junctionId: 'HX-05',
      cameraId: 'CAM-HX-010',
      evidenceKinds: ['after'],
    }),
  ];
  const p1Paid = p1Violations.find(item => item.id === 'VI-S01-03')!;
  const p1Dismissed = p1Violations.find(item => item.id === 'VI-S01-05')!;
  const p1Notified = p1Violations.find(item => item.id === 'VI-S01-01')!;
  const p1: SampleProfileState = {
    profile: {
      id: 'profile-01',
      full_name: 'Nguyễn Văn An',
      sample_id_number: '079088001234',
      date_of_birth: '1988-03-12',
      address: 'Quận Bình Thạnh, TP. Hồ Chí Minh',
      issued_at: '2024-05-20',
      issued_place: 'TP. Hồ Chí Minh',
      plates: [scenarioPlate('51K-888.88', '2026-11-02T02:10:00Z')],
      max_plates: 5,
    },
    violations: p1Violations,
    payments: [makeSamplePayment('PM-S01-01', p1Paid, '2026-12-12T04:00:00Z')],
    complaints: [
      {
        id: 'CB-S01-01',
        violation_id: p1Dismissed.id,
        kind: 'wrong_plate',
        reason: 'Biển số bị ghi nhận nhầm.',
        message: null,
        status: 'resolved',
        resolution: 'Đã gỡ vi phạm do bằng chứng không khớp.',
        created_at: '2026-12-09T02:00:00Z',
        resolved_at: '2026-12-10T05:00:00Z',
      },
    ],
    notifications: [
      {
        id: 'NT-S01-01',
        violation_id: p1Notified.id,
        kind: 'violation.notified',
        title: 'Thông báo vi phạm giao thông',
        body: `Biển số ${p1Notified.plate} bị ghi nhận vi phạm "${VIOLATION_LABELS[p1Notified.violation_code as ViolationCode]}" tại ${p1Notified.node_label}. Mở hồ sơ để xem bằng chứng, nộp phạt hoặc khiếu nại.`,
        read_at: null,
        created_at: '2026-12-18T01:20:00Z',
      },
      {
        id: 'NT-S01-02',
        violation_id: p1Paid.id,
        kind: 'payment.recorded',
        title: 'Đã ghi nhận nộp phạt',
        body: `Khoản nộp phạt cho vi phạm ${p1Paid.id} đã được ghi nhận.`,
        read_at: '2026-12-12T04:05:00Z',
        created_at: '2026-12-12T04:00:00Z',
      },
    ],
  };

  const p2Violations: CitizenViolation[] = [
    makeSampleViolation({
      id: 'VI-S02-01',
      code: 'NO-HELMET',
      status: 'notified',
      plate: '59-X9 999.99',
      vehicleClass: 'motorbike',
      occurredAt: '2026-12-17T12:10:00Z',
      junctionId: 'HX-04',
      cameraId: 'CAM-HX-009',
    }),
    makeSampleViolation({
      id: 'VI-S02-02',
      code: 'WRONG-TURN',
      status: 'notified',
      plate: '59-X9 999.99',
      vehicleClass: 'motorbike',
      occurredAt: '2026-12-18T05:30:00Z',
      junctionId: 'HX-05',
      cameraId: 'CAM-HX-010',
    }),
    makeSampleViolation({
      id: 'VI-S02-03',
      code: 'RED-LIGHT',
      status: 'paid',
      plate: '59-X9 999.99',
      vehicleClass: 'motorbike',
      occurredAt: '2026-12-03T14:00:00Z',
      junctionId: 'HX-06',
      cameraId: 'CAM-HX-002',
      evidenceKinds: ['before', 'after'],
    }),
    makeSampleViolation({
      id: 'VI-S02-04',
      code: 'PARK',
      status: 'paid',
      plate: '51K-111.11',
      vehicleClass: 'car',
      occurredAt: '2026-12-04T10:20:00Z',
      junctionId: 'HX-01',
      cameraId: 'CAM-HX-001',
      evidenceKinds: ['before', 'after'],
    }),
    makeSampleViolation({
      id: 'VI-S02-05',
      code: 'WRONG-TURN',
      status: 'confirmed',
      plate: '51K-111.11',
      vehicleClass: 'car',
      occurredAt: '2026-12-14T08:00:00Z',
      junctionId: 'HX-02',
      cameraId: 'CAM-HX-005',
      evidenceKinds: ['after', 'plate_crop'],
    }),
    makeSampleViolation({
      id: 'VI-S02-06',
      code: 'PHONE',
      status: 'disputed',
      plate: '59-X9 999.99',
      vehicleClass: 'motorbike',
      occurredAt: '2026-12-11T09:15:00Z',
      junctionId: 'HX-03',
      cameraId: 'CAM-HX-007',
      evidenceKinds: ['after', 'plate_crop'],
    }),
  ];
  const p2Paid1 = p2Violations.find(item => item.id === 'VI-S02-03')!;
  const p2Paid2 = p2Violations.find(item => item.id === 'VI-S02-04')!;
  const p2Notified = p2Violations.find(item => item.id === 'VI-S02-01')!;
  const p2: SampleProfileState = {
    profile: {
      id: 'profile-02',
      full_name: 'Trần Thị Bình',
      sample_id_number: '079090002345',
      date_of_birth: '1990-07-25',
      address: 'Quận 1, TP. Hồ Chí Minh',
      issued_at: '2023-09-14',
      issued_place: 'TP. Hồ Chí Minh',
      plates: [
        scenarioPlate('59-X9 999.99', '2026-11-05T03:00:00Z'),
        scenarioPlate('51K-111.11', '2026-11-06T03:00:00Z'),
      ],
      max_plates: 5,
    },
    violations: p2Violations,
    payments: [
      makeSamplePayment('PM-S02-01', p2Paid1, '2026-12-05T01:00:00Z'),
      makeSamplePayment('PM-S02-02', p2Paid2, '2026-12-06T02:00:00Z'),
    ],
    complaints: [
      {
        id: 'CB-S02-01',
        violation_id: 'VI-S02-06',
        kind: 'wrong_plate',
        reason: 'Xe không thuộc sở hữu của tôi trong thời điểm ghi nhận.',
        message: 'Đề nghị cán bộ đối chiếu lại ảnh bằng chứng.',
        status: 'open',
        resolution: null,
        created_at: '2026-12-12T01:30:00Z',
        resolved_at: null,
      },
    ],
    notifications: [
      {
        id: 'NT-S02-01',
        violation_id: p2Notified.id,
        kind: 'violation.notified',
        title: 'Thông báo vi phạm giao thông',
        body: `Biển số ${p2Notified.plate} có vi phạm mới tại ${p2Notified.node_label}. Mở hồ sơ để xem bằng chứng, nộp phạt hoặc khiếu nại.`,
        read_at: null,
        created_at: '2026-12-17T12:15:00Z',
      },
      {
        id: 'NT-S02-02',
        violation_id: 'VI-S02-02',
        kind: 'violation.notified',
        title: 'Thông báo vi phạm giao thông',
        body: `Biển số 59-X9 999.99 có vi phạm mới tại Hàng Xanh × Xô Viết Nghệ Tĩnh.`,
        read_at: null,
        created_at: '2026-12-18T05:35:00Z',
      },
    ],
  };

  const p3Violations: CitizenViolation[] = [
    makeSampleViolation({
      id: 'VI-S03-01',
      code: 'PHONE',
      status: 'notified',
      plate: '51G-333.33',
      vehicleClass: 'car',
      occurredAt: '2026-12-19T02:00:00Z',
      junctionId: 'HX-01',
      cameraId: 'CAM-HX-003',
    }),
    makeSampleViolation({
      id: 'VI-S03-02',
      code: 'SPEED',
      status: 'confirmed',
      plate: '51G-333.33',
      vehicleClass: 'car',
      occurredAt: '2026-12-16T04:20:00Z',
      junctionId: 'HX-06',
      cameraId: 'CAM-HX-004',
      excessKmh: 40,
      evidenceKinds: ['after', 'plate_crop'],
    }),
    makeSampleViolation({
      id: 'VI-S03-03',
      code: 'STOP-LINE',
      status: 'needs_review',
      plate: '51G-333.33',
      vehicleClass: 'car',
      occurredAt: '2026-12-19T07:40:00Z',
      junctionId: 'HX-04',
      cameraId: 'CAM-HX-009',
      evidenceKinds: ['after'],
    }),
    makeSampleViolation({
      id: 'VI-S03-04',
      code: 'WRONG-WAY',
      status: 'dismissed',
      plate: '51G-333.33',
      vehicleClass: 'car',
      occurredAt: '2026-12-09T06:00:00Z',
      junctionId: 'HX-02',
      cameraId: 'CAM-HX-006',
      evidenceKinds: ['after'],
    }),
  ];
  const p3Notified = p3Violations.find(item => item.id === 'VI-S03-01')!;
  const p3: SampleProfileState = {
    profile: {
      id: 'profile-03',
      full_name: 'Lê Minh Châu',
      sample_id_number: '079095003456',
      date_of_birth: '1995-11-02',
      address: 'Quận 11, TP. Hồ Chí Minh',
      issued_at: '2024-01-08',
      issued_place: 'TP. Hồ Chí Minh',
      plates: [scenarioPlate('51G-333.33', '2026-11-10T07:00:00Z')],
      max_plates: 5,
    },
    violations: p3Violations,
    payments: [],
    complaints: [],
    notifications: [
      {
        id: 'NT-S03-01',
        violation_id: p3Notified.id,
        kind: 'violation.notified',
        title: 'Thông báo vi phạm giao thông',
        body: `Biển số ${p3Notified.plate} có vi phạm mới tại ${p3Notified.node_label}. Mở hồ sơ để xem bằng chứng, nộp phạt hoặc khiếu nại.`,
        read_at: null,
        created_at: '2026-12-19T02:05:00Z',
      },
    ],
  };

  return { [p1.profile.id]: p1, [p2.profile.id]: p2, [p3.profile.id]: p3 };
}

let sampleStore: Record<string, SampleProfileState> | null = null;

function getSampleStore(): Record<string, SampleProfileState> {
  if (!sampleStore) sampleStore = buildInitialSampleStore();
  return sampleStore;
}

export function resetSampleCitizenStore(): void {
  sampleStore = null;
}

function requireSampleState(profileId: string): SampleProfileState {
  const state = getSampleStore()[profileId];
  if (!state) throw new CitizenDataError('NOT_FOUND', 'Không tìm thấy hồ sơ');
  return state;
}

function sampleShortId(profileId: string): string {
  const match = /(\d+)$/.exec(profileId);
  return match ? `S${match[1].padStart(2, '0')}` : profileId.toUpperCase();
}

function nextId(prefix: string, existing: readonly { id: string }[]): string {
  let n = existing.length + 1;
  const used = new Set(existing.map(item => item.id));
  let candidate = `${prefix}-${String(n).padStart(2, '0')}`;
  while (used.has(candidate)) {
    n += 1;
    candidate = `${prefix}-${String(n).padStart(2, '0')}`;
  }
  return candidate;
}

function dashboardFor(state: SampleProfileState): CitizenDashboardData {
  const violations = [...state.violations].sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
  const payments = [...state.payments].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const notifications = [...state.notifications].sort((a, b) => b.created_at.localeCompare(a.created_at));
  return {
    profile: cloneData(state.profile),
    violations: cloneData(violations),
    payments: cloneData(payments),
    complaints: cloneData(state.complaints),
    notifications: cloneData(notifications),
    counters: computeCounters(violations, payments),
  };
}

const localPaymentQr = createLocalPaymentQR();

function buildPaymentQr(amount: number, ref: string): Promise<PaymentQRResult> {
  const account: PaymentAccount = {
    bankBin: TREASURY_ACCOUNT.bankBin,
    accountNumber: TREASURY_ACCOUNT.accountNumber,
    bankName: TREASURY_ACCOUNT.bankName,
    holderName: TREASURY_ACCOUNT.accountHolder,
  };
  return localPaymentQr.create({ amount, ref, account });
}

function validateComplaintInput(input: CreateComplaintInput): { reason: string; message: string | null } {
  const kind = String(input.kind ?? '');
  if (!['priority_vehicle', 'wrong_plate', 'other'].includes(kind)) {
    throw new CitizenDataError('VALIDATION', 'Loại khiếu nại không hợp lệ');
  }
  const reason = String(input.reason ?? '').trim();
  if (!reason) throw new CitizenDataError('COMPLAINT_REASON', 'Vui lòng nhập lý do khiếu nại.');
  if (reason.length > 200) throw new CitizenDataError('VALIDATION', 'Lý do tối đa 200 ký tự');
  const message = String(input.message ?? '').trim();
  if (message.length > 1000) throw new CitizenDataError('VALIDATION', 'Mô tả tối đa 1000 ký tự');
  return { reason, message: message || null };
}

export function createSampleCitizenAdapter(): CitizenDataPort {
  return {
    async listProfiles(): Promise<CitizenProfileSummary[]> {
      const store = getSampleStore();
      return Object.values(store).map((state, index) => ({
        id: state.profile.id,
        full_name: state.profile.full_name,
        sample_id_number: state.profile.sample_id_number ?? null,
        index: index + 1,
      }));
    },

    async loadDashboard(profileId: string): Promise<CitizenDashboardData> {
      return dashboardFor(requireSampleState(profileId));
    },

    async bindPlate(profileId: string, input: BindPlateInput): Promise<CitizenDashboardData> {
      const state = requireSampleState(profileId);
      const plate = String(input.plate ?? '').trim().toUpperCase();
      const code = String(input.registration_code ?? '').trim();
      if (!PLATE_RE.test(plate)) throw new CitizenDataError('PLATE_FORMAT', 'Biển số chưa đúng định dạng');
      const scenario = SCENARIO_PLATES.find(item => item.plate === plate);
      if (!scenario || scenario.vehicle_class !== input.vehicle_class || code !== SAMPLE_REGISTRATION_CODES[plate]) {
        throw new CitizenDataError('PLATE_CODE', 'Mã đăng ký mẫu không khớp biển số và loại xe');
      }
      const allOwned = Object.values(getSampleStore()).some(item => item.profile.plates.some(p => p.plate === plate));
      if (allOwned) throw new CitizenDataError('PLATE_ALREADY_BOUND', 'Biển này đã được gắn vào tài khoản');
      if (state.profile.plates.length >= state.profile.max_plates) {
        throw new CitizenDataError('PLATE_LIMIT', 'Tài khoản đã gắn tối đa số biển cho phép');
      }
      state.profile.plates.push({
        plate,
        vehicle_class: input.vehicle_class,
        bound_at: new Date().toISOString(),
      });
      return dashboardFor(state);
    },

    async unbindPlate(profileId: string, plate: string): Promise<CitizenDashboardData> {
      const state = requireSampleState(profileId);
      const index = state.profile.plates.findIndex(item => item.plate === plate);
      if (index === -1) throw new CitizenDataError('PLATE_NOT_BOUND', 'Biển này chưa được gắn vào tài khoản');
      state.profile.plates.splice(index, 1);
      return dashboardFor(state);
    },

    async payViolation(profileId: string, violationId: string): Promise<{ data: CitizenDashboardData; payment: CitizenPayment }> {
      const state = requireSampleState(profileId);
      const violation = state.violations.find(item => item.id === violationId);
      if (!violation) throw new CitizenDataError('NOT_FOUND', 'Không tìm thấy vi phạm');
      if (violation.status !== 'notified') throw new CitizenDataError('NOT_PAYABLE', 'Chỉ nộp được khi vi phạm đã được thông báo');
      const amount = payableAmount(violation.penalty);
      if (amount <= 0) throw new CitizenDataError('PENALTY_UNAVAILABLE', 'Mức phạt chưa được xác minh');
      const short = sampleShortId(profileId);
      let id = `PM-${short}-${String(state.payments.length + 1).padStart(2, '0')}`;
      const used = new Set(state.payments.map(item => item.id));
      let n = state.payments.length + 1;
      while (used.has(id)) {
        n += 1;
        id = `PM-${short}-${String(n).padStart(2, '0')}`;
      }
      const payment: CitizenPayment = {
        id,
        violation_id: violation.id,
        amount_vnd: amount,
        status: 'recorded',
        created_at: new Date().toISOString(),
        method: 'vietqr',
        ref: `NOP PHAT ${violation.id}`,
      };
      state.payments.push(payment);
      violation.status = 'paid';
      violation.can_pay = false;
      violation.can_complain = false;
      return { data: dashboardFor(state), payment: cloneData(payment) };
    },

    async createComplaint(profileId: string, input: CreateComplaintInput): Promise<{ data: CitizenDashboardData; complaint: CitizenComplaint }> {
      const state = requireSampleState(profileId);
      const violation = state.violations.find(item => item.id === input.violation_id);
      if (!violation) throw new CitizenDataError('NOT_FOUND', 'Không tìm thấy vi phạm');
      if (violation.status !== 'notified' || !violation.can_complain) {
        throw new CitizenDataError('NOT_COMPLAINABLE', 'Chỉ có thể gửi khiếu nại khi vi phạm đã được thông báo');
      }
      const { reason, message } = validateComplaintInput(input);
      const short = sampleShortId(profileId);
      let id = `CB-${short}-${String(state.complaints.length + 1).padStart(2, '0')}`;
      const used = new Set(state.complaints.map(item => item.id));
      let n = state.complaints.length + 1;
      while (used.has(id)) {
        n += 1;
        id = `CB-${short}-${String(n).padStart(2, '0')}`;
      }
      const complaint: CitizenComplaint = {
        id,
        violation_id: violation.id,
        kind: input.kind,
        reason,
        message,
        status: 'open',
        resolution: null,
        created_at: new Date().toISOString(),
        resolved_at: null,
      };
      state.complaints.push(complaint);
      violation.status = 'disputed';
      violation.can_pay = false;
      violation.can_complain = false;
      return { data: dashboardFor(state), complaint: cloneData(complaint) };
    },

    async markNotificationsRead(profileId: string, ids: string[]): Promise<CitizenDashboardData> {
      const state = requireSampleState(profileId);
      const wanted = new Set(ids);
      const now = new Date().toISOString();
      for (const notification of state.notifications) {
        if (!notification.read_at && wanted.has(notification.id)) notification.read_at = now;
      }
      return dashboardFor(state);
    },

    async createPaymentQr(profileId: string, violationId: string): Promise<CitizenPaymentQr> {
      const state = requireSampleState(profileId);
      const violation = state.violations.find(item => item.id === violationId);
      if (!violation) throw new CitizenDataError('NOT_FOUND', 'Không tìm thấy vi phạm');
      if (violation.status !== 'notified') throw new CitizenDataError('NOT_PAYABLE', 'Chỉ nộp được khi vi phạm đã được thông báo');
      const amount = payableAmount(violation.penalty);
      if (amount <= 0) throw new CitizenDataError('PENALTY_UNAVAILABLE', 'Mức phạt chưa được xác minh');
      return buildPaymentQr(amount, `NP ${violation.id}`);
    },
  };
}

// ---------- Adapter API cũ (qua lib/api.ts) ----------

interface ApiPublicItem {
  id: string;
  violation_code: string;
  violation_label?: string;
  status: string;
  occurred_at: string;
  node_label?: string | null;
  camera_id?: string | null;
  penalty?: Partial<CitizenPenalty> | null;
  evidence?: { kind: string; url: string }[];
}

function normalizePenalty(raw: unknown): CitizenPenalty {
  const p = (raw ?? {}) as Partial<CitizenPenalty>;
  return {
    vnd_min: typeof p.vnd_min === 'number' ? p.vnd_min : null,
    vnd_max: typeof p.vnd_max === 'number' ? p.vnd_max : null,
    license_deduction_points: typeof p.license_deduction_points === 'number' ? p.license_deduction_points : null,
    source: typeof p.source === 'string' ? p.source : '',
    verified: p.verified === true,
  };
}

function resolveEvidenceUrl(url: string): string {
  if (!url) return '';
  if (/^(?:[a-z][a-z0-9+.-]*:)/i.test(url)) return url;
  return mediaUrl(url);
}

function mapComplaint(row: CitizenComplaintDetail): CitizenComplaint {
  return {
    id: row.id,
    violation_id: row.violation_id,
    kind: row.kind,
    reason: row.reason,
    message: row.message,
    status: row.status,
    resolution: row.resolution,
    created_at: row.created_at,
    resolved_at: row.resolved_at,
  };
}

export function createApiCitizenAdapter(token: string | null, onUnauthorized?: () => void): CitizenDataPort {
  const api = makeApi(token, onUnauthorized);
  const recordedPayments = new Map<string, CitizenPayment>();
  let lastData: CitizenDashboardData | null = null;

  async function loadAccountDashboard(): Promise<CitizenDashboardData> {
    const account = await api.get<CitizenAccount>('/citizen/account');
    const [violationPage, notificationPage] = await Promise.all([
      api.get<Page<CitizenViolationItem>>('/citizen/violations?page_size=100'),
      api.get<NotificationPage>('/citizen/notifications?page_size=50'),
    ]);
    const results = await Promise.all((violationPage.items ?? []).map(async item => {
      let detail: CitizenViolationDetail | null = null;
      try {
        detail = await api.get<CitizenViolationDetail>(`/citizen/violations/${encodeURIComponent(item.id)}`);
      } catch {
        detail = null;
      }
      const status = detail?.status ?? item.status;
      const penalty = normalizePenalty(detail?.penalty ?? item.penalty);
      const complaints = await Promise.all((detail?.complaints ?? []).map(async summary => {
        try {
          const full = await api.get<CitizenComplaintDetail>(`/citizen/complaints/${encodeURIComponent(summary.id)}`);
          return mapComplaint(full);
        } catch {
          return {
            id: summary.id,
            violation_id: item.id,
            kind: summary.kind,
            reason: '',
            message: null,
            status: summary.status,
            resolution: null,
            created_at: summary.created_at,
            resolved_at: summary.resolved_at,
          };
        }
      }));
      const violation: CitizenViolation = {
        id: item.id,
        violation_code: item.violation_code,
        violation_label: item.violation_label || VIOLATION_LABELS[item.violation_code as ViolationCode] || item.violation_code,
        status,
        plate: item.plate,
        vehicle_class: '',
        occurred_at: item.occurred_at,
        node_label: item.node_label ?? '',
        camera_id: detail?.camera_id ?? null,
        penalty,
        evidence: (detail?.evidence ?? []).map(e => ({ kind: e.kind, url: resolveEvidenceUrl(e.url) })),
        can_pay: status === 'notified' && detail?.can_pay === true && payableAmount(penalty) > 0,
        can_complain: status === 'notified' && detail?.can_complain === true,
      };
      return { violation, complaints };
    }));

    const violations: CitizenViolation[] = [];
    const complaints: CitizenComplaint[] = [];
    for (const result of results) {
      violations.push(result.violation);
      complaints.push(...result.complaints);
    }
    violations.sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
    const payments: CitizenPayment[] = violations
      .filter(item => item.status === 'paid')
      .map(item => recordedPayments.get(item.id) ?? {
        id: `PM-${item.id}`,
        violation_id: item.id,
        amount_vnd: payableAmount(item.penalty),
        status: 'recorded',
        created_at: '',
        method: 'vietqr',
        ref: `NOP PHAT ${item.id}`,
      });
    const profile: CitizenProfile = {
      id: 'self',
      full_name: account.full_name || account.display_name || account.username,
      display_name: account.display_name,
      username: account.username,
      phone: account.phone,
      email: account.email,
      plates: (account.plates ?? []).map(p => ({ plate: p.plate, vehicle_class: p.vehicle_class, bound_at: p.bound_at })),
      max_plates: account.max_plates,
    };
    const notifications: CitizenNotification[] = (notificationPage.items ?? []).map(item => ({
      id: item.id,
      violation_id: item.violation_id,
      kind: item.kind,
      title: item.title,
      body: item.body,
      read_at: item.read_at,
      created_at: item.created_at,
    }));
    const data: CitizenDashboardData = {
      profile,
      violations,
      payments,
      complaints,
      notifications,
      counters: computeCounters(violations, payments),
    };
    lastData = data;
    return cloneData(data);
  }

  return {
    async listProfiles(): Promise<CitizenProfileSummary[]> {
      return [{ id: 'self', full_name: '', sample_id_number: null }];
    },

    async loadDashboard(): Promise<CitizenDashboardData> {
      return loadAccountDashboard();
    },

    async bindPlate(_profileId: string, input: BindPlateInput): Promise<CitizenDashboardData> {
      const plate = String(input.plate ?? '').trim().toUpperCase();
      const code = String(input.registration_code ?? '').trim();
      if (!PLATE_RE.test(plate)) throw new CitizenDataError('PLATE_FORMAT', 'Biển số chưa đúng định dạng');
      if (!/^\d{8}$/.test(code)) throw new CitizenDataError('PLATE_CODE', 'Mã đăng ký xe gồm 8 chữ số');
      await api.post('/citizen/account/plates', {
        plate,
        vehicle_class: input.vehicle_class,
        registration_code: code,
      });
      return loadAccountDashboard();
    },

    async unbindPlate(_profileId: string, plate: string): Promise<CitizenDashboardData> {
      await api.del(`/citizen/account/plates/${encodeURIComponent(plate)}`);
      return loadAccountDashboard();
    },

    async payViolation(_profileId: string, violationId: string): Promise<{ data: CitizenDashboardData; payment: CitizenPayment }> {
      const data = lastData ?? await loadAccountDashboard();
      const violation = data.violations.find(item => item.id === violationId);
      if (!violation) throw new CitizenDataError('NOT_FOUND', 'Không tìm thấy vi phạm');
      if (violation.status !== 'notified') throw new CitizenDataError('NOT_PAYABLE', 'Chỉ nộp được khi vi phạm đã được thông báo');
      const amount = payableAmount(violation.penalty);
      if (amount <= 0) throw new CitizenDataError('PENALTY_UNAVAILABLE', 'Mức phạt chưa được xác minh');
      // TODO(M1-FUNCTIONS): đổi sang POST /api/payments qua TrafficTransport/Vercel Function khi có.
      await api.post(`/citizen/violations/${encodeURIComponent(violationId)}/pay`, { confirm: true });
      const payment: CitizenPayment = {
        id: `PM-${violationId}`,
        violation_id: violationId,
        amount_vnd: amount,
        status: 'recorded',
        created_at: new Date().toISOString(),
        method: 'vietqr',
        ref: `NOP PHAT ${violationId}`,
      };
      recordedPayments.set(violationId, payment);
      const next = await loadAccountDashboard();
      const persisted = next.payments.find(item => item.violation_id === violationId) ?? payment;
      return { data: next, payment: persisted };
    },

    async createComplaint(_profileId: string, input: CreateComplaintInput): Promise<{ data: CitizenDashboardData; complaint: CitizenComplaint }> {
      const { reason, message } = validateComplaintInput(input);
      const res = await api.post<{ id: string }>('/citizen/complaints', {
        violation_id: input.violation_id,
        kind: input.kind,
        reason,
        ...(message ? { message } : {}),
      });
      const next = await loadAccountDashboard();
      const complaint = next.complaints.find(item => item.id === res.id) ?? {
        id: res.id,
        violation_id: input.violation_id,
        kind: input.kind,
        reason,
        message,
        status: 'open',
        resolution: null,
        created_at: new Date().toISOString(),
        resolved_at: null,
      };
      return { data: next, complaint };
    },

    async markNotificationsRead(_profileId: string, ids: string[]): Promise<CitizenDashboardData> {
      if (ids.length > 0) await api.post('/citizen/notifications/read', { ids });
      return loadAccountDashboard();
    },

    async createPaymentQr(_profileId: string, violationId: string): Promise<CitizenPaymentQr> {
      const data = lastData ?? await loadAccountDashboard();
      const violation = data.violations.find(item => item.id === violationId);
      if (!violation) throw new CitizenDataError('NOT_FOUND', 'Không tìm thấy vi phạm');
      if (violation.status !== 'notified') throw new CitizenDataError('NOT_PAYABLE', 'Chỉ nộp được khi vi phạm đã được thông báo');
      const amount = payableAmount(violation.penalty);
      if (amount <= 0) throw new CitizenDataError('PENALTY_UNAVAILABLE', 'Mức phạt chưa được xác minh');
      return buildPaymentQr(amount, `NP ${violation.id}`);
    },
  };
}

// ---------- Xác thực và tra cứu công khai ----------

export async function loginCitizen(username: string, password: string): Promise<{ access_token: string; role: string }> {
  return apiLogin(username, password);
}

export async function registerCitizen(input: {
  username: string;
  password: string;
  full_name: string;
  email: string;
  phone?: string;
}): Promise<void> {
  await makeApi(null).post('/citizen/account/register', {
    username: input.username,
    password: input.password,
    full_name: input.full_name,
    email: input.email,
    ...(input.phone ? { phone: input.phone } : {}),
  });
}

export type PublicLookupItem = {
  id: string;
  violation_code: string;
  violation_label: string;
  status: string;
  occurred_at: string;
  node_label: string;
  camera_id: string | null;
  penalty: CitizenPenalty;
  evidence: CitizenEvidence[];
};

export async function lookupPublicViolations(input: string): Promise<{ items: PublicLookupItem[]; total: number }> {
  const normalized = normalizeLookupPlate(input);
  if (!normalized) throw new CitizenDataError('PLATE_FORMAT', 'Biển số chưa đúng định dạng');
  const qs = new URLSearchParams({ plate: normalized.plate, vehicle_class: normalized.vehicleClass });
  const res = await makeApi(null).get<{ items: ApiPublicItem[]; total: number }>(`/public/lookup?${qs.toString()}`);
  const items = (res.items ?? []).map(item => ({
    id: item.id,
    violation_code: item.violation_code,
    violation_label: item.violation_label || VIOLATION_LABELS[item.violation_code as ViolationCode] || item.violation_code,
    status: item.status,
    occurred_at: item.occurred_at,
    node_label: item.node_label ?? '',
    camera_id: item.camera_id ?? null,
    penalty: normalizePenalty(item.penalty),
    evidence: (item.evidence ?? []).map(e => ({ kind: e.kind, url: resolveEvidenceUrl(e.url) })),
  }));
  return { items, total: res.total ?? items.length };
}

export async function loadPublicAlerts(): Promise<PublicAlertsView> {
  return makeApi(null).get<PublicAlertsView>('/public/alerts');
}
