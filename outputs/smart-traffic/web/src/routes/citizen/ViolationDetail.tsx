import { FormEvent, useState } from 'react';
import { ArrowLeft, FileText } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { formatDateTime } from '@/lib/format';
import type {
  CitizenComplaint,
  CitizenDashboardData,
  CitizenDataPort,
  CitizenPayment,
  CitizenViolation,
} from '@/data/citizen';
import {
  complaintKindText,
  complaintStatusText,
  errorText,
  evidenceKindText,
  penaltyPointsText,
  penaltyRangeText,
  penaltySourceText,
  statusBadgeClass,
  statusLabelText,
  violationLabelText,
} from './labels';
import { PaymentPanel } from './PaymentPanel';
import type { FlashMessage } from './types';

type ComplaintKind = 'wrong_plate' | 'priority_vehicle' | 'other';
const KIND_OPTIONS: ComplaintKind[] = ['wrong_plate', 'priority_vehicle', 'other'];

interface Props {
  profileId: string;
  violation: CitizenViolation;
  complaints: CitizenComplaint[];
  payment?: CitizenPayment | null;
  adapter: CitizenDataPort;
  onData: (data: CitizenDashboardData) => void;
  onBack: () => void;
  onPaid: (payment: CitizenPayment) => void;
  onOpenReceipt: (paymentId: string) => void;
}

