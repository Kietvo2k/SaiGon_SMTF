// Test máy trạng thái vòng đời vi phạm (M1-RULES): đọc bảng từ catalog, kiểm vai trò,
// hiệu ứng trừ/hoàn điểm và cho phép nộp. Gồm các ca biên bắt buộc của brief.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  TransitionError,
  allowedRoles,
  applyTransition,
  availableTransitions,
  canPay,
  canTransition,
  initialState,
  isPaymentAllowed,
  isTerminalStatus,
  isViolationStatus,
  licensePointsMax,
} from '../rules/lifecycle.ts';

const CATALOG_DIR = fileURLToPath(new URL('../catalog/', import.meta.url));
const lifecycle = JSON.parse(readFileSync(join(CATALOG_DIR, 'violation-lifecycle.json'), 'utf8'));
const roles = JSON.parse(readFileSync(join(CATALOG_DIR, 'roles.json'), 'utf8'));
const NOW = '2026-12-20T08:00:00Z';

const baseRecord = (over = {}) => ({
  id: 'VP-M1-RULES-001',
  status: 'needs_review',
  violation_code: 'RED-LIGHT',
  vehicle_class: 'car',
  points_deducted: 0,
  ...over,
});

test('catalog vòng đời đủ trạng thái PLAN §4.1, vai trò hợp lệ và không có cạnh từ trạng thái cuối', () => {
  const stateIds = lifecycle.states.map(s => s.id).sort();
  assert.deepEqual(stateIds, ['appealed', 'cancelled', 'confirmed', 'dismissed', 'needs_review', 'notified', 'paid', 'upheld'].sort());
  assert.equal(lifecycle.initialState, 'needs_review');
  assert.equal(lifecycle.licensePointsMax, 12);
  assert.equal(initialState(), 'needs_review');
  assert.equal(licensePointsMax(), 12);
  const roleIds = new Set(roles.roles.map(r => r.id));
  for (const transition of lifecycle.transitions) {
    assert.ok(isViolationStatus(transition.from), transition.from);
    assert.ok(isViolationStatus(transition.to), transition.to);
    for (const role of transition.roles) assert.ok(roleIds.has(role), role);
    if (isTerminalStatus(transition.from)) assert.fail(`trạng thái cuối ${transition.from} có cạnh ra`);
  }
  assert.equal(isViolationStatus('khong_co'), false);
  assert.equal(isPaymentAllowed('notified'), true);
  assert.equal(isPaymentAllowed('confirmed'), false);
});

test('canTransition đúng chiều và đúng vai trò; chuyển trạng thái sai vai trò bị từ chối', () => {
  assert.equal(canTransition('needs_review', 'confirmed', 'officer'), true);
  assert.equal(canTransition('needs_review', 'confirmed', 'commander'), true);
  assert.equal(canTransition('needs_review', 'confirmed', 'admin'), true);
  assert.equal(canTransition('needs_review', 'confirmed', 'system'), true);
  assert.equal(canTransition('needs_review', 'confirmed', 'citizen'), false, 'công dân không được xác nhận');
  assert.equal(canTransition('needs_review', 'confirmed', 'station'), false);
  assert.equal(canTransition('needs_review', 'dismissed', 'citizen'), false);
  assert.equal(canTransition('confirmed', 'notified', 'officer'), true);
  assert.equal(canTransition('confirmed', 'notified', 'citizen'), false);
  assert.equal(canTransition('notified', 'paid', 'citizen'), true);
  assert.equal(canTransition('notified', 'paid', 'officer'), false, 'cán bộ không tự nộp thay công dân');
  assert.equal(canTransition('notified', 'appealed', 'citizen'), true);
  assert.equal(canTransition('appealed', 'upheld', 'officer'), true);
  assert.equal(canTransition('appealed', 'cancelled', 'officer'), true);
  assert.equal(canTransition('appealed', 'cancelled', 'citizen'), false);
  assert.equal(canTransition('upheld', 'notified', 'system'), true);
  assert.deepEqual(allowedRoles('notified', 'paid'), ['citizen']);
  assert.deepEqual(availableTransitions('notified', 'citizen').map(t => t.to).sort(), ['appealed', 'paid']);
  assert.deepEqual(availableTransitions('paid', 'admin'), []);
});

