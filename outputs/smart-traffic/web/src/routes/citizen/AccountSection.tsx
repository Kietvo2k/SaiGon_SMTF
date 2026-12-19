import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useT } from '@/i18n';
import { loadToken, saveToken } from '@/lib/api';
import { connectSmartWs } from '@/lib/ws';
import {
  createApiCitizenAdapter,
  type CitizenDashboardData,
} from '@/data/citizen';
import { AuthPanel } from './AuthPanel';
import { DashboardContent } from './DashboardContent';
import { errorText } from './labels';

export function AccountSection() {
  const { t, lang } = useT();
  const [token, setToken] = useState<string | null>(() => loadToken('citizen'));
  const [dashboard, setDashboard] = useState<CitizenDashboardData | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [loading, setLoading] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const onUnauthorized = useCallback(() => {
    saveToken('citizen', null);
    setToken(null);
    setDashboard(null);
    setSessionExpired(true);
  }, []);

  const adapter = useMemo(
    () => (token ? createApiCitizenAdapter(token, onUnauthorized) : null),
    [token, onUnauthorized]
  );

  useEffect(() => {
    if (!token || !adapter) return undefined;
    let alive = true;
    setLoading(true);
    setError(null);
    adapter.loadDashboard('self')
      .then(data => {
        if (!alive) return;
        setDashboard(data);
        setSessionExpired(false);
      })
      .catch(err => {
        if (alive) setError(err);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [token, adapter, reloadKey]);

  useEffect(() => {
    if (!token) return undefined;
    return connectSmartWs(token, message => {
      if (message.event === 'notification.new') setReloadKey(key => key + 1);
      if (message.event === 'violation.updated' || message.event === 'complaint.updated') {
        setReloadKey(key => key + 1);
      }
    });
  }, [token]);

  const handleLoggedIn = (nextToken: string) => {
    saveToken('citizen', nextToken);
    setSessionExpired(false);
    setError(null);
    setToken(nextToken);
  };

  const signOut = () => {
    saveToken('citizen', null);
    setToken(null);
    setDashboard(null);
    setError(null);
    setSessionExpired(false);
  };

  if (!token) {
    return (
      <div className="space-y-4">
        {sessionExpired && (
          <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
            {t('citizen.error.session')}
          </p>
        )}
        <AuthPanel onLoggedIn={handleLoggedIn} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2">
        <p className="text-sm text-muted-foreground">
          {t('citizen.account.signedInAs', { name: dashboard?.profile.full_name || dashboard?.profile.username || '…' })}
        </p>
        <Button type="button" variant="outline" size="sm" onClick={signOut}>
          {t('citizen.account.signOut')}
        </Button>
      </div>

      {error != null && (
        <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
          {errorText(t, lang, error)}
        </p>
      )}

      {loading && !dashboard && (
        <p className="text-sm text-muted-foreground" role="status">
          {t('citizen.account.loading')}
        </p>
      )}

      {adapter && dashboard && (
        <DashboardContent
          profileId="self"
          data={dashboard}
          adapter={adapter}
          onData={setDashboard}
          sampleMode={false}
        />
      )}
    </div>
  );
}
