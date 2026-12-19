import { Button } from '@/components/ui/button';
import { useT } from '@/i18n';
import { pageLabel } from './labels';

export function pageCount(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

export function OfficerPager({ page, pages, onChange }: { page: number; pages: number; onChange: (page: number) => void }) {
  const { t } = useT();
  if (pages <= 1) return null;
  return (
    <nav className="flex flex-wrap items-center justify-between gap-2" aria-label={t('officer.pager.label')}>
      <Button type="button" size="sm" variant="outline" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        {t('officer.pager.prev')}
      </Button>
      <span className="text-xs text-muted-foreground">{pageLabel(t, page, pages)}</span>
      <Button type="button" size="sm" variant="outline" disabled={page >= pages} onClick={() => onChange(page + 1)}>
        {t('officer.pager.next')}
      </Button>
    </nav>
  );
}
