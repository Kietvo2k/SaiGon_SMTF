// Ngân sách tài nguyên một ngày demo 8 giờ (PLAN-2026-12 §3). Một nguồn số duy nhất
// cho Function, transport và test QUOTA-01; không chép lại hằng số ở nơi khác.
export const DEMO_DAY_HOURS = 8;
export const QUOTA_MEASUREMENT_MINUTES = 30;
export const DEMO_DAY_WINDOWS = (DEMO_DAY_HOURS * 60) / QUOTA_MEASUREMENT_MINUTES; // 16 cửa sổ 30 phút
export const DEMO_DAY_SECONDS = DEMO_DAY_HOURS * 60 * 60;
export const DEMO_VIEWERS = 20;
export const DEMO_VIEW_SESSIONS = 50;

// Vòng đệm sự kiện sống trên RTDB và nhịp poll dự phòng GET /api/live.
export const LIVE_EVENTS_LIMIT = 200;
export const LIVE_PUBLIC_EVENTS = 50;
export const LIVE_POLL_MS = 10_000;
export const RTDB_MAX_CONNECTIONS = 100;

export interface QuotaBudget {
  firestoreReadsPerDay: number;
  firestoreWritesPerDay: number;
  functionCallsPerDay: number;
  rtdbConnections: number;
  rtdbDownloadBytesPerDay: number;
  firestoreStorageBytes: number;
  staticBundleBytes: number;
}

export const QUOTA_BUDGET: Readonly<QuotaBudget> = Object.freeze({
  firestoreReadsPerDay: 30_000,
  firestoreWritesPerDay: 8_000,
  functionCallsPerDay: 3_000,
  rtdbConnections: RTDB_MAX_CONNECTIONS,
  rtdbDownloadBytesPerDay: 300 * 1024 * 1024,
  firestoreStorageBytes: 200 * 1024 * 1024,
  staticBundleBytes: 80 * 1024 * 1024,
});

// Tên tương thích ngắn gọn cho test và báo cáo.
export const BUDGET = QUOTA_BUDGET;

export function dailyFromWindow(measured: number): number {
  return measured * DEMO_DAY_WINDOWS;
}

export function dailyFrom30Min(measured: number): number {
  return dailyFromWindow(measured);
}
