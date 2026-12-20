import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createLiveHeatStore,
  LIVE_STALE_MS,
  mergeLiveSegments,
  parseLiveHeat,
  reage,
  type LiveHeatListen
} from './live-heat';

const NOW = Date.parse('2026-12-20T05:00:00.000Z');
const iso = (agoS: number) => new Date(NOW - agoS * 1000).toISOString();

function payload(agoS: number, levels: unknown = [[33, 0.9], [34, 0.5]]) {
  return { heat: { t_sim: 10, levels, alerts: [{ edge: 33 }], updated_at: iso(agoS), station_id: 'STATION-3D-01' } };
}

describe('parseLiveHeat', () => {
  it('payload đúng: có mức theo cạnh, trạm và số cảnh báo', () => {
    const live = parseLiveHeat(payload(3), NOW);
    expect(live.status).toBe('live');
    expect(live.levels.get(33)).toBe(0.9);
    expect(live.levels.get(34)).toBe(0.5);
    expect(live.ageMs).toBe(3000);
    expect(live.stationId).toBe('STATION-3D-01');
    expect(live.alertCount).toBe(1);
  });

  it('khoá metrics đi kèm không ảnh hưởng', () => {
    const raw = { ...payload(1), metrics: { fps: 60, updated_at: iso(1) } };
    expect(parseLiveHeat(raw, NOW).status).toBe('live');
  });

  it('mảng thưa của RTDB (object khoá số) vẫn đọc được', () => {
    const live = parseLiveHeat(payload(1, { 0: { 0: 33, 1: 0.7 }, 2: [35, 0.2] }), NOW);
    expect(live.levels.get(33)).toBe(0.7);
    expect(live.levels.get(35)).toBe(0.2);
  });

  it('cặp sai bị bỏ, mức kẹp về 0..1', () => {
    const live = parseLiveHeat(payload(1, [[1, 2], [2, -1], ['x', 0.5], [3.5, 0.5], [-4, 0.5], [5, 'a'], [6], 'rác', [7, 0.4]]), NOW);
    expect([...live.levels.entries()].sort()).toEqual([[1, 1], [2, 0], [7, 0.4]]);
  });

  it('không có levels (mọi cạnh dưới 0,05) vẫn là số liệu trực tiếp, mức rỗng', () => {
    const raw = { heat: { updated_at: iso(2), station_id: 'S' } };
    const live = parseLiveHeat(raw, NOW);
    expect(live.status).toBe('live');
    expect(live.levels.size).toBe(0);
  });

  it('cũ hơn 60 giây thì stale; đúng 60 giây vẫn live', () => {
    expect(parseLiveHeat(payload(61), NOW).status).toBe('stale');
    expect(parseLiveHeat(payload(LIVE_STALE_MS / 1000), NOW).status).toBe('live');
  });

  it('mốc thời gian ở tương lai (lệch đồng hồ) không âm tuổi', () => {
    const live = parseLiveHeat(payload(-30), NOW);
    expect(live.status).toBe('live');
    expect(live.ageMs).toBe(0);
  });

  it('rỗng: null, undefined, object trống, thiếu heat', () => {
    for (const raw of [null, undefined, {}, { metrics: { updated_at: iso(1) } }, { heat: null }]) {
      expect(parseLiveHeat(raw, NOW).status).toBe('empty');
    }
  });

  it('sai hình dạng: heat không phải object, thiếu hoặc sai updated_at, levels không phải mảng', () => {
    expect(parseLiveHeat({ heat: 'x' }, NOW).status).toBe('invalid');
    expect(parseLiveHeat({ heat: { levels: [] } }, NOW).status).toBe('invalid');
    expect(parseLiveHeat({ heat: { updated_at: 'hôm qua', levels: [] } }, NOW).status).toBe('invalid');
    expect(parseLiveHeat({ heat: { updated_at: iso(1), levels: 'rác' } }, NOW).status).toBe('invalid');
    expect(parseLiveHeat('chuỗi', NOW).status).toBe('empty');
  });

  it('reage đổi live sang stale theo đồng hồ, không đọc lại dữ liệu', () => {
    const live = parseLiveHeat(payload(50), NOW);
    expect(reage(live, NOW + 5_000).status).toBe('live');
    expect(reage(live, NOW + 15_000).status).toBe('stale');
    const empty = parseLiveHeat(null, NOW);
    expect(reage(empty, NOW + 999_000)).toBe(empty);
  });
});

