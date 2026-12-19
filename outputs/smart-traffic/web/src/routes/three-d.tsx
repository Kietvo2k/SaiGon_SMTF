import { useState } from 'react';
import { ExternalLink, Map } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useT } from '@/i18n';
import { DEFAULT_3D_BASE, resolve3dUrl } from './three-d-url';

export function resolveConfigured3dUrl(configuredBase?: string, origin?: string): { url: string; invalid: boolean } {
  if (configuredBase) {
    try {
      return { url: resolve3dUrl(configuredBase, origin), invalid: false };
    } catch {
      return { url: resolve3dUrl(DEFAULT_3D_BASE, origin), invalid: true };
    }
  }
  return { url: resolve3dUrl(DEFAULT_3D_BASE, origin), invalid: false };
}

export function ThreeDRoute() {
  const { t } = useT();
  const [showFrame, setShowFrame] = useState(false);
  const configured = import.meta.env.VITE_3D_BASE_URL;
  const origin = typeof window !== 'undefined' ? window.location.origin : undefined;
  const { url, invalid } = resolveConfigured3dUrl(configured, origin);

  return (
    <section className="mx-auto max-w-6xl space-y-4 py-4">
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Map className="h-5 w-5" aria-hidden="true" />
            <CardTitle className="text-2xl">{t('threeD.title')}</CardTitle>
          </div>
          <CardDescription>{t('threeD.subtitle')}</CardDescription>
          {invalid && (
            <Badge variant="destructive" role="status">{t('threeD.invalidBase')}</Badge>
          )}
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Button asChild>
            <a href={url} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              {t('threeD.openNewTab')}
            </a>
          </Button>
          <Button
            type="button"
            variant="outline"
            aria-pressed={showFrame}
            onClick={() => setShowFrame(current => !current)}
          >
            {showFrame ? t('threeD.hideFrame') : t('threeD.showFrame')}
          </Button>
        </CardContent>
      </Card>

      {showFrame && (
        <Card className="overflow-hidden">
          <CardContent className="p-0">
            <iframe
              src={url}
              title={t('threeD.frameLabel')}
              className="h-[70vh] w-full border-0"
              loading="lazy"
              allow="fullscreen"
            />
          </CardContent>
        </Card>
      )}
    </section>
  );
}

export function Component() {
  return <ThreeDRoute />;
}

