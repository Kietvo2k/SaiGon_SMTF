import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useT } from '@/i18n';
import { formatDateTime } from '@/lib/format';
import { groupPublicAlerts, type PublicAlertsView } from '@/lib/alerts';
import { loadPublicAlerts } from '@/data/citizen';
import { alertSummaryText } from './labels';
import { LiveStatus } from './LiveStatus';

export function AlertsPanel() {
  const { t, lang } = useT();
  const [data, setData] = useState<PublicAlertsView | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setFailed(false);
    loadPublicAlerts()
      .then(result => {
        if (!alive) return;
        setData(result);
        setFailed(false);
      })
      .catch(() => {
        if (alive) setFailed(true);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [reloadKey]);

  const items = Array.isArray(data?.items) ? groupPublicAlerts(data!.items) : [];

  return (
    <Card aria-label={t('citizen.alerts.title')} aria-busy={loading}>
      <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0 pb-3">
        <CardTitle className="text-base">{t('citizen.alerts.title')}</CardTitle>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={loading}
          onClick={() => setReloadKey(key => key + 1)}
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          {t('citizen.alerts.refresh')}
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        <LiveStatus />
        {loading && !data && (
          <div className="space-y-2" role="status">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
            <span className="sr-only">{t('citizen.alerts.loading')}</span>
          </div>
        )}
        {failed && (
          <p className="text-sm text-destructive" role="alert">
            {t('citizen.alerts.failed')}
          </p>
        )}
        {data && items.length === 0 && !failed && (
          <p className="text-sm text-muted-foreground">{t('citizen.alerts.empty')}</p>
        )}
        {items.length > 0 && (
          <ul className="list-disc space-y-2 pl-5 text-sm">
            {items.map(item => (
              <li key={JSON.stringify([item.name, item.horizon_min])}>{alertSummaryText(t, lang, item)}</li>
            ))}
          </ul>
        )}
        {data?.updated_at && (
          <p className="text-xs text-muted-foreground">
            {t('citizen.alerts.updated', { date: formatDateTime(data.updated_at) })}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
