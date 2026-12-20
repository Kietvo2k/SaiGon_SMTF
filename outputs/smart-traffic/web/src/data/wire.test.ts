// M3-WIRE: adapter Firebase của công dân/cán bộ gọi đúng route Function (không /api/v1), đọc Firestore theo Rules,
// và bộ đếm vẫn là shared/rules. Firestore và backend được thay bằng bản giả trong bộ nhớ (đúng hợp đồng route).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { summarizeCounters } from '@smtf/shared/rules';

type Row = Record<string, unknown>;
const store: Record<string, Map<string, Row>> = {};
const calls: { method: string; path: string; body?: unknown }[] = [];
const commandResult = { status: 'applied', reason_code: null as string | null };
let commandError: unknown = null;
const sentCommands: unknown[] = [];
const requests: { method: string; path: string; body?: unknown }[] = [];

function table(name: string): Map<string, Row> {
  if (!store[name]) store[name] = new Map();
  return store[name];
}

vi.mock('firebase/firestore', () => {
  const where = (field: string, op: string, value: unknown) => ({ k: 'where', field, op, value });
  const orderBy = (field: string, dir = 'asc') => ({ k: 'order', field, dir });
  const limit = (n: number) => ({ k: 'limit', n });
  const collection = (_db: unknown, name: string) => ({ name });
  const query = (col: { name: string }, ...constraints: Row[]) => ({ name: col.name, constraints });
  const run = (q: { name: string; constraints?: Row[] }) => {
    let rows = [...table(q.name).entries()].map(([id, data]) => ({ id, data }));
    for (const c of q.constraints ?? []) {
      if (c.k === 'where') rows = rows.filter(r => (c.op === '==' ? r.data[c.field as string] === c.value : true));
    }
    for (const c of q.constraints ?? []) {
      if (c.k === 'order') {
        const f = c.field as string;
        rows.sort((a, b) => String(a.data[f] ?? '').localeCompare(String(b.data[f] ?? '')) * (c.dir === 'desc' ? -1 : 1));
      }
    }
    for (const c of q.constraints ?? []) if (c.k === 'limit') rows = rows.slice(0, c.n as number);
    return rows;
  };
  return {
    where, orderBy, limit, collection, query,
    doc: (_db: unknown, name: string, id: string) => ({ name, id }),
    getDocs: async (q: { name: string; constraints?: Row[] }) => ({ docs: run(q).map(r => ({ id: r.id, data: () => ({ ...r.data }) })) }),
    getDoc: async (ref: { name: string; id: string }) => {
      const data = table(ref.name).get(ref.id);
      return { exists: () => !!data, data: () => ({ ...(data ?? {}) }) };
    },
    setDoc: async (ref: { name: string; id: string }, data: Row) => {
      table(ref.name).set(ref.id, { ...data });
    },
    getCountFromServer: async (q: { name: string; constraints?: Row[] }) => ({ data: () => ({ count: run(q).length }) }),
  };
});

