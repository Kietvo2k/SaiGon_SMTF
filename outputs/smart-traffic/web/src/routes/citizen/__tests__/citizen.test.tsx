import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { I18nProvider } from '@/i18n';
import {
  PENALTY_RULES,
  TREASURY_ACCOUNT,
  VIOLATION_CODES,
  VIOLATION_LABELS,
} from '../../../../../../../shared/gen/catalog';
import { summarizeCounters } from '@smtf/shared/rules';
import {
  CitizenDataError,
  createSampleCitizenAdapter,
  penaltyScheduleRows,
  resetSampleCitizenStore,
  resolveCatalogPenalty,
  type CitizenDashboardData,
  type CitizenViolation,
} from '@/data/citizen';
import { crc16Ccitt, verifyCrc } from '../../../../../../../shared/ports/payment-qr.ts';
import { Counters } from '../Counters';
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

function effectiveTotal(violations: readonly CitizenViolation[]): number {
  const effective = new Set(['confirmed', 'notified', 'paid', 'appealed', 'upheld']);
  return violations
    .filter(item => effective.has(item.status))
    .reduce((sum, item) => sum + (item.penalty.verified ? item.penalty.vnd_min ?? 0 : 0), 0);
}

async function dashboard(adapter: ReturnType<typeof createSampleCitizenAdapter>, profileId: string) {
  return adapter.loadDashboard(profileId);
}

