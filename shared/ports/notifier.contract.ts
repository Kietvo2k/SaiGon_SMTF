// Test hợp đồng cho Notifier. Nhóm B gọi runContractTests(adapter) với adapter của họ.

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Notifier, NotificationResult } from './notifier.ts';
import type { ContractReport } from './route.contract.ts';

export type NotifierContractOptions = {
  to?: string;
  channel?: string;
  template?: string;
  data?: Record<string, unknown>;
};

type NotifierWithInbox = Notifier & {
  inbox?: (to?: string) => NotificationResult[];
};

function isIsoTimestamp(value: unknown): boolean {
  if (typeof value !== 'string' || !value) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && /\d{4}-\d{2}-\d{2}T/.test(value);
}

export async function runContractTests(adapter: NotifierWithInbox, options: NotifierContractOptions = {}): Promise<ContractReport> {
  if (!adapter || typeof adapter.send !== 'function') {
    throw new TypeError('Adapter Notifier thiếu hàm send().');
  }
  const to = options.to ?? 'nguoi-dan-demo';
  const channel = options.channel ?? 'inbox';
  const template = options.template ?? 'Thông báo {{title}} cho {{plate}}';
  const data = options.data ?? { title: 'Biên lai phạt', plate: '51A-12345' };
  const seed = randomUUID();
  const cases: string[] = [];
  const run = async (name: string, body: () => Promise<void>): Promise<void> => {
    try {
      await body();
      cases.push(name);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Hợp đồng Notifier — ca "${name}": ${message}`);
    }
  };

  const withInboxCount = (recipient: string): number | null => {
    if (typeof adapter.inbox !== 'function') return null;
    return adapter.inbox(recipient).length;
  };

  let first: NotificationResult | null = null;
  const key = `hd-${seed}`;

  await run('gửi thông báo trả bản ghi đủ trường', async () => {
    first = await adapter.send({ to, channel, template, data, key });
    assert.equal(typeof first.id, 'string');
    assert.ok(first.id.length > 0, 'phải có id');
    assert.equal(first.to, to);
    assert.equal(first.channel, channel);
    assert.equal(first.template, template);
    assert.equal(first.data.title, data.title);
    assert.equal(first.data.plate, data.plate);
    assert.ok(isIsoTimestamp(first.createdAt), 'createdAt phải là thời gian ISO 8601');
  });

  await run('idempotent theo khoá: gửi lại cùng khoá không tạo bản ghi thứ hai', async () => {
    assert.ok(first, 'ca trước phải chạy trước');
    const before = withInboxCount(to);
    const second = await adapter.send({ to, channel, template, data, key });
    assert.equal(second.id, first.id, 'cùng khoá phải trả cùng id');
    const after = withInboxCount(to);
    if (before !== null && after !== null) {
      assert.equal(after, before, 'hộp thư không được tăng khi gửi trùng khoá');
      const records = adapter.inbox!(to).filter(record => record.id === first!.id);
      assert.equal(records.length, 1, 'chỉ có đúng một bản ghi cho khoá đó');
    }
  });

  await run('khoá khác tạo bản ghi mới', async () => {
    assert.ok(first, 'ca trước phải chạy trước');
    const other = await adapter.send({ to, channel, template, data, key: `hd-${seed}-2` });
    assert.notEqual(other.id, first.id, 'khoá khác phải tạo id khác');
  });

  await run('từ chối thiếu người nhận', async () => {
    await assert.rejects(async () => await adapter.send({ to: '', channel, template, data }), 'thiếu to phải bị từ chối');
  });

  return { port: 'Notifier', cases };
}
