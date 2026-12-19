// Test hợp đồng cho RouteProvider. Nhóm B gọi runContractTests(adapter) với adapter của họ.
// Fixture và phép kiểm viết độc lập với thuật toán của bản cục bộ.

import assert from 'node:assert/strict';
import type { RouteGraph, RouteProvider, RouteResult } from './route.ts';

/** Đồ thị mẫu: A→D có hai lối rẻ và một đoạn thẳng bị kẹt nặng; X, Y tách rời không có đường. */
export const ROUTE_CONTRACT_GRAPH: RouteGraph = {
  nodes: {
    A: { name: 'Nút A' },
    B: { name: 'Nút B' },
    C: { name: 'Nút C' },
    D: { name: 'Nút D' },
    X: { name: 'Nút X tách rời' },
    Y: { name: 'Nút Y tách rời' },
  },
  edges: [
    { id: 'e-ab', from: 'A', to: 'B', distanceM: 1000, durationS: 100, density: 0 },
    { id: 'e-bd', from: 'B', to: 'D', distanceM: 1000, durationS: 100, density: 0 },
    { id: 'e-ac', from: 'A', to: 'C', distanceM: 800, durationS: 80, density: 0 },
    { id: 'e-cd', from: 'C', to: 'D', distanceM: 800, durationS: 80, density: 0 },
    // Đoạn thẳng ngắn hơn nhưng kẹt nặng: trọng số 60 × (1 + 3×1) = 240 > 160 của lối qua C.
    { id: 'e-ad-congested', from: 'A', to: 'D', distanceM: 1500, durationS: 60, density: 1 },
  ],
};

export type RouteContractOptions = {
  from?: string;
  to?: string;
  mode?: 'car' | 'motorbike' | 'bicycle' | 'walk';
  /** Danh sách ID đoạn/nút né để buộc đi vòng; mặc định ['e-ac']. */
  avoid?: string[];
  /** Cặp điểm không có đường đi; đặt false để bỏ qua ca này. */
  unreachable?: { from?: string; to?: string } | false;
};

export type ContractReport = {
  port: string;
  cases: string[];
};

function assertValidRoute(result: RouteResult, from: string, to: string): void {
  assert.equal(result.found, true, 'tuyến phải tồn tại');
  assert.equal(result.from, from);
  assert.equal(result.to, to);
  assert.ok(Array.isArray(result.segments) && result.segments.length > 0, 'tuyến phải có ít nhất một đoạn');
  assert.equal(result.segments[0].from, from, 'đoạn đầu bắt đầu tại điểm đi');
  assert.equal(result.segments[result.segments.length - 1].to, to, 'đoạn cuối kết thúc tại điểm đến');
  for (let i = 1; i < result.segments.length; i++) {
    assert.equal(result.segments[i].from, result.segments[i - 1].to, 'các đoạn phải nối liền nhau');
  }
  const distance = result.segments.reduce((sum, segment) => sum + segment.distanceM, 0);
  const duration = result.segments.reduce((sum, segment) => sum + segment.durationS, 0);
  assert.ok(Math.abs(distance - result.distanceM) < 0.05, 'tổng chiều dài đoạn khớp distanceM');
  assert.ok(Math.abs(duration - result.durationS) < 0.5, 'tổng thời gian đoạn khớp durationS');
  assert.ok(result.distanceM > 0 && result.durationS > 0, 'tuyến có chiều dài và thời gian dương');
  assert.ok(Number.isFinite(result.co2Grams) && result.co2Grams >= 0, 'CO₂ phải là số không âm');
}

export async function runContractTests(adapter: RouteProvider, options: RouteContractOptions = {}): Promise<ContractReport> {
  if (!adapter || typeof adapter.route !== 'function') {
    throw new TypeError('Adapter RouteProvider thiếu hàm route().');
  }
  const from = options.from ?? 'A';
  const to = options.to ?? 'D';
  const mode = options.mode ?? 'car';
  const avoid = options.avoid ?? ['e-ac'];
  const unreachable = options.unreachable === undefined ? { from: 'X', to: 'Y' } : options.unreachable;
  const cases: string[] = [];
  const run = async (name: string, body: () => Promise<void>): Promise<void> => {
    try {
      await body();
      cases.push(name);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Hợp đồng RouteProvider — ca "${name}": ${message}`);
    }
  };

  await run('tuyến tồn tại giữa hai điểm', async () => {
    const result = await adapter.route({ from, to, mode });
    assertValidRoute(result, from, to);
  });

  await run('CO₂ dương với xe cơ giới, bằng 0 khi đi bộ', async () => {
    if (mode !== 'car' && mode !== 'motorbike') return;
    const motor = await adapter.route({ from, to, mode });
    assert.ok(motor.co2Grams > 0, 'xe cơ giới phải có CO₂ ước tính dương');
    const walk = await adapter.route({ from, to, mode: 'walk' });
    if (walk.found) assert.equal(walk.co2Grams, 0, 'đi bộ không phát thải CO₂');
  });

  await run('trọng số mật độ né đoạn kẹt dù ngắn hơn', async () => {
    const result = await adapter.route({ from, to, mode });
    assertValidRoute(result, from, to);
    const usedCongested = result.segments.some(segment => segment.edgeId === 'e-ad-congested');
    assert.equal(usedCongested, false, 'không đi đoạn kẹt nặng e-ad-congested');
  });

  await run('né đoạn bị chặn trong avoid', async () => {
    const result = await adapter.route({ from, to, mode, avoid });
    assertValidRoute(result, from, to);
    for (const banned of avoid) {
      assert.equal(result.segments.some(segment => segment.edgeId === banned), false, `không dùng đoạn bị né ${banned}`);
    }
  });

  await run('điểm đi trùng điểm đến trả tuyến rỗng hợp lệ', async () => {
    const result = await adapter.route({ from, to: from, mode });
    assert.equal(result.found, true);
    assert.deepEqual(result.segments, []);
    assert.equal(result.distanceM, 0);
    assert.equal(result.durationS, 0);
    assert.equal(result.co2Grams, 0);
  });

  if (unreachable !== false) {
    await run('không có đường trả found=false rỗng', async () => {
      const result = await adapter.route({ from: unreachable.from ?? 'X', to: unreachable.to ?? 'Y', mode });
      assert.equal(result.found, false);
      assert.deepEqual(result.segments, []);
      assert.equal(result.distanceM, 0);
      assert.equal(result.durationS, 0);
      assert.equal(result.co2Grams, 0);
    });
  }

  return { port: 'RouteProvider', cases };
}
