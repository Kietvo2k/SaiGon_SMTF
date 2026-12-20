// Nối RTDB `live/segments` vào kho dùng chung và hook cho bản đồ (M3-MAP-LIVE).
// Dùng lại instance database của transport sẵn có; chỉ một onValue cho cả app, huỷ khi không còn trang nào xem.
// Quy tắc RTDB cho phép mọi người đọc live/segments nên không cần đăng nhập.

import { useCallback, useSyncExternalStore } from 'react';
import { onValue, ref } from 'firebase/database';
import { getTransport } from '../lib/backend';
import {
  createLiveHeatStore,
  emptyLiveHeat,
  LIVE_SEGMENTS_PATH,
  type LiveHeat,
  type LiveHeatListen,
  type LiveHeatStore
} from './live-heat';

export const listenRtdbSegments: LiveHeatListen = (onData, onError) => {
  const db = getTransport().databaseInstance();
  return onValue(ref(db, LIVE_SEGMENTS_PATH), snap => onData(snap.val()), onError);
};

let store: LiveHeatStore | null = null;
const NOOP_UNSUBSCRIBE = () => undefined;
const DISABLED: LiveHeat = emptyLiveHeat('empty');

function sharedStore(): LiveHeatStore {
  if (!store) store = createLiveHeatStore({ listen: listenRtdbSegments });
  return store;
}

/** Đọc số liệu nhiệt trực tiếp; `enabled=false` (chế độ mẫu cục bộ) thì không gắn listener nào. */
export function useLiveHeat(enabled: boolean): LiveHeat {
  // subscribe phải ổn định giữa các lần render, nếu không listener RTDB bị huỷ và gắn lại mỗi lần.
  const subscribe = useCallback(
    (listener: () => void) => (enabled ? sharedStore().subscribe(listener) : NOOP_UNSUBSCRIBE),
    [enabled]
  );
  const getSnapshot = useCallback(() => (enabled ? sharedStore().getSnapshot() : DISABLED), [enabled]);
  return useSyncExternalStore(subscribe, getSnapshot, () => DISABLED);
}
