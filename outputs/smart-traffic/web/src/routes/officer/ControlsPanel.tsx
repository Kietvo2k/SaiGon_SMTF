import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { formatDateTime } from '@/lib/format';
import { displayNodeLabel } from '@/lib/labels';
import {
  OVERRIDE_MAX_S,
  OVERRIDE_MIN_S,
  SCENARIO_OPTIONS,
  normalizeVmsText,
  remainingSeconds,
  type ScenarioChoice
} from '@/lib/controls';
import {
  OFFICER_VMS_TEXT_MAX,
  type OfficerDataPort,
  type SignalMode
} from '@/data/officer';
import type { ControlsState, SignalNodeState, VmsItem } from '@/lib/types';
import {
  officerErrorText,
  phaseText,
  scenarioOptionHint,
  scenarioOptionLabel
} from './labels';

const DEFAULT_DURATION_S = 60;

export function ControlsPanel({
  adapter,
  tick,
  canControl
}: {
  adapter: OfficerDataPort;
  tick: number;
  canControl: boolean;
}) {
  const { t } = useT();
  const [state, setState] = useState<ControlsState | null>(null);
  const [vms, setVms] = useState<VmsItem[]>([]);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [duration, setDuration] = useState(DEFAULT_DURATION_S);
  const [reason, setReason] = useState('');
  const [pendingScenario, setPendingScenario] = useState<ScenarioChoice | null>(null);
  const [emergencyKind, setEmergencyKind] = useState('ambulance');
  const [pendingMode, setPendingMode] = useState<SignalMode | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      const [controls, boards] = await Promise.all([
        adapter.getControlsState(),
        adapter.getVms()
      ]);
      setState(controls);
      setPendingMode(current => (current === controls.mode ? null : current));
      setVms(boards);
      setLoadError(null);
    } catch (error) {
      setLoadError(error);
    }
  }, [adapter]);

  // TODO(M1-TRANSPORT): thay vòng làm mới khi tab hiện lại bằng sự kiện điều khiển/VMS
  // từ TrafficTransport (luồng sự kiện, không polling). Adapter cũ chưa phát sự kiện cho hai loại này.
  useEffect(() => {
    load();
    const onVisibility = () => {
      try {
        if (document.visibilityState === 'visible') load();
      } catch {
        /* không có DOM */
      }
    };
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);
    return () => {
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [load, tick]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const run = async (action: () => Promise<unknown>, okText: string, onOk?: () => void) => {
    setBusy(true);
    setFlash(null);
    try {
      await action();
      onOk?.();
      await load();
      setFlash({ ok: true, text: okText });
    } catch (error) {
      setFlash({ ok: false, text: officerErrorText(t, error) });
    } finally {
      setBusy(false);
    }
  };

  const setMode = (mode: SignalMode) => {
    const modeLabel = t(mode === 'fixed' ? 'officer.mode.fixed' : 'officer.mode.smart');
    run(
      () => adapter.setSignalMode(mode),
      t('officer.controls.success.signalMode', { mode: modeLabel }),
      () => setPendingMode(mode)
    );
  };

  const override = (node: SignalNodeState, group: 0 | 1 | null) => {
    const name = displayNodeLabel(node.label) || node.node_id;
    run(
      () =>
        adapter.overrideSignal({
          node_id: node.node_id,
          group,
          duration_s: group === null ? DEFAULT_DURATION_S : duration,
          reason: reason.trim()
        }),
      group === null
        ? t('officer.controls.success.overrideCancel', { node: name })
        : t('officer.controls.success.overrideSet', { node: name, group, seconds: duration })
    );
  };

  const startScenario = (choice: ScenarioChoice) => {
    setPendingScenario(null);
    run(
      () => adapter.runScenario(choice, choice === 'priority-run' ? { kind: emergencyKind } : undefined),
      t('officer.controls.success.scenario', { scenario: scenarioOptionLabel(t, choice) })
    );
  };

  const saveVms = (item: VmsItem, text: string, mode: 'auto' | 'manual') =>
    run(
      () => adapter.saveVms(item.vms_id, { text, mode }),
      mode === 'auto'
        ? t('officer.controls.success.vmsAuto', { id: item.vms_id })
        : t('officer.controls.success.vmsSaved', { id: item.vms_id })
    );

  const currentModeLabel = state ? t(state.mode === 'fixed' ? 'officer.mode.fixed' : 'officer.mode.smart') : '–';
  const pendingLabel = pendingScenario
    ? (pendingScenario === 'none' ? t('officer.scenario.none.label') : scenarioOptionLabel(t, pendingScenario))
    : '';

  return (
    <section className="space-y-3" aria-label={t('officer.controls.title')}>
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-lg">{t('officer.controls.title')}</CardTitle>
          <CardDescription>{t('officer.controls.subtitle')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {!canControl && (
            <p className="rounded-lg border border-amber-500/40 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200" role="note">
              {t('officer.controls.readOnly')}
            </p>
          )}

          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
            <p>{t('officer.controls.currentMode', { mode: currentModeLabel })}</p>
            <p>
              {t('officer.controls.scenarioSent', {
                scenario: state?.scenario ? scenarioOptionLabel(t, state.scenario.key) : t('officer.controls.noScenario')
              })}
            </p>
          </div>

          {busy && adapter.kind === 'api' && (
            <p className="rounded-lg border bg-muted px-3 py-2 text-sm text-muted-foreground" role="status" data-testid="command-pending">
              {t('officer.controls.pending')}
            </p>
          )}

          {flash && (
            <p
              className={
                flash.ok
                  ? 'rounded-lg border border-emerald-500/30 bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                  : 'rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive'
              }
              role={flash.ok ? 'status' : 'alert'}
            >
              {flash.text}
            </p>
          )}
          {loadError != null && (
            <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
              {officerErrorText(t, loadError)}
            </p>
          )}

          <div className="space-y-2">
            <h3 className="text-sm font-semibold">{t('officer.controls.sectionMode')}</h3>
            {canControl ? (
              <>
                <div className="inline-flex rounded-lg bg-muted p-1" role="group" aria-label={t('officer.controls.sectionMode')}>
                  {(['fixed', 'smart'] as const).map(mode => (
                    <Button
                      key={mode}
                      type="button"
                      size="sm"
                      variant={state?.mode === mode ? 'default' : 'ghost'}
                      aria-pressed={state?.mode === mode}
                      disabled={busy || state?.mode === mode}
                      onClick={() => setMode(mode)}
                    >
                      {t(mode === 'fixed' ? 'officer.mode.fixed' : 'officer.mode.smart')}
                    </Button>
                  ))}
                </div>
                {pendingMode && state?.mode !== pendingMode && (
                  <p className="text-xs text-muted-foreground" role="status">
                    {t('officer.controls.pendingMode', {
                      mode: t(pendingMode === 'fixed' ? 'officer.mode.fixed' : 'officer.mode.smart')
                    })}
                  </p>
                )}
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                {t('officer.controls.modeView', { mode: currentModeLabel })}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <h3 className="text-sm font-semibold">{t('officer.controls.sectionOverride')}</h3>
            {canControl && (
              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="override-duration">{t('officer.controls.duration')}</Label>
                  <Input
                    id="override-duration"
                    type="number"
                    min={OVERRIDE_MIN_S}
                    max={OVERRIDE_MAX_S}
                    step={1}
                    value={Number.isFinite(duration) ? duration : ''}
                    onChange={event => setDuration(Number(event.target.value))}
                    className="w-36"
                  />
                </div>
                <div className="min-w-52 flex-1 space-y-1.5">
                  <Label htmlFor="override-reason">{t('officer.controls.reason')}</Label>
                  <Input
                    id="override-reason"
                    value={reason}
                    maxLength={120}
                    onChange={event => setReason(event.target.value)}
                  />
                </div>
              </div>
            )}
            <div className="rounded-lg border">
              <Table className="stack-table">
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('officer.controls.col.node')}</TableHead>
                    <TableHead className="hidden sm:table-cell">{t('officer.controls.col.cluster')}</TableHead>
                    <TableHead>{t('officer.controls.col.phase')}</TableHead>
                    <TableHead>{t('officer.controls.col.override')}</TableHead>
                    {canControl && <TableHead>{t('officer.controls.col.actions')}</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(state?.signals ?? []).map(signal => {
                    const activeOverride = state?.overrides.find(item => item.node_id === signal.node_id);
                    const left = activeOverride ? remainingSeconds(activeOverride.until_at, now) : 0;
                    const active = Boolean(activeOverride) && left > 0;
                    return (
                      <TableRow key={signal.node_id}>
                        <TableCell>
                          <span className="block">{displayNodeLabel(signal.label) || signal.node_id}</span>
                          <span className="font-mono text-[11px] text-muted-foreground">{signal.node_id}</span>
                        </TableCell>
                        <TableCell className="stack-hide hidden text-xs sm:table-cell">{signal.cluster_id ?? '–'}</TableCell>
                        <TableCell data-label={t('officer.controls.col.phase')}>{phaseText(t, signal.phase, signal.group)}</TableCell>
                        <TableCell data-label={t('officer.controls.col.override')}>
                          {active && activeOverride ? (
                            <Badge variant="secondary" className="whitespace-normal">
                              {t('officer.controls.overrideActive', {
                                group: activeOverride.group ?? '–',
                                seconds: left
                              })}
                            </Badge>
                          ) : (
                            <span className="text-xs text-muted-foreground">{t('officer.controls.overrideNone')}</span>
                          )}
                        </TableCell>
                        {canControl && (
                          <TableCell>
                            <div className="flex flex-wrap gap-1.5">
                              <Button type="button" size="sm" disabled={busy} onClick={() => override(signal, 0)}>
                                {t('officer.controls.prefer0')}
                              </Button>
                              <Button type="button" size="sm" disabled={busy} onClick={() => override(signal, 1)}>
                                {t('officer.controls.prefer1')}
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={busy || !active}
                                onClick={() => override(signal, null)}
                              >
                                {t('officer.controls.cancelOverride')}
                              </Button>
                            </div>
                          </TableCell>
                        )}
                      </TableRow>
                    );
                  })}
                  {(state?.signals ?? []).length === 0 && (
                    <TableRow>
                      <TableCell colSpan={canControl ? 5 : 4} className="py-5 text-center text-sm text-muted-foreground">
                        {t('officer.controls.emptySignals')}
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="text-sm font-semibold">{t('officer.controls.sectionScenario')}</h3>
            {canControl ? (
              <>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {SCENARIO_OPTIONS.map(option => (
                    <Button
                      key={option.key}
                      type="button"
                      variant="outline"
                      className="h-auto flex-col items-start gap-0.5 whitespace-normal px-3 py-2 text-left"
                      disabled={busy}
                      onClick={() => setPendingScenario(option.key)}
                    >
                      <span className="text-sm font-medium">{scenarioOptionLabel(t, option.key)}</span>
                      <span className="text-xs font-normal text-muted-foreground">{scenarioOptionHint(t, option.key)}</span>
                    </Button>
                  ))}
                </div>
                <div className="flex flex-wrap items-end gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="emergency-kind">{t('officer.controls.emergencyKind')}</Label>
                    <select
                      id="emergency-kind"
                      value={emergencyKind}
                      disabled={busy}
                      onChange={event => setEmergencyKind(event.target.value)}
                      className="flex h-9 rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm"
                    >
                      <option value="ambulance">{t('officer.controls.emergency.ambulance')}</option>
                      <option value="fire">{t('officer.controls.emergency.fire')}</option>
                      <option value="police">{t('officer.controls.emergency.police')}</option>
                    </select>
                  </div>
                </div>
                {pendingScenario && (
                  <div
                    className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
                    role="alertdialog"
                    aria-label={t('officer.controls.confirm')}
                  >
                    <span className="flex-1">{t('officer.controls.confirmScenario', { scenario: pendingLabel })}</span>
                    <Button type="button" size="sm" disabled={busy} onClick={() => startScenario(pendingScenario)}>
                      {t('officer.controls.confirm')}
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => setPendingScenario(null)}>
                      {t('officer.controls.cancel')}
                    </Button>
                  </div>
                )}
              </>
            ) : (
              <p className="text-sm text-muted-foreground">{t('officer.controls.onlyCommanderScenario')}</p>
            )}
          </div>

          <div className="space-y-2">
            <h3 className="text-sm font-semibold">{t('officer.controls.sectionVms')}</h3>
            <div className="grid gap-3 md:grid-cols-2">
              {vms.map(item => (
                <VmsCard
                  key={item.vms_id}
                  item={item}
                  canControl={canControl}
                  busy={busy}
                  onSave={(text, mode) => saveVms(item, text, mode)}
                />
              ))}
            </div>
          </div>
        </CardContent>
      </Card>
    </section>
  );
}

function VmsCard({
  item,
  canControl,
  busy,
  onSave
}: {
  item: VmsItem;
  canControl: boolean;
  busy: boolean;
  onSave: (text: string, mode: 'auto' | 'manual') => void;
}) {
  const { t } = useT();
  const [mode, setMode] = useState<'auto' | 'manual'>(item.mode);
  const [text, setText] = useState(item.text);
  const [error, setError] = useState('');

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const normalized = normalizeVmsText(text);
    if (mode === 'manual' && normalized === '') {
      setError(t('officer.error.VMS_TEXT_REQUIRED'));
      return;
    }
    if (mode === 'manual' && normalized.length > OFFICER_VMS_TEXT_MAX) {
      setError(t('officer.error.VMS_TEXT_TOO_LONG', { max: OFFICER_VMS_TEXT_MAX }));
      return;
    }
    setError('');
    onSave(text, mode);
  };

  const shownText = item.shown ?? (item.mode === 'manual' ? item.text : '');
  const count = normalizeVmsText(text).length;
  const modeLabel = (value: string | null | undefined) =>
    value === 'manual' ? t('officer.controls.vmsManual') : value === 'auto' ? t('officer.controls.vmsAuto') : '–';

  return (
    <Card aria-label={`${t('officer.controls.sectionVms')} ${item.vms_id}`} data-vms-id={item.vms_id}>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="font-mono text-sm">{item.vms_id}</CardTitle>
          <Badge variant="outline">{t('officer.controls.vmsSetting', { mode: modeLabel(item.mode) })}</Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="rounded-md bg-muted px-3 py-2 font-mono text-xs">
          {shownText || t('officer.controls.vmsShownDefault')}
        </p>
        {item.reported_at && (
          <p className="text-[11px] text-muted-foreground">
            {t('officer.controls.vmsReported', { mode: modeLabel(item.shown_mode ?? 'auto'), date: formatDateTime(item.reported_at) })}
          </p>
        )}

        {canControl ? (
          <form className="space-y-2" onSubmit={submit}>
            <fieldset className="space-y-1">
              <legend className="text-xs font-medium text-muted-foreground">{t('officer.controls.vmsLegend')}</legend>
              <div className="flex flex-wrap gap-3 text-sm">
                <label className="flex items-center gap-1.5">
                  <input
                    type="radio"
                    name={`vms-mode-${item.vms_id}`}
                    checked={mode === 'auto'}
                    onChange={() => {
                      setMode('auto');
                      setError('');
                    }}
                  />
                  {t('officer.controls.vmsAuto')}
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="radio"
                    name={`vms-mode-${item.vms_id}`}
                    checked={mode === 'manual'}
                    onChange={() => {
                      setMode('manual');
                      setError('');
                    }}
                  />
                  {t('officer.controls.vmsManual')}
                </label>
              </div>
            </fieldset>
            <div className="space-y-1">
              <Label htmlFor={`vms-text-${item.vms_id}`}>
                {t('officer.controls.vmsContent', { count, max: OFFICER_VMS_TEXT_MAX })}
              </Label>
              <Input
                id={`vms-text-${item.vms_id}`}
                value={text}
                disabled={mode === 'auto'}
                maxLength={300}
                onChange={event => {
                  setText(event.target.value);
                  setError('');
                }}
                className={cn(error && 'border-destructive')}
              />
            </div>
            {error && (
              <p className="text-xs text-destructive" role="alert">
                {error}
              </p>
            )}
            <Button type="submit" size="sm" disabled={busy}>
              {t('officer.controls.vmsSave')}
            </Button>
          </form>
        ) : (
          <p className="text-xs text-muted-foreground">
            {item.set_by
              ? t('officer.controls.vmsSetBy', { by: item.set_by, date: formatDateTime(item.set_at) })
              : t('officer.controls.vmsNoSetting')}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
