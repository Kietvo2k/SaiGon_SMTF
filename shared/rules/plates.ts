// Sinh biển số tất định từ seed — port đúng plateFor32 (3D) và seed_plates.py (Python).
// Thuật toán băm/mulberry32 dùng số nguyên uint32 để bản JS/Python/TS cho kết quả giống hệt nhau.
import { PLATE_COLORS, PLATE_SERIES, SCENARIO_PLATES, SEED_PLATES } from '../gen/catalog.ts';
import type { ScenarioPlate } from '../gen/catalog.ts';

// Hằng số sinh biển lấy từ shared/catalog/scenarios.json qua tệp sinh; tái xuất giữ nguyên chữ ký cũ.
export { PLATE_COLORS, PLATE_SERIES, SEED_PLATES };

export const PLATE_PATTERNS = Object.freeze({
  car: /^[0-9]{2}[A-Z][0-9]?-[0-9]{3}\.[0-9]{2}$/,
  motorbike: /^[0-9]{2}-[A-Z][0-9] [0-9]{3}\.[0-9]{2}$/,
});

export interface PlateOptions {
  owners?: readonly string[];
  salt?: number;
  seed?: number;
  scenarios?: readonly ScenarioPlate[];
}

export interface PlateRecord {
  slot: number;
  gen: number;
  salt: number;
  plate: string;
  plate_format: 'car' | 'motorbike';
  vehicle_class: string;
  color: string;
  owner_name: string;
  owner_phone: string;
  is_scenario: boolean;
}

export function hashU32(n: number): number {
  let x = (n ^ 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}

// Trả hàm rút từng word uint32, khớp mulberry32 bản Python (r() = word / 2**32 bản JS).
export function mulberry32Words(a0: number): () => number {
  let a = a0 >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    const t1 = Math.imul(a ^ (a >>> 15), 1 | a) >>> 0;
    const inner = Math.imul(t1 ^ (t1 >>> 7), 61 | t1) >>> 0;
    const t2 = ((t1 + inner) ^ t1) >>> 0;
    return (t2 ^ (t2 >>> 14)) >>> 0;
  };
}

export function plateFormatOf(vehicleClass: string): 'car' | 'motorbike' {
  return vehicleClass === 'motorbike' ? 'motorbike' : 'car';
}

function pad(value: number, width: number): string {
  return String(value).padStart(width, '0');
}

type PlateOwnersOrSaltInputValueForTSAnyPadXYZ = any;

function normalizeOptions(
  ownersOrSalt: PlateOwnersOrSaltInputValueForTSAnyPadXYZ,
  saltOrOwners: number | readonly string[],
): Required<Pick<PlateOptions, 'owners' | 'salt' | 'seed' | 'scenarios'>> {
  if (Array.isArray(ownersOrSalt)) {
    return {
      owners: ownersOrSalt,
      salt: typeof saltOrOwners === 'number' ? saltOrOwners : 0,
      seed: SEED_PLATES,
      scenarios: SCENARIO_PLATES,
    };
  }
  if (typeof ownersOrSalt === 'number') {
    return {
      owners: Array.isArray(saltOrOwners) ? saltOrOwners : [],
      salt: ownersOrSalt,
      seed: SEED_PLATES,
      scenarios: SCENARIO_PLATES,
    };
  }
  const opts = ownersOrSalt && typeof ownersOrSalt === 'object' ? ownersOrSalt : {};
  return {
    owners: opts.owners ?? [],
    salt: opts.salt ?? 0,
    seed: opts.seed ?? SEED_PLATES,
    scenarios: opts.scenarios ?? SCENARIO_PLATES,
  };
}

