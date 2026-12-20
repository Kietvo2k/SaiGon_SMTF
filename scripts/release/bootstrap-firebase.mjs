#!/usr/bin/env node
// Nạp catalog và tạo admin đầu tiên cho project Firebase thật (M5-DEPLOY, chủ repo tự chạy).
// KHÔNG chạy trong CI và không tự đụng emulator: script từ chối project demo-* hoặc biến emulator.
// Xác thực bằng service account JSON nằm trong một biến môi trường (không có tệp khoá trong repo):
//   FIREBASE_SERVICE_ACCOUNT_JSON='{"type":"service_account",...}'
//
// Chạy thử không ghi gì: node scripts/release/bootstrap-firebase.mjs --project <id> \
//   --admin-email <email> --admin-password <mật-khẩu≥12> --dry-run
// Ghi thật: bỏ --dry-run, thêm --with-demo-data nếu muốn nạp dữ liệu mẫu công khai.
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deleteApp, initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { buildSeedData, loadCatalog } from '../../firebase/seed.mjs';
import { DEMO_USERS, SEED_PASSWORD } from '../../firebase/seed-data.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const REFERENCE_COLLECTIONS = ['junctions', 'cameras', 'meta'];
const DEMO_COLLECTIONS = ['profiles', 'officers', 'violations', 'payments', 'complaints', 'events'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function parseArgs(argv) {
  const args = { withDemoData: false, dryRun: false, help: false };
  const take = (index, name) => {
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`Thiếu giá trị cho ${name}`);
    return value;
  };
  for (let i = 0; i < argv.length; i++) {
    const item = argv[i];
    if (item === '--with-demo-data') args.withDemoData = true;
    else if (item === '--dry-run') args.dryRun = true;
    else if (item === '--help' || item === '-h') args.help = true;
    else if (item === '--project') args.project = take(i++, '--project');
    else if (item === '--admin-email') args.adminEmail = take(i++, '--admin-email');
    else if (item === '--admin-password') args.adminPassword = take(i++, '--admin-password');
    else if (item === '--admin-name') args.adminName = take(i++, '--admin-name');
    else throw new Error(`Tham số không hỗ trợ: ${item}`);
  }
  return args;
}

function serviceAccountFromEnv(env = process.env) {
  const raw = (env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) {
    throw new Error('Thiếu FIREBASE_SERVICE_ACCOUNT_JSON (service account JSON trong một biến môi trường).');
  }
  let account;
  try {
    account = JSON.parse(raw);
  } catch {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON không phải JSON hợp lệ (phải là một dòng JSON).');
  }
  if (account?.type !== 'service_account' || !account.project_id || !account.private_key || !account.client_email) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON thiếu trường service_account (type, project_id, private_key, client_email).');
  }
  return account;
}

function assertTarget(args, account, env = process.env) {
  const emulator = env.FIRESTORE_EMULATOR_HOST || env.FIREBASE_AUTH_EMULATOR_HOST || env.FIREBASE_DATABASE_EMULATOR_HOST;
  if (emulator) throw new Error('Từ chối bootstrap khi có biến emulator; emulator dùng firebase/seed.mjs.');
  const project = args.project || env.FIREBASE_PROJECT_ID;
  if (!project || !/^[a-z0-9][a-z0-9-]{2,62}$/.test(project)) throw new Error('Thiếu hoặc sai --project (project ID Firebase).');
  if (project.startsWith('demo-')) throw new Error('Từ chối project demo-*; đây là script cho project thật, emulator dùng firebase/seed.mjs.');
  if (account.project_id !== project) {
    throw new Error(`Service account thuộc project ${account.project_id}, khác --project ${project}.`);
  }
  const adminEmail = args.adminEmail || env.SMTF_ADMIN_EMAIL;
  if (!adminEmail || !EMAIL.test(adminEmail)) throw new Error('Thiếu hoặc sai --admin-email (hoặc SMTF_ADMIN_EMAIL).');
  const adminPassword = args.adminPassword || env.SMTF_ADMIN_PASSWORD;
  if (!adminPassword || adminPassword.length < 12) throw new Error('--admin-password (hoặc SMTF_ADMIN_PASSWORD) phải dài ít nhất 12 ký tự.');
  return { project, adminEmail, adminPassword, adminName: args.adminName || 'Quản trị viên' };
}

