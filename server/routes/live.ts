// GET /api/live — bản dự phòng khi RTDB từ chối kết nối hoặc client đặt ?lite=1 (M1-QUOTA).
// Trả summary cùng 50 sự kiện cuối; CDN Vercel gánh tải bằng Cache-Control s-maxage=5.
// GET /api/live/reconcile — cron hằng ngày hoặc admin dựng lại live/summary từ count()/sum() (M1-LIVE-FIX).
import { LIVE_PUBLIC_EVENTS } from '../../shared/transport/budget.ts';
import { json } from '../lib/http.ts';
import { getFirebase } from '../lib/firebase.ts';
import { liveFeedCacheControl, readLiveFeed, rebuildLiveSummary } from '../lib/live.ts';
import { authorizeCronOrAdmin } from './cron.ts';

export async function getLive(_request: Request): Promise<Response> {
  const { rtdb } = getFirebase();
  const feed = await readLiveFeed(rtdb);
  const events = feed.events.slice(-LIVE_PUBLIC_EVENTS);
  return json(
    200,
    {
      summary: feed.summary,
      events,
      last_seq: feed.last_seq,
    },
    { 'cache-control': liveFeedCacheControl() },
  );
}

export async function reconcileLive(request: Request): Promise<Response> {
  await authorizeCronOrAdmin(request);
  const { db, rtdb } = getFirebase();
  const now = new Date().toISOString();
  const summary = await rebuildLiveSummary(db, rtdb, now);
  return json(200, { ok: true, summary, reconciled_at: now });
}
