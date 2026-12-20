import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useT } from '@/i18n';
import { ApiError } from '@/lib/api';
import { currentSession, signOutSession, subscribeLive, type FbSession } from '@/lib/backend';
import { createFirebaseCitizenAdapter } from '@/data/citizen-firebase';
import type { CitizenDashboardData } from '@/data/citizen';
import { AuthPanel } from './AuthPanel';
import { DashboardContent } from './DashboardContent';
import { errorText } from './labels';

// Độ trễ gộp sự kiện trước khi tải lại hồ sơ: đủ để gộp một lô sự kiện, vẫn nằm trong 2 giây của PLAN §M3-OFFICER.
const LIVE_RELOAD_MS = 150;

export function AccountSection() {
  const { t, lang } = useT();
  const [session, setSession] = useState<FbSession | null>(null);
  const [restoring, setRestoring] = useState(true);
  const [dashboard, setDashboard] = useState<CitizenDashboardData | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [notCitizen, setNotCitizen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [liveAt, setLiveAt] = useState<number | null>(null);
  const first = useRef(true);

  const adapter = useMemo(() => (session ? createFirebaseCitizenAdapter() : null), [session]);

  const signOut = useCallback(async () => {
    await signOutSession();
    setSession(null);
    setDashboard(null);
    setError(null);
  }, []);

  // Khôi phục phiên của tab này sau khi tải lại trang.
  useEffect(() => {
    let alive = true;
    currentSession()
      .then(restored => {
        if (!alive) return;
        if (restored && restored.role === 'citizen') setSession(restored);
      })
      .finally(() => {
        if (alive) setRestoring(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!adapter) return undefined;
    let alive = true;
    // Lần đầu hiện "đang tải"; tải lại do sự kiện thì giữ nguyên màn hình, chỉ thay số liệu.
    if (first.current) setLoading(true);
    adapter.loadDashboard('self')
      .then(data => {
        if (!alive) return;
        first.current = false;
        setDashboard(data);
        setError(null);
        setLiveAt(Date.now());
      })
      .catch(err => {
        if (!alive) return;
        if (err instanceof ApiError && err.status === 401) {
          void signOut();
          setSessionExpired(true);
        } else {
          setError(err);
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [adapter, reloadKey, signOut]);

  // Đổi từ phía cán bộ: sự kiện RTDB live/events (transport.subscribe) → tải lại hồ sơ, không reload trang.
  useEffect(() => {
    if (!adapter) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = subscribeLive(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setReloadKey(key => key + 1), LIVE_RELOAD_MS);
    });
    return () => {
      if (timer) clearTimeout(timer);
      stop();
    };
  }, [adapter]);

  const handleLoggedIn = (next: FbSession) => {
    if (next.role !== 'citizen') {
      setNotCitizen(true);
      void signOutSession();
      return;
    }
    first.current = true;
    setNotCitizen(false);
    setSessionExpired(false);
    setError(null);
    setSession(next);
  };

  if (restoring) {
    return (
      <p className="text-sm text-muted-foreground" role="status">
        {t('citizen.account.loading')}
      </p>
    );
  }

  if (!session) {
    return (
      <div className="space-y-4">
        {sessionExpired && (
          <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
            {t('citizen.error.session')}
          </p>
        )}
        {notCitizen && (
          <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
            {t('citizen.error.NOT_CITIZEN')}
          </p>
        )}
        <AuthPanel onLoggedIn={handleLoggedIn} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2">
        <p className="text-sm text-muted-foreground" data-testid="citizen-signed-in">
          {t('citizen.account.signedInAs', { name: dashboard?.profile.full_name || session.displayName || session.email || '…' })}
        </p>
        <div className="flex items-center gap-3">
          {liveAt && (
            <span className="text-xs text-muted-foreground" data-testid="citizen-live-at" data-live-at={liveAt}>
              {t('citizen.account.live')}
            </span>
          )}
          <Button type="button" variant="outline" size="sm" onClick={() => void signOut()}>
            {t('citizen.account.signOut')}
          </Button>
        </div>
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
