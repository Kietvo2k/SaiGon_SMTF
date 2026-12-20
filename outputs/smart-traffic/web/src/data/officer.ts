// Adapter dữ liệu cán bộ và quản trị: vi phạm, khiếu nại, thống kê, điều khiển, VMS, nhật ký,
// đăng ký cán bộ -> chờ duyệt -> quản trị duyệt/từ chối.
// Mọi component chỉ nói chuyện với OfficerDataPort / AdminPort để sau này thay bằng
// TrafficTransport (luồng sự kiện, không polling) + Vercel Function mà không sửa giao diện.
// Giai đoạn này: adapter API gọi API cũ qua lib/api.ts; ngoài ra có kho mẫu cục bộ cho trình diễn và test.
// Không chép hằng số dùng chung: mã vi phạm, nhãn, mức phạt, điểm GPLX, vai trò, VMS đọc từ shared/catalog.

import {
  JUNCTIONS,
  PENALTY_RULES,
  PENALTY_VEHICLE_CLASS_GROUPS,
  ROLES,
  ROLE_LABELS,
  SCENARIO_PLATES,
  VIOLATION_CODES,
  VMS_IDS,
  VMS_TEXT_MAX,
  type PenaltyPolicy,
  type PenaltyRule,
  type PenaltyTier,
  type VehicleClassGroup,
  type ViolationCode,
} from '../../../../../shared/gen/catalog';
import {
  OVERRIDE_MAX_S,
  OVERRIDE_MIN_S,
  type ScenarioChoice,
} from '../lib/controls';
import {
  errorMessage as apiErrorMessage,
  login as apiLogin,
  makeApi,
  type Api,
} from '../lib/api';
import { connectSmartWs, type WsMessage } from '../lib/ws';
import type {
  AuditRow,
  ControlsState,
  Kpi,
  Me,
  OfficerComplaint,
  OfficerViolation,
  Page,
  Penalty,
  SignalNodeState,
  SignalOverride,
  Stats,
  VmsItem,
} from '../lib/types';

export type ViolationAction = 'confirm' | 'dismiss' | 'notify' | 'needs-review';
export type ComplaintResolution = 'confirm' | 'dismiss';
export type OfficerDecision = 'approve' | 'reject';
export type SignalMode = 'fixed' | 'smart';
export type OfficerTabKey = 'violations' | 'complaints' | 'stats' | 'controls' | 'audit';
export type RegisterScenario = ScenarioChoice;
export type { ScenarioChoice } from '../lib/controls';

export interface ViolationQuery {
  status?: string;
  page?: number;
  pageSize?: number;
}

export interface ComplaintQuery {
  status?: string;
  page?: number;
  pageSize?: number;
}

export interface StatsRange {
  from?: string;
  to?: string;
}

export interface AuditQuery {
  limit?: number;
  targetId?: string;
}

export interface SignalOverrideInput {
  node_id: string;
  group: 0 | 1 | null;
  duration_s: number;
  reason?: string;
}

export interface VmsSaveInput {
  text: string;
  mode: 'auto' | 'manual';
}

export interface OfficerAccount {
  uid: string;
  username: string;
  displayName: string;
  role: string;
  status: 'active' | 'pending' | 'rejected';
  sampleIdNumber?: string | null;
  email?: string | null;
}

export interface OfficerApplication {
  uid: string;
  username: string;
  displayName: string;
  email: string | null;
  sampleIdNumber: string;
  status: 'pending' | 'approved' | 'rejected';
  role: string;
  createdAt: string;
  decidedAt: string | null;
}

export interface RegisterOfficerInput {
  username: string;
  password: string;
  displayName: string;
  email?: string;
  sampleIdNumber: string;
}

export type OfficerEvent =
  | { type: 'violation.updated'; id?: string }
  | { type: 'complaint.updated'; id?: string }
  | { type: 'controls.updated' }
  | { type: 'vms.updated' }
  | { type: 'audit.updated' }
  | { type: 'kpi.updated'; kpi?: Kpi }
  | { type: 'officers.updated' }
  | { type: 'account.updated' }
  | { type: 'reconnected' };

export type OfficerEventListener = (event: OfficerEvent) => void;

export interface OfficerDataPort {
  readonly kind: 'api' | 'local' | 'sample';
  getMe(): Promise<OfficerAccount>;
  getKpi(): Promise<Kpi>;
  listViolations(query: ViolationQuery): Promise<Page<OfficerViolation>>;
  transitionViolation(
    id: string,
    action: ViolationAction,
    options: { fromStatus: string; note?: string }
  ): Promise<{ status: string }>;
  listComplaints(query: ComplaintQuery): Promise<Page<OfficerComplaint>>;
  resolveComplaint(id: string, resolution: ComplaintResolution, note: string): Promise<void>;
  getStats(range: StatsRange): Promise<Stats>;
  getControlsState(): Promise<ControlsState>;
  setSignalMode(mode: SignalMode): Promise<void>;
  overrideSignal(input: SignalOverrideInput): Promise<void>;
  runScenario(choice: ScenarioChoice, params?: { kind?: string }): Promise<void>;
  getVms(): Promise<VmsItem[]>;
  saveVms(vmsId: string, input: VmsSaveInput): Promise<void>;
  listAudit(query: AuditQuery): Promise<Page<AuditRow>>;
  listOfficerApplications(): Promise<OfficerApplication[]>;
  decideOfficerApplication(uid: string, decision: OfficerDecision): Promise<OfficerApplication>;
  subscribe(listener: OfficerEventListener): () => void;
}

export interface AdminPort {
  listOfficerApplications(): Promise<OfficerApplication[]>;
  decideOfficerApplication(uid: string, decision: OfficerDecision): Promise<OfficerApplication>;
}

export class OfficerDataError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'OfficerDataError';
    this.code = code;
  }
}

// ---------- Vòng đời vi phạm (PLAN-2026-12 §4.1) ----------

export const VIOLATION_TRANSITIONS: Readonly<Record<string, readonly ViolationAction[]>> = {
  new: ['needs-review', 'confirm', 'dismiss'],
  needs_review: ['confirm', 'dismiss'],
  confirmed: ['notify', 'dismiss'],
  notified: [],
  disputed: [],
  paid: [],
  dismissed: [],
  appealed: [],
  upheld: [],
  cancelled: []
};

