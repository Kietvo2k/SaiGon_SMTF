import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PortConfigError,
  assertPublicDefaults,
  isExternalAdaptersEnabled,
  resolvePorts,
} from './registry.ts';
import { ROUTE_CONTRACT_GRAPH } from './route.contract.ts';

test('mặc định mọi cổng là bản cục bộ, adapter ngoài tắt', async () => {
  const registry = resolvePorts({ env: {}, routeGraph: ROUTE_CONTRACT_GRAPH });
  assert.equal(registry.externalEnabled, false);
  assert.deepEqual(registry.sources, {
    route: 'local',
    paymentQr: 'local',
    notifier: 'local',
    assistant: 'local',
  });
  assert.deepEqual(registry.ignoredExternal, []);
  assert.doesNotThrow(() => assertPublicDefaults(registry));

  const route = await registry.route.route({ from: 'A', to: 'D', mode: 'car' });
  assert.equal(route.found, true);
  const qr = await registry.paymentQr.create({
    amount: 5000,
    ref: 'Thu phí',
    account: { bankBin: '970415', accountNumber: '123456' },
  });
  assert.ok(qr.payload.startsWith('000201'));
  const note = await registry.notifier.send({ to: 'demo', channel: 'inbox', template: 'Xin chào' });
  assert.equal(note.id, 'ntf-0001');
  const answer = await registry.assistant.ask({ question: 'Trạng thái hồ sơ?', context: { application: { status: 'Mới' } } });
  assert.equal(answer.grounded, true);
});

test('chọn external khi chưa bật cờ bị hạ về local và ghi ignoredExternal', async () => {
  const registry = resolvePorts({
    env: { SMTF_PORT_ROUTE: 'external', SMTF_PORT_NOTIFIER: 'external' },
    routeGraph: ROUTE_CONTRACT_GRAPH,
    adapters: {
      route: { route: async () => { throw new Error('không được dùng adapter ngoài'); } },
    },
  });
  assert.equal(registry.externalEnabled, false);
  assert.deepEqual(registry.ignoredExternal, ['route', 'notifier']);
  assert.equal(registry.sources.route, 'local');
  assert.equal(registry.sources.notifier, 'local');
  const result = await registry.route.route({ from: 'A', to: 'D' });
  assert.equal(result.found, true);
  assert.doesNotThrow(() => assertPublicDefaults(registry));
});

test('bật cờ ở trình duyệt/bản public vẫn tắt adapter ngoài', () => {
  assert.equal(
    isExternalAdaptersEnabled({ SMTF_ENABLE_EXTERNAL_ADAPTERS: 'true', SMTF_RUNTIME: 'browser' }),
    false,
  );
  assert.equal(
    isExternalAdaptersEnabled({ SMTF_ENABLE_EXTERNAL_ADAPTERS: 'true', SMTF_RUNTIME: 'public' }),
    false,
  );
  assert.equal(isExternalAdaptersEnabled({ SMTF_ENABLE_EXTERNAL_ADAPTERS: 'true' }), true);
  assert.equal(isExternalAdaptersEnabled({}), false);
  const registry = resolvePorts({
    env: {
      SMTF_ENABLE_EXTERNAL_ADAPTERS: '1',
      SMTF_PORT_ASSISTANT: 'external',
      SMTF_RUNTIME: 'public',
    },
    adapters: { assistant: { ask: async () => ({ answer: 'x', intent: 'unknown', grounded: false, sources: [] }) } },
  });
  assert.equal(registry.sources.assistant, 'local');
  assert.deepEqual(registry.ignoredExternal, ['assistant']);
});

test('bật cờ đủ nhưng thiếu adapter đăng ký thì báo lỗi cấu hình', () => {
  assert.throws(
    () => resolvePorts({
      env: { SMTF_ENABLE_EXTERNAL_ADAPTERS: 'true', SMTF_PORT_PAYMENT_QR: 'external' },
    }),
    error => error instanceof PortConfigError && error.code === 'MISSING_EXTERNAL_ADAPTER',
  );
  assert.throws(
    () => resolvePorts({ env: { SMTF_PORT_ROUTE: 'cloudflare' } }),
    error => error instanceof PortConfigError && error.code === 'INVALID_PORT_SELECTION',
  );
});

test('adapter ngoài đã đăng ký chỉ dùng khi bật cờ và cổng chọn external', async () => {
  const fakeRoute = {
    route: async () => ({
      found: true,
      from: 'A',
      to: 'D',
      mode: 'car',
      segments: [{ edgeId: 'ngoai', from: 'A', to: 'D', distanceM: 1, durationS: 1, density: 0 }],
      distanceM: 1,
      durationS: 1,
      co2Grams: 999,
    }),
  };
  const registry = resolvePorts({
    env: { SMTF_ENABLE_EXTERNAL_ADAPTERS: 'true', SMTF_PORT_ROUTE: 'external' },
    routeGraph: ROUTE_CONTRACT_GRAPH,
    adapters: { route: fakeRoute },
  });
  assert.equal(registry.externalEnabled, true);
  assert.equal(registry.sources.route, 'external');
  assert.equal(registry.sources.notifier, 'local');
  assert.throws(
    () => assertPublicDefaults(registry),
    error => error instanceof PortConfigError && error.code === 'EXTERNAL_ENABLED_IN_PUBLIC',
  );
  const result = await registry.route.route({ from: 'A', to: 'D' });
  assert.equal(result.co2Grams, 999);
});