export function ViolationDetail({
  profileId,
  violation,
  complaints,
  payment,
  adapter,
  onData,
  onBack,
  onPaid,
  onOpenReceipt,
}: Props) {
  const { t, lang } = useT();
  const [kind, setKind] = useState<ComplaintKind>('wrong_plate');
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<FlashMessage | null>(null);

  const complain = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = reason.trim();
    if (!trimmed) return;
    setBusy(true);
    setFlash(null);
    try {
      const result = await adapter.createComplaint(profileId, {
        violation_id: violation.id,
        kind,
        reason: trimmed,
        ...(message.trim() ? { message: message.trim() } : {}),
      });
      onData(result.data);
      setFlash({ ok: true, text: t('citizen.complaint.sent', { id: result.complaint.id }) });
      setReason('');
      setMessage('');
    } catch (err) {
      setFlash({ ok: false, text: errorText(t, lang, err) });
    } finally {
      setBusy(false);
    }
  };

  const showReceipt = () => {
    if (payment) onOpenReceipt(payment.id);
  };

  const showPayNote =
    violation.status !== 'notified' &&
    !['needs_review', 'disputed', 'paid', 'dismissed', 'cancelled'].includes(violation.status);

  return (
    <Card aria-label={t('citizen.violations.viewDetail')} data-testid="violation-detail">
      <CardContent className="space-y-4 p-4 sm:p-6">
        <div>
          <Button type="button" variant="ghost" size="sm" className="-ml-2" onClick={onBack}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            {t('citizen.violations.back')}
          </Button>
        </div>

        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold sm:text-xl">
              {violationLabelText(t, lang, violation.violation_code)}
            </h2>
            <p className="mt-0.5 font-mono text-xs text-muted-foreground">{violation.violation_code}</p>
          </div>
          <Badge className={cn(statusBadgeClass(violation.status))}>
            {statusLabelText(t, lang, violation.status)}
          </Badge>
        </div>

        <dl className="grid gap-3 rounded-lg border bg-secondary/30 p-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted-foreground">{t('citizen.violations.plate')}</dt>
            <dd className="font-mono font-medium">{violation.plate}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('citizen.violations.time')}</dt>
            <dd>{formatDateTime(violation.occurred_at)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('citizen.violations.junction')}</dt>
            <dd>{violation.node_label || '–'}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('citizen.violations.status')}</dt>
            <dd>{statusLabelText(t, lang, violation.status)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('citizen.violations.fine')}</dt>
            <dd className="tabular-nums">{penaltyRangeText(t, violation.penalty)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('citizen.violations.points')}</dt>
            <dd>{penaltyPointsText(t, violation.penalty)}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs text-muted-foreground">{t('citizen.violations.legal')}</dt>
            <dd className="text-xs leading-relaxed">{penaltySourceText(t, lang, violation.penalty)}</dd>
          </div>
        </dl>

        <section aria-label={t('citizen.violations.evidence')} className="space-y-2">
          <h3 className="text-sm font-semibold">{t('citizen.violations.evidence')}</h3>
          {violation.evidence.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('citizen.violations.noEvidence')}</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {violation.evidence.map(item => {
                const kindText = evidenceKindText(t, lang, item.kind);
                return (
                  <figure key={`${item.kind}-${item.url.slice(-24)}`} className="space-y-1">
                    <img
                      src={item.url}
                      alt={t('citizen.violations.imageAlt', { kind: kindText })}
                      loading="lazy"
                      className="aspect-video w-full rounded-lg border bg-muted object-cover"
                    />
                    <figcaption className="text-xs text-muted-foreground">{kindText}</figcaption>
                  </figure>
                );
              })}
            </div>
          )}
        </section>

        {violation.status === 'needs_review' && (
          <p className="rounded-lg border bg-muted/50 p-3 text-sm" role="status">
            {t('citizen.violations.needsReviewNote')}
          </p>
        )}
        {violation.status === 'disputed' && (
          <p className="rounded-lg border bg-muted/50 p-3 text-sm" role="status">
            {t('citizen.complaint.disputedNote')}
          </p>
        )}
        {showPayNote && (
          <p className="rounded-lg border bg-muted/50 p-3 text-sm" role="status">
            {t('citizen.violations.notNotifiedNote')}
          </p>
        )}

        {violation.status === 'notified' && violation.can_pay && (
          <PaymentPanel
            profileId={profileId}
            violation={violation}
            adapter={adapter}
            onData={onData}
            onPaid={onPaid}
          />
        )}
        {violation.status === 'notified' && !violation.can_pay && (
          <p className="rounded-lg border bg-muted/50 p-3 text-sm" role="status">
            {t('citizen.error.PENALTY_UNAVAILABLE')}
          </p>
        )}

        {violation.status === 'paid' && payment && (
          <div>
            <Button type="button" variant="outline" size="sm" onClick={showReceipt}>
              <FileText className="h-4 w-4" aria-hidden="true" />
              {t('citizen.pay.viewReceipt')}
            </Button>
          </div>
        )}

        {violation.status === 'notified' && violation.can_complain && (
          <form className="space-y-3 rounded-lg border p-4" onSubmit={complain}>
            <h3 className="text-sm font-semibold">{t('citizen.complaint.title')}</h3>
            <div className="space-y-1.5">
              <Label htmlFor="complaint-kind">{t('citizen.complaint.kind')}</Label>
              <select
                id="complaint-kind"
                value={kind}
                onChange={event => setKind(event.target.value as ComplaintKind)}
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                {KIND_OPTIONS.map(option => (
                  <option key={option} value={option}>
                    {complaintKindText(t, lang, option)}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="complaint-reason">{t('citizen.complaint.reason')}</Label>
              <Input
                id="complaint-reason"
                value={reason}
                maxLength={200}
                onChange={event => setReason(event.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="complaint-message">{t('citizen.complaint.message')}</Label>
              <textarea
                id="complaint-message"
                value={message}
                maxLength={1000}
                rows={3}
                onChange={event => setMessage(event.target.value)}
                className="flex min-h-20 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              />
            </div>
            <Button type="submit" disabled={busy || !reason.trim()}>
              {busy ? t('citizen.complaint.submitting') : t('citizen.complaint.submit')}
            </Button>
          </form>
        )}

        {complaints.length > 0 && (
          <section aria-label={t('citizen.complaint.listTitle')} className="space-y-2">
            <h3 className="text-sm font-semibold">{t('citizen.complaint.listTitle')}</h3>
            <ul className="space-y-2">
              {complaints.map(item => (
                <li key={item.id} className="rounded-lg border p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{complaintKindText(t, lang, item.kind)}</span>
                    <Badge variant="outline">{complaintStatusText(t, lang, item.status)}</Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {t('citizen.complaint.code', { id: item.id })} · {t('citizen.complaint.sentAt', { date: formatDateTime(item.created_at) })}
                  </p>
                  <p className="mt-1.5">
                    <span className="text-muted-foreground">{t('citizen.complaint.reasonLabel')}: </span>
                    {item.reason || '–'}
                  </p>
                  {item.message && <p className="mt-1 text-xs text-muted-foreground">{item.message}</p>}
                  {item.resolution && (
                    <p className="mt-1.5">
                      <span className="text-muted-foreground">{t('citizen.complaint.resolution')}: </span>
                      {item.resolution}
                    </p>
                  )}
                  {item.resolved_at && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {t('citizen.complaint.resolvedAt', { date: formatDateTime(item.resolved_at) })}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {flash && (
          <p
            className={flash.ok ? 'text-sm text-emerald-700 dark:text-emerald-400' : 'text-sm text-destructive'}
            role={flash.ok ? 'status' : 'alert'}
          >
            {flash.text}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
