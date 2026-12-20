#!/usr/bin/env node
// Sinh shared/gen/catalog.ts (web/functions) và outputs/hcmc-poc/catalog-gen.js (3D) từ shared/catalog/*.json.
// Chỉ dùng Node chuẩn, không thêm dependency.
// Cách dùng: node shared/scripts/gen-catalog.mjs [--ts <tệp>] [--js <tệp>] [--check]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateSchema } from './schema-validator.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CATALOG_DIR = join(ROOT, 'shared', 'catalog');
const SCHEMA_DIR = join(CATALOG_DIR, 'schema');
const DEFAULT_TS_OUT = join(ROOT, 'shared', 'gen', 'catalog.ts');
const DEFAULT_JS_OUT = join(ROOT, 'outputs', 'hcmc-poc', 'catalog-gen.js');
const HEADER = '// TỆP SINH TỰ ĐỘNG — sửa shared/catalog rồi chạy npm run gen:catalog';
const FILES = ['version', 'junctions', 'cameras', 'violations', 'penalties', 'vms', 'roles', 'ui-strings', 'scenarios', 'treasury-account', 'endpoints', 'violation-lifecycle'];

function readJson(file, label) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    throw new Error(`Không đọc được ${label}: ${error.message}`);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${label} không phải JSON hợp lệ: ${error.message}`);
  }
}

function loadCatalog() {
  const data = {};
  const errors = [];
  for (const name of FILES) {
    const jsonPath = join(CATALOG_DIR, `${name}.json`);
    const schemaPath = join(SCHEMA_DIR, `${name}.schema.json`);
    const value = readJson(jsonPath, `shared/catalog/${name}.json`);
    const schema = readJson(schemaPath, `shared/catalog/schema/${name}.schema.json`);
    for (const error of validateSchema(schema, value)) errors.push(`${name}.json ${error}`);
    data[name] = value;
  }
  if (errors.length) throw new Error(`Catalog không khớp schema:\n${errors.map(e => `  - ${e}`).join('\n')}`);
  const semantic = checkInvariants(data);
  if (semantic.length) throw new Error(`Catalog sai quan hệ:\n${semantic.map(e => `  - ${e}`).join('\n')}`);
  return data;
}

export function validateCatalogRelations(c) {
  return checkInvariants(c);
}

function checkInvariants(c) {  const errors = [];
  const dup = (label, list) => {
    const seen = new Set();
    for (const id of list) {
      if (seen.has(id)) errors.push(`${label} trùng: ${id}`);
      seen.add(id);
    }
  };
  const { clusters, junctions, nameSeparator } = c.junctions;
  dup('cluster id', clusters.map(x => x.id));
  dup('junction id', junctions.map(x => x.id));
  dup('camera id', c.cameras.cameras.map(x => x.camera_id));
  dup('violation code', c.violations.codes.map(x => x.code));
  dup('violation label', c.violations.codes.map(x => x.label));
  dup('VMS board', c.vms.boards);
  dup('role id', c.roles.roles.map(x => x.id));
  dup('scenario plate', c.scenarios.plates.map(x => x.plate));
  dup('scenario plate key', c.scenarios.plates.map(x => `${x.slot}|${x.gen}|${x.vehicle_class}`));

  const junctionById = new Map(junctions.map(j => [j.id, j]));
  const clusterById = new Map(clusters.map(cl => [cl.id, cl]));
  const cameraById = new Map(c.cameras.cameras.map(cam => [cam.camera_id, cam]));
  for (const j of junctions) {
    if (!clusterById.has(j.clusterId)) errors.push(`nút ${j.id} trỏ cluster không có: ${j.clusterId}`);
    else if (!clusterById.get(j.clusterId).junctionIds.includes(j.id)) {
      errors.push(`cụm ${j.clusterId} không liệt kê nút ${j.id}`);
    }
    if (j.signal.offsetS !== clusterById.get(j.clusterId)?.offsetS) {
      errors.push(`nút ${j.id} lệch offsetS với cụm ${j.clusterId}`);
    }
    if (j.name.includes('∩') || j.shortName.includes('∩')) errors.push(`tên nút ${j.id} còn ký hiệu ∩`);
    for (const camId of j.cameraIds) {
      const cam = cameraById.get(camId);
      if (!cam) errors.push(`nút ${j.id} trỏ camera không có: ${camId}`);
      else if (cam.junction_id !== j.id) errors.push(`camera ${camId} ghi junction_id ${cam.junction_id}, không khớp nút ${j.id}`);
    }
  }
  for (const cl of clusters) {
    for (const id of cl.junctionIds) {
      const j = junctionById.get(id);
      if (!j) errors.push(`cụm ${cl.id} trỏ nút không có: ${id}`);
      else if (j.clusterId !== cl.id) errors.push(`nút ${id} ghi clusterId ${j.clusterId}, không khớp cụm ${cl.id}`);
    }
  }
  for (const cam of c.cameras.cameras) {
    const j = junctionById.get(cam.junction_id);
    if (!j) errors.push(`camera ${cam.camera_id} trỏ nút không có: ${cam.junction_id}`);
    else if (!j.cameraIds.includes(cam.camera_id)) errors.push(`nút ${cam.junction_id} thiếu camera ${cam.camera_id}`);
    if (cam.label.includes('∩')) errors.push(`nhãn camera ${cam.camera_id} còn ký hiệu ∩`);
  }

  const codes = c.violations.codes.map(x => x.code);
  if (codes.length !== 12) errors.push(`phải có đúng 12 mã vi phạm, có ${codes.length}`);
  for (const required of ['STOP-LINE', 'NO-PRIORITY']) {
    if (!codes.includes(required)) errors.push(`thiếu mã vi phạm ${required}`);
  }
  const ruleKeys = Object.keys(c.penalties.rules);
  for (const code of codes) if (!ruleKeys.includes(code)) errors.push(`mã ${code} thiếu mức phạt`);
  for (const code of ruleKeys) if (!codes.includes(code)) errors.push(`mức phạt có mã lạ ${code}`);
  const classValues = Object.values(c.penalties.vehicleClassGroups).flat();
  dup('vehicle class trong nhóm', classValues);

  if (!junctionById.has(c.scenarios.laneBlockJunctionId)) {
    errors.push(`scenarios.laneBlockJunctionId trỏ nút không có: ${c.scenarios.laneBlockJunctionId}`);
  }
  if (c['treasury-account']?.isSample !== true) errors.push('tài khoản kho bạc phải là mẫu (isSample=true)');

  const lifecycle = c['violation-lifecycle'];
  if (lifecycle) {
    const roleIds = new Set(c.roles.roles.map(r => r.id));
    const stateById = new Map();
    for (const state of lifecycle.states) {
      if (stateById.has(state.id)) errors.push(`trạng thái vòng đời trùng: ${state.id}`);
      stateById.set(state.id, state);
    }
    const initial = stateById.get(lifecycle.initialState);
    if (!initial) errors.push(`vòng đời: initialState không có trong states: ${lifecycle.initialState}`);
    else if (initial.terminal) errors.push(`vòng đời: initialState ${lifecycle.initialState} không được là trạng thái cuối`);
    if (!Number.isInteger(lifecycle.licensePointsMax) || lifecycle.licensePointsMax < 1) {
      errors.push('vòng đời: licensePointsMax phải là số nguyên dương');
    }
    const seenEdges = new Set();
    const outgoing = new Map(lifecycle.states.map(s => [s.id, 0]));
    const effectTypes = new Set(['deduct_points', 'refund_points', 'allow_payment']);
    for (const t of lifecycle.transitions) {
      const from = stateById.get(t.from);
      const to = stateById.get(t.to);
      if (!from) errors.push(`vòng đời: cạnh từ trạng thái lạ: ${t.from}`);
      if (!to) errors.push(`vòng đời: cạnh tới trạng thái lạ: ${t.to}`);
      const edge = `${t.from}|${t.to}`;
      if (seenEdges.has(edge)) errors.push(`vòng đời: cạnh trùng: ${edge}`);
      seenEdges.add(edge);
      if (from && from.terminal) errors.push(`vòng đời: trạng thái cuối ${t.from} không được có cạnh ra`);
      if (from) outgoing.set(t.from, (outgoing.get(t.from) ?? 0) + 1);
      for (const role of t.roles) if (!roleIds.has(role)) errors.push(`vòng đời: cạnh ${edge} dùng vai trò lạ: ${role}`);
      const effects = new Set(t.effects);
      for (const effect of effects) if (!effectTypes.has(effect)) errors.push(`vòng đời: cạnh ${edge} có hiệu ứng lạ: ${effect}`);
      if (from && to) {
        const deltaPoints = to.pointsDeducted && !from.pointsDeducted ? 'deduct_points'
          : from.pointsDeducted && !to.pointsDeducted ? 'refund_points' : null;
        if (deltaPoints === 'deduct_points' && !effects.has('deduct_points')) errors.push(`vòng đời: cạnh ${edge} thiếu hiệu ứng deduct_points`);
        if (deltaPoints === 'refund_points' && !effects.has('refund_points')) errors.push(`vòng đời: cạnh ${edge} thiếu hiệu ứng refund_points`);
        if (deltaPoints !== 'deduct_points' && effects.has('deduct_points')) errors.push(`vòng đời: cạnh ${edge} thừa hiệu ứng deduct_points`);
        if (deltaPoints !== 'refund_points' && effects.has('refund_points')) errors.push(`vòng đời: cạnh ${edge} thừa hiệu ứng refund_points`);
        const opensPayment = to.paymentAllowed && !from.paymentAllowed;
        if (opensPayment !== effects.has('allow_payment')) errors.push(`vòng đời: cạnh ${edge} lệch hiệu ứng allow_payment`);
        if (from.paymentAllowed && to.paymentAllowed) errors.push(`vòng đời: cạnh ${edge} giữ nguyên paymentAllowed`);
      }
    }
    for (const state of lifecycle.states) {
      if (!state.terminal && outgoing.get(state.id) === 0) errors.push(`vòng đời: trạng thái ${state.id} không có cạnh ra nhưng chưa terminal`);
    }
  }
  return errors;
}

function buildModel(c) {
  const { clusters, junctions, nameSeparator } = c.junctions;
  const cameras = c.cameras.cameras;
  const violations = c.violations.codes;
  const codes = violations.map(x => x.code);
  const groupOrder = ['signal', 'agent', 'behavior', 'trait', 'priority'];
  const groups = Object.fromEntries(groupOrder.map(g => [g, []]));
  for (const item of violations) groups[item.group].push(item.code);
  const labels = Object.fromEntries(violations.map(x => [x.code, x.label]));
  const restricted = junctions.filter(j => j.restrictedLeftTurn).map(j => j.id);
  const signalPlan = junctions.map(j => ({
    node_id: j.id,
    osm_id: j.osmId,
    group_axis_deg: j.signal.groupAxisDeg,
    offset_s: j.signal.offsetS,
    name: j.shortName,
  }));
  const nodeMap32 = junctions.map(j => ({
    node_id: j.id,
    osm_id: j.osmId,
    label: j.name,
    prefix: j.prefix,
    x: j.x,
    z: j.z,
    cluster_id: j.clusterId,
    camera_id: j.cameraIds.length ? j.cameraIds[0] : null,
    has_vms: j.hasVms,
  }));
  const cameras32 = cameras.map(cam => ({ ...cam, node_id: cam.junction_id }));
  const roleLabels = Object.fromEntries(c.roles.roles.map(r => [r.id, r.label]));
  return {
    CATALOG_VERSION: c.version.version,
    CATALOG_UPDATED_AT: c.version.updatedAt,
    JUNCTION_NAME_SEPARATOR: nameSeparator,
    CLUSTERS: clusters,
    JUNCTIONS: junctions,
    RESTRICTED_NODE_IDS: restricted,
    SIGNAL_PLAN_32: signalPlan,
    CAMERAS: cameras,
    CAMERAS_32: cameras32,
    NODE_MAP_32: nodeMap32,
    VIOLATION_CODES: codes,
    VIOLATION_LABELS: labels,
    VIOLATION_LABEL_FALLBACK: c.violations.fallbackLabel,
    VIOLATION_GROUPS: groups,
    VIOLATION_BEHAVIOR_CODES: groups.behavior,
    VIOLATION_TRAIT_CODES: groups.trait,
    VIOLATION_AGENT_CODES: groups.agent,
    PENALTY_UNVERIFIED: c.penalties.unverified,
    PENALTY_RULES: c.penalties.rules,
    PENALTY_VEHICLE_CLASS_GROUPS: c.penalties.vehicleClassGroups,
    VMS_IDS: c.vms.boards,
    VMS_MODES: c.vms.modes,
    VMS_TEXT_MAX: c.vms.textMax,
    ROLES: c.roles.roles,
    ROLE_LABELS: roleLabels,
    ROLE_LABEL_FALLBACK: c.roles.fallbackLabel,
    VIOLATION_STATUS_LABELS: c['ui-strings'].violationStatusLabels,
    COMPLAINT_KIND_LABELS: c['ui-strings'].complaintKindLabels,
    COMPLAINT_STATUS_LABELS: c['ui-strings'].complaintStatusLabels,
    EVIDENCE_KIND_LABELS: c['ui-strings'].evidenceKindLabels,
    EVIDENCE_KIND_FALLBACK: c['ui-strings'].evidenceKindFallback,
    SCENARIO_LANE_BLOCK_JUNCTION_ID: c.scenarios.laneBlockJunctionId,
    SCENARIO_PLATES: c.scenarios.plates,
    SEED_PLATES: c.scenarios.seed,
    PLATE_SERIES: c.scenarios.series,
    PLATE_COLORS: c.scenarios.colors,
    TREASURY_ACCOUNT: c['treasury-account'],
    DEFAULT_API_BASE: c.endpoints.apiBase,
    DEFAULT_CAMERA_ID: cameras.length ? cameras[0].camera_id : null,
    VIOLATION_LIFECYCLE: c['violation-lifecycle'],
  };
}

const literal = value => JSON.stringify(value, null, 2);

function generateTs(model) {
  const lines = [
    HEADER,
    `// Nguồn: shared/catalog/version.json (phiên bản ${model.CATALOG_VERSION}, ${model.CATALOG_UPDATED_AT}). Không sửa tay.`,
    '// Dùng cho web, Vercel Functions và shared/rules.',
    '',
    `export type ViolationGroup = ${Object.keys(model.VIOLATION_GROUPS).map(g => JSON.stringify(g)).join(' | ')};`,
    `export type ViolationCode = ${model.VIOLATION_CODES.map(c => JSON.stringify(c)).join(' | ')};`,
    `export type RoleId = ${model.ROLES.map(r => JSON.stringify(r.id)).join(' | ')};`,
    'export type VehicleClassGroup = "car" | "motorbike";',
    '',
    'export interface Cluster {',
    '  id: string;',
    '  name: string;',
    '  offsetS: number;',
    '  junctionIds: string[];',
    '}',
    '',
    'export interface SignalTiming {',
    '  groupAxisDeg: number;',
    '  offsetS: number;',
    '}',
    '',
    'export interface Junction {',
    '  id: string;',
    '  name: string;',
    '  shortName: string;',
    '  prefix: string;',
    '  osmId: number;',
    '  x: number;',
    '  z: number;',
    '  clusterId: string;',
    '  cameraIds: string[];',
    '  hasVms: boolean;',
    '  restrictedLeftTurn: boolean;',
    '  signal: SignalTiming;',
    '}',
    '',
    'export interface SignalPlanRow {',
    '  node_id: string;',
    '  osm_id: number;',
    '  group_axis_deg: number;',
    '  offset_s: number;',
    '  name: string;',
    '}',
    '',
    'export interface Camera {',
    '  camera_id: string;',
    '  junction_id: string;',
    '  x: number;',
    '  z: number;',
    '  height_m: number;',
    '  yaw_deg: number;',
    '  pitch_deg: number;',
    '  fov_deg: number;',
    '  range_m: number;',
    '  label: string;',
    '}',
    '',
    'export interface PenaltyPolicy {',
    '  vnd_min: number | null;',
    '  vnd_max: number | null;',
    '  license_deduction_points: number | null;',
    '  source: string;',
    '  verified: boolean;',
    '}',
    '',
    'export interface PenaltyTier extends PenaltyPolicy {',
    '  min_excess_kmh: number | null;',
    '  exclusive: boolean;',
    '}',
    '',
    'export interface PenaltyTiered {',
    '  tiers: PenaltyTier[];',
    '}',
    '',
    'export type PenaltyRule = PenaltyPolicy | PenaltyTiered;',
    '',
    'export interface Role {',
    '  id: RoleId;',
    '  label: string;',
    '}',
    '',
    'export interface ScenarioPlate {',
    '  slot: number;',
    '  gen: number;',
    '  plate: string;',
    '  vehicle_class: "car" | "motorbike";',
    '}',
    '',
    'export interface TreasuryAccount {',
    '  beneficiaryName: string;',
    '  accountHolder: string;',
    '  bankName: string;',
    '  bankBin: string;',
    '  accountNumber: string;',
    '  currency: string;',
    '  isSample: boolean;',
    '  note: string;',
    '}',
    '',
    'export type LifecycleEffect = "deduct_points" | "refund_points" | "allow_payment";',
    '',
    'export interface ViolationLifecycleState {',
    '  id: string;',
    '  terminal: boolean;',
    '  pointsDeducted: boolean;',
    '  paymentAllowed: boolean;',
    '}',
    '',
    'export interface ViolationLifecycleTransition {',
    '  from: string;',
    '  to: string;',
    '  roles: RoleId[];',
    '  effects: LifecycleEffect[];',
    '}',
    '',
    'export interface ViolationLifecycle {',
    '  initialState: string;',
    '  licensePointsMax: number;',
    '  states: ViolationLifecycleState[];',
    '  transitions: ViolationLifecycleTransition[];',
    '}',
    '',
    'export const CATALOG_VERSION: number = ' + model.CATALOG_VERSION + ';',
    'export const CATALOG_UPDATED_AT: string = ' + JSON.stringify(model.CATALOG_UPDATED_AT) + ';',
    'export const JUNCTION_NAME_SEPARATOR: string = ' + JSON.stringify(model.JUNCTION_NAME_SEPARATOR) + ';',
    'export const CLUSTERS: readonly Cluster[] = ' + literal(model.CLUSTERS) + ';',
    'export const JUNCTIONS: readonly Junction[] = ' + literal(model.JUNCTIONS) + ';',
    'export const RESTRICTED_NODE_IDS: readonly string[] = ' + literal(model.RESTRICTED_NODE_IDS) + ';',
    'export const SIGNAL_PLAN_32: readonly SignalPlanRow[] = ' + literal(model.SIGNAL_PLAN_32) + ';',
    'export const CAMERAS: readonly Camera[] = ' + literal(model.CAMERAS) + ';',
    'export const VIOLATION_CODES: readonly ViolationCode[] = ' + literal(model.VIOLATION_CODES) + ';',
    'export const VIOLATION_LABELS: Readonly<Record<ViolationCode, string>> = ' + literal(model.VIOLATION_LABELS) + ';',
    'export const VIOLATION_LABEL_FALLBACK: string = ' + JSON.stringify(model.VIOLATION_LABEL_FALLBACK) + ';',
    'export const VIOLATION_GROUPS: Readonly<Record<ViolationGroup, readonly ViolationCode[]>> = ' + literal(model.VIOLATION_GROUPS) + ';',
    'export const VIOLATION_BEHAVIOR_CODES: readonly ViolationCode[] = ' + literal(model.VIOLATION_BEHAVIOR_CODES) + ';',
    'export const VIOLATION_TRAIT_CODES: readonly ViolationCode[] = ' + literal(model.VIOLATION_TRAIT_CODES) + ';',
    'export const VIOLATION_AGENT_CODES: readonly ViolationCode[] = ' + literal(model.VIOLATION_AGENT_CODES) + ';',
    'export const PENALTY_UNVERIFIED: PenaltyPolicy = ' + literal(model.PENALTY_UNVERIFIED) + ';',
    'export const PENALTY_RULES: Readonly<Record<ViolationCode, Readonly<Record<VehicleClassGroup, PenaltyRule>>>> = ' + literal(model.PENALTY_RULES) + ';',
    'export const PENALTY_VEHICLE_CLASS_GROUPS: Readonly<Record<VehicleClassGroup, readonly string[]>> = ' + literal(model.PENALTY_VEHICLE_CLASS_GROUPS) + ';',
    'export const VMS_IDS: readonly string[] = ' + literal(model.VMS_IDS) + ';',
    'export const VMS_MODES: readonly string[] = ' + literal(model.VMS_MODES) + ';',
    'export const VMS_TEXT_MAX: number = ' + model.VMS_TEXT_MAX + ';',
    'export const ROLES: readonly Role[] = ' + literal(model.ROLES) + ';',
    'export const ROLE_LABELS: Readonly<Record<string, string>> = ' + literal(model.ROLE_LABELS) + ';',
    'export const ROLE_LABEL_FALLBACK: string = ' + JSON.stringify(model.ROLE_LABEL_FALLBACK) + ';',
    'export const VIOLATION_STATUS_LABELS: Readonly<Record<string, string>> = ' + literal(model.VIOLATION_STATUS_LABELS) + ';',
    'export const COMPLAINT_KIND_LABELS: Readonly<Record<string, string>> = ' + literal(model.COMPLAINT_KIND_LABELS) + ';',
    'export const COMPLAINT_STATUS_LABELS: Readonly<Record<"officer" | "citizen", Readonly<Record<string, string>>>> = ' + literal(model.COMPLAINT_STATUS_LABELS) + ';',
    'export const EVIDENCE_KIND_LABELS: Readonly<Record<string, string>> = ' + literal(model.EVIDENCE_KIND_LABELS) + ';',
    'export const EVIDENCE_KIND_FALLBACK: string = ' + JSON.stringify(model.EVIDENCE_KIND_FALLBACK) + ';',
    'export const SCENARIO_LANE_BLOCK_JUNCTION_ID: string = ' + JSON.stringify(model.SCENARIO_LANE_BLOCK_JUNCTION_ID) + ';',
    'export const SCENARIO_PLATES: readonly ScenarioPlate[] = ' + literal(model.SCENARIO_PLATES) + ';',
    'export const SEED_PLATES: number = ' + model.SEED_PLATES + ';',
    'export const PLATE_SERIES: string = ' + JSON.stringify(model.PLATE_SERIES) + ';',
    'export const PLATE_COLORS: readonly string[] = ' + literal(model.PLATE_COLORS) + ';',
    'export const TREASURY_ACCOUNT: TreasuryAccount = ' + literal(model.TREASURY_ACCOUNT) + ';',
    'export const DEFAULT_API_BASE: string = ' + JSON.stringify(model.DEFAULT_API_BASE) + ';',
    'export const DEFAULT_CAMERA_ID: string = ' + JSON.stringify(model.DEFAULT_CAMERA_ID) + ';',
    'export const VIOLATION_LIFECYCLE: ViolationLifecycle = ' + literal(model.VIOLATION_LIFECYCLE) + ';',
    '',
  ];
  return lines.join('\n');
}

