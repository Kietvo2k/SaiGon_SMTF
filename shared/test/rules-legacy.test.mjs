// Các ca pytest cũ liên quan sang TypeScript (M1-RULES): nhãn mã vi phạm (test_violation_labels.py)
// và luồng tự động của vòng đời (test_auto_violations.py). Bảng đối chiếu đầy đủ ở tasks/M1-RULES/STATUS.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  VIOLATION_CODES,
  VIOLATION_LABEL_FALLBACK,
  VIOLATION_LABELS,
  PENALTY_RULES,
} from '../gen/catalog.ts';
import { applyTransition, canTransition } from '../rules/lifecycle.ts';

const SPEC_CODES = [
  'RED-LIGHT', 'STOP-LINE', 'LANE', 'WRONG-WAY', 'SPEED', 'PARK',
  'NO-HELMET', 'NO-PRIORITY', 'OVERLOAD', 'WRONG-TURN', 'PHONE', 'NO-SEATBELT',
];
const labelOf = code => VIOLATION_LABELS[String(code ?? '')] ?? VIOLATION_LABEL_FALLBACK;
const NOW = '2026-12-20T09:00:00Z';
const RED_LIGHT_CAR_POINTS = PENALTY_RULES['RED-LIGHT'].car.license_deduction_points;

test('bảng nhãn đủ 12 mã của đặc tả, mỗi mã một nhãn riêng, khác nhãn chung', () => {
  assert.deepEqual([...VIOLATION_CODES].sort(), [...SPEC_CODES].sort());
  for (const code of SPEC_CODES) {
    const label = labelOf(code);
    assert.ok(label && label !== VIOLATION_LABEL_FALLBACK, code);
  }
  assert.equal(new Set(SPEC_CODES.map(labelOf)).size, SPEC_CODES.length, 'hai mã không được cùng nhãn');
  assert.equal(labelOf('RED-LIGHT'), 'Không chấp hành hiệu lệnh của đèn tín hiệu giao thông');
  assert.equal(labelOf('NO-HELMET'), 'Không đội mũ bảo hiểm khi điều khiển xe máy');
  assert.equal(labelOf('WRONG-WAY'), 'Đi ngược chiều đường một chiều');
  assert.equal(labelOf('SPEED'), 'Chạy quá tốc độ quy định');
});

test('mã lạ hoặc rỗng trả nhãn chung, không mượn nhãn mã khác', () => {
  assert.equal(labelOf('XYZ'), VIOLATION_LABEL_FALLBACK);
  assert.equal(labelOf(''), VIOLATION_LABEL_FALLBACK);
  assert.equal(labelOf(null), VIOLATION_LABEL_FALLBACK);
  assert.equal(VIOLATION_LABEL_FALLBACK, 'Vi phạm giao thông khác');
});

test('chế độ tự động: needs_review → confirmed → notified không cần cán bộ bấm (test_auto_violations)', () => {
  let record = { id: 'VP-AUTO-001', status: 'needs_review', violation_code: 'RED-LIGHT', vehicle_class: 'car', points_deducted: 0 };
  assert.equal(canTransition('needs_review', 'confirmed', 'system'), true);
  assert.equal(canTransition('confirmed', 'notified', 'system'), true);
  const confirmed = applyTransition(record, 'confirmed', { id: 'system', role: 'system' }, NOW);
  assert.equal(confirmed.record.status, 'confirmed');
  assert.deepEqual(confirmed.effects, [{ type: 'deduct_points', points: RED_LIGHT_CAR_POINTS }]);
  const notified = applyTransition(confirmed.record, 'notified', { id: 'system', role: 'system' }, NOW);
  assert.equal(notified.record.status, 'notified');
  assert.deepEqual(notified.effects, [{ type: 'allow_payment' }]);
});

test('chế độ tự động sinh khiếu nại: notified → appealed (disputed cũ) bởi hệ thống, cán bộ giữ nguyên → notified', () => {
  let record = { id: 'VP-AUTO-001', status: 'notified', violation_code: 'RED-LIGHT', vehicle_class: 'car', points_deducted: RED_LIGHT_CAR_POINTS };
  assert.equal(canTransition('notified', 'appealed', 'system'), true);
  record = applyTransition(record, 'appealed', { id: 'system', role: 'system' }, NOW).record;
  assert.equal(record.status, 'appealed');
  record = applyTransition(record, 'upheld', { id: 'officer1', role: 'officer' }, NOW).record;
  const back = applyTransition(record, 'notified', { id: 'officer1', role: 'officer' }, NOW);
  assert.equal(back.record.status, 'notified');
  assert.deepEqual(back.effects, [{ type: 'allow_payment' }]);
  assert.equal(back.record.points_deducted, RED_LIGHT_CAR_POINTS);
});
