import { analyzePlan } from '../src/sculpture/model/analyze';
import { runCrossCheck, buildSafeSequence, buildCrownFirstSequence } from '../src/sculpture/model/sequence';
import { DEFAULT_INPUT, VARIANTS } from '../src/sculpture/model/catalog';

for (const v of VARIANTS) {
  const p = analyzePlan({ ...DEFAULT_INPUT, variantId: v.id });
  console.log(`\n=== ${v.id} ${v.name} ===`);
  console.log('summary', JSON.stringify(p.summary));
  console.log('stability', p.stability.status, 'margin', p.stability.marginMm.toFixed(1), 'reactions', p.stability.reactions.map(r => `${r.slotId}:${(r.reactionN/1000).toFixed(2)}kN/u${(r.util*100).toFixed(0)}${r.uplift?'!':''}`).join(' '));
  console.log('collisions top', p.collisions.slice(0, 6).map(c => `${c.kind}:${c.a}x${c.b}@${c.depthMm}`).join(' '));
  console.log('loops status counts', p.loops.map(l=>l.status).reduce((a,s)=>(a[s]=(a[s]||0)+1,a),{}));
  console.log('changes', p.changes.map(c=>`${c.severity[0]}${c.category}:${c.targetId}`).slice(0,12).join(' | '));
}

const plan = analyzePlan(DEFAULT_INPUT);
const cross = runCrossCheck(plan);
console.log('\n=== CROSS CHECK default ===');
console.log('assertions');
for (const a of cross.assertions) console.log(a.pass ? 'PASS' : 'FAIL', a.name, '—', a.detail);
for (const seq of [cross.seqA, cross.seqB]) {
  console.log(`\n--- seq ${seq.id} actions=${seq.actions.length} steps=${seq.steps.length} collapse=${seq.collapse?`step${seq.collapse.stepIndex} ${seq.collapse.kind} tiles${seq.collapse.componentTileIds.length}`:'none'} completed=${seq.completed} target=${seq.reachesTarget}`);
  seq.steps.forEach((g, i) => {
    const bad = g.components.find(c=>c.status!=='stable');
    console.log(`  [${i}] ${g.actionLabel.slice(0,46)} | ok=${g.ok} margin=${g.worstMarginMm} comps=${g.components.map(c=>`${c.tileIds.length}:${c.status}/${c.marginMm.toFixed(0)}[${c.supportSlotIds.join(',')||'-'}]`).join(';')}${bad?` <<${bad.reason.slice(0,60)}`:''}`);
  });
}
