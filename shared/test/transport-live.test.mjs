// Test luồng sống công khai (M1-QUOTA): tóm tắt live/events không dữ liệu cá nhân,
// live/summary bằng increment, chế độ ?lite=1 / lite poll GET /api/live mỗi nhịp thay RTDB.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LIVE_POLL_MS,
  buildLiveEventSummary,
  countersFromLiveSummary,
  createFirebaseTransport,
  createMemoryTransport,
  liveEventList,
  liveSummaryDelta,
  mergeLiveSummaryDeltas,
  normalizeLiveSummary,
} from '../transport/index.ts';
import {
  fineAmountOf,
  licensePointsUsed,
  sumDueAmount,
  sumFineAmounts,
  sumPaidAmount,
} from '../rules/index.ts';

const wait = (ms = 20) => new Promise(resolve => setTimeout(resolve, ms));

function summaryPayload(overrides = {}) {
  return {
    byStatus: {
      needs_review: 0,
      confirmed: 0,
      notified: 1,
      paid: 0,
      appealed: 0,
      upheld: 0,
      cancelled: 0,
      dismissed: 0,
      ...(overrides.byStatus || {}),
    },
    totalAmount: 1000,
    dueAmount: 1000,
    paidAmount: 0,
    licensePointsUsed: 0,
    last_seq: 10,
    updated_at: '2026-12-20T00:00:00.000Z',
    ...overrides,
    byStatus: {
      needs_review: 0,
      confirmed: 0,
      notified: 1,
      paid: 0,
      appealed: 0,
      upheld: 0,
      cancelled: 0,
      dismissed: 0,
      ...(overrides.byStatus || {}),
    },
  };
}

test('buildLiveEventSummary chỉ giữ id (VIO-...), seq, type, code, node (node_id), at; loại bỏ biển số/uid/dữ liệu cá nhân', () => {
  const summary = buildLiveEventSummary({
    id: 'VIO-1',
    seq: 12,
    type: 'violation.created',
    code: 'RED-LIGHT',
    node: 'HX-01',
    at: '2026-12-20T00:00:12.000Z',
    plate: '51K-888.88',
    owner_phone: '0900000001',
    owner_name: 'Nguyễn Văn A',
    payload: { plate: '51K-888.88' },
  });
  assert.deepEqual(summary, {
    id: 'VIO-1',
    seq: 12,
    type: 'violation.created',
    code: 'RED-LIGHT',
    node: 'HX-01',
    at: '2026-12-20T00:00:12.000Z',
  });
  assert.deepEqual(Object.keys(summary).sort(), ['at', 'code', 'id', 'node', 'seq', 'type']);
  // Chấp nhận node_id đầu vào; id không khớp mẫu VIO-... bị bỏ (không lộ uid/id cán bộ/lệnh).
  const fromNodeId = buildLiveEventSummary({
    id: 'officer-uid-123', seq: 13, type: 'officer.registered', node_id: 'HX-02', at: '2026-12-20T00:00:13.000Z',
    uid: 'officer-uid-123', fullName: 'Ngô Thị Hạnh', phone: '0900000002',
  });
  assert.deepEqual(fromNodeId, {
    seq: 13, type: 'officer.registered', code: null, node: 'HX-02', at: '2026-12-20T00:00:13.000Z',
  });
  assert.deepEqual(Object.keys(fromNodeId).sort(), ['at', 'code', 'node', 'seq', 'type']);
  assert.equal('id' in fromNodeId, false, 'id chỉ có khi khớp mẫu VIO-...');
  assert.equal(buildLiveEventSummary({ seq: 0, type: 'x' }), null);
  assert.equal(buildLiveEventSummary({ seq: 1 }), null);
  assert.deepEqual(liveEventList({ 2: { seq: 2, type: 'b' }, 1: { seq: 1, type: 'a' } }).map(item => item.seq), [1, 2]);
});

