import { useT } from '@/i18n';
import { LIVE_STALE_MS, type LiveHeat } from '@/data/live-heat';

export interface LiveHeatBadgeProps {
  live: LiveHeat;
  /** Có máy chủ (chế độ firebase). Chế độ mẫu cục bộ không hiện nhãn, giữ như cũ. */
  enabled: boolean;
}

/** Nhãn nguồn của lớp nhiệt: trực tiếp, hoặc chưa có/cũ/lỗi và đang dùng lớp tĩnh "Dữ liệu mẫu". */
export function LiveHeatBadge({ live, enabled }: LiveHeatBadgeProps) {
  const { t } = useT();
  if (!enabled) return null;
  const sec = live.ageMs === null ? 0 : Math.round(live.ageMs / 1000);
  const staleSec = Math.round(LIVE_STALE_MS / 1000);

  let tone = 'border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-700 dark:bg-amber-950/80 dark:text-amber-50';
  let title: string;
  let detail: string | null = null;
  let sample = true;
  switch (live.status) {
    case 'live':
      tone = 'border-emerald-300 bg-emerald-50 text-emerald-950 dark:border-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-50';
      title = live.stationId ? t('map.live.badgeFrom', { station: live.stationId }) : t('map.live.badge');
      detail = t('map.live.age', { sec });
      sample = false;
      break;
    case 'stale':
      title = t('map.live.stale', { sec: staleSec });
      detail = t('map.live.staleHint');
      break;
    case 'error':
      title = t('map.live.error');
      detail = t('map.live.errorHint');
      break;
    case 'connecting':
      tone = 'border-border bg-background/95 text-foreground';
      title = t('map.live.connecting');
      sample = false;
      break;
    default:
      title = t('map.live.none');
      detail = t('map.live.noneHint');
  }

  return (
    <div
      className={`pointer-events-none absolute right-2 top-2 z-10 max-w-[min(20rem,calc(100%-1rem))] rounded-md border px-2 py-1 text-xs shadow ${tone}`}
      role="status"
      data-testid="live-heat-badge"
      data-live-status={live.status}
    >
      <p className="font-medium">
        {title}
        {sample && (
          <span className="ml-1.5 rounded bg-black/10 px-1 py-0.5 text-[11px] font-semibold dark:bg-white/15" data-testid="live-heat-sample">
            {t('map.live.sample')}
          </span>
        )}
      </p>
      {detail && <p className="opacity-90">{detail}</p>}
    </div>
  );
}
