import type { Lang, Translate } from '@/i18n';
import { formatVnd } from '@/lib/format';
import {
  complaintKindLabel,
  complaintStatusLabel,
  evidenceKindLabel,
  violationLabel,
  violationStatusLabel,
} from '@/lib/labels';
import { levelLabel } from '@/lib/alerts';
import { ApiError } from '@/lib/api';
import {
  CitizenDataError,
  type CitizenPenalty,
  type PenaltyScheduleRow,
} from '@/data/citizen';

export function violationLabelText(t: Translate, lang: Lang, code: string): string {
  if (lang === 'vi') return violationLabel(code);
  const key = `citizen.code.${code}`;
  const text = t(key);
  return text === key ? violationLabel(code) : text;
}

export function statusLabelText(t: Translate, lang: Lang, status: string): string {
  // Brief M3-CITIZEN: trạng thái needs_review hiển thị đúng "Chờ cán bộ xác minh".
  if (status === 'needs_review') return t('citizen.status.needs_review');
  const key = `citizen.status.${status}`;
  const text = t(key);
  if (lang === 'vi') {
    const label = violationStatusLabel(status);
    // Catalog chưa có nhãn (vd. appealed): rơi về bảng nhãn của giao diện.
    return label === status && text !== key ? text : label;
  }
  return text === key ? violationStatusLabel(status) : text;
}

export function evidenceKindText(t: Translate, lang: Lang, kind: string): string {
  if (lang === 'vi') return evidenceKindLabel(kind);
  const key = `citizen.evidenceKind.${kind}`;
  const text = t(key);
  return text === key ? t('citizen.evidenceKind.fallback') : text;
}

export function complaintKindText(t: Translate, lang: Lang, kind: string): string {
  if (lang === 'vi') return complaintKindLabel(kind);
  const key = `citizen.complaintKind.${kind}`;
  const text = t(key);
  return text === key ? complaintKindLabel(kind) : text;
}

export function complaintStatusText(t: Translate, lang: Lang, status: string): string {
  if (lang === 'vi') return complaintStatusLabel(status, 'citizen');
  const key = `citizen.complaintStatus.${status}`;
  const text = t(key);
  return text === key ? complaintStatusLabel(status, 'citizen') : text;
}

export function vehicleClassText(t: Translate, vehicleClass: string): string {
  if (vehicleClass === 'motorbike') return t('citizen.plates.motorbike');
  if (vehicleClass === 'car' || vehicleClass === 'bus' || vehicleClass === 'truck') return t('citizen.plates.car');
  return vehicleClass || '–';
}

export function penaltyRangeText(t: Translate, penalty: CitizenPenalty | null | undefined): string {
  if (!penalty || !penalty.verified) return t('citizen.penalty.updating');
  return `${formatVnd(penalty.vnd_min ?? 0)} – ${formatVnd(penalty.vnd_max ?? 0)}`;
}

export function penaltyPointsText(t: Translate, penalty: CitizenPenalty | null | undefined): string {
  const points = penalty?.license_deduction_points;
  if (typeof points !== 'number') return t('citizen.penalties.pointsNA');
  return t('citizen.penalties.pointsValue', { n: points });
}

export function penaltySourceText(t: Translate, lang: Lang, penalty: CitizenPenalty | null | undefined): string {
  if (!penalty) return '–';
  if (penalty.verified && penalty.source) return penalty.source;
  if (!penalty.source) return '–';
  if (lang === 'vi') return penalty.source;
  return t('citizen.penalty.unverifiedSource');
}

export function tierConditionText(t: Translate, row: PenaltyScheduleRow): string {
  if (row.tier === 'over') return t('citizen.penalties.tierOver', { n: row.tierValue ?? '' });
  if (row.tier === 'from') return t('citizen.penalties.tierFrom', { n: row.tierValue ?? '' });
  if (row.tier === 'low') return t('citizen.penalties.tierLow');
  return '';
}

export function alertLevelText(t: Translate, lang: Lang, level: number, levelLabelFromServer?: string): string {
  if (lang === 'vi') return levelLabelFromServer || levelLabel(level);
  const key = `citizen.alerts.level.${level}`;
  const text = t(key);
  return text === key ? (levelLabelFromServer || levelLabel(level)) : text;
}

export function alertSummaryText(
  t: Translate,
  lang: Lang,
  item: { name: string; level: number; level_label: string; prob_pct: number; horizon_min: number }
): string {
  const level = alertLevelText(t, lang, item.level, item.level_label);
  return t('citizen.alerts.summary', {
    name: item.name,
    level: lang === 'vi' ? level.toLowerCase() : level,
    prob: item.prob_pct,
    min: item.horizon_min,
  });
}

export function statusBadgeClass(status: string): string {
  switch (status) {
    case 'notified':
      return 'border-transparent bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-100';
    case 'confirmed':
      return 'border-transparent bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-100';
    case 'paid':
      return 'border-transparent bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100';
    case 'appealed':
    case 'disputed':
      return 'border-transparent bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-100';
    case 'dismissed':
    case 'cancelled':
      return 'border-transparent bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-200';
    default:
      return 'border-transparent bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-100';
  }
}

export function errorText(t: Translate, lang: Lang, err: unknown): string {
  if (err instanceof CitizenDataError) {
    const key = `citizen.error.${err.code}`;
    const text = t(key);
    return text === key ? (err.message || t('citizen.error.generic')) : text;
  }
  if (err instanceof ApiError) {
    if (err.status === 401) return t('citizen.error.session');
    if (err.status === 403) return t('citizen.error.role');
    if (lang === 'vi' && err.message) return err.message;
    const key = `citizen.error.${err.code}`;
    const text = t(key);
    if (text !== key) return text;
    return err.message || t('citizen.error.generic');
  }
  if (err instanceof Error && err.message) return err.message;
  return t('citizen.error.generic');
}
