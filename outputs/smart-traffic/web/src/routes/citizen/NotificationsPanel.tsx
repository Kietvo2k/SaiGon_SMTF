import { useState } from 'react';
import { Bell } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useT } from '@/i18n';
import { formatDateTime } from '@/lib/format';
import type { CitizenDashboardData, CitizenDataPort } from '@/data/citizen';
import { errorText } from './labels';

interface Props {
  profileId: string;
  data: CitizenDashboardData;
  adapter: CitizenDataPort;
  onData: (data: CitizenDashboardData) => void;
}

export function NotificationsPanel({ profileId, data, adapter, onData }: Props) {
  const { t, lang } = useT();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const unreadIds = data.notifications.filter(item => !item.read_at).map(item => item.id);

  const markRead = async (ids: string[]) => {
    if (ids.length === 0) return;
    setBusy(true);
    setError('');
    try {
      const next = await adapter.markNotificationsRead(profileId, ids);
      onData(next);
    } catch (err) {
      setError(errorText(t, lang, err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card aria-label={t('citizen.notifications.title')}>
      <CardContent className="p-3 sm:p-4">
        <Button
          type="button"
          variant="ghost"
          className="flex h-auto w-full items-center justify-between gap-2 px-2 py-2"
          aria-expanded={open}
          aria-controls="citizen-notifications"
          onClick={() => setOpen(current => !current)}
        >
          <span className="flex items-center gap-2 text-sm font-medium">
            <Bell className="h-4 w-4" aria-hidden="true" />
            {t('citizen.notifications.title')}
          </span>
          {unreadIds.length > 0 && (
            <Badge variant="destructive">{t('citizen.notifications.unread', { n: unreadIds.length })}</Badge>
          )}
        </Button>

        {open && (
          <div id="citizen-notifications" className="mt-2 space-y-3 border-t pt-3">
            {data.notifications.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('citizen.notifications.empty')}</p>
            ) : (
              <>
                {unreadIds.length > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => markRead(unreadIds)}
                  >
                    {t('citizen.notifications.markAll')}
                  </Button>
                )}
                <ul className="space-y-2">
                  {data.notifications.map(item => (
                    <li
                      key={item.id}
                      className={
                        item.read_at
                          ? 'rounded-lg border px-3 py-2'
                          : 'rounded-lg border border-primary/40 bg-primary/5 px-3 py-2'
                      }
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-medium">{item.title}</p>
                        {!item.read_at && <Badge>{t('citizen.notifications.new')}</Badge>}
                      </div>
                      <p className="mt-1 text-sm text-muted-foreground">{item.body}</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {formatDateTime(item.created_at)}
                        {item.violation_id ? ` · ${t('citizen.notifications.violationRef', { id: item.violation_id })}` : ''}
                      </p>
                      {!item.read_at && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="mt-1 h-auto px-2 py-1"
                          disabled={busy}
                          onClick={() => markRead([item.id])}
                        >
                          {t('citizen.notifications.markOne')}
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {error && (
              <p className="text-sm text-destructive" role="alert">
                {error}
              </p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
