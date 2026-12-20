#!/usr/bin/env node
// Seed Firebase Emulator từ shared/catalog và dữ liệu mẫu (M1-FIREBASE).
// Chỉ chạy trên emulator: bắt buộc FIRESTORE_EMULATOR_HOST + FIREBASE_AUTH_EMULATOR_HOST
// trỏ localhost và project ID dạng demo-*; từ chối mọi trường hợp khác để không đụng project thật.
// Ghi đè theo catalog version: mỗi tài liệu quản lý được ghi đè toàn bộ (set, không merge,
// không "insert or ignore"); tài liệu thừa đã có trong collection quản lý bị xoá.
// Kết quả tất định: chạy nhiều lần cho cùng dữ liệu.
import { readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import {
  SEED_PASSWORD,
  DEMO_USERS,
  DEMO_PROFILES,
  DEMO_OFFICERS,
  DEMO_VIOLATIONS,
  DEMO_PAYMENTS,
  DEMO_COMPLAINTS,
  DEMO_EVENTS,
} from './seed-data.mjs';
import { normalizeViolationAmounts } from '../server/lib/amounts.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_CATALOG_DIR = join(ROOT, 'shared', 'catalog');
const MANAGED_COLLECTIONS = [
  'junctions',
  'cameras',
  'meta',
  'profiles',
  'officers',
  'violations',
  'payments',
  'complaints',
  'events',
];

export function isLocalEmulatorHost(host) {
  if (typeof host !== 'string' || !host.trim()) return false;
  const value = host.trim().toLowerCase();
  return /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0):\d+$/.test(value);
}

export function assertEmulatorEnv(env = process.env) {
  const firestoreHost = env.FIRESTORE_EMULATOR_HOST;
  if (!firestoreHost) {
    throw new Error('Từ chối seed: thiếu FIRESTORE_EMULATOR_HOST (seed chỉ chạy trên Firebase Emulator).');
  }
  if (!isLocalEmulatorHost(firestoreHost)) {
    throw new Error(`Từ chối seed: FIRESTORE_EMULATOR_HOST không phải emulator cục bộ (${firestoreHost}).`);
  }
  const authHost = env.FIREBASE_AUTH_EMULATOR_HOST;
  if (!authHost) {
    throw new Error('Từ chối seed: thiếu FIREBASE_AUTH_EMULATOR_HOST (cần Auth Emulator để không gọi ra mạng).');
  }
  if (!isLocalEmulatorHost(authHost)) {
    throw new Error(`Từ chối seed: FIREBASE_AUTH_EMULATOR_HOST không phải emulator cục bộ (${authHost}).`);
  }
  const projectId = env.GCLOUD_PROJECT || env.FIREBASE_PROJECT || env.GOOGLE_CLOUD_PROJECT || 'demo-smtf';
  if (!projectId.startsWith('demo-')) {
    throw new Error(`Từ chối seed: project "${projectId}" không có tiền tố demo-; không ghi vào project Firebase thật.`);
  }
  return { projectId, firestoreHost, authHost };
}

function readJson(dir, name) {
  const file = join(dir, `${name}.json`);
  return JSON.parse(readFileSync(file, 'utf8'));
}

export function loadCatalog(catalogDir = DEFAULT_CATALOG_DIR) {
  const dir = isAbsolute(catalogDir) ? catalogDir : resolve(ROOT, catalogDir);
  return {
    version: readJson(dir, 'version'),
    junctions: readJson(dir, 'junctions'),
    cameras: readJson(dir, 'cameras'),
    violations: readJson(dir, 'violations'),
    penalties: readJson(dir, 'penalties'),
    scenarios: readJson(dir, 'scenarios'),
    roles: readJson(dir, 'roles'),
  };
}

function penaltyFor(catalog, code, vehicleClass, excessKmh) {
  const group = vehicleClass === 'motorbike' ? 'motorbike' : 'car';
  const rule = catalog.penalties.rules?.[code]?.[group];
  if (!rule) {
    return { ...catalog.penalties.unverified };
  }
  if (Array.isArray(rule.tiers)) {
    const excess = Number.isFinite(excessKmh) ? excessKmh : 0;
    const tier = rule.tiers.find(item => item.min_excess_kmh === null
      || (item.exclusive ? excess > item.min_excess_kmh : excess >= item.min_excess_kmh));
    const picked = tier ?? rule.tiers[rule.tiers.length - 1];
    return {
      vnd_min: picked.vnd_min,
      vnd_max: picked.vnd_max,
      license_deduction_points: picked.license_deduction_points,
      source: picked.source,
      verified: picked.verified,
    };
  }
  return {
    vnd_min: rule.vnd_min,
    vnd_max: rule.vnd_max,
    license_deduction_points: rule.license_deduction_points,
    source: rule.source,
    verified: rule.verified,
  };
}

