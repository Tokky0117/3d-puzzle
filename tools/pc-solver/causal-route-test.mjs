import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {causalRouteAudit} from './causal-route-audit.mjs';
import {shortestRouteMetrics} from './quality-audit.mjs';
import {denseRun} from './dense-goal.mjs';
const read=name=>JSON.parse(readFileSync(new URL('./joint-trials/'+name,import.meta.url),'utf8'));
const selected=read('4x4-dense-selected.json').selected;
const feedback=read('4x4-feedback-b2-transcribed.json').records;
const saved=read('4x4-causal-route-v1.json').rows;
assert.equal(selected.length,10);
for(const [i,p] of selected.entries()){
 const a=causalRouteAudit(p.stage,p.proof.normal.path);
 const b=causalRouteAudit(p.stage,feedback[p.id].rating.path);
 assert.deepEqual(a,saved[i].certified);assert.deepEqual(b,saved[i].played);
}
assert(saved[2].played.restores.some(r=>r.evidence.some(e=>e.actor==='ball')));
assert(saved[4].played.swaps.some(s=>s.kinds[0]!==s.kinds[1]&&s.status==='different-endpoint'));
assert.equal(saved[7].played.specialSteps[0].step,5);
const bounds=read('4x4-layer-slide-bounds-v1.json').checks;
for(const c of bounds){
 const p=selected.find(p=>p.id===c.id);
 const baseline=shortestRouteMetrics(p.stage,c.depth,60000);
 const {layerSlides,...extended}=shortestRouteMetrics(p.stage,c.depth,60000,{perLayer:true});
 assert.deepEqual(extended,baseline);assert.deepEqual(layerSlides,c.layerSlides);
}
const smoke=read('4x4-causal-smoke-v1.json').runs;
for(const s of smoke){
 const r=denseRun(s.settings);
 assert.deepEqual(r.counts,s.counts);assert.deepEqual(r.accepted,s.accepted);
}
console.log('Causal routes: 20 legal replays; layer bounds: 3 regressions; dense generation: 6 deterministic smoke profiles');
