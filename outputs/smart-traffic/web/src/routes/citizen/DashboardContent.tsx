import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useT } from '@/i18n';
import type {
  CitizenDashboardData,
  CitizenDataPort,
  CitizenPayment,
  CitizenProfileSummary,
} from '@/data/citizen';
import { ProfileCard } from './ProfileCard';
import { Counters } from './Counters';
import { PlatesPanel } from './PlatesPanel';
import { NotificationsPanel } from './NotificationsPanel';
import { ViolationsSection } from './ViolationsSection';
import { ViolationDetail } from './ViolationDetail';
import { PenaltySchedule } from './PenaltySchedule';
import { ReceiptList, ReceiptDetail } from './ReceiptView';
import type { FlashMessage } from './types';

type View =
  | { kind: 'home' }
  | { kind: 'violation'; id: string; focus?: 'pay' }
  | { kind: 'receipts' }
  | { kind: 'receipt'; paymentId: string };

interface Props {
  profileId: string;
  data: CitizenDashboardData;
  adapter: CitizenDataPort;
  onData: (data: CitizenDashboardData) => void;
  sampleProfiles?: CitizenProfileSummary[];
  onSelectProfile?: (id: string) => void;
  sampleMode?: boolean;
}

export function DashboardContent({
  profileId,
  data,
  adapter,
  onData,
  sampleProfiles,
  onSelectProfile,
  sampleMode,
}: Props) {
  const { t } = useT();
  const [view, setView] = useState<View>({ kind: 'home' });
  const [flash, setFlash] = useState<FlashMessage | null>(null);

  // Đổi màn hình trong tab thì cuộn về đầu; mở từ nút "Nộp phạt VietQR" thì cuộn tới khung nộp phạt.
  useEffect(() => {
    if (view.kind === 'violation' && view.focus === 'pay') {
      const panel = document.querySelector('[data-testid="payment-panel"]');
      if (panel) {
        panel.scrollIntoView({ block: 'start' });
        return;
      }
    }
    window.scrollTo(0, 0);
  }, [view]);

  const goHome = () => {
    setFlash(null);
    setView({ kind: 'home' });
  };

  const handlePaid = (payment: CitizenPayment) => {
    setFlash({ ok: true, text: t('citizen.pay.done', { id: payment.id }) });
    setView({ kind: 'receipt', paymentId: payment.id });
  };

  const banner = flash ? (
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
  ) : null;

  if (view.kind === 'violation') {
    const violation = data.violations.find(item => item.id === view.id);
    if (violation) {
      const complaints = data.complaints.filter(item => item.violation_id === violation.id);
      const payment = data.payments.find(item => item.violation_id === violation.id) ?? null;
      return (
        <div className="space-y-4">
          {banner}
          <ViolationDetail
            profileId={profileId}
            violation={violation}
            complaints={complaints}
            payment={payment}
            adapter={adapter}
            onData={onData}
            onBack={goHome}
            onPaid={handlePaid}
            onOpenReceipt={paymentId => setView({ kind: 'receipt', paymentId })}
          />
        </div>
      );
    }
  }

  if (view.kind === 'receipts') {
    return (
      <div className="space-y-4">
        {banner}
        <ReceiptList
          data={data}
          onBack={goHome}
          onOpen={paymentId => setView({ kind: 'receipt', paymentId })}
        />
      </div>
    );
  }

  if (view.kind === 'receipt') {
    return (
      <div className="space-y-4">
        {banner}
        <ReceiptDetail
          data={data}
          paymentId={view.paymentId}
          onBack={() => setView({ kind: 'receipts' })}
        />
      </div>
    );
  }

  const selectedSummary = sampleProfiles?.find(item => item.id === profileId);

  return (
    <div className="space-y-4">
      {banner}

      {sampleProfiles && onSelectProfile && sampleProfiles.length > 0 && (
        <div
          role="group"
          aria-label={t('citizen.profile.switch')}
          className="flex flex-wrap gap-2"
          data-testid="profile-switcher"
        >
          {sampleProfiles.map((summary, index) => {
            const active = summary.id === profileId;
            return (
              <Button
                key={summary.id}
                type="button"
                size="sm"
                variant={active ? 'default' : 'outline'}
                aria-pressed={active}
                onClick={() => {
                  if (!active) onSelectProfile(summary.id);
                }}
              >
                {t('citizen.profile.sampleTag', { index: summary.index ?? index + 1 })} · {summary.full_name}
              </Button>
            );
          })}
        </div>
      )}

      <ProfileCard
        profile={data.profile}
        counters={data.counters}
        sampleIndex={sampleMode ? selectedSummary?.index ?? null : null}
      />

      <Counters counters={data.counters} receipts={data.payments.length} />

      <div className="flex justify-end">
        <Button type="button" variant="outline" size="sm" onClick={() => setView({ kind: 'receipts' })}>
          {t('citizen.receipt.openList', { n: data.payments.length })}
        </Button>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <PlatesPanel
          profileId={profileId}
          data={data}
          adapter={adapter}
          onData={onData}
          sampleMode={sampleMode}
        />
        <NotificationsPanel
          profileId={profileId}
          data={data}
          adapter={adapter}
          onData={onData}
        />
      </div>

      <ViolationsSection
        violations={data.violations}
        onOpen={(id, focus) => setView({ kind: 'violation', id, focus })}
      />

      <PenaltySchedule />
    </div>
  );
}