test('nộp phạt bị từ chối khi chưa notified, và sau paid không chuyển được nữa', () => {
  assert.equal(canPay('needs_review'), false);
  assert.equal(canPay('confirmed'), false);
  assert.equal(canPay('appealed'), false);
  assert.equal(canPay('upheld'), false);
  assert.equal(canPay('notified'), true);
  assert.equal(canPay('notified', 'officer'), false, 'sai vai trò nộp');

  assert.equal(canTransition('needs_review', 'paid', 'citizen'), false);
  assert.equal(canTransition('confirmed', 'paid', 'citizen'), false);
  assert.equal(canTransition('appealed', 'paid', 'citizen'), false);
  assert.throws(
    () => applyTransition(baseRecord({ status: 'confirmed', points_deducted: 4 }), 'paid', { id: 'citizen1', role: 'citizen' }, NOW),
    error => error instanceof TransitionError && error.code === 'INVALID_TRANSITION',
  );

  let record = baseRecord();
  record = applyTransition(record, 'confirmed', { id: 'officer1', role: 'officer' }, NOW).record;
  record = applyTransition(record, 'notified', { id: 'officer1', role: 'officer' }, NOW).record;
  const paid = applyTransition(record, 'paid', { id: 'citizen1', role: 'citizen' }, NOW);
  assert.equal(paid.record.status, 'paid');
  assert.deepEqual(paid.effects, []);
  assert.equal(isTerminalStatus('paid'), true);
  for (const target of ['notified', 'appealed', 'cancelled', 'dismissed', 'needs_review']) {
    assert.equal(canTransition('paid', target, 'admin'), false, `paid → ${target}`);
  }
});

test('applyTransition thuần: không sửa bản ghi cũ, trả bản ghi mới và hiệu ứng trừ điểm khi confirmed', () => {
  const original = baseRecord();
  const snapshot = structuredClone(original);
  const result = applyTransition(original, 'confirmed', { id: 'officer1', role: 'officer' }, NOW);
  assert.deepEqual(original, snapshot, 'bản ghi gốc không được đổi');
  assert.notEqual(result.record, original);
  assert.equal(result.record.status, 'confirmed');
  assert.equal(result.record.points_deducted, 4);
  assert.equal(result.record.updated_at, NOW);
  assert.deepEqual(result.record.review, { by: 'officer1', role: 'officer', at: NOW });
  assert.deepEqual(result.effects, [{ type: 'deduct_points', points: 4 }]);

  // Đã trừ điểm trước đó thì không trừ lần hai.
  const already = applyTransition(baseRecord({ points_deducted: 4 }), 'confirmed', 'system', NOW);
  assert.deepEqual(already.effects, [{ type: 'deduct_points', points: 0 }]);
  assert.equal(already.record.points_deducted, 4);
});

test('chuyển trạng thái sai vai trò ném ROLE_FORBIDDEN; sai cạnh ném INVALID_TRANSITION', () => {
  assert.throws(
    () => applyTransition(baseRecord(), 'confirmed', { id: 'citizen1', role: 'citizen' }, NOW),
    error => error instanceof TransitionError && error.code === 'ROLE_FORBIDDEN' && error.from === 'needs_review' && error.to === 'confirmed',
  );
  assert.throws(
    () => applyTransition(baseRecord({ status: 'notified', points_deducted: 4 }), 'paid', { id: 'officer1', role: 'officer' }, NOW),
    error => error instanceof TransitionError && error.code === 'ROLE_FORBIDDEN',
  );
  assert.throws(
    () => applyTransition(baseRecord(), 'notified', 'officer', NOW),
    error => error instanceof TransitionError && error.code === 'INVALID_TRANSITION',
  );
  assert.throws(
    () => applyTransition(baseRecord(), 'confirmed', { id: 'khong-ro', role: 'khong_co' }, NOW),
    error => error instanceof TransitionError && error.code === 'ROLE_FORBIDDEN',
  );
  // Actor dạng chuỗi vai trò vẫn dùng được.
  const byRoleString = applyTransition(baseRecord(), 'confirmed', 'officer', NOW);
  assert.equal(byRoleString.record.review.by, 'officer');
  assert.equal(byRoleString.record.status, 'confirmed');
});

