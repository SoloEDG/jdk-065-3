// 静力稳定：地面支撑多边形、重心投影裕度、绕最后支撑边的越边判定、弹性支座反力。
import { MARGIN_REQUIRED_M } from './catalog';
import type { Reaction, StabilityReport, StabilityStatus, SupportSlot } from './types';
import {
  convexHull2D,
  solveLinear,
  signedEdgeDistance,
  v3,
  type P2,
  type V3,
} from '../lib/math3d';

export const GRAVITY = 9.81;
/** 支座竖向等效刚度 N/m（仅用于反力分配；同刚度下结果等价于刚性分配）。 */
const SUPPORT_K = 1.2e6;

export function plateCorners(slot: SupportSlot): P2[] {
  const h = slot.plateHalf;
  return [
    { x: slot.x - h, y: slot.z - h },
    { x: slot.x + h, y: slot.z - h },
    { x: slot.x + h, y: slot.z + h },
    { x: slot.x - h, y: slot.z + h },
  ];
}

export interface MassPoint {
  com: V3;
  massKg: number;
}

export function combineCom(points: MassPoint[]): { com: V3; massKg: number } {
  let m = 0;
  let sx = 0;
  let sy = 0;
  let sz = 0;
  for (const p of points) {
    m += p.massKg;
    sx += p.com.x * p.massKg;
    sy += p.com.y * p.massKg;
    sz += p.com.z * p.massKg;
  }
  if (m <= 0) return { com: v3(), massKg: 0 };
  return { com: v3(sx / m, sy / m, sz / m), massKg: m };
}

/** 弹簧-刚性体模型求各支座竖向反力（3 自由度：竖向沉降 + 绕 X/Z 倾斜）。 */
export function solveReactions(com: V3, massKg: number, slots: SupportSlot[]): Reaction[] {
  const gLoad = massKg * GRAVITY;
  if (slots.length === 0 || massKg <= 0) return [];
  // 单支座：全部自重由该座承担（能否不倾覆由稳定裕度门控判定）。
  if (slots.length === 1) {
    const s = slots[0];
    return [{
      slotId: s.id, name: s.name, x: s.x, z: s.z,
      reactionN: gLoad, capacityN: s.capacityN, util: gLoad / s.capacityN, uplift: false,
    }];
  }
  const refs = slots.map((s) => ({ dx: s.x - com.x, dz: s.z - com.z, k: SUPPORT_K }));
  // 未知量 [q(质心处沉降), a(绕X: 沉降随 z), b(绕Z: 沉降随 x)]
  const A = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  const rhs = [gLoad, 0, 0];
  for (const r of refs) {
    A[0][0] += r.k;
    A[0][1] += r.k * r.dz;
    A[0][2] += r.k * r.dx;
    A[1][0] += r.k * r.dz;
    A[1][1] += r.k * r.dz * r.dz;
    A[1][2] += r.k * r.dz * r.dx;
    A[2][0] += r.k * r.dx;
    A[2][1] += r.k * r.dz * r.dx;
    A[2][2] += r.k * r.dx * r.dx;
  }
  const sol = solveLinear(A, rhs);
  let q: number;
  let a: number;
  let b: number;
  if (sol) {
    [q, a, b] = sol;
  } else {
    // 支座共线导致某个刚体 DOF 不可观测：加极小对角正则后重解（不可观测转角取 0）。
    const reg = 1e-9 * A[0][0] + 1e-6;
    for (let i = 0; i < 3; i++) A[i][i] += reg;
    const sol2 = solveLinear(A, rhs);
    [q, a, b] = sol2 ?? [gLoad / (slots.length * SUPPORT_K), 0, 0];
  }
  return slots.map((s, i) => {
    const r = refs[i];
    const settlement = q + a * r.dz + b * r.dx;
    const reactionN = r.k * settlement;
    const util = reactionN / s.capacityN;
    return {
      slotId: s.id,
      name: s.name,
      x: s.x,
      z: s.z,
      reactionN: Math.max(0, reactionN),
      capacityN: s.capacityN,
      util: Math.max(0, util),
      uplift: reactionN < -1,
    };
  });
}

/**
 * 对一组质量点与已附着支座做稳定判定。
 * 支撑多边形 = 各底板角点凸包；重心投影 (com.x, com.z) 对内边求有符号距离。
 */
export function evaluateStability(points: MassPoint[], slots: SupportSlot[]): StabilityReport {
  const { com, massKg } = combineCom(points);
  const reactions = solveReactions(com, massKg, slots);
  if (slots.length === 0) {
    return {
      status: 'unsupported',
      com,
      massKg,
      hull: [],
      marginMm: -Infinity,
      pivot: null,
      reactions,
      solved: reactions.length > 0,
    };
  }
  const hull = convexHull2D(slots.flatMap(plateCorners));
  const proj: P2 = { x: com.x, y: com.z }; // 地面平面用 (x, z) 映射到二维 (x, y)
  let margin = Infinity;
  let pivot: StabilityReport['pivot'] = null;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    const d = signedEdgeDistance(proj, a, b);
    if (d < margin) {
      margin = d;
      pivot = { a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, signedMarginMm: d * 1000 };
    }
  }
  const marginMm = margin * 1000;
  const hasUplift = reactions.some((r) => r.uplift || r.util > 1);
  let status: StabilityStatus;
  if (margin < 0) status = 'tip';
  else if (margin < MARGIN_REQUIRED_M || hasUplift) status = 'caution';
  else status = 'stable';
  return { status, com, massKg, hull: hull.map((p) => ({ x: p.x, y: p.y })), marginMm, pivot, reactions, solved: true };
}
