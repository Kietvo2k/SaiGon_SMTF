import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useT } from '@/i18n';
import { formatDateTime } from '@/lib/format';
import { OFFICER_REGISTRY_KEY, createAdminPort, subscribeOfficerRegistry, type AdminPort, type OfficerDecision, type OfficerApplication } from '@/data/officer';
import { applicationStatusText, officerErrorText, roleText } from '../officer/labels';

type Filter = 'pending' | 'all';

export interface PendingOfficersTableProps {
  applications: OfficerApplication[];
  busyUid: string | null;
  onDecision: (application: OfficerApplication, decision: OfficerDecision) => void;
}

export function PendingOfficersTable({ applications, busyUid, onDecision }: PendingOfficersTableProps) {
  const { t } = useT();
  return (
    <div className="rounded-lg border">
      <Table aria-label={t('admin.pending.title')}>
        <TableHeader>
          <TableRow>
            <TableHead>{t('admin.pending.colName')}</TableHead>
            <TableHead>{t('admin.pending.colUsername')}</TableHead>
            <TableHead className="hidden md:table-cell">{t('admin.pending.colSampleId')}</TableHead>
            <TableHead className="hidden lg:table-cell">{t('admin.pending.colEmail')}</TableHead>
            <TableHead className="hidden lg:table-cell">{t('admin.pending.colSubmittedAt')}</TableHead>
            <TableHead>{t('admin.pending.colStatus')}</TableHead>
            <TableHead>{t('admin.pending.colActions')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {applications.map(application => {
            const name = application.displayName || application.username;
            const pending = application.status === 'pending';
            return (
              <TableRow key={application.uid} data-application-uid={application.uid} data-status={application.status}>
                <TableCell>
                  <span className="block font-medium">{name}</span>
                  <span className="text-xs text-muted-foreground">{roleText(t, application.role)}</span>
                </TableCell>
                <TableCell className="font-mono text-xs">{application.username}</TableCell>
                <TableCell className="hidden font-mono text-xs md:table-cell">{application.sampleIdNumber}</TableCell>
                <TableCell className="hidden text-xs lg:table-cell">{application.email || '–'}</TableCell>
                <TableCell className="hidden whitespace-nowrap text-xs lg:table-cell">
                  {formatDateTime(application.createdAt)}
                </TableCell>
                <TableCell>
                  <Badge
                    variant={
                      application.status === 'pending'
                        ? 'secondary'
                        : application.status === 'approved'
                          ? 'default'
                          : 'destructive'
                    }
                  >
                    {applicationStatusText(t, application.status)}
                  </Badge>
                </TableCell>
                <TableCell>
                  {pending ? (
                    <div className="flex flex-wrap gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        disabled={busyUid === application.uid}
                        aria-label={t('admin.pending.approveAria', { name })}
                        onClick={() => onDecision(application, 'approve')}
                      >
                        {t('admin.pending.approve')}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        disabled={busyUid === application.uid}
                        aria-label={t('admin.pending.rejectAria', { name })}
                        onClick={() => onDecision(application, 'reject')}
                      >
                        {t('admin.pending.reject')}
                      </Button>
                    </div>
                  ) : (
                    <span className="text-xs text-muted-foreground">–</span>
                  )}
                </TableCell>
              </TableRow>
            );
          })}
          {applications.length === 0 && (
            <TableRow>
              <TableCell colSpan={7} className="py-6 text-center text-sm text-muted-foreground">
                {t('admin.pending.empty')}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  );
}

export function AdminApp() {
  const { t } = useT();
  const port: AdminPort = useMemo(() => createAdminPort(), []);
  const [applications, setApplications] = useState<OfficerApplication[]>([]);
  const [filter, setFilter] = useState<Filter>('pending');
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(() => {
    let alive = true;
    setLoading(true);
    port
      .listOfficerApplications()
      .then(list => {
        if (!alive) return;
        setApplications(list);
        setError(null);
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
  }, [port]);

  useEffect(() => load(), [load, reloadKey]);

  useEffect(() => {
    const offRegistry = subscribeOfficerRegistry(() => setReloadKey(key => key + 1));
    const onStorage = (event: StorageEvent) => {
      if (event.key === OFFICER_REGISTRY_KEY) setReloadKey(key => key + 1);
    };
    if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);
    return () => {
      offRegistry();
      if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
    };
  }, []);

  const decide = async (application: OfficerApplication, decision: OfficerDecision) => {
    setBusyUid(application.uid);
    setFlash(null);
    try {
      const updated = await port.decideOfficerApplication(application.uid, decision);
      const name = updated.displayName || updated.username;
      setFlash({
        ok: true,
        text:
          decision === 'approve'
            ? t('admin.pending.approved', { name, role: roleText(t, updated.role) })
            : t('admin.pending.rejected', { name })
      });
      setReloadKey(key => key + 1);
    } catch (err) {
      setFlash({ ok: false, text: officerErrorText(t, err) });
    } finally {
      setBusyUid(null);
    }
  };

  const visible = filter === 'pending'
    ? applications.filter(item => item.status === 'pending')
    : applications;

  return (
    <section className="mx-auto w-full max-w-6xl space-y-4 py-1 sm:py-2">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">{t('admin.title')}</h2>
          <p className="text-sm text-muted-foreground">{t('admin.subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to="/officer">
              <ShieldCheck aria-hidden="true" />
              {t('admin.nav.officer')}
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to="/officer/policy">{t('admin.nav.policy')}</Link>
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-lg">{t('admin.pending.title')}</CardTitle>
          <CardDescription>{t('admin.pending.subtitle')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1.5">
              <label htmlFor="admin-pending-filter" className="text-sm font-medium">
                {t('admin.pending.filter')}
              </label>
              <select
                id="admin-pending-filter"
                value={filter}
                onChange={event => setFilter(event.currentTarget.value as Filter)}
                className="flex h-9 min-w-48 rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                <option value="pending">{t('admin.pending.filterPending')}</option>
                <option value="all">{t('admin.pending.filterAll')}</option>
              </select>
            </div>
            <p className="text-sm text-muted-foreground">{t('admin.pending.total', { n: visible.length })}</p>
          </div>

          <p className="rounded-lg border border-amber-500/40 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200" role="note">
            {t('admin.pending.note')}
          </p>

          {flash && (
            <p
              className={
                flash.ok
                  ? 'rounded-lg border border-emerald-500/30 bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                  : 'rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive'
              }
              role={flash.ok ? 'status' : 'alert'}
            >
              {flash.text}
            </p>
          )}
          {error != null && (
            <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
              {officerErrorText(t, error)}
            </p>
          )}

          {loading && applications.length === 0 ? (
            <p className="text-sm text-muted-foreground" role="status">
              {t('officer.loadingSession')}
            </p>
          ) : (
            <PendingOfficersTable applications={visible} busyUid={busyUid} onDecision={decide} />
          )}
        </CardContent>
      </Card>
    </section>
  );
}

export function AdminRoute() {
  return <AdminApp />;
}

export function Component() {
  return <AdminRoute />;
}

export default AdminApp;
