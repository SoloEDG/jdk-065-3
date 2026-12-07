// 纯 Canvas2D 的浅浮雕雕塑 3D 渲染器：透视投影 + 画家排序 + 分层标注 + 倒塌运动变换。
import type { CollapseEvent, Plan, PivotEdge } from '../model/types';
import { faceNormal, rotateAxis, v3, vsub, type V3 } from '../lib/math3d';

export interface CameraState {
  yaw: number;
  pitch: number;
  zoom: number;
}

export interface LayerToggles {
  tiles: boolean;
  seams: boolean;
  supports: boolean;
  com: boolean;
  loops: boolean;
  grid: boolean;
  labels: boolean;
  collision: boolean;
}

export interface CollapseRender {
  tileIds: string[];
  kind: 'unsupported' | 'tip';
  pivot: PivotEdge | null;
  progress: number; // 0..1
  com: V3; // 倒塌段质心（刚体变换参考）
}

export interface RenderState {
  plan: Plan;
  camera: CameraState;
  width: number;
  height: number;
  installedTiles: Set<string>;
  installedStraps: Set<string>;
  placedFixtures: Set<string>;
  layers: LayerToggles;
  selectedTile: string | null;
  selectedSeam: string | null;
  collisionTileIds: Set<string>;
  collapse: CollapseRender | null;
  /** 当前门控主组件的质心（回放时覆盖终态重心标记） */
  comMarker?: { com: V3; massKg: number } | null;
  /** 当前门控支撑多边形（XZ），缺省用终态 */
  hull: { x: number; y: number }[] | null;
  hullStatus: string;
  /** 反力高亮槽位（换支座时可传全部活动槽） */
  reactionSlotIds: string[];
}

interface Projected {
  x: number;
  y: number;
  depth: number;
  visible: boolean;
}

export interface Projector {
  project: (p: V3) => Projected;
  focal: number;
}

export function createProjector(cam: CameraState, W: number, H: number): Projector {
  const target = v3(0, 1.12, 0);
  const R = 4.7 / cam.zoom;
  const cp = Math.cos(cam.pitch);
  const sp = Math.sin(cam.pitch);
  const eye = v3(
    target.x + R * cp * Math.sin(cam.yaw),
    target.y + R * sp,
    target.z + R * cp * Math.cos(cam.yaw),
  );
  const f = normalize(vsub(target, eye));
  const up = v3(0, 1, 0);
  const r = normalize(cross(f, up));
  const u = cross(r, f);
  const focal = Math.min(W, H) * 1.18;
  return {
    focal,
    project(p: V3): Projected {
      const v = vsub(p, eye);
      const cx = dot(v, r);
      const cy = dot(v, u);
      const cz = dot(v, f);
      if (cz <= 0.08) return { x: 0, y: 0, depth: cz, visible: false };
      return { x: W / 2 + (focal * cx) / cz, y: H / 2 - (focal * cy) / cz, depth: cz, visible: true };
    },
  };
}

function normalize(a: V3): V3 {
  const l = Math.hypot(a.x, a.y, a.z) || 1;
  return { x: a.x / l, y: a.y / l, z: a.z / l };
}
function cross(a: V3, b: V3): V3 {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}
function dot(a: V3, b: V3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function hexRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function shade(hex: string, factor: number, alpha = 1): string {
  const [r, g, b] = hexRgb(hex);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * factor)));
  return `rgba(${c(r)},${c(g)},${c(b)},${alpha})`;
}

const KIND_COLOR = { slender: '#d98e54', broad: '#3f93a0' } as const;
const STATUS_COLOR = { ok: '#2f9e8f', warn: '#d9a441', fail: '#d9534f' } as const;

const easeIn = (t: number) => t * t * t;

/**
 * 构造倒塌段的统一刚体变换：整段砖与圈内连接条使用同一变换，
 * 避免每砖各自翻滚导致连接条与砖脱离。
 */
