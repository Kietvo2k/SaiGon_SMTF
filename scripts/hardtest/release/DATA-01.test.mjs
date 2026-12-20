// DATA-01 · dữ liệu Firebase, quyền và ngân sách (đặc tả DATA-01, PLAN-2026-12 §3).
// Đọc mã thật: ngân sách trong shared/transport/budget.ts, collection trong firebase/firestore.rules,
// nhánh trong firebase/database.rules.json. Ca lỗi có chủ đích kiểm rằng bộ kiểm bắt được ngân sách vượt.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const MB = 1024 * 1024;
const EXPECTED_BUDGET = {
  firestoreReadsPerDay: 30_000,
  firestoreWritesPerDay: 8_000,
  functionCallsPerDay: 3_000,
  rtdbConnections: 100,
  rtdbDownloadBytesPerDay: 300 * MB,
  firestoreStorageBytes: 200 * MB,
  staticBundleBytes: 80 * MB,
};
const FIRESTORE_COLLECTIONS = ['violations', 'payments', 'complaints', 'profiles', 'officers', 'events', 'sessions'];
const RTDB_LIVE = ['events', 'summary', 'segments', 'junctions', 'kpi', 'cameras', 'station', 'simulation', 'routes'];

// Trả danh sách vi phạm ngân sách so với EXPECTED_BUDGET (rỗng là đạt).
export function budgetProblems(budget) {
  const problems = [];
  for (const [key, limit] of Object.entries(EXPECTED_BUDGET)) {
    if (budget[key] === undefined) problems.push(`thiếu ${key}`);
    else if (budget[key] > limit) problems.push(`${key} ${budget[key]} vượt ${limit}`);
  }
  return problems;
}

export function firestoreProblems(rulesText) {
  return FIRESTORE_COLLECTIONS.filter(name => !new RegExp(`match\\s+/${name}/\\{`).test(rulesText))
    .map(name => `thiếu collection ${name}`);
}

export function rtdbProblems(rules) {
  const live = rules?.rules?.live ?? {};
  const problems = RTDB_LIVE.filter(key => !(key in live)).map(key => `thiếu live/${key}`);
  if (!('commands' in (rules?.rules ?? {}))) problems.push('thiếu commands');
  if (!('lease' in (rules?.rules?.station ?? {}))) problems.push('thiếu station/lease');
  return problems;
}

async function loadBudget() {
  const mod = await import(pathToFileURL(join(ROOT, 'shared/transport/budget.ts')).href);
  return mod.QUOTA_BUDGET;
}

test('DATA-01 · ngân sách quota khớp PLAN §3 và đặc tả', async () => {
  assert.deepEqual(budgetProblems(await loadBudget()), []);
});

test('DATA-01 · collection Firestore và nhánh RTDB đúng đặc tả', () => {
  const rules = readFileSync(join(ROOT, 'firebase/firestore.rules'), 'utf8');
  const db = JSON.parse(readFileSync(join(ROOT, 'firebase/database.rules.json'), 'utf8'));
  assert.deepEqual(firestoreProblems(rules), []);
  assert.deepEqual(rtdbProblems(db), []);
});

test('DATA-01-META · ca lỗi có chủ đích: ngân sách vượt và thiếu collection bị bắt', async () => {
  const budget = { ...(await loadBudget()), firestoreReadsPerDay: 50_000 };
  assert.ok(budgetProblems(budget).some(p => p.includes('firestoreReadsPerDay')), 'phải báo đọc Firestore vượt');
  const rules = readFileSync(join(ROOT, 'firebase/firestore.rules'), 'utf8').replace('match /payments/{id}', 'match /x/{id}');
  assert.ok(firestoreProblems(rules).includes('thiếu collection payments'));
});
