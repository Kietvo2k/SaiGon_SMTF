import { Link } from 'react-router';
import { ArrowLeft, Database, EyeOff, Scale, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { useT } from '@/i18n';

const RIGHTS = [
  'policy.rights.know',
  'policy.rights.consent',
  'policy.rights.access',
  'policy.rights.delete',
  'policy.rights.restrict',
  'policy.rights.object',
  'policy.rights.complain',
  'policy.rights.protect'
] as const;

export function PolicyPage({ backTo = '/officer' }: { backTo?: string }) {
  const { t } = useT();
  return (
    <section className="mx-auto w-full max-w-4xl space-y-4 py-1 sm:py-2" aria-label={t('policy.title')}>
      <div className="space-y-1">
        <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">{t('policy.title')}</h2>
        <p className="text-sm text-muted-foreground">{t('policy.subtitle')}</p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Database className="h-4 w-4 text-primary" aria-hidden="true" />
              {t('policy.sample.title')}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm leading-relaxed text-muted-foreground">{t('policy.sample.body')}</CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <EyeOff className="h-4 w-4 text-primary" aria-hidden="true" />
              {t('policy.noExternal.title')}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm leading-relaxed text-muted-foreground">{t('policy.noExternal.body')}</CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Scale className="h-4 w-4 text-primary" aria-hidden="true" />
            {t('policy.rights.title')}
          </CardTitle>
          <CardDescription>{t('policy.rights.intro')}</CardDescription>
        </CardHeader>
        <CardContent>
          <ol className="grid gap-2 text-sm sm:grid-cols-2">
            {RIGHTS.map((key, index) => (
              <li key={key} className="flex gap-2">
                <span className="font-mono text-xs text-muted-foreground">{index + 1}.</span>
                <span>{t(key)}</span>
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" />
            {t('policy.storage.title')}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm leading-relaxed text-muted-foreground">{t('policy.storage.body')}</p>
          <Separator />
          <p className="text-xs text-muted-foreground">{t('policy.disclaimer')}</p>
        </CardContent>
      </Card>

      <div>
        <Button asChild variant="outline" size="sm">
          <Link to={backTo}>
            <ArrowLeft aria-hidden="true" />
            {t('policy.back')}
          </Link>
        </Button>
      </div>
    </section>
  );
}
