import { describe, expect, it } from 'vitest';
import { buildRouteGraph, effectiveDurationS, nearestGraphNode, planDetour, routeEdgeIds } from './routing';
import type { RouteGraphDoc } from './types';

// Đồ thị giả: A→D thẳng 1500 m bị kẹt nặng; lối A→B→D dài hơn 2000 m nhưng thoáng.
const DOC: RouteGraphDoc = {
  version: 'test',
  nodes: [
    { id: 'A', x: 0, z: 0, lon: 106.7, lat: 10.8 },
    { id: 'B', x: 500, z: 0, lon: 106.704, lat: 10.8 },
    { id: 'D', x: 1500, z: 0, lon: 106.713, lat: 10.8 },
    { id: 'HX-01', x: -251, z: -2440, lon: 106.7092, lat: 10.8011, name: 'Ngã tư Hàng Xanh' },
    { id: 'HX-02', x: 395, z: -2427, lon: 106.7151, lat: 10.801, name: 'Nguyễn Gia Trí × Điện Biên Phủ' }
  ],
  edges: [
    { id: '101', edge: 101, from: 'A', to: 'B', distanceM: 1000, name: 'Đường A-B', highway: 'primary' },
    { id: '102', edge: 102, from: 'B', to: 'D', distanceM: 1000, name: 'Đường B-D', highway: 'primary' },
    { id: '103', edge: 103, from: 'A', to: 'D', distanceM: 1500, name: 'Đường A-D', highway: 'trunk' }
  ]
};

describe('lộ trình né kẹt trên RouteProvider cục bộ', () => {
  it('tuyến né kẹt đi vòng khác tuyến ngắn nhất và báo phút tiết kiệm, CO₂', async () => {
    const levels = new Map<number, number>([[101, 0], [102, 0], [103, 1]]);
    const plan = await planDetour({ graphDoc: DOC, levels, from: 'A', to: 'D', mode: 'car' });
    expect(plan.found).toBe(true);
    expect(plan.differs).toBe(true);
    expect(routeEdgeIds(plan.shortest)).toEqual([103]);
    expect(routeEdgeIds(plan.detour)).toEqual([101, 102]);
    // Tuyến ngắn nhất 1500 m = 180 s nhưng kẹt nặng: hiệu dụng 180 × 4 = 720 s = 12 phút.
    expect(plan.shortestMinutes).toBe(12);
    // Tuyến né kẹt 2000 m = 240 s = 4 phút.
    expect(plan.detourMinutes).toBe(4);
    expect(plan.savedMinutes).toBe(8);
    // CO₂: tuyến né kẹt dài hơn 500 m nên phát thải thêm 60 g.
    expect(plan.co2DeltaGrams).toBe(60);
    expect(plan.shortestDistanceM).toBe(1500);
    expect(plan.detourDistanceM).toBe(2000);
  });

  it('khi không có kẹt hai tuyến trùng nhau, tiết kiệm 0', async () => {
    const levels = new Map<number, number>([[101, 0], [102, 0], [103, 0]]);
    const plan = await planDetour({ graphDoc: DOC, levels, from: 'A', to: 'D' });
    expect(plan.found).toBe(true);
    expect(plan.differs).toBe(false);
    expect(plan.savedMinutes).toBe(0);
    expect(plan.co2DeltaGrams).toBe(0);
  });

  it('điểm đi trùng điểm đến trả tuyến rỗng 0 phút, 0 CO₂', async () => {
    const plan = await planDetour({ graphDoc: DOC, levels: new Map(), from: 'B', to: 'B' });
    expect(plan.found).toBe(true);
    expect(plan.differs).toBe(false);
    expect(plan.detour.segments).toEqual([]);
    expect(plan.shortest.segments).toEqual([]);
    expect(plan.detourMinutes).toBe(0);
    expect(plan.savedMinutes).toBe(0);
    expect(plan.co2DeltaGrams).toBe(0);
    expect(plan.detour.co2Grams).toBe(0);
  });

  it('điểm không có trong đồ thị trả found=false kèm lý do', async () => {
    const plan = await planDetour({ graphDoc: DOC, levels: new Map(), from: 'A', to: 'KHONG-CO' });
    expect(plan.found).toBe(false);
    expect(plan.reason).toBe('UNKNOWN_NODE');
  });

  it('buildRouteGraph gắn đúng id cạnh và mật độ', () => {
    const graph = buildRouteGraph(DOC, new Map([[103, 0.9]]));
    const edges = graph.edges ?? [];
    expect(edges).toHaveLength(3);
    expect(edges.find(edge => edge.id === '103')?.density).toBe(0.9);
    expect(edges.find(edge => edge.id === '101')?.density).toBe(0);
  });

  it('effectiveDurationS cộng phạt mật độ', () => {
    const plan = { segments: [{ edgeId: '103', from: 'A', to: 'D', distanceM: 1500, durationS: 180, density: 1 }] };
    expect(effectiveDurationS(plan as never)).toBe(720);
  });

  it('bấm xa vùng đường vẫn ánh xạ về nút gần nhất, ưu tiên nút giao', () => {
    expect(nearestGraphNode(DOC.nodes, 400, -2430)?.id).toBe('HX-02');
    expect(nearestGraphNode(DOC.nodes, -250, -2441)?.id).toBe('HX-01');
    // Bấm ở rất xa vùng đường: vẫn trả về một nút có thật (không null, không lỗi).
    expect(nearestGraphNode(DOC.nodes, 100000, 100000)?.id).toBe('D');
    expect(nearestGraphNode([], 0, 0)).toBeNull();
  });
});
