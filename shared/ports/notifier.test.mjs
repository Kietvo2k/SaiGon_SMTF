import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLocalNotifier, NotifierError } from './notifier.ts';
import { runContractTests } from './notifier.contract.ts';

test('hợp đồng Notifier xanh với bản cục bộ', async () => {
  const adapter = createLocalNotifier({ now: () => new Date('2026-12-20T03:00:00.000Z') });
  const report = await runContractTests(adapter);
  assert.equal(report.port, 'Notifier');
  assert.ok(report.cases.length >= 4, `phải chạy đủ ca, nhận ${report.cases.length}`);
});

test('Notifier cục bộ ghi hộp thư, điền mẫu và không rò khoá ra ngoài', async () => {
  const adapter = createLocalNotifier({ now: () => new Date('2026-12-20T03:00:00.000Z') });
  const first = await adapter.send({
    to: '51A-12345',
    channel: 'telegram',
    template: 'Xe {{plate}} bị phạt {{amount}} đồng',
    data: { plate: '51A-12345', amount: '6.000.000' },
    key: 'bien-lai-01',
  });
  assert.equal(first.id, 'ntf-0001');
  assert.equal(first.createdAt, '2026-12-20T03:00:00.000Z');
  assert.equal(first.message, 'Xe 51A-12345 bị phạt 6.000.000 đồng');
  assert.equal(first.deduplicated, false);
  assert.equal(first.channel, 'telegram');

  const again = await adapter.send({
    to: '51A-12345',
    channel: 'telegram',
    template: 'Xe {{plate}} bị phạt {{amount}} đồng',
    data: { plate: '51A-12345', amount: '6.000.000' },
    key: 'bien-lai-01',
  });
  assert.equal(again.id, 'ntf-0001');
  assert.equal(again.deduplicated, true);

  const other = await adapter.send({ to: 'nguoi-khac', channel: 'email', template: 'Chào bạn', key: 'chao-01' });
  assert.equal(other.id, 'ntf-0002');
  assert.equal(adapter.inbox().length, 2);
  assert.equal(adapter.inbox('51A-12345').length, 1);
  assert.equal(adapter.inbox('khong-co').length, 0);
});

test('Notifier cục bộ từ chối yêu cầu thiếu trường bắt buộc', async () => {
  const adapter = createLocalNotifier();
  await assert.rejects(async () => await adapter.send({ to: '', channel: 'inbox', template: 'x' }), NotifierError);
  await assert.rejects(async () => await adapter.send({ to: 'a', channel: '', template: 'x' }), NotifierError);
  await assert.rejects(async () => await adapter.send({ to: 'a', channel: 'inbox', template: '' }), NotifierError);
  await assert.rejects(async () => await adapter.send({ to: 'a', channel: 'inbox', template: 'x', key: '  ' }), NotifierError);
  assert.equal(adapter.inbox().length, 0);
});

test('Notifier mặc định ghi inbox, không gọi mạng', async () => {
  const originalFetch = globalThis.fetch;
  let called = false;
  globalThis.fetch = async () => {
    called = true;
    throw new Error('không được gọi mạng');
  };
  try {
    const adapter = createLocalNotifier();
    const result = await adapter.send({ to: 'cong-dan-1', channel: 'telegram', template: 'Nhắc nộp phạt' });
    assert.equal(result.channel, 'telegram');
    assert.equal(called, false);
    assert.equal(adapter.inbox('cong-dan-1').length, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
