import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { LogOut, Settings } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { ApiError, loadToken, saveToken } from '@/lib/api';
import { createAccount, currentSession, signInWithEmail, signOutSession, useDataMode } from '@/lib/backend';
import { DataModeBanner } from '@/components/DataModeBanner';
import { createFirebaseOfficerAdapter, registerOfficerOnServer } from '@/data/officer-firebase';
import {
  canControlSignals,
  createLocalOfficerAdapter,
  createSampleOfficerAdapter,
  officerTabsForRole,
  type OfficerAccount,
  type OfficerApplication,
  type OfficerDataPort,
  type OfficerTabKey
} from '@/data/officer';
import type { Kpi } from '@/lib/types';
import { OfficerAuth, RegistrationStatusScreen } from './OfficerAuth';
import { ViolationsPanel } from './ViolationsPanel';
import { ComplaintsPanel } from './ComplaintsPanel';
import { StatsPanel } from './StatsPanel';
import { ControlsPanel } from './ControlsPanel';
import { AuditPanel } from './AuditPanel';
import { PolicyPage } from './PolicyPage';
import { SosLink } from './SosLink';
import { officerErrorText, roleText } from './labels';

const TAB_LABEL_KEY: Record<OfficerTabKey, string> = {
  violations: 'officer.tab.violations',
  complaints: 'officer.tab.complaints',
  stats: 'officer.tab.stats',
  controls: 'officer.tab.controls',
  audit: 'officer.tab.audit'
};

type Session =
  | { kind: 'none' }
  | { kind: 'firebase' }
  | { kind: 'local'; uid: string }
  | { kind: 'sample' };

interface Notice {
  key?: string;
  text?: string;
}

function initialSession(): Session {
  const token = loadToken('officer');
  if (!token) return { kind: 'none' };
  if (token === 'sample') return { kind: 'sample' };
  if (token.startsWith('local:')) return { kind: 'local', uid: token.slice('local:'.length) };
  return { kind: 'firebase' };   // cờ phiên Firebase của tab; xác nhận lại bằng currentSession()
}

