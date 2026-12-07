// 整案分析：把设计输入解析为可制造性报告 —— 接缝/连接条、闭环环、碰撞、稳定承重、必须更改项。
import {
  LOOP_FAIL_MM,
  LOOP_WARN_MM,
  COLLISION_EPS_MM,
  STRAP_CATALOG,
  STRAP_SETBACK_M,
  strapById,
} from './catalog';
import { buildSupportGeometry, buildTopology, evalPlane, poseTiles, type Topology } from './geometry';
import { evaluateStability } from './stability';
import type {
  ChangeItem,
  CollisionPair,
  DesignInput,
  Fix,
  Plan,
  ScTile,
  Seam,
  StrapSku,
  SupportSlot,
  LoopReport,
} from './types';
import {
  clamp,
  satPenetration,
  vdot,
  vsub,
  vlen,
  checksum as fnv,
  type P2,
  type Poly,
  type V3,
} from '../lib/math3d';

const topologyCache = new Map<number, Topology>();
export function getTopology(generation: 2 | 3): Topology {
  let t = topologyCache.get(generation);
  if (!t) {
    t = buildTopology(generation);
    topologyCache.set(generation, t);
  }
  return t;
}

interface ResolvedStrap {
  sku: StrapSku;
  id: string;
  customLengthMm?: number;
}

function resolveStrap(input: DesignInput, seamId: string, reqLengthMm: number, foldDeg: number): ResolvedStrap {
  const assigned = input.strapAssign[seamId];
  if (assigned) {
    if (assigned.startsWith('custom:')) {
      const len = Number(assigned.slice(7)) || Math.ceil(reqLengthMm / 10) * 10;
      return {
        id: assigned,
        customLengthMm: len,
        sku: { id: assigned, name: `定制柔性条 ${len}mm`, lengthMm: len, maxFoldDeg: 55, widthMm: 50 },
      };
    }
    const sku = strapById(assigned);
    if (sku) return { sku, id: sku.id };
  }
  if (input.strapPolicy === 'fixed') {
    const sku = strapById(input.fixedSkuId) ?? STRAP_CATALOG[1];
    return { sku, id: sku.id };
  }
  const fitting = STRAP_CATALOG.filter((s) => s.lengthMm >= reqLengthMm && s.maxFoldDeg >= foldDeg)
    .sort((a, b) => a.lengthMm - b.lengthMm)[0];
  if (fitting) return { sku: fitting, id: fitting.id };
  const largest = STRAP_CATALOG[STRAP_CATALOG.length - 1];
  return { sku: largest, id: largest.id };
}

function inwardPoint(edgeA: P2, edgeB: P2, center: P2, setback: number): P2 {
  const dx = edgeB.x - edgeA.x;
  const dy = edgeB.y - edgeA.y;
  const l = Math.hypot(dx, dy) || 1;
  const px = -dy / l;
  const py = dx / l;
  const mid = { x: (edgeA.x + edgeB.x) / 2, y: (edgeA.y + edgeB.y) / 2 };
  const sign = px * (center.x - mid.x) + py * (center.y - mid.y) >= 0 ? 1 : -1;
  return { x: mid.x + px * sign * setback, y: mid.y + py * sign * setback };
}

