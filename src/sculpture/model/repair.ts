// 把分析给出的修复项应用到 DesignInput，并支持一键迭代修复后重新分析。
import { analyzePlan } from './analyze';
import type { ChangeItem, DesignInput, Fix, Plan } from './types';

export function applyFix(input: DesignInput, fix: Fix): DesignInput {
  const next: DesignInput = structuredClone(input);
  if (fix.type === 'tile-slope' && fix.patch) {
    next.overrides[fix.targetId] = { ...(next.overrides[fix.targetId] ?? {}), ...fix.patch };
  } else if (fix.type === 'strap' && fix.skuId) {
    next.strapAssign[fix.targetId] = fix.skuId;
  } else if (fix.type === 'support-add' && fix.slotId) {
    if (!next.supportIds.includes(fix.slotId)) next.supportIds = [...next.supportIds, fix.slotId];
  }
  return next;
}

export interface RepairRound {
  round: number;
  applied: ChangeItem[];
  plan: Plan;
}

export interface AutoRepairResult {
  input: DesignInput;
  rounds: RepairRound[];
  remaining: ChangeItem[];
  initialChecksum: string;
  finalChecksum: string;
}

/**
 * 顺序应用当前所有可执行修复（每轮重新分析，避免旧建议失效）。
 * 最多 3 轮；返回每轮记录与剩余问题。
 */
export function autoRepair(initial: DesignInput): AutoRepairResult {
  let input = structuredClone(initial);
  const rounds: RepairRound[] = [];
  const initialPlan = analyzePlan(input);
  const initialChecksum = initialPlan.checksum;
  for (let round = 1; round <= 3; round++) {
    const plan = analyzePlan(input);
    const actionable = plan.changes.filter((c) => c.fix);
    if (actionable.length === 0) {
      rounds.push({ round, applied: [], plan });
      return { input, rounds, remaining: plan.changes, initialChecksum, finalChecksum: plan.checksum };
    }
    const applied: ChangeItem[] = [];
    for (const c of actionable) {
      if (!c.fix) continue;
      input = applyFix(input, c.fix);
      applied.push(c);
    }
    rounds.push({ round, applied, plan });
  }
  const finalPlan = analyzePlan(input);
  return { input, rounds, remaining: finalPlan.changes, initialChecksum, finalChecksum: finalPlan.checksum };
}
