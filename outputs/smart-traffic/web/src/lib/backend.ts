// Nối web với Firebase và Vercel Function qua TrafficTransport (M3-WIRE).
// - Một transport dùng chung; phiên Firebase Auth lưu theo từng tab (browserSessionPersistence) để
//   tab công dân và tab cán bộ trong cùng trình duyệt không đè phiên của nhau.
// - Khách (không đăng nhập) là ẩn danh; công dân/cán bộ/admin đăng nhập bằng email + mật khẩu,
//   vai trò lấy từ custom claim `role` của ID token.
// - Không có backend (hoặc chưa cấu hình Firebase) thì web chuyển chế độ "Dữ liệu mẫu" cục bộ.
import { useEffect, useState } from 'react';
import {
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  setPersistence,
  updateProfile,
  type User,
} from 'firebase/auth';
import { createFirebaseTransport, type FirebaseTransport } from '../../../../../shared/transport/firebase.ts';
import type { Snapshot } from '../../../../../shared/transport/types.ts';
import { apiUrl, CONFIG, type DataMode } from './config';
import { toApiError } from './api';

let transport: FirebaseTransport | null = null;
let persistenceReady: Promise<void> = Promise.resolve();

export function getTransport(): FirebaseTransport {
  if (!transport) {
    transport = createFirebaseTransport({
      useEmulator: CONFIG.useEmulator,
      ...(CONFIG.projectId ? { projectId: CONFIG.projectId } : {}),
      emulators: { host: CONFIG.emulatorHost, ...CONFIG.emulatorPorts },
      apiBaseUrl: CONFIG.apiBase,
      appName: 'smtf-web',
      buildId: 'web-2d',
    });
    persistenceReady = setPersistence(transport.authInstance(), browserSessionPersistence).catch(() => undefined);
  }
  return transport;
}

// ---------- Phiên đăng nhập ----------

export interface FbSession {
  uid: string;
  email: string | null;
  displayName: string | null;
  /** Vai trò theo custom claim; chuỗi rỗng khi chưa có claim (vd. cán bộ đăng ký chờ duyệt). */
  role: string;
  anonymous: boolean;
}

async function sessionOf(user: User, forceRefresh: boolean): Promise<FbSession> {
  const result = await user.getIdTokenResult(forceRefresh);
  const claim = result.claims.role;
  return {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    role: typeof claim === 'string' ? claim : '',
    anonymous: user.isAnonymous,
  };
}

/** Phiên hiện có của tab này (đợi Firebase khôi phục từ sessionStorage); null nếu chưa đăng nhập. */
export async function currentSession(forceRefresh = false): Promise<FbSession | null> {
  const t = getTransport();
  await persistenceReady;
  const auth = t.authInstance();
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user || user.isAnonymous) return null;
  return sessionOf(user, forceRefresh);
}

export async function signInWithEmail(email: string, password: string): Promise<FbSession> {
  const t = getTransport();
  await persistenceReady;
  try {
    await t.signInWithEmail(email.trim(), password);
  } catch (error) {
    throw toApiError(error);
  }
  const user = t.authInstance().currentUser;
  if (!user) throw toApiError({ status: 401, code: 'UNAUTHENTICATED', message: 'Đăng nhập không thành công.' });
  return sessionOf(user, true);
}

export async function signOutSession(): Promise<void> {
  const t = getTransport();
  try {
    await t.signOutUser();
  } catch {
    /* đã đăng xuất */
  }
}

/** Tạo tài khoản Firebase Auth mới (không có claim) rồi đăng nhập; dùng cho đăng ký cán bộ. */
export async function createAccount(email: string, password: string, displayName: string): Promise<FbSession> {
  const t = getTransport();
  await persistenceReady;
  try {
    const credential = await createUserWithEmailAndPassword(t.authInstance(), email.trim(), password);
    if (displayName) await updateProfile(credential.user, { displayName });
    return await sessionOf(credential.user, true);
  } catch (error) {
    const code = String((error as { code?: unknown })?.code ?? '');
    if (code === 'auth/email-already-in-use') {
      throw toApiError({ status: 409, code: 'EMAIL_IN_USE', message: 'Email này đã có tài khoản.' });
    }
    if (code === 'auth/weak-password') {
      throw toApiError({ status: 422, code: 'PASSWORD_WEAK', message: 'Mật khẩu tối thiểu 8 ký tự.' });
    }
    throw toApiError(error);
  }
}

