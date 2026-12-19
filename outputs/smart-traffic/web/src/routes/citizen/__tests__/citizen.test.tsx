import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { I18nProvider } from '@/i18n';
import {
  PENALTY_RULES,
  TREASURY_ACCOUNT,
  VIOLATION_CODES,
  VIOLATION_LABELS,
} from '../../../../../../../shared/gen/catalog';
import {
  CitizenDataError,
  computeCounters,
  createSampleCitizenAdapter,
  penaltyScheduleRows,
  resetSampleCitizenStore,
  resolveCatalogPenalty,
  type CitizenDashboardData,
  type CitizenViolation,
} from '@/data/citizen';
import { crc16Ccitt, verifyCrc } from '../payment-qr-bridge.mjs';
import { DashboardContent } from '../DashboardContent';
import { ViolationDetail } from '../ViolationDetail';
import { ProfileCard } from '../ProfileCard';
import { ReceiptDetail, ReceiptList } from '../ReceiptView';
import { LookupPanel } from '../LookupPanel';
import { QrSvg } from '../QrCode';

function render(node: JSX.Element, lang: 'vi' | 'en' = 'vi'): string {
  return renderToStaticMarkup(
    <I18nProvider initialLang={lang}>{node}</I18nProvider>
  );
}

function expectedCounters(violations: CitizenViolation[], payments: unknown[]) {
  const notified = violations.filter(item => item.status === 'notified');
  const charged = new Set(['confirmed', 'notified', 'paid', 'disputed', 'appealed', 'upheld']);
  const deducted = violations
    .filter(item => charged.has(item.status))
    .reduce((sum, item) => sum + (item.penalty.license_deduction_points ?? 0), 0);
  return {
    need_pay: notified.length,
    pending_review: violations.filter(item => item.status === 'needs_review').length,
    completed: payments.length,
    total_amount: notified.reduce((sum, item) => sum + (item.penalty.vnd_min ?? 0), 0),
    points_deducted: deducted,
    points_remaining: Math.max(0, 12 - deducted),
    total_violations: violations.length,
  };
}

async function dashboard(adapter: ReturnType<typeof createSampleCitizenAdapter>, profileId: string) {
  return adapter.loadDashboard(profileId);
}

