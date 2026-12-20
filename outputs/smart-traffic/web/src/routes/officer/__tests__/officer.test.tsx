import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { I18nProvider } from '@/i18n';
import {
  OfficerDataError,
  allowedViolationActions,
  createAdminPort,
  createLocalOfficerAdapter,
  createSampleOfficerAdapter,
  officerTabsForRole,
  registerOfficerApplication,
  resetOfficerRegistry,
  resetSampleOfficerStore,
  type OfficerAccount
} from '@/data/officer';
import type { OfficerViolation } from '@/lib/types';
import { TransitionActions } from '../ViolationsPanel';
import { StatsContent } from '../StatsPanel';
import { RegistrationStatusScreen } from '../OfficerAuth';
import { PendingOfficersTable } from '../../admin/AdminApp';
import { PolicyPage } from '../PolicyPage';

function render(node: JSX.Element, lang: 'vi' | 'en' = 'vi'): string {
  return renderToStaticMarkup(
    <I18nProvider initialLang={lang}>
      <MemoryRouter>{node}</MemoryRouter>
    </I18nProvider>
  );
}

function actionList(html: string): string[] {
  return [...html.matchAll(/data-action="([^"]+)"/g)].map(match => match[1]);
}

function vnDateKey(iso: string): string {
  const shifted = new Date(Date.parse(iso) + 7 * 3600 * 1000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

async function allSampleViolations(): Promise<OfficerViolation[]> {
  const adapter = createSampleOfficerAdapter();
  const result = await adapter.listViolations({ status: 'all', pageSize: 1000 });
  return result.items;
}

describe('M3-OFFICER — chuyển trạng thái vi phạm theo vòng đời', () => {
  beforeEach(() => {
    resetSampleOfficerStore();
    resetOfficerRegistry();
  });

  it('chỉ hiện nút hợp lệ theo vòng đời, không hiện nút cho paid/dismissed/notified', async () => {
    const violations = await allSampleViolations();
    const needsReview = violations.find(item => item.status === 'needs_review')!;
    const confirmed = violations.find(item => item.status === 'confirmed')!;
    const paid = violations.find(item => item.status === 'paid')!;
    const dismissed = violations.find(item => item.status === 'dismissed')!;
    const notified = violations.find(item => item.status === 'notified')!;

    const reviewHtml = render(<TransitionActions violation={needsReview} onAction={() => {}} />);
    expect(actionList(reviewHtml)).toEqual(['confirm', 'dismiss']);
    expect(reviewHtml).toContain('Xác nhận');
    expect(reviewHtml).toContain('Bác / Gỡ');
    expect(reviewHtml).not.toContain('Gửi thông báo');

    const confirmedHtml = render(<TransitionActions violation={confirmed} onAction={() => {}} />);
    expect(actionList(confirmedHtml)).toEqual(['notify', 'dismiss']);

    for (const terminal of [paid, dismissed, notified]) {
      const html = render(<TransitionActions violation={terminal} onAction={() => {}} />);
      expect(actionList(html)).toEqual([]);
      expect(html).not.toContain('Xác nhận');
      expect(html).not.toContain('Gửi thông báo');
      expect(allowedViolationActions(terminal.status)).toEqual([]);
    }

    const enHtml = render(<TransitionActions violation={needsReview} onAction={() => {}} />, 'en');
    expect(enHtml).toContain('Confirm');
    expect(enHtml).toContain('Dismiss');
    expect(enHtml).not.toContain('Send notice');
  });

  it('adapter chặn chuyển trạng thái sai vòng đời (paid -> confirmed) và cho phép needs_review -> confirmed', async () => {
    const adapter = createSampleOfficerAdapter();
    const violations = await allSampleViolations();
    const paid = violations.find(item => item.status === 'paid')!;
    const needsReview = violations.find(item => item.status === 'needs_review')!;

    await expect(
      adapter.transitionViolation(paid.id, 'confirm', { fromStatus: 'paid' })
    ).rejects.toMatchObject({ code: 'INVALID_TRANSITION' });
    await expect(
      adapter.transitionViolation(paid.id, 'notify', { fromStatus: 'paid' })
    ).rejects.toBeInstanceOf(OfficerDataError);

    const afterPaid = await adapter.listViolations({ status: 'paid', pageSize: 100 });
    expect(afterPaid.items.some(item => item.id === paid.id)).toBe(true);

    const result = await adapter.transitionViolation(needsReview.id, 'confirm', { fromStatus: 'needs_review' });
    expect(result.status).toBe('confirmed');
    const confirmed = await adapter.listViolations({ status: 'confirmed', pageSize: 100 });
    expect(confirmed.items.find(item => item.id === needsReview.id)?.status).toBe('confirmed');
  });
});

describe('M3-OFFICER — đăng ký cán bộ, admin duyệt và vai trò đổi', () => {
  beforeEach(() => {
    resetOfficerRegistry();
    resetSampleOfficerStore();
  });

  it('đăng ký kèm số định danh mẫu vào trạng thái Chờ duyệt; admin duyệt thì vai trò đổi thành cán bộ', async () => {
    const admin = createAdminPort();
    const before = await admin.listOfficerApplications();
    expect(before.some(item => item.status === 'pending')).toBe(true);

    const application = registerOfficerApplication({
      username: 'le.thi.moi',
      password: 'matkhau-du-8-ky-tu',
      displayName: 'Lê Thị Mới',
      email: 'le.thi.moi@example.test',
      sampleIdNumber: '079088009999'
    });
    expect(application.status).toBe('pending');
    expect(application.role).toBe('citizen');
    expect(application.sampleIdNumber).toBe('079088009999');

    const pendingList = await admin.listOfficerApplications();
    expect(pendingList.some(item => item.uid === application.uid && item.status === 'pending')).toBe(true);

    const local = createLocalOfficerAdapter(application.uid);
    const beforeAccount = await local.getMe();
    expect(beforeAccount.status).toBe('pending');
    expect(beforeAccount.role).toBe('citizen');
    expect(officerTabsForRole(beforeAccount.role)).toEqual([]);

    const pendingHtml = render(
      <RegistrationStatusScreen account={beforeAccount} onCheck={() => {}} onSignOut={() => {}} />
    );
    expect(pendingHtml).toContain('Chờ duyệt');
    expect(pendingHtml).toContain('Lê Thị Mới');
    expect(pendingHtml).toContain('079088009999');

    const tableHtml = render(
      <PendingOfficersTable
        applications={pendingList.filter(item => item.uid === application.uid)}
        busyUid={null}
        onDecision={() => {}}
      />
    );
    expect(tableHtml).toContain('Duyệt');
    expect(tableHtml).toContain('Từ chối');
    expect(tableHtml).toContain('Chờ duyệt');

    const approved = await admin.decideOfficerApplication(application.uid, 'approve');
    expect(approved.status).toBe('approved');
    expect(approved.role).toBe('officer');

    const afterAccount = await local.getMe();
    expect(afterAccount.status).toBe('active');
    expect(afterAccount.role).toBe('officer');
    expect(officerTabsForRole(afterAccount.role)).toContain('violations');
    expect(officerTabsForRole(afterAccount.role)).not.toContain('audit');
  });

  it('admin từ chối thì vai trò giữ nguyên công dân; số định danh sai bị chặn', async () => {
    const admin = createAdminPort();
    const application = registerOfficerApplication({
      username: 'nguyen.van.cho',
      password: 'matkhau-du-8-ky-tu',
      displayName: 'Nguyễn Văn Chờ',
      sampleIdNumber: '079088008888'
    });
    const rejected = await admin.decideOfficerApplication(application.uid, 'reject');
    expect(rejected.status).toBe('rejected');
    expect(rejected.role).toBe('citizen');

    const local = createLocalOfficerAdapter(application.uid);
    const account = await local.getMe();
    expect(account.status).toBe('rejected');
    expect(account.role).toBe('citizen');
    expect(officerTabsForRole(account.role)).toEqual([]);

    const rejectedHtml = render(
      <RegistrationStatusScreen account={account} onCheck={() => {}} onSignOut={() => {}} />
    );
    expect(rejectedHtml).toContain('Đăng ký đã bị từ chối');

    expect(() =>
      registerOfficerApplication({
        username: 'sai.dinh.danh',
        password: 'matkhau-du-8-ky-tu',
        displayName: 'Người Số Sai',
        sampleIdNumber: '12ab'
      })
    ).toThrowError(expect.objectContaining({ code: 'SAMPLE_ID_FORMAT' }));

    expect(() =>
      registerOfficerApplication({
        username: 'nguyen.van.cho',
        password: 'matkhau-du-8-ky-tu',
        displayName: 'Trùng Tên',
        sampleIdNumber: '079088007777'
      })
    ).toThrowError(expect.objectContaining({ code: 'DUPLICATE_USERNAME' }));
  });

  it('màn đăng ký có nút SOS 115 dạng tel:115 và liên kết chính sách dữ liệu', () => {
    const html = render(
      <RegistrationStatusScreen
        account={{ uid: 'x', username: 'x', displayName: 'X', role: 'citizen', status: 'pending' } as OfficerAccount}
        onCheck={() => {}}
        onSignOut={() => {}}
      />
    );
    expect(html).toContain('href="tel:115"');
    expect(html).toContain('SOS 115');
    expect(html).toContain('/officer/policy');
  });
});

describe('M3-OFFICER — thống kê khớp danh sách vi phạm', () => {
  beforeEach(() => {
    resetSampleOfficerStore();
    resetOfficerRegistry();
  });

  it('tổng, theo trạng thái, theo mã, theo nút và theo giờ đều khớp danh sách và khớp bộ lọc ngày', async () => {
    const adapter = createSampleOfficerAdapter();
    const list = await adapter.listViolations({ status: 'all', pageSize: 1000 });
    const stats = await adapter.getStats({});

    expect(stats.total).toBe(list.total);
    expect(stats.total).toBe(list.items.length);

    const expectedStatus = new Map<string, number>();
    const expectedCode = new Map<string, number>();
    const expectedNode = new Map<string, number>();
    const expectedHour = new Array<number>(24).fill(0);
    for (const item of list.items) {
      expectedStatus.set(item.status, (expectedStatus.get(item.status) ?? 0) + 1);
      expectedCode.set(item.violation_code, (expectedCode.get(item.violation_code) ?? 0) + 1);
      expectedNode.set(item.node_id, (expectedNode.get(item.node_id) ?? 0) + 1);
      const shifted = new Date(Date.parse(item.occurred_at) + 7 * 3600 * 1000);
      expectedHour[shifted.getUTCHours()] += 1;
    }

    expect(Object.fromEntries(stats.by_status.map(row => [row.status, row.count]))).toEqual(Object.fromEntries(expectedStatus));
    expect(Object.fromEntries(stats.by_code.map(row => [row.violation_code, row.count]))).toEqual(Object.fromEntries(expectedCode));
    expect(Object.fromEntries(stats.by_node.map(row => [row.node_id, row.count]))).toEqual(Object.fromEntries(expectedNode));
    expect(stats.by_hour).toHaveLength(24);
    expect(stats.by_hour.map(row => row.hour)).toEqual(Array.from({ length: 24 }, (_, hour) => hour));
    expect(stats.by_hour.map(row => row.count)).toEqual(expectedHour);
    expect(stats.by_status.reduce((sum, row) => sum + row.count, 0)).toBe(stats.total);
    expect(stats.by_hour.reduce((sum, row) => sum + row.count, 0)).toBe(stats.total);

    const filtered = await adapter.getStats({ from: '2026-12-19', to: '2026-12-19' });
    const expected19 = list.items.filter(item => vnDateKey(item.occurred_at) === '2026-12-19');
    expect(filtered.total).toBe(expected19.length);
    expect(filtered.total).toBeGreaterThan(0);
    expect(filtered.total).toBeLessThan(stats.total);
    expect(filtered.by_code.reduce((sum, row) => sum + row.count, 0)).toBe(filtered.total);

    const html = render(<StatsContent stats={stats} />);
    expect(html).toContain(`Tổng số vi phạm: ${stats.total}`);
    expect(html).toContain('Cần xác minh');
    expect(html).toContain('Vi phạm theo giờ trong ngày');
  });
});

describe('M3-OFFICER — i18n và chính sách dữ liệu NĐ 13', () => {
  it('trang chính sách có đủ VI/EN và nội dung dữ liệu mẫu, không gửi ảnh ra ngoài, quyền chủ thể dữ liệu', () => {
    const vi = render(<PolicyPage backTo="/officer" />, 'vi');
    expect(vi).toContain('Chính sách dữ liệu theo NĐ 13/2023/NĐ-CP');
    expect(vi).toContain('Dữ liệu mẫu');
    expect(vi).toContain('Không gửi ảnh hoặc dữ liệu cá nhân ra ngoài');
    expect(vi).toContain('Quyền của chủ thể dữ liệu');
    expect(vi).toContain('Được truy cập, xem và yêu cầu chỉnh sửa dữ liệu.');
    expect(vi).toContain('href="/officer"');

    const en = render(<PolicyPage backTo="/officer" />, 'en');
    expect(en).toContain('Data policy under Decree 13/2023/ND-CP');
    expect(en).toContain('Sample data');
    expect(en).toContain('Data subject rights');
  });
});