test('confirmed → notified sinh hiệu ứng cho phép nộp; hủy/gỡ hoàn điểm khi cancelled', () => {
  let record = baseRecord();
  const confirmed = applyTransition(record, 'confirmed', { id: 'officer1', role: 'officer' }, NOW);
  record = confirmed.record;
  assert.equal(record.points_deducted, 4);
  const notified = applyTransition(record, 'notified', { id: 'officer1', role: 'officer' }, NOW);
  assert.deepEqual(notified.effects, [{ type: 'allow_payment' }]);
  record = notified.record;

  const appealed = applyTransition(record, 'appealed', { id: 'citizen1', role: 'citizen' }, NOW);
  assert.deepEqual(appealed.effects, []);
  const cancelled = applyTransition(appealed.record, 'cancelled', { id: 'officer1', role: 'officer' }, NOW);
  assert.equal(cancelled.record.status, 'cancelled');
  assert.equal(cancelled.record.points_deducted, 0);
  assert.deepEqual(cancelled.effects, [{ type: 'refund_points', points: 4 }]);
  assert.equal(isTerminalStatus('cancelled'), true);

  // cancelled là trạng thái cuối: không nộp lại, không hoàn điểm lần hai.
  assert.throws(
    () => applyTransition(cancelled.record, 'paid', { id: 'citizen1', role: 'citizen' }, NOW),
    error => error instanceof TransitionError && error.code === 'INVALID_TRANSITION',
  );
  assert.equal(canTransition('cancelled', 'confirmed', 'admin'), false);
});

test('appealed → upheld → notified (cho nộp lại) và confirmed → dismissed cũng hoàn điểm', () => {
  let record = applyTransition(baseRecord(), 'confirmed', { id: 'officer1', role: 'officer' }, NOW).record;
  record = applyTransition(record, 'notified', { id: 'officer1', role: 'officer' }, NOW).record;
  record = applyTransition(record, 'appealed', { id: 'citizen1', role: 'citizen' }, NOW).record;
  const upheld = applyTransition(record, 'upheld', { id: 'officer1', role: 'officer' }, NOW);
  assert.deepEqual(upheld.effects, []);
  const back = applyTransition(upheld.record, 'notified', { id: 'officer1', role: 'officer' }, NOW);
  assert.equal(back.record.status, 'notified');
  assert.deepEqual(back.effects, [{ type: 'allow_payment' }]);
  assert.equal(canPay(back.record), true);
  const paid = applyTransition(back.record, 'paid', { id: 'citizen1', role: 'citizen' }, NOW);
  assert.equal(paid.record.status, 'paid');

  const dismissedFromReview = applyTransition(baseRecord(), 'dismissed', { id: 'officer1', role: 'officer' }, NOW);
  assert.deepEqual(dismissedFromReview.effects, []);
  assert.equal(dismissedFromReview.record.points_deducted, 0);

  const confirmed = applyTransition(baseRecord(), 'confirmed', { id: 'officer1', role: 'officer' }, NOW).record;
  const dismissedFromConfirmed = applyTransition(confirmed, 'dismissed', { id: 'officer1', role: 'officer' }, NOW);
  assert.deepEqual(dismissedFromConfirmed.effects, [{ type: 'refund_points', points: 4 }]);
  assert.equal(dismissedFromConfirmed.record.points_deducted, 0);
});

test('luồng tự động của hệ thống: needs_review → confirmed → notified → appealed', () => {
  let record = baseRecord();
  record = applyTransition(record, 'confirmed', { id: 'system', role: 'system' }, NOW).record;
  record = applyTransition(record, 'notified', { id: 'system', role: 'system' }, NOW).record;
  record = applyTransition(record, 'appealed', { id: 'system', role: 'system' }, NOW).record;
  assert.equal(record.status, 'appealed');
  assert.equal(record.points_deducted, 4);
  assert.equal(canTransition('confirmed', 'dismissed', 'system'), false, 'hệ thống không gỡ thay cán bộ');
});

test('hiệu ứng refund_points không âm và không hoàn quá số đã trừ', () => {
  const confirmed = applyTransition(baseRecord({ points_deducted: 0 }), 'confirmed', { id: 'officer1', role: 'officer' }, NOW).record;
  const cancelled = applyTransition({ ...confirmed, status: 'appealed' }, 'cancelled', { id: 'officer1', role: 'officer' }, NOW);
  assert.ok(cancelled.effects.find(e => e.type === 'refund_points').points >= 0);
  // Trạng thái cancelled sau khi bị gỡ không mang điểm trừ.
  assert.equal(cancelled.record.points_deducted, 0);
});
