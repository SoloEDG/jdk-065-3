// 准晶拓扑：复用既有黄金三角细分生成十重准晶砖网，缩放到米并构建接缝/边界边/支座锚固。
import { makeTiling } from '../../features/growth/model/seed';
import type { Tile as BaseTile } from '../../shared/document';
import {
  CONTOUR_CENTER,
  JOINT_INSET_M,
  SCALE_M,
  SUPPORT_SLOT_DEFS,
  materialOf,
  resolveTileParam,
  slopeCoefficients,
} from './catalog';
import type {
  DesignInput,
  ScTile,
  SupportSlot,
  TopoEdge,
  TopoTile,
} from './types';
import {
  clamp,
  p2dist,
  v3,
  vcross,
  vlen,
  vnorm,
  vsub,
  type Poly,
  type P2,
  type V3,
} from '../lib/math3d';

/** 坐标量化到 0.01 mm，用于共享顶点/边的稳定键。 */
function qkey(p: P2): string {
  return `${Math.round(p.x * 100000)},${Math.round(p.y * 100000)}`;
}

export function mapPoint(p: { x: number; y: number }): P2 {
  return { x: p.x * SCALE_M, y: (p.y + 1) * SCALE_M };
}

function triangleArea(a: P2, b: P2, c: P2): number {
  return Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / 2;
}

export interface Topology {
  tiles: TopoTile[];
  edges: TopoEdge[];
  /** 有序外轮廓顶点（沿边界环）。 */
  contour: P2[];
  slots: SupportSlot[];
}

/** 由基础准晶细分生成雕塑拓扑（同一外轮廓，与方案参数无关）。 */
export function buildTopology(generation: 2 | 3): Topology {
  const base: BaseTile[] = makeTiling(generation);
  const tiles: TopoTile[] = base.map((t) => {
    const poly = t.points.map(mapPoint) as [P2, P2, P2];
    const centroid: P2 = {
      x: (poly[0].x + poly[1].x + poly[2].x) / 3,
      y: (poly[0].y + poly[1].y + poly[2].y) / 3,
    };
    return { id: t.id, kind: t.kind, poly, centroid, area: triangleArea(poly[0], poly[1], poly[2]) };
  });

  // 收集所有砖边并按无向端点键配对。
  const edgeMap = new Map<string, TopoEdge>();
  const edgeOwner = new Map<string, string[]>();
  for (const t of tiles) {
    for (let i = 0; i < 3; i++) {
      const a = t.poly[i];
      const b = t.poly[(i + 1) % 3];
      const ka = qkey(a);
      const kb = qkey(b);
      const key = [ka, kb].sort().join('|');
      let e = edgeMap.get(key);
      if (!e) {
        const id = `E${String(edgeMap.size + 1).padStart(3, '0')}`;
        e = {
          id,
          key,
          a: ka < kb ? a : b,
          b: ka < kb ? b : a,
          length: p2dist(a, b),
          tileIds: [t.id],
          boundary: true,
        };
        edgeMap.set(key, e);
        edgeOwner.set(key, [t.id]);
      }
      const owners = edgeOwner.get(key)!;
      if (!owners.includes(t.id)) owners.push(t.id);
      if (owners.length === 2) {
        e.tileIds = [owners[0], owners[1]];
        e.boundary = false;
      }
    }
  }
  const edges = [...edgeMap.values()].sort((x, y) => x.id.localeCompare(y.id));

  // 沿边界边走环，得到有序外轮廓。
  const boundaryEdges = edges.filter((e) => e.boundary);
  const contour = orderContour(boundaryEdges);

  // 解析支座槽位到最近的边界边。
  const slots: SupportSlot[] = SUPPORT_SLOT_DEFS.map((def) => {
    let best: TopoEdge | null = null;
    let bestD = Infinity;
    let bestPt: P2 = def.target;
    for (const e of boundaryEdges) {
      const { pt, d } = closestOnSegment(def.target, e.a, e.b);
      if (d < bestD) {
        bestD = d;
        best = e;
        bestPt = pt;
      }
    }
    const slot: SupportSlot = { ...def };
    if (best) {
      slot.anchorEdgeId = best.id;
      slot.anchorTileId = best.tileIds[0];
      slot.anchorPt = bestPt;
    }
    return slot;
  });

  return { tiles, edges, contour, slots };
}

function closestOnSegment(p: P2, a: P2, b: P2): { pt: P2; d: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy || 1;
  const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / l2, 0, 1);
  const pt = { x: a.x + dx * t, y: a.y + dy * t };
  return { pt, d: p2dist(p, pt) };
}

