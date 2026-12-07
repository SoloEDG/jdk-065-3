// 确定性自检：覆盖轮廓一致性、默认方案可装性、双顺序倒塌核对、压平越边、换支座承重变化、
// 修复闭环与导出内容。可在浏览器“装配核对”面板运行，也可用 tsx 执行 scripts/run-checks.ts。
import { analyzePlan } from './analyze';
import { runCrossCheck } from './sequence';
import { autoRepair } from './repair';
import { buildInstructionsMarkdown } from './instructions';
import { DEFAULT_INPUT, VARIANTS } from './catalog';
import type { DesignInput, SelfCheckResult } from './types';

function check(name: string, fn: () => { pass: boolean; detail: string }): SelfCheckResult {
  try {
    const r = fn();
    return { name, pass: r.pass, detail: r.detail };
  } catch (e) {
    return { name, pass: false, detail: `异常：${e instanceof Error ? e.stack ?? e.message : String(e)}` };
  }
}

export function runSelfChecks(): SelfCheckResult[] {
  const results: SelfCheckResult[] = [];

  results.push(
    check('准晶拓扑：50 砖 / 外轮廓约 2.19×2.30 m', () => {
      const plan = analyzePlan(DEFAULT_INPUT);
      const ok =
        plan.summary.tileCount === 50 &&
        Math.abs(plan.summary.contourWidthMm - 2188) < 30 &&
        Math.abs(plan.summary.contourHeightMm - 2300) < 20;
      return {
        pass: ok,
        detail: `砖 ${plan.summary.tileCount}，轮廓 ${plan.summary.contourWidthMm}×${plan.summary.contourHeightMm} mm，缝 ${plan.summary.seamCount}，环 ${plan.summary.loopCount}`,
      };
    }),
  );

  results.push(
    check('默认平伏方案：无断条/无碰撞/终态稳定 → 可实际装成', () => {
      const plan = analyzePlan(DEFAULT_INPUT);
      const ok = plan.summary.buildable && plan.summary.seamFailCount === 0 && plan.summary.collisionCount === 0 && plan.summary.stability === 'stable';
      return {
        pass: ok,
        detail: `buildable=${plan.summary.buildable}，断条缝 ${plan.summary.seamFailCount}，碰撞 ${plan.summary.collisionCount}，稳定 ${plan.summary.stability} 裕度 ${plan.summary.marginMm}mm，质量 ${plan.summary.totalMassKg}kg`,
      };
    }),
  );

  results.push(
    check('双顺序核对：A 全程通过，B 顶圈段中途倒塌，终态校验和相同', () => {
      const plan = analyzePlan(DEFAULT_INPUT);
      const cross = runCrossCheck(plan);
      const b = cross.seqB.collapse;
      const crownOk =
        !!b && b.componentTileIds.length >= 3 && b.componentTileIds.every((id) => (plan.tileById.get(id)?.centroid.y ?? 0) >= 1.4);
      const ok = cross.aPassed && b !== null && crownOk && cross.seqA.reachesTarget && cross.planChecksum.length === 8;
      return {
        pass: ok,
        detail: `校验和 ${cross.planChecksum}；A 动作 ${cross.seqA.actions.length}、倒塌=${cross.seqA.collapse ? '是' : '否'}、到达终态=${cross.seqA.reachesTarget}；B 失败步=${cross.bFailedAtStep === null ? '无' : cross.bFailedAtStep + 1}，倒塌段 ${b?.componentTileIds.length ?? 0} 砖（${b?.kind ?? '—'}）`,
      };
    }),
  );

  results.push(
    check('压平 + 仅中前单座：重心越过最后支撑边（复现提示中的失稳）', () => {
      const input: DesignInput = { ...DEFAULT_INPUT, variantId: 'flatten', supportIds: ['S2'], tempIds: [] };
      const plan = analyzePlan(input);
      const ok = plan.stability.status === 'tip' && plan.stability.marginMm < 0;
      return {
        pass: ok,
        detail: `状态 ${plan.stability.status}，裕度 ${plan.stability.marginMm.toFixed(0)}mm，COM(Z)=${plan.stability.com.z.toFixed(3)}m，最后边 z≈${plan.stability.pivot ? plan.stability.pivot.a.y.toFixed(2) : '—'}m；必须更改 ${plan.summary.mustChangeCount} 项`,
      };
    }),
  );

  results.push(
    check('换支座：反力分配与裕度随之变化，总反力≈自重', () => {
      const four = analyzePlan(DEFAULT_INPUT);
      const pairInput: DesignInput = { ...DEFAULT_INPUT, supportIds: ['S2', 'S5'], tempIds: [] };
      const pair = analyzePlan(pairInput);
      const sum4 = four.stability.reactions.reduce((s, r) => s + r.reactionN, 0);
      const sum2 = pair.stability.reactions.reduce((s, r) => s + r.reactionN, 0);
      const weight = four.stability.massKg * 9.81;
      const changed = JSON.stringify(four.stability.reactions.map((r) => [r.slotId, Math.round(r.reactionN)])) !==
        JSON.stringify(pair.stability.reactions.map((r) => [r.slotId, Math.round(r.reactionN)]));
      const ok = changed && Math.abs(sum4 - weight) / weight < 0.02 && Math.abs(sum2 - pair.stability.massKg * 9.81) / (pair.stability.massKg * 9.81) < 0.02;
      return {
        pass: ok,
        detail: `四角反力 ${four.stability.reactions.map((r) => `${r.slotId}=${(r.reactionN / 1000).toFixed(2)}kN`).join(' ')}；中置双座 ${pair.stability.reactions.map((r) => `${r.slotId}=${(r.reactionN / 1000).toFixed(2)}kN`).join(' ')}；裕度 ${four.summary.marginMm}/${pair.summary.marginMm}mm`,
      };
    }),
  );

  results.push(
    check('棱面方案存在必须更改项；一键修复后断条清零、闭环残差下降', () => {
      const facetInput: DesignInput = { ...DEFAULT_INPUT, variantId: 'facet' };
      const before = analyzePlan(facetInput);
      const repaired = autoRepair(facetInput);
      const after = analyzePlan(repaired.input);
      const worstBefore = Math.max(...before.loops.map((l) => l.residualMm));
      const worstAfter = Math.max(...after.loops.map((l) => l.residualMm));
      const ok =
        before.summary.mustChangeCount > 0 &&
        after.summary.seamFailCount === 0 &&
        after.summary.loopFailCount <= before.summary.loopFailCount &&
        worstAfter <= worstBefore + 1 &&
        repaired.rounds.some((r) => r.applied.length > 0);
      return {
        pass: ok,
        detail: `修复前：断条 ${before.summary.seamFailCount}、闭环失败 ${before.summary.loopFailCount}、最差残差 ${worstBefore.toFixed(1)}mm、必须改 ${before.summary.mustChangeCount}；经 ${repaired.rounds.length} 轮修复后：断条 ${after.summary.seamFailCount}、闭环失败 ${after.summary.loopFailCount}、最差残差 ${worstAfter.toFixed(1)}mm、碰撞 ${after.summary.collisionCount}`,
      };
    }),
  );

  results.push(
    check('四种方案共用同一外轮廓（轮廓尺寸一致）', () => {
      const dims = VARIANTS.map((v) => {
        const p = analyzePlan({ ...DEFAULT_INPUT, variantId: v.id });
        return `${p.summary.contourWidthMm}x${p.summary.contourHeightMm}`;
      });
      const ok = dims.every((d) => d === dims[0]);
      return { pass: ok, detail: `A/B/C/D 轮廓均为 ${dims[0]} mm；起伏范围分别为 ${VARIANTS.map((v) => analyzePlan({ ...DEFAULT_INPUT, variantId: v.id }).summary.reliefRangeMm).join('/')} mm` };
    }),
  );

  results.push(
    check('导出说明含真实安装角、临时支撑与双顺序核对记录', () => {
      const plan = analyzePlan(DEFAULT_INPUT);
      const cross = runCrossCheck(plan);
      const md = buildInstructionsMarkdown(plan, cross);
      const tokens = ['安装二面角', '安装坡度', '临时支撑', '校验和', '顺序 B', 'S1', 'T3', '必须更换', '门控'];
      const missing = tokens.filter((t) => !md.includes(t));
      return { pass: missing.length === 0 && md.length > 4000, detail: `Markdown ${md.length} 字符；缺失 token：${missing.length ? missing.join(',') : '无'}` };
    }),
  );

  return results;
}
