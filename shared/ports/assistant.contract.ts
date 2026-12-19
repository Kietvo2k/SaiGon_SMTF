// Test hợp đồng cho Assistant. Nhóm B gọi runContractTests(adapter) với adapter của họ.
// Trọng tâm: chỉ dùng số có trong snapshot, không bịa số khi snapshot thiếu.

import assert from 'node:assert/strict';
import type { Assistant, AssistantAnswer } from './assistant.ts';
import type { ContractReport } from './route.contract.ts';

export const ASSISTANT_CONTRACT_SNAPSHOT = {
  traffic: [
    { junction_id: 'NT-01', name: 'Ngã tư Hàng Xanh', density: 0.82, congestion: 'CAO' },
  ],
  penalties: [
    { code: 'VPH-01', name: 'Vượt đèn đỏ', amount: 6000000 },
  ],
  application: {
    id: 'HS-001',
    status: 'Đang xử lý',
  },
};

function digitRuns(text: string): string[] {
  return (text.match(/\d[\d.,]*\d|\d/g) ?? []).map(run => run.replace(/[.,\s]/g, ''));
}

function assertAnswerShape(answer: AssistantAnswer): void {
  assert.ok(answer && typeof answer === 'object', 'kết quả phải là đối tượng');
  assert.equal(typeof answer.answer, 'string');
  assert.ok(answer.answer.trim().length > 0, 'câu trả lời không được rỗng');
  assert.ok(['traffic', 'penalty', 'application', 'unknown'].includes(answer.intent));
  assert.equal(typeof answer.grounded, 'boolean');
  assert.ok(Array.isArray(answer.sources));
}

export async function runContractTests(adapter: Assistant): Promise<ContractReport> {
  if (!adapter || typeof adapter.ask !== 'function') {
    throw new TypeError('Adapter Assistant thiếu hàm ask().');
  }
  const cases: string[] = [];
  const run = async (name: string, body: () => Promise<void>): Promise<void> => {
    try {
      await body();
      cases.push(name);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Hợp đồng Assistant — ca "${name}": ${message}`);
    }
  };

  await run('kẹt xe: trả lời từ snapshot, có nguồn', async () => {
    const answer = await adapter.ask({
      question: 'Tình hình kẹt xe ở nút nào?',
      context: ASSISTANT_CONTRACT_SNAPSHOT,
    });
    assertAnswerShape(answer);
    assert.equal(answer.intent, 'traffic');
    assert.equal(answer.grounded, true);
    assert.match(answer.answer, /Hàng Xanh|NT-01/, 'phải nhắc nút có trong snapshot');
    assert.ok(answer.sources.length > 0, 'phải chỉ nguồn dữ liệu trong snapshot');
  });

  await run('mức phạt: đúng số tiền trong snapshot, không thêm số khác', async () => {
    const answer = await adapter.ask({
      question: 'Mức phạt vượt đèn đỏ là bao nhiêu?',
      context: ASSISTANT_CONTRACT_SNAPSHOT,
    });
    assertAnswerShape(answer);
    assert.equal(answer.intent, 'penalty');
    assert.equal(answer.grounded, true);
    const runs = digitRuns(answer.answer);
    assert.ok(runs.includes('6000000'), 'câu trả lời phải có đúng mức phạt 6.000.000');
    const extra = runs.filter(run => run !== '6000000' && !/^0*1$/.test(run) && run.length >= 6);
    assert.deepEqual(extra, [], 'không được xuất hiện số tiền khác ngoài snapshot');
  });

  await run('không bịa số khi snapshot thiếu bảng mức phạt', async () => {
    const answer = await adapter.ask({
      question: 'Mức phạt vượt đèn đỏ là bao nhiêu?',
      context: {},
    });
    assertAnswerShape(answer);
    assert.equal(answer.grounded, false);
    assert.deepEqual(digitRuns(answer.answer), [], 'không được bịa số khi snapshot trống');
  });

  await run('trạng thái hồ sơ lấy từ snapshot', async () => {
    const answer = await adapter.ask({
      question: 'Trạng thái hồ sơ của tôi thế nào?',
      context: ASSISTANT_CONTRACT_SNAPSHOT,
    });
    assertAnswerShape(answer);
    assert.equal(answer.intent, 'application');
    assert.equal(answer.grounded, true);
    assert.match(answer.answer, /Đang xử lý|HS-001/, 'phải nhắc trạng thái hoặc mã hồ sơ trong snapshot');
    assert.ok(answer.sources.length > 0, 'phải chỉ nguồn dữ liệu trong snapshot');
  });

  await run('câu hỏi ngoài phạm vi: không bịa số, không grounded', async () => {
    const answer = await adapter.ask({
      question: 'Thời tiết hôm nay thế nào?',
      context: ASSISTANT_CONTRACT_SNAPSHOT,
    });
    assertAnswerShape(answer);
    assert.equal(answer.grounded, false);
    assert.deepEqual(digitRuns(answer.answer), [], 'không được bịa số ngoài snapshot');
  });

  return { port: 'Assistant', cases };
}
