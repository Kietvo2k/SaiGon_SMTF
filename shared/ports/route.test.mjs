import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLocalRouteProvider, RouteError } from './route.ts';
import { ROUTE_CONTRACT_GRAPH, runContractTests } from './route.contract.ts';

test('hợp đồng RouteProvider xanh với bản cục bộ', async () => {
  const adapter = createLocalRouteProvider(ROUTE_CONTRACT_GRAPH);
  const report = await runContractTests(adapter);
  assert.equal(report.port, 'RouteProvider');
  assert.ok(report.cases.length >= 6, `phải chạy đủ ca, nhận ${report.cases.length}`);
});

test('RouteProvider né kẹt theo mật độ và báo lộ trình đúng', async () => {
  const adapter = createLocalRouteProvider(ROUTE_CONTRACT_GRAPH);
  const result = await adapter.route({ from: 'A', to: 'D', mode: 'car' });
  assert.equal(result.found, true);
  assert.deepEqual(result.segments.map(segment => segment.edgeId), ['e-ac', 'e-cd']);
  assert.equal(result.distanceM, 1600);
  assert.equal(result.durationS, 160);
  assert.equal(result.co2Grams, 192);
});

test('RouteProvider né nút bị chặn và đi được chiều ngược lại', async () => {
  const adapter = createLocalRouteProvider(ROUTE_CONTRACT_GRAPH);
  const avoidedNode = await adapter.route({ from: 'A', to: 'D', mode: 'car', avoid: ['C'] });
  assert.equal(avoidedNode.found, true);
  assert.deepEqual(avoidedNode.segments.map(segment => segment.edgeId), ['e-ab', 'e-bd']);

  const reverse = await adapter.route({ from: 'D', to: 'A', mode: 'motorbike' });
  assert.equal(reverse.found, true);
  assert.equal(reverse.segments[0].from, 'D');
  assert.equal(reverse.segments[reverse.segments.length - 1].to, 'A');
});

test('RouteProvider đi bộ không phát thải và điểm trùng trả tuyến rỗng', async () => {
  const adapter = createLocalRouteProvider(ROUTE_CONTRACT_GRAPH);
  const walkFixture = createLocalRouteProvider({
    edges: [{ id: 'e1', from: 'A', to: 'B', distanceM: 1000 }],
  });
  const walk = await walkFixture.route({ from: 'A', to: 'B', mode: 'walk' });
  assert.equal(walk.found, true);
  assert.equal(walk.co2Grams, 0);
  assert.equal(walk.durationS, 720); // 1000 m / 5 km/h
  const bicycle = await walkFixture.route({ from: 'A', to: 'B', mode: 'bicycle' });
  assert.equal(bicycle.co2Grams, 0);
  assert.equal(bicycle.durationS, 240); // 1000 m / 15 km/h
  const car = await walkFixture.route({ from: 'A', to: 'B', mode: 'car' });
  assert.equal(car.co2Grams, 120);
  assert.equal(car.durationS, 120); // 1000 m / 30 km/h

  const same = await adapter.route({ from: 'A', to: 'A', mode: 'car' });
  assert.equal(same.found, true);
  assert.deepEqual(same.segments, []);
  assert.equal(same.distanceM, 0);
  assert.equal(same.durationS, 0);
  assert.equal(same.co2Grams, 0);
});

test('RouteProvider từ chối yêu cầu thiếu dữ liệu hoặc phương thức lạ', async () => {
  const adapter = createLocalRouteProvider(ROUTE_CONTRACT_GRAPH);
  await assert.rejects(async () => await adapter.route({ from: 'A', to: '' }), RouteError);
  await assert.rejects(async () => await adapter.route({ from: 'A', to: 'D', mode: 'tau-hỏa' }), RouteError);
  const unknown = await adapter.route({ from: 'A', to: 'ZZ' });
  assert.equal(unknown.found, false);
  assert.equal(unknown.reason, 'UNKNOWN_NODE');
  const disconnected = await adapter.route({ from: 'X', to: 'Y' });
  assert.equal(disconnected.found, false);
  assert.equal(disconnected.reason, 'NO_ROUTE');
});

test('RouteProvider bỏ qua đoạn bị đánh dấu blocked', async () => {
  const adapter = createLocalRouteProvider({
    edges: [
      { id: 'e1', from: 'A', to: 'B', distanceM: 100, durationS: 10, blocked: true },
      { id: 'e2', from: 'A', to: 'C', distanceM: 200, durationS: 20 },
      { id: 'e3', from: 'C', to: 'B', distanceM: 200, durationS: 20 },
    ],
  });
  const result = await adapter.route({ from: 'A', to: 'B' });
  assert.equal(result.found, true);
  assert.deepEqual(result.segments.map(segment => segment.edgeId), ['e2', 'e3']);
});