describe('M3-CITIZEN — adapter dữ liệu và bộ đếm', () => {
  beforeEach(() => {
    resetSampleCitizenStore();
  });

  it('bộ đếm khớp danh sách vi phạm và bản ghi thanh toán cho từng hồ sơ', async () => {
    const adapter = createSampleCitizenAdapter();
    const profiles = await adapter.listProfiles();
    expect(profiles.map(item => item.id)).toEqual(['profile-01', 'profile-02', 'profile-03']);

    for (const summary of profiles) {
      const data = await dashboard(adapter, summary.id);
      const expected = expectedCounters(data.violations, data.payments);
      expect(data.counters).toEqual(expected);
      expect(data.counters).toEqual(computeCounters(data.violations, data.payments));
      expect(data.counters.completed).toBe(data.payments.length);
      expect(data.counters.total_violations).toBe(data.violations.length);
    }

    const p1 = await dashboard(adapter, 'profile-01');
    expect(p1.counters).toMatchObject({
      need_pay: 1,
      pending_review: 1,
      completed: 1,
      total_amount: 18_000_000,
      points_deducted: 8,
      points_remaining: 4,
      total_violations: 5,
    });

    const p2 = await dashboard(adapter, 'profile-02');
    expect(p2.counters).toMatchObject({
      need_pay: 2,
      pending_review: 0,
      completed: 2,
      total_amount: 600_000,
      points_deducted: 12,
      points_remaining: 0,
    });
  });

  it('đổi hồ sơ mẫu thì điểm GPLX /12, bộ đếm và biên lai đổi theo', async () => {
    const adapter = createSampleCitizenAdapter();
    const p1 = await dashboard(adapter, 'profile-01');
    const p2 = await dashboard(adapter, 'profile-02');
    const p3 = await dashboard(adapter, 'profile-03');

    expect([p1.counters.points_remaining, p2.counters.points_remaining, p3.counters.points_remaining]).toEqual([4, 0, 2]);
    expect([p1.counters.need_pay, p2.counters.need_pay, p3.counters.need_pay]).toEqual([1, 2, 1]);
    expect([p1.counters.completed, p2.counters.completed, p3.counters.completed]).toEqual([1, 2, 0]);
    expect([p1.counters.total_amount, p2.counters.total_amount, p3.counters.total_amount]).toEqual([18_000_000, 600_000, 4_000_000]);
    expect(new Set([p1.profile.full_name, p2.profile.full_name, p3.profile.full_name]).size).toBe(3);

    const html1 = render(<ProfileCard profile={p1.profile} counters={p1.counters} sampleIndex={1} />);
    const html2 = render(<ProfileCard profile={p2.profile} counters={p2.counters} sampleIndex={2} />);
    const html3 = render(<ProfileCard profile={p3.profile} counters={p3.counters} sampleIndex={3} />);
    expect(html1).toContain('4/12');
    expect(html2).toContain('0/12');
    expect(html3).toContain('2/12');
    expect(html1).not.toContain('Trần Thị Bình');
    expect(html2).toContain('Trần Thị Bình');
  });

  it('vi phạm needs_review hiển thị "Chờ cán bộ xác minh" và không có nút nộp', async () => {
    const adapter = createSampleCitizenAdapter();
    const data = await dashboard(adapter, 'profile-01');
    const needsReview = data.violations.find(item => item.status === 'needs_review')!;
    const confirmed = data.violations.find(item => item.status === 'confirmed')!;

    const home = render(
      <DashboardContent
        profileId="profile-01"
        data={data}
        adapter={adapter}
        onData={() => {}}
        sampleMode
      />
    );
    expect(home).toContain('Chờ cán bộ xác minh');
    expect(home).not.toContain('Đã chuyển khoản');
    expect(home).not.toContain('Nộp phạt VietQR');

    for (const violation of [needsReview, confirmed]) {
      const detail = render(
        <ViolationDetail
          profileId="profile-01"
          violation={violation}
          complaints={[]}
          adapter={adapter}
          onData={() => {}}
          onBack={() => {}}
          onPaid={() => {}}
          onOpenReceipt={() => {}}
        />
      );
      expect(detail).not.toContain('Đã chuyển khoản');
      expect(detail).not.toContain('Nộp phạt VietQR');
      expect(detail).not.toContain('payment-panel');
    }
    const needsReviewDetail = render(
      <ViolationDetail
        profileId="profile-01"
        violation={needsReview}
        complaints={[]}
        adapter={adapter}
        onData={() => {}}
        onBack={() => {}}
        onPaid={() => {}}
        onOpenReceipt={() => {}}
      />
    );
    expect(needsReviewDetail).toContain('Chờ cán bộ xác minh');
    expect(needsReviewDetail).not.toContain('Đã chuyển khoản');
    expect(needsReviewDetail).not.toContain('Nộp phạt VietQR');

    const notified = data.violations.find(item => item.status === 'notified')!;
    const detail = render(
      <ViolationDetail
        profileId="profile-01"
        violation={notified}
        complaints={[]}
        adapter={adapter}
        onData={() => {}}
        onBack={() => {}}
        onPaid={() => {}}
        onOpenReceipt={() => {}}
      />
    );
    expect(detail).toContain('Nộp phạt VietQR');
    expect(detail).toContain('Đã chuyển khoản');
  });

  it('biên lai bằng đúng số vi phạm paid và khớp bộ đếm Hoàn tất', async () => {
    const adapter = createSampleCitizenAdapter();
    for (const profileId of ['profile-01', 'profile-02', 'profile-03']) {
      const data = await dashboard(adapter, profileId);
      const paid = data.violations.filter(item => item.status === 'paid').length;
      expect(data.payments).toHaveLength(paid);
      expect(data.counters.completed).toBe(paid);

      const list = render(
        <ReceiptList data={data} onBack={() => {}} onOpen={() => {}} />
      );
      expect(list).toContain(`${paid} biên lai`);
      expect((list.match(/data-receipt-id=/g) ?? [])).toHaveLength(paid);
    }

    const p1 = await dashboard(adapter, 'profile-01');
    const paidBefore = p1.payments.length;
    const result = await adapter.payViolation('profile-01', 'VI-S01-01');
    expect(result.payment.amount_vnd).toBe(18_000_000);
    expect(result.data.violations.find(item => item.id === 'VI-S01-01')?.status).toBe('paid');
    expect(result.data.payments).toHaveLength(paidBefore + 1);
    expect(result.data.counters.completed).toBe(paidBefore + 1);
    expect(result.data.counters.need_pay).toBe(0);
    expect(result.data.counters.total_amount).toBe(0);
    expect(result.data.counters.points_remaining).toBe(4);

    const receipt = render(
      <ReceiptDetail data={result.data} paymentId={result.payment.id} onBack={() => {}} />
    );
    expect(receipt).toContain(result.payment.id);
    expect(receipt).toContain('18.000.000 đ');
    expect(receipt).toContain(TREASURY_ACCOUNT.beneficiaryName);

    await expect(adapter.payViolation('profile-01', 'VI-S01-01')).rejects.toMatchObject({ code: 'NOT_PAYABLE' });
    await expect(adapter.createPaymentQr('profile-01', 'VI-S01-01')).rejects.toMatchObject({ code: 'NOT_PAYABLE' });
  });

  it('VietQR dùng PaymentQR cục bộ, đúng CRC, đúng tài khoản kho bạc catalog và đúng mức thu', async () => {
    const adapter = createSampleCitizenAdapter();
    await expect(adapter.createPaymentQr('profile-01', 'VI-S01-02')).rejects.toMatchObject({ code: 'NOT_PAYABLE' });

    const qr = await adapter.createPaymentQr('profile-01', 'VI-S01-01');
    expect(qr.amount).toBe(18_000_000);
    expect(qr.account.bankBin).toBe(TREASURY_ACCOUNT.bankBin);
    expect(qr.account.accountNumber).toBe(TREASURY_ACCOUNT.accountNumber);
    expect(qr.account.holderName).toBe(TREASURY_ACCOUNT.accountHolder);
    expect(qr.payload.startsWith('00020101021238')).toBe(true);
    expect(qr.payload).toContain(`5408${18_000_000}`);
    expect(qr.payload.endsWith(qr.crc)).toBe(true);
    expect(qr.crc).toBe(crc16Ccitt(qr.payload.slice(0, -4)));
    expect(verifyCrc(qr.payload)).toBe(true);
    expect(verifyCrc(qr.payload.slice(0, -1) + '0')).toBe(false);
    expect(qr.normalizedRef).toBe('NP VI S01 01');
    expect(qr.qr.size).toBeGreaterThan(0);
    expect(qr.qr.modules).toHaveLength(qr.qr.size);

    const svg = render(<QrSvg matrix={qr.qr} label="QR" className="h-52 w-52" />);
    expect(svg).toContain('<svg');
    expect(svg).toContain('role="img"');
    expect(svg).toMatch(/<path d="M\d+ \d+h1v1h-1z/);

    const p2 = await dashboard(adapter, 'profile-02');
    const qr2 = await adapter.createPaymentQr('profile-02', 'VI-S02-01');
    expect(qr2.amount).toBe(400_000);
    expect(qr2.amount).toBeLessThanOrEqual(p2.violations.find(item => item.id === 'VI-S02-01')!.penalty.vnd_max!);
  });

  it('mức phạt và điểm hiển thị lấy từ catalog; biểu phạt NĐ 168 khớp catalog', async () => {
    const penalty = resolveCatalogPenalty('RED-LIGHT', 'car');
    const rule = PENALTY_RULES['RED-LIGHT'].car as typeof PENALTY_RULES['RED-LIGHT']['car'];
    expect(penalty.vnd_min).toBe((rule as { vnd_min: number }).vnd_min);
    expect(penalty.vnd_max).toBe((rule as { vnd_max: number }).vnd_max);
    expect(penalty.license_deduction_points).toBe((rule as { license_deduction_points: number }).license_deduction_points);
    expect(penalty.source).toBe((rule as { source: string }).source);
    expect(penaltyScheduleRows('car').length).toBeGreaterThanOrEqual(VIOLATION_CODES.length);
    const carCodes = new Set(penaltyScheduleRows('car').map(row => row.code));
    expect(carCodes.size).toBe(VIOLATION_CODES.length);
    for (const code of VIOLATION_CODES) expect(VIOLATION_LABELS[code]).toBeTruthy();

    const adapter = createSampleCitizenAdapter();
    const data = await dashboard(adapter, 'profile-01');
    const notified = data.violations.find(item => item.id === 'VI-S01-01')!;
    const detail = render(
      <ViolationDetail
        profileId="profile-01"
        violation={notified}
        complaints={[]}
        adapter={adapter}
        onData={() => {}}
        onBack={() => {}}
        onPaid={() => {}}
        onOpenReceipt={() => {}}
      />
    );
    expect(detail).toContain('18.000.000 đ – 20.000.000 đ');
    expect(detail).toContain('NĐ 168/2024 · Điều 6 · khoản 9 · điểm b');
    expect(detail).toContain('18.000.000 đ');
  });

  it('gắn/bỏ biển, khiếu nại và đánh dấu thông báo cập nhật đúng hồ sơ', async () => {
    const adapter = createSampleCitizenAdapter();
    await expect(
      adapter.bindPlate('profile-01', { plate: '59-A1 222.22', vehicle_class: 'motorbike', registration_code: '00000000' })
    ).rejects.toMatchObject({ code: 'PLATE_CODE' });
    await expect(
      adapter.bindPlate('profile-01', { plate: 'SAI-BIEN', vehicle_class: 'car', registration_code: '12345678' })
    ).rejects.toMatchObject({ code: 'PLATE_FORMAT' });

    const bound = await adapter.bindPlate('profile-01', {
      plate: '59-A1 222.22',
      vehicle_class: 'motorbike',
      registration_code: '46660612',
    });
    expect(bound.profile.plates.map(item => item.plate)).toContain('59-A1 222.22');
    await expect(
      adapter.bindPlate('profile-01', { plate: '59-A1 222.22', vehicle_class: 'motorbike', registration_code: '46660612' })
    ).rejects.toMatchObject({ code: 'PLATE_ALREADY_BOUND' });

    const unbound = await adapter.unbindPlate('profile-01', '59-A1 222.22');
    expect(unbound.profile.plates.map(item => item.plate)).not.toContain('59-A1 222.22');

    await expect(
      adapter.createComplaint('profile-01', { violation_id: 'VI-S01-02', kind: 'wrong_plate', reason: 'Không phải xe của tôi' })
    ).rejects.toMatchObject({ code: 'NOT_COMPLAINABLE' });

    const complained = await adapter.createComplaint('profile-01', {
      violation_id: 'VI-S01-01',
      kind: 'wrong_plate',
      reason: 'Không phải xe của tôi',
    });
    expect(complained.complaint.status).toBe('open');
    expect(complained.data.violations.find(item => item.id === 'VI-S01-01')?.status).toBe('disputed');
    expect(complained.data.counters.need_pay).toBe(0);
    expect(complained.data.complaints.some(item => item.id === complained.complaint.id)).toBe(true);

    const beforeRead = await dashboard(adapter, 'profile-01');
    const unreadIds = beforeRead.notifications.filter(item => !item.read_at).map(item => item.id);
    expect(unreadIds.length).toBeGreaterThan(0);
    const afterRead = await adapter.markNotificationsRead('profile-01', unreadIds);
    expect(afterRead.notifications.filter(item => !item.read_at)).toHaveLength(0);
  });

  it('giao diện chuyển VI/EN đầy đủ cho chuỗi mới và tra cứu không cần đăng nhập', () => {
    const lookup = render(<LookupPanel />);
    expect(lookup).toContain('Tra cứu vi phạm theo biển số');
    expect(lookup).toContain('Không cần đăng nhập.');
    expect(lookup).not.toContain('Tên đăng nhập');
    expect(lookup).not.toContain('Mã đăng ký xe');
    expect(lookup).not.toContain('Biển số của tôi');

    const adapter = createSampleCitizenAdapter();
    const enLookup = render(<LookupPanel />, 'en');
    expect(enLookup).toContain('Look up violations by plate');
    expect(enLookup).toContain('No sign-in required.');
    expect(enLookup).not.toContain('Không cần đăng nhập');
    expect(adapter).toBeDefined();
  });

  it('từ chối lỗi có mã khi hồ sơ không tồn tại', async () => {
    const adapter = createSampleCitizenAdapter();
    await expect(adapter.loadDashboard('khong-co')).rejects.toBeInstanceOf(CitizenDataError);
    await expect(adapter.loadDashboard('khong-co')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
