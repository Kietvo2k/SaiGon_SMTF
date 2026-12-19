import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useT } from '@/i18n';

export function NotFoundRoute() {
  const { t } = useT();
  return (
    <section className="mx-auto max-w-xl py-10">
      <Card>
        <CardHeader>
          <CardTitle className="text-2xl">{t('notFound.title')}</CardTitle>
          <CardDescription>{t('notFound.subtitle')}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild>
            <Link to="/">{t('notFound.action')}</Link>
          </Button>
        </CardContent>
      </Card>
    </section>
  );
}

export function Component() {
  return <NotFoundRoute />;
}

