import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useT } from '@/i18n';
import { penaltyScheduleRows } from '@/data/citizen';
import {
  penaltyPointsText,
  penaltyRangeText,
  penaltySourceText,
  tierConditionText,
  violationLabelText,
} from './labels';

type ClassTab = 'car' | 'motorbike';

export function PenaltySchedule() {
  const { t, lang } = useT();
  const [vehicleClass, setVehicleClass] = useState<ClassTab>('car');
  const rows = penaltyScheduleRows(vehicleClass);

  return (
    <Card aria-label={t('citizen.penalties.title')}>
      <CardHeader className="space-y-3 pb-3">
        <div>
          <CardTitle className="text-base">{t('citizen.penalties.title')}</CardTitle>
          <CardDescription className="mt-1">{t('citizen.penalties.subtitle')}</CardDescription>
        </div>
        <div className="flex gap-2" role="group" aria-label={t('citizen.plates.vehicleClass')}>
          <Button
            type="button"
            size="sm"
            variant={vehicleClass === 'car' ? 'default' : 'outline'}
            aria-pressed={vehicleClass === 'car'}
            onClick={() => setVehicleClass('car')}
          >
            {t('citizen.penalties.car')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={vehicleClass === 'motorbike' ? 'default' : 'outline'}
            aria-pressed={vehicleClass === 'motorbike'}
            onClick={() => setVehicleClass('motorbike')}
          >
            {t('citizen.penalties.motorbike')}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('citizen.penalties.violation')}</TableHead>
              <TableHead>{t('citizen.penalties.fine')}</TableHead>
              <TableHead>{t('citizen.penalties.points')}</TableHead>
              <TableHead>{t('citizen.penalties.source')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(row => {
              const condition = tierConditionText(t, row);
              return (
                <TableRow key={row.id}>
                  <TableCell className="align-top">
                    <span className="font-medium">{violationLabelText(t, lang, row.code)}</span>
                    <span className="mt-0.5 block font-mono text-[11px] text-muted-foreground">{row.code}</span>
                    {condition && <span className="mt-0.5 block text-xs text-muted-foreground">{condition}</span>}
                  </TableCell>
                  <TableCell className="align-top tabular-nums">{penaltyRangeText(t, row.fine)}</TableCell>
                  <TableCell className="align-top">{penaltyPointsText(t, row.fine)}</TableCell>
                  <TableCell className="align-top text-xs text-muted-foreground">
                    {penaltySourceText(t, lang, row.fine)}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        <p className="text-xs text-muted-foreground">{t('citizen.penalties.collectNote')}</p>
      </CardContent>
    </Card>
  );
}