vi.mock('../lib/backend', () => {
  const transport = {
    currentUid: () => 'citizen1',
    firestoreInstance: () => ({}),
    authInstance: () => ({ currentUser: { displayName: 'Nguyễn Văn A', email: 'citizen1@smtf.demo' } }),
    request: async (input: { method: string; path: string; body?: unknown }) => {
      requests.push(input);
      const match = /\/api\/citizens\/plates\/(.+)$/.exec(input.path);
      if (input.method === 'DELETE' && match) {
        const profile = table('profiles').get('citizen1')!;
        const gone = decodeURIComponent(match[1]);
        profile.linkedPlates = (profile.linkedPlates as string[]).filter(item => item !== gone);
      }
      return { ok: true };
    },
    sendCommand: async (input: unknown) => {
      sentCommands.push(input);
      if (commandError) throw commandError;
      return { command_id: 'cmd-1', ...commandResult };
    },
    snapshot: async () => ({
      kpi: { wait_avg_s: 4, queue_max: 2, flow_per_min: 30 },
      simulation: { mode: 'fixed' },
      junctions: [],
    }),
  };
  return {
    getTransport: () => transport,
    subscribeLive: () => () => undefined,
    currentSession: async () => ({ uid: 'officer1', email: 'officer1@smtf.demo', displayName: 'Trần Minh Khang', role: 'officer', anonymous: false }),
    resolveDataMode: async () => 'firebase',
    ensureViewer: async () => undefined,
    callApi: async (method: string, path: string, body?: unknown) => {
      calls.push({ method, path, body });
      if (path.startsWith('/api/payments')) return { id: 'citizen1_TX-1', transaction_id: 'TX-1' };
      if (method === 'POST' && path === '/api/citizens/plates') {
        const profile = table('profiles').get('citizen1')!;
        profile.linkedPlates = [...(profile.linkedPlates as string[]), (body as { plate: string }).plate];
        return { ok: true };
      }
      if (path.startsWith('/public/lookup')) {
        return {
          total: 1,
          items: [{ id: 'VIO-1', violation_code: 'RED-LIGHT', status: 'notified', vehicle_class: 'car', occurred_at: '2026-12-18T08:15:00.000Z', camera_id: 'CAM-HX-001', node_id: null, excess_kmh: null }],
        };
      }
      return { status: 'confirmed' };
    },
  };
});

import { createFirebaseCitizenAdapter, registerCitizenOnServer } from './citizen-firebase';
import { DEFAULT_REJECT_REASON, createFirebaseAdminPort, createFirebaseOfficerAdapter } from './officer-firebase';
import { lookupPublicViolations } from './citizen';
import { OfficerDataError } from './officer';

function seed(): void {
  for (const key of Object.keys(store)) delete store[key];
  calls.length = 0;
  requests.length = 0;
  sentCommands.length = 0;
  commandError = null;
  commandResult.status = 'applied';
  commandResult.reason_code = null;
  table('profiles').set('citizen1', { fullName: 'Nguyễn Văn A', phone: '0900000001', email: 'citizen1@smtf.demo', linkedPlates: ['51K-888.88'], createdAt: '2026-12-01T02:00:00.000Z' });
  const base = { plate: '51K-888.88', vehicle_class: 'car', camera_id: 'CAM-HX-001', updated_at: '2026-12-19T00:00:00.000Z' };
  table('violations').set('VIO-A', { ...base, violation_code: 'RED-LIGHT', status: 'notified', occurred_at: '2026-12-18T08:15:00.000Z', fine_vnd: 18000000, points: 4 });
  table('violations').set('VIO-B', { ...base, violation_code: 'SPEED', status: 'needs_review', occurred_at: '2026-12-17T08:15:00.000Z', excess_kmh: 24, fine_vnd: 0, points: 0 });
  table('violations').set('VIO-C', { ...base, violation_code: 'PARK', status: 'paid', occurred_at: '2026-12-16T08:15:00.000Z', fine_vnd: 4000000, points: 2, points_deducted: 2 });
  table('violations').set('VIO-OTHER', { ...base, plate: '59-X9 999.99', violation_code: 'PARK', status: 'notified', occurred_at: '2026-12-15T08:15:00.000Z', fine_vnd: 4000000 });
  table('payments').set('citizen1_TX-0', { user_id: 'citizen1', violation_id: 'VIO-C', amount_vnd: 4000000, paid_at: '2026-12-16T09:00:00.000Z', status: 'received' });
  table('complaints').set('CMP-1', { user_id: 'citizen1', violation_id: 'VIO-C', kind: 'other', message: 'Lý do một\nMô tả thêm', status: 'open', created_at: '2026-12-16T10:00:00.000Z' });
}

