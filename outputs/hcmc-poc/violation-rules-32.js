// M5b-1 — luật và hành vi xe phạm lỗi (thuần JS, không THREE). Sim (city-traffic-sim-31.js) và perception
// (violation-perception-32.js) dùng chung các hàm ở đây nên hai bên luôn khớp: cùng (seed, xe, thế hệ) → cùng mã lỗi.
//   - Lỗi HÀNH VI (sim tác động): LANE, SPEED, PARK, WRONG-TURN. Sim chỉ tác động khi được truyền `behavior`.
//   - Lỗi TRẠNG THÁI (thuộc tính xe/người, không đổi chuyển động): NO-HELMET, OVERLOAD, PHONE, NO-SEATBELT.
//   - Lỗi TÁC NHÂN (M5b-1b): WRONG-WAY — xe máy riêng chạy ngược chiều đường một chiều theo hình học cạnh
//     (wrong-way-32.js), không thuộc mô hình làn; perception ghi khi nó nằm trong khung camera.
//   - RED-LIGHT: xe "chủ động vượt" theo chu kỳ đèn (spec §7.2), sim cho đi tiếp khi đèn vừa đỏ (0–3 s).
// Tỉ lệ (M5b-1b): đo trên 8 phút sim cao điểm ×10 để RED-LIGHT và LANE nổi bật; NO-HELMET/OVERLOAD/PHONE ít hơn.
// Danh sách mã, nhãn, nút cấm rẽ và bảng phạt lấy từ shared/catalog qua catalog-gen.js (sinh tự động).
import {
  VIOLATION_AGENT_CODES as AGENT_CODES_32,
  VIOLATION_BEHAVIOR_CODES as BEHAVIOR_CODES_32,
  VIOLATION_CODES as ALL_CODES_32,
  VIOLATION_LABELS as CODE_LABEL_32,
  VIOLATION_TRAIT_CODES as TRAIT_CODES_32,
  RESTRICTED_NODE_IDS as RESTRICTED_NODE_IDS_32,
  PENALTY_RULES,
  PENALTY_UNVERIFIED,
} from './catalog-gen.js?v=1';
export {
  AGENT_CODES_32,
  BEHAVIOR_CODES_32,
  ALL_CODES_32,
  CODE_LABEL_32,
  TRAIT_CODES_32,
  RESTRICTED_NODE_IDS_32,
};

export const VIOLATION_RULES_32_VERSION = 'violation-rules-32b';

export const RED_RATE_32 = 0.8;             // xác suất chủ động vượt đỏ trong một chu kỳ (spec §7.2)
export const RED_WINDOW_S_32 = 3;           // s: chỉ vượt trong 0–3 s đầu của đỏ
export const SPEED_MUL_32 = 1.5;            // hệ số tốc độ mong muốn của xe chạy quá tốc độ
export const SPEED_OVER_KMH_32 = 5;         // ngưỡng vượt (km/h) so với giới hạn đoạn (điểm đo tốc độ ghi khi vượt)
export const PARK_S_32 = 70;                // s xe đỗ sai trong sim (> 60 s để perception ghi)
export const PARK_STILL_S_32 = 60;          // s đứng yên tối thiểu để ghi PARK
export const LEFT_TURN_RAD_32 = 0.6;        // rad: góc rẽ tối thiểu để tính là rẽ trái (sim: turn < 0 = trái)
export const WRONG_TURN_BOOST_32 = 60;      // trọng số rẽ trái của xe vi phạm tại nút cấm
// Nút có biển cấm rẽ trái lấy theo trường restrictedLeftTurn của catalog (HX-04). Camera registry hiện tại
// (HX-01, HX-06) không nhìn thấy lối rẽ trái nào: lỗi này chưa có ảnh 3D.
// Chỉ số mã hành vi trong mảng sim (0 = không vi phạm), theo đúng thứ tự nhóm behavior trong catalog.
export const BEHAVIOR_IDX_32 = Object.freeze(Object.fromEntries(BEHAVIOR_CODES_32.map((code, i) => [code, i + 1])));

