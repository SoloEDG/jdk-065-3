import type { ReactNode } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileJson,
  FileText,
  FlaskConical,
  Image as ImageIcon,
  Layers,
  MapPin,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Wrench,
  XCircle,
} from 'lucide-react';
import {
  MATERIALS,
  SUPPORT_PRESETS,
  STRAP_CATALOG,
  THICKNESS_OPTIONS_MM,
  VARIANTS,
} from '../model/catalog';
import type {
  ChangeItem,
  CrossCheck,
  DesignInput,
  Plan,
  SelfCheckResult,
  TileParam,
  VariantId,
} from '../model/types';
import type { LayerToggles } from './draw3d';
import type { SculptureModel } from './useSculpture';

export function Panel({ title, tag, children, className = '', action }: {
  title: string; tag?: string; children: ReactNode; className?: string; action?: ReactNode;
}) {
  return (
    <section className={`panel studio-panel ${className}`}>
      <header>
        <h2>{title}</h2>
        {tag && <span>{tag}</span>}
        {action}
      </header>
      <div className="panel-body">{children}</div>
    </section>
  );
}

function VerdictBadge({ plan }: { plan: Plan }) {
  const s = plan.summary;
  if (!s.buildable) return <span className="badge badge-red">硬阻断</span>;
  if (s.mustChangeCount > 0) return <span className="badge badge-amber">需改 {s.mustChangeCount} 处</span>;
  return <span className="badge badge-green">可直接装成</span>;
}

export function VariantCompare({ m }: { m: SculptureModel }) {
  return (
    <Panel title="同轮廓起伏方案" tag={`外轮廓 ${m.plan.summary.contourWidthMm}×${m.plan.summary.contourHeightMm} mm 四案共用`}>
      <div className="variant-grid">
        {m.variantPlans.map((p, i) => {
          const v = VARIANTS[i];
          const active = m.input.variantId === v.id;
          return (
            <button
              key={v.id}
              type="button"
              className={`variant-card ${active ? 'chosen' : ''}`}
              onClick={() => m.selectVariant(v.id as VariantId)}
              aria-pressed={active}
            >
              <div className="variant-head">
                <strong>{v.short}</strong>
                <VerdictBadge plan={p} />
              </div>
              <p className="variant-desc">{v.desc}</p>
              <dl className="variant-metrics">
                <div><dt>起伏</dt><dd>{p.summary.reliefRangeMm}<small>mm</small></dd></div>
                <div><dt>最大坡</dt><dd>{p.summary.maxSlopeDeg}<small>°</small></dd></div>
                <div><dt>闭环异常</dt><dd className={p.summary.loopFailCount + p.summary.loopWarnCount ? 'warn-text' : ''}>{p.summary.loopFailCount + p.summary.loopWarnCount}<small>/{p.summary.loopCount}</small></dd></div>
                <div><dt>碰撞</dt><dd className={p.summary.collisionCount ? 'red-text' : ''}>{p.summary.collisionCount}</dd></div>
                <div><dt>裕度</dt><dd className={p.summary.marginMm < 30 ? 'red-text' : ''}>{p.summary.marginMm}<small>mm</small></dd></div>
                <div><dt>质量</dt><dd>{p.summary.totalMassKg}<small>kg</small></dd></div>
              </dl>
              <div className="variant-bar"><i style={{ width: `${Math.min(100, p.summary.reliefRangeMm / 3) }%` }} /></div>
            </button>
          );
        })}
      </div>
      <p className="panel-note">切换方案只改变砖厚与安装面坡度策略，砖网与外轮廓完全一致；所有指标由同一几何/静力引擎实时重算。</p>
    </Panel>
  );
}

function SliderRow({ label, value, min, max, step, unit, onChange, onCommit }: {
  label: string; value: number; min: number; max: number; step: number; unit: string;
  onChange: (v: number) => void; onCommit?: () => void;
}) {
  return (
    <label className="slider-row">
      <span>{label}</span>
      <input
        type="range" min={min} max={max} step={step} value={value}
        onChange={(e) => onChange(+e.target.value)}
        onPointerUp={onCommit}
      />
      <output>{value.toFixed(step < 1 ? 1 : 0)}<small>{unit}</small></output>
    </label>
  );
}