function makeCollapseTransform(cr: CollapseRender): (v: V3) => V3 {
  const p = easeIn(Math.max(0, Math.min(1, cr.progress)));
  if (cr.kind === 'tip' && cr.pivot) {
    const o = v3(cr.pivot.a.x, 0, cr.pivot.a.y);
    const axis = v3(cr.pivot.b.x - cr.pivot.a.x, 0, cr.pivot.b.y - cr.pivot.a.y);
    // 全局方向：选择让倒塌段质心下降的旋转方向。
    const test = rotateAxis(cr.com, o, axis, 0.5);
    const sign = test.y < cr.com.y ? 1 : -1;
    const ang = sign * p * 1.22;
    return (v: V3) => rotateAxis(v, o, axis, ang);
  }
  // 无支撑段：绕段质心 X 轴整体翻倒并下坠、略向前漂移。
  const ang = p * 1.02;
  const drop = p * 0.8;
  const drift = p * 0.14;
  return (v: V3) => {
    const q = rotateAxis(v, cr.com, v3(1, 0, 0), ang);
    return v3(q.x, q.y - drop, q.z + drift);
  };
}

interface FaceItem {
  pts: Projected[];
  depth: number;
  fill: string;
  stroke?: string;
  lineWidth?: number;
}
interface LineItem {
  a: Projected;
  b: Projected;
  depth: number;
  color: string;
  width: number;
  dash?: number[];
}
interface Marker {
  p: Projected;
  depth: number;
  draw: (ctx: CanvasRenderingContext2D) => void;
}

