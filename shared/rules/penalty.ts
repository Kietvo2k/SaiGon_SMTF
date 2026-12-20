// Luật nghiệp vụ dùng chung — tính mức phạt và điểm GPLX từ shared/catalog.
// Không có bản Python song song (M1-RULES, PLAN-2026-12 §2, §4.1).
// Cú pháp TypeScript chỉ dùng dạng erasable để Node 24 chạy thẳng qua type stripping.
import {
  PENALTY_RULES,
  PENALTY_UNVERIFIED,
  PENALTY_VEHICLE_CLASS_GROUPS,
  VIOLATION_LIFECYCLE,
} from '../gen/catalog.ts';

export interface PenaltyPolicyResult {
  vnd_min: number | null;
  vnd_max: number | null;
  license_deduction_points: number | null;
  source: string;
  verified: boolean;
}

export interface PenaltyTierResult extends PenaltyPolicyResult {
  min_excess_kmh: number | null;
  exclusive: boolean;
}

interface PenaltyTieredRule extends PenaltyPolicyResult {
  tiers: PenaltyTierResult[];
}

type CatalogPenaltyRule = PenaltyPolicyResult | PenaltyTieredRule;

export interface SpeedSignalLike {
  speed_kmh?: unknown;
  speed_limit_kmh?: unknown;
}

export interface ViolationLike {
  violation_code?: string;
  code?: string;
  vehicle_class?: string;
  vehicleClass?: string;
  status?: string;
  excess_kmh?: number;
  signal?: SpeedSignalLike | null;
  penalty?: Partial<PenaltyPolicyResult> | null;
  points_deducted?: number;
  points?: number;
}

const RULES = PENALTY_RULES as unknown as Record<string, Record<string, CatalogPenaltyRule>>;
const UNVERIFIED: PenaltyPolicyResult = PENALTY_UNVERIFIED;
const VEHICLE_CLASSES = new Set<string>([
  ...PENALTY_VEHICLE_CLASS_GROUPS.car,
  ...PENALTY_VEHICLE_CLASS_GROUPS.motorbike,
]);

function clonePolicy(rule: PenaltyPolicyResult): PenaltyPolicyResult {
  return {
    vnd_min: rule.vnd_min,
    vnd_max: rule.vnd_max,
    license_deduction_points: rule.license_deduction_points,
    source: rule.source,
    verified: rule.verified,
  };
}

function unverified(): PenaltyPolicyResult {
  return clonePolicy(UNVERIFIED);
}

function hasTiers(rule: CatalogPenaltyRule | null | undefined): rule is PenaltyTieredRule {
  return !!rule && typeof rule === 'object' && Array.isArray((rule as PenaltyTieredRule).tiers);
}

