// Bộ đếm trên UI là truy vấn tổng hợp trên danh sách vi phạm, không lưu riêng.
// Bản thuần trên mảng để web/Function dùng chung; Firestore dùng count()/sum() tương ứng (M1-RULES).
import { VIOLATION_LIFECYCLE } from '../gen/catalog.ts';
import {
  LICENSE_POINTS_MAX,
  licensePointsRemaining,
  licensePointsUsed,
  penaltyOfViolation,
} from './penalty.ts';
import type { PenaltyPolicyResult, ViolationLike } from './penalty.ts';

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

const STATE_BY_ID = new Map(VIOLATION_LIFECYCLE.states.map(state => [state.id, state]));

function finiteNonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

export function isDue(violation: CounterViolation | null | undefined): boolean {
  return STATE_BY_ID.get(String(violation?.status ?? ''))?.paymentAllowed === true;
}

export function isPendingReview(violation: CounterViolation | null | undefined): boolean {
  return violation?.status === VIOLATION_LIFECYCLE.initialState;
}

export function isCompleted(violation: CounterViolation | null | undefined): boolean {
  return STATE_BY_ID.get(String(violation?.status ?? ''))?.terminal === true;
}

export function countDue(violations: readonly CounterViolation[]): number {
  return (violations || []).filter(isDue).length;
}

export function countPendingReview(violations: readonly CounterViolation[]): number {
  return (violations || []).filter(isPendingReview).length;
}

export function countCompleted(violations: readonly CounterViolation[]): number {
  return (violations || []).filter(isCompleted).length;
}

// Số tiền của một vi phạm: ưu tiên trường lưu sẵn; nếu không có thì lấy vnd_min đã xác minh từ catalog.
export function fineAmountOf(violation: CounterViolation | null | undefined): number {
  if (!violation || typeof violation !== 'object') return 0;
  if (finiteNonNegative(violation.fine_vnd)) return violation.fine_vnd;
  if (finiteNonNegative(violation.amount_vnd)) return violation.amount_vnd;
  if (finiteNonNegative(violation.amount)) return violation.amount;
  const penalty = penaltyOfViolation(violation);
  if (penalty && penalty.verified === true && finiteNonNegative(penalty.vnd_min)) return penalty.vnd_min;
  return 0;
}

// Chỉ vi phạm còn hiệu lực mới cộng vào tổng tiền: trạng thái có pointsDeducted=true trong catalog
// (confirmed, notified, paid, appealed, upheld); bỏ needs_review, dismissed, cancelled và trạng thái lạ.
function isEffective(violation: CounterViolation | null | undefined): boolean {
  return STATE_BY_ID.get(String(violation?.status ?? ''))?.pointsDeducted === true;
}

export function sumFineAmounts(violations: readonly CounterViolation[]): number {
  let total = 0;
  for (const violation of violations || []) if (isEffective(violation)) total += fineAmountOf(violation);
  return total;
}

export function sumDueAmount(violations: readonly CounterViolation[]): number {
  let total = 0;
  for (const violation of violations || []) if (isDue(violation)) total += fineAmountOf(violation);
  return total;
}

export function sumPaidAmount(violations: readonly CounterViolation[]): number {
  let total = 0;
  for (const violation of violations || []) if (violation?.status === 'paid') total += fineAmountOf(violation);
  return total;
}

export function countByStatus(violations: readonly CounterViolation[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const violation of violations || []) {
    const status = String(violation?.status ?? '');
    if (!status) continue;
    counts[status] = (counts[status] ?? 0) + 1;
  }
  return counts;
}

export function summarizeCounters(violations: readonly CounterViolation[]): ViolationCounters {
  return {
    due: countDue(violations),
    pendingReview: countPendingReview(violations),
    completed: countCompleted(violations),
    totalAmount: sumFineAmounts(violations),
    dueAmount: sumDueAmount(violations),
    paidAmount: sumPaidAmount(violations),
    licensePointsUsed: licensePointsUsed(violations),
    licensePointsRemaining: licensePointsRemaining(violations),
    licensePointsMax: LICENSE_POINTS_MAX,
    byStatus: countByStatus(violations),
  };
}