/** 把边界边串成有序环（从最底部顶点开始）。 */
function orderContour(edges: TopoEdge[]): P2[] {
  if (edges.length === 0) return [];
  const adj = new Map<string, Array<{ edge: TopoEdge; from: string; to: string }>>();
  for (const e of edges) {
    const ka = qkey(e.a);
    const kb = qkey(e.b);
    if (!adj.has(ka)) adj.set(ka, []);
    if (!adj.has(kb)) adj.set(kb, []);
    adj.get(ka)!.push({ edge: e, from: ka, to: kb });
    adj.get(kb)!.push({ edge: e, from: kb, to: ka });
  }
  // 起点：y 最小（底部），其次 x 居中。
  let startKey = qkey(edges[0].a);
  let bestY = Infinity;
  for (const e of edges) {
    for (const p of [e.a, e.b]) {
      if (p.y < bestY - 1e-9) {
        bestY = p.y;
        startKey = qkey(p);
      }
    }
  }
  const ordered: P2[] = [];
  let curKey = startKey;
  let prevEdge: string | null = null;
  for (let guard = 0; guard < edges.length + 2; guard++) {
    const candidates = (adj.get(curKey) ?? []).filter((c) => c.edge.id !== prevEdge);
    if (candidates.length === 0) break;
    const step = candidates[0];
    const nextKey = step.to;
    const nextPt = nextKey === qkey(step.edge.a) ? step.edge.a : step.edge.b;
    ordered.push(nextPt);
    prevEdge = step.edge.id;
    curKey = nextKey;
    if (curKey === startKey) break;
  }
  return ordered;
}

/** 计算砖面在轮廓点 p 处的 3D 装饰面坐标。 */
export function evalPlane(tile: ScTile, p: P2): V3 {
  return v3(p.x, p.y, tile.plane.gx * p.x + tile.plane.gy * p.y + tile.plane.c);
}

/** 三角形均匀内缩 d（每条边向质心侧平移 d，求偏移线交点），用于砖缝与碰撞体。 */
export function insetTriangle(poly: [P2, P2, P2], d: number): [P2, P2, P2] {
  const c: P2 = { x: (poly[0].x + poly[1].x + poly[2].x) / 3, y: (poly[0].y + poly[1].y + poly[2].y) / 3 };
  const offsetLine = (i: number) => {
    const a = poly[i];
    const b = poly[(i + 1) % 3];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l = Math.hypot(dx, dy) || 1;
    let nx = -dy / l;
    let ny = dx / l;
    if (nx * (c.x - (a.x + b.x) / 2) + ny * (c.y - (a.y + b.y) / 2) < 0) {
      nx = -nx;
      ny = -ny;
    }
    return { p: { x: a.x + nx * d, y: a.y + ny * d }, dir: { x: dx / l, y: dy / l } };
  };
  const intersect = (l1: { p: P2; dir: P2 }, l2: { p: P2; dir: P2 }): P2 => {
    const den = l1.dir.x * l2.dir.y - l1.dir.y * l2.dir.x;
    if (Math.abs(den) < 1e-12) return { ...c };
    const t = ((l2.p.x - l1.p.x) * l2.dir.y - (l2.p.y - l1.p.y) * l2.dir.x) / den;
    return { x: l1.p.x + l1.dir.x * t, y: l1.p.y + l1.dir.y * t };
  };
  // 新顶点 i = 边 (i-1→i) 的偏移线 与 边 (i→i+1) 的偏移线交点
  return [0, 1, 2].map((i) => {
    const prev = offsetLine((i - 1 + 3) % 3);
    const next = offsetLine(i);
    return intersect(prev, next) as P2;
  }) as [P2, P2, P2];
}

/** 由设计输入把拓扑砖姿态化为带厚度的 3D 砖体。 */
export function poseTiles(topology: Topology, input: DesignInput): ScTile[] {
  const material = materialOf(input.materialId);
  return topology.tiles.map((t) => {
    const param = resolveTileParam(t, input);
    const { gx, gy, slopeRad } = slopeCoefficients(param);
    // z = gx*x + gy*y + c，使砖心处 z = depthMm/1000
    const depthM = param.depthMm / 1000;
    const c = depthM - gx * t.centroid.x - gy * t.centroid.y;
    const normal = vnorm(v3(-gx, -gy, 1));
    const thickness = param.thicknessMm / 1000;
    const planeZ = (p: P2) => gx * p.x + gy * p.y + c;
    const front = t.poly.map((p) => v3(p.x, p.y, planeZ(p)));
    const back = front.map((f) => vsub(f, { x: normal.x * thickness, y: normal.y * thickness, z: normal.z * thickness }));
    // 砖缝内缩后的可见砖体（渲染与碰撞）
    const inset = insetTriangle(t.poly, JOINT_INSET_M);
    const bodyFront = inset.map((p) => v3(p.x, p.y, planeZ(p)));
    const bodyBack = bodyFront.map((f) => vsub(f, { x: normal.x * thickness, y: normal.y * thickness, z: normal.z * thickness }));
    const frontCenter: V3 = {
      x: (front[0].x + front[1].x + front[2].x) / 3,
      y: (front[0].y + front[1].y + front[2].y) / 3,
      z: (front[0].z + front[1].z + front[2].z) / 3,
    };
    const com: V3 = {
      x: frontCenter.x - normal.x * thickness / 2,
      y: frontCenter.y - normal.y * thickness / 2,
      z: frontCenter.z - normal.z * thickness / 2,
    };
    const faceArea3D = t.area / Math.cos(slopeRad); // 法向厚度板的表面积
    const massKg = material.density * faceArea3D * thickness;
    const body: Poly = {
      vertices: [...bodyFront, ...bodyBack],
      faces: [
        [0, 1, 2],
        [3, 5, 4],
        [0, 1, 4, 3],
        [1, 2, 5, 4],
        [2, 0, 3, 5],
      ],
    };
    return {
      ...t,
      param,
      plane: { gx, gy, c },
      normal,
      front,
      back,
      bodyFront,
      bodyBack,
      com,
      massKg,
      body,
      manual: Boolean(input.overrides[t.id]),
    };
  });
}

