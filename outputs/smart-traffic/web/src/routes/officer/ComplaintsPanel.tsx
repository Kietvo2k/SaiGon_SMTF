import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useT } from '@/i18n';
import { formatDateTime } from '@/lib/format';
import type { OfficerDataPort, ComplaintResolution } from '@/data/officer';
import type { OfficerComplaint } from '@/lib/types';
import { OfficerPager, pageCount } from './OfficerPager';
import {
  complaintKindText,
  complaintStatusText,
  officerErrorText,
  statusLabelText,
  violationLabelText
} from './labels';

type ComplaintFilter = 'open' | 'resolved' | 'rejected' | 'all';
const FILTERS: readonly ComplaintFilter[] = ['open', 'resolved', 'rejected', 'all'];
const PAGE_SIZE = 20;

export interface ComplaintCardProps {
  complaint: OfficerComplaint;
  note: string;
  busy: boolean;
  onNoteChange: (value: string) => void;
  onResolve: (resolution: ComplaintResolution) => void;
}

export function ComplaintCard({ complaint, note, busy, onNoteChange, onResolve }: ComplaintCardProps) {
  const { t, lang } = useT();
  const open = complaint.status === 'open';
  return (
    <Card data-complaint-id={complaint.id} data-status={complaint.status}>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="text-base">{complaintKindText(t, lang, complaint.kind)}</CardTitle>
          <Badge variant={open ? 'secondary' : 'outline'}>{complaintStatusText(t, complaint.status)}</Badge>
          {complaint.priority_flag && (
            <Badge variant="destructive" title={complaint.priority_reason ?? undefined}>
              {t('officer.complaints.priority')}
            </Badge>
          )}
        </div>
        <CardDescription className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <span>
            {t('officer.complaints.codeLabel')} <span className="font-mono">{complaint.id}</span>
          </span>
          <span>·</span>
          <span>
            {t('officer.complaints.plateLabel')} <span className="font-mono">{complaint.plate}</span>
          </span>
          <span>·</span>
          <span>
            {t('officer.complaints.violationLabel')}{' '}
            <span className="font-mono">{complaint.violation_id}</span> ({statusLabelText(t, lang, complaint.violation_status)}) ·{' '}
            {violationLabelText(t, lang, complaint.violation_code)}
          </span>
          <span>·</span>
          <span>{formatDateTime(complaint.created_at)}</span>
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm">
          <b>{t('officer.complaints.reason')}</b> {complaint.reason}
        </p>
        {complaint.message && (
          <p className="text-sm">
            <b>{t('officer.complaints.message')}</b> {complaint.message}
          </p>
        )}

        {open ? (
          <div className="space-y-2">
            <div className="space-y-1.5">
              <Label htmlFor={`complaint-note-${complaint.id}`}>{t('officer.complaints.note')}</Label>
              <Input
                id={`complaint-note-${complaint.id}`}
                value={note}
                maxLength={1000}
                onChange={event => onNoteChange(event.target.value)}
                placeholder={t('officer.complaints.notePlaceholder')}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" disabled={!note.trim() || busy} onClick={() => onResolve('confirm')}>
                {t('officer.complaints.keep')}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                disabled={!note.trim() || busy}
                onClick={() => onResolve('dismiss')}
              >
                {t('officer.complaints.remove')}
              </Button>
            </div>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            {t('officer.complaints.resolutionNote', { note: complaint.resolution || '–' })} ·{' '}
            {t('officer.complaints.resolvedAt', { date: formatDateTime(complaint.resolved_at) })}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

export function ComplaintsPanel({ adapter, tick }: { adapter: OfficerDataPort; tick: number }) {
  const { t } = useT();
  const [filter, setFilter] = useState<ComplaintFilter>('open');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<OfficerComplaint[]>([]);
  const [total, setTotal] = useState(0);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    adapter
      .listComplaints({ status: filter, page, pageSize: PAGE_SIZE })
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

  const resolve = async (complaint: OfficerComplaint, resolution: ComplaintResolution) => {
    const note = (notes[complaint.id] ?? '').trim();
    if (!note) return;
    setBusyId(complaint.id);
    setFlash(null);
    try {
      await adapter.resolveComplaint(complaint.id, resolution, note);
      setFlash({
        ok: true,
        text:
          resolution === 'confirm'
            ? t('officer.complaints.success.keep', { violation: complaint.violation_id })
            : t('officer.complaints.success.remove', { violation: complaint.violation_id })
      });
      setNotes(prev => ({ ...prev, [complaint.id]: '' }));
      setReloadKey(key => key + 1);
    } catch (error) {
      setFlash({ ok: false, text: officerErrorText(t, error) });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="space-y-3" aria-label={t('officer.complaints.title')}>
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-lg">{t('officer.complaints.title')}</CardTitle>
          <CardDescription>{t('officer.complaints.subtitle')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1.5">
              <label htmlFor="complaint-filter" className="text-sm font-medium">
                {t('officer.complaints.filterLabel')}
              </label>
              <select
                id="complaint-filter"
                value={filter}
                onChange={event => {
                  setFilter(event.target.value as ComplaintFilter);
                  setPage(1);
                }}
                className="flex h-9 min-w-48 rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                {FILTERS.map(value => (
                  <option key={value} value={value}>
                    {t(`officer.complaints.filter.${value}`)}
                  </option>
                ))}
              </select>
            </div>
            <p className="text-sm text-muted-foreground">{t('officer.complaints.total', { n: total })}</p>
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

          <div className="grid gap-3">
            {items.map(complaint => (
              <ComplaintCard
                key={complaint.id}
                complaint={complaint}
                note={notes[complaint.id] ?? ''}
                busy={busyId === complaint.id}
                onNoteChange={value => setNotes(prev => ({ ...prev, [complaint.id]: value }))}
                onResolve={resolution => resolve(complaint, resolution)}
              />
            ))}
            {items.length === 0 && !loading && loadError == null && (
              <p className="rounded-lg border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">
                {t('officer.complaints.empty')}
              </p>
            )}
          </div>

          <OfficerPager page={page} pages={pageCount(total, PAGE_SIZE)} onChange={setPage} />
        </CardContent>
      </Card>
    </section>
  );
}
