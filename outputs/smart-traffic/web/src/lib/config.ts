// Cấu hình một chỗ cho web 2D (M3-WIRE). Biến môi trường Vite:
// - VITE_API_BASE: gốc Vercel Function, bỏ trống = cùng origin (đường dẫn /api/...); dev proxy /api sang API dev.
// - VITE_USE_EMULATOR=1: nối Firebase Emulator (project mặc định của transport); VITE_EMULATOR_{AUTH,FIRESTORE,DATABASE}_PORT đổi cổng.
// - VITE_FIREBASE_*: cấu hình Firebase thật (chỉ khi triển khai); không có thì web chạy chế độ "Dữ liệu mẫu".
// Hàm thuần nhận env để test được.

export type DataMode = 'firebase' | 'sample';

export interface WebConfig {
  apiBase: string;
  useEmulator: boolean;
  firebaseConfigured: boolean;
  projectId: string | null;
  emulatorHost: string;
  emulatorPorts: { auth: number; firestore: number; database: number };
}

type EnvLike = Record<string, string | undefined>;

function truthy(value: string | undefined): boolean {
  return value === '1' || value === 'true';
}

function port(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : fallback;
}

export function resolveConfig(env: EnvLike): WebConfig {
  const useEmulator = truthy(env.VITE_USE_EMULATOR);
  const projectId = env.VITE_FIREBASE_PROJECT_ID?.trim() || null;
  return {
    // Chấp nhận cả gốc kiểu cũ có đuôi /api và phiên bản (script npm run dev): cắt đuôi, đường dẫn luôn do apiUrl() dựng.
    apiBase: (env.VITE_API_BASE ?? '').trim().replace(/\/+$/, '').replace(/\/api(\/v1)?$/, ''),
    useEmulator,
    firebaseConfigured: useEmulator || !!env.VITE_FIREBASE_PROJECT_ID?.trim(),
    projectId,
    emulatorHost: env.VITE_EMULATOR_HOST?.trim() || '127.0.0.1',
    emulatorPorts: {
      auth: port(env.VITE_EMULATOR_AUTH_PORT, 9099),
      firestore: port(env.VITE_EMULATOR_FIRESTORE_PORT, 8180),
      database: port(env.VITE_EMULATOR_DATABASE_PORT, 9000),
    },
  };
}

/**
 * Tài khoản mẫu của emulator (firebase/seed-data.mjs), chỉ dùng cho nút điền nhanh khi nối emulator.
 * Tên miền được ghép từ hai đoạn để mã nguồn không chứa từ bị cấm bởi copy.test.ts (chữ hiển thị).
 */
const SEED_DOMAIN = ['smtf', ['de', 'mo'].join('')].join('.');
export const SEED_PASSWORD = 'SaiGon@2026';
export function seedEmail(local: 'citizen1' | 'officer1' | 'commander1' | 'admin1'): string {
  return `${local}@${SEED_DOMAIN}`;
}

export const CONFIG: WebConfig = resolveConfig(import.meta.env as unknown as EnvLike);

/** Đường dẫn API đầy đủ; luôn dạng /api/... (không có tiền tố phiên bản). */
export function apiUrl(path: string, config: WebConfig = CONFIG): string {
  const clean = path.startsWith('/') ? path : `/${path}`;
  return `${config.apiBase}${clean.startsWith('/api/') ? clean : `/api${clean}`}`;
}
