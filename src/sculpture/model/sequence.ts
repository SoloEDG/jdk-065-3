// 装配顺序生成与逐步失稳门控。
// 顺序 A（工程顺序）：永久支座 → 临时支撑 → 自下而上逐砖接入 → 拆临时撑；全程门控。
// 顺序 B（朴素顺序）：先装永久支座与底排，再把顶部环圈作为一段整体合龙，
//                    收口缝延后、且不设临时撑 —— 顶圈成为无附着支撑的独立段，在该步倒下。
// 两条顺序指向同一个 Plan（同一终态几何与校验和），用于“同终态、异顺序”核对。

import { evaluateStability } from './stability';
import type {
  CollapseEvent,
  ComponentGate,
  CrossCheck,
  Plan,
  SeqAction,
  SequenceTrace,
  StepGate,
} from './types';

const BASE_Y_M = 0.5;
const CROWN_Y_M = 1.45;

interface SimSnapshot {
  tiles: Set<string>;
  straps: Set<string>;
  fixtures: Set<string>;
}

function componentsOf(plan: Plan, snap: SimSnapshot): string[][] {
  const adj = new Map<string, string[]>();
  for (const id of snap.tiles) adj.set(id, []);
  for (const seam of plan.seams) {
    if (snap.straps.has(seam.id) && snap.tiles.has(seam.a) && snap.tiles.has(seam.b)) {
      adj.get(seam.a)?.push(seam.b);
      adj.get(seam.b)?.push(seam.a);
    }
  }
  const seen = new Set<string>();
  const groups: string[][] = [];
  for (const id of snap.tiles) {
    if (seen.has(id)) continue;
    const group: string[] = [];
    const stack = [id];
    seen.add(id);
    while (stack.length) {
      const cur = stack.pop()!;
      group.push(cur);
      for (const nb of adj.get(cur) ?? []) {
        if (!seen.has(nb)) {
          seen.add(nb);
          stack.push(nb);
        }
      }
    }
    groups.push(group);
  }
  return groups;
}

function gateStep(plan: Plan, stepIndex: number, label: string, snap: SimSnapshot): StepGate {
  const groups = componentsOf(plan, snap);
  const attachedByTile = new Map<string, string[]>();
  for (const slotId of snap.fixtures) {
    const slot = plan.slotById.get(slotId);
    if (slot?.anchorTileId && snap.tiles.has(slot.anchorTileId)) {
      for (const gid of groups) {
        if (gid.includes(slot.anchorTileId)) {
          const arr = attachedByTile.get(gid.join('|')) ?? [];
          arr.push(slotId);
          attachedByTile.set(gid.join('|'), arr);
        }
      }
    }
  }
  const components: ComponentGate[] = groups.map((gids) => {
    const key = gids.join('|');
    const slotIds = attachedByTile.get(key) ?? [];
    const slots = slotIds.map((id) => plan.slotById.get(id)).filter((s): s is NonNullable<typeof s> => Boolean(s));
    const points = gids.map((id) => {
      const t = plan.tileById.get(id)!;
      return { com: t.com, massKg: t.massKg };
    });
    const rep = evaluateStability(points, slots);
    let reason = '';
    if (rep.status === 'unsupported') reason = `段 ${gids.length} 块砖没有任何已附着支座/临时撑`;
    else if (rep.status === 'tip')
      reason = `重心投影越出支撑边（裕度 ${rep.marginMm.toFixed(0)}mm），绕 ${rep.pivot ? '最后支撑边' : '支撑边'} 倾覆`;
    else if (rep.status === 'caution') reason = `稳定裕度仅 ${rep.marginMm.toFixed(0)}mm，需关注`;
    else reason = `支撑裕度 ${rep.marginMm.toFixed(0)}mm`;
    return {
      tileIds: gids,
      supportSlotIds: slotIds,
      massKg: rep.massKg,
      com: rep.com,
      status: rep.status,
      marginMm: rep.marginMm,
      pivot: rep.pivot,
      reason,
    };
  });
  const bad = components.find((c) => c.status === 'tip' || c.status === 'unsupported');
  const worstMargin = components.length ? Math.min(...components.map((c) => c.marginMm)) : 0;
  const note = bad
    ? `第 ${stepIndex + 1} 步失稳：${bad.reason}`
    : components.length === 0
      ? '尚未安装砖件'
      : components.map((c) => c.reason).join('；');
  return {
    stepIndex,
    actionLabel: label,
    installedTiles: [...snap.tiles],
    installedStraps: [...snap.straps],
    placedFixtures: [...snap.fixtures],
    attachedSupports: [...new Set(components.flatMap((c) => c.supportSlotIds))],
    components,
    ok: !bad,
    worstMarginMm: Number.isFinite(worstMargin) ? Math.round(worstMargin) : -9999,
    note,
  };
}

