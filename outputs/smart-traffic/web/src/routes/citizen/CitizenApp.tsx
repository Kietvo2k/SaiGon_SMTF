import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { MapPin } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { useDataMode } from '@/lib/backend';
import { DataModeBanner } from '@/components/DataModeBanner';
import {
  createSampleCitizenAdapter,
  type CitizenDashboardData,
  type CitizenProfileSummary,
} from '@/data/citizen';
import { DashboardContent } from './DashboardContent';
import { LookupPanel } from './LookupPanel';
import { AlertsPanel } from './AlertsPanel';
import { AccountSection } from './AccountSection';
import { errorText } from './labels';

type Tab = 'profile' | 'lookup' | 'alerts' | 'account';

const TABS: readonly { key: Tab; labelKey: string }[] = [
  { key: 'profile', labelKey: 'citizen.tab.profile' },
  { key: 'lookup', labelKey: 'citizen.tab.lookup' },
  { key: 'alerts', labelKey: 'citizen.tab.alerts' },
  { key: 'account', labelKey: 'citizen.tab.account' },
];

export function CitizenApp() {
  const { t, lang } = useT();
  const mode = useDataMode();
  const [tab, setTab] = useState<Tab>('profile');
  const sampleAdapter = useMemo(() => createSampleCitizenAdapter(), []);
  const [profiles, setProfiles] = useState<CitizenProfileSummary[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState('');
  const [dashboard, setDashboard] = useState<CitizenDashboardData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);

  // Có máy chủ thì hồ sơ thật nằm ở tab tài khoản; hồ sơ mẫu chỉ còn ở chế độ "Dữ liệu mẫu".
  useEffect(() => {
    if (mode === 'firebase') setTab(current => (current === 'profile' ? 'account' : current));
  }, [mode]);

  useEffect(() => {
    if (mode !== 'sample') return undefined;
    let alive = true;
    sampleAdapter.listProfiles()
      .then(list => {
        if (!alive) return;
        setProfiles(list);
        setSelectedProfileId(current => current || list[0]?.id || '');
      })
      .catch(err => {
        if (alive) setError(err);
      });
    return () => {
      alive = false;
    };
  }, [sampleAdapter, mode]);

  useEffect(() => {
    if (mode !== 'sample' || !selectedProfileId) return undefined;
    let alive = true;
    setLoading(true);
    setError(null);
    sampleAdapter.loadDashboard(selectedProfileId)
      .then(data => {
        if (!alive) return;
        setDashboard(data);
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
  }, [sampleAdapter, selectedProfileId, mode]);

  const selectProfile = (id: string) => {
    if (id === selectedProfileId) return;
    setDashboard(null);
    setLoading(true);
    setSelectedProfileId(id);
  };

  const visibleTabs = mode === 'firebase' ? TABS.filter(item => item.key !== 'profile') : TABS;

  return (
    <section className="mx-auto w-full max-w-5xl space-y-4 py-1 sm:py-2">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">{t('citizen.title')}</h2>
          <p className="text-sm text-muted-foreground">{t('citizen.subtitle')}</p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link to="/citizen/map">
            <MapPin className="h-4 w-4" aria-hidden="true" />
            {t('citizen.mapLink')}
          </Link>
        </Button>
      </div>

      <DataModeBanner mode={mode} />

      <div
        role="tablist"
        aria-label={t('citizen.tabs.label')}
        className={cn('grid grid-cols-2 gap-1 rounded-lg bg-muted p-1', visibleTabs.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-4')}
      >
        {visibleTabs.map(item => {
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              id={`citizen-tab-${item.key}`}
              aria-selected={active}
              aria-controls={`citizen-panel-${item.key}`}
              onClick={() => setTab(item.key)}
              className={cn(
                'rounded-md px-3 py-2 text-sm font-medium transition-colors',
                active
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {t(item.labelKey)}
            </button>
          );
        })}
      </div>

      <div
        id={`citizen-panel-${tab}`}
        role="tabpanel"
        aria-labelledby={`citizen-tab-${tab}`}
      >
        {tab === 'profile' && mode === 'sample' && (
          <div className="space-y-4">
            {error != null && (
              <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
                {errorText(t, lang, error)}
              </p>
            )}
            {loading && !dashboard && (
              <p className="text-sm text-muted-foreground" role="status">
                {t('citizen.loading')}
              </p>
            )}
            {dashboard && (
              <DashboardContent
                key={selectedProfileId}
                profileId={selectedProfileId}
                data={dashboard}
                adapter={sampleAdapter}
                onData={setDashboard}
                sampleProfiles={profiles}
                onSelectProfile={selectProfile}
                sampleMode
              />
            )}
          </div>
        )}
        {tab === 'lookup' && <LookupPanel />}
        {tab === 'alerts' && <AlertsPanel />}
        {tab === 'account' && mode === 'firebase' && <AccountSection />}
        {tab === 'account' && mode !== 'firebase' && (
          <p className="rounded-lg border bg-card px-3 py-2 text-sm text-muted-foreground" role="status">
            {mode === 'checking' ? t('mode.checking') : t('citizen.account.needsServer')}
          </p>
        )}
      </div>
    </section>
  );
}
