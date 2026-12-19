// Test tính mức phạt và điểm GPLX từ catalog (M1-RULES).
// Đối chiếu các ca cũ từ test_penalty_authority.py và penaltyOf32 của 3D.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LICENSE_POINTS_MAX,
  deductionPointsFor,
  licensePointsRemaining,
  licensePointsUsed,
  penaltyFor,
  penaltyOf,
  penaltyOfViolation,
  pointsOfViolation,
  publicPenalty,
} from '../rules/penalty.ts';
import { fineAmountOf } from '../rules/counters.ts';

test('policy cho 12 cặp mã/loại xe đã hỗ trợ khớp bảng cũ (test_penalty_authority)', () => {
  const cases = [
    ['RED-LIGHT', 'motorbike', 4000000, 6000000, 4],
    ['WRONG-WAY', 'car', 18000000, 20000000, 4],
    ['WRONG-WAY', 'motorbike', 4000000, 6000000, 2],
    ['LANE', 'motorbike', 600000, 800000, 0],
    ['PARK', 'car', 4000000, 6000000, 2],
    ['WRONG-TURN', 'car', 2000000, 3000000, 2],
    ['WRONG-TURN', 'motorbike', 200000, 400000, 0],
    ['NO-HELMET', 'motorbike', 400000, 600000, 0],
    ['PHONE', 'car', 4000000, 6000000, 4],
    ['PHONE', 'motorbike', 800000, 1000000, 4],
    ['NO-SEATBELT', 'car', 800000, 1000000, 0],
    ['RED-LIGHT', 'bus', 18000000, 20000000, 4],
    ['RED-LIGHT', 'truck', 18000000, 20000000, 4],
  ];
  for (const [code, vehicle, low, high, points] of cases) {
    const result = penaltyFor(code, vehicle, {});
    assert.equal(result.verified, true, `${code}/${vehicle}`);
    assert.deepEqual(
      [result.vnd_min, result.vnd_max, result.license_deduction_points],
      [low, high, points],
      `${code}/${vehicle}`,
    );
    assert.match(result.source, /^NĐ 168\/2024 · Điều /, `${code}/${vehicle}`);
  }
});

test('SPEED dùng tốc độ đo và giới hạn đoạn thực tế, đúng ngưỡng vượt (test_penalty_authority)', () => {
  const cases = [
    [55.1, [800000, 1000000], 0],
    [60, [4000000, 6000000], 2],
    [70, [4000000, 6000000], 2],
    [70.1, [6000000, 8000000], 4],
    [85, [6000000, 8000000], 4],
    [85.1, [12000000, 14000000], 6],
  ];
  for (const [speed, expected, points] of cases) {
    const penalty = penaltyFor('SPEED', 'car', { speed_kmh: speed, speed_limit_kmh: 50 });
    assert.equal(penalty.verified, true, String(speed));
    assert.deepEqual([penalty.vnd_min, penalty.vnd_max], expected, String(speed));
    assert.equal(penalty.license_deduction_points, points, String(speed));
  }
});

test('policy thiếu dữ liệu hoặc chưa xác minh không thể bị ghi đè bởi dữ kiện giả', () => {
  const forged = {
    vnd_min: 1,
    vnd_max: 1,
    verified: true,
    license_deduction_points: 99,
    source: 'Nguồn giả',
  };
  const unverifiedInputs = [
    ['RED-LIGHT', 'bicycle', {}],
    ['UNKNOWN', 'car', {}],
    ['LANE', 'car', {}],
    ['OVERLOAD', 'car', {}],
    ['NO-HELMET', 'car', {}],
    ['NO-SEATBELT', 'motorbike', {}],
    ['SPEED', 'car', { cycle_id: 12 }],
    ['SPEED', 'car', { speed_kmh: 90 }],
    ['SPEED', 'car', { speed_kmh: '90', speed_limit_kmh: 50 }],
    ['SPEED', 'car', { speed_kmh: true, speed_limit_kmh: 50 }],
    ['SPEED', 'car', { speed_kmh: -90, speed_limit_kmh: 50 }],
    ['SPEED', 'car', { speed_kmh: 90, speed_limit_kmh: 0 }],
    ['SPEED', 'car', { speed_kmh: 55, speed_limit_kmh: 50 }],
    ['SPEED', 'motorbike', { speed_kmh: 90, speed_limit_kmh: 50 }],
    ['PARK', 'motorbike', {}],
    ['STOP-LINE', 'car', {}],
    ['NO-PRIORITY', 'motorbike', {}],
  ];
  for (const [code, vehicle, signal] of unverifiedInputs) {
    const penalty = penaltyFor(code, vehicle, { ...signal, penalty: forged });
    assert.equal(penalty.verified, false, `${code}/${vehicle}`);
    assert.notEqual(penalty.source, 'Nguồn giả', `${code}/${vehicle}`);
    assert.notEqual(penalty.vnd_min, 1, `${code}/${vehicle}`);
    assert.notEqual(penalty.license_deduction_points, 99, `${code}/${vehicle}`);

    // Cùng đầu vào nhưng ở dạng bản ghi vi phạm có trường penalty/fine client gửi: vẫn tính từ catalog.
    const record = { violation_code: code, vehicle_class: vehicle, ...signal, penalty: forged, fine: forged };
    const fromRecord = penaltyOfViolation(record);
    assert.equal(fromRecord.verified, false, `bản ghi ${code}/${vehicle}`);
    assert.notEqual(fromRecord.source, 'Nguồn giả', `bản ghi ${code}/${vehicle}`);
    assert.notEqual(fromRecord.vnd_min, 1, `bản ghi ${code}/${vehicle}`);
    assert.notEqual(fromRecord.license_deduction_points, 99, `bản ghi ${code}/${vehicle}`);
  }

  // Bản ghi đã xác minh: mức phạt, điểm và số tiền lấy từ catalog, không nhận penalty/fine client gửi.
  const forgedRecord = {
    violation_code: 'RED-LIGHT',
    vehicle_class: 'car',
    status: 'notified',
    penalty: forged,
    fine: forged,
    points_deducted: 99,
  };
  const catalogPenalty = penaltyOfViolation(forgedRecord);
  assert.deepEqual(
    [catalogPenalty.vnd_min, catalogPenalty.vnd_max, catalogPenalty.license_deduction_points, catalogPenalty.verified],
    [18000000, 20000000, 4, true],
  );
  assert.equal(pointsOfViolation(forgedRecord), 4);
  assert.equal(fineAmountOf(forgedRecord), 18000000);
});

