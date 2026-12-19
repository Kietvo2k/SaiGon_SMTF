import { ArrowLeft, FileText } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useT } from '@/i18n';
import { formatDateTime, formatVnd } from '@/lib/format';
import { treasuryAccount, type CitizenDashboardData } from '@/data/citizen';
import { penaltySourceText, violationLabelText } from './labels';

interface ListProps {
  data: CitizenDashboardData;
  onBack: () => void;
  onOpen: (paymentId: string) => void;
}

export function ReceiptList({ data, onBack, onOpen }: ListProps) {
  const { t, lang } = useT();

  return (
    <Card aria-label={t('citizen.receipt.listTitle')} data-testid="receipt-list">
      <CardContent className="space-y-4 p-4 sm:p-6">
        <Button type="button" variant="ghost" size="sm" className="-ml-2" onClick={onBack}>
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {t('citizen.receipt.back')}
        </Button>

        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold">{t('citizen.receipt.listTitle')}</h2>
          <p className="text-sm text-muted-foreground" data-testid="receipt-count">
            {t('citizen.receipt.count', { n: data.counters.completed })}
          </p>
        </div>

        {data.payments.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('citizen.receipt.empty')}</p>
        ) : (
          <ul className="space-y-2">
            {data.payments.map(payment => {
              const violation = data.violations.find(item => item.id === payment.violation_id);
              return (
                <li
                  key={payment.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3"
                  data-receipt-id={payment.id}
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="flex items-center gap-2 font-medium">
                      <FileText className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span className="font-mono text-sm">{payment.id}</span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {violation ? violationLabelText(t, lang, violation.violation_code) : payment.violation_id}
                      {violation ? ` · ${violation.plate}` : ''}
                    </p>
                    <p className="text-sm font-semibold tabular-nums">{formatVnd(payment.amount_vnd)}</p>
                  </div>
                  <Button type="button" variant="outline" size="sm" onClick={() => onOpen(payment.id)}>
                    {t('citizen.receipt.open')}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

interface DetailProps {
  data: CitizenDashboardData;
  paymentId: string;
  onBack: () => void;
}

export function ReceiptDetail({ data, paymentId, onBack }: DetailProps) {
  const { t, lang } = useT();
  const payment = data.payments.find(item => item.id === paymentId);

  if (!payment) {
    return (
      <Card>
        <CardContent className="space-y-3 p-4 sm:p-6">
          <Button type="button" variant="ghost" size="sm" className="-ml-2" onClick={onBack}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            {t('citizen.receipt.backList')}
          </Button>
          <p className="text-sm text-destructive" role="alert">
            {t('citizen.error.NOT_FOUND')}
          </p>
        </CardContent>
      </Card>
    );
  }

  const violation = data.violations.find(item => item.id === payment.violation_id);
  const account = treasuryAccount();

  return (
    <Card aria-label={t('citizen.receipt.title')} data-testid="receipt-detail" data-payment-id={payment.id}>
      <CardHeader className="pb-3">
        <Button type="button" variant="ghost" size="sm" className="-ml-2 mb-2 self-start" onClick={onBack}>
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {t('citizen.receipt.backList')}
        </Button>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-lg">{t('citizen.receipt.title')}</CardTitle>
          <Badge variant="secondary">{t('citizen.receipt.statusRecorded')}</Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid gap-3 rounded-lg border bg-secondary/30 p-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted-foreground">{t('citizen.receipt.code')}</dt>
            <dd className="font-mono font-medium">{payment.id}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('citizen.receipt.payer')}</dt>
            <dd>{data.profile.full_name}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('citizen.receipt.recordedAmount')}</dt>
            <dd className="text-base font-semibold tabular-nums" data-testid="receipt-amount">
              {formatVnd(payment.amount_vnd)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('citizen.receipt.paidAt')}</dt>
            <dd>{formatDateTime(payment.created_at)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('citizen.receipt.method')}</dt>
            <dd>{t('citizen.receipt.methodVietqr')}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('citizen.receipt.status')}</dt>
            <dd>{t('citizen.receipt.statusRecorded')}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs text-muted-foreground">{t('citizen.receipt.violation')}</dt>
            <dd>
              {violation ? (
                <>
                  <span className="font-medium">
                    {violationLabelText(t, lang, violation.violation_code)}
                  </span>
                  <span className="text-muted-foreground">
                    {' · '}
                    <span className="font-mono">{violation.plate}</span>
                    {' · '}
                    {violation.id}
                    {' · '}
                    {formatDateTime(violation.occurred_at)}
                  </span>
                </>
              ) : (
                payment.violation_id
              )}
            </dd>
            {violation && (
              <p className="mt-1 text-xs text-muted-foreground">
                {t('citizen.violations.legal')}: {penaltySourceText(t, lang, violation.penalty)}
              </p>
            )}
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs text-muted-foreground">{t('citizen.pay.ref')}</dt>
            <dd className="break-all font-mono text-xs">{payment.ref}</dd>
          </div>
        </dl>

        <dl className="grid gap-2 rounded-lg border p-4 text-sm sm:grid-cols-2">
          <div className="sm:col-span-2">
            <dt className="text-xs text-muted-foreground">{t('citizen.pay.beneficiary')}</dt>
            <dd>{account.beneficiaryName}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('citizen.pay.bank')}</dt>
            <dd>{account.bankName}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('citizen.pay.accountNumber')}</dt>
            <dd className="font-mono">{account.accountNumber}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('citizen.pay.accountHolder')}</dt>
            <dd className="text-xs">{account.accountHolder}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('citizen.pay.bankBin')}</dt>
            <dd className="font-mono text-xs">{account.bankBin}</dd>
          </div>
        </dl>

        <p className="text-xs text-muted-foreground">{t('citizen.receipt.note')}</p>
      </CardContent>
    </Card>
  );
}