const ACTION_TARGET: Readonly<Record<ViolationAction, string>> = {
  confirm: 'confirmed',
  dismiss: 'dismissed',
  notify: 'notified',
  'needs-review': 'needs_review'
};

const ACTION_NOTE: Readonly<Record<ViolationAction, string>> = {
  confirm: 'xác nhận',
  dismiss: 'gỡ',
  notify: 'gửi thông báo cho chủ xe',
  'needs-review': 'cần xác minh'
};

export function allowedViolationActions(status: string): readonly ViolationAction[] {
  return VIOLATION_TRANSITIONS[status] ?? [];
}

export function actionAllowed(action: ViolationAction, status: string): boolean {
  return allowedViolationActions(status).includes(action);
}

export function targetStatusForAction(action: ViolationAction): string {
  return ACTION_TARGET[action];
}

export function defaultActionNote(action: ViolationAction): string {
  return ACTION_NOTE[action];
}

export function officerTabsForRole(role: string | null | undefined): OfficerTabKey[] {
  if (role === 'officer') return ['violations', 'complaints', 'stats', 'controls'];
  if (role === 'commander') return ['violations', 'complaints', 'stats', 'controls', 'audit'];
  if (role === 'admin') return ['violations', 'complaints', 'stats', 'controls', 'audit'];
  return [];
}

export function canControlSignals(role: string | null | undefined): boolean {
  return role === 'commander' || role === 'admin';
}

export const OFFICER_ROLE_IDS = ROLES.map(item => item.id);
export const OFFICER_ROLE_LABELS = ROLE_LABELS;
export const OFFICER_VMS_TEXT_MAX = VMS_TEXT_MAX;

// ---------- Mức phạt lấy từ catalog ----------

function penaltyGroupFor(vehicleClass: string): VehicleClassGroup {
  return (PENALTY_VEHICLE_CLASS_GROUPS.motorbike as readonly string[]).includes(vehicleClass) ? 'motorbike' : 'car';
}

function toPenalty(policy: PenaltyPolicy | PenaltyTier): Penalty {
  return {
    vnd_min: policy.vnd_min,
    vnd_max: policy.vnd_max,
    verified: policy.verified,
    source: policy.source,
    license_deduction_points: policy.license_deduction_points
  };
}

export function resolveOfficerPenalty(code: string, vehicleClass: string): Penalty {
  const perClass = PENALTY_RULES[code as ViolationCode];
  if (!perClass) return { vnd_min: null, vnd_max: null, verified: false, source: '', license_deduction_points: null };
  const rule = perClass[penaltyGroupFor(vehicleClass)];
  if (!rule) return { vnd_min: null, vnd_max: null, verified: false, source: '', license_deduction_points: null };
  if ('tiers' in rule) {
    const tier = rule.tiers.find(item => item.min_excess_kmh == null) ?? rule.tiers[rule.tiers.length - 1];
    return toPenalty(tier);
  }
  return toPenalty(rule);
}

// ---------- Thống kê tính từ cùng danh sách vi phạm ----------

function vietnamDateKey(iso: string): string | null {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  const shifted = new Date(ms + 7 * 3600 * 1000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function vietnamHour(iso: string): number | null {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  return new Date(ms + 7 * 3600 * 1000).getUTCHours();
}

const STATUS_ORDER = ['new', 'needs_review', 'confirmed', 'notified', 'appealed', 'upheld', 'disputed', 'paid', 'dismissed', 'cancelled'];

export function computeOfficerStats(
  violations: readonly OfficerViolation[],
  range: StatsRange = {}
): Stats {
  const from = range.from || null;
  const to = range.to || null;
  const filtered = violations.filter(item => {
    const key = vietnamDateKey(item.occurred_at);
    if (!key) return !from && !to;
    if (from && key < from) return false;
    if (to && key > to) return false;
    return true;
  });

  const byStatusMap = new Map<string, number>();
  const byCodeMap = new Map<string, number>();
  const byNodeMap = new Map<string, number>();
  const byHour = Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0 }));

  for (const item of filtered) {
    byStatusMap.set(item.status, (byStatusMap.get(item.status) ?? 0) + 1);
    byCodeMap.set(item.violation_code, (byCodeMap.get(item.violation_code) ?? 0) + 1);
    byNodeMap.set(item.node_id, (byNodeMap.get(item.node_id) ?? 0) + 1);
    const hour = vietnamHour(item.occurred_at);
    if (hour !== null) byHour[hour].count += 1;
  }

  const statusIndex = (status: string) => {
    const i = STATUS_ORDER.indexOf(status);
    return i === -1 ? STATUS_ORDER.length : i;
  };

  return {
    from,
    to,
    total: filtered.length,
    by_node: [...byNodeMap.entries()]
      .map(([node_id, count]) => ({
        node_id,
        node_label: JUNCTIONS.find(j => j.id === node_id)?.shortName ?? null,
        count
      }))
      .sort((a, b) => b.count - a.count || a.node_id.localeCompare(b.node_id)),
    by_code: [...byCodeMap.entries()]
      .map(([violation_code, count]) => ({ violation_code, count }))
      .sort((a, b) => b.count - a.count || a.violation_code.localeCompare(b.violation_code)),
    by_status: [...byStatusMap.entries()]
      .map(([status, count]) => ({ status, count }))
      .sort((a, b) => statusIndex(a.status) - statusIndex(b.status)),
    by_hour: byHour
  };
}

export function normalizeVmsText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export function validateOverrideDuration(seconds: number): void {
  if (!Number.isInteger(seconds) || seconds < OVERRIDE_MIN_S || seconds > OVERRIDE_MAX_S) {
    throw new OfficerDataError('INVALID_DURATION', `Thời gian ghi đè từ ${OVERRIDE_MIN_S} đến ${OVERRIDE_MAX_S} giây.`);
  }
}