test('penaltyOfViolation một đường tính phạt: luôn kiểm lớp xe và ngưỡng > 5 km/h dù có excess_kmh', () => {
  assert.equal(penaltyOfViolation({ violation_code: 'SPEED', vehicle_class: 'car', excess_kmh: 0 }).verified, false);
  assert.equal(penaltyOfViolation({ violation_code: 'SPEED', vehicle_class: 'car', excess_kmh: 5 }).verified, false);
  assert.equal(penaltyOfViolation({ violation_code: 'SPEED', vehicle_class: 'car', excess_kmh: 7 }).vnd_min, 800000);
  assert.equal(penaltyOfViolation({ violation_code: 'SPEED', vehicle_class: 'car', excess_kmh: 12 }).vnd_min, 4000000);
  assert.equal(penaltyOfViolation({ violation_code: 'SPEED', vehicle_class: 'bicycle', excess_kmh: 40 }).verified, false);
  assert.equal(penaltyOfViolation({ violation_code: 'SPEED', vehicle_class: 'bicycle', signal: { speed_kmh: 90, speed_limit_kmh: 50 } }).verified, false);
  assert.equal(penaltyOfViolation({ violation_code: 'RED-LIGHT', vehicle_class: 'bicycle', excess_kmh: 40 }).verified, false);
  assert.equal(penaltyOfViolation({ violation_code: 'RED-LIGHT', vehicle_class: 'khong_co', excess_kmh: 12 }).verified, false);
  assert.equal(penaltyOfViolation({ violation_code: 'RED-LIGHT', vehicle_class: 'car', excess_kmh: 12 }).vnd_min, 18000000);
});

test('số đo không hữu hạn, null, object hay quá lớn đều giữ chưa xác minh (test_penalty_authority)', () => {
  for (const value of [Number.NaN, Infinity, -Infinity, null, {}, 10 ** 1000]) {
    assert.equal(penaltyFor('SPEED', 'car', { speed_kmh: value, speed_limit_kmh: 50 }).verified, false, String(value));
    assert.equal(penaltyFor('SPEED', 'car', { speed_kmh: 90, speed_limit_kmh: value }).verified, false, String(value));
  }
});

test('publicPenalty whitelist ẩn tiền/điểm khi chưa xác minh và bỏ trường lạ', () => {
  const publicView = publicPenalty({
    vnd_min: 1, vnd_max: 2, license_deduction_points: 99,
    verified: false, source: 'Cần đối chiếu', owner_phone: 'private',
  });
  assert.deepEqual(publicView, {
    vnd_min: null, vnd_max: null, license_deduction_points: null,
    verified: false, source: 'Cần đối chiếu',
  });
  assert.equal('owner_phone' in publicView, false);
});