/** 支座锚固点（安装背面）与支座几何（底板 + 斜撑杆盒体）。 */
export function buildSupportGeometry(
  slot: SupportSlot,
  tile: ScTile | undefined,
): { anchor3: V3; body: Poly; plate: Poly; strut: Poly } {
  const h = slot.plateHalf;
  const plate: Poly = boxPoly({ x: slot.x, y: 0.03, z: slot.z }, { x: h, y: 0.03, z: h });
  let anchor3: V3 = v3(slot.x, 0.1, slot.z);
  if (slot.anchorPt && tile) {
    const f = evalPlane(tile, slot.anchorPt);
    const th = tile.param.thicknessMm / 1000;
    anchor3 = vsub(f, vscale3(tile.normal, th));
  }
  const foot = v3(slot.x, 0.06, slot.z);
  const strut = beamPoly(foot, anchor3, 0.032);
  const body: Poly = { vertices: [...plate.vertices, ...strut.vertices], faces: [...plate.faces, ...strut.faces.map((f) => f.map((i) => i + plate.vertices.length))] };
  return { anchor3, body, plate, strut };
}

function vscale3(a: V3, s: number): V3 {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

function boxPoly(center: V3, half: V3): Poly {
  const { x: cx, y: cy, z: cz } = center;
  const { x: hx, y: hy, z: hz } = half;
  const vertices: V3[] = [
    v3(cx - hx, cy - hy, cz - hz),
    v3(cx + hx, cy - hy, cz - hz),
    v3(cx + hx, cy + hy, cz - hz),
    v3(cx - hx, cy + hy, cz - hz),
    v3(cx - hx, cy - hy, cz + hz),
    v3(cx + hx, cy - hy, cz + hz),
    v3(cx + hx, cy + hy, cz + hz),
    v3(cx - hx, cy + hy, cz + hz),
  ];
  return {
    vertices,
    faces: [
      [0, 3, 2, 1],
      [4, 5, 6, 7],
      [0, 1, 5, 4],
      [1, 2, 6, 5],
      [2, 3, 7, 6],
      [3, 0, 4, 7],
    ],
  };
}

/** 沿两点轴线的方形截面梁（用于支座撑杆）。 */
function beamPoly(start: V3, end: V3, halfSection: number): Poly {
  const w = vnorm(vsub(end, start));
  const up = v3(0, 1, 0);
  let u = vcross(w, up);
  if (vlen(u) < 1e-6) u = v3(1, 0, 0);
  u = vnorm(u);
  const v = vnorm(vcross(w, u));
  const corners = (c: V3): V3[] => [
    v3(c.x + u.x * halfSection + v.x * halfSection, c.y + u.y * halfSection + v.y * halfSection, c.z + u.z * halfSection + v.z * halfSection),
    v3(c.x - u.x * halfSection + v.x * halfSection, c.y - u.y * halfSection + v.y * halfSection, c.z - u.z * halfSection + v.z * halfSection),
    v3(c.x - u.x * halfSection - v.x * halfSection, c.y - u.y * halfSection - v.y * halfSection, c.z - u.z * halfSection - v.z * halfSection),
    v3(c.x + u.x * halfSection - v.x * halfSection, c.y + u.y * halfSection - v.y * halfSection, c.z + u.z * halfSection - v.z * halfSection),
  ];
  const s = corners(start);
  const e = corners(end);
  const vertices = [...s, ...e];
  return {
    vertices,
    faces: [
      [0, 1, 2, 3],
      [4, 7, 6, 5],
      [0, 4, 5, 1],
      [1, 5, 6, 2],
      [2, 6, 7, 3],
      [3, 7, 4, 0],
    ],
  };
}

export { CONTOUR_CENTER };
