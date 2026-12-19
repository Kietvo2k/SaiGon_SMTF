import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AssistantError, createLocalAssistant } from './assistant.ts';
import { ASSISTANT_CONTRACT_SNAPSHOT, runContractTests } from './assistant.contract.ts';

test('hợp đồng Assistant xanh với bản cục bộ', async () => {
  const adapter = createLocalAssistant();
  const report = await runContractTests(adapter);
  assert.equal(report.port, 'Assistant');
  assert.ok(report.cases.length >= 5, `phải chạy đủ ca, nhận ${report.cases.length}`);
});

test('Assistant đọc snapshot lồng trong khoá snapshot', async () => {
  const adapter = createLocalAssistant();
  const answer = await adapter.ask({
    question: 'Mức phạt vượt đèn đỏ bao nhiêu tiền?',
    context: { snapshot: { penalties: ASSISTANT_CONTRACT_SNAPSHOT.penalties } },
  });
  assert.equal(answer.intent, 'penalty');
  assert.equal(answer.grounded, true);
  assert.match(answer.answer, /6\.000\.000 VND/);
  assert.deepEqual(answer.sources, ['penalties[0]']);
});

test('Assistant không bịa số khi mã vi phạm không có trong snapshot', async () => {
  const adapter = createLocalAssistant();
  const answer = await adapter.ask({
    question: 'Mức phạt lỗi VPH-999 là bao nhiêu?',
    context: ASSISTANT_CONTRACT_SNAPSHOT,
  });
  assert.equal(answer.intent, 'penalty');
  assert.equal(answer.grounded, false);
  assert.deepEqual(answer.sources, []);
  assert.equal(/\d/.test(answer.answer), false, 'câu trả lời không được chứa số bịa');
});

test('Assistant trả lời kẹt xe theo nút được hỏi', async () => {
  const adapter = createLocalAssistant();
  const answer = await adapter.ask({
    question: 'Nút Hàng Xanh có kẹt xe không?',
    context: ASSISTANT_CONTRACT_SNAPSHOT,
  });
  assert.equal(answer.intent, 'traffic');
  assert.equal(answer.grounded, true);
  assert.match(answer.answer, /Hàng Xanh/);
  assert.match(answer.answer, /0\.82/);
  assert.deepEqual(answer.sources, ['traffic[0]']);
});

test('Assistant trả lời trạng thái hồ sơ và loại câu hỏi lạ', async () => {
  const adapter = createLocalAssistant();
  const app = await adapter.ask({
    question: 'Hồ sơ khieu nai của tôi duyệt chưa?',
    context: { application: { id: 'HS-77', status: 'Đã duyệt' } },
  });
  assert.equal(app.intent, 'application');
  assert.equal(app.grounded, true);
  assert.match(app.answer, /Đã duyệt/);
  assert.match(app.answer, /HS-77/);

  const unknown = await adapter.ask({ question: 'Bạn là ai?', context: {} });
  assert.equal(unknown.intent, 'unknown');
  assert.equal(unknown.grounded, false);
  assert.equal(/\d/.test(unknown.answer), false);

  await assert.rejects(async () => await adapter.ask({ question: '   ' }), AssistantError);
});
