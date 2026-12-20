import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useT } from '@/i18n';
import { formatVnd } from '@/lib/format';
import {
  payableAmount,
  treasuryAccount,
  type CitizenDashboardData,
  type CitizenDataPort,
  type CitizenPayment,
  type CitizenPaymentQr,
  type CitizenViolation,
} from '@/data/citizen';
import { errorText } from './labels';
import { QrSvg } from './QrCode';

interface Props {
  profileId: string;
  violation: CitizenViolation;
  adapter: CitizenDataPort;
  onData: (data: CitizenDashboardData) => void;
  onPaid: (payment: CitizenPayment) => void;
}

export function PaymentPanel({ profileId, violation, adapter, onData, onPaid }: Props) {
  const { t, lang } = useT();
  const [qr, setQr] = useState<CitizenPaymentQr | null>(null);
  const [qrError, setQrError] = useState('');
  const [payError, setPayError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (violation.status !== 'notified') return undefined;
    let alive = true;
    setQr(null);
    setQrError('');
    adapter.createPaymentQr(profileId, violation.id)
      .then(result => {
        if (alive) setQr(result);
      })
      .catch(err => {
        if (alive) setQrError(errorText(t, lang, err));
      });
    return () => {
      alive = false;
    };
  }, [adapter, profileId, violation.id, violation.status, t, lang]);

  const confirm = async () => {
    if (!qr || busy) return;
    setBusy(true);
    setPayError('');
    try {
      const result = await adapter.payViolation(profileId, violation.id);
      onData(result.data);
      onPaid(result.payment);
    } catch (err) {
      setPayError(errorText(t, lang, err));
    } finally {
      setBusy(false);
    }
  };

  const account = treasuryAccount();
  const amount = payableAmount(violation);
  const reference = `NP ${violation.id}`;

  return (
    <section
      aria-label={t('citizen.pay.title')}
      className="scroll-mt-20 rounded-lg border bg-secondary/30 p-4"
      data-testid="payment-panel"
    >
      <h3 className="text-base font-semibold">{t('citizen.pay.title')}</h3>
      <p className="mt-1 text-sm text-muted-foreground">{t('citizen.pay.intro')}</p>

      <div className="mt-4 grid gap-4 sm:grid-cols-[auto_1fr] sm:items-start">
        <div className="mx-auto w-fit rounded-lg border bg-background p-2 sm:mx-0">
          {qr ? (
            <QrSvg
              matrix={qr.qr}
              label={t('citizen.pay.qrLabel', { violation: violation.id })}
              className="h-52 w-52 sm:h-56 sm:w-56"
            />
          ) : qrError ? (
            <p className="w-52 p-2 text-sm text-destructive" role="alert">
              {qrError}
            </p>
          ) : (
            <div className="flex h-52 w-52 flex-col items-center justify-center gap-2 p-2 sm:h-56 sm:w-56">
              <Skeleton className="h-40 w-40" />
              <p className="text-xs text-muted-foreground" role="status">
                {t('citizen.pay.creating')}
              </p>
            </div>
          )}
        </div>

        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted-foreground">{t('citizen.pay.amount')}</dt>
            <dd className="font-semibold tabular-nums" data-testid="payment-amount">
              {formatVnd(amount)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('citizen.pay.ref')}</dt>
            <dd className="break-all font-mono text-xs">{qr?.normalizedRef || reference}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs text-muted-foreground">{t('citizen.pay.beneficiary')}</dt>
            <dd>{account.beneficiaryName}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('citizen.pay.bank')}</dt>
            <dd>{account.bankName}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('citizen.pay.bankBin')}</dt>
            <dd className="font-mono text-xs">{account.bankBin}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('citizen.pay.accountNumber')}</dt>
            <dd className="font-mono">{account.accountNumber}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('citizen.pay.accountHolder')}</dt>
            <dd className="text-xs">{account.accountHolder}</dd>
          </div>
          {qr && (
            <div className="sm:col-span-2">
              <dt className="text-xs text-muted-foreground">{t('citizen.pay.crc')}</dt>
              <dd className="font-mono text-xs">{qr.crc}</dd>
            </div>
          )}
        </dl>
      </div>

      <p className="mt-3 text-xs text-muted-foreground">{t('citizen.pay.sampleAccountNote')}</p>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button type="button" onClick={confirm} disabled={!qr || busy}>
          {busy ? t('citizen.pay.confirming') : t('citizen.pay.confirm')}
        </Button>
      </div>

      {payError && (
        <p className="mt-3 text-sm text-destructive" role="alert">
          {payError}
        </p>
      )}
    </section>
  );
}
