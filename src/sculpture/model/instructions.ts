// 导出可执行装配说明：Markdown 施工工单（真实安装角 + 临时支撑 + 步骤检查点）与 JSON 工单。
import type { CrossCheck, Plan, SequenceTrace } from './types';
import { MATERIALS, VARIANTS } from './catalog';

function mm(n: number): string {
  return `${Math.round(n)}`;
}

function seqStepTable(seq: SequenceTrace): string {
  const lines: string[] = [];
  lines.push('| 步 | 动作（可直接照做） | 关键安装参数 | 门控/检查点 |');
  lines.push('|---:|---|---|---|');
  seq.actions.forEach((a, i) => {
    const gate = seq.steps[i];
    let param = '';
    if (a.t === 'tile') {
      param = `砖 ${a.tileId}；随装 ${a.strapIds.length} 条连接条`;
    } else if (a.t === 'group') {
      param = `整段 ${a.tileIds.length} 砖 / ${a.strapIds.length} 条圈内连接条`;
    } else {
      param = a.slotId;
    }
    const check = gate ? gate.note.replace(/\|/g, '/') : '';
    lines.push(`| ${i + 1} | ${a.label.replace(/\|/g, '/')} | ${param} | ${check} |`);
  });
  return lines.join('\n');
}

export function buildInstructionsMarkdown(plan: Plan, cross: CrossCheck): string {
  const s = plan.summary;
  const material = MATERIALS.find((m) => m.id === plan.input.materialId) ?? MATERIALS[0];
  const variant = VARIANTS.find((v) => v.id === plan.input.variantId) ?? VARIANTS[0];
  const L: string[] = [];
  L.push(`# 准晶浅起伏雕塑 · 可执行装配说明`);
  L.push('');
  L.push(`- 工单校验和（终态指纹）：\`${plan.checksum}\``);
  L.push(`- 生成时间：${new Date().toLocaleString('zh-CN')}`);
  L.push(`- 方案：${variant.name}（起伏倍率 ${plan.input.reliefScale}）`);
  L.push(`- 材料：${material.name}（密度 ${material.density} kg/m³）`);
  L.push(`- 外轮廓（所有方案共用同一轮廓）：宽 ${mm(s.contourWidthMm)} mm × 高 ${mm(s.contourHeightMm)} mm`);
  L.push(`- 砖数：${s.tileCount} 块；接缝：${s.seamCount} 条；闭环环：${s.loopCount} 个`);
  L.push(`- 起伏范围：${mm(s.reliefRangeMm)} mm；最大安装坡度：${s.maxSlopeDeg}°；总质量约 ${s.totalMassKg} kg`);
  L.push(`- 终态稳定：${s.stability}（最小支撑裕度 ${s.marginMm} mm，要求 ≥ 30 mm）`);
  L.push(`- 可装成判定：${s.buildable ? '✅ 通过（无硬阻断）' : '❌ 存在硬阻断，先执行第 6 节更改'}`);
  L.push('');
  L.push('## 1. 坐标系与安装基准');
  L.push('');
  L.push('- 世界坐标：X 沿外轮廓水平向右，Y 竖直向上（地面 Y=0），Z 为浮雕出挑方向（+Z 朝向观众）。');
  L.push('- 全部尺寸单位：几何计算用米，工单标注用毫米；角度为度（°）。');
  L.push('- 地面支座只允许使用下表指定槽位 S1–S6，不得在表外位置新增永久支座。');
  L.push('- 每块砖的“安装坡度”为砖装饰面与墙平面（XY）的夹角；“坡向”为坡度下降/上升方向在 XY 内的方位角（0°=+X 向右，90°=+Y 向上）。');
  L.push('- 接缝“安装二面角”= 180° − 两砖面折角，即现场两块砖就位后正面形成的内角。');
  L.push('');
  L.push('## 2. 砖件加工/就位参数表（真实安装角）');
  L.push('');
  L.push('| 砖号 | 砖形 | 厚度 mm | 安装坡度 ° | 坡向 ° | 砖心深度 mm | 单块质量 kg | 人工调整 |');
  L.push('|---|---|---:|---:|---:|---:|---:|---|');
  for (const t of plan.tiles) {
    L.push(
      `| ${t.id} | ${t.kind === 'slender' ? '锐角黄金砖' : '钝角黄金砖'} | ${t.param.thicknessMm} | ${t.param.slopeDeg.toFixed(1)} | ${t.param.slopeDirDeg} | ${t.param.depthMm.toFixed(1)} | ${t.massKg.toFixed(2)} | ${t.manual ? '是' : '否'} |`,
    );
  }
  L.push('');
  L.push('## 3. 接缝与柔性连接条表');
  L.push('');
  L.push('> 状态为“**必须更换**”的连接条不得按原规格安装；替换后的规格以本表“选用连接条”列与第 6 节修复项为准。');
  L.push('');
  L.push('| 缝号 | 砖对 | 边长 mm | 安装二面角 ° | 面间折角 ° | 角点错位 mm | 需求跨度 mm | 选用连接条 | 条长 mm | 长度利用率 | 柔角上限 ° | 状态 |');
  L.push('|---|---|---:|---:|---:|---:|---:|---|---:|---:|---:|---|');
  for (const j of plan.seams) {
    L.push(
      `| ${j.id} | ${j.a}–${j.b} | ${j.lengthMm.toFixed(0)} | ${j.dihedralDeg.toFixed(1)} | ${j.foldDeg.toFixed(1)} | ${j.mismatchMm.toFixed(1)} | ${j.reqLengthMm} | ${j.skuId} | ${j.strapLengthMm} | ${(j.utilLength * 100).toFixed(0)}% | ${j.strapMaxFoldDeg} | ${j.ok ? 'OK' : '**必须更换**'} |`,
    );
  }
  L.push('');
  L.push('## 4. 闭环环圈校核（绕一圈能否闭回来）');
  L.push('');
  L.push('| 环号 | 顶点坐标 (X,Y) m | 环内砖数 | 角点残差 mm | 角度亏缺 ° | 状态 | 处理 |');
  L.push('|---|---|---:|---:|---:|---|---|');
  for (const l of plan.loops) {
    L.push(
      `| ${l.id} | (${l.vertex.x.toFixed(2)}, ${l.vertex.y.toFixed(2)}) | ${l.tileIds.length} | ${l.residualMm.toFixed(1)} | ${l.angleDeficitDeg.toFixed(1)} | ${l.status === 'ok' ? '闭合' : l.status === 'warn' ? '预警' : '不闭合'} | ${l.status === 'ok' ? '正常' : `修 ${l.deviatorTileId ?? '—'} 坡度 / 换更长连接条`} |`,
    );
  }
  L.push('');
  L.push('## 5. 支座、反力与临时支撑');
  L.push('');
  L.push('### 5.1 启用的永久支座（地面指定位置）');
  L.push('');
  L.push('| 槽位 | 名称 | 地面坐标 (X,Z) m | 底板 mm | 反力 kN | 额定 kN | 利用率 | 判定 |');
  L.push('|---|---|---|---:|---:|---:|---:|---|');
  for (const r of plan.stability.reactions) {
    L.push(
      `| ${r.slotId} | ${r.name} | (${r.x.toFixed(2)}, ${r.z.toFixed(2)}) | ${(plan.slotById.get(r.slotId)!.plateHalf * 2000).toFixed(0)}×${(plan.slotById.get(r.slotId)!.plateHalf * 2000).toFixed(0)} | ${(r.reactionN / 1000).toFixed(2)} | ${(r.capacityN / 1000).toFixed(1)} | ${(r.util * 100).toFixed(0)}% | ${r.uplift ? '**脱空/负反力，需锚固**' : r.util > 1 ? '**超载**' : 'OK'} |`,
    );
  }
  L.push('');
  L.push(`- 合力重心投影：(X ${plan.stability.com.x.toFixed(3)} m, Z ${plan.stability.com.z.toFixed(3)} m)，重心高度 Y ${plan.stability.com.y.toFixed(3)} m。`);
  L.push(`- 支撑多边形最小边裕度：${plan.stability.marginMm.toFixed(0)} mm；状态：${plan.stability.status}。`);
  if (plan.stability.pivot)
    L.push(`- 最后支撑边：(${plan.stability.pivot.a.x.toFixed(2)}, ${plan.stability.pivot.a.y.toFixed(2)})–(${plan.stability.pivot.b.x.toFixed(2)}, ${plan.stability.pivot.b.y.toFixed(2)})（XZ 平面坐标）。`);
  L.push('');
  L.push('### 5.2 临时支撑（仅装配期间使用，终态前拆除）');
  L.push('');
  const tempSlots = plan.slots.filter((s) => s.role === 'temp' && plan.input.tempIds.includes(s.id));
  if (tempSlots.length === 0) L.push('- 本方案未启用临时支撑（仅适用于门控全程稳定的顺序）。');
  else {
    L.push('| 槽位 | 名称 | 地面坐标 (X,Z) m | 锚固轮廓点 (X,Y) m | 建议顶托高度 m | 拆除时机 |');
    L.push('|---|---|---|---|---:|---|');
    for (const t of tempSlots) {
      const h = t.anchorPt ? t.anchorPt.y.toFixed(2) : '—';
      L.push(
        `| ${t.id} | ${t.name} | (${t.x.toFixed(2)}, ${t.z.toFixed(2)}) | (${(t.anchorPt?.x ?? 0).toFixed(2)}, ${(t.anchorPt?.y ?? 0).toFixed(2)}) | ${h} | 全部接缝/闭环复核通过、永久支座受力稳定后，按逆序逐根拆除 |`,
      );
    }
  }
  L.push('');
  L.push('## 6. 必须更改的砖面或连接条（开工前闭环）');
  L.push('');
  if (plan.changes.length === 0) L.push('当前方案无需更改。');
  else {
    L.push('| 级别 | 类别 | 对象 | 问题 | 现状 → 要求 | 可执行修复 |');
    L.push('|---|---|---|---|---|---|');
    for (const c of plan.changes) {
      L.push(
        `| ${c.severity === 'must' ? '**必须**' : '建议'} | ${c.category} | ${c.targetId} | ${c.detail.replace(/\|/g, '/')} | ${c.before} → ${c.after} | ${c.fix ? c.fix.label : '人工复核'} |`,
      );
    }
  }
  L.push('');
  L.push('## 7. 推荐装配顺序 A（工程顺序，逐步门控）');
  L.push('');
  L.push('施工要点：先支座后砖、自下而上、先临时撑后高圈；每步确认门控裕度后再进入下一步；连接条螺栓按对角顺序紧固到标定长度。');
  L.push('');
  L.push(seqStepTable(cross.seqA));
  L.push('');
  L.push('## 8. 双顺序核对记录（同一终态，不同过程）');
  L.push('');
  L.push(`- 终态工单校验和：\`${cross.planChecksum}\`；两条顺序使用同一 Plan，终态几何完全相同。`);
  L.push(`- 顺序 A：${cross.seqA.strategy}；动作 ${cross.seqA.actions.length} 个、门控 ${cross.seqA.steps.length} 道；结果：${cross.seqA.collapse ? '**失稳**' : '✅ 全程稳定并到达终态'}。`);
  L.push(`- 顺序 B：${cross.seqB.strategy}；结果：${cross.seqB.collapse ? `❌ 第 ${cross.seqB.collapse.stepIndex + 1} 动作倒塌 —— ${cross.seqB.collapse.reason}；倒下段 ${cross.seqB.collapse.componentTileIds.length} 块砖（${cross.seqB.collapse.componentTileIds.slice(0, 8).join('、')}${cross.seqB.collapse.componentTileIds.length > 8 ? '…' : ''}）。` : '未触发倒塌'}`);
  L.push('');
  L.push('| 核对断言 | 结果 | 记录 |');
  L.push('|---|---|---|');
  for (const a of cross.assertions) L.push(`| ${a.name} | ${a.pass ? '✅ 通过' : '❌ 未通过'} | ${a.detail} |`);
  L.push('');
  L.push('## 9. 碰撞检查');
  L.push('');
  if (plan.collisions.length === 0) L.push('未检出非相邻砖体或支座与砖的穿透（阈值 2 mm）。');
  else {
    L.push('| 类型 | 对象 A | 对象 B | 穿透 mm |');
    L.push('|---|---|---|---:|');
    for (const c of plan.collisions) L.push(`| ${c.kind === 'tile' ? '砖-砖' : '支座-砖'} | ${c.a} | ${c.b} | ${c.depthMm} |`);
  }
  L.push('');
  L.push('---');
  L.push('*本说明由“无周期 · 准晶镶嵌图案工坊 / 雕塑装配工作台”依据确定性几何与静力门控生成；角度与长度为模型计算值，现场以放样复核为准。*');
  return L.join('\n');
}