test('penaltyOf giữ đúng kết quả penaltyOf32 cho 3D (hàm thuần, đọc từ catalog)', () => {
  const red = penaltyOf('RED-LIGHT', 'car');
  assert.deepEqual([red.vnd_min, red.vnd_max, red.license_deduction_points, red.verified], [18000000, 20000000, 4, true]);
  assert.equal(penaltyOf('RED-LIGHT', 'motorbike').vnd_min, 4000000);
  assert.equal(penaltyOf('LANE', 'car').verified, false);
  assert.equal(penaltyOf('LANE', 'motorbike').verified, true);
  assert.equal(penaltyOf('SPEED', 'car', 7).vnd_min, 800000);
  assert.equal(penaltyOf('SPEED', 'car', 12).vnd_min, 4000000);
  assert.equal(penaltyOf('SPEED', 'car', 40).license_deduction_points, 6);
  assert.equal(penaltyOf('SPEED', 'car').vnd_min, 800000, 'mặc định excess 0 như bản 3D cũ');
  assert.equal(penaltyOf('NO-HELMET', 'motorbike').vnd_max, 600000);
  assert.equal(penaltyOf('NO-HELMET', 'car').verified, false);
  assert.equal(penaltyOf('OVERLOAD', 'car').verified, false);
  assert.equal(penaltyOf('WRONG-WAY', 'motorbike').vnd_min, 4000000);
  assert.equal(penaltyOf('WRONG-WAY', 'motorbike').license_deduction_points, 2);
  assert.equal(penaltyOf('PHONE', 'motorbike').vnd_min, 800000);
  assert.equal(penaltyOf('RED-LIGHT', 'bus').vnd_min, 18000000);
  const unknown = penaltyOf('KHONG-CO', 'car');
  assert.equal(unknown.verified, false);
  assert.equal(unknown.vnd_min, null);
  assert.notEqual(penaltyOf('RED-LIGHT', 'car'), penaltyOf('RED-LIGHT', 'car'), 'trả bản sao mới');
});

test('điểm GPLX còn lại /12 theo Luật 2024: trừ khi confirmed, hoàn khi cancelled/dismissed, không âm', () => {
  assert.equal(LICENSE_POINTS_MAX, 12);
  assert.equal(licensePointsRemaining([]), 12);
  const violations = [
    { status: 'needs_review', violation_code: 'RED-LIGHT', vehicle_class: 'car' },
    { status: 'confirmed', violation_code: 'RED-LIGHT', vehicle_class: 'car', points_deducted: 4 },
    { status: 'paid', violation_code: 'WRONG-WAY', vehicle_class: 'motorbike', points_deducted: 2 },
    { status: 'appealed', violation_code: 'SPEED', vehicle_class: 'car', signal: { speed_kmh: 70, speed_limit_kmh: 50 } },
    { status: 'cancelled', violation_code: 'RED-LIGHT', vehicle_class: 'car', points_deducted: 4 },
    { status: 'dismissed', violation_code: 'WRONG-WAY', vehicle_class: 'car', points_deducted: 4 },
    { status: 'khong_co', violation_code: 'RED-LIGHT', vehicle_class: 'car', points_deducted: 4 },
  ];
  // SPEED ô tô vượt 20 km/h → 2 điểm (tier >20 là exclusive nên 20 thuộc mốc 10–20).
  assert.equal(licensePointsUsed(violations), 4 + 2 + 2);
  assert.equal(licensePointsRemaining(violations), 4);
});

test('điểm GPLX không bao giờ âm khi nhiều vi phạm vượt quá 12 điểm', () => {
  const many = Array.from({ length: 10 }, (_, i) => ({
    status: 'paid', violation_code: 'RED-LIGHT', vehicle_class: 'car', points_deducted: 4, id: `VP-${i}`,
  }));
  assert.equal(licensePointsUsed(many), 40);
  assert.equal(licensePointsRemaining(many), 0);
  assert.ok(licensePointsRemaining(many) >= 0);
  assert.equal(licensePointsRemaining([{ status: 'paid', violation_code: 'RED-LIGHT', vehicle_class: 'car' }], 0), 0);
});

test('điểm trừ lấy từ catalog khi bản ghi chưa có points_deducted, kể cả SPEED và xe không rõ', () => {
  assert.equal(pointsOfViolation({ violation_code: 'RED-LIGHT', vehicle_class: 'car' }), 4);
  assert.equal(pointsOfViolation({ violation_code: 'RED-LIGHT', vehicle_class: 'motorbike' }), 4);
  assert.equal(pointsOfViolation({ violation_code: 'LANE', vehicle_class: 'car' }), 0);
  assert.equal(pointsOfViolation({ violation_code: 'SPEED', vehicle_class: 'car', signal: { speed_kmh: 70, speed_limit_kmh: 50 } }), 2);
  assert.equal(pointsOfViolation({ violation_code: 'SPEED', vehicle_class: 'motorbike', signal: { speed_kmh: 70, speed_limit_kmh: 50 } }), 0);
  assert.equal(deductionPointsFor('RED-LIGHT', 'car'), 4);
  assert.equal(deductionPointsFor('NO-PRIORITY', 'car'), 0);
  assert.equal(licensePointsRemaining([{ status: 'confirmed', violation_code: 'PHONE', vehicle_class: 'car' }]), 8);
  const fromPenaltyOnly = penaltyOfViolation({ penalty: { vnd_min: 1, vnd_max: 2, verified: true, license_deduction_points: 3, source: 'X' } });
  assert.equal(fromPenaltyOnly.license_deduction_points, 3);
  // Điểm âm/không hữu hạn bị kẹp về 0.
  assert.equal(licensePointsUsed([{ status: 'confirmed', points_deducted: -5 }]), 0);
  assert.equal(licensePointsUsed([{ status: 'confirmed', points_deducted: Number.NaN, points: -3 }]), 0);
});
