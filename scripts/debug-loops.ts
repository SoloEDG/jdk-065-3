import { analyzePlan } from '../src/sculpture/model/analyze';
import { DEFAULT_INPUT } from '../src/sculpture/model/catalog';

const p = analyzePlan(DEFAULT_INPUT);
console.log('gentle loops (sorted by residual):');
for (const l of p.loops.slice(0, 12)) {
  console.log(`${l.id} ${l.status} resid=${l.residualMm}mm deficit=${l.angleDeficitDeg}deg n=${l.tileIds.length} vertex=(${l.vertex.x.toFixed(3)},${l.vertex.y.toFixed(3)}) deviator=${l.deviatorTileId}`);
  for (const tid of l.tileIds) {
    const t = p.tileById.get(tid)!;
    const k = `${Math.round(l.vertex.x*100000)},${Math.round(l.vertex.y*100000)}`;
    const idx = t.poly.findIndex(pp => `${Math.round(pp.x*100000)},${Math.round(pp.y*100000)}` === k);
    const f = t.front[idx];
    console.log(`   ${tid} idx=${idx} slope=${t.param.slopeDeg} dir=${t.param.slopeDirDeg} depth=${t.param.depthMm} cornerZ=${(f.z*1000).toFixed(1)} planeC=${(t.plane.c*1000).toFixed(1)}`);
  }
}
// 检查 clamp 命中的砖
const clamped = p.tiles.filter(t => t.param.slopeDeg >= 7.49);
console.log('clamped gentle tiles:', clamped.map(t => `${t.id}@${t.param.slopeDeg}`).join(', '));