export function OfficerApp() {
  const { t } = useT();
  const location = useLocation();
  const mode = useDataMode();
  const [session, setSession] = useState<Session>(() => initialSession());
  const [account, setAccount] = useState<OfficerAccount | null>(null);
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState<Notice>({});
  const [tab, setTab] = useState<OfficerTabKey>('violations');
  const [tick, setTick] = useState(0);
  const [kpi, setKpi] = useState<Kpi>({});
  const [accountCheck, setAccountCheck] = useState(0);

  const endSession = useCallback((nextNotice?: Notice) => {
    void signOutSession();
    saveToken('officer', null);
    setSession({ kind: 'none' });
    setAccount(null);
    setKpi({});
    setNotice(nextNotice ?? {});
  }, []);

  const adapter: OfficerDataPort = useMemo(() => {
    if (session.kind === 'firebase') return createFirebaseOfficerAdapter();
    if (session.kind === 'local') return createLocalOfficerAdapter(session.uid);
    return createSampleOfficerAdapter();
  }, [session]);

  // Phiên Firebase chỉ giữ khi tab còn đăng nhập thật; không có máy chủ thì bỏ cờ phiên.
  useEffect(() => {
    if (session.kind !== 'firebase' || mode === 'checking') return undefined;
    let alive = true;
    if (mode === 'sample') {
      endSession({ key: 'mode.sample.body' });
      return undefined;
    }
    currentSession().then(found => {
      if (alive && !found) endSession();
    });
    return () => {
      alive = false;
    };
  }, [session.kind, mode, endSession]);

  // Nạp tài khoản theo phiên. Tài khoản chưa duyệt/bị từ chối vẫn ở lại màn trạng thái hồ sơ.
  useEffect(() => {
    if (session.kind === 'none') {
      setAccount(null);
      setChecking(false);
      return undefined;
    }
    let alive = true;
    setChecking(true);
    adapter
      .getMe()
      .then(info => {
        if (!alive) return;
        if (info.status === 'active' && officerTabsForRole(info.role).length === 0) {
          endSession({ key: 'officer.error.NOT_OFFICER' });
          return;
        }
        setAccount(info);
      })
      .catch(error => {
        if (!alive) return;
        if (error instanceof ApiError && error.status === 401) {
          endSession({ key: 'officer.error.session' });
        } else {
          endSession({ text: officerErrorText(t, error) });
        }
      })
      .finally(() => {
        if (alive) setChecking(false);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adapter, session, accountCheck, endSession]);

  // Luồng sự kiện từ adapter: cập nhật KPI trực tiếp, các thay đổi khác gom thành một nhịp tải lại.
  // Không còn polling 5/15/30 s; khi tab hiện lại thì tải lại một lần để bù sự kiện có thể đã lỡ.
  useEffect(() => {
    if (session.kind === 'none') return undefined;
    const stop = adapter.subscribe(event => {
      if (event.type === 'kpi.updated' && event.kpi) {
        setKpi(event.kpi);
      } else if (event.type === 'account.updated') {
        setAccountCheck(value => value + 1);
      } else {
        setTick(value => value + 1);
      }
    });
    const onVisibility = () => {
      try {
        if (document.visibilityState === 'visible') {
          setTick(value => value + 1);
          setAccountCheck(value => value + 1);
        }
      } catch {
        /* không có DOM */
      }
    };
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [adapter, session.kind]);

  const tabs = account ? officerTabsForRole(account.role) : [];
  const currentTab: OfficerTabKey | null = tabs.includes(tab) ? tab : tabs[0] ?? null;

  useEffect(() => {
    if (tabs.length === 0) return;
    adapter
      .getKpi()
      .then(setKpi)
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adapter, tabs.length, tick]);

  const handleFirebaseLogin = async (email: string, password: string) => {
    await signInWithEmail(email, password);
    saveToken('officer', 'fb');
    setNotice({});
    setSession({ kind: 'firebase' });
  };

  const handleFirebaseRegister = async (input: { email: string; password: string; fullName: string; identityNumber: string }) => {
    await createAccount(input.email, input.password, input.fullName);
    await registerOfficerOnServer({ identityNumber: input.identityNumber, fullName: input.fullName });
    saveToken('officer', 'fb');
    setNotice({});
    setSession({ kind: 'firebase' });
  };

  const handleSample = () => {
    saveToken('officer', 'sample');
    setNotice({});
    setSession({ kind: 'sample' });
  };

  const handleLocalRegistered = (application: OfficerApplication) => {
    const token = `local:${application.uid}`;
    saveToken('officer', token);
    setNotice({});
    setSession({ kind: 'local', uid: application.uid });
  };

  const noticeText = notice.key ? t(notice.key) : notice.text ?? '';

  if (location.pathname.replace(/\/+$/, '').endsWith('/policy')) {
    return <PolicyPage backTo="/officer" />;
  }

  if (session.kind === 'none') {
    return (
      <div className="space-y-3">
        <DataModeBanner mode={mode} />
        {mode !== 'checking' && (
          <OfficerAuth
            notice={noticeText}
            firebase={mode === 'firebase'}
            onFirebaseLogin={handleFirebaseLogin}
            onFirebaseRegister={handleFirebaseRegister}
            onSample={handleSample}
            onLocalRegistered={handleLocalRegistered}
          />
        )}
      </div>
    );
  }

  if (checking && !account) {
    return (
      <section className="mx-auto w-full max-w-3xl space-y-3 py-4">
        <p className="text-sm text-muted-foreground" role="status">
          {t('officer.loadingSession')}
        </p>
      </section>
    );
  }

  if (!account || account.status !== 'active') {
    if (account) {
      return (
        <RegistrationStatusScreen
          account={account}
          onCheck={() => {
            setNotice({});
            setAccountCheck(value => value + 1);
          }}
          onSignOut={() => endSession()}
        />
      );
    }
    return null;
  }

  const canControl = canControlSignals(account.role);
  const isAdmin = account.role === 'admin';

  return (
    <section className="mx-auto w-full max-w-6xl space-y-4 py-1 sm:py-2">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">{t('officer.title')}</h2>
          <p className="text-sm text-muted-foreground">{t('officer.subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SosLink />
          <Button asChild variant="outline" size="sm">
            <Link to="/officer/policy">{t('officer.policy.link')}</Link>
          </Button>
          {isAdmin && (
            <Button asChild variant="outline" size="sm">
              <Link to="/admin">
                <Settings aria-hidden="true" />
                {t('nav.admin')}
              </Link>
            </Button>
          )}
          <Button type="button" variant="ghost" size="sm" onClick={() => endSession()}>
            <LogOut aria-hidden="true" />
            {t('officer.signOut')}
          </Button>
        </div>
      </div>

      <DataModeBanner mode={session.kind === 'firebase' ? 'firebase' : 'sample'} />

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge variant="secondary">{roleText(t, account.role)}</Badge>
        <span className="text-muted-foreground">
          {t('officer.signedInAs', { name: account.displayName || account.username, role: roleText(t, account.role) })}
        </span>
      </div>

      <div
        className="grid grid-cols-2 gap-2 rounded-lg border bg-card p-3 sm:grid-cols-4"
        aria-label={t('officer.kpi.label')}
      >
        <div className="space-y-0.5">
          <p className="text-xs text-muted-foreground">{t('officer.kpi.waitAvg')}</p>
          <p className="text-sm font-semibold">
            {kpi.wait_avg_s != null ? t('officer.kpi.waitAvgValue', { value: kpi.wait_avg_s }) : '–'}
          </p>
        </div>
        <div className="space-y-0.5">
          <p className="text-xs text-muted-foreground">{t('officer.kpi.queueMax')}</p>
          <p className="text-sm font-semibold">{kpi.queue_max ?? '–'}</p>
        </div>
        <div className="space-y-0.5">
          <p className="text-xs text-muted-foreground">{t('officer.kpi.flow')}</p>
          <p className="text-sm font-semibold">
            {kpi.flow_per_min != null ? t('officer.kpi.flowValue', { value: kpi.flow_per_min }) : '–'}
          </p>
        </div>
        <div className="space-y-0.5">
          <p className="text-xs text-muted-foreground">{t('officer.kpi.mode')}</p>
          <p className="text-sm font-semibold">
            {kpi.mode
              ? t(kpi.mode === 'fixed' ? 'officer.mode.fixed' : kpi.mode === 'smart' ? 'officer.mode.smart' : kpi.mode)
              : '–'}
          </p>
        </div>
      </div>

      {noticeText && (
        <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="status">
          {noticeText}
        </p>
      )}

      <Separator />

      <div
        role="tablist"
        aria-label={t('officer.tabs.label')}
        className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1 sm:grid-cols-5"
      >
        {tabs.map(key => {
          const active = currentTab === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              id={`officer-tab-${key}`}
              aria-selected={active}
              aria-controls={`officer-panel-${key}`}
              onClick={() => setTab(key)}
              className={cn(
                'rounded-md px-3 py-2 text-sm font-medium transition-colors',
                active ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {t(TAB_LABEL_KEY[key])}
            </button>
          );
        })}
      </div>

      <div id={currentTab ? `officer-panel-${currentTab}` : undefined} role="tabpanel" aria-labelledby={currentTab ? `officer-tab-${currentTab}` : undefined}>
        {currentTab === 'violations' && <ViolationsPanel adapter={adapter} tick={tick} />}
        {currentTab === 'complaints' && <ComplaintsPanel adapter={adapter} tick={tick} />}
        {currentTab === 'stats' && <StatsPanel adapter={adapter} tick={tick} />}
        {currentTab === 'controls' && <ControlsPanel adapter={adapter} tick={tick} canControl={canControl} />}
        {currentTab === 'audit' && <AuditPanel adapter={adapter} tick={tick} />}
      </div>
    </section>
  );
}

export default OfficerApp;
