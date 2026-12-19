import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import { I18nProvider } from '../i18n';
import { LandingRoute } from '../routes/landing';
import { CitizenRoute } from '../routes/citizen';
import { OfficerRoute } from '../routes/officer';
import { AdminRoute } from '../routes/admin';
import { ThreeDRoute } from '../routes/three-d';
import { AppShell } from '../routes/root';
import { NotFoundRoute } from '../routes/not-found';
import { routes } from './router';

function renderAt(path: string, element: JSX.Element) {
  return renderToStaticMarkup(
    <I18nProvider initialLang="vi">
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="*" element={element} />
          </Route>
        </Routes>
      </MemoryRouter>
    </I18nProvider>
  );
}

describe('router SPA', () => {
  it('cấu hình đủ tuyến /, /citizen/*, /officer/*, /admin/*, /3d và đều lazy-load', () => {
    const root = routes[0];
    expect(root.path).toBe('/');
    expect(typeof root.lazy).toBe('function');
    const children = root.children ?? [];
    const paths = children.map(child => child.path ?? '(index)');
    expect(paths).toEqual(['(index)', 'citizen/map', 'citizen/*', 'officer/*', 'admin/*', '3d', '*']);
    for (const child of children) expect(typeof child.lazy).toBe('function');
  });

  it('mỗi route lazy trả về component hợp lệ', async () => {
    const rootModule = await (routes[0].lazy as () => Promise<Record<string, unknown>>)();
    expect(typeof rootModule.Component).toBe('function');
    for (const child of routes[0].children ?? []) {
      const mod = await (child.lazy as () => Promise<Record<string, unknown>>)();
      expect(typeof mod.Component).toBe('function');
    }
  });

  it('render khung và từng route không lỗi', () => {
    const home = renderAt('/', <LandingRoute />);
    expect(home).toContain('SaiGon SMTF · Trung tâm điều hành giao thông khu Bắc');
    expect(home).toContain('Chọn lối vào phù hợp');

    const citizen = renderAt('/citizen', <CitizenRoute />);
    expect(citizen).toContain('Tra cứu vi phạm');

    const officer = renderAt('/officer', <OfficerRoute />);
    expect(officer.length).toBeGreaterThan(100);

    const admin = renderAt('/admin', <AdminRoute />);
    expect(admin).toContain('Quản trị hệ thống');

    const threeD = renderAt('/3d', <ThreeDRoute />);
    expect(threeD).toContain('Bản đồ 3D khu Bắc');
    expect(threeD).toContain('Mở tab mới');

    const missing = renderAt('/khong-ton-tai', <NotFoundRoute />);
    expect(missing).toContain('Không tìm thấy trang');
  });

  it('khung có điều hướng theo vai trò, nút VI/EN và nút sáng/tối', () => {
    const html = renderAt('/', <LandingRoute />);
    expect(html).toContain('Công dân');
    expect(html).toContain('Cán bộ');
    expect(html).toContain('Quản trị');
    expect(html).toContain('Bản đồ 3D');
    expect(html).toContain('href="/citizen"');
    expect(html).toContain('href="/officer"');
    expect(html).toContain('href="/admin"');
    expect(html).toContain('href="/3d"');
    expect(html).toContain('aria-label="Chuyển giao diện sang tiếng Anh"');
    expect(html).toContain('aria-label="Chuyển sang chế độ tối"');
  });
});
