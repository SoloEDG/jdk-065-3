import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { analyzePlan } from '../model/analyze';
import { runCrossCheck } from '../model/sequence';
import { autoRepair, applyFix as applyFixToInput } from '../model/repair';
import { runSelfChecks } from '../model/checks';
import { buildInstructionJson, buildInstructionsMarkdown, downloadText } from '../model/instructions';
import { DEFAULT_INPUT, STRAP_CATALOG, VARIANTS } from '../model/catalog';
import type {
  DesignInput,
  Fix,
  SelfCheckResult,
  TileParam,
  VariantId,
} from '../model/types';
import type { V3 } from '../lib/math3d';
import type { LayerToggles } from '../ui/draw3d';
import type { StudioCanvasHandle } from '../ui/StudioCanvas';

export type SeqSource = 'A' | 'B' | 'final';

export const DEFAULT_LAYERS: LayerToggles = {
  tiles: true,
  seams: true,
  supports: true,
  com: true,
  loops: false,
  grid: true,
  labels: true,
  collision: true,
};

export function useSculpture() {
  const [input, setInput] = useState<DesignInput>({ ...DEFAULT_INPUT, overrides: {}, strapAssign: {}, supportIds: [...DEFAULT_INPUT.supportIds], tempIds: [...DEFAULT_INPUT.tempIds] });
  const [selectedTile, setSelectedTile] = useState<string | null>(null);
  const [selectedSeam, setSelectedSeam] = useState<string | null>(null);
  const [layers, setLayers] = useState<LayerToggles>(DEFAULT_LAYERS);
  const [seqSource, setSeqSource] = useState<SeqSource>('final');
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [collapseToken, setCollapseToken] = useState(0);
  const [checkResults, setCheckResults] = useState<SelfCheckResult[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [repairMsg, setRepairMsg] = useState<string | null>(null);
  const [exportMsg, setExportMsg] = useState<string | null>(null);
  const canvasApi = useRef<StudioCanvasHandle>(null);

  const plan = useMemo(() => analyzePlan(input), [input]);
  const cross = useMemo(() => runCrossCheck(plan), [plan]);

  /** 四个方案在“同一轮廓、同一支座/材料/密度”下的对比计划（用各方案默认参数，不含手工覆盖）。 */
  const variantPlans = useMemo(
    () =>
      VARIANTS.map((v) =>
        analyzePlan({
          ...input,
          variantId: v.id as VariantId,
          overrides: {},
          strapAssign: {},
          strapPolicy: 'auto',
        }),
      ),
    [input],
  );

  const trace = seqSource === 'A' ? cross.seqA : cross.seqB;
  const stepCount = trace.steps.length;
  const maxStep = Math.max(0, stepCount - 1);

  // 输入变化后把回放步长夹回合法范围。
  useEffect(() => {
    setStep((s) => Math.min(s, Math.max(0, stepCount - 1)));
  }, [stepCount]);

  // 切换顺序时回到起点并暂停。
  const chooseSource = useCallback((src: SeqSource) => {
    setSeqSource(src);
    setStep(0);
    setPlaying(false);
    setCollapseToken((t) => t + 1);
  }, []);

  /** 切换顺序并立即开始回放（核对面板/回放条使用）。 */
  const playSource = useCallback((src: 'A' | 'B') => {
    setSeqSource(src);
    setStep(0);
    setPlaying(true);
    setCollapseToken((t) => t + 1);
  }, []);

  // 播放推进。
  useEffect(() => {
    if (!playing || seqSource === 'final') return;
    if (step >= maxStep) {
      setPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => setStep((s) => Math.min(maxStep, s + 1)), 820);
    return () => window.clearTimeout(timer);
  }, [playing, step, maxStep, seqSource]);

  // 到达倒塌步时触发画布动画。
  useEffect(() => {
    if (seqSource === 'final') return;
    const c = trace.collapse;
    if (c && step >= c.stepIndex) setCollapseToken((t) => t + 1);
  }, [step, seqSource, trace]);

  // 首次进入自动跑一遍引擎自检。
  useEffect(() => {
    setChecking(true);
    const id = window.setTimeout(() => {
      setCheckResults(runSelfChecks());
      setChecking(false);
    }, 120);
    return () => window.clearTimeout(id);
  }, []);

  const updateInput = useCallback((patch: Partial<DesignInput>) => {
    setInput((prev) => ({ ...prev, ...patch }));
    setRepairMsg(null);
  }, []);

  const selectVariant = useCallback((id: VariantId) => {
    setInput((prev) => ({ ...prev, variantId: id, overrides: {} }));
    setSelectedTile(null);
    setRepairMsg(null);
  }, []);

  const setTileParam = useCallback((tileId: string, patch: Partial<TileParam>) => {
    setInput((prev) => ({
      ...prev,
      overrides: { ...prev.overrides, [tileId]: { ...prev.overrides[tileId], ...patch } },
    }));
    setSelectedTile(tileId);
  }, []);

  const resetTileParam = useCallback((tileId: string) => {
    setInput((prev) => {
      const overrides = { ...prev.overrides };
      delete overrides[tileId];
      return { ...prev, overrides };
    });
  }, []);

  const setStrapAssign = useCallback((edgeId: string, skuId: string) => {
    setInput((prev) => ({ ...prev, strapAssign: { ...prev.strapAssign, [edgeId]: skuId } }));
  }, []);

  const toggleSupport = useCallback((slotId: string) => {
    setInput((prev) => ({
      ...prev,
      supportIds: prev.supportIds.includes(slotId)
        ? prev.supportIds.filter((id) => id !== slotId)
        : [...prev.supportIds, slotId],
    }));
  }, []);

  const toggleTemp = useCallback((slotId: string) => {
    setInput((prev) => ({
      ...prev,
      tempIds: prev.tempIds.includes(slotId) ? prev.tempIds.filter((id) => id !== slotId) : [...prev.tempIds, slotId],
    }));
  }, []);

  const applySupportPreset = useCallback((slots: string[]) => {
    setInput((prev) => ({ ...prev, supportIds: [...slots] }));
  }, []);

  const applyFix = useCallback((fix: Fix) => {
    setInput((prev) => applyFixToInput(prev, fix));
    setRepairMsg(`已应用修复：${fix.label}；全部校核已按新参数重算。`);
  }, []);

  const autoFixAll = useCallback(() => {
    const result = autoRepair(input);
    setInput(result.input);
    const applied = result.rounds.reduce((n, r) => n + r.applied.length, 0);
    const remainingMust = result.remaining.filter((c) => c.severity === 'must').length;
    setRepairMsg(`一键修复完成：${result.rounds.length} 轮迭代、应用 ${applied} 项改动；剩余必须处理 ${remainingMust} 项（可再次点击继续修复）。`);
  }, [input]);

  const runChecks = useCallback(() => {
    setChecking(true);
    window.setTimeout(() => {
      setCheckResults(runSelfChecks());
      setChecking(false);
    }, 60);
  }, []);

  const exportMarkdown = useCallback(() => {
    const md = buildInstructionsMarkdown(plan, cross);
    downloadText(`准晶雕塑装配说明-${plan.checksum}.md`, md);
    setExportMsg('Markdown 施工工单已导出（含真实安装角、连接条、临时支撑与双顺序核对）。');
  }, [plan, cross]);

  const exportJson = useCallback(() => {
    const json = buildInstructionJson(plan, cross);
    downloadText(`准晶雕塑装配工单-${plan.checksum}.json`, json, 'application/json');
    setExportMsg('JSON 结构化工单已导出，可对接生产/装配系统。');
  }, [plan, cross]);

  const exportPng = useCallback(() => {
    const canvas = canvasApi.current?.getCanvas();
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `准晶雕塑三维预览-${plan.checksum}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      setExportMsg('当前三维预览已导出为 PNG。');
    }, 'image/png');
  }, [plan.checksum]);

  const playToggle = useCallback(() => {
    if (seqSource === 'final') return;
    if (step >= maxStep) setStep(0);
    setPlaying((p) => !p);
  }, [seqSource, step, maxStep]);

  const seek = useCallback((n: number) => {
    setPlaying(false);
    setStep(Math.max(0, Math.min(maxStep, n)));
  }, [maxStep]);

  const replayCollapse = useCallback(() => canvasApi.current?.replayCollapse(), []);
  const resetView = useCallback(() => canvasApi.current?.resetView(), []);

  const currentGate = seqSource === 'final' ? null : trace.steps[Math.min(step, trace.steps.length - 1)] ?? null;
  const activeCollapse =
    seqSource === 'final' || !trace.collapse || step < trace.collapse.stepIndex ? null : trace.collapse;

  // 画布快照
  const scene = useMemo(() => {
    const allTiles = new Set(plan.tiles.map((t) => t.id));
    const allStraps = new Set(plan.seams.map((s) => s.id));
    let installedTiles = allTiles;
    let installedStraps = allStraps;
    let placedFixtures = new Set<string>(input.supportIds);
    let hull = plan.stability.hull;
    let hullStatus = plan.summary.stability;

    if (seqSource !== 'final' && currentGate) {
      installedTiles = new Set(currentGate.installedTiles);
      installedStraps = new Set(currentGate.installedStraps);
      placedFixtures = new Set(currentGate.placedFixtures);
      const st = currentGate.components.map((c) => c.status);
      hullStatus = st.includes('tip') || st.includes('unsupported') ? 'tip' : st.includes('caution') ? 'caution' : 'stable';
    } else {
      // 终态只保留永久支座；临时撑仅在顺序 A 回放中出现（工单中列明拆除时机）。
      placedFixtures = new Set<string>(input.supportIds);
    }
    const collisionTileIds = new Set(
      plan.collisions.filter((c) => c.kind === 'tile').flatMap((c) => [c.a, c.b]),
    );
    let comMarker: { com: V3; massKg: number } | null = null;
    if (seqSource !== 'final' && currentGate && currentGate.components.length > 0) {
      const main = [...currentGate.components].sort((a, b) => b.tileIds.length - a.tileIds.length)[0];
      comMarker = { com: main.com, massKg: main.massKg };
    }
    return {
      plan,
      layers,
      installedTiles,
      installedStraps,
      placedFixtures,
      selectedTile,
      selectedSeam,
      collisionTileIds,
      hull,
      hullStatus,
      reactionSlotIds: input.supportIds,
      comMarker,
    };
  }, [plan, input, layers, seqSource, currentGate, selectedTile, selectedSeam]);

  const selectedTileObj = selectedTile ? plan.tileById.get(selectedTile) ?? null : null;
  const selectedSeamObj = selectedSeam ? plan.seamById.get(selectedSeam) ?? null : null;

  return {
    input, setInput: updateInput,
    plan, cross, variantPlans,
    selectedTile, setSelectedTile, selectedTileObj,
    selectedSeam, setSelectedSeam, selectedSeamObj,
    layers, setLayers,
    seqSource, chooseSource, playSource, step, seek, playing, playToggle, maxStep, stepCount, currentGate, trace,
    collapseToken, activeCollapse, scene, canvasApi,
    checkResults, checking, runChecks,
    repairMsg, autoFixAll, applyFix,
    exportMsg, exportMarkdown, exportJson, exportPng,
    setTileParam, resetTileParam, setStrapAssign,
    toggleSupport, toggleTemp, applySupportPreset, selectVariant,
    replayCollapse, resetView,
    strapCatalog: STRAP_CATALOG,
  };
}

export type SculptureModel = ReturnType<typeof useSculpture>;