export function drawScene(ctx: CanvasRenderingContext2D, rs: RenderState): void {
  const { width: W, height: H, plan } = rs;
  const proj = createProjector(rs.camera, W, H);
  ctx.clearRect(0, 0, W, H);
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#f2f6f7');
  bg.addColorStop(1, '#d9e2e7');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const faces: FaceItem[] = [];
  const lines: LineItem[] = [];
  const markers: Marker[] = [];
  const collapseXf = rs.collapse ? makeCollapseTransform(rs.collapse) : null;
  const collapseIds = rs.collapse ? new Set(rs.collapse.tileIds) : null;

  // ---------- 地面 ----------
  if (rs.layers.grid) {
    const ground = [
      v3(-2.3, 0, -1.5), v3(2.3, 0, -1.5), v3(2.3, 0, 1.5), v3(-2.3, 0, 1.5),
    ].map(proj.project);
    if (ground.every((p) => p.visible)) {
      ctx.beginPath();
      ground.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fill();
    }
    for (let x = -2; x <= 2.001; x += 0.25) {
      const a = proj.project(v3(x, 0, -1.5));
      const b = proj.project(v3(x, 0, 1.5));
      if (a.visible && b.visible) lines.push({ a, b, depth: (a.depth + b.depth) / 2, color: 'rgba(74,104,118,0.16)', width: 1 });
    }
    for (let z = -1.25; z <= 1.251; z += 0.25) {
      const a = proj.project(v3(-2.3, 0, z));
      const b = proj.project(v3(2.3, 0, z));
      if (a.visible && b.visible) lines.push({ a, b, depth: (a.depth + b.depth) / 2, color: 'rgba(74,104,118,0.16)', width: 1 });
    }
    // 坐标方向标记
    const ox = proj.project(v3(0, 0.001, 0));
    const ax = proj.project(v3(0.5, 0.001, 0));
    const az = proj.project(v3(0, 0.001, 0.5));
    if (ox.visible && ax.visible) lines.push({ a: ox, b: ax, depth: ox.depth, color: 'rgba(217,83,79,0.7)', width: 2 });
    if (ox.visible && az.visible) lines.push({ a: ox, b: az, depth: ox.depth, color: 'rgba(47,158,143,0.7)', width: 2 });
  }

  // ---------- 支撑多边形 ----------
  const hull = rs.hull ?? plan.stability.hull;
  if (rs.layers.supports && hull.length >= 3) {
    const hp = hull.map((p) => proj.project(v3(p.x, 0.004, p.y)));
    if (hp.every((p) => p.visible)) {
      const color = rs.hullStatus === 'tip' ? '217,83,79' : rs.hullStatus === 'caution' ? '217,164,65' : '47,158,143';
      faces.push({
        pts: hp,
        depth: hp.reduce((s, p) => s + p.depth, 0) / hp.length + 0.01,
        fill: `rgba(${color},0.16)`,
        stroke: `rgba(${color},0.9)`,
        lineWidth: 2,
      });
      // 越边/最后支撑边高亮：倒塌事件优先用事件自身的枢轴；终态则用稳定报告的控制边。
      const activePivot = rs.collapse ? rs.collapse.pivot : rs.hullStatus === 'tip' ? plan.stability.pivot : null;
      if (activePivot) {
        const pa = proj.project(v3(activePivot.a.x, 0.01, activePivot.a.y));
        const pb = proj.project(v3(activePivot.b.x, 0.01, activePivot.b.y));
        if (pa.visible && pb.visible) lines.push({ a: pa, b: pb, depth: pa.depth, color: '#d9534f', width: 4 });
      }
    }
  }

  // ---------- 支座几何体与反力箭头 ----------
  if (rs.layers.supports) {
    for (const slot of plan.slots) {
      if (!rs.placedFixtures.has(slot.id)) continue;
      const body = plan.supportBodies[slot.id];
      const isTemp = slot.role === 'temp';
      const reaction = plan.stability.reactions.find((r) => r.slotId === slot.id);
      const util = reaction?.util ?? 0;
      const rc = reaction?.uplift || util > 1 ? '#d9534f' : util > 0.6 ? '#d9a441' : isTemp ? '#5b8def' : '#54707e';
      const transformed = body.vertices;
      for (const face of body.faces) {
        const pts = face.map((i) => proj.project(transformed[i]));
        if (!pts.every((p) => p.visible)) continue;
        const n = faceNormal(body, face);
        const light = Math.max(0, dot(n, normalize(v3(-0.35, 0.85, 0.5))));
        const f = 0.62 + 0.4 * light;
        faces.push({
          pts,
          depth: pts.reduce((s, p) => s + p.depth, 0) / pts.length,
          fill: shade(rc, f, isTemp ? 0.55 : 0.92),
          stroke: 'rgba(20,40,52,0.5)',
          lineWidth: 1,
        });
      }
      // 反力箭头
      if (reaction && rs.reactionSlotIds.includes(slot.id)) {
        const base = proj.project(v3(slot.x, 0.08, slot.z));
        const len = 0.22 + Math.min(1.2, util) * 0.75;
        const tip = proj.project(v3(slot.x, 0.08 + len, slot.z));
        if (base.visible && tip.visible) {
          lines.push({ a: base, b: tip, depth: base.depth, color: rc, width: 3 });
          markers.push({
            p: tip, depth: tip.depth,
            draw: (c) => {
              c.fillStyle = rc;
              c.beginPath();
              c.moveTo(tip.x, tip.y - 7);
              c.lineTo(tip.x - 5, tip.y + 2);
              c.lineTo(tip.x + 5, tip.y + 2);
              c.closePath();
              c.fill();
            },
          });
        }
      }
      if (rs.layers.labels) {
        const anchor = plan.anchor3[slot.id] ?? v3(slot.x, 0.2, slot.z);
        const lp = proj.project(v3(slot.x, Math.max(0.12, anchor.y + 0.08), slot.z));
        if (lp.visible) markers.push(labelMarker(lp, slot.id, isTemp ? '#3f6fd1' : '#294858', 10));
      }
    }
  }

  // ---------- 砖体 ----------
  if (rs.layers.tiles) {
    for (const tile of plan.tiles) {
      if (!rs.installedTiles.has(tile.id)) continue;
      const collapsing = Boolean(collapseXf && collapseIds?.has(tile.id));
      const verts = collapsing && collapseXf ? tile.body.vertices.map(collapseXf) : tile.body.vertices;
      const baseColor = KIND_COLOR[tile.kind];
      const isSelected = rs.selectedTile === tile.id;
      const isCollision = rs.layers.collision && rs.collisionTileIds.has(tile.id);
      const faceDefs: Array<{ idx: number[]; role: 'front' | 'back' | 'side' }> = [
        { idx: [0, 1, 2], role: 'front' },
        { idx: [3, 5, 4], role: 'back' },
        { idx: [0, 1, 4, 3], role: 'side' },
        { idx: [1, 2, 5, 4], role: 'side' },
        { idx: [2, 0, 3, 5], role: 'side' },
      ];
      for (const fd of faceDefs) {
        const pts = fd.idx.map((i) => proj.project(verts[i]));
        if (!pts.every((p) => p.visible)) continue;
        const poly: Plan['tiles'][number]['body'] = { vertices: verts, faces: [fd.idx] };
        const n = faceNormal(poly, fd.idx);
        const light = Math.max(0, dot(n, normalize(v3(-0.35, 0.85, 0.55))));
        let factor = fd.role === 'front' ? 0.82 + 0.32 * light : fd.role === 'back' ? 0.5 + 0.25 * light : 0.58 + 0.3 * light;
        let fill = shade(baseColor, factor, 0.96);
        if (isCollision) fill = shade('#d9534f', factor, 0.55);
        faces.push({
          pts,
          depth: pts.reduce((s, p) => s + p.depth, 0) / pts.length,
          fill,
          stroke: isSelected ? '#f2c14e' : isCollision ? '#c0392b' : 'rgba(24,44,56,0.45)',
          lineWidth: isSelected ? 2.6 : isCollision ? 2 : 0.9,
        });
      }
      if (isSelected || (rs.layers.labels && tile.id === rs.selectedTile)) {
        const c = proj.project(tile.com);
        if (c.visible) {
          markers.push(labelMarker(c, `${tile.id} · ${tile.param.slopeDeg}°`, '#1d5661', 11));
        }
      }
    }
  }

  // ---------- 接缝连接条 ----------
  if (rs.layers.seams) {
    for (const seam of plan.seams) {
      if (!rs.installedStraps.has(seam.id)) continue;
      let aa = seam.attachA;
      let bb = seam.attachB;
      if (collapseXf && rs.collapse && rs.collapse.tileIds.includes(seam.a) && rs.collapse.tileIds.includes(seam.b)) {
        aa = collapseXf(aa);
        bb = collapseXf(bb);
      }
      const a = proj.project(aa);
      const b = proj.project(bb);
      if (!a.visible || !b.visible) continue;
      const color = seam.ok ? STATUS_COLOR.ok : seam.utilLength > 1 || seam.utilFold > 1 ? STATUS_COLOR.fail : STATUS_COLOR.warn;
      const width = Math.max(2.5, Math.min(9, seam.strapWidthMm * 0.16));
      lines.push({ a, b, depth: (a.depth + b.depth) / 2 - 0.02, color, width });
      lines.push({ a, b, depth: (a.depth + b.depth) / 2 - 0.03, color: 'rgba(255,255,255,0.55)', width: Math.max(1, width * 0.28) });
      if (!seam.ok) {
        markers.push({
          p: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, depth: (a.depth + b.depth) / 2 - 0.05, visible: true },
          depth: (a.depth + b.depth) / 2 - 0.05,
          draw: (c) => {
            c.fillStyle = '#d9534f';
            c.beginPath();
            c.arc((a.x + b.x) / 2, (a.y + b.y) / 2 - 12, 7, 0, Math.PI * 2);
            c.fill();
            c.fillStyle = '#fff';
            c.font = 'bold 11px system-ui';
            c.textAlign = 'center';
            c.textBaseline = 'middle';
            c.fillText('!', (a.x + b.x) / 2, (a.y + b.y) / 2 - 11);
          },
        });
      }
      if (rs.selectedSeam === seam.id && rs.layers.labels) {
        markers.push(labelMarker({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - 22, depth: a.depth, visible: true }, `${seam.id} 二面角 ${seam.dihedralDeg}° · 需 ${seam.reqLengthMm}mm`, '#8a4b12', 10));
      }
    }
  }

  // ---------- 闭环环标记 ----------
  if (rs.layers.loops) {
    for (const loop of plan.loops) {
      const p = proj.project(v3(loop.vertex.x, loop.vertex.y, 0));
      // 用该环任一砖角的实际 z 更贴近画面
      const t0 = plan.tileById.get(loop.tileIds[0]);
      let pp = p;
      if (t0) {
        const idx = t0.poly.findIndex((q) => Math.abs(q.x - loop.vertex.x) < 1e-4 && Math.abs(q.y - loop.vertex.y) < 1e-4);
        if (idx >= 0) pp = proj.project(t0.front[idx]);
      }
      if (!pp.visible) continue;
      const color = loop.status === 'fail' ? STATUS_COLOR.fail : loop.status === 'warn' ? STATUS_COLOR.warn : STATUS_COLOR.ok;
      markers.push({
        p: pp, depth: pp.depth,
        draw: (c) => {
          c.save();
          c.translate(pp.x, pp.y);
          c.rotate(Math.PI / 4);
          c.fillStyle = color;
          c.strokeStyle = 'rgba(255,255,255,0.9)';
          c.lineWidth = 1.2;
          const s = loop.status === 'ok' ? 3.2 : 5;
          c.fillRect(-s / 2, -s / 2, s, s);
          c.strokeRect(-s / 2, -s / 2, s, s);
          c.restore();
          if (loop.status !== 'ok' && rs.layers.labels) {
            c.font = '9px ui-monospace, monospace';
            c.fillStyle = color;
            c.textAlign = 'left';
            c.fillText(`${loop.id} ${loop.residualMm.toFixed(0)}mm`, pp.x + 7, pp.y - 6);
          }
        },
      });
    }
  }

  // ---------- 重心 ----------
  if (rs.layers.com) {
    const com = rs.comMarker?.com ?? plan.stability.com;
    const comMass = rs.comMarker?.massKg ?? plan.stability.massKg;
    const cp = proj.project(com);
    const gp = proj.project(v3(com.x, 0.01, com.z));
    if (cp.visible && gp.visible) {
      lines.push({ a: gp, b: cp, depth: cp.depth, color: 'rgba(155,89,182,0.8)', width: 1.6, dash: [5, 4] });
      markers.push({
        p: cp, depth: cp.depth - 0.05,
        draw: (c) => {
          c.fillStyle = '#9b59b6';
          c.strokeStyle = '#fff';
          c.lineWidth = 2;
          c.beginPath();
          c.arc(cp.x, cp.y, 6, 0, Math.PI * 2);
          c.fill();
          c.stroke();
          if (rs.layers.labels) labelDraw(c, cp.x + 10, cp.y - 8, `重心 ${comMass.toFixed(0)}kg`, '#7d3c98', 10);
        },
      });
      markers.push({
        p: gp, depth: gp.depth,
        draw: (c) => {
          c.fillStyle = '#9b59b6';
          c.beginPath();
          c.arc(gp.x, gp.y, 4, 0, Math.PI * 2);
          c.fill();
        },
      });
    }
  }

  // ---------- 绘制：面（远→近） ----------
  faces.sort((a, b) => b.depth - a.depth);
  for (const f of faces) {
    ctx.beginPath();
    f.pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.fillStyle = f.fill;
    ctx.fill();
    if (f.stroke) {
      ctx.strokeStyle = f.stroke;
      ctx.lineWidth = f.lineWidth ?? 1;
      ctx.stroke();
    }
  }
  // ---------- 线 ----------
  lines.sort((a, b) => b.depth - a.depth);
  for (const l of lines) {
    ctx.beginPath();
    ctx.moveTo(l.a.x, l.a.y);
    ctx.lineTo(l.b.x, l.b.y);
    ctx.strokeStyle = l.color;
    ctx.lineWidth = l.width;
    if (l.dash) ctx.setLineDash(l.dash);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // ---------- 标记/文字 ----------
  markers.sort((a, b) => b.depth - a.depth);
  for (const m of markers) m.draw(ctx);
}

