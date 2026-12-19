import { FormEvent, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useT } from '@/i18n';
import { formatDateTime } from '@/lib/format';
import type { OfficerDataPort } from '@/data/officer';
import type { AuditRow } from '@/lib/types';
import { officerErrorText, roleText, stateText } from './labels';

export function AuditPanel({ adapter, tick }: { adapter: OfficerDataPort; tick: number }) {
  const { t } = useT();
  const [draft, setDraft] = useState('');
  const [target, setTarget] = useState('');
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    adapter
      .listAudit({ limit: 100, targetId: target || undefined })
      .then(result => {
        if (!alive) return;
        setRows(result.items);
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
  }, [adapter, target, tick]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTarget(draft.trim());
  };

  return (
    <section className="space-y-3" aria-label={t('officer.audit.title')}>
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-lg">{t('officer.audit.title')}</CardTitle>
          <CardDescription>{t('officer.audit.subtitle')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form className="flex flex-wrap items-end gap-2" onSubmit={submit}>
            <div className="min-w-56 flex-1 space-y-1.5">
              <Label htmlFor="audit-target">{t('officer.audit.targetLabel')}</Label>
              <Input
                id="audit-target"
                value={draft}
                onChange={event => setDraft(event.target.value)}
                placeholder={t('officer.audit.placeholder')}
              />
            </div>
            <Button type="submit" size="sm">
              {t('officer.audit.filter')}
            </Button>
            {target && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setDraft('');
                  setTarget('');
                }}
              >
                {t('officer.audit.showAll')}
              </Button>
            )}
          </form>

          {error != null && (
            <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
              {officerErrorText(t, error)}
            </p>
          )}

          <div className="rounded-lg border">
            <Table aria-label={t('officer.audit.title')}>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('officer.audit.col.time')}</TableHead>
                  <TableHead>{t('officer.audit.col.actor')}</TableHead>
                  <TableHead>{t('officer.audit.col.action')}</TableHead>
                  <TableHead className="hidden md:table-cell">{t('officer.audit.col.target')}</TableHead>
                  <TableHead className="hidden lg:table-cell">{t('officer.audit.col.transition')}</TableHead>
                  <TableHead className="hidden xl:table-cell">{t('officer.audit.col.reason')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map(row => (
                  <TableRow key={row.id} data-audit-id={row.id}>
                    <TableCell className="whitespace-nowrap text-xs">{formatDateTime(row.created_at)}</TableCell>
                    <TableCell className="text-xs">
                      <span className="block">{row.actor}</span>
                      <span className="text-muted-foreground">{roleText(t, row.role)}</span>
                    </TableCell>
                    <TableCell className="text-xs">{row.action}</TableCell>
                    <TableCell className="hidden font-mono text-xs md:table-cell">
                      {row.target_type ? `${row.target_type} ${row.target_id ?? ''}` : '–'}
                    </TableCell>
                    <TableCell className="hidden text-xs lg:table-cell">
                      {row.from_state || row.to_state
                        ? `${stateText(t, row.from_state)} → ${stateText(t, row.to_state)}`
                        : '–'}
                    </TableCell>
                    <TableCell className="hidden max-w-64 whitespace-normal text-xs xl:table-cell">
                      {row.reason || '–'}
                    </TableCell>
                  </TableRow>
                ))}
                {rows.length === 0 && !loading && error == null && (
                  <TableRow>
                    <TableCell colSpan={6} className="py-6 text-center text-sm text-muted-foreground">
                      {t('officer.audit.empty')}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </section>
  );
}
