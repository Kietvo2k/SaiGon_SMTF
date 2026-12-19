import { FormEvent, useState } from 'react';
import { ImageOff, Search } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { formatDateTime } from '@/lib/format';
import { ApiError } from '@/lib/api';
import { CitizenDataError, lookupPublicViolations, type PublicLookupItem } from '@/data/citizen';
import {
  evidenceKindText,
  penaltyPointsText,
  penaltyRangeText,
  penaltySourceText,
  statusBadgeClass,
  statusLabelText,
  violationLabelText,
} from './labels';

interface StatusLine {
  kind: 'info' | 'error';
  text: string;
}

export function LookupPanel() {
  const { t, lang } = useT();
  const [plate, setPlate] = useState('');
  const [items, setItems] = useState<PublicLookupItem[]>([]);
  const [status, setStatus] = useState<StatusLine | null>(null);
  const [busy, setBusy] = useState(false);

  const search = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setItems([]);
    setStatus(null);
    try {
      const result = await lookupPublicViolations(plate);
      setItems(result.items);
      setStatus({
        kind: 'info',
        text: result.items.length > 0
          ? t('citizen.lookup.found', { n: result.total })
          : t('citizen.lookup.empty'),
      });
    } catch (err) {
      if (
        (err instanceof CitizenDataError && err.code === 'PLATE_FORMAT') ||
        (err instanceof ApiError && err.status === 422)
      ) {
        setStatus({ kind: 'error', text: t('citizen.lookup.invalid') });
      } else {
        setStatus({ kind: 'error', text: t('citizen.lookup.failed') });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card aria-label={t('citizen.lookup.title')} aria-busy={busy}>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">{t('citizen.lookup.title')}</CardTitle>
        <CardDescription>{t('citizen.lookup.intro')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end" onSubmit={search}>
          <div className="space-y-1.5">
            <Label htmlFor="lookup-plate">{t('citizen.lookup.plate')}</Label>
            <Input
              id="lookup-plate"
              value={plate}
              onChange={event => setPlate(event.target.value.toUpperCase())}
              placeholder={t('citizen.lookup.placeholder')}
              maxLength={16}
              autoComplete="off"
              spellCheck={false}
              aria-describedby="lookup-plate-help"
              required
            />
          </div>
          <Button type="submit" disabled={busy}>
            <Search className="h-4 w-4" aria-hidden="true" />
            {busy ? t('citizen.lookup.searching') : t('citizen.lookup.submit')}
          </Button>
        </form>
        <p id="lookup-plate-help" className="text-xs text-muted-foreground">
          {t('citizen.lookup.help')}
        </p>

        {status && (
          <p
            className={status.kind === 'error' ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}
            role={status.kind === 'error' ? 'alert' : 'status'}
          >
            {status.text}
          </p>
        )}

        {items.length > 0 && (
          <ul className="space-y-3">
            {items.map(item => {
              const firstEvidence = item.evidence[0];
              const kindText = firstEvidence ? evidenceKindText(t, lang, firstEvidence.kind) : '';
              return (
                <li key={item.id} className="rounded-xl border bg-card p-3">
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
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-semibold">{violationLabelText(t, lang, item.violation_code)}</p>
                        <Badge className={cn(statusBadgeClass(item.status))}>
                          {statusLabelText(t, lang, item.status)}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {formatDateTime(item.occurred_at)}
                        {item.node_label ? ` · ${item.node_label}` : ''}
                      </p>
                      <p className="text-sm">
                        {penaltyRangeText(t, item.penalty)}
                        <span className="text-muted-foreground">
                          {' · '}
                          {t('citizen.violations.points')}: {penaltyPointsText(t, item.penalty)}
                        </span>
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {t('citizen.violations.legal')}: {penaltySourceText(t, lang, item.penalty)}
                      </p>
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
