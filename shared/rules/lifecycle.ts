// Máy trạng thái vòng đời vi phạm — đọc bảng chuyển trạng thái, vai trò và hiệu ứng từ
// shared/catalog/violation-lifecycle.json (qua shared/gen/catalog.ts do codegen sinh).
// Mọi hàm đều thuần, không đọc giờ hệ thống, không ghi dữ liệu (M1-RULES, PLAN-2026-12 §4.1).
import { VIOLATION_LIFECYCLE } from '../gen/catalog.ts';
import type { ViolationLifecycleState, ViolationLifecycleTransition } from '../gen/catalog.ts';
import { pointsOfViolation } from './penalty.ts';
import type { ViolationLike } from './penalty.ts';

export type LifecycleEffectType = 'deduct_points' | 'refund_points' | 'allow_payment';

export interface LifecycleEffect {
  type: LifecycleEffectType;
  points?: number;
}

export interface Actor {
  id?: string;
  username?: string;
  role: string;
  [key: string]: unknown;
}

export type ActorInput = string | Actor;

export interface ViolationRecord extends ViolationLike {
  id?: string;
  status: string;
  points_deducted?: number;
  review?: Record<string, unknown> | null;
  updated_at?: string;
  [key: string]: unknown;
}

export interface TransitionResult<R extends ViolationRecord = ViolationRecord> {
  record: R;
  effects: LifecycleEffect[];
}

export class TransitionError extends Error {
  code: 'INVALID_TRANSITION' | 'ROLE_FORBIDDEN';
  from: string;
  to: string;
  role: string;

  constructor(code: 'INVALID_TRANSITION' | 'ROLE_FORBIDDEN', message: string, from: string, to: string, role: string) {
    super(message);
    this.name = 'TransitionError';
    this.code = code;
    this.from = from;
    this.to = to;
    this.role = role;
  }
}

const STATE_BY_ID = new Map<string, ViolationLifecycleState>(
  VIOLATION_LIFECYCLE.states.map(state => [state.id, state]),
);
const TRANSITION_BY_EDGE = new Map<string, ViolationLifecycleTransition>(
  VIOLATION_LIFECYCLE.transitions.map(transition => [`${transition.from}|${transition.to}`, transition]),
);

const edgeKey = (from: string, to: string): string => `${from}|${to}`;

export function initialState(): string {
  return VIOLATION_LIFECYCLE.initialState;
}

export function licensePointsMax(): number {
  return VIOLATION_LIFECYCLE.licensePointsMax;
}

export function isViolationStatus(status: unknown): status is string {
  return typeof status === 'string' && STATE_BY_ID.has(status);
}

export function lifecycleState(status: string): ViolationLifecycleState | null {
  return STATE_BY_ID.get(status) ?? null;
}

export function isTerminalStatus(status: string): boolean {
  return STATE_BY_ID.get(status)?.terminal === true;
}

export function isPaymentAllowed(status: string): boolean {
  return STATE_BY_ID.get(status)?.paymentAllowed === true;
}

export function pointsDeductedInStatus(status: string): boolean {
  return STATE_BY_ID.get(status)?.pointsDeducted === true;
}

export function allowedRoles(from: string, to: string): readonly string[] {
  return TRANSITION_BY_EDGE.get(edgeKey(from, to))?.roles ?? [];
}

export function canTransition(from: string, to: string, role: string): boolean {
  if (typeof from !== 'string' || typeof to !== 'string' || typeof role !== 'string') return false;
  const transition = TRANSITION_BY_EDGE.get(edgeKey(from, to));
  return !!transition && (transition.roles as readonly string[]).includes(role);
}

export function availableTransitions(from: string, role: string): readonly ViolationLifecycleTransition[] {
  if (typeof from !== 'string' || typeof role !== 'string') return [];
  return VIOLATION_LIFECYCLE.transitions.filter(t => t.from === from && (t.roles as readonly string[]).includes(role));
}

// Chỉ nộp được khi trạng thái cho phép nộp (notified) và đúng vai trò nộp.
export function canPay(recordOrStatus: ViolationRecord | string, role = 'citizen'): boolean {
  const status = typeof recordOrStatus === 'string' ? recordOrStatus : recordOrStatus?.status;
  if (typeof status !== 'string' || !isPaymentAllowed(status)) return false;
  return canTransition(status, 'paid', role);
}

function roleOf(actor: ActorInput): string {
  if (typeof actor === 'string') return actor;
  return actor && typeof actor === 'object' && typeof actor.role === 'string' ? actor.role : '';
}

function actorIdOf(actor: ActorInput, role: string): string {
  if (typeof actor === 'string') return actor;
  if (!actor || typeof actor !== 'object') return role;
  if (typeof actor.id === 'string' && actor.id) return actor.id;
  if (typeof actor.username === 'string' && actor.username) return actor.username;
  return role;
}

function currentPoints(record: ViolationRecord): number {
  return typeof record.points_deducted === 'number' && Number.isFinite(record.points_deducted)
    ? Math.max(0, record.points_deducted) : 0;
}

// Chuyển trạng thái thuần: trả bản ghi mới và danh sách hiệu ứng (trừ/hoàn điểm, cho phép nộp).
// Sai cạnh → TransitionError INVALID_TRANSITION; sai vai trò → TransitionError ROLE_FORBIDDEN.
export function applyTransition<R extends ViolationRecord>(
  record: R,
  to: string,
  actor: ActorInput,
  now: string,
): TransitionResult<R> {
  const from = record?.status;
  const role = roleOf(actor);
  const actorId = actorIdOf(actor, role);
  const transition = TRANSITION_BY_EDGE.get(edgeKey(from, to));
  if (!transition) {
    throw new TransitionError('INVALID_TRANSITION', `Không thể chuyển ${from} → ${to}`, from, to, role);
  }
  if (!(transition.roles as readonly string[]).includes(role)) {
    throw new TransitionError('ROLE_FORBIDDEN', `Vai trò ${role} không được chuyển ${from} → ${to}`, from, to, role);
  }

  const effects: LifecycleEffect[] = [];
  let pointsHeld = currentPoints(record);
  for (const effect of transition.effects as LifecycleEffectType[]) {
    if (effect === 'deduct_points') {
      if (pointsHeld > 0) {
        // Đã trừ trước đó → không trừ lần hai.
        effects.push({ type: 'deduct_points', points: 0 });
      } else {
        const points = Math.max(0, pointsOfViolation(record));
        pointsHeld = points;
        effects.push({ type: 'deduct_points', points });
      }
    } else if (effect === 'refund_points') {
      const fromState = STATE_BY_ID.get(from);
      const points = pointsHeld > 0 ? pointsHeld
        : fromState?.pointsDeducted ? Math.max(0, pointsOfViolation(record)) : 0;
      pointsHeld = 0;
      effects.push({ type: 'refund_points', points });
    } else if (effect === 'allow_payment') {
      effects.push({ type: 'allow_payment' });
    }
  }

  const nextRecord = {
    ...record,
    status: to,
    points_deducted: pointsHeld,
    updated_at: now,
    review: { by: actorId, role, at: now },
  } as R;
  return { record: nextRecord, effects };
}
