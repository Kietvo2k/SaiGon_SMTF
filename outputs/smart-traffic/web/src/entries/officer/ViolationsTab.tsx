// Tệp tương thích: giao diện vi phạm đã chuyển vào routes/officer/ViolationsPanel.
// Giữ import catalog sinh để test chống lệch (shared/test/drift.test.mjs) vẫn đối chiếu được.
import { VIOLATION_CODES } from '../../../../../../shared/gen/catalog';

export { TransitionActions, ViolationsPanel } from '../../routes/officer/ViolationsPanel';
export const OFFICER_VIOLATION_CODES = VIOLATION_CODES;
