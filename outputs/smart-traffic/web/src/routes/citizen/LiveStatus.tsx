import { useT } from '@/i18n';
import { useDataMode, useLiveSnapshot } from '@/lib/backend';

/** Trạng thái trực tiếp công khai: snapshot() + subscribe() (RTDB live/*), không polling Firestore. Chỉ hiện khi có máy chủ. */
export function LiveStatus() {
  const { t } = useT();
  const mode = useDataMode();
  const live = useLiveSnapshot(mode === 'firebase');
  if (mode !== 'firebase') return null;
  const snap = live.snapshot;
  const station = snap?.station.status ?? 'missing';
  const counters = snap?.counters ?? null;
  return (
    <div className="rounded-lg border bg-card px-3 py-2 text-sm" data-testid="live-status" data-station={station} data-last-seq={snap?.last_seq ?? ''}>
      <p className="font-medium">{t('citizen.live.title')}</p>
      {!snap && !live.failed && <p className="text-muted-foreground">{t('citizen.alerts.loading')}</p>}
      {live.failed && !snap && <p className="text-destructive" role="alert">{t('citizen.live.failed')}</p>}
      {snap && (
        <>
          <p className="text-muted-foreground" data-testid="live-station">
            {station === 'active'
              ? t('citizen.live.stationActive')
              : station === 'stale'
                ? t('citizen.live.stationStale')
                : t('citizen.live.stationMissing')}
          </p>
          {counters && (
            <p className="text-muted-foreground" data-testid="live-counters">
              {t('citizen.live.counters', { review: counters.pendingReview, due: counters.due, done: counters.completed })}
            </p>
          )}
          {live.updatedAt && (
            <p className="text-xs text-muted-foreground">
              {t('citizen.live.updated', { time: new Date(live.updatedAt).toLocaleTimeString() })}
            </p>
          )}
        </>
      )}
    </div>
  );
}
