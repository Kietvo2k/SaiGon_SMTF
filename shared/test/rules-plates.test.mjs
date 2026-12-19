// Test sinh biển số tất định và chuẩn hoá biển tra cứu (M1-RULES).
// Chứng minh bản TypeScript cho cùng kết quả với plateFor32 (JS) và seed_plates.py (Python)
// bằng chính test chéo sinh plates.json ở lát này.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PLATE_COLORS,
  PLATE_PATTERNS,
  PLATE_SERIES,
  SEED_PLATES,
  generateAll,
  hashU32,
  mulberry32Words,
  plateFor,
  plateFormatOf,
  plateFormatOk,
  plateLookupCandidates,
} from '../rules/plates.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PYTHON_MODULES = 'import argparse, hashlib, json, os; print("ok")';

// Tìm Python có các module seed_plates.py cần (stdlib). Không có thì ca chéo skip kèm lý do,
// không đỏ vì môi trường; ưu tiên HARDTEST_PYTHON, PYTHON rồi .venv backend và lệnh hệ thống.
function findPython() {
  const candidates = [
    process.env.HARDTEST_PYTHON,
    process.env.PYTHON,
    join(ROOT, 'outputs/smart-traffic/backend/.venv/Scripts/python.exe'),
    join(ROOT, 'outputs/smart-traffic/backend/.venv/bin/python'),
    'python',
    'python3',
    'py',
  ].filter(Boolean);
  for (const command of candidates) {
    try {
      const out = execFileSync(command, ['-c', PYTHON_MODULES], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      if (out.trim() === 'ok') return command;
    } catch {
      // thử ứng viên kế tiếp
    }
  }
  return null;
}

test('plateFor tất định, đúng định dạng biển VN và khớp hằng số gốc', () => {
  assert.equal(SEED_PLATES, 31031);
  assert.equal(PLATE_SERIES, 'ABCDEFGHKLMNPRSTUVWXYZ');
  assert.equal(PLATE_COLORS.length, 12);
  assert.equal(hashU32(0), 2462723854);
  assert.equal(hashU32(31031), 3279745849);
  const rng = mulberry32Words(1);
  assert.equal(rng(), 2693262067);
  assert.notEqual(rng(), 2693262067, 'mỗi lần rút ra word kế tiếp');

  const a = plateFor(42, 1, 'car');
  const b = plateFor(42, 1, 'car');
  assert.deepEqual(a, b);
  assert.match(a.plate, PLATE_PATTERNS.car);
  assert.equal(a.plate_format, 'car');
  assert.equal(a.plate, '51R3-858.36');
  const m = plateFor(42, 1, 'motorbike');
  assert.match(m.plate, PLATE_PATTERNS.motorbike);
  assert.equal(m.plate_format, 'motorbike');
  assert.ok(PLATE_COLORS.includes(a.color));
  assert.match(a.owner_phone, /^09[0-9]{8}$/);
  assert.equal(a.is_scenario, false);
  assert.notEqual(plateFor(42, 2, 'car').plate, a.plate, 'gen khác → biển khác');
  assert.equal(plateFormatOf('bus'), 'car');
  assert.equal(plateFormatOf('truck'), 'car');
  assert.equal(plateFormatOf('motorbike'), 'motorbike');

  // Ba cách gọi đều cho cùng bản ghi: (salt, owners), (owners, salt), object.
  const owners = ['Nguyễn Văn A', 'Trần Thị B'];
  const byJsOrder = plateFor(7, 0, 'car', 2, owners);
  const byPythonOrder = plateFor(7, 0, 'car', owners, 2);
  const byObject = plateFor(7, 0, 'car', { owners, salt: 2 });
  assert.deepEqual(byJsOrder, byPythonOrder);
  assert.deepEqual(byJsOrder, byObject);
  assert.ok(owners.includes(byJsOrder.owner_name));
});

test('biển kịch bản: đúng 6 biển từ catalog, cờ is_scenario và khớp định dạng nhóm xe', () => {
  for (const [slot, gen, cls, plate] of [
    [1, 0, 'car', '51K-888.88'],
    [2, 0, 'motorbike', '59-X9 999.99'],
    [3, 0, 'car', '51K-111.11'],
    [4, 0, 'motorbike', '59-A1 222.22'],
    [5, 0, 'car', '51G-333.33'],
    [6, 0, 'motorbike', '59-B2 444.44'],
  ]) {
    const got = plateFor(slot, gen, cls);
    assert.equal(got.plate, plate);
    assert.equal(got.is_scenario, true);
    assert.equal(got.plate_format, cls);
    assert.match(got.plate, cls === 'motorbike' ? PLATE_PATTERNS.motorbike : PLATE_PATTERNS.car);
  }
  assert.equal(plateFor(1, 0, 'motorbike').is_scenario, false, 'khác định dạng nhóm xe thì không phải biển kịch bản');
});

test('test chéo: generateAll và plateFor khớp toàn bộ plates.json do seed_plates.py sinh', t => {
  const python = findPython();
  if (!python) {
    t.skip('không tìm thấy Python có các module argparse, hashlib, json, os cho seed_plates.py');
    return;
  }
  const temp = mkdtempSync(join(tmpdir(), 'smtf-plates-'));
  try {
    const out = join(temp, 'plates.json');
    execFileSync(python, [join(ROOT, 'outputs/smart-traffic/backend/app/seed/seed_plates.py'), '--out', out], { stdio: 'pipe' });
    const pyRows = JSON.parse(readFileSync(out, 'utf8'));
    const owners = JSON.parse(readFileSync(join(ROOT, 'outputs/smart-traffic/backend/app/seed/owners.json'), 'utf8'));
    assert.equal(owners.length, 200);
    assert.equal(pyRows.length, 21600);
    assert.equal(pyRows.filter(r => r.is_scenario).length, 6);
    assert.equal(new Set(pyRows.map(r => r.plate)).size, pyRows.length, 'biển trùng');

    const tsRows = generateAll(3600, [0, 1, 2], owners);
    assert.equal(tsRows.length, pyRows.length);
    assert.deepEqual(tsRows, pyRows);

    for (const [slot, gen, cls] of [[1, 0, 'car'], [42, 1, 'car'], [42, 1, 'motorbike'], [3599, 2, 'car'], [100, 0, 'motorbike'], [2, 0, 'car']]) {
      const py = pyRows.find(r => r.slot === slot && r.gen === gen && r.vehicle_class === cls);
      assert.ok(py, `thiếu dòng ${slot}|${gen}|${cls}`);
      const ts = plateFor(slot, gen, cls, owners, py.salt || 0);
      assert.equal(ts.plate, py.plate);
      assert.equal(ts.color, py.color);
      assert.equal(ts.owner_name, py.owner_name);
      assert.equal(ts.owner_phone, py.owner_phone);
      assert.equal(ts.is_scenario, py.is_scenario);
      assert.equal(ts.plate_format, py.plate_format);
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test('bản sinh cho 3D (plate-gen.js) và wrapper plateFor32 cho cùng kết quả với shared/rules/plates.ts', async () => {
  const displayed = await import('../../outputs/hcmc-poc/violation-perception-32.js');
  const { plateFor: generatedPlateFor } = await import('../../outputs/hcmc-poc/plate-gen.js');
  const owners = JSON.parse(readFileSync(join(ROOT, 'outputs/smart-traffic/backend/app/seed/owners.json'), 'utf8'));
  displayed.loadOwners32(owners);
  for (const [slot, gen, cls, salt] of [[1, 0, 'car', 0], [42, 1, 'car', 0], [42, 1, 'motorbike', 0], [3599, 2, 'car', 3], [100, 0, 'motorbike', 1]]) {
    const expected = plateFor(slot, gen, cls, { owners, salt });
    assert.deepEqual(displayed.plateFor32(slot, gen, cls, salt), expected, `${slot}|${gen}|${cls}|${salt}`);
    assert.deepEqual(generatedPlateFor(slot, gen, cls, salt, owners), expected, `plate-gen ${slot}|${gen}|${cls}|${salt}`);
  }
  assert.equal(displayed.SCENARIO_PLATES_32.length, 6);
  assert.deepEqual(displayed.SCENARIO_PLATES_32.map(s => s.plate), ['51K-888.88', '59-X9 999.99', '51K-111.11', '59-A1 222.22', '51G-333.33', '59-B2 444.44']);

  // Tệp sinh cho 3D phải khớp bản sinh lại từ shared/rules/*.ts.
  const checked = execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', join(ROOT, 'shared/scripts/gen-rules.mjs'), '--check'], { cwd: ROOT, encoding: 'utf8' });
  assert.match(checked, /khớp: outputs\/hcmc-poc\/plate-gen\.js/);
  assert.match(checked, /khớp: outputs\/hcmc-poc\/penalty-gen\.js/);
  for (const rel of ['outputs/hcmc-poc/plate-gen.js', 'outputs/hcmc-poc/penalty-gen.js']) {
    const firstLine = readFileSync(join(ROOT, rel), 'utf8').split(/\r?\n/, 1)[0];
    assert.match(firstLine, /TỆP SINH TỰ ĐỘNG/, rel);
  }
});

test('plateFormatOk kiểm đúng hai định dạng biển', () => {
  assert.equal(plateFormatOk('59-X9 999.99', 'motorbike'), true);
  assert.equal(plateFormatOk('5-U7 700.39', 'motorbike'), false, 'mất ký tự');
  assert.equal(plateFormatOk('51K-123.45', 'car'), true);
  assert.equal(plateFormatOk('51K1-123.45', 'car'), true);
  assert.equal(plateFormatOk('51K-12.45', 'car'), false);
  assert.equal(plateFormatOk('59X9 999.99', 'motorbike'), false);
  assert.equal(plateFormatOk('51K-123.45', 'khong_co'), false);
});

test('plateLookupCandidates chuẩn hoá chữ thường/viết liền, từ chối biển sai (test_public_plate_input)', () => {
  const accepted = [
    ['51K-123.45', '51k12345'],
    ['51K1-123.45', '51k112345'],
    ['59-X1 234.56', '59x123456'],
    ['59-X1 234.56', ' 59-x1 234.56 '],
  ];
  for (const [plate, query] of accepted) {
    const candidates = plateLookupCandidates(query);
    assert.ok(candidates.includes(plate), `${query} → ${JSON.stringify(candidates)} phải có ${plate}`);
  }
  assert.deepEqual(plateLookupCandidates('51k12345'), ['51K-123.45']);
  assert.deepEqual(plateLookupCandidates('59x123456'), ['59X1-234.56', '59-X1 234.56']);
  for (const bad of ['', 'ABC', '51K1234', '51K1234567', "51K12345'", '５１K12345']) {
    assert.throws(() => plateLookupCandidates(bad), /Biển số không hợp lệ/, JSON.stringify(bad));
  }
});
