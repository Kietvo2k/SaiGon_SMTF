import type { Lang, Translate } from '@/i18n';
import { formatVnd } from '@/lib/format';
import { ApiError } from '@/lib/api';
import {
  complaintKindLabel,
  violationLabel as catalogViolationLabel,
  violationStatusLabel
} from '@/lib/labels';
import { OVERRIDE_MAX_S, OVERRIDE_MIN_S } from '@/lib/controls';
import {
  OFFICER_VMS_TEXT_MAX,
  OfficerDataError,
  type OfficerAccount,
  type OfficerApplication
} from '@/data/officer';
import type { Penalty } from '@/lib/types';

export function violationLabelText(t: Translate, lang: Lang, code: string): string {
  if (lang === 'vi') return catalogViolationLabel(code);
  const key = `citizen.code.${code}`;
  const text = t(key);
  return text === key ? catalogViolationLabel(code) : text;
}

export function statusLabelText(t: Translate, lang: Lang, status: string): string {
  const key = `officer.status.${status}`;
  const text = t(key);
  if (text !== key) return text;
  return violationStatusLabel(status);
}

export function complaintKindText(t: Translate, lang: Lang, kind: string): string {
  const key = `officer.complaintKind.${kind}`;
  const text = t(key);
  if (text !== key) return text;
  return complaintKindLabel(kind);
}

export function complaintStatusText(t: Translate, status: string): string {
  const key = `officer.complaintStatus.${status}`;
  const text = t(key);
  return text === key ? status : text;
}

export function roleText(t: Translate, role: string | null | undefined): string {
  if (!role) return '–';
  const key = `officer.role.${role}`;
  const text = t(key);
  return text === key ? role : text;
}

export function applicationStatusText(t: Translate, status: OfficerApplication['status']): string {
  const key = `officer.application.${status}`;
  const text = t(key);
  return text === key ? status : text;
}

export function accountStatusText(t: Translate, account: OfficerAccount): string {
  if (account.status === 'pending') return t('officer.application.pending');
  if (account.status === 'rejected') return t('officer.application.rejected');
  return roleText(t, account.role);
}

export function penaltyText(t: Translate, penalty: Penalty | null | undefined): string {
  if (!penalty || !penalty.verified) return t('officer.penalty.updating');
  return `${formatVnd(penalty.vnd_min ?? 0)} – ${formatVnd(penalty.vnd_max ?? 0)}`;
}

export function penaltyDetailText(t: Translate, penalty: Penalty | null | undefined): string {
  if (!penalty || !penalty.verified || !penalty.source) return '';
  const points = penalty.license_deduction_points;
  if (typeof points !== 'number') return penalty.source;
  return t('officer.penalty.sourcePoints', { source: penalty.source, points });
}

export function phaseText(t: Translate, phase: string | null | undefined, group: number | null | undefined): string {
  if (!phase) return t('officer.controls.phaseUnknown');
  const key = `officer.controls.phase.${phase}`;
  const base = t(key);
  const name = base === key ? phase : base;
  if (phase === 'red' || group === null || group === undefined) return name;
  return t('officer.controls.phaseWithGroup', { phase: name, group });
}

export function scenarioOptionLabel(t: Translate, key: string): string {
  const labelKey = `officer.scenario.${key}.label`;
  const text = t(labelKey);
  return text === labelKey ? key : text;
}

export function scenarioOptionHint(t: Translate, key: string): string {
  const hintKey = `officer.scenario.${key}.hint`;
  const text = t(hintKey);
  return text === hintKey ? '' : text;
}

export function officerErrorText(t: Translate, error: unknown): string {
  const code = error instanceof OfficerDataError
    ? error.code
    : error instanceof ApiError
      ? error.code
      : '';
  if (code) {
    const vars: Record<string, string | number> | undefined = code === 'INVALID_DURATION'
      ? { min: OVERRIDE_MIN_S, max: OVERRIDE_MAX_S }
      : code === 'VMS_TEXT_TOO_LONG'
        ? { max: OFFICER_VMS_TEXT_MAX }
        : undefined;
    const key = `officer.error.${code}`;
    const text = t(key, vars);
    if (text !== key) return text;
  }
  if (error instanceof ApiError && error.message) return error.message;
  if (error instanceof OfficerDataError && error.message) return error.message;
  return t('officer.error.generic');
}

export function pageLabel(t: Translate, page: number, pages: number): string {
  return t('officer.pager.page', { page, pages });
}

export function hourTooltip(t: Translate, hour: number, count: number): string {
  return t('officer.stats.hourTooltip', { hour, count });
}

export function stateText(t: Translate, state: string | null): string {
  if (!state) return '–';
  const key = `officer.state.${state}`;
  const text = t(key);
  if (text !== key) return text;
  const statusKey = `officer.status.${state}`;
  const status = t(statusKey);
  return status === statusKey ? state : status;
}
