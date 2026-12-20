// Định tuyến một Function duy nhất theo pathname (M1-FUNCTIONS).
// Nhận cả /api/... lẫn /api/v1/... để tương thích web và TrafficTransport.
import { HttpError, json } from './lib/http.ts';
import { transitionViolation } from './routes/violations.ts';
import { createPayment } from './routes/payments.ts';
import { resolveComplaint } from './routes/complaints.ts';
import { approveOfficer, registerOfficer, rejectOfficer } from './routes/officers.ts';
import { bindPlate, registerCitizen, unbindPlate } from './routes/citizens.ts';
import { createCommand, getCommand } from './routes/commands.ts';
import { cleanupSessions } from './routes/cron.ts';
import { postStationEvents } from './routes/station.ts';
import { getLive, reconcileLive } from './routes/live.ts';
import { publicLookup } from './routes/public.ts';

function routePath(pathname: string): string {
  let path = pathname.replace(/\/+$/, '');
  if (!path) path = '/';
  if (path === '/api' || path === '/api/v1') return '/';
  if (path.startsWith('/api/v1/')) return path.slice('/api/v1'.length);
  if (path.startsWith('/api/')) return path.slice('/api'.length);
  return path;
}

function param(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new HttpError(422, 'VALIDATION', 'Đường dẫn không hợp lệ');
  }
}

function methodNotAllowed(): Response {
  return json(405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'Phương thức không được hỗ trợ cho tuyến này' } });
}

export async function route(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const path = routePath(url.pathname);
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') return new Response(null, { status: 204 });

  if (path === '/health') {
    if (method !== 'GET') return methodNotAllowed();
    return json(200, { ok: true, service: 'smtf-functions' });
  }

  if (path === '/public/lookup') return method === 'GET' ? publicLookup(request) : methodNotAllowed();

  if (path === '/live/reconcile') return method === 'GET' ? reconcileLive(request) : methodNotAllowed();
  if (path === '/live') return method === 'GET' ? getLive(request) : methodNotAllowed();

  let match = /^\/violations\/([^/]+)\/transition$/.exec(path);
  if (match) return method === 'POST' ? transitionViolation(request, param(match[1])) : methodNotAllowed();

  if (path === '/payments') return method === 'POST' ? createPayment(request) : methodNotAllowed();

  match = /^\/complaints\/([^/]+)\/resolve$/.exec(path);
  if (match) return method === 'POST' ? resolveComplaint(request, param(match[1])) : methodNotAllowed();

  if (path === '/officers/register') return method === 'POST' ? registerOfficer(request) : methodNotAllowed();

  match = /^\/officers\/([^/]+)\/approve$/.exec(path);
  if (match) return method === 'POST' ? approveOfficer(request, param(match[1])) : methodNotAllowed();

  match = /^\/officers\/([^/]+)\/reject$/.exec(path);
  if (match) return method === 'POST' ? rejectOfficer(request, param(match[1])) : methodNotAllowed();

  if (path === '/citizens/register') return method === 'POST' ? registerCitizen(request) : methodNotAllowed();

  if (path === '/citizens/plates') return method === 'POST' ? bindPlate(request) : methodNotAllowed();

  match = /^\/citizens\/plates\/([^/]+)$/.exec(path);
  if (match) return method === 'DELETE' ? unbindPlate(request, param(match[1])) : methodNotAllowed();

  if (path === '/station/events') return method === 'POST' ? postStationEvents(request) : methodNotAllowed();

  if (path === '/commands') return method === 'POST' ? createCommand(request) : methodNotAllowed();

  match = /^\/commands\/([^/]+)$/.exec(path);
  if (match) return method === 'GET' ? getCommand(request, param(match[1])) : methodNotAllowed();

  if (path === '/cron/cleanup') return method === 'GET' ? cleanupSessions(request) : methodNotAllowed();

  return json(404, { error: { code: 'NOT_FOUND', message: 'Không có tuyến API' } });
}
