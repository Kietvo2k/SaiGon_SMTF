import { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useT } from '@/i18n';
import { formatDateTime } from '@/lib/format';
import { displayNodeLabel } from '@/lib/labels';
import type { OfficerDataPort } from '@/data/officer';
import type { Stats } from '@/lib/types';
import { officerErrorText, statusLabelText, violationLabelText } from './labels';

export function StatsContent({ stats }: { stats: Stats }) {
  const { t, lang } = useT();
  const chartRows = stats.by_hour.map(item => ({ hour: item.hour, count: item.count }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline gap-3">
        <p className="text-sm font-medium" data-testid="stats-total" data-stat-total={stats.total}>
          {t('officer.stats.total', { n: stats.total })}
        </p>
        <p className="text-xs text-muted-foreground">{t('officer.stats.timezoneNote')}</p>
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-semibold">{t('officer.stats.byHour')}</h3>
        <div className="h-64 w-full rounded-lg border p-2" role="img" aria-label={t('officer.stats.hourChartLabel')}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartRows} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="hour"
                tickFormatter={(value: number) => (value % 3 === 0 ? `${value}h` : '')}
                fontSize={11}
                tickLine={false}
              />
              <YAxis allowDecimals={false} fontSize={11} tickLine={false} axisLine={false} />
              <Tooltip
                formatter={(value: unknown) => [String(value ?? ''), t('officer.stats.chartCount')] as [string, string]}
                labelFormatter={(label: unknown) => `${String(label)}:00`}
              />
              <Bar dataKey="count" fill="#2563eb" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">{t('officer.stats.byStatus')}</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('officer.stats.statusCol')}</TableHead>
                  <TableHead className="text-right">{t('officer.stats.countCol')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {stats.by_status.map(row => (
                  <TableRow key={row.status}>
                    <TableCell>{statusLabelText(t, lang, row.status)}</TableCell>
                    <TableCell className="text-right">{row.count}</TableCell>
                  </TableRow>
                ))}
                {stats.by_status.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={2} className="text-center text-sm text-muted-foreground">
                      {t('officer.stats.empty')}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">{t('officer.stats.byCode')}</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('officer.stats.codeCol')}</TableHead>
                  <TableHead className="text-right">{t('officer.stats.countCol')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {stats.by_code.map(row => (
                  <TableRow key={row.violation_code}>
                    <TableCell>{violationLabelText(t, lang, row.violation_code)}</TableCell>
                    <TableCell className="text-right">{row.count}</TableCell>
                  </TableRow>
                ))}
                {stats.by_code.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={2} className="text-center text-sm text-muted-foreground">
                      {t('officer.stats.empty')}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">{t('officer.stats.byNode')}</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('officer.stats.nodeCol')}</TableHead>
                <TableHead>{t('officer.stats.nodeIdCol')}</TableHead>
                <TableHead className="text-right">{t('officer.stats.countCol')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {stats.by_node.map(row => (
                <TableRow key={row.node_id}>
                  <TableCell>{displayNodeLabel(row.node_label) || row.node_id}</TableCell>
                  <TableCell className="font-mono text-xs">{row.node_id}</TableCell>
                  <TableCell className="text-right">{row.count}</TableCell>
                </TableRow>
              ))}
              {stats.by_node.length === 0 && (
                <TableRow>
                  <TableCell colSpan={3} className="text-center text-sm text-muted-foreground">
                    {t('officer.stats.empty')}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {stats.from || stats.to ? (
        <p className="text-xs text-muted-foreground" data-stats-range={`${stats.from ?? ''}:${stats.to ?? ''}`}>
          {stats.from ? formatDateTime(`${stats.from}T00:00:00+07:00`) : '–'} →{' '}
          {stats.to ? formatDateTime(`${stats.to}T00:00:00+07:00`) : '–'}
        </p>
      ) : null}
    </div>
  );
}

export function StatsPanel({ adapter, tick }: { adapter: OfficerDataPort; tick: number }) {
  const { t } = useT();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    adapter
      .getStats({ from, to })
      .then(result => {
        if (!alive) return;
        setStats(result);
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
  }, [adapter, from, to, tick]);

  return (
    <section className="space-y-3" aria-label={t('officer.stats.title')}>
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-lg">{t('officer.stats.title')}</CardTitle>
          <CardDescription>{t('officer.stats.subtitle')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="stats-from">{t('officer.date.from')}</Label>
              <Input id="stats-from" type="date" value={from} onChange={event => setFrom(event.target.value)} className="w-40" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="stats-to">{t('officer.date.to')}</Label>
              <Input id="stats-to" type="date" value={to} onChange={event => setTo(event.target.value)} className="w-40" />
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!from && !to}
              onClick={() => {
                setFrom('');
                setTo('');
              }}
            >
              {t('officer.date.clear')}
            </Button>
          </div>

          {error != null && (
            <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
              {officerErrorText(t, error)}
            </p>
          )}
          {loading && !stats && (
            <p className="text-sm text-muted-foreground" role="status">
              {t('officer.loadingSession')}
            </p>
          )}
          {stats && <StatsContent stats={stats} />}
        </CardContent>
      </Card>
    </section>
  );
}