function buildSeams(input: DesignInput, tiles: ScTile[], topology: Topology): Seam[] {
  const byId = new Map(tiles.map((t) => [t.id, t]));
  const seams: Seam[] = [];
  for (const e of topology.edges) {
    if (e.tileIds.length < 2 || !e.tileIds[1]) continue;
    const ta = byId.get(e.tileIds[0]);
    const tb = byId.get(e.tileIds[1]);
    if (!ta || !tb) continue;
    const p0 = e.a;
    const p1 = e.b;
    const cornerA0 = evalPlane(ta, p0);
    const cornerA1 = evalPlane(ta, p1);
    const cornerB0 = evalPlane(tb, p0);
    const cornerB1 = evalPlane(tb, p1);
    const mismatchMm = Math.max(vlen(vsub(cornerA0, cornerB0)), vlen(vsub(cornerA1, cornerB1))) * 1000;
    const foldRad = Math.acos(clamp(vdot(ta.normal, tb.normal), -1, 1));
    const foldDeg = (foldRad * 180) / Math.PI;

    const qa2 = inwardPoint(p0, p1, ta.centroid, STRAP_SETBACK_M);
    const qb2 = inwardPoint(p0, p1, tb.centroid, STRAP_SETBACK_M);
    const attachA = evalPlane(ta, qa2);
    const attachB = evalPlane(tb, qb2);
    const spanMm = vlen(vsub(attachA, attachB)) * 1000;
    const bendAllowanceMm = 4 + 0.12 * foldDeg;
    const reqLengthMm = Math.ceil(spanMm + bendAllowanceMm);

    const resolved = resolveStrap(input, e.id, reqLengthMm, foldDeg);
    const sku = resolved.sku;
    const strapLengthMm = resolved.customLengthMm ?? sku.lengthMm;
    const utilLength = reqLengthMm / strapLengthMm;
    const utilFold = foldDeg / sku.maxFoldDeg;
    const reasons: string[] = [];
    if (utilLength > 1)
      reasons.push(`连接条有效跨度需 ${reqLengthMm}mm，选用 ${strapLengthMm}mm 不足`);
    if (utilFold > 1)
      reasons.push(`接缝折角 ${foldDeg.toFixed(1)}° 超过该条柔角上限 ${sku.maxFoldDeg}°`);

    seams.push({
      id: 'J-TMP',
      a: ta.id,
      b: tb.id,
      edgeId: e.id,
      p0: { ...p0 },
      p1: { ...p1 },
      lengthMm: e.length * 1000,
      mid: { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 },
      foldDeg: Math.round(foldDeg * 10) / 10,
      dihedralDeg: Math.round((180 - foldDeg) * 10) / 10,
      mismatchMm: Math.round(mismatchMm * 10) / 10,
      attachA,
      attachB,
      spanMm: Math.round(spanMm),
      reqLengthMm,
      skuId: resolved.id,
      strapLengthMm,
      strapMaxFoldDeg: sku.maxFoldDeg,
      strapWidthMm: sku.widthMm,
      utilLength: Math.round(utilLength * 100) / 100,
      utilFold: Math.round(utilFold * 100) / 100,
      ok: reasons.length === 0,
      reasons,
    });
  }
  // 规范接缝编号 J-001…
  seams.forEach((s, i) => {
    s.id = `J-${String(i + 1).padStart(3, '0')}`;
  });
  return seams;
}

function vertexKey(p: P2): string {
  return `${Math.round(p.x * 100000)},${Math.round(p.y * 100000)}`;
}

