import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useT } from '@/i18n';

export function AdminRoute() {
  const { t } = useT();
  return (
    <section className="mx-auto max-w-4xl py-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-2xl">{t('admin.title')}</CardTitle>
          <CardDescription>{t('admin.subtitle')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-4 w-3/4" />
        </CardContent>
      </Card>
    </section>
  );
}

export function Component() {
  return <AdminRoute />;
}

