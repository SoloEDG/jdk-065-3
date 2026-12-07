// 三维向量、凸多面体碰撞（SAT）、二维凸包与线性求解 —— 雕塑装配引擎的数学基础。
// 全部为无依赖纯函数，可在浏览器与 node（tsx）中运行。

export type V3 = { x: number; y: number; z: number };
export type P2 = { x: number; y: number };

export const v3 = (x = 0, y = 0, z = 0): V3 => ({ x, y, z });
export const vadd = (a: V3, b: V3): V3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const vsub = (a: V3, b: V3): V3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const vscale = (a: V3, s: number): V3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
export const vdot = (a: V3, b: V3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const vcross = (a: V3, b: V3): V3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
export const vlen = (a: V3): number => Math.hypot(a.x, a.y, a.z);
export const vnorm = (a: V3): V3 => {
  const l = vlen(a) || 1;
  return vscale(a, 1 / l);
};
export const vlerp = (a: V3, b: V3, t: number): V3 => vadd(a, vscale(vsub(b, a), t));
export const p2 = (x: number, y: number): P2 => ({ x, y });
export const p2dist = (a: P2, b: P2): number => Math.hypot(a.x - b.x, a.y - b.y);

/** 绕任意轴旋转（Rodrigues），用于倒塌演示。 */
export function rotateAxis(p: V3, origin: V3, axis: V3, angleRad: number): V3 {
  const a = vnorm(axis);
  const v = vsub(p, origin);
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  return vadd(
    origin,
    vadd(
      vadd(vscale(v, c), vscale(vcross(a, v), s)),
      vscale(a, vdot(a, v) * (1 - c)),
    ),
  );
}

/** 凸多面体：顶点 + 面（顶点索引环，环绕方向任意，法线按 Newell 计算）。 */
export interface Poly {
  vertices: V3[];
  faces: number[][];
}

export function faceNormal(poly: Poly, face: number[]): V3 {
  let nx = 0;
  let ny = 0;
  let nz = 0;
  for (let i = 0; i < face.length; i++) {
    const a = poly.vertices[face[i]];
    const b = poly.vertices[face[(i + 1) % face.length]];
    nx += (a.y - b.y) * (a.z + b.z);
    ny += (a.z - b.z) * (a.x + b.x);
    nz += (a.x - b.x) * (a.y + b.y);
  }
  const n = { x: nx, y: ny, z: nz };
  return vlen(n) < 1e-12 ? v3(0, 1, 0) : vnorm(n);
}

function polyEdgeDirs(poly: Poly): V3[] {
  const out: V3[] = [];
  const seen = new Set<string>();
  for (const f of poly.faces) {
    for (let i = 0; i < f.length; i++) {
      const a = poly.vertices[f[i]];
      const b = poly.vertices[f[(i + 1) % f.length]];
      const d = vsub(b, a);
      if (vlen(d) < 1e-9) continue;
      const n = vnorm(d);
      const key = `${n.x.toFixed(4)},${n.y.toFixed(4)},${n.z.toFixed(4)}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push(n);
      }
    }
  }
  return out;
}

export interface SatHit {
  depth: number;
  axis: V3;
}

/**
 * 两个凸多面体的 SAT 碰撞检测。
 * 返回最小穿透深度与分离轴；不相交返回 null。
 */
export function satPenetration(a: Poly, b: Poly, eps = 1e-7): SatHit | null {
  const axes: V3[] = [];
  for (const f of a.faces) axes.push(faceNormal(a, f));
  for (const f of b.faces) axes.push(faceNormal(b, f));
  const ea = polyEdgeDirs(a);
  const eb = polyEdgeDirs(b);
  for (const x of ea) {
    for (const y of eb) {
      const c = vcross(x, y);
      if (vlen(c) > 1e-6) axes.push(vnorm(c));
    }
  }
  let best: SatHit | null = null;
  for (const raw of axes) {
    const n = vnorm(raw);
    let amin = Infinity;
    let amax = -Infinity;
    for (const v of a.vertices) {
      const d = vdot(v, n);
      if (d < amin) amin = d;
      if (d > amax) amax = d;
    }
    let bmin = Infinity;
    let bmax = -Infinity;
    for (const v of b.vertices) {
      const d = vdot(v, n);
      if (d < bmin) bmin = d;
      if (d > bmax) bmax = d;
    }
    const overlap = Math.min(amax, bmax) - Math.max(amin, bmin);
    if (overlap <= eps) return null; // 存在分离轴
    if (!best || overlap < best.depth) best = { depth: overlap, axis: n };
  }
  return best;
}

/** 二维凸包（单调链），返回逆时针顶点。输入为地面 XZ 点。 */
export function convexHull2D(points: P2[]): P2[] {
  const pts = points
    .map((p) => ({ ...p }))
    .sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
  const uniq: P2[] = [];
  for (const p of pts) {
    const last = uniq[uniq.length - 1];
    if (!last || Math.abs(last.x - p.x) > 1e-9 || Math.abs(last.y - p.y) > 1e-9) uniq.push(p);
  }
  if (uniq.length <= 2) return uniq;
  const cross = (o: P2, a: P2, b: P2) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: P2[] = [];
  for (const p of uniq) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 1e-10)
      lower.pop();
    lower.push(p);
  }
  const upper: P2[] = [];
  for (let i = uniq.length - 1; i >= 0; i--) {
    const p = uniq[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 1e-10)
      upper.pop();
    upper.push(p);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

/** 点到有向边（CCW 凸包边）的有符号距离：内部为正。 */
export function signedEdgeDistance(p: P2, a: P2, b: P2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l = Math.hypot(dx, dy) || 1;
  // CCW 边的左侧为内部：cross(edge, p-a)/|edge|
  return (dx * (p.y - a.y) - dy * (p.x - a.x)) / l;
}

/** 高斯消元解线性方程组（部分主元）。 */
export function solveLinear(A: number[][], rhs: number[]): number[] | null {
  const n = rhs.length;
  const m = A.map((row, i) => [...row, rhs[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(m[r][col]) > Math.abs(m[piv][col])) piv = r;
    if (Math.abs(m[piv][col]) < 1e-12) return null;
    [m[col], m[piv]] = [m[piv], m[col]];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = m[r][col] / m[col][col];
      for (let c = col; c <= n; c++) m[r][c] -= f * m[col][c];
    }
  }
  return m.map((row, i) => row[n] / m[i][i]);
}

/** 稳定的字符串校验和（FNV-1a 32bit，十六进制），用于证明两个顺序终态相同。 */
export function checksum(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export const clamp = (n: number, a: number, b: number): number => Math.max(a, Math.min(b, n));
export const rad = (deg: number): number => (deg * Math.PI) / 180;
export const deg = (r: number): number => (r * 180) / Math.PI;
export const round = (n: number, digits = 0): number => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};
