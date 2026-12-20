import { FormEvent, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useT } from '@/i18n';
import { formatDateTime } from '@/lib/format';
import type { CitizenDashboardData, CitizenDataPort, VehicleClassId } from '@/data/citizen';
import { PLATE_RE, sampleRegistrationHints } from '@/data/citizen';
import { errorText, vehicleClassText } from './labels';
import type { FlashMessage } from './types';

interface Props {
  profileId: string;
  data: CitizenDashboardData;
  adapter: CitizenDataPort;
  onData: (data: CitizenDashboardData) => void;
  sampleMode?: boolean;
}

export function PlatesPanel({ profileId, data, adapter, onData, sampleMode }: Props) {
  const { t, lang } = useT();
  const { profile } = data;
  const [plate, setPlate] = useState('');
  const [vehicleClass, setVehicleClass] = useState<'car' | 'motorbike'>('car');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [flash, setFlash] = useState<FlashMessage | null>(null);

  const manageable = adapter.canManagePlates !== false;
  const full = profile.plates.length >= profile.max_plates;
  const plateOk = PLATE_RE.test(plate.trim());
  const needsCode = adapter.requiresRegistrationCode !== false;
  const codeOk = !needsCode || /^\d{8}$/.test(code.trim());

  const bind = async (event: FormEvent) => {
    event.preventDefault();
    if (!plateOk || !codeOk) return;
    setBusy(true);
    setFlash(null);
    const submittedPlate = plate.trim().toUpperCase();
    try {
      const next = await adapter.bindPlate(profileId, {
        plate: submittedPlate,
        vehicle_class: vehicleClass as VehicleClassId,
        registration_code: needsCode ? code.trim() : '',
      });
      onData(next);
      setFlash({ ok: true, text: t('citizen.plates.bound', { plate: submittedPlate }) });
      setPlate('');
      setCode('');
    } catch (err) {
      setFlash({ ok: false, text: errorText(t, lang, err) });
    } finally {
      setBusy(false);
    }
  };

  const unbind = async (target: string) => {
    setRemoving(target);
    setFlash(null);
    try {
      const next = await adapter.unbindPlate(profileId, target);
      onData(next);
      setFlash({ ok: true, text: t('citizen.plates.unbound', { plate: target }) });
    } catch (err) {
      setFlash({ ok: false, text: errorText(t, lang, err) });
    } finally {
      setRemoving(null);
    }
  };

  const hints = sampleMode ? sampleRegistrationHints() : [];

  return (
    <Card aria-label={t('citizen.plates.title')}>
      <CardHeader className="pb-3">
        <CardTitle className="flex flex-wrap items-baseline gap-2 text-base">
          {t('citizen.plates.title')}
          <span className="text-sm font-normal tabular-nums text-muted-foreground">
            ({profile.plates.length}/{profile.max_plates})
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {profile.plates.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('citizen.plates.empty')}</p>
        ) : (
          <ul className="space-y-2">
            {profile.plates.map(item => (
              <li
                key={item.plate}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-secondary/30 px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="font-mono text-sm font-semibold">{item.plate}</p>
                  <p className="text-xs text-muted-foreground">
                    {vehicleClassText(t, item.vehicle_class)} · {t('citizen.plates.boundAt', { date: formatDateTime(item.bound_at) })}
                  </p>
                </div>
                {manageable && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={removing === item.plate}
                    onClick={() => unbind(item.plate)}
                  >
                    {removing === item.plate ? t('citizen.plates.unbinding') : t('citizen.plates.unbind')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}

        <div className="border-t pt-4">
          <h3 className="text-sm font-medium">{t('citizen.plates.addTitle')}</h3>
          {!manageable ? (
            <p className="mt-2 text-sm text-muted-foreground" data-testid="plates-managed">
              {t('citizen.plates.managedByServer')}
            </p>
          ) : full ? (
            <p className="mt-2 text-sm text-muted-foreground">
              {t('citizen.plates.maxReached', { max: profile.max_plates })}
            </p>
          ) : (
            <form className="mt-3 grid gap-3" onSubmit={bind}>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="plate-number">{t('citizen.plates.plate')}</Label>
                  <Input
                    id="plate-number"
                    value={plate}
                    onChange={event => setPlate(event.target.value.toUpperCase())}
                    placeholder={t('citizen.plates.platePlaceholder')}
                    maxLength={16}
                    autoComplete="off"
                    spellCheck={false}
                    required
                  />
                  <p className={plate && !plateOk ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>
                    {t('citizen.plates.plateHint')}
                  </p>
                </div>
                {needsCode && (
                  <div className="space-y-1.5">
                    <Label htmlFor="plate-class">{t('citizen.plates.vehicleClass')}</Label>
                    <select
                      id="plate-class"
                      value={vehicleClass}
                      onChange={event => setVehicleClass(event.target.value as 'car' | 'motorbike')}
                      className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    >
                      <option value="car">{t('citizen.plates.car')}</option>
                      <option value="motorbike">{t('citizen.plates.motorbike')}</option>
                    </select>
                  </div>
                )}
              </div>
              <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                {needsCode ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="plate-code">{t('citizen.plates.registrationCode')}</Label>
                    <Input
                      id="plate-code"
                      value={code}
                      onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 8))}
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={8}
                      required
                    />
                  </div>
                ) : <span />}
                <Button type="submit" disabled={busy || !plateOk || !codeOk}>
                  {busy ? t('citizen.plates.binding') : t('citizen.plates.bind')}
                </Button>
              </div>
              {hints.length > 0 && (
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {t('citizen.plates.sampleCodesLabel')}{' '}
                  {hints.map(item => `${item.plate} · ${item.code}`).join('; ')}
                </p>
              )}
            </form>
          )}
        </div>

        {flash && (
          <p
            className={flash.ok ? 'text-sm text-emerald-700 dark:text-emerald-400' : 'text-sm text-destructive'}
            role={flash.ok ? 'status' : 'alert'}
          >
            {flash.text}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