describe('adapter công dân nối Firebase (M3-WIRE)', () => {
  beforeEach(seed);

  it('chỉ đọc vi phạm của biển đã liên kết; bộ đếm bằng đúng shared/rules trên cùng danh sách', async () => {
    const data = await createFirebaseCitizenAdapter().loadDashboard('self');
    expect(data.violations.map(v => v.id)).toEqual(['VIO-A', 'VIO-B', 'VIO-C']);
    expect(data.counters).toEqual(summarizeCounters(data.violations));
    expect(data.counters.due).toBe(1);
    expect(data.counters.pendingReview).toBe(1);
    expect(data.counters.dueAmount).toBe(18000000);
    expect(data.counters.paidAmount).toBe(4000000);
    expect(data.profile.plates.map(p => p.plate)).toEqual(['51K-888.88']);
    expect(data.payments).toHaveLength(1);
    expect(data.payments[0]).toMatchObject({ violation_id: 'VIO-C', amount_vnd: 4000000 });
    expect(data.complaints[0]).toMatchObject({ id: 'CMP-1', reason: 'Lý do một', message: 'Mô tả thêm' });
    expect(data.violations.find(v => v.id === 'VIO-A')).toMatchObject({ can_pay: true, can_complain: true });
    expect(data.violations.find(v => v.id === 'VIO-B')).toMatchObject({ can_pay: false });
  });

  it('nộp phạt gọi POST /api/payments (không /api/v1) với violation_id và mã giao dịch', async () => {
    const adapter = createFirebaseCitizenAdapter();
    table('payments').set('citizen1_TX-1', { user_id: 'citizen1', violation_id: 'VIO-A', amount_vnd: 18000000, paid_at: '2026-12-20T01:00:00.000Z' });
    // Biên lai do Function (giả) tạo ngay khi nhận POST /api/payments.
    const { payment } = await adapter.payViolation('self', 'VIO-A');
    const call = calls.find(c => c.path === '/api/payments');
    expect(call?.method).toBe('POST');
    expect(call?.body).toMatchObject({ violation_id: 'VIO-A', method: 'vietqr' });
    expect(String((call?.body as { transaction_id: string }).transaction_id)).toMatch(/^[A-Za-z0-9_-]{3,80}$/);
    expect(calls.every(c => !c.path.includes('/v1'))).toBe(true);
    expect(payment).toMatchObject({ id: 'citizen1_TX-1', violation_id: 'VIO-A', amount_vnd: 18000000 });
  });

  it('không nộp được khi chưa thông báo hoặc mức phạt bằng 0, và không gọi Function', async () => {
    const adapter = createFirebaseCitizenAdapter();
    await expect(adapter.payViolation('self', 'VIO-B')).rejects.toMatchObject({ code: 'NOT_PAYABLE' });
    table('violations').get('VIO-A')!.fine_vnd = 0;
    table('violations').get('VIO-A')!.violation_code = 'LANE';
    await expect(adapter.payViolation('self', 'VIO-A')).rejects.toMatchObject({ code: 'PENALTY_UNAVAILABLE' });
    expect(calls).toHaveLength(0);
  });

  it('khiếu nại ghi complaints (Rules cho công dân tạo) rồi POST transition appealed', async () => {
    const adapter = createFirebaseCitizenAdapter();
    const { complaint } = await adapter.createComplaint('self', { violation_id: 'VIO-A', kind: 'wrong_plate', reason: 'Sai biển', message: 'Xe khác' });
    const created = [...table('complaints').entries()].find(([id]) => id.startsWith('CMP-VIO-A-'));
    expect(created).toBeTruthy();
    expect(created![1]).toMatchObject({ user_id: 'citizen1', violation_id: 'VIO-A', kind: 'wrong_plate', status: 'open', message: 'Sai biển\nXe khác' });
    expect(Object.keys(created![1]).sort()).toEqual(['created_at', 'id', 'kind', 'message', 'status', 'user_id', 'violation_id']);
    expect(calls).toEqual([{ method: 'POST', path: '/api/violations/VIO-A/transition', body: { to: 'appealed', note: 'Sai biển' } }]);
    expect(complaint.violation_id).toBe('VIO-A');
  });

  it('gắn biển gọi POST /api/citizens/plates chỉ với plate rồi đọc lại hồ sơ; bỏ gắn gọi DELETE', async () => {
    const adapter = createFirebaseCitizenAdapter();
    expect(adapter.canManagePlates).toBe(true);
    expect(adapter.requiresRegistrationCode).toBe(false);
    const bound = await adapter.bindPlate('self', { plate: '51K-111.11', vehicle_class: 'car', registration_code: '' });
    expect(calls).toEqual([{ method: 'POST', path: '/api/citizens/plates', body: { plate: '51K-111.11' } }]);
    expect(bound.profile.plates.map(p => p.plate)).toEqual(['51K-888.88', '51K-111.11']);
    const unbound = await adapter.unbindPlate('self', '51K-111.11');
    expect(requests).toEqual([{ method: 'DELETE', path: '/api/citizens/plates/51K-111.11' }]);
    expect(unbound.profile.plates.map(p => p.plate)).toEqual(['51K-888.88']);
  });

  it('biển xe máy có dấu cách được mã hoá trong đường dẫn DELETE; biển sai định dạng không gọi máy chủ', async () => {
    const adapter = createFirebaseCitizenAdapter();
    await adapter.unbindPlate('self', '59-X1 234.56');
    expect(requests[0].path).toBe('/api/citizens/plates/59-X1%20234.56');
    await expect(adapter.bindPlate('self', { plate: 'ABC', vehicle_class: 'car', registration_code: '' })).rejects.toMatchObject({ code: 'PLATE_FORMAT' });
    expect(calls).toHaveLength(0);
  });

  it('tự đăng ký công dân gọi POST /api/citizens/register với display_name', async () => {
    await registerCitizenOnServer({ displayName: 'Lê Văn Mới' });
    expect(calls).toEqual([{ method: 'POST', path: '/api/citizens/register', body: { display_name: 'Lê Văn Mới' } }]);
  });

  it('tra biển công khai gọi GET /api/public/lookup và dựng mức phạt từ catalog', async () => {
    const result = await lookupPublicViolations('51K-888.88');
    expect(calls[0]).toMatchObject({ method: 'GET' });
    expect(calls[0].path).toBe('/public/lookup?plate=51K-888.88');
    expect(result.total).toBe(1);
    expect(result.items[0]).toMatchObject({ id: 'VIO-1', node_label: 'Ngã tư Hàng Xanh' });
    expect(result.items[0].penalty.verified).toBe(true);
  });
});

