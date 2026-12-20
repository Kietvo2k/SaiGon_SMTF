// Vercel Function duy nhất cho mọi thao tác cần quyền (M1-FUNCTIONS).
// Chuẩn web Fetch API: export default { fetch(request) }; rewrite /api/(.*) → /api.
import { route } from '../server/router.ts';
import { errorResponse, HttpError } from '../server/lib/http.ts';

function allowedOrigins(): string[] {
  const raw = process.env.SMTF_ALLOWED_ORIGINS || '';
  return raw.split(',').map(item => item.trim()).filter(Boolean);
}

function originAllowed(origin: string): boolean {
  if (allowedOrigins().includes(origin)) return true;
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
}

function withCors(request: Request, response: Response): Response {
  const origin = request.headers.get('origin');
  const headers = new Headers(response.headers);
  headers.append('vary', 'Origin');
  if (origin && originAllowed(origin)) {
    headers.set('access-control-allow-origin', origin);
    headers.set('access-control-allow-methods', 'GET, POST, DELETE, OPTIONS');
    headers.set('access-control-allow-headers', 'Authorization, Content-Type, Idempotency-Key');
    headers.set('access-control-max-age', '600');
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method.toUpperCase() === 'OPTIONS') {
      return withCors(request, new Response(null, { status: 204 }));
    }
    let response: Response;
    try {
      response = await route(request);
    } catch (error) {
      if (!(error instanceof HttpError)) console.error('Lỗi Function:', error);
      response = errorResponse(error);
    }
    return withCors(request, response);
  },
};