// plateFor(slot, gen, vehicleClass, salt, owners) khớp plateFor32;
// plateFor(slot, gen, vehicleClass, owners, salt) khớp seed_plates.py;
// hoặc plateFor(slot, gen, vehicleClass, { owners, salt, seed, scenarios }).
export function plateFor(
  slot: number,
  gen: number,
  vehicleClass: string,
  ownersOrSalt: number | readonly string[] | PlateOptions = 0,
  saltOrOwners: number | readonly string[] = 0,
): PlateRecord {
  const { owners, salt, seed, scenarios } = normalizeOptions(ownersOrSalt, saltOrOwners);
  const r0 = hashU32((seed ^ slot ^ (gen << 16) ^ Math.imul(salt, 0x9e3779b9)) >>> 0);
  const rnd = mulberry32Words(r0);
  let b = rnd();
  const letter = PLATE_SERIES[b % 21];
  b = Math.floor(b / 21);
  const plateFormat = plateFormatOf(vehicleClass);
  let plate: string;
  if (plateFormat === 'motorbike') {
    const d = b % 10;
    b = Math.floor(b / 10);
    const n = b % 1000;
    b = Math.floor(b / 1000);
    const p = b % 100;
    plate = `59-${letter}${d} ${pad(n, 3)}.${pad(p, 2)}`;
  } else {
    const withDigit = b % 2;
    b = Math.floor(b / 2);
    let mid = '';
    if (withDigit) {
      mid = String(b % 10);
      b = Math.floor(b / 10);
    }
    const n = b % 1000;
    b = Math.floor(b / 1000);
    const p = b % 100;
    plate = `51${letter}${mid}-${pad(n, 3)}.${pad(p, 2)}`;
  }
  const k2 = rnd();
  const color = PLATE_COLORS[Math.floor((k2 * PLATE_COLORS.length) / 4294967296)];
  const k3 = rnd();
  const ownerName = owners.length ? owners[Math.floor((k3 * owners.length) / 4294967296)] : `Chủ xe ${slot}`;
  const k4 = rnd();
  const ownerPhone = '09' + pad(k4 % 100000000, 8);
  const scenario = scenarios.find(s => s.slot === slot && s.gen === gen && plateFormatOf(s.vehicle_class) === plateFormat);
  return scenario
    ? {
      slot, gen, salt, plate: scenario.plate, plate_format: plateFormat, vehicle_class: vehicleClass,
      color, owner_name: ownerName, owner_phone: ownerPhone, is_scenario: true,
    }
    : {
      slot, gen, salt, plate, plate_format: plateFormat, vehicle_class: vehicleClass,
      color, owner_name: ownerName, owner_phone: ownerPhone, is_scenario: false,
    };
}

// Tương đương generate_all của seed_plates.py: mỗi (slot, gen) hai định dạng, khử trùng bằng salt.
export function generateAll(
  slotCount = 3600,
  gens: readonly number[] = [0, 1, 2],
  owners: readonly string[] = [],
): PlateRecord[] {
  const rows: PlateRecord[] = [];
  const used = new Set<string>();
  for (let slot = 1; slot <= slotCount; slot++) {
    for (const gen of gens) {
      for (const vehicleClass of ['motorbike', 'car']) {
        let salt = 0;
        let row = plateFor(slot, gen, vehicleClass, { owners, salt });
        while (used.has(row.plate)) {
          salt += 1;
          row = plateFor(slot, gen, vehicleClass, { owners, salt });
        }
        used.add(row.plate);
        rows.push(row);
      }
    }
  }
  return rows;
}

export function plateFormatOk(plate: unknown, plateFormat: string): boolean {
  const pattern = PLATE_PATTERNS[plateFormat as keyof typeof PLATE_PATTERNS];
  return !!pattern && pattern.test(String(plate ?? ''));
}

// Chuẩn hoá biển công dân nhập (lowercase/viết liền) thành các dạng chuẩn để tra cứu.
// Tương đương public_plate_candidates của backend cũ.
export function plateLookupCandidates(value: unknown): readonly string[] {
  const compact = String(value ?? '').trim().toUpperCase().replace(/[.\-\s]/g, '');
  if (/^[0-9]{2}[A-Z][0-9]{5}$/.test(compact)) {
    return [`${compact.slice(0, 3)}-${compact.slice(3, 6)}.${compact.slice(6)}`];
  }
  if (/^[0-9]{2}[A-Z][0-9]{6}$/.test(compact)) {
    return [
      `${compact.slice(0, 4)}-${compact.slice(4, 7)}.${compact.slice(7)}`,
      `${compact.slice(0, 2)}-${compact.slice(2, 4)} ${compact.slice(4, 7)}.${compact.slice(7)}`,
    ];
  }
  throw new Error('Biển số không hợp lệ; ví dụ: 51K-123.45 hoặc 59-X1 234.56');
}