test('normalizeLiveSummary không ép số âm về 0: giữ giá trị, log cảnh báo và đánh dấu dirty', () => {
  const originalWarn = console.warn;
  const warnings = [];
  console.warn = (...args) => warnings.push(args.join(' '));
  try {
    const clean = normalizeLiveSummary(summaryPayload({ last_seq: 3 }));
    assert.equal(clean.dirty, false);
    assert.equal(clean.totalAmount, 1000);
    const negative = normalizeLiveSummary(summaryPayload({
      totalAmount: -5, byStatus: { needs_review: -2 }, dirty: true,
    }));
    assert.equal(negative.totalAmount, -5, 'giữ giá trị âm để thấy sai lệch');
    assert.equal(negative.byStatus.needs_review, -2);
    assert.equal(negative.dirty, true);
    assert.ok(warnings.length > 0, 'phải log cảnh báo giá trị âm');
    // counters cho UI vẫn kẹp về không âm.
    assert.equal(countersFromLiveSummary(negative).totalAmount, 0);
  } finally {
    console.warn = originalWarn;
  }
});

test('liveSummaryDelta gọi đúng shared/rules (fineAmountOf, licensePointsUsed): points_deducted=0, thiếu trường, amount_vnd', () => {
  const oldNeeds = { status: 'needs_review', fine_vnd: 18_000_000, points: 4 };
  // points_deducted = 0 là giá trị có thật (không được rơi về points = 4).
  const zeroDeducted = { status: 'confirmed', fine_vnd: 18_000_000, points: 4, points_deducted: 0 };
  const deltaZero = liveSummaryDelta(oldNeeds, zeroDeducted);
  assert.equal(deltaZero.totalAmount, fineAmountOf(zeroDeducted));
  assert.equal(deltaZero.totalAmount, sumFineAmounts([zeroDeducted]));
  assert.equal(deltaZero.licensePointsUsed, licensePointsUsed([zeroDeducted]) - licensePointsUsed([oldNeeds]));
  assert.equal(deltaZero.licensePointsUsed, 0);
  // Thiếu trường points_deducted: rơi về points theo đúng shared/rules.
  const missingDeducted = { status: 'confirmed', points: 4 };
  const deltaMissing = liveSummaryDelta(null, missingDeducted);
  assert.equal(deltaMissing.licensePointsUsed, licensePointsUsed([missingDeducted]));
  assert.equal(deltaMissing.licensePointsUsed, 4);
  assert.equal(deltaMissing.totalAmount, fineAmountOf(missingDeducted));
  // amount_vnd thay cho fine_vnd: fineAmountOf phải đọc amount_vnd.
  const amountVnd = { status: 'notified', amount_vnd: 500_000, points: 4, points_deducted: 0 };
  const deltaAmount = liveSummaryDelta(null, amountVnd);
  assert.equal(fineAmountOf(amountVnd), 500_000);
  assert.equal(deltaAmount.totalAmount, sumFineAmounts([amountVnd]));
  assert.equal(deltaAmount.dueAmount, sumDueAmount([amountVnd]));
  assert.equal(deltaAmount.paidAmount, sumPaidAmount([amountVnd]));
  assert.equal(deltaAmount.totalAmount, 500_000);
  assert.equal(deltaAmount.dueAmount, 500_000);
  assert.equal(deltaAmount.licensePointsUsed, 0);
  // Đổi sang paid: khớp hiệu các hàm shared/rules.
  const paid = { ...amountVnd, status: 'paid' };
  const deltaPaid = liveSummaryDelta(amountVnd, paid);
  assert.equal(deltaPaid.totalAmount, sumFineAmounts([paid]) - sumFineAmounts([amountVnd]));
  assert.equal(deltaPaid.dueAmount, sumDueAmount([paid]) - sumDueAmount([amountVnd]));
  assert.equal(deltaPaid.paidAmount, sumPaidAmount([paid]) - sumPaidAmount([amountVnd]));
  assert.equal(deltaPaid.paidAmount, 500_000);
});

