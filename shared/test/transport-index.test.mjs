// Test tĩnh đối chiếu truy vấn Firestore trong mã với firebase/firestore.indexes.json (M1-HARDEN).
// Quét các lời gọi query()/collection().where().orderBy() và getAggregateFromServer(... sum(...)),
// suy ra tập trường cần index; truy vấn một trường dùng index đơn tự động, còn lại phải có composite index.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const INDEXES = JSON.parse(readFileSync(join(ROOT, 'firebase', 'firestore.indexes.json'), 'utf8'));

function sourceFiles() {
  const files = [];
  const walk = dir => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        if (entry === 'test' || entry === 'node_modules') continue;
        walk(full);
      } else if (entry.endsWith('.ts')) files.push(full);
    }
  };
  walk(join(ROOT, 'server'));
  for (const file of ['shared/transport/firebase.ts', 'shared/transport/memory.ts', 'shared/transport/types.ts']) {
    files.push(join(ROOT, file));
  }
  return files;
}

function callContent(text, openIndex) {
  let depth = 0;
  let quote = null;
  for (let i = openIndex; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') i += 1;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '\'' || ch === '"' || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '(') depth += 1;
    else if (ch === ')') {
      depth -= 1;
      if (depth === 0) return { content: text.slice(openIndex + 1, i), start: openIndex, end: i + 1 };
    }
  }
  return null;
}

function firstArgument(content) {
  let depth = 0;
  let quote = null;
  for (let i = 0; i < content.length; i += 1) {
    const ch = content[i];
    if (quote) {
      if (ch === '\\') i += 1;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '\'' || ch === '"' || ch === '`') quote = ch;
    else if ('([{'.includes(ch)) depth += 1;
    else if (')]}'.includes(ch)) depth -= 1;
    else if (ch === ',' && depth === 0) return content.slice(0, i);
  }
  return content;
}

function collectionOf(expr, vars) {
  const trimmed = expr.trim();
  let match = /^collection\([^,]+,\s*'([^']+)'\)/.exec(trimmed);
  if (match) return match[1];
  match = /^db\.collection\('([^']+)'\)/.exec(trimmed);
  if (match) return match[1];
  const ident = /^([A-Za-z_$][\w$]*)$/.exec(trimmed);
  if (ident && vars.has(ident[1])) return vars.get(ident[1]);
  return null;
}

function fieldsFromConstraints(text) {
  const fields = new Set();
  for (const match of text.matchAll(/where\(\s*'([^']+)'\s*,\s*'[^']+'/g)) fields.add(match[1]);
  for (const match of text.matchAll(/orderBy\(\s*'([^']+)'/g)) fields.add(match[1]);
  return fields;
}

function extractQueries(text, file) {
  const vars = new Map();
  for (const match of text.matchAll(/const\s+([A-Za-z_$][\w$]*)\s*=\s*collection\([^,]+,\s*'([^']+)'\)/g)) {
    vars.set(match[1], match[2]);
  }
  for (const match of text.matchAll(/const\s+([A-Za-z_$][\w$]*)\s*=\s*db\.collection\('([^']+)'\)/g)) {
    vars.set(match[1], match[2]);
  }
  const aggregates = [];
  for (let index = text.indexOf('getAggregateFromServer('); index !== -1; index = text.indexOf('getAggregateFromServer(', index + 1)) {
    const open = text.indexOf('(', index);
    const call = callContent(text, open);
    if (!call) continue;
    const sums = new Set();
    for (const match of call.content.matchAll(/firestoreSum\(\s*'([^']+)'\s*\)/g)) sums.add(match[1]);
    aggregates.push({ start: call.start, end: call.end, sums });
  }
  const queries = [];
  for (let index = text.indexOf('query('); index !== -1; index = text.indexOf('query(', index + 1)) {
    if (index > 0 && /[\w$]/.test(text[index - 1])) continue;
    const open = text.indexOf('(', index);
    const call = callContent(text, open);
    if (!call) continue;
    const collection = collectionOf(firstArgument(call.content), vars);
    if (!collection) continue;
    const fields = fieldsFromConstraints(call.content);
    for (const aggregate of aggregates) {
      if (call.start >= aggregate.start && call.end <= aggregate.end) {
        for (const field of aggregate.sums) fields.add(field);
      }
    }
    queries.push({ file, collection, fields: [...fields].sort() });
  }
  // Chuỗi phương thức db.collection('x').where(...).orderBy(...)
  for (const match of text.matchAll(/db\.collection\('([^']+)'\)((?:\s*\.\s*(?:where|orderBy|limit)\([^)]*\))*)/g)) {
    const fields = fieldsFromConstraints(match[2]);
    if (fields.size) queries.push({ file, collection: match[1], fields: [...fields].sort() });
  }
  return queries;
}

const indexSignatures = new Set(
  INDEXES.indexes.map(index => `${index.collectionGroup}|${index.fields.map(field => field.fieldPath).sort().join(',')}`),
);

test('mọi truy vấn Firestore trong mã đều có index: đơn tự động hoặc composite trong firestore.indexes.json', () => {
  const queries = sourceFiles().flatMap(file =>
    extractQueries(readFileSync(file, 'utf8'), file.slice(ROOT.length + 1)));
  assert.ok(queries.length >= 6, `phải phân tích được các truy vấn trong mã, nhận ${queries.length}`);

  const missing = [];
  const singleField = [];
  const compositeUsed = new Set();
  for (const query of queries) {
    assert.ok(query.fields.length >= 1, `truy vấn thiếu trường lọc/sắp xếp: ${query.file} ${query.collection}`);
    if (query.fields.length === 1) {
      singleField.push(query);
      continue;
    }
    const signature = `${query.collection}|${query.fields.join(',')}`;
    compositeUsed.add(signature);
    if (!indexSignatures.has(signature)) missing.push({ ...query, signature });
  }
  assert.deepEqual(missing, [], `thiếu composite index cho: ${JSON.stringify(missing)}`);

  // Truy vấn events theo seq dùng index đơn tự động (orderBy/where seq).
  assert.ok(
    singleField.some(query => query.collection === 'events' && query.fields.length === 1 && query.fields[0] === 'seq'),
    'phải nhận diện truy vấn events theo seq',
  );
  // Các index tổng hợp/lọc bắt buộc có mặt.
  for (const required of [
    'violations|fine_vnd,status',
    'violations|points,status',
    'complaints|status,violation_id',
  ]) {
    assert.ok(indexSignatures.has(required), `thiếu index ${required}`);
  }
  // Index ownerUid + status theo review dù chưa có truy vấn nào dùng tới.
  assert.ok(indexSignatures.has('violations|ownerUid,status'), 'thiếu index ownerUid + status');
  assert.ok(compositeUsed.size >= 3, 'phải nhận diện tối thiểu 3 nhóm truy vấn composite');
});