function selectTier(rule: CatalogPenaltyRule | null | undefined, excessKmh: number | null | undefined): PenaltyPolicyResult | null {
  if (!rule) return null;
  if (!hasTiers(rule)) return rule;
  if (typeof excessKmh !== 'number' || !Number.isFinite(excessKmh)) return null;
  for (const tier of rule.tiers) {
    if (tier.min_excess_kmh === null) return tier;
    if (tier.exclusive ? excessKmh > tier.min_excess_kmh : excessKmh >= tier.min_excess_kmh) return tier;
  }
  return null;
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

// Bản cho 3D (tương đương penaltyOf32 cũ): nhận excessKmh trực tiếp, giữ đúng kết quả cũ.
export function penaltyOf(code: string, vehicleClass: string, excessKmh = 0): PenaltyPolicyResult {
  const group = vehicleClass === 'motorbike' ? 'motorbike' : 'car';
  const byClass = RULES[code];
  const chosen = selectTier(byClass ? byClass[group] : null, excessKmh) || UNVERIFIED;
  return clonePolicy(chosen);
}

// Một đường tính SPEED: luôn kiểm lớp xe và ngưỡng vượt > 5 km/h trước khi chọn mốc từ catalog.
function speedPenalty(vehicleClass: string, excessKmh: number): PenaltyPolicyResult {
  if (typeof vehicleClass !== 'string' || !VEHICLE_CLASSES.has(vehicleClass)) return unverified();
  if (!finiteNumber(excessKmh) || excessKmh <= 5) return unverified();
  const group = vehicleClass === 'motorbike' ? 'motorbike' : 'car';
  const byClass = RULES['SPEED'];
  const chosen = selectTier(byClass ? byClass[group] : null, excessKmh) || UNVERIFIED;
  return clonePolicy(chosen);
}

// Bản cho Function/backend (tương đương penalties.penalty_for): kiểm lớp xe và tín hiệu tốc độ.
export function penaltyFor(code: string, vehicleClass: string, signal: SpeedSignalLike = {}): PenaltyPolicyResult {
  if (typeof vehicleClass !== 'string' || !VEHICLE_CLASSES.has(vehicleClass)) return unverified();
  if (code === 'SPEED') {
    const src = signal && typeof signal === 'object' ? signal : {};
    const speed = src.speed_kmh;
    const limit = src.speed_limit_kmh;
    if (!finiteNumber(speed) || !finiteNumber(limit) || speed < 0 || limit <= 0) return unverified();
    // Perception của dự án chỉ ghi SPEED khi vượt giới hạn hơn 5 km/h.
    return speedPenalty(vehicleClass, speed - limit);
  }
  const group = vehicleClass === 'motorbike' ? 'motorbike' : 'car';
  const chosen = RULES[code]?.[group] ?? null;
  return chosen ? clonePolicy(chosen) : unverified();
}

// Whitelist trường policy công khai; chưa xác minh thì ẩn tiền và điểm trừ.
export function publicPenalty(penalty: Partial<PenaltyPolicyResult> | null | undefined): PenaltyPolicyResult {
  const verified = penalty?.verified === true;
  return {
    vnd_min: verified ? penalty?.vnd_min ?? null : null,
    vnd_max: verified ? penalty?.vnd_max ?? null : null,
    license_deduction_points: verified ? penalty?.license_deduction_points ?? null : null,
    source: typeof penalty?.source === 'string' ? penalty.source : '',
    verified,
  };
}

export function penaltyOfViolation(violation: ViolationLike | null | undefined): PenaltyPolicyResult | null {
  if (!violation || typeof violation !== 'object') return null;
  const code = typeof violation.violation_code === 'string' ? violation.violation_code
    : typeof violation.code === 'string' ? violation.code : '';
  if (code) {
    const vehicleClass = typeof violation.vehicle_class === 'string' ? violation.vehicle_class
      : typeof violation.vehicleClass === 'string' ? violation.vehicleClass : 'car';
    const signal = violation.signal && typeof violation.signal === 'object' ? violation.signal : {};
    // Mọi ca có mã đều đi qua cùng một đường kiểm lớp xe/ngưỡng tốc độ; excess_kmh chỉ thay tín hiệu SPEED,
    // và mọi trường penalty/fine do client gửi trong bản ghi đều bị bỏ qua.
    if (code === 'SPEED' && finiteNumber(violation.excess_kmh)) return speedPenalty(vehicleClass, violation.excess_kmh);
    return penaltyFor(code, vehicleClass, signal);
  }
  if (violation.penalty && typeof violation.penalty === 'object') {
    const stored = violation.penalty;
    return {
      vnd_min: finiteNumber(stored.vnd_min) ? stored.vnd_min : null,
      vnd_max: finiteNumber(stored.vnd_max) ? stored.vnd_max : null,
      license_deduction_points: finiteNumber(stored.license_deduction_points) ? stored.license_deduction_points : null,
      source: typeof stored.source === 'string' ? stored.source : UNVERIFIED.source,
      verified: stored.verified === true,
    };
  }
  return null;
}

export function deductionPointsFor(code: string, vehicleClass: string, excessKmh = 0): number {
  const penalty = penaltyOf(code, vehicleClass, excessKmh);
  return finiteNumber(penalty.license_deduction_points) ? Math.max(0, penalty.license_deduction_points) : 0;
}

export function pointsOfViolation(violation: ViolationLike | null | undefined): number {
  if (!violation || typeof violation !== 'object') return 0;
  const penalty = penaltyOfViolation(violation);
  if (penalty) return finiteNumber(penalty.license_deduction_points) ? Math.max(0, penalty.license_deduction_points) : 0;
  if (finiteNumber(violation.points)) return Math.max(0, violation.points);
  if (violation.penalty && finiteNumber(violation.penalty.license_deduction_points)) {
    return Math.max(0, violation.penalty.license_deduction_points);
  }
  return 0;
}

export const LICENSE_POINTS_MAX: number = VIOLATION_LIFECYCLE.licensePointsMax;

const LIFECYCLE_STATES = new Map(VIOLATION_LIFECYCLE.states.map(state => [state.id, state]));

// Tổng điểm GPLX đã bị trừ của các vi phạm đang ở trạng thái có trừ điểm theo vòng đời.
export function licensePointsUsed(violations: readonly ViolationLike[]): number {
  let used = 0;
  for (const violation of violations || []) {
    const state = LIFECYCLE_STATES.get(String(violation?.status ?? ''));
    if (!state || !state.pointsDeducted) continue;
    let points: number;
    if (finiteNumber(violation.points_deducted)) points = Math.max(0, violation.points_deducted);
    else if (finiteNumber(violation.points)) points = Math.max(0, violation.points);
    else points = pointsOfViolation(violation);
    used += Math.max(0, points);
  }
  return used;
}

// Điểm GPLX còn lại /12 theo Luật 2024; không bao giờ âm.
export function licensePointsRemaining(violations: readonly ViolationLike[], maxPoints: number = LICENSE_POINTS_MAX): number {
  const limit = finiteNumber(maxPoints) && maxPoints >= 0 ? maxPoints : LICENSE_POINTS_MAX;
  return Math.max(0, limit - licensePointsUsed(violations));
}