function labelMarker(p: Projected, text: string, color: string, fontPx: number): Marker {
  return {
    p,
    depth: p.depth - 0.1,
    draw: (ctx) => labelDraw(ctx, p.x, p.y, text, color, fontPx),
  };
}

function labelDraw(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, color: string, fontPx: number): void {
  ctx.font = `600 ${fontPx}px "IBM Plex Mono", ui-monospace, monospace`;
  const w = ctx.measureText(text).width + 10;
  const h = fontPx + 8;
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  roundRect(ctx, x - w / 2, y - h / 2, w, h, 4);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + 0.5);
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** 屏幕点拾取砖（返回 tileId）。 */
export function pickTile(rs: RenderState, sx: number, sy: number): string | null {
  const proj = createProjector(rs.camera, rs.width, rs.height);
  let best: { id: string; depth: number } | null = null;
  for (const tile of rs.plan.tiles) {
    if (!rs.installedTiles.has(tile.id)) continue;
    const pts = tile.bodyFront.map((p) => proj.project(p));
    if (pts.some((p) => !p.visible)) continue;
    if (pointInTriangle(sx, sy, pts[0].x, pts[0].y, pts[1].x, pts[1].y, pts[2].x, pts[2].y)) {
      const depth = (pts[0].depth + pts[1].depth + pts[2].depth) / 3;
      if (!best || depth < best.depth) best = { id: tile.id, depth };
    }
  }
  return best?.id ?? null;
}

function pointInTriangle(px: number, py: number, ax: number, ay: number, bx: number, by: number, cx: number, cy: number): boolean {
  const d1 = (px - by) * (ax - bx) - (bx - ax) * (py - by);
  const d2 = (px - cy) * (bx - cx) - (cx - bx) * (py - cy);
  const d3 = (px - ay) * (cx - ax) - (ax - cx) * (py - ay);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

export type { CollapseEvent };
