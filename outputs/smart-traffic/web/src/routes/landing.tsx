import { Link } from 'react-router';
import { ArrowRight, Building2, ShieldCheck, UserRound } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { useT } from '@/i18n';

const ENTRIES = [
  { to: '/citizen', key: 'citizen', icon: UserRound },
  { to: '/officer', key: 'officer', icon: ShieldCheck },
  { to: '/admin', key: 'admin', icon: Building2 }
] as const;

export function LandingRoute() {
  const { t } = useT();
  return (
    <section className="mx-auto max-w-5xl py-4 sm:py-8">
      <Badge variant="secondary" className="mb-3">{t('landing.eyebrow')}</Badge>
      <h2 className="text-2xl font-semibold tracking-tight sm:text-4xl">{t('landing.title')}</h2>
      <p className="mt-3 max-w-2xl text-sm text-muted-foreground sm:text-base">{t('landing.subtitle')}</p>

      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {ENTRIES.map(entry => (
          <Card key={entry.to} className="flex flex-col">
            <CardHeader>
              <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-secondary">
                <entry.icon className="h-5 w-5" aria-hidden="true" />
              </div>
              <CardTitle className="text-lg">{t(`landing.${entry.key}.title`)}</CardTitle>
              <CardDescription>{t(`landing.${entry.key}.desc`)}</CardDescription>
            </CardHeader>
            <CardContent className="flex-1" />
            <CardFooter>
              <Button asChild className="w-full">
                <Link to={entry.to}>
                  {t(`landing.${entry.key}.action`)}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </Button>
            </CardFooter>
          </Card>
        ))}
      </div>
    </section>
  );
}

export function Component() {
  return <LandingRoute />;
}