function stripUndefined(value) {
  if (Array.isArray(value)) return value.map(stripUndefined);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      if (item !== undefined) out[key] = stripUndefined(item);
    }
    return out;
  }
  return value;
}

// Sinh toàn bộ tài liệu Firestore tất định từ catalog + dữ liệu mẫu.
export function buildSeedData(catalog) {
  const version = catalog.version.version;
  const cameras = new Map(catalog.cameras.cameras.map(camera => [camera.camera_id, camera]));
  const junctions = new Map(catalog.junctions.junctions.map(junction => [junction.id, junction]));
  const plates = new Map(catalog.scenarios.plates.map(item => [item.plate, item]));
  const knownCodes = new Set(catalog.violations.codes.map(item => item.code));

  const junctionDocs = new Map();
  for (const junction of catalog.junctions.junctions) {
    junctionDocs.set(junction.id, { ...junction, catalog_version: version });
  }

  const cameraDocs = new Map();
  for (const camera of catalog.cameras.cameras) {
    cameraDocs.set(camera.camera_id, { ...camera, catalog_version: version });
  }

  const violationDocs = new Map();
  for (const demo of DEMO_VIOLATIONS) {
    const camera = cameras.get(demo.camera_id);
    if (!camera) throw new Error(`Vi phạm mẫu ${demo.id} trỏ camera không có trong catalog: ${demo.camera_id}`);
    const junction = junctions.get(camera.junction_id);
    if (!junction) throw new Error(`Camera ${demo.camera_id} trỏ nút giao không có trong catalog: ${camera.junction_id}`);
    if (!knownCodes.has(demo.violation_code)) {
      throw new Error(`Vi phạm mẫu ${demo.id} dùng mã không có trong catalog: ${demo.violation_code}`);
    }
    const scenario = plates.get(demo.plate);
    if (!scenario) throw new Error(`Vi phạm mẫu ${demo.id} dùng biển không có trong catalog scenarios: ${demo.plate}`);
    debugCheckVehicleClass(demo, scenario);
    const penalty = penaltyFor(catalog, demo.violation_code, demo.vehicle_class, demo.excess_kmh);
    const seededViolation = stripUndefined({
      id: demo.id,
      violation_code: demo.violation_code,
      status: demo.status,
      plate: demo.plate,
      plate_format: demo.vehicle_class,
      vehicle_class: demo.vehicle_class,
      vehicle_color: demo.vehicle_color,
      vehicle_id: demo.vehicle_id,
      cycle_id: demo.cycle_id,
      owner_name: scenario.owner_name,
      owner_phone: scenario.owner_phone,
      is_scenario_plate: scenario.is_scenario,
      occurred_at: demo.occurred_at,
      node_id: junction.id,
      node_osm_id: junction.osmId,
      node_label: junction.name,
      camera_id: camera.camera_id,
      confidence: demo.confidence,
      penalty,
      ...(demo.excess_kmh !== undefined ? { excess_kmh: demo.excess_kmh } : {}),
      ...(demo.signal !== undefined ? { signal: demo.signal } : {}),
      created_at: demo.occurred_at,
      updated_at: demo.occurred_at,
    });
    const amounts = normalizeViolationAmounts({
      ...seededViolation,
      ...(demo.excess_kmh !== undefined ? { excess_kmh: demo.excess_kmh } : {}),
      ...(demo.signal !== undefined ? { signal: demo.signal } : {}),
    });
    violationDocs.set(demo.id, stripUndefined({ ...seededViolation, ...amounts }));
  }

  const paymentDocs = new Map();
  for (const payment of DEMO_PAYMENTS) {
    const violation = violationDocs.get(payment.violation_id);
    if (!violation) throw new Error(`Biên lai mẫu ${payment.id} trỏ vi phạm không có trong seed: ${payment.violation_id}`);
    if (violation.status !== 'paid') {
      throw new Error(`Biên lai mẫu ${payment.id}: vi phạm ${payment.violation_id} phải ở trạng thái paid.`);
    }
    paymentDocs.set(payment.id, stripUndefined({
      ...payment,
      amount_vnd: violation.penalty.vnd_min ?? 0,
      currency: catalog.penalties.currency,
    }));
  }

  const complaintDocs = new Map();
  for (const complaint of DEMO_COMPLAINTS) {
    if (!violationDocs.has(complaint.violation_id)) {
      throw new Error(`Khiếu nại mẫu ${complaint.id} trỏ vi phạm không có trong seed: ${complaint.violation_id}`);
    }
    complaintDocs.set(complaint.id, stripUndefined({ ...complaint }));
  }

  const profileDocs = new Map(DEMO_PROFILES.map(profile => [profile.uid, stripUndefined({ ...profile })]));
  const officerDocs = new Map(DEMO_OFFICERS.map(officer => [officer.uid, stripUndefined({ ...officer })]));

  const eventDocs = new Map();
  for (const event of DEMO_EVENTS) {
    eventDocs.set(String(event.seq).padStart(4, '0'), stripUndefined({ ...event }));
  }

  const metaDocs = new Map();
  metaDocs.set('catalog', {
    version,
    updatedAt: catalog.version.updatedAt,
    source: 'shared/catalog',
    seed_epoch: `${catalog.version.updatedAt}T00:00:00.000Z`,
    seedUsers: DEMO_USERS.map(user => user.uid),
  });

  return {
    version,
    updatedAt: catalog.version.updatedAt,
    collections: {
      junctions: junctionDocs,
      cameras: cameraDocs,
      meta: metaDocs,
      profiles: profileDocs,
      officers: officerDocs,
      violations: violationDocs,
      payments: paymentDocs,
      complaints: complaintDocs,
      events: eventDocs,
    },
  };
}