export function validateVmsInput(input: VmsSaveInput): { text: string; mode: 'auto' | 'manual' } {
  const mode = input.mode;
  if (mode !== 'auto' && mode !== 'manual') throw new OfficerDataError('VALIDATION', 'Chế độ VMS không hợp lệ.');
  const text = normalizeVmsText(input.text);
  if (mode === 'manual') {
    if (text === '') throw new OfficerDataError('VMS_TEXT_REQUIRED', 'Chọn Thủ công thì cần nhập nội dung.');
    if (text.length > VMS_TEXT_MAX) {
      throw new OfficerDataError('VMS_TEXT_TOO_LONG', `Nội dung tối đa ${VMS_TEXT_MAX} ký tự.`);
    }
  }
  return { text, mode };
}

// ---------- Sổ đăng ký cán bộ cục bộ (chờ duyệt -> duyệt/từ chối) ----------
// TODO(M1-FUNCTIONS): thay sổ cục bộ bằng Firebase Auth + Vercel Function
// (GET /api/officers?status=pending, POST /api/officers/:uid/approve).

export const OFFICER_REGISTRY_KEY = 'smtf.officer.registry.v1';
const USERNAME_RE = /^[A-Za-z0-9_.-]{3,32}$/;
const EMAIL_RE = /^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,20}$/;
const SAMPLE_ID_RE = /^\d{9,12}$/;

export const SAMPLE_OFFICER_ID_HINTS: readonly string[] = [
  '079088001234',
  '079090002345',
  '079095003456'
];

let registryCache: OfficerApplication[] | null = null;
const registryListeners = new Set<() => void>();

function registryStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function seedRegistry(): OfficerApplication[] {
  return [
    {
      uid: 'officer-pending-001',
      username: 'tran.duc.pending',
      displayName: 'Trần Minh Đức',
      email: 'tran.duc@example.test',
      sampleIdNumber: SAMPLE_OFFICER_ID_HINTS[0],
      status: 'pending',
      role: 'citizen',
      createdAt: '2026-12-19T08:00:00Z',
      decidedAt: null
    }
  ];
}

function persistRegistry(): void {
  const storage = registryStorage();
  if (!storage || !registryCache) return;
  try {
    storage.setItem(OFFICER_REGISTRY_KEY, JSON.stringify(registryCache));
  } catch {
    /* bộ nhớ bị chặn: giữ trong bộ nhớ của phiên */
  }
}

function loadRegistry(): OfficerApplication[] {
  if (registryCache) return registryCache;
  const storage = registryStorage();
  if (storage) {
    try {
      const raw = storage.getItem(OFFICER_REGISTRY_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as OfficerApplication[];
        if (Array.isArray(parsed)) {
          registryCache = parsed;
          return registryCache;
        }
      }
    } catch {
      /* dữ liệu hỏng: tạo lại sổ mẫu */
    }
  }
  registryCache = seedRegistry();
  persistRegistry();
  return registryCache;
}

function notifyRegistry(): void {
  for (const listener of registryListeners) {
    try {
      listener();
    } catch {
      /* bỏ qua lỗi listener */
    }
  }
}

export function subscribeOfficerRegistry(listener: () => void): () => void {
  registryListeners.add(listener);
  return () => registryListeners.delete(listener);
}