function generateJs(model) {
  const lines = [
    HEADER,
    `// Nguồn: shared/catalog/version.json (phiên bản ${model.CATALOG_VERSION}, ${model.CATALOG_UPDATED_AT}). Không sửa tay.`,
    '// ESM thuần cho 3D (outputs/hcmc-poc), không bundler.',
    '',
    'const __freeze = value => {',
    "  if (value && typeof value === 'object' && !Object.isFrozen(value)) {",
    '    Object.freeze(value);',
    '    for (const key of Object.keys(value)) __freeze(value[key]);',
    '  }',
    '  return value;',
    '};',
    '',
    'export const CATALOG_VERSION = ' + model.CATALOG_VERSION + ';',
    'export const CATALOG_UPDATED_AT = ' + JSON.stringify(model.CATALOG_UPDATED_AT) + ';',
    'export const JUNCTION_NAME_SEPARATOR = ' + JSON.stringify(model.JUNCTION_NAME_SEPARATOR) + ';',
    'export const CLUSTERS = __freeze(' + literal(model.CLUSTERS) + ');',
    'export const JUNCTIONS = __freeze(' + literal(model.JUNCTIONS) + ');',
    'export const RESTRICTED_NODE_IDS = __freeze(' + literal(model.RESTRICTED_NODE_IDS) + ');',
    'export const SIGNAL_PLAN_32 = __freeze(' + literal(model.SIGNAL_PLAN_32) + ');',
    'export const CAMERAS = __freeze(' + literal(model.CAMERAS) + ');',
    'export const CAMERAS_32 = __freeze(' + literal(model.CAMERAS_32) + ');',
    'export const NODE_MAP_32 = __freeze(' + literal(model.NODE_MAP_32) + ');',
    'export const VIOLATION_CODES = __freeze(' + literal(model.VIOLATION_CODES) + ');',
    'export const VIOLATION_LABELS = __freeze(' + literal(model.VIOLATION_LABELS) + ');',
    'export const VIOLATION_LABEL_FALLBACK = ' + JSON.stringify(model.VIOLATION_LABEL_FALLBACK) + ';',
    'export const VIOLATION_GROUPS = __freeze(' + literal(model.VIOLATION_GROUPS) + ');',
    'export const VIOLATION_BEHAVIOR_CODES = __freeze(' + literal(model.VIOLATION_BEHAVIOR_CODES) + ');',
    'export const VIOLATION_TRAIT_CODES = __freeze(' + literal(model.VIOLATION_TRAIT_CODES) + ');',
    'export const VIOLATION_AGENT_CODES = __freeze(' + literal(model.VIOLATION_AGENT_CODES) + ');',
    'export const PENALTY_UNVERIFIED = __freeze(' + literal(model.PENALTY_UNVERIFIED) + ');',
    'export const PENALTY_RULES = __freeze(' + literal(model.PENALTY_RULES) + ');',
    'export const PENALTY_VEHICLE_CLASS_GROUPS = __freeze(' + literal(model.PENALTY_VEHICLE_CLASS_GROUPS) + ');',
    'export const VMS_IDS = __freeze(' + literal(model.VMS_IDS) + ');',
    'export const VMS_MODES = __freeze(' + literal(model.VMS_MODES) + ');',
    'export const VMS_TEXT_MAX = ' + model.VMS_TEXT_MAX + ';',
    'export const ROLES = __freeze(' + literal(model.ROLES) + ');',
    'export const ROLE_LABELS = __freeze(' + literal(model.ROLE_LABELS) + ');',
    'export const ROLE_LABEL_FALLBACK = ' + JSON.stringify(model.ROLE_LABEL_FALLBACK) + ';',
    'export const VIOLATION_STATUS_LABELS = __freeze(' + literal(model.VIOLATION_STATUS_LABELS) + ');',
    'export const COMPLAINT_KIND_LABELS = __freeze(' + literal(model.COMPLAINT_KIND_LABELS) + ');',
    'export const COMPLAINT_STATUS_LABELS = __freeze(' + literal(model.COMPLAINT_STATUS_LABELS) + ');',
    'export const EVIDENCE_KIND_LABELS = __freeze(' + literal(model.EVIDENCE_KIND_LABELS) + ');',
    'export const EVIDENCE_KIND_FALLBACK = ' + JSON.stringify(model.EVIDENCE_KIND_FALLBACK) + ';',
    'export const SCENARIO_LANE_BLOCK_JUNCTION_ID = ' + JSON.stringify(model.SCENARIO_LANE_BLOCK_JUNCTION_ID) + ';',
    'export const SCENARIO_PLATES = __freeze(' + literal(model.SCENARIO_PLATES) + ');',
    'export const SEED_PLATES = ' + model.SEED_PLATES + ';',
    'export const PLATE_SERIES = ' + JSON.stringify(model.PLATE_SERIES) + ';',
    'export const PLATE_COLORS = __freeze(' + literal(model.PLATE_COLORS) + ');',
    'export const TREASURY_ACCOUNT = __freeze(' + literal(model.TREASURY_ACCOUNT) + ');',
    'export const DEFAULT_API_BASE = ' + JSON.stringify(model.DEFAULT_API_BASE) + ';',
    'export const DEFAULT_CAMERA_ID = ' + JSON.stringify(model.DEFAULT_CAMERA_ID) + ';',
    'export const VIOLATION_LIFECYCLE = __freeze(' + literal(model.VIOLATION_LIFECYCLE) + ');',
    '',
  ];
  return lines.join('\n');
}