describe('M3-COUNTERS — bộ đếm web dùng chung shared/rules, nhãn và nút nộp', () => {
  beforeEach(() => {
    resetSampleCitizenStore();
  });

  it('bộ đếm web bằng đúng shared/rules trên cùng dữ liệu mẫu của cả 3 hồ sơ', async () => {
    const adapter = createSampleCitizenAdapter();
    const profiles = await adapter.listProfiles();
    expect(profiles.map(item => item.id)).toEqual(['profile-01', 'profile-02', 'profile-03']);

    for (const summary of profiles) {
      const data = await dashboard(adapter, summary.id);
      expect(data.counters).toEqual(summarizeCounters(data.violations));
      expect(data.counters.completed).toBe(
        data.violations.filter(item => ['paid', 'dismissed', 'cancelled'].includes(item.status)).length
      );
      expect(data.payments).toHaveLength(data.violations.filter(item => item.status === 'paid').length);
    }

    const p1 = await dashboard(adapter, 'profile-01');
    expect(p1.counters).toMatchObject({
      due: 1,
      pendingReview: 1,
      completed: 2,
      totalAmount: 24_000_000,
      dueAmount: 18_000_000,
      paidAmount: 4_000_000,
      licensePointsUsed: 8,
      licensePointsRemaining: 4,
    });

    const p2 = await dashboard(adapter, 'profile-02');
    expect(p2.counters).toMatchObject({
      due: 2,
      pendingReview: 0,
      completed: 2,
      totalAmount: 10_600_000,
      dueAmount: 600_000,
      paidAmount: 8_000_000,
      licensePointsUsed: 8,
      licensePointsRemaining: 4,
    });

    const p3 = await dashboard(adapter, 'profile-03');
    expect(p3.counters).toMatchObject({
      due: 1,
      pendingReview: 1,
      completed: 1,
      totalAmount: 16_000_000,
      dueAmount: 4_000_000,
      paidAmount: 0,
      licensePointsUsed: 10,
      licensePointsRemaining: 2,
    });

    for (const data of [p1, p2, p3]) {
      expect(data.counters.totalAmount).toBe(effectiveTotal(data.violations));
      expect(data.counters.dueAmount).toBe(data.violations.filter(item => item.status === 'notified').reduce(
        (sum, item) => sum + (item.penalty.verified ? item.penalty.vnd_min ?? 0 : 0),
        0
      ));
    }
  });

  it('vi phạm cancelled hoặc dismissed không vào tổng tiền', async () => {
    const counters = summarizeCounters([
      { status: 'cancelled', violation_code: 'RED-LIGHT', vehicle_class: 'car', fine_vnd: 18_000_000 },
      { status: 'dismissed', violation_code: 'RED-LIGHT', vehicle_class: 'car', fine_vnd: 18_000_000 },
      { status: 'notified', violation_code: 'RED-LIGHT', vehicle_class: 'car', fine_vnd: 18_000_000 },
    ]);
    expect(counters.totalAmount).toBe(18_000_000);
    expect(counters.dueAmount).toBe(18_000_000);
    expect(counters.due).toBe(1);

    const adapter = createSampleCitizenAdapter();
    const p1 = await dashboard(adapter, 'profile-01');
    expect(p1.violations.find(item => item.id === 'VI-S01-05')?.status).toBe('dismissed');
    expect(p1.violations.find(item => item.id === 'VI-S01-05')?.penalty.vnd_min).toBe(4_000_000);
    // 18M (RED-LIGHT) + 4M (PARK paid) + 2M (WRONG-TURN confirmed); không cộng 4M của PHONE đã gỡ.
    expect(p1.counters.totalAmount).toBe(24_000_000);
    expect(p1.counters.totalAmount).not.toBe(28_000_000);
  });

  it('nhãn Tổng tiền, Cần nộp, Hoàn tất đúng nghĩa và chuyển VI/EN', async () => {
    const adapter = createSampleCitizenAdapter();
    const p1 = await dashboard(adapter, 'profile-01');
    const vi = render(<Counters counters={p1.counters} receipts={p1.payments.length} />);
    expect(vi).toContain('Tổng tiền');
    expect(vi).toContain('24.000.000 đ');
    expect(vi).toContain('Tổng phạt của vi phạm còn hiệu lực');
    expect(vi).toContain('Cần nộp');
    expect(vi).toContain('Số tiền cần nộp: 18.000.000 đ');
    expect(vi).toContain('Hoàn tất');
    expect(vi).toContain('Số biên lai đã phát hành');
    expect(vi).toContain('data-testid="counter-completed">1<');
    expect(vi).toContain('data-testid="counter-need-pay">1<');

    const en = render(<Counters counters={p1.counters} receipts={p1.payments.length} />, 'en');
    expect(en).toContain('Total amount');
    expect(en).toContain('Total fines for effective violations');
    expect(en).toContain('Amount due: 18.000.000 đ');
    expect(en).toContain('Receipts issued');
  });

  it('hồ sơ mẫu có vi phạm notified đã xác minh: nút Nộp phạt VietQR và QR có CRC đúng', async () => {
    const adapter = createSampleCitizenAdapter();
    for (const profileId of ['profile-01', 'profile-02', 'profile-03']) {
      const data = await dashboard(adapter, profileId);
      const notified = data.violations.filter(item => item.status === 'notified');
      expect(notified.length).toBeGreaterThan(0);
      const verified = notified.filter(item => item.penalty.verified === true && item.can_pay);
      expect(verified.length).toBeGreaterThan(0);

      const home = render(
        <DashboardContent
          profileId={profileId}
          data={data}
          adapter={adapter}
          onData={() => {}}
          sampleMode
        />
      );
      for (const violation of verified) {
        expect(home).toContain(`data-testid="pay-${violation.id}"`);
        const detail = render(
          <ViolationDetail
            profileId={profileId}
            violation={violation}
            complaints={[]}
            adapter={adapter}
            onData={() => {}}
            onBack={() => {}}
            onPaid={() => {}}
            onOpenReceipt={() => {}}
          />
        );
        expect(detail).toContain('Nộp phạt VietQR');
        const qr = await adapter.createPaymentQr(profileId, violation.id);
        expect(qr.crc).toBe(crc16Ccitt(qr.payload.slice(0, -4)));
        expect(qr.payload.endsWith(qr.crc)).toBe(true);
        expect(verifyCrc(qr.payload)).toBe(true);
        const tampered = qr.payload.slice(0, -1) + (qr.payload.endsWith('0') ? '1' : '0');
        expect(verifyCrc(tampered)).toBe(false);
        expect(verifyCrc(qr.payload)).toBe(true);
      }
    }
  });

  it('đổi hồ sơ mẫu thì điểm GPLX /12, bộ đếm và biên lai đổi theo', async () => {
    const adapter = createSampleCitizenAdapter();
    const p1 = await dashboard(adapter, 'profile-01');
    const p2 = await dashboard(adapter, 'profile-02');
    const p3 = await dashboard(adapter, 'profile-03');

    expect([p1.counters.licensePointsRemaining, p2.counters.licensePointsRemaining, p3.counters.licensePointsRemaining]).toEqual([4, 4, 2]);
    expect([p1.counters.due, p2.counters.due, p3.counters.due]).toEqual([1, 2, 1]);
    expect([p1.payments.length, p2.payments.length, p3.payments.length]).toEqual([1, 2, 0]);
    expect([p1.counters.totalAmount, p2.counters.totalAmount, p3.counters.totalAmount]).toEqual([24_000_000, 10_600_000, 16_000_000]);
    expect([p1.counters.dueAmount, p2.counters.dueAmount, p3.counters.dueAmount]).toEqual([18_000_000, 600_000, 4_000_000]);
    expect(new Set([p1.profile.full_name, p2.profile.full_name, p3.profile.full_name]).size).toBe(3);

    const html1 = render(<ProfileCard profile={p1.profile} counters={p1.counters} sampleIndex={1} />);
    const html2 = render(<ProfileCard profile={p2.profile} counters={p2.counters} sampleIndex={2} />);
    const html3 = render(<ProfileCard profile={p3.profile} counters={p3.counters} sampleIndex={3} />);
    expect(html1).toContain('4/12');
    expect(html2).toContain('4/12');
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
    expect(home).toContain('Nộp phạt VietQR');
    expect(home).not.toContain(`data-testid="pay-${needsReview.id}"`);
    expect(home).not.toContain(`data-testid="pay-${confirmed.id}"`);
    expect(home).toContain('data-testid="pay-VI-S01-01"');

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
      expect(data.counters.completed).toBe(summarizeCounters(data.violations).completed);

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
    expect(result.data.counters.completed).toBe(summarizeCounters(result.data.violations).completed);
    expect(result.data.counters.due).toBe(0);
    expect(result.data.counters.dueAmount).toBe(0);
    expect(result.data.counters.totalAmount).toBe(24_000_000);
    expect(result.data.counters.licensePointsRemaining).toBe(4);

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
    expect(complained.data.counters.due).toBe(0);
    expect(complained.data.counters.dueAmount).toBe(0);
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
