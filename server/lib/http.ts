// Tiện ích HTTP dùng chung cho Vercel Function (M1-FUNCTIONS).
// Lỗi thống nhất dạng { error: { code, message, detail? } } theo CONTRACT-PUBLIC-DEMO §2.

export class HttpError extends Error {
  status: number;
  code: string;
  detail?: unknown;

  constructor(status: number, code: string, message: string, detail?: unknown) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

export function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  });
}

export function errorResponse(error: unknown): Response {
  if (error instanceof HttpError) {
    const payload: Record<string, unknown> = { code: error.code, message: error.message };
    if (error.detail !== undefined) payload.detail = error.detail;
    return json(error.status, { error: payload });
  }
  return json(500, { error: { code: 'INTERNAL', message: 'Lỗi máy chủ' } });
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  let text = '';
  try {
    text = await request.text();
  } catch {
    throw new HttpError(422, 'VALIDATION', 'Không đọc được dữ liệu gửi lên');
  }
  if (!text.trim()) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new HttpError(422, 'VALIDATION', 'Dữ liệu JSON không hợp lệ');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError(422, 'VALIDATION', 'Dữ liệu gửi lên phải là một đối tượng JSON');
  }
  return parsed as Record<string, unknown>;
}

export interface StringOptions {
  max?: number;
  pattern?: RegExp;
}

export function requireString(value: unknown, field: string, options: StringOptions = {}): string {
  const max = options.max ?? 200;
  if (typeof value !== 'string') throw new HttpError(422, 'VALIDATION', `Thiếu hoặc sai trường ${field}`);
  const trimmed = value.trim();
  if (!trimmed) throw new HttpError(422, 'VALIDATION', `Thiếu hoặc sai trường ${field}`);
  if (trimmed.length > max) throw new HttpError(422, 'VALIDATION', `Trường ${field} dài quá ${max} ký tự`);
  if (options.pattern && !options.pattern.test(trimmed)) {
    throw new HttpError(422, 'VALIDATION', `Trường ${field} không hợp lệ`);
  }
  return trimmed;
}

export function optionalString(value: unknown, field: string, options: StringOptions = {}): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  return requireString(value, field, options);
}

function stripUndefinedArray(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripUndefinedArray);
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      if (item !== undefined) out[key] = stripUndefinedArray(item);
    }
    return out;
  }
  return value;
}

// Firestore từ chối giá trị undefined; loại bỏ đệ quy trước khi ghi.
export function stripUndefined<T>(value: T): T {
  return stripUndefinedArray(value) as T;
}
