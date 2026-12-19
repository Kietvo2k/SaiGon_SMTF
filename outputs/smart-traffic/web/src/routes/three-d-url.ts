export const DEFAULT_3D_BASE = '/hcmc-poc/webgpu-materials-24.html';
export const THREE_D_PARAMS = { v: '32a', app: 'smart', region: 'bac' } as const;

export class ThreeDBaseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ThreeDBaseError';
  }
}

const ABSOLUTE = /^[a-z][a-z\d+.-]*:/i;

// Chỉ nhận đường dẫn tương đối gốc hoặc URL tuyệt đối cùng origin, nằm trong /hcmc-poc/.
export function isSafe3dBase(base: string, origin?: string): boolean {
  const trimmed = base.trim();
  if (!trimmed || /\s/.test(trimmed) || trimmed.startsWith('//')) return false;
  let url: URL;
  try {
    url = new URL(trimmed, origin ?? 'https://smtf.invalid');
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  if (url.username || url.password) return false;
  if (ABSOLUTE.test(trimmed)) {
    if (!origin || url.origin !== origin) return false;
  }
  if (url.search || url.hash) return false;
  return url.pathname.startsWith('/hcmc-poc/');
}

export function resolve3dUrl(configuredBase?: string, origin?: string): string {
  const raw = (configuredBase ?? DEFAULT_3D_BASE).trim();
  if (!isSafe3dBase(raw, origin)) {
    throw new ThreeDBaseError('Địa chỉ 3D phải nằm trong /hcmc-poc/ cùng origin.');
  }
  const parsed = new URL(raw, origin ?? 'https://smtf.invalid');
  const params = new URLSearchParams(parsed.search);
  for (const [key, value] of Object.entries(THREE_D_PARAMS)) params.set(key, value);
  const query = `?${params.toString()}`;
  if (ABSOLUTE.test(raw)) return `${parsed.origin}${parsed.pathname}${query}`;
  return `${parsed.pathname}${query}`;
}