function buildLoops(tiles: ScTile[], seams: Seam[], contour: P2[]): LoopReport[] {
  const contourKeys = new Set(contour.map(vertexKey));
  interface Incidence {
    pt: P2;
    tiles: Array<{ tile: ScTile; cornerIndex: number }>;
  }
  const inc = new Map<string, Incidence>();
  for (const t of tiles) {
    t.poly.forEach((p, i) => {
      const k = vertexKey(p);
      let entry = inc.get(k);
      if (!entry) {
        entry = { pt: { ...p }, tiles: [] };
        inc.set(k, entry);
      }
      if (!entry.tiles.some((x) => x.tile.id === t.id)) entry.tiles.push({ tile: t, cornerIndex: i });
    });
  }
  const seamByVertex = new Map<string, string[]>();
  for (const s of seams) {
    for (const p of [s.p0, s.p1]) {
      const k = vertexKey(p);
      const arr = seamByVertex.get(k) ?? [];
      if (!arr.includes(s.id)) arr.push(s.id);
      seamByVertex.set(k, arr);
    }
  }
  const loops: LoopReport[] = [];
  let n = 0;
  for (const [k, entry] of inc) {
    if (contourKeys.has(k) || entry.tiles.length < 3) continue;
    n++;
    const corners = entry.tiles.map(({ tile, cornerIndex }) => tile.front[cornerIndex]);
    let residual = 0;
    for (let i = 0; i < corners.length; i++)
      for (let j = i + 1; j < corners.length; j++) residual = Math.max(residual, vlen(vsub(corners[i], corners[j])));
    const residualMm = residual * 1000;
    let angleSum = 0;
    let zMean = 0;
    for (const { tile, cornerIndex } of entry.tiles) {
      const c = tile.front[cornerIndex];
      zMean += c.z;
      const f = tile.front;
      const v1 = vsub(f[(cornerIndex + 1) % 3], c);
      const v2 = vsub(f[(cornerIndex + 2) % 3], c);
      const cosA = clamp(vdot(v1, v2) / (vlen(v1) * vlen(v2) || 1), -1, 1);
      angleSum += (Math.acos(cosA) * 180) / Math.PI;
    }
    zMean /= entry.tiles.length;
    const angleDeficitDeg = Math.round((360 - angleSum) * 10) / 10;
    const seamIds = seamByVertex.get(k) ?? [];
    const seamById = new Map(seams.map((s) => [s.id, s]));
    let worstSeamId: string | null = null;
    let worstM = -1;
    for (const sid of seamIds) {
      const s = seamById.get(sid);
      if (s && s.mismatchMm > worstM) {
        worstM = s.mismatchMm;
        worstSeamId = sid;
      }
    }
    let deviatorTileId: string | null = null;
    let worstZ = -1;
    for (const { tile, cornerIndex } of entry.tiles) {
      const dz = Math.abs(tile.front[cornerIndex].z - zMean);
      if (dz > worstZ) {
        worstZ = dz;
        deviatorTileId = tile.id;
      }
    }
    const status: LoopReport['status'] =
      residualMm > LOOP_FAIL_MM || angleDeficitDeg > 8 ? 'fail' : residualMm > LOOP_WARN_MM || angleDeficitDeg > 3 ? 'warn' : 'ok';
    loops.push({
      id: `L-${String(n).padStart(2, '0')}`,
      vertex: entry.pt,
      tileIds: entry.tiles.map((x) => x.tile.id),
      seamIds,
      residualMm: Math.round(residualMm * 10) / 10,
      angleDeficitDeg,
      status,
      worstSeamId,
      deviatorTileId,
    });
  }
  return loops.sort((a, b) => b.residualMm - a.residualMm);
}

function aabbOverlap(a: ScTile['body'], b: ScTile['body']): boolean {
  const axes: Array<keyof V3> = ['x', 'y', 'z'];
  for (const ax of axes) {
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const v of a.vertices) { a0 = Math.min(a0, v[ax]); a1 = Math.max(a1, v[ax]); }
    for (const v of b.vertices) { b0 = Math.min(b0, v[ax]); b1 = Math.max(b1, v[ax]); }
    if (a1 < b0 || b1 < a0) return false;
  }
  return true;
}

function buildCollisions(plan: {
  tiles: ScTile[];
  seams: Seam[];
  slotBodies: Record<string, Poly>;
  activeFixtureIds: string[];
  slotById: Map<string, SupportSlot>;
}): CollisionPair[] {
  const out: CollisionPair[] = [];
  const adjacent = new Set<string>();
  for (const s of plan.seams) adjacent.add([s.a, s.b].sort().join('|'));
  const eps = COLLISION_EPS_MM / 1000;
  for (let i = 0; i < plan.tiles.length; i++) {
    for (let j = i + 1; j < plan.tiles.length; j++) {
      const ta = plan.tiles[i];
      const tb = plan.tiles[j];
      if (adjacent.has([ta.id, tb.id].sort().join('|'))) continue; // 共边邻接由接缝分析负责
      if (!aabbOverlap(ta.body, tb.body)) continue;
      const hit = satPenetration(ta.body, tb.body);
      if (hit && hit.depth > eps) out.push({ kind: 'tile', a: ta.id, b: tb.id, depthMm: Math.round(hit.depth * 1000 * 10) / 10, axis: hit.axis });
    }
  }
  for (const slotId of plan.activeFixtureIds) {
    const slot = plan.slotById.get(slotId);
    const sb = plan.slotBodies[slotId];
    if (!slot || !sb) continue;
    // 锚固点 60mm 邻域内的砖属于支座安装区（设计接触），不判碰撞。
    const mountTiles = new Set<string>();
    if (slot.anchorPt) {
      for (const t of plan.tiles) {
        if (t.poly.some((p) => Math.hypot(p.x - slot.anchorPt!.x, p.y - slot.anchorPt!.y) < 0.06)) mountTiles.add(t.id);
      }
    }
    if (slot.anchorTileId) mountTiles.add(slot.anchorTileId);
    for (const t of plan.tiles) {
      if (mountTiles.has(t.id)) continue;
      if (!aabbOverlap(t.body, sb)) continue;
      const hit = satPenetration(t.body, sb);
      if (hit && hit.depth > eps)
        out.push({ kind: 'support', a: slotId, b: t.id, depthMm: Math.round(hit.depth * 1000 * 10) / 10, axis: hit.axis });
    }
  }
  return out.sort((a, b) => b.depthMm - a.depthMm);
}

