// Nhãn tiếng Việt cho trạng thái, loại khiếu nại, vai trò và bằng chứng.
// Nguồn duy nhất: shared/catalog (sinh ra shared/gen/catalog.ts bằng npm run gen:catalog).
import {
  VIOLATION_LABELS,
  VIOLATION_STATUS_LABELS,
  COMPLAINT_KIND_LABELS,
  COMPLAINT_STATUS_LABELS,
  EVIDENCE_KIND_LABELS,
  EVIDENCE_KIND_FALLBACK,
  ROLE_LABELS,
  ROLE_LABEL_FALLBACK,
  JUNCTION_NAME_SEPARATOR,
} from '../../../../../shared/gen/catalog';

export const VIOLATION_CODE_LABELS: Readonly<Record<string, string>> = VIOLATION_LABELS as Readonly<Record<string, string>>;

export function violationLabel(code: string): string {
  return VIOLATION_CODE_LABELS[code] ?? code;
}

export { ROLE_LABELS, COMPLAINT_KIND_LABELS };

export function violationStatusLabel(status: string): string {
  return (VIOLATION_STATUS_LABELS as Readonly<Record<string, string>>)[status] ?? status;
}

export function complaintKindLabel(kind: string): string {
  return (COMPLAINT_KIND_LABELS as Readonly<Record<string, string>>)[kind] ?? kind;
}

// Cán bộ nhìn theo hành động xử lý; công dân nhìn theo kết quả đối với mình.
export function complaintStatusLabel(status: string, view: 'officer' | 'citizen'): string {
  const labels = view === 'citizen' ? COMPLAINT_STATUS_LABELS.citizen : COMPLAINT_STATUS_LABELS.officer;
  return labels[status] ?? status;
}

export function roleLabel(role: string | null | undefined): string {
  return (role && (ROLE_LABELS as Readonly<Record<string, string>>)[role]) || ROLE_LABEL_FALLBACK;
}

// Tên nút giao trong dữ liệu cũ dùng ký hiệu "∩"; catalog và giao diện dùng một ký hiệu duy nhất "×".
export function displayNodeLabel(label: string | null | undefined): string {
  return (label ?? '').replace(/\s*∩\s*/g, ` ${JUNCTION_NAME_SEPARATOR} `);
}

export function evidenceKindLabel(kind: string): string {
  return (EVIDENCE_KIND_LABELS as Readonly<Record<string, string>>)[kind] ?? EVIDENCE_KIND_FALLBACK;
}
