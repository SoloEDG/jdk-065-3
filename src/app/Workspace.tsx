import { useState } from 'react';
import { Aperture, Download, Pause, Play } from 'lucide-react';
import { TilePalette } from '../features/tiles';
import { SeamPanel } from '../features/matching';
import { GrowthPanel } from '../features/growth';
import { ReplacementPanel } from '../features/replacement';
import { DisplayPanel,PatternCanvas } from '../features/exhibition';
import { useWorkshop } from './useWorkshop';
import { SculptureStudio } from '../sculpture';

type Mode = 'sculpture' | 'pattern';

export function Workspace() {
  const m=useWorkshop();
  const [mode,setMode]=useState<Mode>('sculpture');
  return <main className="workspace">
    <header className="masthead"><div className="identity"><Aperture size={32}/><div><p>APERIODIC / PATTERN ATELIER</p><h1>无周期 <span>准晶镶嵌图案工坊</span></h1></div></div>
      <div className="mode-switch" role="tablist" aria-label="工作台模式">
        <button type="button" role="tab" aria-selected={mode==='sculpture'} className={mode==='sculpture'?'active':''} onClick={()=>setMode('sculpture')}>雕塑装配<br/><small>站立浅起伏</small></button>
        <button type="button" role="tab" aria-selected={mode==='pattern'} className={mode==='pattern'?'active':''} onClick={()=>setMode('pattern')}>图案生长<br/><small>2D 镶嵌工坊</small></button>
      </div>
      <div className="formula"><strong>φ</strong><span>1.618033…<small>黄金比例</small></span></div></header>

    {mode==='sculpture' ? <SculptureStudio/> : <>
    <div className="workbench">
      <aside className="left"><TilePalette kind={m.kind} choose={m.setKind} counts={m.available}/><GrowthPanel generation={m.state.generation} count={m.state.placed.length} total={m.state.stock.length} add={m.add} fill={m.fill} reset={m.reset} setGeneration={m.generation}/><SeamPanel tiles={m.state.placed} marks={m.appearance.marks} setMarks={marks=>m.setAppearance({...m.appearance,marks})}/></aside>
      <section className="drawing"><div className="drawing-title"><strong>十重对称 · 黄金三角形</strong><span>{m.state.placed.length} 块 / 深度 {m.state.generation}</span></div>
        <PatternCanvas tiles={m.state.placed.slice(0,m.playback.step)} appearance={m.appearance} selected={m.state.selected} choose={m.choose} cut={m.showCut?m.cut:null}/>
        <div className="playback"><button onClick={m.playback.toggle} aria-label={m.playback.playing?'暂停拼接过程':'播放拼接过程'}>{m.playback.playing?<Pause size={16}/>:<Play size={16}/>}</button><input aria-label="拼接步骤" type="range" min={0} max={m.state.placed.length} value={m.playback.step} onChange={e=>m.playback.seek(+e.target.value)}/><span>{m.playback.step} / {m.state.placed.length}</span></div>
        <p className="status" role="status">{m.state.message}</p>
      </section>
      <aside className="right"><ReplacementPanel tile={m.selected} refine={m.refine} coarsen={m.coarsen}/><DisplayPanel appearance={m.appearance} change={m.setAppearance} cut={m.cut} setCut={m.setCut} scale={m.scale} setScale={m.setScale} download={m.download} pending={m.pending}/><label className="crop-toggle"><input type="checkbox" checked={m.showCut} onChange={e=>m.setShowCut(e.target.checked)}/>在画布显示导出裁框</label><div className="geometry-note"><span>从中心向外，秩序持续生长。</span><p>选择砖片检查局部结构，黄金细分只改变内部，外围接缝继续吻合。</p></div></aside>
    </div>
    <footer>两种砖形 · 五个方向族 · 无平移周期<span><Download size={13}/> 选区导出最高 3200 × 3200 px</span></footer>
    </>}
  </main>;
}