describe('adapter cán bộ nối Firebase (M3-WIRE)', () => {
  beforeEach(seed);

  it('chuyển trạng thái gọi POST /api/violations/:id/transition và chặn cạnh sai trước khi gọi', async () => {
    const adapter = createFirebaseOfficerAdapter();
    const res = await adapter.transitionViolation('VIO-B', 'confirm', { fromStatus: 'needs_review' });
    expect(res.status).toBe('confirmed');
    expect(calls[0]).toMatchObject({ method: 'POST', path: '/api/violations/VIO-B/transition', body: { to: 'confirmed' } });
    await expect(adapter.transitionViolation('VIO-A', 'confirm', { fromStatus: 'notified' })).rejects.toMatchObject({ code: 'INVALID_TRANSITION' });
    expect(calls).toHaveLength(1);
  });

  it('hàng đợi đọc Firestore có limit, lọc trạng thái và đếm tổng bằng count()', async () => {
    const adapter = createFirebaseOfficerAdapter();
    const all = await adapter.listViolations({ status: 'all', page: 1, pageSize: 50 });
    expect(all.total).toBe(4);
    expect(all.items[0].id).toBe('VIO-A');
    const review = await adapter.listViolations({ status: 'needs_review', page: 1, pageSize: 50 });
    expect(review.items.map(v => v.id)).toEqual(['VIO-B']);
    expect(review.total).toBe(1);
    expect(review.items[0].node_id).toBe('HX-01');
  });

  it('xử lý khiếu nại gọi POST /api/complaints/:id/resolve; thiếu lý do thì không gọi', async () => {
    const adapter = createFirebaseOfficerAdapter();
    await expect(adapter.resolveComplaint('CMP-1', 'dismiss', '  ')).rejects.toMatchObject({ code: 'NOTE_REQUIRED' });
    await adapter.resolveComplaint('CMP-1', 'dismiss', 'Biển không khớp');
    expect(calls).toEqual([{ method: 'POST', path: '/api/complaints/CMP-1/resolve', body: { action: 'dismiss', note: 'Biển không khớp' } }]);
    const list = await adapter.listComplaints({ status: 'open', page: 1, pageSize: 20 });
    expect(list.items[0]).toMatchObject({ id: 'CMP-1', plate: '51K-888.88', violation_status: 'paid', reason: 'Lý do một' });
  });

  it('lệnh đèn đi qua POST /api/commands (transport.sendCommand) và hiển thị đúng expired, rejected, không có trạm', async () => {
    const adapter = createFirebaseOfficerAdapter();
    await adapter.setSignalMode('smart');
    expect(sentCommands[0]).toEqual({ body: { type: 'signal.plan', payload: { mode: 'smart' } } });
    await adapter.overrideSignal({ node_id: 'HX-01', group: 1, duration_s: 30, reason: 'ưu tiên' });
    expect(sentCommands[1]).toEqual({ body: { type: 'signal.phase', payload: { node_id: 'HX-01', group: 1, duration_s: 30, reason: 'ưu tiên' } } });

    commandResult.status = 'expired';
    await expect(adapter.setSignalMode('fixed')).rejects.toMatchObject({ code: 'COMMAND_EXPIRED' });
    commandResult.status = 'rejected';
    commandResult.reason_code = 'BUSY';
    await expect(adapter.setSignalMode('fixed')).rejects.toBeInstanceOf(OfficerDataError);
    commandResult.status = 'applied';
    commandError = Object.assign(new Error('x'), { status: 409, code: 'STATION_UNAVAILABLE', message: 'Mở trang 3D để chạy trạm' });
    await expect(adapter.setSignalMode('smart')).rejects.toMatchObject({ code: 'STATION_UNAVAILABLE' });
  });

  it('duyệt cán bộ gọi POST /api/officers/:uid/approve; từ chối gọi /reject kèm lý do', async () => {
    table('officers').set('officerX', { fullName: 'Võ Thanh Mới', identityNumber: 'CB-9', role: 'officer', status: 'approved', createdAt: '2026-12-19T00:00:00.000Z' });
    const port = createFirebaseAdminPort();
    const result = await port.decideOfficerApplication('officerX', 'approve');
    expect(calls[0]).toMatchObject({ method: 'POST', path: '/api/officers/officerX/approve' });
    expect(result).toMatchObject({ uid: 'officerX', status: 'approved', role: 'officer' });
    calls.length = 0;
    table('officers').set('officerY', { fullName: 'Hồ Mới', identityNumber: 'CB-10', role: 'officer', status: 'rejected', createdAt: '2026-12-19T00:00:00.000Z', rejected_at: '2026-12-20T01:00:00.000Z' });
    const rejected = await port.decideOfficerApplication('officerY', 'reject');
    expect(calls[0]).toEqual({ method: 'POST', path: '/api/officers/officerY/reject', body: { reason: DEFAULT_REJECT_REASON } });
    expect(rejected).toMatchObject({ uid: 'officerY', status: 'rejected', role: 'citizen', decidedAt: '2026-12-20T01:00:00.000Z' });
  });

  it('KPI lấy từ snapshot() của transport', async () => {
    const kpi = await createFirebaseOfficerAdapter().getKpi();
    expect(kpi).toMatchObject({ wait_avg_s: 4, queue_max: 2, flow_per_min: 30, mode: 'fixed' });
  });
});