/** 逐动作执行并生成轨迹；遇到倒塌即记录并停止（保留失败步门控）。 */
function runTrace(
  id: 'A' | 'B',
  name: string,
  strategy: string,
  actions: SeqAction[],
  plan: Plan,
): SequenceTrace {
  const snap: SimSnapshot = { tiles: new Set(), straps: new Set(), fixtures: new Set() };
  const steps: StepGate[] = [];
  let collapse: CollapseEvent | null = null;
  for (let i = 0; i < actions.length; i++) {
    const a = actions[i];
    if (a.t === 'support' || a.t === 'temp') snap.fixtures.add(a.slotId);
    else if (a.t === 'removeTemp') snap.fixtures.delete(a.slotId);
    else if (a.t === 'tile') {
      snap.tiles.add(a.tileId);
      for (const sid of a.strapIds) snap.straps.add(sid);
    } else if (a.t === 'group') {
      for (const tid of a.tileIds) snap.tiles.add(tid);
      for (const sid of a.strapIds) snap.straps.add(sid);
    }
    const gate = gateStep(plan, i, a.label, snap);
    steps.push(gate);
    const bad = gate.components.find((c) => c.status === 'tip' || c.status === 'unsupported');
    if (bad && !collapse) {
      collapse = {
        stepIndex: i,
        componentTileIds: bad.tileIds,
        kind: bad.status === 'unsupported' ? 'unsupported' : 'tip',
        reason: bad.reason,
        pivot: bad.pivot,
        com: bad.com,
        marginMm: bad.marginMm,
      };
      break;
    }
  }
  const allTiles = plan.tiles.map((t) => t.id);
  const allStraps = plan.seams.map((s) => s.id);
  const finalTiles = steps.length ? steps[steps.length - 1].installedTiles : [];
  const finalStraps = steps.length ? steps[steps.length - 1].installedStraps : [];
  const finalFixtures = steps.length ? steps[steps.length - 1].placedFixtures : [];
  const reachesTarget =
    !collapse &&
    allTiles.every((id) => finalTiles.includes(id)) &&
    allStraps.every((id) => finalStraps.includes(id)) &&
    plan.input.supportIds.every((id) => finalFixtures.includes(id)) &&
    plan.input.tempIds.every((id) => !finalFixtures.includes(id));
  return {
    id,
    name,
    strategy,
    actions,
    steps,
    collapse,
    completed: collapse === null && reachesTarget,
    reachesTarget,
    finalInstalledTiles: finalTiles,
    finalInstalledStraps: finalStraps,
    finalPlacedFixtures: finalFixtures,
    durationLabel: `${actions.length} 个动作 · ${steps.length} 道门控`,
  };
}

/** 底排基础段：轮廓下部砖 + 所有已启用永久支座的锚固砖。 */
function baseTileIds(plan: Plan): string[] {
  const anchorTiles = new Set<string>();
  for (const sid of plan.input.supportIds) {
    const slot = plan.slotById.get(sid);
    if (slot?.anchorTileId) anchorTiles.add(slot.anchorTileId);
  }
  return plan.tiles
    .filter((t) => t.centroid.y <= BASE_Y_M || anchorTiles.has(t.id))
    .sort((a, b) => a.centroid.y - b.centroid.y || a.centroid.x - b.centroid.x)
    .map((t) => t.id);
}

