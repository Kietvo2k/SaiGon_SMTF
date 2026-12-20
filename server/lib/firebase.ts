// Khởi tạo Firebase Admin SDK dùng chung cho mọi route Function (M1-FUNCTIONS).
// Chỉ kết nối emulator khi có biến *_EMULATOR_HOST; từ chối trộn emulator với project thật.
import { initializeApp, getApps } from 'firebase-admin/app';
import type { App } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import type { Firestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import type { Auth } from 'firebase-admin/auth';
import { getDatabase } from 'firebase-admin/database';
import type { Database } from 'firebase-admin/database';

const APP_NAME = 'smtf-functions';

export interface FirebaseContext {
  app: App;
  projectId: string;
  db: Firestore;
  auth: Auth;
  rtdb: Database;
}

export function resolveProjectId(env: Record<string, string | undefined> = process.env): string {
  const projectId = env.FIREBASE_PROJECT_ID || env.GCLOUD_PROJECT || env.FIREBASE_PROJECT || env.GOOGLE_CLOUD_PROJECT || 'demo-smtf';
  const emulatorHost = env.FIRESTORE_EMULATOR_HOST || env.FIREBASE_AUTH_EMULATOR_HOST || env.FIREBASE_DATABASE_EMULATOR_HOST;
  if (emulatorHost && !projectId.startsWith('demo-')) {
    throw new Error(`Từ chối trộn emulator với project không phải demo-*: ${projectId}`);
  }
  return projectId;
}

export function getFirebase(): FirebaseContext {
  const existing = getApps().find(app => app.name === APP_NAME);
  const projectId = resolveProjectId();
  const app = existing ?? initializeApp({
    projectId,
    databaseURL: process.env.FIREBASE_DATABASE_URL || `https://${projectId}-default-rtdb.firebaseio.com`,
  }, APP_NAME);
  return {
    app,
    projectId,
    db: getFirestore(app),
    auth: getAuth(app),
    rtdb: getDatabase(app),
  };
}