export function TileInspector({ m }: { m: SculptureModel }) {
  const t = m.selectedTileObj;
  if (!t) {
    return (
      <Panel title="砖面参数" tag="厚度 / 安装坡度">
        <p className="empty-hint">点击三维预览中的任意砖面，或在下方变更清单中点选对象，即可调整该砖的厚度、安装坡度、坡向与砖心深度。参数会即时驱动接缝、闭环、碰撞与承重重算。</p>
      </Panel>
    );
  }
  const ov = m.input.overrides[t.id] ?? {};
  const param: TileParam = t.param;
  const patch = (p: Partial<TileParam>) => m.setTileParam(t.id, p);
  return (
    <Panel
      title="砖面参数"
      tag={t.id}
      action={
        t.manual ? (
          <button type="button" className="icon-btn" title="恢复方案默认参数" onClick={() => m.resetTileParam(t.id)}>
            <RotateCcw size={14} />
          </button>
        ) : undefined
      }
    >
      <dl className="tile-facts studio-facts">
        <div><dt>砖形</dt><dd>{t.kind === 'slender' ? '锐角黄金砖 36/72/72°' : '钝角黄金砖 108/36/36°'}</dd></div>
        <div><dt>面积</dt><dd>{(t.area * 1e4).toFixed(0)} cm²</dd></div>
        <div><dt>单块质量</dt><dd>{t.massKg.toFixed(2)} kg</dd></div>
        <div><dt>当前状态</dt><dd>{t.manual ? '已人工覆盖' : '方案默认'}</dd></div>
      </dl>
      <div className="thick-quick">
        {THICKNESS_OPTIONS_MM.map((mm) => (
          <button
            key={mm} type="button"
            className={Math.abs(param.thicknessMm - mm) < 0.6 ? 'chosen' : ''}
            onClick={() => patch({ thicknessMm: mm })}
          >
            {mm}
          </button>
        ))}
        <span>mm 厚</span>
      </div>
      <SliderRow label="砖厚" value={param.thicknessMm} min={10} max={80} step={1} unit="mm" onChange={(v) => patch({ thicknessMm: v })} />
      <SliderRow label="安装坡度" value={param.slopeDeg} min={0} max={20} step={0.1} unit="°" onChange={(v) => patch({ slopeDeg: v })} />
      <SliderRow label="坡向" value={param.slopeDirDeg} min={0} max={360} step={1} unit="°" onChange={(v) => patch({ slopeDirDeg: v })} />
      <SliderRow label="砖心深度" value={param.depthMm} min={-60} max={140} step={0.5} unit="mm" onChange={(v) => patch({ depthMm: v })} />
      <p className="panel-note">坡向以轮廓平面内 0°=向右(X+)、90°=向上(Y+) 计；坡度即安装面与墙平面的夹角。人工覆盖会写入导出工单的每砖参数表。</p>
      {ov && Object.keys(ov).length > 0 && (
        <button type="button" className="link-button" onClick={() => m.resetTileParam(t.id)}>清除该砖全部人工覆盖</button>
      )}
    </Panel>
  );
}