describe('mergeLiveSegments', () => {
  const staticSegs = [
    { edge: 33, level: 0.2, band: 1 },
    { edge: 34, level: 0.2, band: 1 },
    { edge: 35, level: 0.2, band: 1 }
  ];
  it('cạnh trạm không liệt kê là mức 0; cạnh chỉ có ở trạm vẫn được giữ', () => {
    const merged = mergeLiveSegments(staticSegs, new Map([[33, 0.9], [99, 0.65]]));
    expect(merged).toEqual([
      { edge: 33, level: 0.9, band: 4 },
      { edge: 34, level: 0, band: 0 },
      { edge: 35, level: 0, band: 0 },
      { edge: 99, level: 0.65, band: 3 }
    ]);
  });
});

describe('createLiveHeatStore', () => {
  let now = NOW;
  let attachCount: number;
  let detachCount: number;
  let push: (raw: unknown) => void;
  let fail: () => void;
  let listen: LiveHeatListen;

  beforeEach(() => {
    vi.useFakeTimers();
    now = NOW;
    attachCount = 0;
    detachCount = 0;
    listen = (onData, onError) => {
      attachCount += 1;
      push = onData;
      fail = () => onError(new Error('permission_denied'));
      return () => {
        detachCount += 1;
      };
    };
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const make = () => createLiveHeatStore({ listen, now: () => now, tickMs: 5_000 });

  it('một listener cho nhiều người đăng ký; huỷ khi người cuối rời', () => {
    const store = make();
    expect(attachCount).toBe(0);
    const a = vi.fn();
    const b = vi.fn();
    const offA = store.subscribe(a);
    const offB = store.subscribe(b);
    expect(attachCount).toBe(1);
    expect(store.attached()).toBe(1);
    offA();
    expect(detachCount).toBe(0);
    offB();
    expect(detachCount).toBe(1);
    expect(store.attached()).toBe(0);
    offB(); // huỷ lặp không làm gì thêm
    expect(detachCount).toBe(1);
  });

  it('đăng ký lại sau khi huỷ thì gắn listener mới và bắt đầu từ connecting', () => {
    const store = make();
    const off = store.subscribe(() => undefined);
    push(payload(1));
    expect(store.getSnapshot().status).toBe('live');
    off();
    expect(store.getSnapshot().status).toBe('connecting');
    store.subscribe(() => undefined);
    expect(attachCount).toBe(2);
  });

  it('dữ liệu mới thông báo cho người đăng ký và snapshot đổi', () => {
    const store = make();
    const cb = vi.fn();
    store.subscribe(cb);
    expect(store.getSnapshot().status).toBe('connecting');
    push(payload(1, [[33, 0.9]]));
    expect(cb).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot().levels.get(33)).toBe(0.9);
    push(null);
    expect(store.getSnapshot().status).toBe('empty');
  });

  it('tự chuyển sang stale khi trạm ngừng ghi, không cần dữ liệu mới', () => {
    const store = make();
    store.subscribe(() => undefined);
    push(payload(0));
    expect(store.getSnapshot().status).toBe('live');
    now += 50_000;
    vi.advanceTimersByTime(50_000);
    expect(store.getSnapshot().status).toBe('live');
    now += 15_000;
    vi.advanceTimersByTime(15_000);
    expect(store.getSnapshot().status).toBe('stale');
  });

  it('bộ đếm giờ dừng khi người cuối rời đi', () => {
    const store = make();
    const off = store.subscribe(() => undefined);
    off();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('lỗi đọc RTDB thì status error; dữ liệu đến sau đó phục hồi', () => {
    const store = make();
    store.subscribe(() => undefined);
    fail();
    expect(store.getSnapshot().status).toBe('error');
    push(payload(1));
    expect(store.getSnapshot().status).toBe('live');
  });

  it('listen ném lỗi khi gắn thì status error, không ném ra ngoài', () => {
    const store = createLiveHeatStore({
      listen: () => {
        throw new Error('không có database');
      },
      now: () => now
    });
    expect(() => store.subscribe(() => undefined)).not.toThrow();
    expect(store.getSnapshot().status).toBe('error');
  });
});