function recommendStrap(reqMm: number, fold: number): { sku: StrapSku; custom: boolean } {
  const fit = STRAP_CATALOG.filter((s) => s.lengthMm >= reqMm && s.maxFoldDeg >= fold)
    .sort((a, b) => a.lengthMm - b.lengthMm)[0];
  if (fit) return { sku: fit, custom: false };
  const needLen = Math.ceil(reqMm / 10) * 10;
  return { sku: { id: `custom:${needLen}`, name: `定制柔性条 ${needLen}mm`, lengthMm: needLen, maxFoldDeg: 55, widthMm: 50 }, custom: true };
}

function buildChanges(
  input: DesignInput,
  tiles: ScTile[],
  seams: Seam[],
  loops: LoopReport[],
  collisions: CollisionPair[],
  stability: Plan['stability'],
  slots: SupportSlot[],
): ChangeItem[] {
  const changes: ChangeItem[] = [];
  let n = 0;
  const push = (c: Omit<ChangeItem, 'id'>) => changes.push({ ...c, id: `CHG-${String(++n).padStart(2, '0')}` });

  for (const s of seams) {
    if (s.ok) continue;
    const target = recommendStrap(s.reqLengthMm, s.foldDeg);
    const reasonText = s.reasons.join('；');
    push({
      severity: 'must',
      category: '连接条',
      targetId: s.id,
      title: `更换 ${s.id} 连接条（${s.a}↔${s.b}）`,
      detail: `接缝折角 ${s.foldDeg}°、需有效跨度 ${s.reqLengthMm}mm；${reasonText}。`,
      before: `${s.skuId} · ${s.strapLengthMm}mm / 柔角 ${s.strapMaxFoldDeg}°`,
      after: `${target.sku.id} · ${target.sku.lengthMm}mm / 柔角 ${target.sku.maxFoldDeg}°`,
      fix: {
        type: 'strap',
        targetId: s.edgeId,
        skuId: target.custom ? `custom:${target.sku.lengthMm}` : target.sku.id,
        label: `为 ${s.id} 选配 ${target.sku.name}`,
      },
    });
  }

  for (const l of loops) {
    if (l.status === 'ok') continue;
    const tile = l.deviatorTileId ? tiles.find((t) => t.id === l.deviatorTileId) : null;
    const sev = l.status === 'fail' ? 'must' : 'should';
    if (tile) {
      const newSlope = Math.max(0.5, Math.round(tile.param.slopeDeg * 0.45 * 10) / 10);
      push({
        severity: sev,
        category: '闭环',
        targetId: l.id,
        title: `${l.id} 环圈闭不回：修 ${tile.id} 安装坡`,
        detail: `绕顶点 (${l.vertex.x.toFixed(2)}, ${l.vertex.y.toFixed(2)}) 共 ${l.tileIds.length} 面，角点残差 ${l.residualMm}mm、角度亏缺 ${l.angleDeficitDeg}°；偏差最大的是砖 ${tile.id}。`,
        before: `坡度 ${tile.param.slopeDeg}° / 坡向 ${tile.param.slopeDirDeg}°`,
        after: `坡度 ${newSlope}°（坡向不变）`,
        fix: { type: 'tile-slope', targetId: tile.id, patch: { slopeDeg: newSlope }, label: `将 ${tile.id} 坡度降至 ${newSlope}°` },
      });
    }
  }

  for (const c of collisions) {
    if (c.kind === 'tile') {
      const ta = tiles.find((t) => t.id === c.a);
      const tb = tiles.find((t) => t.id === c.b);
      if (!ta || !tb) continue;
      const culprit = ta.param.slopeDeg >= tb.param.slopeDeg ? ta : tb;
      const other = culprit === ta ? tb : ta;
      const newSlope = Math.max(0.5, Math.round(culprit.param.slopeDeg * 0.6 * 10) / 10);
      push({
        severity: 'must',
        category: '砖面',
        targetId: c.a + '×' + c.b,
        title: `碰撞 ${c.a} 与 ${c.b}（穿透 ${c.depthMm}mm）`,
        detail: `非相邻砖体在三维中相交，主要来自 ${culprit.id} 的大坡度/厚砖；${other.id} 为对侧砖。`,
        before: `${culprit.id} 坡度 ${culprit.param.slopeDeg}°、厚 ${culprit.param.thicknessMm}mm`,
        after: `${culprit.id} 坡度降至 ${newSlope}°（或减薄一档）`,
        fix: { type: 'tile-slope', targetId: culprit.id, patch: { slopeDeg: newSlope }, label: `减小 ${culprit.id} 坡度消碰撞` },
      });
    } else {
      const tile = tiles.find((t) => t.id === c.b);
      const slot = slots.find((s) => s.id === c.a);
      if (!tile || !slot) continue;
      const newSlope = Math.max(0.5, Math.round(tile.param.slopeDeg * 0.6 * 10) / 10);
      push({
        severity: 'must',
        category: '砖面',
        targetId: `${c.a}×${c.b}`,
        title: `支座 ${c.a} 与砖 ${c.b} 碰撞（${c.depthMm}mm）`,
        detail: `指定支座位置不可移动，需调整砖面姿态让出撑杆空间。`,
        before: `${tile.id} 坡度 ${tile.param.slopeDeg}°`,
        after: `坡度降至 ${newSlope}°`,
        fix: { type: 'tile-slope', targetId: tile.id, patch: { slopeDeg: newSlope }, label: `调整 ${tile.id} 避开 ${c.a}` },
      });
    }
  }

  if (stability.status === 'tip' || stability.status === 'unsupported') {
    // 找一个加入后裕度最大的未启用永久支座。
    const active = new Set(input.supportIds);
    const candidates = slots.filter((s) => s.role === 'permanent' && !active.has(s.id));
    let bestSlot: SupportSlot | null = null;
    let bestMargin = stability.marginMm;
    for (const cand of candidates) {
      const rep = evaluateStability(
        tiles.map((t) => ({ com: t.com, massKg: t.massKg })),
        [...slots.filter((s) => active.has(s.id)), cand],
      );
      if (rep.marginMm > bestMargin) {
        bestMargin = rep.marginMm;
        bestSlot = cand;
      }
    }
    push({
      severity: 'must',
      category: '支座',
      targetId: stability.pivot ? `${stability.pivot.a.x.toFixed(2)},${stability.pivot.a.y.toFixed(2)}` : 'support',
      title: stability.status === 'tip' ? '重心投影越过最后支撑边' : '当前没有任何附着支座',
      detail: `总质量 ${stability.massKg.toFixed(0)}kg，重心投影 (X ${stability.com.x.toFixed(2)}m, Z ${stability.com.z.toFixed(2)}m)，最小支撑裕度 ${stability.marginMm.toFixed(1)}mm。`,
      before: `已启用支座：${input.supportIds.join('、') || '无'}`,
      after: bestSlot ? `增装指定位置 ${bestSlot.id}（${bestSlot.name}），裕度可升至 ${bestMargin.toFixed(0)}mm` : '需重新选择支座组合或调整上部砖厚/坡度',
      fix: bestSlot ? { type: 'support-add', targetId: bestSlot.id, slotId: bestSlot.id, label: `增装 ${bestSlot.id}` } : null,
    });
  } else if (stability.status === 'caution') {
    push({
      severity: 'should',
      category: '支座',
      targetId: 'stability',
      title: `稳定裕度不足（${stability.marginMm.toFixed(0)}mm）或支座反力超限/脱空`,
      detail: stability.reactions
        .filter((r) => r.util > 1 || r.uplift)
        .map((r) => `${r.slotId} 反力 ${(r.reactionN / 1000).toFixed(2)}kN / 额定 ${(r.capacityN / 1000).toFixed(1)}kN${r.uplift ? '（负反力=脱空）' : ''}`)
        .join('；') || '建议增加支座或降低上部质量。',
      before: `裕度 ${stability.marginMm.toFixed(0)}mm（要求 ≥30mm）`,
      after: '增加相邻指定支座或调整压平方案的上部加厚',
      fix: null,
    });
  }

  return changes;
}