function parseArgs(argv) {
  const options = { ts: DEFAULT_TS_OUT, js: DEFAULT_JS_OUT, check: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--ts' || arg === '--js') {
      const value = argv[++i];
      if (!value || value.startsWith('--')) throw new Error(`${arg} cần đường dẫn tệp`);
      options[arg.slice(2)] = resolve(value);
    } else if (arg === '--check') {
      options.check = true;
    } else {
      throw new Error('Cách dùng: node shared/scripts/gen-catalog.mjs [--ts <tệp>] [--js <tệp>] [--check]');
    }
  }
  return options;
}

const sameText = (a, b) => a.replace(/\r\n/g, '\n') === b.replace(/\r\n/g, '\n');

function writeOrCheck(file, content, check) {
  if (check) {
    if (!existsSync(file) || !sameText(readFileSync(file, 'utf8'), content)) throw new Error(`Tệp sinh lệch: ${file}`);
    return 'khớp';
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content, 'utf8');
  return 'đã ghi';
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const catalog = loadCatalog();
  const model = buildModel(catalog);
  const ts = generateTs(model);
  const js = generateJs(model);
  const tsStatus = writeOrCheck(options.ts, ts, options.check);
  const jsStatus = writeOrCheck(options.js, js, options.check);
  const ruleCount = Object.keys(model.PENALTY_RULES).length;
  console.log(`catalog v${model.CATALOG_VERSION} (${model.CATALOG_UPDATED_AT}): ${model.JUNCTIONS.length} nút, ${model.CLUSTERS.length} cụm, ${model.CAMERAS.length} camera, ${model.VIOLATION_CODES.length} mã vi phạm, ${ruleCount} bảng phạt, ${model.VMS_IDS.length} bảng VMS, ${model.SCENARIO_PLATES.length} biển kịch bản`);
  console.log(`${tsStatus}: ${options.ts}`);
  console.log(`${jsStatus}: ${options.js}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(`gen-catalog: ${error.message}`);
    process.exit(1);
  }
}