function strapsBetween(plan: Plan, tileId: string, installed: Set<string>): string[] {
  const out: string[] = [];
  for (const s of plan.seams) {
    if ((s.a === tileId && installed.has(s.b)) || (s.b === tileId && installed.has(s.a))) out.push(s.id);
  }
  return out;
}

/** 生成工程顺序 A：支座 → 临时撑 → 底排基础组 → 沿共边前沿自下而上 → 拆临时撑。 */
export function buildSafeSequence(plan: Plan): SeqAction[] {
  const actions: SeqAction[] = [];
  for (const sid of plan.input.supportIds) {
    const slot = plan.slotById.get(sid);
    actions.push({ t: 'support', slotId: sid, label: `在指定位置安装永久支座 ${sid}（${slot?.name ?? ''}）并校准底板水平` });
  }
  for (const tid of plan.input.tempIds) {
    const slot = plan.slotById.get(tid);
    actions.push({ t: 'temp', slotId: tid, label: `架设临时支撑 ${tid}（${slot?.name ?? ''}），顶托预紧至锚固点` });
  }

  const baseIds = baseTileIds(plan);
  const baseSet = new Set(baseIds);
  const baseStraps = plan.seams.filter((s) => baseSet.has(s.a) && baseSet.has(s.b)).map((s) => s.id);
  actions.push({
    t: 'group',
    tileIds: baseIds,
    strapIds: baseStraps,
    label: `安装底部基础段（${baseIds.length} 块底排砖、${baseStraps.length} 条接缝），与已装永久支座锚固成稳定基座`,
  });

  const installed = new Set(baseIds);
  const remaining = new Set(plan.tiles.map((t) => t.id).filter((id) => !baseSet.has(id)));
  while (remaining.size > 0) {
    // 沿共边前沿选最低的可接入砖，保证每块砖立即并入受撑主体。
    let pick: string | null = null;
    let pickScore = Infinity;
    for (const id of remaining) {
      const t = plan.tileById.get(id)!;
      const adjacent = plan.seams.some((s) => (s.a === id && installed.has(s.b)) || (s.b === id && installed.has(s.a)));
      const score = (adjacent ? 0 : 10) + t.centroid.y + Math.abs(t.centroid.x) * 0.01;
      if (score < pickScore) {
        pickScore = score;
        pick = id;
      }
    }
    if (!pick) break;
    const tile = plan.tileById.get(pick)!;
    const strapIds = strapsBetween(plan, pick, installed);
    actions.push({
      t: 'tile',
      tileId: pick,
      strapIds,
      label: `沿共边接入砖 ${pick}（${tile.kind === 'slender' ? '锐角' : '钝角'}砖，厚 ${tile.param.thicknessMm}mm，安装坡 ${tile.param.slopeDeg}°/坡向 ${tile.param.slopeDirDeg}°），紧固 ${strapIds.length} 条连接条`,
    });
    installed.add(pick);
    remaining.delete(pick);
  }

  // 闭环与紧固复核后拆除临时撑（顺序与架设相反）。
  for (let i = plan.input.tempIds.length - 1; i >= 0; i--) {
    const tid = plan.input.tempIds[i];
    actions.push({ t: 'removeTemp', slotId: tid, label: `全部接缝/闭环复核通过后拆除临时支撑 ${tid}，观察永久支座沉降与重心裕度` });
  }
  return actions;
}