export function StrapPanel({ m }: { m: SculptureModel }) {
  const { plan, input } = m;
  const failing = plan.seams.filter((s) => !s.ok);
  return (
    <Panel title="柔性连接条" tag={`${plan.summary.seamCount} 条缝 · ${failing.length} 条需处理`}>
      <label className="field inline-field">
        <span>选配策略</span>
        <select value={input.strapPolicy} onChange={(e) => m.setInput({ strapPolicy: e.target.value as DesignInput['strapPolicy'] })}>
          <option value="auto">按需求自动选配</option>
          <option value="fixed">统一使用指定规格</option>
        </select>
      </label>
      {input.strapPolicy === 'fixed' && (
        <label className="field inline-field">
          <span>统一规格</span>
          <select value={input.fixedSkuId} onChange={(e) => m.setInput({ fixedSkuId: e.target.value })}>
            {STRAP_CATALOG.map((s) => <option key={s.id} value={s.id}>{s.name}（{s.lengthMm}mm / {s.maxFoldDeg}°）</option>)}
          </select>
        </label>
      )}
      {failing.length > 0 ? (
        <div className="strap-fail-list">
          {failing.map((s) => {
            const assigned = input.strapAssign[s.edgeId] ?? 'AUTO';
            return (
              <div className="strap-row" key={s.id}>
                <div className="strap-row-head">
                  <strong>{s.id}</strong>
                  <span className="red-text">{s.reasons[0]}</span>
                </div>
                <div className="strap-meta">
                  {s.a}↔{s.b} · 二面角 {s.dihedralDeg}° · 需 {s.reqLengthMm}mm · 现选 {s.skuId}（{s.strapLengthMm}mm）
                </div>
                <select
                  value={assigned}
                  aria-label={`为 ${s.id} 选择连接条`}
                  onChange={(e) => m.setStrapAssign(s.edgeId, e.target.value === 'AUTO' ? '' : e.target.value)}
                >
                  <option value="AUTO">自动选配（清除指定）</option>
                  {STRAP_CATALOG.map((sku) => (
                    <option key={sku.id} value={sku.id}>{sku.name} · 需 {s.reqLengthMm}mm/{s.foldDeg}°</option>
                  ))}
                </select>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="ok-line"><CheckCircle2 size={15} /> 全部接缝的连接条长度与柔角均满足需求。</p>
      )}
      <details className="all-seams">
        <summary>查看全部 {plan.seams.length} 条接缝利用率</summary>
        <div className="seam-util-list">
          {plan.seams.map((s) => (
            <div key={s.id} className="seam-util-row" title={s.reasons.join('；')}>
              <span>{s.id}</span>
              <i className={`util-track ${s.ok ? 'ok' : 'bad'}`}><b style={{ width: `${Math.min(100, s.utilLength * 100)}%` }} /></i>
              <em>{Math.round(s.utilLength * 100)}%</em>
              <span className={s.utilFold > 1 ? 'red-text' : ''}>折{s.foldDeg.toFixed(0)}°</span>
            </div>
          ))}
        </div>
      </details>
    </Panel>
  );
}

export function SupportPanel({ m }: { m: SculptureModel }) {
  const { plan, input } = m;
  const activeReactions = plan.stability.reactions;
  const maxReaction = Math.max(1, ...activeReactions.map((r) => r.reactionN));
  const verdictClass = plan.summary.stability === 'stable' ? 'ok' : plan.summary.stability === 'caution' ? 'warn' : 'bad';
  return (
    <Panel title="指定支座与承重" tag="槽位固定 · 不可新增表外位置">
      <div className="preset-row">
        {SUPPORT_PRESETS.map((p) => {
          const active = p.slots.length === input.supportIds.length && p.slots.every((s) => input.supportIds.includes(s));
          return (
            <button key={p.id} type="button" className={`preset-btn ${active ? 'chosen' : ''}`} title={p.note} onClick={() => m.applySupportPreset(p.slots)}>
              {p.name}
            </button>
          );
        })}
      </div>
      <div className={`stability-box ${verdictClass}`}>
        <div className="stability-verdict">
          <ShieldCheck size={18} />
          <strong>
            {plan.stability.status === 'stable' ? '重心在支撑多边形内' :
              plan.stability.status === 'caution' ? '稳定裕度不足/反力异常' :
                plan.stability.status === 'tip' ? '重心越过最后支撑边' : '无附着支座'}
          </strong>
        </div>
        <dl className="stability-readings">
          <div><dt>最小裕度</dt><dd className={plan.summary.marginMm < 30 ? 'red-text' : ''}>{plan.summary.marginMm} mm</dd></div>
          <div><dt>总质量</dt><dd>{plan.summary.totalMassKg} kg</dd></div>
          <div><dt>重心 X / Z</dt><dd>{plan.stability.com.x.toFixed(2)} / {plan.stability.com.z.toFixed(2)} m</dd></div>
          {plan.stability.pivot && (
            <div className="pivot-row"><dt>最后支撑边</dt><dd>({plan.stability.pivot.a.x.toFixed(2)}, {plan.stability.pivot.a.y.toFixed(2)}) → ({plan.stability.pivot.b.x.toFixed(2)}, {plan.stability.pivot.b.y.toFixed(2)})</dd></div>
          )}
        </dl>
      </div>
      <div className="slot-list">
        {plan.slots.filter((s) => s.role === 'permanent').map((s) => {
          const on = input.supportIds.includes(s.id);
          const r = activeReactions.find((x) => x.slotId === s.id);
          const util = r?.util ?? 0;
          return (
            <label key={s.id} className={`slot-row ${on ? 'on' : ''}`}>
              <input type="checkbox" checked={on} onChange={() => m.toggleSupport(s.id)} />
              <MapPin size={13} />
              <span className="slot-name"><strong>{s.id}</strong> {s.name.replace('永久支座', '')}</span>
              <span className="slot-coord">({s.x.toFixed(2)},{s.z.toFixed(2)})</span>
              {on && r && (
                <span className="reaction">
                  <i className="reaction-track"><b style={{ width: `${Math.min(100, (r.reactionN / maxReaction) * 100)}%`, background: r.uplift || util > 1 ? '#d9534f' : util > 0.6 ? '#d9a441' : '#2f9e8f' }} /></i>
                  <em>{(r.reactionN / 1000).toFixed(2)}kN</em>
                </span>
              )}
            </label>
          );
        })}
      </div>
      <details className="temp-details" open={input.tempIds.length > 0}>
        <summary>临时支撑槽位（装配期使用，终态拆除）</summary>
        <div className="slot-list">
          {plan.slots.filter((s) => s.role === 'temp').map((s) => (
            <label key={s.id} className={`slot-row temp ${input.tempIds.includes(s.id) ? 'on' : ''}`}>
              <input type="checkbox" checked={input.tempIds.includes(s.id)} onChange={() => m.toggleTemp(s.id)} />
              <MapPin size={13} />
              <span className="slot-name"><strong>{s.id}</strong> {s.name}</span>
              <span className="slot-coord">({s.x.toFixed(2)},{s.z.toFixed(2)})</span>
            </label>
          ))}
        </div>
      </details>
      <p className="panel-note">反力按弹性支座刚性体模型分配（各支座等效刚度相同），利用率对照单座额定 {plan.slots.find((s) => s.id === input.supportIds[0])?.capacityN ?? 6000}N；负反力表示脱空。换支座后预览中的支座颜色、反力箭头、支撑多边形与裕度同步变化。</p>
    </Panel>
  );
}

function ChangeRow({ c, m }: { c: ChangeItem; m: SculptureModel }) {
  return (
    <div className={`change-row ${c.severity}`}>
      <div className="change-head">
        <span className={`severity ${c.severity}`}>{c.severity === 'must' ? '必须改' : '建议'}</span>
        <span className="change-cat">{c.category}</span>
        <strong>{c.title}</strong>
      </div>
      <p>{c.detail}</p>
      <div className="change-before-after"><span>现：{c.before}</span><span>→ 改：{c.after}</span></div>
      {c.fix && (
        <button type="button" className="small-primary" onClick={() => m.applyFix(c.fix!)}>
          <Wrench size={13} /> {c.fix.label}
        </button>
      )}
    </div>
  );
}

export function ChangesPanel({ m }: { m: SculptureModel }) {
  const must = m.plan.changes.filter((c) => c.severity === 'must').length;
  return (
    <Panel
      title="必须更改的砖面 / 连接条 / 支座"
      tag={`${m.plan.changes.length} 项（必须 ${must}）`}
      className="changes-panel"
      action={
        <button type="button" className="small-primary" onClick={m.autoFixAll}>
          <Wrench size={13} /> 一键应用全部修复
        </button>
      }
    >
      {m.repairMsg && <p className="repair-msg" role="status">{m.repairMsg}</p>}
      {m.plan.changes.length === 0 ? (
        <p className="ok-line big"><CheckCircle2 size={18} /> 当前方案在闭合、连接条、碰撞与稳定四个维度均通过，无需更改即可按 A 顺序装配。</p>
      ) : (
        <div className="change-list">
          {m.plan.changes.map((c) => <ChangeRow key={c.id} c={c} m={m} />)}
        </div>
      )}
    </Panel>
  );
}

export function CrossCheckPanel({ m, onPlaySource }: { m: SculptureModel; onPlaySource: (s: 'A' | 'B') => void }) {
  const cross: CrossCheck = m.cross;
  return (
    <Panel title="双顺序核对" tag="同终态 · 异过程">
      <div className="checksum-line">终态指纹 <code>{cross.planChecksum}</code></div>
      <div className="seq-cards">
        <button type="button" className={`seq-card a ${m.seqSource === 'A' ? 'active' : ''}`} onClick={() => onPlaySource('A')}>
          <div className="seq-card-head"><CheckCircle2 size={16} /><strong>顺序 A 工程顺序</strong></div>
          <p>{cross.seqA.strategy}</p>
          <dl>
            <div><dt>动作/门控</dt><dd>{cross.seqA.actions.length} / {cross.seqA.steps.length}</dd></div>
            <div><dt>结果</dt><dd className="green-text">{cross.seqA.collapse ? '失稳' : '全程稳定到达'}</dd></div>
          </dl>
          <span className="play-hint"><Play size={12} /> 在画布回放 A</span>
        </button>
        <button type="button" className={`seq-card b ${m.seqSource === 'B' ? 'active' : ''}`} onClick={() => onPlaySource('B')}>
          <div className="seq-card-head"><XCircle size={16} /><strong>顺序 B 顶圈先合</strong></div>
          <p>{cross.seqB.strategy}</p>
          <dl>
            <div><dt>失败步</dt><dd className="red-text">{cross.bFailedAtStep === null ? '—' : `第 ${cross.bFailedAtStep + 1} 步`}</dd></div>
            <div><dt>倒下段</dt><dd className="red-text">{cross.bCollapse ? `${cross.bCollapse.componentTileIds.length} 块砖` : '未倒塌'}</dd></div>
          </dl>
          <span className="play-hint"><Play size={12} /> 在画布回放 B（含倒塌）</span>
        </button>
      </div>
      {cross.bCollapse && (
        <div className="collapse-reason">
          <AlertTriangle size={14} />
          <span>{cross.bCollapse.reason}；倒下段质心 Y={cross.bCollapse.com.y.toFixed(2)}m、Z={cross.bCollapse.com.z.toFixed(2)}m。两条顺序的目标终态校验和一致。</span>
        </div>
      )}
      <ul className="assertion-list">
        {cross.assertions.map((a) => (
          <li key={a.name} className={a.pass ? 'pass' : 'fail'} title={a.detail}>
            {a.pass ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
            <span>{a.name}</span>
          </li>
        ))}
      </ul>
      <SelfCheckBlock results={m.checkResults} checking={m.checking} onRun={m.runChecks} />
    </Panel>
  );
}

function SelfCheckBlock({ results, checking, onRun }: { results: SelfCheckResult[] | null; checking: boolean; onRun: () => void }) {
  const pass = results?.filter((r) => r.pass).length ?? 0;
  return (
    <div className="selfcheck">
      <button type="button" className="link-button check-run" onClick={onRun} disabled={checking}>
        <FlaskConical size={13} /> {checking ? '正在运行引擎自检…' : `运行引擎自检（${pass}/${results?.length ?? 8} 通过）`}
      </button>
      {results && (
        <ul className="selfcheck-list">
          {results.map((r) => (
            <li key={r.name} className={r.pass ? 'pass' : 'fail'} title={r.detail}>
              {r.pass ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
              <span>{r.name}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ExportPanel({ m }: { m: SculptureModel }) {
  return (
    <Panel title="导出可执行说明" tag="真实安装角 + 临时支撑">
      <div className="export-buttons">
        <button type="button" className="primary full" onClick={m.exportMarkdown}>
          <FileText size={15} /> 导出 Markdown 施工工单
        </button>
        <button type="button" onClick={m.exportJson}>
          <FileJson size={15} /> 导出 JSON 结构工单
        </button>
        <button type="button" onClick={m.exportPng}>
          <ImageIcon size={15} /> 导出三维预览 PNG
        </button>
      </div>
      {m.exportMsg && <p className="repair-msg" role="status">{m.exportMsg}</p>}
      <p className="panel-note">工单包含：坐标基准、每砖厚度/坡度/坡向表、70 条接缝的二面角与连接条选型、21 个闭环环残差、支座反力与最后支撑边、临时撑位置与拆除时机、A 顺序逐步动作与门控、B 顺序倒塌核对记录、必须更改清单。</p>
      <div className="material-line">
        <span>当前材料</span>
        <select
          value={m.input.materialId}
          onChange={(e) => m.setInput({ materialId: e.target.value as DesignInput['materialId'] })}
        >
          {MATERIALS.map((mat) => <option key={mat.id} value={mat.id}>{mat.name}（{mat.density} kg/m³）</option>)}
        </select>
      </div>
      <div className="generation-line">
        <span>准晶细分</span>
        <select value={m.input.generation} onChange={(e) => m.setInput({ generation: +e.target.value as 2 | 3 })}>
          <option value={2}>二级 · 50 砖</option>
          <option value={3}>三级 · 130 砖</option>
        </select>
      </div>
      <div className="scale-line">
        <span>起伏倍率</span>
        <input type="range" min={0.6} max={1.4} step={0.05} value={m.input.reliefScale} onChange={(e) => m.setInput({ reliefScale: +e.target.value })} />
        <em>{m.input.reliefScale.toFixed(2)}×</em>
      </div>
    </Panel>
  );
}

export function LayerBar({ m }: { m: SculptureModel }) {
  const toggles: Array<{ key: keyof LayerToggles; label: string }> = [
    { key: 'tiles', label: '砖体' },
    { key: 'seams', label: '连接条' },
    { key: 'supports', label: '支座/反力' },
    { key: 'com', label: '重心' },
    { key: 'loops', label: '闭环' },
    { key: 'grid', label: '地面' },
    { key: 'labels', label: '标注' },
    { key: 'collision', label: '碰撞高亮' },
  ];
  return (
    <div className="layer-bar">
      <Layers size={14} />
      {toggles.map((t) => (
        <button
          key={t.key}
          type="button"
          className={`layer-chip ${m.layers[t.key] ? 'on' : ''}`}
          aria-pressed={m.layers[t.key]}
          onClick={() => m.setLayers({ ...m.layers, [t.key]: !m.layers[t.key] })}
        >
          {t.label}
        </button>
      ))}
      <button type="button" className="view-reset" onClick={m.resetView}><RotateCcw size={13} /> 复位视角</button>
    </div>
  );
}

export function PlaybackBar({ m, onPlaySource }: { m: SculptureModel; onPlaySource: (s: 'A' | 'B') => void }) {
  const isFinal = m.seqSource === 'final';
  return (
    <div className="playback-bar studio-playback">
      <div className="source-tabs" role="tablist" aria-label="装配顺序来源">
        <button type="button" className={m.seqSource === 'A' ? 'active' : ''} onClick={() => onPlaySource('A')}>顺序 A 工程</button>
        <button type="button" className={m.seqSource === 'B' ? 'active danger' : ''} onClick={() => onPlaySource('B')}>顺序 B 朴素</button>
        <button type="button" className={isFinal ? 'active' : ''} onClick={() => m.chooseSource('final')}>终态</button>
      </div>
      {!isFinal && (
        <>
          <button type="button" className="play-btn" onClick={m.playToggle} aria-label={m.playing ? '暂停' : '播放'}>
            {m.playing ? <Pause size={16} /> : <Play size={16} />}
          </button>
          <input
            aria-label="装配步骤"
            type="range" min={0} max={m.maxStep} value={Math.min(m.step, m.maxStep)}
            onChange={(e) => m.seek(+e.target.value)}
          />
          <span className="step-count">{Math.min(m.step + 1, m.stepCount)} / {m.stepCount} 步</span>
          {m.activeCollapse && (
            <button type="button" className="replay-collapse" onClick={m.replayCollapse}><RotateCcw size={13} /> 倒塌</button>
          )}
        </>
      )}
      {isFinal && <span className="final-label">终态预览：全部 {m.plan.summary.tileCount} 砖 / {m.plan.summary.seamCount} 缝 / 永久支座 {m.input.supportIds.length} 座</span>}
    </div>
  );
}

export function StepNote({ m }: { m: SculptureModel }) {
  if (m.seqSource === 'final') {
    return <p className="step-note" role="status">终态：{m.plan.summary.buildable ? '方案通过闭合、连接条、碰撞与稳定校核。' : '方案存在未闭环硬阻断，请查看变更清单。'} 校验和 {m.plan.checksum}。</p>;
  }
  const gate = m.currentGate;
  const isCollapse = m.activeCollapse !== null;
  return (
    <p className={`step-note ${isCollapse ? 'collapse' : gate?.ok ? 'ok' : 'warn'}`} role="status">
      <strong>第 {m.step + 1} 步 · </strong>{gate?.actionLabel ?? ''}
      {gate && <span className="gate-note">门控：{gate.note}</span>}
    </p>
  );
}