export function analyzePlan(input: DesignInput): Plan {
  const topology = getTopology(input.generation);
  const tiles = poseTiles(topology, input);
  const tileById = new Map(tiles.map((t) => [t.id, t]));
  const seams = buildSeams(input, tiles, topology);
  const seamById = new Map(seams.map((s) => [s.id, s]));
  const loops = buildLoops(tiles, seams, topology.contour);

  const slots = topology.slots;
  const slotById = new Map(slots.map((s) => [s.id, s]));
  const anchor3: Record<string, V3> = {};
  const supportBodies: Record<string, Poly> = {};
  for (const slot of slots) {
    const owner = slot.anchorTileId ? tileById.get(slot.anchorTileId) : undefined;
    const geo = buildSupportGeometry(slot, owner);
    anchor3[slot.id] = geo.anchor3;
    supportBodies[slot.id] = geo.body;
  }

  const activePermanent = input.supportIds.map((id) => slotById.get(id)).filter((s): s is SupportSlot => Boolean(s));
  const stability = evaluateStability(tiles.map((t) => ({ com: t.com, massKg: t.massKg })), activePermanent);

  // 设计碰撞只考核终态永久支座；临时撑属于装配过程，由顺序门控与预览展示。
  const collisions = buildCollisions({ tiles, seams, slotBodies: supportBodies, activeFixtureIds: input.supportIds, slotById });

  const changes = buildChanges(input, tiles, seams, loops, collisions, stability, slots);

  const xs = topology.contour.map((p) => p.x);
  const ys = topology.contour.map((p) => p.y);
  const zs = tiles.flatMap((t) => t.front.map((v) => v.z));
  const contourWidthMm = (Math.max(...xs) - Math.min(...xs)) * 1000;
  const contourHeightMm = (Math.max(...ys) - Math.min(...ys)) * 1000;
  const reliefRangeMm = (Math.max(...zs) - Math.min(...zs)) * 1000;
  const maxSlopeDeg = Math.max(...tiles.map((t) => t.param.slopeDeg));
  const totalMassKg = tiles.reduce((s, t) => s + t.massKg, 0);
  const seamFailCount = seams.filter((s) => !s.ok).length;
  const loopFailCount = loops.filter((l) => l.status === 'fail').length;
  const loopWarnCount = loops.filter((l) => l.status === 'warn').length;
  const mustChangeCount = changes.filter((c) => c.severity === 'must').length;
  const buildable = seamFailCount === 0 && collisions.length === 0 && (stability.status === 'stable');

  const checksumSource = JSON.stringify({
    g: input.generation,
    v: input.variantId,
    scale: input.reliefScale,
    mat: input.materialId,
    ov: input.overrides,
    strap: input.strapAssign,
    policy: input.strapPolicy,
    fixed: input.fixedSkuId,
    sup: [...input.supportIds].sort(),
    params: tiles.map((t) => [t.id, t.param.thicknessMm, t.param.slopeDeg, t.param.slopeDirDeg, t.param.depthMm]),
    straps: seams.map((s) => [s.id, s.skuId, Math.round(s.reqLengthMm)]),
  });
  const checksum = fnv(checksumSource);

  return {
    input,
    contour: topology.contour,
    tiles,
    tileById,
    edges: topology.edges,
    seams,
    seamById,
    loops,
    collisions,
    slots,
    slotById,
    anchor3,
    supportBodies,
    stability,
    changes,
    summary: {
      tileCount: tiles.length,
      seamCount: seams.length,
      loopCount: loops.length,
      contourWidthMm: Math.round(contourWidthMm),
      contourHeightMm: Math.round(contourHeightMm),
      reliefRangeMm: Math.round(reliefRangeMm),
      maxSlopeDeg: Math.round(maxSlopeDeg * 10) / 10,
      totalMassKg: Math.round(totalMassKg * 10) / 10,
      seamFailCount,
      loopFailCount,
      loopWarnCount,
      collisionCount: collisions.length,
      changeCount: changes.length,
      mustChangeCount,
      stability: stability.status,
      marginMm: Math.round(stability.marginMm),
      buildable,
      checksum,
    },
    checksum,
  };
}
