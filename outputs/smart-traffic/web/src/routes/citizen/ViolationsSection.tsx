import { useMemo, useState } from 'react';
import { ChevronRight, ImageOff, QrCode } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { formatDateTime } from '@/lib/format';
import type { CitizenViolation } from '@/data/citizen';
import {
  evidenceKindText,
  penaltyPointsText,
  penaltyRangeText,
  penaltySourceText,
  statusBadgeClass,
  statusLabelText,
  violationLabelText,
} from './labels';

interface Props {
  violations: CitizenViolation[];
  onOpen: (id: string, focus?: 'pay') => void;
}

export function ViolationsSection({ violations, onOpen }: Props) {
  const { t, lang } = useT();
  const [filter, setFilter] = useState('');

  const statuses = useMemo(() => {
    const seen: string[] = [];
    for (const item of violations) if (!seen.includes(item.status)) seen.push(item.status);
    return seen;
  }, [violations]);

  const filtered = filter ? violations.filter(item => item.status === filter) : violations;

  return (
    <Card aria-label={t('citizen.violations.title')}>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">{t('citizen.violations.title')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="space-y-1">
            <Label htmlFor="violation-status-filter" className="text-xs text-muted-foreground">
              {t('citizen.violations.filterLabel')}
            </Label>
            <select
              id="violation-status-filter"
              value={filter}
              onChange={event => setFilter(event.target.value)}
              className="flex h-9 w-full min-w-44 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring sm:w-64"
            >
              <option value="">{t('citizen.violations.filterAll')}</option>
              {statuses.map(status => (
                <option key={status} value={status}>
                  {statusLabelText(t, lang, status)}
                </option>
              ))}
            </select>
          </div>
          <p className="text-sm text-muted-foreground" data-testid="violations-count">
            {t('citizen.violations.total', { n: filtered.length })}
          </p>
        </div>

        {filtered.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('citizen.violations.empty')}</p>
        ) : (
          <ul className="space-y-3">
            {filtered.map(violation => {
              const firstEvidence = violation.evidence[0];
              const kindText = firstEvidence ? evidenceKindText(t, lang, firstEvidence.kind) : '';
              return (
                <li
                  key={violation.id}
                  className="rounded-xl border bg-card p-3 shadow-sm sm:p-4"
                  data-violation-id={violation.id}
                >
                  <div className="flex flex-col gap-3 sm:flex-row">
                    {firstEvidence ? (
                      <img
                        src={firstEvidence.url}
                        alt={t('citizen.violations.imageAlt', { kind: kindText })}
                        loading="lazy"
                        className="h-24 w-full shrink-0 rounded-lg border bg-muted object-cover sm:h-20 sm:w-28"
                      />
                    ) : (
                      <div className="flex h-24 w-full shrink-0 items-center justify-center rounded-lg border bg-muted text-muted-foreground sm:h-20 sm:w-28">
                        <ImageOff className="h-5 w-5" aria-hidden="true" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-semibold">{violationLabelText(t, lang, violation.violation_code)}</p>
                        <Badge className={cn(statusBadgeClass(violation.status))}>
                          {statusLabelText(t, lang, violation.status)}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        <span className="font-mono">{violation.plate}</span>
                        {' · '}
                        {formatDateTime(violation.occurred_at)}
                        {violation.node_label ? ` · ${violation.node_label}` : ''}
                      </p>
                      <p className="text-sm">
                        <span className="text-muted-foreground">{t('citizen.violations.fine')}: </span>
                        {penaltyRangeText(t, violation.penalty)}
                        <span className="text-muted-foreground">
                          {' · '}
                          {t('citizen.violations.points')}: {penaltyPointsText(t, violation.penalty)}
                        </span>
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {t('citizen.violations.legal')}: {penaltySourceText(t, lang, violation.penalty)}
                      </p>
                      {violation.status === 'needs_review' && (
                        <p className="text-xs text-muted-foreground">{t('citizen.violations.needsReviewNote')}</p>
                      )}
                      <div className="flex flex-wrap gap-2 pt-1">
                        {violation.status === 'notified' && violation.can_pay && (
                          <Button
                            type="button"
                            size="sm"
                            data-testid={`pay-${violation.id}`}
                            onClick={() => onOpen(violation.id, 'pay')}
                          >
                            <QrCode className="h-4 w-4" aria-hidden="true" />
                            {t('citizen.pay.title')}
                          </Button>
                        )}
                        <Button type="button" variant="outline" size="sm" onClick={() => onOpen(violation.id)}>
                          {t('citizen.violations.viewDetail')}
                          <ChevronRight className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
