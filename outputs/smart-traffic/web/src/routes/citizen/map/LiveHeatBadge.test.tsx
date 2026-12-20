import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { I18nProvider } from '@/i18n';
import { emptyLiveHeat, parseLiveHeat, type LiveHeat } from '@/data/live-heat';
import { LiveHeatBadge } from './LiveHeatBadge';

const NOW = Date.parse('2026-12-20T05:00:00.000Z');

function html(live: LiveHeat, enabled = true): string {
  return renderToStaticMarkup(
    <I18nProvider>
      <LiveHeatBadge live={live} enabled={enabled} />
    </I18nProvider>
  );
}

describe('LiveHeatBadge', () => {
  it('chế độ mẫu cục bộ không hiện nhãn (giữ như cũ)', () => {
    expect(html(emptyLiveHeat('empty'), false)).toBe('');
  });

  it('số liệu mới: nhãn trực tiếp kèm trạm và tuổi, không có nhãn Dữ liệu mẫu', () => {
    const live = parseLiveHeat({ heat: { updated_at: new Date(NOW - 3000).toISOString(), station_id: 'STATION-3D-01' } }, NOW);
    const out = html(live);
    expect(out).toContain('data-live-status="live"');
    expect(out).toContain('STATION-3D-01');
    expect(out).toContain('cập nhật 3 giây trước');
    expect(out).not.toContain('Dữ liệu mẫu');
  });

  it('rỗng: Chưa có số liệu trực tiếp và Dữ liệu mẫu', () => {
    const out = html(emptyLiveHeat('empty'));
    expect(out).toContain('Chưa có số liệu trực tiếp');
    expect(out).toContain('Dữ liệu mẫu');
  });

  it('cũ, lỗi, sai hình dạng: đều báo dùng lớp tĩnh có nhãn Dữ liệu mẫu', () => {
    const stale = parseLiveHeat({ heat: { updated_at: new Date(NOW - 120_000).toISOString() } }, NOW);
    expect(html(stale)).toContain('đã cũ');
    expect(html(stale)).toContain('Dữ liệu mẫu');
    expect(html(emptyLiveHeat('error'))).toContain('Chưa đọc được số liệu trực tiếp');
    expect(html(emptyLiveHeat('invalid'))).toContain('Chưa có số liệu trực tiếp');
  });

  it('đang kết nối: chưa gán nhãn Dữ liệu mẫu', () => {
    const out = html(emptyLiveHeat('connecting'));
    expect(out).toContain('Đang kết nối');
    expect(out).not.toContain('Dữ liệu mẫu');
  });
});