test('liveSummaryDelta và countersFromLiveSummary khớp vòng đời shared/catalog', () => {
  const empty = normalizeLiveSummary(summaryPayload({ last_seq: 0 }));
  assert.ok(empty);
  // Tạo mới needs_review: chỉ tăng byStatus, chưa cộng tiền/điểm.
  const created = liveSummaryDelta(null, { status: 'needs_review', fine_vnd: 18_000_000, points: 4 });
  assert.deepEqual(created.byStatus, { needs_review: 1 });
  assert.equal(created.totalAmount, 0);
  assert.equal(created.dueAmount, 0);
  assert.equal(created.licensePointsUsed, 0);
  // confirmed: trừ điểm + vào tổng tiền, chưa cần nộp.
  const confirmed = liveSummaryDelta(
    { status: 'needs_review', fine_vnd: 18_000_000, points: 4 },
    { status: 'confirmed', fine_vnd: 18_000_000, points: 4, points_deducted: 4 },
  );
  assert.equal(confirmed.totalAmount, 18_000_000);
  assert.equal(confirmed.dueAmount, 0);
  assert.equal(confirmed.licensePointsUsed, 4);
  // notified: bắt đầu cần nộp.
  const notified = liveSummaryDelta(
    { status: 'confirmed', fine_vnd: 18_000_000, points: 4, points_deducted: 4 },
    { status: 'notified', fine_vnd: 18_000_000, points: 4, points_deducted: 4 },
  );
  assert.equal(notified.dueAmount, 18_000_000);
  // paid: còn trong tổng tiền, hết cần nộp, vào đã nộp.
  const paid = liveSummaryDelta(
    { status: 'notified', fine_vnd: 18_000_000, points: 4, points_deducted: 4 },
    { status: 'paid', fine_vnd: 18_000_000, points: 4, points_deducted: 4 },
  );
  assert.equal(paid.totalAmount, 0);
  assert.equal(paid.dueAmount, -18_000_000);
  assert.equal(paid.paidAmount, 18_000_000);
  // cancelled: hoàn điểm, ra khỏi tổng tiền.
  const cancelled = liveSummaryDelta(
    { status: 'appealed', fine_vnd: 18_000_000, points: 4, points_deducted: 4 },
    { status: 'cancelled', fine_vnd: 18_000_000, points: 4, points_deducted: 0 },
  );
  assert.equal(cancelled.totalAmount, -18_000_000);
  assert.equal(cancelled.licensePointsUsed, -4);
  assert.deepEqual(mergeLiveSummaryDeltas([created, confirmed]).byStatus, { confirmed: 1 });

  const counters = countersFromLiveSummary({
    byStatus: { needs_review: 1, notified: 2, appealed: 1, paid: 1, cancelled: 1 },
    totalAmount: 5_000_000,
    dueAmount: 2_000_000,
    paidAmount: 1_000_000,
    licensePointsUsed: 4,
    last_seq: 9,
  });
  assert.equal(counters.pendingReview, 1);
  assert.equal(counters.due, 2);
  assert.equal(counters.completed, 2);
  assert.equal(counters.totalAmount, 5_000_000);
  assert.equal(counters.licensePointsRemaining, 8);
  assert.equal(countersFromLiveSummary({ nope: true }), null);
});

test('transport bộ nhớ ở chế độ lite tự poll GET /api/live theo nhịp và nhận sự kiện mới', async () => {
  let polls = 0;
  let current = {
    summary: summaryPayload({ last_seq: 10 }),
    events: [{ id: 'V10', seq: 10, type: 'violation.created', code: 'RED-LIGHT', node: 'HX-01', at: '2026-12-20T00:00:10.000Z' }],
  };
  const transport = createMemoryTransport({
    lite: true,
    livePollMs: LIVE_POLL_MS,
    requestHandler: input => {
      assert.equal(input.method, 'GET');
      assert.equal(input.path, '/api/live');
      polls += 1;
      return current;
    },
  });
  assert.equal(LIVE_POLL_MS, 10_000, 'nhịp poll mặc định 10 giây');
  const seen = [];
  const stop = transport.subscribe(message => seen.push(message.seq), { sinceSeq: 0 });
  await wait(30);
  assert.deepEqual(seen, [10]);
  assert.equal(polls, 1);
  current = {
    summary: summaryPayload({ last_seq: 11 }),
    events: [
      ...current.events,
      { id: 'V11', seq: 11, type: 'violation.confirmed', code: 'RED-LIGHT', node: 'HX-01', at: '2026-12-20T00:00:11.000Z' },
    ],
  };
  // Gọi resync để kích poll ngay thay vì chờ 10 giây.
  transport.resync();
  await wait(30);
  assert.deepEqual(seen, [10, 11]);
  stop();
  transport.dispose();
});