async function writeCollection(db, name, wanted) {
  const entries = [...wanted.entries()];
  for (let index = 0; index < entries.length; index += 400) {
    const batch = db.batch();
    for (const [id, data] of entries.slice(index, index + 400)) batch.set(db.collection(name).doc(id), data);
    await batch.commit();
  }
  return entries.length;
}

async function runBootstrap(args, { env = process.env, log = console.log } = {}) {
  if (args.help) {
    log('Cách dùng: node scripts/release/bootstrap-firebase.mjs --project <id> --admin-email <email> --admin-password <≥12 ký tự> [--admin-name <tên>] [--with-demo-data] [--dry-run]');
    return { ok: true, help: true };
  }
  const account = serviceAccountFromEnv(env);
  const target = assertTarget(args, account, env);
  const catalog = loadCatalog(env.SMTF_CATALOG_DIR || join(ROOT, 'shared', 'catalog'));
  const seed = buildSeedData(catalog);
  const plan = [...REFERENCE_COLLECTIONS, ...(args.withDemoData ? DEMO_COLLECTIONS : [])];
  const summary = {
    ok: true,
    dryRun: args.dryRun,
    project: target.project,
    catalogVersion: seed.version,
    adminEmail: target.adminEmail,
    withDemoData: args.withDemoData,
    collections: Object.fromEntries(plan.map(name => [name, seed.collections[name].size])),
    demoUsers: args.withDemoData ? DEMO_USERS.length : 0,
  };
  if (args.dryRun) {
    log(JSON.stringify({ ...summary, message: 'dry-run: chưa ghi gì lên Firebase' }));
    return summary;
  }

  const app = initializeApp({
    credential: cert(account),
    projectId: target.project,
    databaseURL: env.FIREBASE_DATABASE_URL || `https://${target.project}-default-rtdb.firebaseio.com`,
  }, `smtf-bootstrap-${process.pid}`);
  try {
    const db = getFirestore(app);
    const auth = getAuth(app);

    for (const name of plan) summary.collections[name] = await writeCollection(db, name, seed.collections[name]);

    if (args.withDemoData) {
      for (const user of DEMO_USERS) {
        const profile = {
          email: user.email,
          password: SEED_PASSWORD,
          displayName: user.displayName,
          disabled: false,
          emailVerified: true,
        };
        try {
          await auth.updateUser(user.uid, profile);
        } catch (error) {
          if (error?.code !== 'auth/user-not-found') throw error;
          await auth.createUser({ uid: user.uid, ...profile });
        }
        await auth.setCustomUserClaims(user.uid, { ...user.claims });
      }
    }

    let adminUid;
    try {
      adminUid = (await auth.getUserByEmail(target.adminEmail)).uid;
      await auth.updateUser(adminUid, {
        password: target.adminPassword,
        displayName: target.adminName,
        disabled: false,
        emailVerified: true,
      });
    } catch (error) {
      if (error?.code !== 'auth/user-not-found') throw error;
      adminUid = (await auth.createUser({
        email: target.adminEmail,
        password: target.adminPassword,
        displayName: target.adminName,
        emailVerified: true,
      })).uid;
    }
    const existing = await auth.getUser(adminUid);
    await auth.setCustomUserClaims(adminUid, { ...(existing.customClaims || {}), role: 'admin' });

    const officerRef = db.collection('officers').doc(adminUid);
    const officerSnap = await officerRef.get();
    const now = new Date().toISOString();
    await officerRef.set({
      uid: adminUid,
      fullName: target.adminName,
      identityNumber: 'CB-ADMIN-01',
      role: 'admin',
      status: 'approved',
      stationId: 'STATION-3D-01',
      createdAt: officerSnap.exists && typeof officerSnap.get('createdAt') === 'string' ? officerSnap.get('createdAt') : now,
      updatedAt: now,
    });

    log(JSON.stringify({ ...summary, adminUid }));
    return summary;
  } finally {
    await deleteApp(app);
  }
}

async function main() {
  try {
    await runBootstrap(parseArgs(process.argv.slice(2)));
  } catch (error) {
    console.error(`bootstrap-firebase: ${error.message}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}

export { parseArgs, serviceAccountFromEnv, assertTarget, runBootstrap };