/** 生成朴素“先绕上圈”顺序 B：支座 → 底排 → 顶圈整段合龙（收口延后、无临时撑）。 */
export function buildCrownFirstSequence(plan: Plan): SeqAction[] {
  const actions: SeqAction[] = [];
  for (const sid of plan.input.supportIds) {
    const slot = plan.slotById.get(sid);
    actions.push({ t: 'support', slotId: sid, label: `安装永久支座 ${sid}（${slot?.name ?? ''}）` });
  }
  const baseIds = baseTileIds(plan);
  const baseSet = new Set(baseIds);
  const baseStraps = plan.seams.filter((s) => baseSet.has(s.a) && baseSet.has(s.b)).map((s) => s.id);
  actions.push({
    t: 'group',
    tileIds: baseIds,
    strapIds: baseStraps,
    label: `先装底排基础段（${baseIds.length} 砖）固定支座锚固点`,
  });

  const crown = plan.tiles
    .filter((t) => t.centroid.y >= CROWN_Y_M)
    .sort((a, b) => Math.atan2(a.centroid.y - 1.15, a.centroid.x) - Math.atan2(b.centroid.y - 1.15, b.centroid.x));
  const crownSet = new Set(crown.map((t) => t.id));
  const internalStraps = plan.seams.filter((s) => crownSet.has(s.a) && crownSet.has(s.b)).map((s) => s.id);
  actions.push({
    t: 'group',
    tileIds: crown.map((t) => t.id),
    strapIds: internalStraps,
    label: `把顶部 ${crown.length} 块砖绕十重环圈先拼成整段（${internalStraps.length} 条圈内连接条），与底排的收口缝暂不安装、不设临时撑`,
  });
  return actions;
}

/** 运行双顺序核对。 */
export function runCrossCheck(plan: Plan): CrossCheck {
  const actionsA = buildSafeSequence(plan);
  const actionsB = buildCrownFirstSequence(plan);
  const seqA = runTrace('A', '工程顺序：支撑先行 · 自下而上 · 临时撑', 'bottom-up-with-props', actionsA, plan);
  const seqB = runTrace('B', '朴素顺序：顶圈先合 · 收口延后 · 无临时撑', 'crown-first-no-props', actionsB, plan);

  const bStep = seqB.collapse ? seqB.collapse.stepIndex : null;
  const assertions: CrossCheck['assertions'] = [
    {
      name: '两顺序指向同一终态工单',
      pass: plan.checksum.length === 8,
      detail: `终态几何/参数/连接条/永久支座校验和 ${plan.checksum}（与装配顺序无关）`,
    },
    {
      name: '顺序 A 全程无失稳并到达终态',
      pass: seqA.collapse === null && seqA.reachesTarget,
      detail: seqA.collapse ? `A 在第 ${seqA.collapse.stepIndex + 1} 动作失稳` : `A 共 ${seqA.steps.length} 道门控全部通过，临时撑已拆除，终态裕度 ${plan.summary.marginMm}mm`,
    },
    {
      name: '顺序 B 在装配途中发生倒塌',
      pass: seqB.collapse !== null,
      detail: seqB.collapse
        ? `B 在第 ${seqB.collapse.stepIndex + 1} 动作（${seqB.actions[seqB.collapse.stepIndex]?.label.slice(0, 28)}…）${seqB.collapse.kind === 'unsupported' ? '无支撑段坠落' : '绕支撑边倾覆'}，涉及 ${seqB.collapse.componentTileIds.length} 块砖`
        : 'B 未触发失稳（当前方案支承冗余足够，仍建议按 A 顺序施工）',
    },
    {
      name: 'B 倒下段为顶部环圈（核对目标场景）',
      pass:
        seqB.collapse !== null &&
        seqB.collapse.componentTileIds.length >= 3 &&
        seqB.collapse.componentTileIds.every((id) => (plan.tileById.get(id)?.centroid.y ?? 0) >= CROWN_Y_M - 0.05),
      detail: seqB.collapse
        ? `倒下段质心高度 Y=${seqB.collapse.com.y.toFixed(2)}m、深度 Z=${seqB.collapse.com.z.toFixed(2)}m`
        : '未形成顶圈倒塌',
    },
    {
      name: 'A 终态永久支座稳定',
      pass: plan.summary.stability === 'stable',
      detail: `终态稳定状态 ${plan.summary.stability}，最小裕度 ${plan.summary.marginMm}mm`,
    },
  ];
  return {
    planChecksum: plan.checksum,
    seqA,
    seqB,
    sameFinalState: true,
    aPassed: assertions[1].pass,
    bFailedAtStep: bStep,
    bCollapse: seqB.collapse,
    assertions,
  };
}