export function resetOfficerRegistry(): void {
  registryCache = null;
  const storage = registryStorage();
  if (storage) {
    try {
      storage.removeItem(OFFICER_REGISTRY_KEY);
    } catch {
      /* bỏ qua */
    }
  }
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function validateRegistration(input: RegisterOfficerInput): {
  username: string;
  displayName: string;
  email: string | null;
  sampleIdNumber: string;
} {
  const username = String(input.username ?? '').trim();
  if (!USERNAME_RE.test(username)) {
    throw new OfficerDataError('USERNAME_FORMAT', 'Tên đăng nhập 3–32 ký tự: chữ, số, dấu _ . -');
  }
  const password = String(input.password ?? '');
  if (password.length < 8 || new TextEncoder().encode(password).length > 72) {
    throw new OfficerDataError('PASSWORD_WEAK', 'Mật khẩu tối thiểu 8 ký tự, tối đa 72 byte.');
  }
  const displayName = String(input.displayName ?? '').trim();
  if (displayName.length < 2) throw new OfficerDataError('FULLNAME_REQUIRED', 'Vui lòng nhập họ và tên.');
  const emailRaw = String(input.email ?? '').trim();
  if (emailRaw && !EMAIL_RE.test(emailRaw)) throw new OfficerDataError('EMAIL_FORMAT', 'Email không hợp lệ.');
  const sampleIdNumber = String(input.sampleIdNumber ?? '').trim();
  if (!SAMPLE_ID_RE.test(sampleIdNumber)) {
    throw new OfficerDataError('SAMPLE_ID_FORMAT', 'Số định danh mẫu phải gồm 9–12 chữ số.');
  }
  return { username, displayName, email: emailRaw || null, sampleIdNumber };
}

export function registerOfficerApplication(input: RegisterOfficerInput): OfficerApplication {
  const clean = validateRegistration(input);
  const registry = loadRegistry();
  if (registry.some(item => item.username.toLowerCase() === clean.username.toLowerCase())) {
    throw new OfficerDataError('DUPLICATE_USERNAME', 'Tên đăng nhập đã có hồ sơ đăng ký.');
  }
  let n = registry.length + 1;
  const used = new Set(registry.map(item => item.uid));
  let uid = `officer-pending-${String(n).padStart(3, '0')}`;
  while (used.has(uid)) {
    n += 1;
    uid = `officer-pending-${String(n).padStart(3, '0')}`;
  }
  const application: OfficerApplication = {
    uid,
    username: clean.username,
    displayName: clean.displayName,
    email: clean.email,
    sampleIdNumber: clean.sampleIdNumber,
    status: 'pending',
    role: 'citizen',
    createdAt: new Date().toISOString(),
    decidedAt: null
  };
  registry.push(application);
  persistRegistry();
  notifyRegistry();
  return clone(application);
}

export function listOfficerApplicationsLocal(): OfficerApplication[] {
  const registry = loadRegistry();
  const order = (status: OfficerApplication['status']) => (status === 'pending' ? 0 : status === 'approved' ? 1 : 2);
  return clone(registry.slice().sort((a, b) => order(a.status) - order(b.status) || b.createdAt.localeCompare(a.createdAt)));
}

export function decideOfficerApplicationLocal(uid: string, decision: OfficerDecision): OfficerApplication {
  if (decision !== 'approve' && decision !== 'reject') {
    throw new OfficerDataError('VALIDATION', 'Quyết định duyệt không hợp lệ.');
  }
  const registry = loadRegistry();
  const application = registry.find(item => item.uid === uid);
  if (!application) throw new OfficerDataError('NOT_FOUND', 'Không tìm thấy hồ sơ đăng ký.');
  if (application.status !== 'pending') {
    throw new OfficerDataError('ALREADY_DECIDED', 'Hồ sơ đăng ký đã được duyệt hoặc từ chối.');
  }
  application.status = decision === 'approve' ? 'approved' : 'rejected';
  application.role = decision === 'approve' ? 'officer' : 'citizen';
  application.decidedAt = new Date().toISOString();
  persistRegistry();
  notifyRegistry();
  return clone(application);
}

function registryAccount(uid: string): OfficerAccount {
  const registry = loadRegistry();
  const application = registry.find(item => item.uid === uid);
  if (!application) throw new OfficerDataError('NOT_FOUND', 'Không tìm thấy hồ sơ đăng ký.');
  return {
    uid: application.uid,
    username: application.username,
    displayName: application.displayName,
    role: application.role,
    status: application.status === 'approved' ? 'active' : application.status === 'pending' ? 'pending' : 'rejected',
    sampleIdNumber: application.sampleIdNumber,
    email: application.email
  };
}

// ---------- Kho mẫu cục bộ (trình diễn, test, không gọi mạng) ----------

interface SampleComplaint {
  id: string;
  violation_id: string;
  kind: string;
  reason: string;
  message: string | null;
  status: string;
  resolution: string | null;
  created_at: string;
  resolved_at: string | null;
  priority_flag: boolean;
  priority_reason: string | null;
}

interface SampleOfficerStore {
  violations: OfficerViolation[];
  complaints: SampleComplaint[];
  audit: AuditRow[];
  auditSeq: number;
  mode: SignalMode;
  signals: SignalNodeState[];
  overrides: SignalOverride[];
  scenario: { scenario_id: string; key: string; params: Record<string, unknown>; started_at: string } | null;
  vms: VmsItem[];
  kpi: Kpi;
}

const SAMPLE_ACTOR = { username: 'commander.sample', displayName: 'Phạm Quốc Bảo', role: 'commander' };

let sampleStore: SampleOfficerStore | null = null;
const sampleListeners = new Set<OfficerEventListener>();

function emitSample(event: OfficerEvent): void {
  for (const listener of sampleListeners) {
    try {
      listener(event);
    } catch {
      /* bỏ qua lỗi listener */
    }
  }
}

function junctionLabel(id: string): string {
  const junction = JUNCTIONS.find(item => item.id === id);
  return junction?.shortName ?? junction?.name ?? id;
}

interface SampleViolationSpec {
  id: string;
  code: ViolationCode;
  status: string;
  plate: string;
  vehicleClass: string;
  occurredAt: string;
  junctionId: string;
  priority?: boolean;
  auto?: boolean;
}

function makeSampleViolation(spec: SampleViolationSpec): OfficerViolation {
  const junction = JUNCTIONS.find(item => item.id === spec.junctionId);
  const camera = junction?.cameraIds[0] ?? '';
  return {
    id: spec.id,
    violation_code: spec.code,
    status: spec.status,
    plate: spec.plate,
    vehicle_class: spec.vehicleClass,
    occurred_at: spec.occurredAt,
    node_id: spec.junctionId,
    camera_id: camera,
    confidence: 0.93,
    penalty: resolveOfficerPenalty(spec.code, spec.vehicleClass),
    priority_flag: spec.priority === true,
    priority_reason: spec.priority ? 'priority_vehicle' : null,
    auto: spec.auto === true
  };
}

// Mã vi phạm, biển kịch bản và nút giao đều lấy từ catalog dùng chung, không chép hằng số tay.
function sampleViolation(
  id: string,
  codeIndex: number,
  status: string,
  plateIndex: number,
  occurredAt: string,
  junctionIndex: number,
  extra: { priority?: boolean; auto?: boolean } = {}
): OfficerViolation {
  const plate = SCENARIO_PLATES[plateIndex % SCENARIO_PLATES.length];
  const junction = JUNCTIONS[junctionIndex % JUNCTIONS.length];
  return makeSampleViolation({
    id,
    code: VIOLATION_CODES[codeIndex % VIOLATION_CODES.length],
    status,
    plate: plate.plate,
    vehicleClass: plate.vehicle_class,
    occurredAt,
    junctionId: junction.id,
    ...extra
  });
}

function buildSampleStore(): SampleOfficerStore {
  const violations: OfficerViolation[] = [
    sampleViolation('VP-20261219-000001', 0, 'needs_review', 0, '2026-12-19T06:30:00Z', 0),
    sampleViolation('VP-20261219-000002', 10, 'needs_review', 4, '2026-12-19T07:40:00Z', 3, { priority: true }),
    sampleViolation('VP-20261218-000003', 8, 'confirmed', 2, '2026-12-18T09:15:00Z', 0),
    sampleViolation('VP-20261218-000004', 4, 'confirmed', 1, '2026-12-18T03:20:00Z', 2),
    sampleViolation('VP-20261217-000005', 5, 'notified', 1, '2026-12-17T12:10:00Z', 4),
    sampleViolation('VP-20261216-000006', 6, 'paid', 1, '2026-12-16T14:00:00Z', 3),
    sampleViolation('VP-20261215-000007', 1, 'dismissed', 4, '2026-12-15T06:00:00Z', 1),
    sampleViolation('VP-20261219-000008', 2, 'needs_review', 0, '2026-12-19T02:05:00Z', 2),
    sampleViolation('VP-20261214-000009', 8, 'disputed', 4, '2026-12-14T10:45:00Z', 1, { auto: true })
  ];

  const complaints: SampleComplaint[] = [
    {
      id: 'CB-20261215-000001',
      violation_id: 'VP-20261214-000009',
      kind: 'wrong_plate',
      reason: 'Biển số bị ghi nhận nhầm.',
      message: 'Đề nghị cán bộ đối chiếu lại ảnh bằng chứng.',
      status: 'open',
      resolution: null,
      created_at: '2026-12-15T01:30:00Z',
      resolved_at: null,
      priority_flag: false,
      priority_reason: null
    },
    {
      id: 'CB-20261216-000002',
      violation_id: 'VP-20261215-000007',
      kind: 'other',
      reason: 'Xe được ưu tiên đi trước.',
      message: null,
      status: 'resolved',
      resolution: 'Đã đối chiếu hình ảnh, gỡ vi phạm.',
      created_at: '2026-12-16T02:00:00Z',
      resolved_at: '2026-12-16T05:00:00Z',
      priority_flag: false,
      priority_reason: null
    },
    {
      id: 'CB-20261217-000003',
      violation_id: 'VP-20261217-000005',
      kind: 'wrong_plate',
      reason: 'Không phải xe của tôi.',
      message: null,
      status: 'rejected',
      resolution: 'Đã đối chiếu hình ảnh, giữ vi phạm.',
      created_at: '2026-12-17T13:00:00Z',
      resolved_at: '2026-12-17T16:00:00Z',
      priority_flag: false,
      priority_reason: null
    }
  ];

  const audit: AuditRow[] = [
    {
      id: 3,
      actor: SAMPLE_ACTOR.username,
      role: SAMPLE_ACTOR.role,
      action: 'complaint.resolve',
      target_type: 'complaint',
      target_id: 'CB-20261217-000003',
      from_state: 'open',
      to_state: 'rejected',
      reason: 'Đã đối chiếu hình ảnh, giữ vi phạm.',
      payload: null,
      created_at: '2026-12-17T16:00:00Z'
    },
    {
      id: 2,
      actor: SAMPLE_ACTOR.username,
      role: SAMPLE_ACTOR.role,
      action: 'violation.notify',
      target_type: 'violation',
      target_id: 'VP-20261217-000005',
      from_state: 'confirmed',
      to_state: 'notified',
      reason: 'gửi thông báo cho chủ xe',
      payload: null,
      created_at: '2026-12-17T12:20:00Z'
    },
    {
      id: 1,
      actor: SAMPLE_ACTOR.username,
      role: SAMPLE_ACTOR.role,
      action: 'violation.confirm',
      target_type: 'violation',
      target_id: 'VP-20261218-000003',
      from_state: 'needs_review',
      to_state: 'confirmed',
      reason: 'xác nhận',
      payload: null,
      created_at: '2026-12-18T10:00:00Z'
    }
  ];

  const phases: { phase: string | null; group: number | null }[] = [
    { phase: 'green', group: 0 },
    { phase: 'green', group: 1 },
    { phase: 'yellow', group: 0 },
    { phase: 'red', group: null },
    { phase: 'green', group: 1 },
    { phase: 'red', group: null }
  ];

  const signals: SignalNodeState[] = JUNCTIONS.map((junction, index) => ({
    node_id: junction.id,
    label: junction.shortName || junction.name,
    cluster_id: junction.clusterId,
    phase: phases[index % phases.length].phase,
    group: phases[index % phases.length].group,
    t_sim: 120 + index * 15,
    mode: 'smart',
    override_by: null,
    reason: null
  }));

  const vms: VmsItem[] = VMS_IDS.map(vmsId => ({
    vms_id: vmsId,
    mode: 'auto',
    text: '',
    set_by: null,
    set_at: null,
    shown: null,
    shown_mode: null,
    reported_at: null
  }));

  return {
    violations,
    complaints,
    audit,
    auditSeq: 3,
    mode: 'smart',
    signals,
    overrides: [],
    scenario: null,
    vms,
    kpi: { wait_avg_s: 42, queue_max: 18, flow_per_min: 1240, mode: 'smart' }
  };
}

function getSampleStore(): SampleOfficerStore {
  if (!sampleStore) sampleStore = buildSampleStore();
  return sampleStore;
}

export function resetSampleOfficerStore(): void {
  sampleStore = null;
}

function appendAudit(
  store: SampleOfficerStore,
  row: Omit<AuditRow, 'id' | 'created_at' | 'actor' | 'role'>
): void {
  store.auditSeq += 1;
  store.audit.push({
    id: store.auditSeq,
    actor: SAMPLE_ACTOR.username,
    role: SAMPLE_ACTOR.role,
    created_at: new Date().toISOString(),
    ...row
  });
}

function complaintView(complaint: SampleComplaint, store: SampleOfficerStore): OfficerComplaint {
  const violation = store.violations.find(item => item.id === complaint.violation_id);
  return {
    id: complaint.id,
    violation_id: complaint.violation_id,
    kind: complaint.kind,
    reason: complaint.reason,
    message: complaint.message,
    status: complaint.status,
    resolution: complaint.resolution,
    created_at: complaint.created_at,
    resolved_at: complaint.resolved_at,
    plate: violation?.plate ?? '',
    violation_code: violation?.violation_code ?? '',
    violation_status: violation?.status ?? '',
    priority_flag: complaint.priority_flag,
    priority_reason: complaint.priority_reason
  };
}

function roleLabelVi(role: string | null | undefined): string {
  return (role && (ROLE_LABELS as Readonly<Record<string, string>>)[role]) || role || '';
}

export function createSampleOfficerAdapter(): OfficerDataPort {
  const port: OfficerDataPort = {
    kind: 'sample',

    async getMe(): Promise<OfficerAccount> {
      return {
        uid: 'sample-commander',
        username: SAMPLE_ACTOR.username,
        displayName: SAMPLE_ACTOR.displayName,
        role: SAMPLE_ACTOR.role,
        status: 'active'
      };
    },

    async getKpi(): Promise<Kpi> {
      return clone(getSampleStore().kpi);
    },

    async listViolations(query: ViolationQuery): Promise<Page<OfficerViolation>> {
      const store = getSampleStore();
      const pageSize = query.pageSize ?? 50;
      const page = Math.max(1, query.page ?? 1);
      const filtered = store.violations
        .filter(item => !query.status || query.status === 'all' || item.status === query.status)
        .slice()
        .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
      const start = (page - 1) * pageSize;
      return {
        items: clone(filtered.slice(start, start + pageSize)),
        total: filtered.length,
        page
      };
    },

    async transitionViolation(
      id: string,
      action: ViolationAction,
      options: { fromStatus: string; note?: string }
    ): Promise<{ status: string }> {
      if (!actionAllowed(action, options.fromStatus)) {
        throw new OfficerDataError(
          'INVALID_TRANSITION',
          `Không thể chuyển vi phạm từ ${options.fromStatus} bằng thao tác ${action}.`
        );
      }
      const store = getSampleStore();
      const violation = store.violations.find(item => item.id === id);
      if (!violation) throw new OfficerDataError('NOT_FOUND', 'Không tìm thấy vi phạm.');
      if (!actionAllowed(action, violation.status)) {
        throw new OfficerDataError(
          'INVALID_TRANSITION',
          `Không thể chuyển vi phạm từ ${violation.status} bằng thao tác ${action}.`
        );
      }
      const fromState = violation.status;
      const toState = targetStatusForAction(action);
      violation.status = toState;
      appendAudit(store, {
        action: `violation.${action}`,
        target_type: 'violation',
        target_id: violation.id,
        from_state: fromState,
        to_state: toState,
        reason: options.note?.trim() || defaultActionNote(action),
        payload: null
      });
      emitSample({ type: 'violation.updated', id });
      emitSample({ type: 'audit.updated' });
      return { status: toState };
    },

    async listComplaints(query: ComplaintQuery): Promise<Page<OfficerComplaint>> {
      const store = getSampleStore();
      const pageSize = query.pageSize ?? 20;
      const page = Math.max(1, query.page ?? 1);
      const filtered = store.complaints
        .filter(item => !query.status || query.status === 'all' || item.status === query.status)
        .map(item => complaintView(item, store))
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      const start = (page - 1) * pageSize;
      return {
        items: clone(filtered.slice(start, start + pageSize)),
        total: filtered.length,
        page
      };
    },

    async resolveComplaint(id: string, resolution: ComplaintResolution, note: string): Promise<void> {
      const cleanNote = String(note ?? '').trim();
      if (!cleanNote) throw new OfficerDataError('NOTE_REQUIRED', 'Vui lòng nhập lý do xử lý.');
      if (resolution !== 'confirm' && resolution !== 'dismiss') {
        throw new OfficerDataError('VALIDATION', 'Kết quả xử lý không hợp lệ.');
      }
      const store = getSampleStore();
      const complaint = store.complaints.find(item => item.id === id);
      if (!complaint) throw new OfficerDataError('NOT_FOUND', 'Không tìm thấy khiếu nại.');
      if (complaint.status !== 'open') {
        throw new OfficerDataError('COMPLAINT_CLOSED', 'Khiếu nại đã được xử lý.');
      }
      const violation = store.violations.find(item => item.id === complaint.violation_id);
      const fromComplaint = complaint.status;
      complaint.status = resolution === 'confirm' ? 'rejected' : 'resolved';
      complaint.resolution = cleanNote;
      complaint.resolved_at = new Date().toISOString();
      if (violation) {
        if (resolution === 'dismiss') {
          violation.status = 'dismissed';
        } else if (violation.status === 'disputed') {
          violation.status = 'notified';
        }
      }
      appendAudit(store, {
        action: 'complaint.resolve',
        target_type: 'complaint',
        target_id: complaint.id,
        from_state: fromComplaint,
        to_state: complaint.status,
        reason: cleanNote,
        payload: { resolution }
      });
      emitSample({ type: 'complaint.updated', id });
      emitSample({ type: 'violation.updated', id: complaint.violation_id });
      emitSample({ type: 'audit.updated' });
    },

    async getStats(range: StatsRange): Promise<Stats> {
      return clone(computeOfficerStats(getSampleStore().violations, range));
    },

    async getControlsState(): Promise<ControlsState> {
      const store = getSampleStore();
      return clone({
        mode: store.mode,
        overrides: store.overrides,
        scenario: store.scenario,
        signals: store.signals
      });
    },

    async setSignalMode(mode: SignalMode): Promise<void> {
      if (mode !== 'fixed' && mode !== 'smart') throw new OfficerDataError('VALIDATION', 'Chế độ đèn không hợp lệ.');
      const store = getSampleStore();
      store.mode = mode;
      store.kpi = { ...store.kpi, mode };
      for (const signal of store.signals) signal.mode = mode;
      emitSample({ type: 'controls.updated' });
      emitSample({ type: 'kpi.updated', kpi: store.kpi });
    },

    async overrideSignal(input: SignalOverrideInput): Promise<void> {
      if (input.group !== null) validateOverrideDuration(input.duration_s);
      const store = getSampleStore();
      const signal = store.signals.find(item => item.node_id === input.node_id);
      if (!signal) throw new OfficerDataError('NOT_FOUND', 'Không tìm thấy nút đèn.');
      if (input.group === null) {
        store.overrides = store.overrides.filter(item => item.node_id !== input.node_id);
        signal.override_by = null;
        signal.reason = null;
        appendAudit(store, {
          action: 'signal.override.cancel',
          target_type: 'junction',
          target_id: input.node_id,
          from_state: null,
          to_state: null,
          reason: input.reason?.trim() || 'hủy ghi đè',
          payload: null
        });
      } else {
        const reason = input.reason?.trim() || null;
        const until = new Date(Date.now() + input.duration_s * 1000).toISOString();
        const override: SignalOverride = {
          node_id: input.node_id,
          group: input.group,
          by: SAMPLE_ACTOR.username,
          reason,
          until_t_sim: null,
          until_at: until
        };
        store.overrides = [...store.overrides.filter(item => item.node_id !== input.node_id), override];
        signal.override_by = SAMPLE_ACTOR.username;
        signal.reason = reason;
        appendAudit(store, {
          action: 'signal.override',
          target_type: 'junction',
          target_id: input.node_id,
          from_state: null,
          to_state: null,
          reason: reason || `ưu tiên nhóm ${input.group} trong ${input.duration_s} giây`,
          payload: { group: input.group, duration_s: input.duration_s }
        });
      }
      emitSample({ type: 'controls.updated' });
      emitSample({ type: 'audit.updated' });
    },

    async runScenario(choice: ScenarioChoice, params?: { kind?: string }): Promise<void> {
      const store = getSampleStore();
      if (choice === 'none') {
        store.scenario = null;
      } else {
        store.scenario = {
          scenario_id: `SC-${choice}`,
          key: choice,
          params: choice === 'priority-run' ? { kind: params?.kind ?? 'ambulance' } : {},
          started_at: new Date().toISOString()
        };
      }
      appendAudit(store, {
        action: 'scenario.run',
        target_type: 'scenario',
        target_id: choice,
        from_state: null,
        to_state: null,
        reason: choice === 'none' ? 'dừng kịch bản' : choice,
        payload: params ?? null
      });
      emitSample({ type: 'controls.updated' });
      emitSample({ type: 'audit.updated' });
    },

    async getVms(): Promise<VmsItem[]> {
      return clone(getSampleStore().vms);
    },

    async saveVms(vmsId: string, input: VmsSaveInput): Promise<void> {
      const { text, mode } = validateVmsInput(input);
      const store = getSampleStore();
      const board = store.vms.find(item => item.vms_id === vmsId);
      if (!board) throw new OfficerDataError('NOT_FOUND', 'Không tìm thấy bảng VMS.');
      const now = new Date().toISOString();
      board.mode = mode;
      board.text = text;
      board.set_by = SAMPLE_ACTOR.username;
      board.set_at = now;
      board.shown = mode === 'manual' ? text : board.shown;
      board.shown_mode = mode;
      board.reported_at = now;
      appendAudit(store, {
        action: 'vms.update',
        target_type: 'vms',
        target_id: vmsId,
        from_state: null,
        to_state: mode,
        reason: mode === 'auto' ? 'trả quyền tự động' : text,
        payload: null
      });
      emitSample({ type: 'vms.updated' });
      emitSample({ type: 'audit.updated' });
    },

    async listAudit(query: AuditQuery): Promise<Page<AuditRow>> {
      const store = getSampleStore();
      const limit = query.limit ?? 100;
      const target = query.targetId?.trim() ?? '';
      const rows = store.audit
        .filter(row => !target || (row.target_id ?? '').includes(target))
        .slice()
        .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)
        .slice(0, limit);
      return { items: clone(rows), total: rows.length, page: 1 };
    },

    async listOfficerApplications(): Promise<OfficerApplication[]> {
      return listOfficerApplicationsLocal();
    },

    async decideOfficerApplication(uid: string, decision: OfficerDecision): Promise<OfficerApplication> {
      const result = decideOfficerApplicationLocal(uid, decision);
      emitSample({ type: 'officers.updated' });
      return result;
    },

    subscribe(listener: OfficerEventListener): () => void {
      sampleListeners.add(listener);
      return () => sampleListeners.delete(listener);
    }
  };
  return port;
}