test('Firebase transport ?lite=1 gọi GET /api/live (không mở RTDB), snapshot đọc summary từ đó', async () => {
  const calls = [];
  let payload = {
    summary: summaryPayload({ last_seq: 10 }),
    events: [{ id: 'V10', seq: 10, type: 'violation.created', code: 'RED-LIGHT', node: 'HX-01', at: '2026-12-20T00:00:10.000Z' }],
    last_seq: 10,
  };
  const fakeFetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method });
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  const transport = createFirebaseTransport({
    useEmulator: true,
    projectId: 'demo-smtf-lite',
    apiBaseUrl: 'http://127.0.0.1:8930',
    urlSearch: '?lite=1',
    livePollMs: 10_000,
    storage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    fetch: fakeFetch,
    appName: 'smtf-lite-test',
  });
  const snap = await transport.snapshot();
  assert.equal(snap.last_seq, 10);
  assert.equal(snap.counters.due, 1);
  assert.equal(transport.getMetrics().rtdbReads, 0, 'lite không đọc RTDB');
  assert.equal(transport.getMetrics().firestoreReads, 0, 'lite không đọc Firestore');
  const seen = [];
  const stop = transport.subscribe(message => seen.push(message.seq), { sinceSeq: 0 });
  await wait(50);
  assert.deepEqual(seen, [10]);
  payload = {
    summary: summaryPayload({ last_seq: 11 }),
    events: [
      { id: 'V10', seq: 10, type: 'violation.created', code: 'RED-LIGHT', node: 'HX-01', at: '2026-12-20T00:00:10.000Z' },
      { id: 'V11', seq: 11, type: 'violation.confirmed', code: 'RED-LIGHT', node: 'HX-01', at: '2026-12-20T00:00:11.000Z' },
    ],
    last_seq: 11,
  };
  transport.resync();
  await wait(50);
  assert.deepEqual(seen, [10, 11]);
  assert.ok(calls.length >= 3, 'snapshot + poll + resync đều gọi /api/live');
  assert.ok(calls.every(call => call.url === 'http://127.0.0.1:8930/api/live' && call.method === 'GET'));
  stop();
  transport.dispose();
});

test('RTDB từ chối kết nối thì subscribe tự chuyển sang poll GET /api/live mỗi nhịp', async () => {
  const calls = [];
  const payload = {
    summary: summaryPayload({ last_seq: 20 }),
    events: [{ id: 'V20', seq: 20, type: 'violation.created', code: 'RED-LIGHT', node: 'HX-01', at: '2026-12-20T00:00:20.000Z' }],
    last_seq: 20,
  };
  const fakeFetch = async url => {
    calls.push(String(url));
    return new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const transport = createFirebaseTransport({
    useEmulator: true,
    emulators: { host: '127.0.0.1', auth: 1, firestore: 1, database: 1 },
    projectId: 'demo-smtf-reject',
    apiBaseUrl: 'http://127.0.0.1:8930',
    rtdbConnectTimeoutMs: 80,
    livePollMs: 10_000,
    storage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    fetch: fakeFetch,
    appName: 'smtf-reject-test',
  });
  const seen = [];
  const stop = transport.subscribe(message => seen.push(message.seq), { sinceSeq: 0 });
  await wait(400);
  assert.deepEqual(seen, [20]);
  assert.ok(calls.some(url => url === 'http://127.0.0.1:8930/api/live'));
  stop();
  transport.dispose();
});