export function buildInstructionJson(plan: Plan, cross: CrossCheck): string {
  const payload = {
    kind: 'quasicrystal-sculpture-assembly-workorder',
    checksum: plan.checksum,
    generatedAt: new Date().toISOString(),
    input: plan.input,
    summary: plan.summary,
    coordinateConvention: { x: '水平向右 m', y: '竖直向上 m，地面 y=0', z: '浮雕出挑方向 m（+Z 朝前）', angleUnit: 'deg', lengthUnit: 'mm' },
    contour: plan.contour,
    tiles: plan.tiles.map((t) => ({
      id: t.id, kind: t.kind, polygonM: t.poly, centroidM: t.centroid, areaM2: t.area,
      paramMmDeg: t.param, normal: t.normal, comM: t.com, massKg: t.massKg, manual: t.manual,
    })),
    seams: plan.seams,
    loops: plan.loops,
    collisions: plan.collisions,
    slots: plan.slots.map((s) => ({ ...s })),
    stability: plan.stability,
    changes: plan.changes,
    crossCheck: {
      planChecksum: cross.planChecksum,
      assertions: cross.assertions,
      seqA: traceJson(cross.seqA),
      seqB: traceJson(cross.seqB),
    },
  };
  return JSON.stringify(payload, null, 2);
}

function traceJson(seq: SequenceTrace) {
  return {
    id: seq.id,
    name: seq.name,
    strategy: seq.strategy,
    completed: seq.completed,
    reachesTarget: seq.reachesTarget,
    collapse: seq.collapse,
    actions: seq.actions,
    gates: seq.steps.map((g) => ({
      stepIndex: g.stepIndex,
      label: g.actionLabel,
      ok: g.ok,
      worstMarginMm: g.worstMarginMm,
      note: g.note,
      components: g.components.map((c) => ({ tileIds: c.tileIds, supportSlotIds: c.supportSlotIds, status: c.status, marginMm: c.marginMm, reason: c.reason })),
    })),
  };
}

export function downloadText(filename: string, text: string, mime = 'text/markdown'): void {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
