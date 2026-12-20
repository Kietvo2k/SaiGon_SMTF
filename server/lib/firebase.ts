// Khởi tạo Firebase Admin SDK dùng chung cho mọi route Function (M1-FUNCTIONS, M1-HARDEN).
// - Emulator (có FIRESTORE_EMULATOR_HOST): không cần service account; từ chối trộn với project thật.
// - Production: đọc FIREBASE_SERVICE_ACCOUNT_JSON (JSON trong một biến môi trường), dùng cert().
//   Thiếu/sai cấu hình trả HttpError 503 rõ ràng, không để lỗi chưa bắt.
import { cert, initializeApp, getApps } from 'firebase-admin/app';
import type { App, ServiceAccount } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import type { Firestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import type { Auth } from 'firebase-admin/auth';
import { getDatabase } from 'firebase-admin/database';
import type { Database } from 'firebase-admin/database';
import { HttpError } from './http.ts';

const APP_NAME = 'smtf-functions';

export interface FirebaseContext {
  app: App;
  projectId: string;
  db: Firestore;
  auth: Auth;
  rtdb: Database;
}

export interface FirebaseAdminInitOptions {
  projectId: string;
  databaseURL: string;
  credential?: ReturnType<typeof cert>;
}

export function resolveProjectId(
  env: Record<string, string | undefined> = process.env,
  fallbackProjectId?: string,
): string {
  const projectId = env.FIREBASE_PROJECT_ID || env.GCLOUD_PROJECT || env.FIREBASE_PROJECT
    || env.GOOGLE_CLOUD_PROJECT || fallbackProjectId || 'demo-smtf';
  const emulatorHost = env.FIRESTORE_EMULATOR_HOST || env.FIREBASE_AUTH_EMULATOR_HOST || env.FIREBASE_DATABASE_EMULATOR_HOST;
  if (emulatorHost && !projectId.startsWith('demo-')) {
    throw new Error(`Từ chối trộn emulator với project không phải demo-*: ${projectId}`);
  }
  return projectId;
}

export function serviceAccountFromEnv(
  env: Record<string, string | undefined> = process.env,
): Record<string, unknown> | null {
  // Tên chuẩn là FIREBASE_SERVICE_ACCOUNT_JSON (khớp .env.example và runbook); nhận thêm tên cũ.
  const raw = env.FIREBASE_SERVICE_ACCOUNT_JSON ?? env.FIREBASE_SERVICE_ACCOUNT;
  if (typeof raw !== 'string' || !raw.trim()) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new HttpError(503, 'SERVICE_UNAVAILABLE', 'FIREBASE_SERVICE_ACCOUNT_JSON không phải JSON hợp lệ');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError(503, 'SERVICE_UNAVAILABLE', 'FIREBASE_SERVICE_ACCOUNT_JSON phải là một đối tượng JSON');
  }
  const account = parsed as Record<string, unknown>;
  if (typeof account.client_email !== 'string' || !account.client_email
      || typeof account.private_key !== 'string' || !account.private_key) {
    throw new HttpError(
      503,
      'SERVICE_UNAVAILABLE',
      'FIREBASE_SERVICE_ACCOUNT_JSON thiếu client_email hoặc private_key',
    );
  }
  return account;
}

export function buildFirebaseAppOptions(
  env: Record<string, string | undefined> = process.env,
): FirebaseAdminInitOptions {
  const emulator = Boolean(env.FIRESTORE_EMULATOR_HOST);
  if (emulator) {
    const projectId = resolveProjectId(env);
    return {
      projectId,
      databaseURL: env.FIREBASE_DATABASE_URL || `https://${projectId}-default-rtdb.firebaseio.com`,
    };
  }
  const account = serviceAccountFromEnv(env);
  if (!account) {
    throw new HttpError(
      503,
      'SERVICE_UNAVAILABLE',
      'Thiếu cấu hình FIREBASE_SERVICE_ACCOUNT_JSON (JSON service account) cho môi trường production',
    );
  }
  const fallbackProject = typeof account.project_id === 'string' ? account.project_id : undefined;
  const projectId = resolveProjectId(env, fallbackProject);
  return {
    projectId,
    databaseURL: env.FIREBASE_DATABASE_URL || `https://${projectId}-default-rtdb.firebaseio.com`,
    credential: cert(account as ServiceAccount),
  };
}

export function getFirebase(): FirebaseContext {
  const existing = getApps().find(app => app.name === APP_NAME);
  const options = buildFirebaseAppOptions();
  const app = existing ?? initializeApp(
    {
      projectId: options.projectId,
      databaseURL: options.databaseURL,
      ...(options.credential ? { credential: options.credential } : {}),
    },
    APP_NAME,
  );
  return {
    app,
    projectId: options.projectId,
    db: getFirestore(app),
    auth: getAuth(app),
    rtdb: getDatabase(app),
  };
}
