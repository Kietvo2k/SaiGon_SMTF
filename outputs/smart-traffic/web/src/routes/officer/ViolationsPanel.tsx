import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { formatDateTime } from '@/lib/format';
import {
  allowedViolationActions,
  type OfficerDataPort,
  type ViolationAction
} from '@/data/officer';
import type { OfficerViolation } from '@/lib/types';
import { OfficerPager, pageCount } from './OfficerPager';
import {
  officerErrorText,
  penaltyDetailText,
  penaltyText,
  statusLabelText,
  violationLabelText
} from './labels';

type ViolationFilter = 'needs_review' | 'confirmed' | 'notified' | 'disputed' | 'appealed' | 'paid' | 'dismissed' | 'new' | 'all';

const FILTERS: readonly ViolationFilter[] = [
  'needs_review',
  'confirmed',
  'notified',
  'disputed',
  'appealed',
  'paid',
  'dismissed',
  'new',
  'all'
];
const PAGE_SIZE = 50;

const ACTION_LABEL_KEY: Record<ViolationAction, string> = {
  confirm: 'officer.violations.action.confirm',
  dismiss: 'officer.violations.action.dismiss',
  notify: 'officer.violations.action.notify',
  'needs-review': 'officer.violations.action.needsReview'
};

const ACTION_SUCCESS_KEY: Record<ViolationAction, string> = {
  confirm: 'officer.violations.success.confirm',
  dismiss: 'officer.violations.success.dismiss',
  notify: 'officer.violations.success.notify',
  'needs-review': 'officer.violations.success.needsReview'
};

export interface FlashMessage {
  ok: boolean;
  text: string;
}

export function TransitionActions({
  violation,
  busy,
  onAction
}: {
  violation: OfficerViolation;
  busy?: boolean;
  onAction: (action: ViolationAction) => void;
}) {
  const { t } = useT();
  const actions = allowedViolationActions(violation.status);
  if (actions.length === 0) return <span className="text-xs text-muted-foreground">–</span>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {actions.map(action => (
        <Button
          key={action}
          type="button"
          size="sm"
          data-action={action}
          disabled={busy}
          variant={action === 'dismiss' ? 'destructive' : action === 'needs-review' ? 'outline' : 'default'}
          onClick={() => onAction(action)}
        >
          {t(ACTION_LABEL_KEY[action])}
        </Button>
      ))}
    </div>
  );
}