// Hồ sơ đăng ký cục bộ: phiên local chỉ đọc vai trò từ sổ cục bộ; dữ liệu nghiệp vụ dùng bản mẫu
// cho tới khi tài khoản được duyệt và có backend/Firebase thật.
export function createLocalOfficerAdapter(uid: string): OfficerDataPort {
  const base = createSampleOfficerAdapter();
  const port: OfficerDataPort = {
    ...base,
    kind: 'local',

    async getMe(): Promise<OfficerAccount> {
      return registryAccount(uid);
    },

    subscribe(listener: OfficerEventListener): () => void {
      const offSample = base.subscribe(listener);
      const offRegistry = subscribeOfficerRegistry(() => listener({ type: 'account.updated' }));
      const onStorage = (event: StorageEvent) => {
        if (event.key === OFFICER_REGISTRY_KEY) listener({ type: 'account.updated' });
      };
      if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);
      return () => {
        offSample();
        offRegistry();
        if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
      };
    }
  };
  return port;
}

// ---------- Adapter API cũ (qua lib/api.ts) ----------

export async function loginOfficerWithApi(username: string, password: string): Promise<{ token: string; role: string }> {
  const body = await apiLogin(username, password);
  return { token: body.access_token, role: body.role };
}

function apiErrorText(error: unknown): string {
  return apiErrorMessage(error);
}

