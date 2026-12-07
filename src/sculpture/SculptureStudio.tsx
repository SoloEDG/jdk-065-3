import { Activity, Boxes, ShieldCheck, TriangleAlert } from 'lucide-react';
import { useSculpture } from './ui/useSculpture';
import { StudioCanvas } from './ui/StudioCanvas';
import {
  ChangesPanel,
  CrossCheckPanel,
  ExportPanel,
  LayerBar,
  PlaybackBar,
  StepNote,
  StrapPanel,
  SupportPanel,
  TileInspector,
  VariantCompare,
} from './ui/panels';

export function SculptureStudio() {
  const m = useSculpture();
  const s = m.plan.summary;
  const loopIssues = s.loopFailCount + s.loopWarnCount;
  return (
    <div className="studio">
      <div className="studio-intro">
        <div className="studio-intro-text">
          <p className="studio-eyebrow">SCULPTURE ASSEMBLY STUDIO · 准晶饰面 → 站立浅起伏雕塑</p>
          <h2>同一外轮廓下，比较真正装得起来的起伏</h2>
          <p>每块砖可选厚度与安装坡度；接缝配有限长度柔性连接条；地面支座仅限指定槽位。闭环、错位、碰撞、重心越边与装配顺序在同一引擎内核对。</p>
        </div>
        <div className="studio-kpis" aria-label="当前方案关键指标">
          <div className={`kpi ${s.buildable && s.mustChangeCount === 0 ? 'ok' : 'warn'}`}>
            <Activity size={15} />
            <span>可装成</span>
            <strong>{s.buildable ? (s.mustChangeCount ? `待改 ${s.mustChangeCount}` : '通过') : '硬阻断'}</strong>
          </div>
          <div className={`kpi ${loopIssues ? 'warn' : 'ok'}`}>
            <Boxes size={15} />
            <span>闭环异常环</span>
            <strong>{loopIssues} / {s.loopCount}</strong>
          </div>
          <div className={`kpi ${s.collisionCount ? 'bad' : 'ok'}`}>
            <TriangleAlert size={15} />
            <span>碰撞对</span>
            <strong>{s.collisionCount}</strong>
          </div>
          <div className={`kpi ${s.stability === 'stable' ? 'ok' : 'bad'}`}>
            <ShieldCheck size={15} />
            <span>稳定裕度</span>
            <strong>{s.marginMm} mm</strong>
          </div>
        </div>
      </div>

      <div className="studio-grid">
        <aside className="studio-col studio-left">
          <VariantCompare m={m} />
          <TileInspector m={m} />
          <StrapPanel m={m} />
        </aside>

        <section className="studio-center-col">
          <div className="viewer-card">
            <div className="viewer-title">
              <strong>整件三维预览</strong>
              <span>拖拽旋转 / 滚轮缩放 / 点击选砖 · 图层可切换接合、碰撞与承重</span>
            </div>
            <StudioCanvas
              ref={m.canvasApi}
              scene={m.scene}
              collapseEvent={m.activeCollapse}
              collapseToken={m.collapseToken}
              onSelectTile={m.setSelectedTile}
            />
            <LayerBar m={m} />
            <PlaybackBar m={m} onPlaySource={m.playSource} />
            <StepNote m={m} />
          </div>
          <ChangesPanel m={m} />
        </section>

        <aside className="studio-col studio-right">
          <SupportPanel m={m} />
          <CrossCheckPanel m={m} onPlaySource={m.playSource} />
          <ExportPanel m={m} />
        </aside>
      </div>
    </div>
  );
}
