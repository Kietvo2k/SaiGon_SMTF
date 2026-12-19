import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { I18nProvider } from '@/i18n';
import { threeDFocusHref } from '@/shared/map/links';
import { planDetour } from '@/shared/map/routing';
import type { ForecastResult, JunctionView, RouteGraphDoc } from '@/shared/map/types';
import { CongestionAlerts } from './CongestionAlerts';
import { JunctionDetail } from './JunctionDetail';
import { MapPage } from './MapPage';
import { RouteSummary } from './RouteSummary';

const GRAPH: RouteGraphDoc = {
  version: 'test',
  nodes: [
    { id: 'HX-01', x: -251, z: -2440, lon: 106.709, lat: 10.801, name: 'Ngã tư Hàng Xanh', junctionId: 'HX-01' },
    { id: 'HX-06', x: -14, z: -2453, lon: 106.7114, lat: 10.8012, name: 'Hàng Xanh × Xô Viết Nghệ Tĩnh', junctionId: 'HX-06' }
  ],
  edges: [
    { id: '201', edge: 201, from: 'HX-01', to: 'B', distanceM: 1000, name: 'Đường vòng', highway: 'primary' },
    { id: '202', edge: 202, from: 'B', to: 'HX-06', distanceM: 1000, name: 'Đường vòng 2', highway: 'primary' },
    { id: '203', edge: 203, from: 'HX-01', to: 'HX-06', distanceM: 1500, name: 'Đường thẳng', highway: 'trunk' }
  ]
};

const JUNCTION: JunctionView = {
  id: 'HX-01',
  name: 'Cầu vượt Hàng Xanh × Điện Biên Phủ',
  shortName: 'Ngã tư Hàng Xanh',
  clusterId: 'HX-C1',
  x: -251,
  z: -2440,
  lat: 10.8011,
  lng: 106.7092,
  cameraIds: ['CAM-HX-001'],
  cameras: [
    {
      id: 'CAM-HX-001',
      junctionId: 'HX-01',
      label: 'Cầu vượt Hàng Xanh × Điện Biên Phủ · hướng Điện Biên Phủ',
      x: -223,
      z: -2461,
      lat: 10.8013,
      lng: 106.7095
    }
  ]
};

const FORECAST: ForecastResult = {
  hour: 8,
  horizonsMin: [15, 30, 60],
  ranked: [
    {
      junctionId: 'HX-01', junctionName: 'Ngã tư Hàng Xanh', horizonMin: 15,
      level: 0.8, prob: 0.73, reliability: 0.79, band: 4, levelLabel: 'Kẹt nặng', roadName: 'Điện Biên Phủ'
    },
    {
      junctionId: 'HX-01', junctionName: 'Ngã tư Hàng Xanh', horizonMin: 30,
      level: 0.8, prob: 0.73, reliability: 0.675, band: 4, levelLabel: 'Kẹt nặng', roadName: 'Điện Biên Phủ'
    },
    {
      junctionId: 'HX-01', junctionName: 'Ngã tư Hàng Xanh', horizonMin: 60,
      level: 0.8, prob: 0.73, reliability: 0.6, band: 4, levelLabel: 'Kẹt nặng', roadName: 'Điện Biên Phủ'
    }
  ],
  alerts: []
};

describe('trang bản đồ công dân', () => {
  it('render khung trang, chú giải và ba mốc cảnh báo', () => {
    const html = renderToStaticMarkup(
      <I18nProvider initialLang="vi">
        <MemoryRouter initialEntries={['/citizen/map']}>
          <MapPage />
        </MemoryRouter>
      </I18nProvider>
    );
    expect(html).toContain('Bản đồ nhiệt, dự báo và né kẹt khu Bắc');
    expect(html).toContain('data-testid="map-canvas"');
    expect(html).toContain('Điểm đi và điểm đến');
    expect(html).toContain('Chọn điểm đi trên bản đồ');
    expect(html).toContain('Chọn điểm đến trên bản đồ');
    expect(html).toContain('Cảnh báo kẹt +15/+30/+60 phút');
    expect(html).toContain('Chú giải mức nhiệt');
    expect(html).toContain('OpenStreetMap');
  });

  it('chọn tuyến: tuyến né kẹt khác tuyến ngắn nhất, hiện phút tiết kiệm và CO₂', async () => {
    const plan = await planDetour({
      graphDoc: GRAPH,
      levels: new Map([[201, 0], [202, 0], [203, 1]]),
      from: 'HX-01',
      to: 'HX-06'
    });
    const html = renderToStaticMarkup(
      <RouteSummary plan={plan} fromLabel="Ngã tư Hàng Xanh" toLabel="Hàng Xanh × Xô Viết Nghệ Tĩnh" />
    );
    expect(html).toContain('Khác tuyến ngắn nhất');
    expect(html).toContain('Phút tiết kiệm');
    expect(html).toContain('8 phút');
    expect(html).toContain('CO₂ so với tuyến ngắn nhất');
    expect(html).toContain('Phát thải thêm 60 g CO₂');
    expect(html).toContain('Tuyến né kẹt');
    expect(html).toContain('Tuyến ngắn nhất');
  });

  it('chọn cùng một nút: tuyến rỗng 0 phút, 0 CO₂', async () => {
    const plan = await planDetour({ graphDoc: GRAPH, levels: new Map(), from: 'HX-01', to: 'HX-01' });
    const html = renderToStaticMarkup(<RouteSummary plan={plan} />);
    expect(html).toContain('Điểm đi trùng điểm đến: 0 phút, 0 g CO₂.');
  });

  it('cảnh báo kẹt hiển thị top nút cho từng mốc +15/+30/+60', () => {
    const html = renderToStaticMarkup(
      <CongestionAlerts forecast={FORECAST} onSelectJunction={() => {}} selectedJunctionId="HX-01" />
    );
    expect(html).toContain('Cảnh báo kẹt +15/+30/+60 phút');
    expect(html).toContain('+15 phút');
    expect(html).toContain('+30 phút');
    expect(html).toContain('+60 phút');
    expect(html).toContain('Ngã tư Hàng Xanh');
    expect(html).toContain('Kẹt nặng');
  });

  it('chi tiết nút giao có nút Xem trên 3D mở /3d?focus=<ID>', () => {
    expect(threeDFocusHref('HX-01')).toBe('/3d?focus=HX-01');
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <JunctionDetail junction={JUNCTION} />
      </MemoryRouter>
    );
    expect(html).toContain('Xem trên 3D');
    expect(html).toContain('href="/3d?focus=HX-01"');
    expect(html).toContain('CAM-HX-001');
    expect(html).toContain('Cầu vượt Hàng Xanh × Điện Biên Phủ');
  });
});