/** Người xem công khai: đăng nhập ẩn danh nếu tab chưa có phiên nào (để đọc live/* và /api/live). */
export async function ensureViewer(): Promise<void> {
  const t = getTransport();
  await persistenceReady;
  const auth = t.authInstance();
  await auth.authStateReady();
  if (!auth.currentUser) {
    try {
      await t.signInAnonymous();
    } catch {
      /* ẩn danh có thể bị tắt: transport tự rơi về GET /api/live */
    }
  }
}

// ---------- Gọi Function (có kèm Bearer ID token) ----------

export async function callApi<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const t = getTransport();
  await persistenceReady;
  try {
    return await t.request<T>({ method, path: apiUrl(path), ...(body !== undefined ? { body } : {}) });
  } catch (error) {
    throw toApiError(error);
  }
}

// ---------- Sự kiện trực tiếp ----------

/**
 * Nghe sự kiện RTDB live/events qua transport.subscribe().
 * Gọi snapshot() trước để transport nhớ seq cuối (Firestore events/counter) làm mốc: nếu không, sự kiện đầu tiên
 * sau khi dữ liệu mẫu được seed (seq lớn hơn mốc 0 của RTDB còn trống) bị coi là có khoảng hở và chờ 2 giây resync.
 */
export function subscribeLive(listener: (event: string) => void): () => void {
  const t = getTransport();
  let stopped = false;
  let stop: (() => void) | null = null;
  void (async () => {
    await persistenceReady;
    try {
      await t.snapshot();
    } catch {
      /* không lấy được mốc seq: subscribe vẫn chạy, chỉ có thể trễ ở sự kiện đầu */
    }
    if (stopped) return;
    stop = t.subscribe(message => listener(message.event));
  })();
  return () => {
    stopped = true;
    stop?.();
  };
}

// ---------- Chế độ dữ liệu ----------

let probe: Promise<DataMode> | null = null;

/** Thử máy chủ một lần: GET /api/live (đọc RTDB qua Function). Lỗi mạng hoặc 5xx thì dùng dữ liệu mẫu. */
export function resolveDataMode(): Promise<DataMode> {
  if (!CONFIG.firebaseConfigured) return Promise.resolve('sample');
  if (!probe) {
    probe = (async (): Promise<DataMode> => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      try {
        const res = await fetch(apiUrl('/live'), { signal: controller.signal, cache: 'no-store' });
        return res.ok ? 'firebase' : 'sample';
      } catch {
        return 'sample';
      } finally {
        clearTimeout(timer);
      }
    })();
  }
  return probe;
}

export function resetDataModeProbe(): void {
  probe = null;
}

export type ModeState = DataMode | 'checking';

export function useDataMode(): ModeState {
  const [mode, setMode] = useState<ModeState>(CONFIG.firebaseConfigured ? 'checking' : 'sample');
  useEffect(() => {
    if (!CONFIG.firebaseConfigured) return undefined;
    let alive = true;
    resolveDataMode().then(value => {
      if (alive) setMode(value);
    });
    return () => {
      alive = false;
    };
  }, []);
  return mode;
}

// ---------- Trạng thái trực tiếp công khai (snapshot + subscribe) ----------

export interface LiveView {
  snapshot: Snapshot | null;
  failed: boolean;
  updatedAt: number | null;
}

/** snapshot() một lần rồi subscribe() (RTDB live/*): sự kiện mới thì lấy lại snapshot, không polling Firestore. */
export function useLiveSnapshot(enabled: boolean): LiveView {
  const [view, setView] = useState<LiveView>({ snapshot: null, failed: false, updatedAt: null });
  useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const t = getTransport();
    const load = () => {
      t.snapshot()
        .then(snapshot => {
          if (alive) setView({ snapshot, failed: false, updatedAt: Date.now() });
        })
        .catch(() => {
          if (alive) setView(current => ({ ...current, failed: true }));
        });
    };
    let stop: (() => void) | null = null;
    ensureViewer().then(() => {
      if (!alive) return;
      load();
      stop = t.subscribe(() => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(load, 300);
      });
    });
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
      stop?.();
    };
  }, [enabled]);
  return view;
}