// Hàm băm 32 bit (cùng công thức hashU32 của sim, sao chép để tránh vòng import).
export const hash32_32 = n => {
  let x = (n ^ 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
};
const unitOf = (seed, slot, gen, salt) =>
  hash32_32((seed ^ Math.imul(slot, 0x9e3779b1) ^ Math.imul(gen + 1, 0x85ebca77) ^ salt) >>> 0) / 4294967296;

// Bảng lỗi theo loại xe: [mã, xác suất] — cộng dồn, một xe tối đa một lỗi trạng thái/hành vi trong một thế hệ.
// M5b-1b so với M5b-1: LANE ô tô 1,5 % → 30 %; RED_RATE 3 % → 80 %; NO-HELMET xe máy 4 % → 2 %; OVERLOAD 2 % → 1,2 %;
// PHONE ô tô 1,5 % → 1,2 %, xe máy 1 % → 0,6 %; OVERLOAD xe máy 2 % → 1,8 %; SPEED/PARK xe máy 3 %/0,8 % → 12 %/12 % (đoạn đo và vùng cấm đỗ nằm trên làn xe máy).
const TABLE_CAR = [['LANE', 0.3], ['SPEED', 0.03], ['PARK', 0.008], ['WRONG-TURN', 0.015], ['PHONE', 0.012], ['NO-SEATBELT', 0.05]];
const TABLE_MOTO = [['SPEED', 0.12], ['PARK', 0.12], ['WRONG-TURN', 0.015], ['NO-HELMET', 0.02], ['OVERLOAD', 0.018], ['PHONE', 0.006]];
const TABLE_HEAVY = [['SPEED', 0.02]];

// Mã lỗi (hành vi hoặc trạng thái) gắn với xe (slot = chỉ số xe + 1, gen = thế hệ sau respawn), hoặc null.
// kindName: 'car' | 'motorbike' | 'bus' | 'truck' (tên trong TRAFFIC_KINDS).
export function violatorOf32(slot, gen, kindName, seed) {
  const table = kindName === 'car' ? TABLE_CAR : kindName === 'motorbike' ? TABLE_MOTO : TABLE_HEAVY;
  const u = unitOf(seed, slot, gen, 0x51ed27);
  let acc = 0;
  for (const [code, p] of table) { acc += p; if (u < acc) return code; }
  return null;
}

// Xe chủ động vượt đèn trong chu kỳ `cycleId` (spec §7.2: hash(seed ⊕ vehicle_id ⊕ cycle_id) < rate).
export function redViolatorOf32(slot, cycleId, seed) {
  return hash32_32((seed ^ Math.imul(slot, 0x9e3779b1) ^ Math.imul(cycleId + 1, 0x85ebca77) ^ 0x7e11) >>> 0) / 4294967296 < RED_RATE_32;
}

// Phạt theo NĐ 168/2024/NĐ-CP (bảng mục 13 của spec), số tiền/điểm/nguồn đọc từ shared/catalog/penalties.json.
// verified=false → backend/web hiện "cần xác minh", không hiện số tiền.
// excessKmh: vượt bao nhiêu km/h (chỉ dùng cho SPEED).
function penaltyRuleOf32(rule, excessKmh) {
  if (!rule) return null;
  if (!rule.tiers) return rule;
  if (!Number.isFinite(excessKmh)) return null;
  for (const tier of rule.tiers) {
    if (tier.min_excess_kmh === null) return tier;
    if (tier.exclusive ? excessKmh > tier.min_excess_kmh : excessKmh >= tier.min_excess_kmh) return tier;
  }
  return null;
}

function plainPenaltyOf32(rule) {
  return {
    vnd_min: rule.vnd_min,
    vnd_max: rule.vnd_max,
    license_deduction_points: rule.license_deduction_points,
    source: rule.source,
    verified: rule.verified,
  };
}

export function penaltyOf32(code, vehicleClass, excessKmh = 0) {
  const group = vehicleClass === 'motorbike' ? 'motorbike' : 'car';
  const byClass = PENALTY_RULES[code];
  const chosen = penaltyRuleOf32(byClass && byClass[group], excessKmh) || PENALTY_UNVERIFIED;
  return plainPenaltyOf32(chosen);
}

// Chỉ số nút (chỉ số trong G.nodes) của các nút cấm rẽ trái, từ node_id ↔ osm_id của node_map.
export function restrictedNodeIndices32(G, nodeMap, ids = RESTRICTED_NODE_IDS_32) {
  const osmOf = new Map(nodeMap.map(m => [m.node_id, m.osm_id]));
  const out = [];
  for (const id of ids) {
    const osm = osmOf.get(id);
    const idx = G.nodes.findIndex(n => n.id === osm);
    if (idx >= 0) out.push(idx);
  }
  return out;
}
