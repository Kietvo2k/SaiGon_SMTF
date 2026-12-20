// Chuẩn hoá tiền phạt và điểm GPLX lưu sẵn trên mỗi vi phạm (M1-HARDEN).
// Mọi chỗ ghi violations (Function, endpoint trạm, seed) dùng chung hàm này để snapshot()
// chỉ cần sum('fine_vnd')/sum('points'), không tải danh sách hiệu chỉnh.
// Quy tắc lấy nguyên từ shared/rules: chưa xác minh thì 0 đồng / 0 điểm.
import { fineAmountOf, penaltyOfViolation, pointsOfViolation } from '../../shared/rules/index.ts';
import type { ViolationLike } from '../../shared/rules/index.ts';

export interface NormalizedViolationAmounts {
  fine_vnd: number;
  points: number;
}

export function normalizeViolationAmounts(violation: ViolationLike | null | undefined): NormalizedViolationAmounts {
  if (!violation || typeof violation !== 'object') return { fine_vnd: 0, points: 0 };
  const policy = penaltyOfViolation(violation);
  if (!policy || policy.verified !== true) return { fine_vnd: 0, points: 0 };
  // Bỏ mọi trường tiền client/trạm gửi sẵn để luôn tính lại từ shared/rules.
  const source = { ...violation, fine_vnd: undefined, amount_vnd: undefined, amount: undefined } as ViolationLike;
  const amount = fineAmountOf(source);
  const points = pointsOfViolation(violation);
  return {
    fine_vnd: Number.isFinite(amount) && amount > 0 ? Math.trunc(amount) : 0,
    points: Number.isFinite(points) && points > 0 ? Math.trunc(points) : 0,
  };
}
