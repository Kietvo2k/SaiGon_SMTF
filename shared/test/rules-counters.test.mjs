// Test đặc tả truy vấn bộ đếm trên danh sách vi phạm (M1-RULES).
// Cùng ngữ nghĩa với count()/sum() của Firestore ở lát sau.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  countByStatus,
  countCompleted,
  countDue,
  countPendingReview,
  fineAmountOf,
  isCompleted,
  isDue,
  isPendingReview,
  sumDueAmount,
  sumFineAmounts,
  sumPaidAmount,
  summarizeCounters,
} from '../rules/counters.ts';

const fixtures = [
  { id: 'VP-1', status: 'needs_review', violation_code: 'RED-LIGHT', vehicle_class: 'car' },
  { id: 'VP-2', status: 'confirmed', violation_code: 'RED-LIGHT', vehicle_class: 'car' },
  { id: 'VP-3', status: 'notified', violation_code: 'RED-LIGHT', vehicle_class: 'car' },
  { id: 'VP-4', status: 'notified', violation_code: 'WRONG-WAY', vehicle_class: 'motorbike' },
  { id: 'VP-5', status: 'paid', violation_code: 'PHONE', vehicle_class: 'car' },
  { id: 'VP-6', status: 'appealed', violation_code: 'RED-LIGHT', vehicle_class: 'motorbike' },
  { id: 'VP-7', status: 'cancelled', violation_code: 'RED-LIGHT', vehicle_class: 'car' },
  { id: 'VP-8', status: 'dismissed', violation_code: 'LANE', vehicle_class: 'car' },
];

test('bộ đếm cần nộp, chờ xác minh, hoàn tất trên danh sách hỗn hợp', () => {
  assert.equal(isDue({ status: 'notified' }), true);
  assert.equal(isDue({ status: 'confirmed' }), false);
  assert.equal(isPendingReview({ status: 'needs_review' }), true);
  assert.equal(isCompleted({ status: 'paid' }), true);
  assert.equal(isCompleted({ status: 'cancelled' }), true);
  assert.equal(isCompleted({ status: 'dismissed' }), true);
  assert.equal(isCompleted({ status: 'notified' }), false);

  assert.equal(countDue(fixtures), 2);
  assert.equal(countPendingReview(fixtures), 1);
  assert.equal(countCompleted(fixtures), 3);
  assert.deepEqual(countByStatus(fixtures), {
    needs_review: 1, confirmed: 1, notified: 2, paid: 1, appealed: 1, cancelled: 1, dismissed: 1,
  });
});

test('tổng tiền ưu tiên số lưu sẵn, nếu không có thì lấy vnd_min đã xác minh từ catalog', () => {
  assert.equal(fineAmountOf({ status: 'notified', violation_code: 'RED-LIGHT', vehicle_class: 'car' }), 18000000);
  assert.equal(fineAmountOf({ status: 'notified', violation_code: 'RED-LIGHT', vehicle_class: 'motorbike' }), 4000000);
  assert.equal(fineAmountOf({ status: 'notified', violation_code: 'LANE', vehicle_class: 'car' }), 0, 'chưa xác minh → 0');
  assert.equal(fineAmountOf({ status: 'notified', violation_code: 'RED-LIGHT', vehicle_class: 'car', fine_vnd: 15000000 }), 15000000);
  assert.equal(fineAmountOf({ status: 'paid', amount_vnd: 250000 }), 250000);
  assert.equal(fineAmountOf({ status: 'paid', amount: 125000 }), 125000);
  assert.equal(fineAmountOf(null), 0);

  // Chỉ cộng vi phạm còn hiệu lực: confirmed (VP-2), notified (VP-3, VP-4), paid (VP-5), appealed (VP-6).
  // Bỏ needs_review (VP-1), cancelled (VP-7), dismissed (VP-8).
  assert.equal(sumFineAmounts(fixtures), 18000000 + 18000000 + 4000000 + 4000000 + 4000000);
  assert.equal(sumDueAmount(fixtures), 18000000 + 4000000);
  assert.equal(sumPaidAmount(fixtures), 4000000);
});

test('sumFineAmounts chỉ cộng trạng thái có hiệu lực, bỏ needs_review, dismissed, cancelled và trạng thái lạ', () => {
  for (const status of ['confirmed', 'notified', 'paid', 'appealed', 'upheld']) {
    assert.equal(
      sumFineAmounts([{ status, violation_code: 'RED-LIGHT', vehicle_class: 'car' }]),
      18000000,
      `phải cộng ${status}`,
    );
  }
  for (const status of ['needs_review', 'dismissed', 'cancelled', 'khong_co']) {
    assert.equal(
      sumFineAmounts([{ status, violation_code: 'RED-LIGHT', vehicle_class: 'car' }]),
      0,
      `không cộng ${status}`,
    );
  }
  assert.equal(sumFineAmounts([]), 0);
});

test('summarizeCounters gom đủ bộ đếm, tiền và điểm GPLX /12', () => {
  const summary = summarizeCounters(fixtures);
  assert.equal(summary.due, 2);
  assert.equal(summary.pendingReview, 1);
  assert.equal(summary.completed, 3);
  assert.equal(summary.totalAmount, 48000000);
  assert.equal(summary.dueAmount, 22000000);
  assert.equal(summary.paidAmount, 4000000);
  assert.equal(summary.licensePointsMax, 12);
  // confirmed RED-LIGHT car 4 + notified RED-LIGHT car 4 + notified WRONG-WAY motorbike 2
  // + paid PHONE car 4 + appealed RED-LIGHT motorbike 4 = 18 → còn lại 0, không âm.
  assert.equal(summary.licensePointsUsed, 18);
  assert.equal(summary.licensePointsRemaining, 0);
  assert.ok(summary.licensePointsRemaining >= 0);
  assert.equal(summary.byStatus.notified, 2);
});

test('danh sách rỗng trả bộ đếm 0; trạng thái lạ không tính vào cần nộp/chờ xác minh/hoàn tất', () => {
  assert.deepEqual(summarizeCounters([]), {
    due: 0, pendingReview: 0, completed: 0, totalAmount: 0, dueAmount: 0, paidAmount: 0,
    licensePointsUsed: 0, licensePointsRemaining: 12, licensePointsMax: 12, byStatus: {},
  });
  const unknown = [{ status: 'khong_co', violation_code: 'RED-LIGHT', vehicle_class: 'car' }];
  assert.equal(countDue(unknown), 0);
  assert.equal(countPendingReview(unknown), 0);
  assert.equal(countCompleted(unknown), 0);
  assert.equal(summarizeCounters(unknown).licensePointsUsed, 0);
});
