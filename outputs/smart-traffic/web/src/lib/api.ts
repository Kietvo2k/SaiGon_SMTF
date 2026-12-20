// Lỗi API và phiên đăng nhập phía web (M3-WIRE). Gọi máy chủ đi qua TrafficTransport (lib/backend.ts),
// không còn đường dẫn hay WebSocket của API FastAPI cũ.

export type Scope = 'officer' | 'citizen';
const TOKEN_KEY: Record<Scope, string> = { officer: 'smart_token_officer', citizen: 'smart_token_citizen' };

/** Dấu phiên cục bộ theo từng web (sessionStorage, mỗi tab một phiên): chỉ là cờ, không phải ID token. */
export function loadToken(scope: Scope): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY[scope]);
  } catch {
    return null;   // trình duyệt chặn bộ nhớ: phiên chỉ còn trong state
  }
}

export function saveToken(scope: Scope, token: string | null): void {
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY[scope], token);
    else sessionStorage.removeItem(TOKEN_KEY[scope]);
  } catch {
    /* bỏ qua: phiên vẫn nằm trong state của ứng dụng */
  }
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly detail?: unknown;

  constructor(status: number, code: string, message: string, detail?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  return 'Có lỗi xảy ra, vui lòng thử lại';
}

/** Đổi lỗi của transport/Firebase sang ApiError của web (giữ status, mã và chi tiết). */
export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  const e = error as { status?: unknown; code?: unknown; message?: unknown; detail?: unknown } | null;
  const status = typeof e?.status === 'number' ? e.status : 0;
  const code = typeof e?.code === 'string' ? e.code : 'ERROR';
  const message = typeof e?.message === 'string' && e.message ? e.message : 'Có lỗi xảy ra, vui lòng thử lại';
  return new ApiError(status, code, message, e?.detail);
}
