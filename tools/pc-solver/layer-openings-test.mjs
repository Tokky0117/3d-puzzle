import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {proposeLayerOpenings} from './layer-openings.mjs';
import {evaluateDenseCandidate} from './dense-goal.mjs';
import {createNaturalGame} from '../layered-test/natural-game.mjs';
const read=f=>JSON.parse(readFileSync(new URL('./joint-trials/'+f,import.meta.url),'utf8'));
const data=read('4x4-layer-openings-effect-v1.json'),game=createNaturalGame();
for(const row of data.rows){
 const r=proposeLayerOpenings(row.stage,row.opts);
 assert.deepEqual(r,row.probe);
 assert(r.visited<=row.opts.cap);
 for(const [i,p] of r.proposals.entries()){
  let s=game.initial(p.stage);
  for(const a of p.witness){const next=game.apply(s,a);assert(next&&!next.state.failed);s=next.state;}
  assert(s.clear);
  assert(row.opts.required.every(e=>p.labels.includes(e)));
  const actual=evaluateDenseCandidate({id:row.id+':v2:'+i,stage:p.stage},row.proofSettings);
  assert.deepEqual(actual,row.proofs[i]);
 }
}
const accepted=data.rows.flatMap(r=>r.proofs).filter(p=>p.status==='accepted');
assert.equal(accepted.length,1);
assert.equal(accepted[0].proof.path.length,14);
assert.equal(accepted[0].effectProof.avoid.rise.status,'no-solution-within-depth');
assert.deepEqual(accepted[0].audit.route.layerSlides,[{z:0,minimum:7,maximum:7},{z:1,minimum:1,maximum:1}]);
const known=read('4x4-selected.json').selected.find(p=>p.id===data.calibration.id);
assert.deepEqual(proposeLayerOpenings(known.stage,data.calibration.opts),data.calibration.result);
console.log('Layer opening effect-aware proposal and exact reproof reproduced');