function mapWsEvent(msg: WsMessage): OfficerEvent | null {
  if (msg.event === 'violation.created' || msg.event === 'violation.updated') return { type: 'violation.updated' };
  if (msg.event === 'complaint.updated') return { type: 'complaint.updated' };
  if (msg.event === 'kpi.update') return { type: 'kpi.updated', kpi: (msg.data ?? {}) as Kpi };
  return null;
}

export function createApiOfficerAdapter(token: string | null, onUnauthorized?: () => void): OfficerDataPort {
  const api: Api = makeApi(token, onUnauthorized);

  // TODO(M1-TRANSPORT): thay WebSocket cũ bằng TrafficTransport (snapshot + sự kiện seq + resync).
  // Adapter cũ chưa có sự kiện cho điều khiển/VMS nên giao diện làm mới khi đổi tab hoặc khi tab hiện lại,
  // không còn các bộ đếm polling 5/15/30 giây.
  return {
    kind: 'api',

    async getMe(): Promise<OfficerAccount> {
      const me = await api.get<Me>('/auth/me');
      return {
        uid: String(me.id),
        username: me.username,
        displayName: me.display_name || me.username,
        role: me.role,
        status: 'active'
      };
    },

    async getKpi(): Promise<Kpi> {
      return api.get<Kpi>('/officer/kpi');
    },

    async listViolations(query: ViolationQuery): Promise<Page<OfficerViolation>> {
      const page = query.page ?? 1;
      const pageSize = query.pageSize ?? 50;
      const qs = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
      if (query.status && query.status !== 'all') qs.set('status', query.status);
      const result = await api.get<Page<OfficerViolation>>(`/officer/violations?${qs.toString()}`);
      return { items: result.items ?? [], total: result.total ?? 0, page: result.page ?? page };
    },

    async transitionViolation(
      id: string,
      action: ViolationAction,
      options: { fromStatus: string; note?: string }
    ): Promise<{ status: string }> {
      if (!actionAllowed(action, options.fromStatus)) {
        throw new OfficerDataError(
          'INVALID_TRANSITION',
          `Không thể chuyển vi phạm từ ${options.fromStatus} bằng thao tác ${action}.`
        );
      }
      // TODO(M1-FUNCTIONS): chuyển trạng thái nhạy cảm qua Vercel Function / TrafficTransport.
      const response = await api.post<{ status?: string }>(
        `/officer/violations/${encodeURIComponent(id)}/${action}`,
        { note: options.note ?? defaultActionNote(action) }
      );
      return { status: response?.status ?? targetStatusForAction(action) };
    },

    async listComplaints(query: ComplaintQuery): Promise<Page<OfficerComplaint>> {
      const page = query.page ?? 1;
      const pageSize = query.pageSize ?? 20;
      const qs = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
      if (query.status && query.status !== 'all') qs.set('status', query.status);
      const result = await api.get<Page<OfficerComplaint>>(`/officer/complaints?${qs.toString()}`);
      return { items: result.items ?? [], total: result.total ?? 0, page: result.page ?? page };
    },

    async resolveComplaint(id: string, resolution: ComplaintResolution, note: string): Promise<void> {
      const cleanNote = String(note ?? '').trim();
      if (!cleanNote) throw new OfficerDataError('NOTE_REQUIRED', 'Vui lòng nhập lý do xử lý.');
      if (resolution !== 'confirm' && resolution !== 'dismiss') {
        throw new OfficerDataError('VALIDATION', 'Kết quả xử lý không hợp lệ.');
      }
      await api.post(`/officer/complaints/${encodeURIComponent(id)}/resolve`, {
        action: resolution,
        note: cleanNote
      });
    },

    async getStats(range: StatsRange): Promise<Stats> {
      const qs = new URLSearchParams();
      if (range.from) qs.set('from', range.from);
      if (range.to) qs.set('to', range.to);
      return api.get<Stats>(`/officer/stats?${qs.toString()}`);
    },

    async getControlsState(): Promise<ControlsState> {
      return api.get<ControlsState>('/officer/controls/state');
    },

    async setSignalMode(mode: SignalMode): Promise<void> {
      if (mode !== 'fixed' && mode !== 'smart') throw new OfficerDataError('VALIDATION', 'Chế độ đèn không hợp lệ.');
      await api.post('/officer/controls/signal-mode', { mode });
    },

    async overrideSignal(input: SignalOverrideInput): Promise<void> {
      if (input.group !== null) validateOverrideDuration(input.duration_s);
      const body = {
        node_id: input.node_id,
        group: input.group,
        duration_s: input.group === null ? Math.min(OVERRIDE_MAX_S, Math.max(OVERRIDE_MIN_S, input.duration_s || OVERRIDE_MIN_S)) : input.duration_s,
        reason: (input.reason ?? '').trim()
      };
      await api.post('/officer/controls/signal-override', body);
    },

    async runScenario(choice: ScenarioChoice, params?: { kind?: string }): Promise<void> {
      await api.post('/officer/controls/scenario', {
        scenario: choice,
        params: choice === 'priority-run' ? { kind: params?.kind ?? 'ambulance' } : {}
      });
    },

    async getVms(): Promise<VmsItem[]> {
      const result = await api.get<{ items: VmsItem[] }>('/officer/vms');
      return result.items ?? [];
    },

    async saveVms(vmsId: string, input: VmsSaveInput): Promise<void> {
      const { text, mode } = validateVmsInput(input);
      await api.put(`/officer/vms/${encodeURIComponent(vmsId)}`, { text, mode });
    },

    async listAudit(query: AuditQuery): Promise<Page<AuditRow>> {
      const qs = new URLSearchParams({ limit: String(query.limit ?? 100) });
      if (query.targetId?.trim()) qs.set('target_id', query.targetId.trim());
      const result = await api.get<Page<AuditRow>>(`/officer/audit?${qs.toString()}`);
      return { items: result.items ?? [], total: result.total ?? 0, page: result.page ?? 1 };
    },

    async listOfficerApplications(): Promise<OfficerApplication[]> {
      // TODO(M1-FUNCTIONS): đổi sang GET /api/officers?status=pending.
      return listOfficerApplicationsLocal();
    },

    async decideOfficerApplication(uid: string, decision: OfficerDecision): Promise<OfficerApplication> {
      // TODO(M1-FUNCTIONS): đổi sang POST /api/officers/:uid/approve (và /reject) qua Vercel Function.
      return decideOfficerApplicationLocal(uid, decision);
    },

    subscribe(listener: OfficerEventListener): () => void {
      const stop = connectSmartWs(token ?? '', (msg: WsMessage) => {
        const event = mapWsEvent(msg);
        if (event) listener(event);
      });
      return stop;
    }
  };
}

export function createAdminPort(): AdminPort {
  // TODO(M1-FUNCTIONS): thay sổ cục bộ bằng GET /api/officers?status=pending và POST /api/officers/:uid/approve.
  return {
    async listOfficerApplications(): Promise<OfficerApplication[]> {
      return listOfficerApplicationsLocal();
    },
    async decideOfficerApplication(uid: string, decision: OfficerDecision): Promise<OfficerApplication> {
      return decideOfficerApplicationLocal(uid, decision);
    }
  };
}

export function officerErrorMessage(error: unknown): string {
  if (error instanceof OfficerDataError) return error.message;
  if (error instanceof Error) return apiErrorText(error);
  return 'Có lỗi xảy ra, vui lòng thử lại';
}

export function sampleOfficerRoleLabel(role: string | null | undefined): string {
  return roleLabelVi(role);
}
