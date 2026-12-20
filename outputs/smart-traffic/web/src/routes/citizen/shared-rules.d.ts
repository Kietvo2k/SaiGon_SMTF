// Khai báo hợp đồng kiểu cho web khi import bộ luật dùng chung @smtf/shared/rules.
// shared/rules là mã chạy thẳng bằng Node (type stripping), không bật strict; Vite vẫn nạp mã thật,
// còn tsc của web chỉ đọc khai báo này để không báo lỗi kiểu nội bộ của thư viện dùng chung.
export interface PenaltyPolicyResult {
  vnd_min: number | null;
  vnd_max: number | null;
  license_deduction_points: number | null;
  source: string;
  verified: boolean;
}

export interface ViolationLike {
  violation_code?: string;
  code?: string;
  vehicle_class?: string;
  vehicleClass?: string;
  status?: string;
  excess_kmh?: number;
  penalty?: Partial<PenaltyPolicyResult> | null;
  points_deducted?: number;
  points?: number;
}

export interface CounterViolation extends ViolationLike {
  status?: string;
  amount_vnd?: number | null;
  fine_vnd?: number | null;
  amount?: number | null;
  penalty?: Partial<PenaltyPolicyResult> | null;
}

export interface ViolationCounters {
  due: number;
  pendingReview: number;
  completed: number;
  totalAmount: number;
  dueAmount: number;
  paidAmount: number;
  licensePointsUsed: number;
  licensePointsRemaining: number;
  licensePointsMax: number;
  byStatus: Record<string, number>;
}

export function isDue(violation: CounterViolation | null | undefined): boolean;
export function isPendingReview(violation: CounterViolation | null | undefined): boolean;
export function isCompleted(violation: CounterViolation | null | undefined): boolean;
export function countDue(violations: readonly CounterViolation[]): number;
export function countPendingReview(violations: readonly CounterViolation[]): number;
export function countCompleted(violations: readonly CounterViolation[]): number;
export function fineAmountOf(violation: CounterViolation | null | undefined): number;
export function sumFineAmounts(violations: readonly CounterViolation[]): number;
export function sumDueAmount(violations: readonly CounterViolation[]): number;
export function sumPaidAmount(violations: readonly CounterViolation[]): number;
export function countByStatus(violations: readonly CounterViolation[]): Record<string, number>;
export function summarizeCounters(violations: readonly CounterViolation[]): ViolationCounters;

export function isPaymentAllowed(status: string): boolean;
export function isTerminalStatus(status: string): boolean;
export function pointsDeductedInStatus(status: string): boolean;
export function penaltyOf(code: string, vehicleClass: string, excessKmh?: number): PenaltyPolicyResult;
export function penaltyFor(code: string, vehicleClass: string, signal?: { speed_kmh?: unknown; speed_limit_kmh?: unknown }): PenaltyPolicyResult;
export function penaltyOfViolation(violation: ViolationLike | null | undefined): PenaltyPolicyResult | null;
export function pointsOfViolation(violation: ViolationLike | null | undefined): number;
export function licensePointsUsed(violations: readonly ViolationLike[]): number;
export function licensePointsRemaining(violations: readonly ViolationLike[], maxPoints?: number): number;
