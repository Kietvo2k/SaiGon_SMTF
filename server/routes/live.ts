// GET /api/live — bản dự phòng khi RTDB từ chối kết nối hoặc client đặt ?lite=1 (M1-QUOTA).
// Trả summary cùng 50 sự kiện cuối; CDN Vercel gánh tải bằng Cache-Control s-maxage=5.
import { LIVE_PUBLIC_EVENTS } from '../../shared/transport/budget.ts';
import { json } from '../lib/http.ts';
import { getFirebase } from '../lib/firebase.ts';
import { liveFeedCacheControl, readLiveFeed } from '../lib/live.ts';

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
