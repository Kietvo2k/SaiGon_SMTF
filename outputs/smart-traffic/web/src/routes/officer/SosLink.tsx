import { PhoneCall } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';

export function SosLink({ className }: { className?: string }) {
  const { t } = useT();
  return (
    <Button asChild variant="destructive" size="sm" className={cn('gap-1.5', className)}>
      <a href="tel:115" aria-label={t('officer.sos.aria')}>
        <PhoneCall aria-hidden="true" />
        {t('officer.sos.label')}
      </a>
    </Button>
  );
}
