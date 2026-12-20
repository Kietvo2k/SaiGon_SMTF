import { AlertCircle, CheckCircle2, Clock, Wallet } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { useT } from '@/i18n';
import { formatVnd } from '@/lib/format';
import type { CitizenCounters } from '@/data/citizen';

interface Props {
  counters: CitizenCounters;
  receipts: number;
}

export function Counters({ counters, receipts }: Props) {
  const { t } = useT();
  const tiles = [
    {
      key: 'need-pay',
      label: t('citizen.counter.needPay'),
      value: String(counters.due),
      note: t('citizen.counter.dueAmountNote', { amount: formatVnd(counters.dueAmount) }),
      icon: AlertCircle,
    },
    {
      key: 'pending-review',
      label: t('citizen.counter.pendingReview'),
      value: String(counters.pendingReview),
      note: '',
      icon: Clock,
    },
    {
      key: 'completed',
      label: t('citizen.counter.completed'),
      value: String(receipts),
      note: t('citizen.counter.completedNote'),
      icon: CheckCircle2,
    },
    {
      key: 'total-amount',
      label: t('citizen.counter.totalAmount'),
      value: formatVnd(counters.totalAmount),
      note: t('citizen.counter.totalAmountNote'),
      icon: Wallet,
    },
  ];

  return (
    <section aria-label={t('citizen.counters.label')} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map(tile => (
        <Card key={tile.key} className="min-w-0">
          <CardContent className="p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-muted-foreground">{tile.label}</p>
              <tile.icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </div>
            <p
              className="mt-1 break-words text-xl font-semibold tabular-nums sm:text-2xl"
              data-testid={`counter-${tile.key}`}
            >
              {tile.value}
            </p>
            {tile.note && <p className="mt-1 text-[11px] leading-snug text-muted-foreground">{tile.note}</p>}
          </CardContent>
        </Card>
      ))}
    </section>
  );
}