function debugCheckVehicleClass(demo, scenario) {
  if (demo.vehicle_class !== scenario.vehicle_class) {
    throw new Error(`Vi phạm mẫu ${demo.id}: vehicle_class ${demo.vehicle_class} khác catalog (${scenario.vehicle_class}).`);
  }
}

export async function runSeed({ env = process.env, catalogDir = env.SMTF_CATALOG_DIR || DEFAULT_CATALOG_DIR } = {}) {
  const { projectId } = assertEmulatorEnv(env);
  const catalog = loadCatalog(catalogDir);
  const seed = buildSeedData(catalog);

  const app = initializeApp({ projectId }, `smtf-seed-${process.pid}`);
  try {
    const db = getFirestore(app);
    const auth = getAuth(app);

    const metaSnap = await db.collection('meta').doc('catalog').get();
    const previous = metaSnap.exists ? metaSnap.data() : null;
    const previousUsers = Array.isArray(previous?.seedUsers) ? previous.seedUsers : [];

    // Ghi đè toàn bộ tài liệu quản lý; xoá tài liệu thừa để hai lần seed cho cùng kết quả.
    let documents = 0;
    for (const name of MANAGED_COLLECTIONS) {
      const wanted = seed.collections[name];
      const existing = await db.collection(name).listDocuments();
      const operations = [];
      for (const [id, data] of wanted) {
        operations.push({ type: 'set', ref: db.collection(name).doc(id), data });
      }
      for (const ref of existing) {
        if (!wanted.has(ref.id)) operations.push({ type: 'delete', ref });
      }
      for (let index = 0; index < operations.length; index += 400) {
        const batch = db.batch();
        for (const operation of operations.slice(index, index + 400)) {
          if (operation.type === 'set') batch.set(operation.ref, operation.data);
          else batch.delete(operation.ref);
        }
        await batch.commit();
      }
      documents += wanted.size;
    }

    // Tài khoản mẫu kèm custom claim `role` trên Auth Emulator.
    const currentUids = new Set(DEMO_USERS.map(user => user.uid));
    for (const uid of previousUsers) {
      if (!currentUids.has(uid)) {
        try {
          await auth.deleteUser(uid);
        } catch (error) {
          if (error?.code !== 'auth/user-not-found') throw error;
        }
      }
    }
    for (const user of DEMO_USERS) {
      const profile = {
        email: user.email,
        password: SEED_PASSWORD,
        displayName: user.displayName,
        disabled: false,
        emailVerified: true,
      };
      try {
        await auth.getUser(user.uid);
        await auth.updateUser(user.uid, profile);
      } catch (error) {
        if (error?.code !== 'auth/user-not-found') throw error;
        await auth.createUser({ uid: user.uid, ...profile });
      }
      await auth.setCustomUserClaims(user.uid, { ...user.claims });
    }

    return {
      ok: true,
      projectId,
      catalogVersion: seed.version,
      previousVersion: previous?.version ?? null,
      overwritten: previous?.version !== seed.version || Boolean(previous),
      documents,
      users: DEMO_USERS.length,
    };
  } finally {
    await deleteApp(app);
  }
}

async function main() {
  try {
    const summary = await runSeed();
    console.log(JSON.stringify(summary));
  } catch (error) {
    console.error(`Seed lỗi: ${error.message}`);
    process.exitCode = 1;
  }
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : '';
if (invokedPath && invokedPath === import.meta.url) {
  await main();
}