export function ViolationsPanel({ adapter, tick }: { adapter: OfficerDataPort; tick: number }) {
  const { t, lang } = useT();
  const [filter, setFilter] = useState<ViolationFilter>('needs_review');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<OfficerViolation[]>([]);
  const [total, setTotal] = useState(0);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [flash, setFlash] = useState<FlashMessage | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    adapter
      .listViolations({ status: filter, page, pageSize: PAGE_SIZE })
      .then(result => {
        if (!alive) return;
        setItems(result.items);
        setTotal(result.total);
        setLoadError(null);
      })
      .catch(error => {
        if (alive) setLoadError(error);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [adapter, filter, page, tick, reloadKey]);

  const act = async (violation: OfficerViolation, action: ViolationAction) => {
    setBusyId(violation.id);
    setFlash(null);
    try {
      await adapter.transitionViolation(violation.id, action, { fromStatus: violation.status });
      setFlash({ ok: true, text: t(ACTION_SUCCESS_KEY[action]) });
      setReloadKey(key => key + 1);
    } catch (error) {
      setFlash({ ok: false, text: officerErrorText(t, error) });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="space-y-3" aria-label={t('officer.violations.title')}>
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-lg">{t('officer.violations.title')}</CardTitle>
          <CardDescription>{t('officer.violations.subtitle')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1.5">
              <label htmlFor="violation-filter" className="text-sm font-medium">
                {t('officer.violations.filterLabel')}
              </label>
              <select
                id="violation-filter"
                value={filter}
                onChange={event => {
                  setFilter(event.target.value as ViolationFilter);
                  setPage(1);
                }}
                className="flex h-9 min-w-52 rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                {FILTERS.map(value => (
                  <option key={value} value={value}>
                    {t(`officer.violations.filter.${value}`)}
                  </option>
                ))}
              </select>
            </div>
            <p className="text-sm text-muted-foreground" data-testid="violations-total">
              {t('officer.violations.total', { n: total })}
            </p>
          </div>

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
          {loadError != null && (
            <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
              {officerErrorText(t, loadError)}
            </p>
          )}

          <div className="rounded-lg border">
            <Table aria-label={t('officer.violations.title')} className="stack-table">
              <TableHeader>
                <TableRow>
                  <TableHead className="hidden sm:table-cell">{t('officer.violations.col.code')}</TableHead>
                  <TableHead>{t('officer.violations.col.plate')}</TableHead>
                  <TableHead>{t('officer.violations.col.violation')}</TableHead>
                  <TableHead className="hidden lg:table-cell">{t('officer.violations.col.time')}</TableHead>
                  <TableHead className="hidden md:table-cell">{t('officer.violations.col.junction')}</TableHead>
                  <TableHead className="hidden xl:table-cell">{t('officer.violations.col.fine')}</TableHead>
                  <TableHead>{t('officer.violations.col.status')}</TableHead>
                  <TableHead>{t('officer.violations.col.actions')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map(violation => (
                  <TableRow key={violation.id} data-violation-id={violation.id} data-status={violation.status}>
                    <TableCell className="stack-hide hidden font-mono text-xs sm:table-cell">{violation.id}</TableCell>
                    <TableCell>
                      <span className="font-mono text-xs">{violation.plate}</span>
                      {violation.priority_flag && (
                        <Badge variant="secondary" className="ml-1" title={violation.priority_reason ?? undefined}>
                          {t('officer.violations.priority')}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="max-w-56 whitespace-normal">
                      {violationLabelText(t, lang, violation.violation_code)}
                    </TableCell>
                    <TableCell data-label={t('officer.violations.col.time')} className="hidden whitespace-nowrap text-xs lg:table-cell">
                      {formatDateTime(violation.occurred_at)}
                    </TableCell>
                    <TableCell data-label={t('officer.violations.col.junction')} className="hidden font-mono text-xs md:table-cell">{violation.node_id}</TableCell>
                    <TableCell data-label={t('officer.violations.col.fine')} className="hidden xl:table-cell">
<div className="min-w-0">
                      <span className="block text-xs">{penaltyText(t, violation.penalty)}</span>
                      {penaltyDetailText(t, violation.penalty) && (
                        <span className="block text-[11px] text-muted-foreground">
                          {penaltyDetailText(t, violation.penalty)}
                        </span>
                      )}
</div>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-1">
                        <Badge
                          variant={violation.status === 'needs_review' ? 'secondary' : 'outline'}
                          className={cn(violation.status === 'paid' && 'border-emerald-500/40 text-emerald-700 dark:text-emerald-300')}
                        >
                          {statusLabelText(t, lang, violation.status)}
                        </Badge>
                        {violation.auto && <Badge variant="outline">{t('officer.violations.auto')}</Badge>}
                      </div>
                    </TableCell>
                    <TableCell>
                      <TransitionActions
                        violation={violation}
                        busy={busyId === violation.id}
                        onAction={action => act(violation, action)}
                      />
                    </TableCell>
                  </TableRow>
                ))}
                {items.length === 0 && !loading && loadError == null && (
                  <TableRow>
                    <TableCell colSpan={8} className="py-6 text-center text-sm text-muted-foreground">
                      {t('officer.violations.empty')}
                    </TableCell>
                  </TableRow>
                )}
                {loading && items.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={8} className="py-6 text-center text-sm text-muted-foreground">
                      {t('officer.loadingSession')}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>

          <OfficerPager page={page} pages={pageCount(total, PAGE_SIZE)} onChange={setPage} />
        </CardContent>
      </Card>
    </section>
  );
}
