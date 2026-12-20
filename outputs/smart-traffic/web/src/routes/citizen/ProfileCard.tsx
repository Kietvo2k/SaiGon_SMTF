import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { useT } from '@/i18n';
import { isoToVi } from '@/lib/format';
import type { CitizenCounters, CitizenProfile } from '@/data/citizen';

interface Props {
  profile: CitizenProfile;
  counters: CitizenCounters;
  sampleIndex?: number | null;
}

function displayDate(value: string | null | undefined): string {
  if (!value) return '–';
  const vi = isoToVi(value);
  return vi || value;
}

export function ProfileCard({ profile, counters, sampleIndex }: Props) {
  const { t } = useT();
  const isSample = Boolean(profile.sample_id_number);

  return (
    <Card className="overflow-hidden">
      <div className="bg-gradient-to-br from-primary/10 via-card to-secondary/70 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold tracking-[0.18em] text-muted-foreground">
              {isSample ? t('citizen.profile.cardLabel') : t('citizen.profile.accountCardLabel')}
            </p>
            <h2 className="mt-1 break-words text-xl font-semibold tracking-tight sm:text-2xl">
              {profile.full_name}
            </h2>
          </div>
          {sampleIndex != null && (
            <Badge variant="secondary">{t('citizen.profile.sampleTag', { index: sampleIndex })}</Badge>
          )}
        </div>

        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {isSample ? (
            <>
              <div>
                <dt className="text-xs text-muted-foreground">{t('citizen.profile.sampleId')}</dt>
                <dd className="mt-0.5 break-all font-mono text-[13px]">{profile.sample_id_number}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">{t('citizen.profile.dob')}</dt>
                <dd className="mt-0.5">{displayDate(profile.date_of_birth)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">{t('citizen.profile.address')}</dt>
                <dd className="mt-0.5">{profile.address || '–'}</dd>
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <dt className="text-xs text-muted-foreground">{t('citizen.profile.issuedLabel')}</dt>
                <dd className="mt-0.5 text-muted-foreground">
                  {t('citizen.profile.issued', {
                    date: displayDate(profile.issued_at),
                    place: profile.issued_place || '–',
                  })}
                </dd>
              </div>
            </>
          ) : (
            <>
              <div>
                <dt className="text-xs text-muted-foreground">{t('citizen.profile.username')}</dt>
                <dd className="mt-0.5 font-mono text-[13px]">{profile.username || '–'}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">{t('citizen.profile.phone')}</dt>
                <dd className="mt-0.5">{profile.phone || '–'}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">{t('citizen.profile.email')}</dt>
                <dd className="mt-0.5 break-all">{profile.email || '–'}</dd>
              </div>
            </>
          )}
        </dl>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-background/80 p-4">
          <div>
            <p className="text-xs font-medium text-muted-foreground">{t('citizen.profile.licensePoints')}</p>
            <p className="mt-0.5 text-3xl font-bold tabular-nums" data-testid="license-points">
              {t('citizen.profile.licensePointsValue', { remaining: counters.licensePointsRemaining })}
            </p>
          </div>
          <p className="max-w-xs text-xs leading-relaxed text-muted-foreground">
            {t('citizen.profile.licensePointsNote', { deducted: counters.licensePointsUsed })}
          </p>
        </div>

        {isSample && (
          <p className="mt-3 text-xs text-muted-foreground">{t('citizen.profile.sampleNotice')}</p>
        )}
      </div>
    </Card>
  );
}
