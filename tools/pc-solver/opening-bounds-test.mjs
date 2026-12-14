import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {openingBounds,openingDomains,stageOpeningCertificate} from './opening-bounds.mjs';
import {evaluateDenseCandidate} from './dense-goal.mjs';
const read=f=>JSON.parse(readFileSync(new URL('./joint-trials/'+f,import.meta.url),'utf8'));
const stage={n:3,layers:[{blocks:[{fixed:false,cells:[[0,0],[1,0],[2,0]]},{fixed:false,cells:[[0,1],[1,1],[2,1]]}],holes:[[1,0]]}]};
const a=openingBounds(stage,0,{horizon:2,cap:100}),b=openingBounds(stage,0,{horizon:2,cap:1});
assert.equal(a.cells[1].firstVacancy,2);
assert.equal(b.completeDepth,0);assert.equal(b.cells[1].lowerBound,1);
let count=0;
for(const f of ['4x4-opening-domains-two-v1.json','4x4-opening-domains-extended-v1.json'])for(const r of read(f).rows)for(const x of r.rows){
 assert.deepEqual(openingDomains(x.stage,{minimum:r.options.minimum,cap:1200}),x.domain);
 for(const arm of ['baseline','guided'])for(const v of x[arm].results){
  assert.deepEqual(stageOpeningCertificate(v.proof.stage),v.certificate);
  const route=v.proof.audit?.route??v.proof.route;
  if(route?.status==='solved'&&route.layerSlides)assert(route.layerSlides.every((l,z)=>l.minimum>=v.certificate.layers[z].minimum));
  if(arm==='guided')assert(v.certificate.layers.every((l,z)=>l.minimum>=r.options.minimum[z]));
  count++;
 }
}
assert.equal(count,12);
const accepted=read('4x4-opening-baseline-repairs-v1.json').rows.filter(r=>r.full);
assert.equal(accepted.length,2);
for(const r of accepted){
 const actual=evaluateDenseCandidate({id:r.full.id,stage:r.full.stage},{cap:7000,minimum:8,maximum:26,required:['rise']});
 assert.deepEqual(actual,r.full);
 assert.equal(actual.effectProof.status,'certified');
 assert(actual.audit.route.layerSlides.every(l=>l.minimum>=2));
}
console.log('Opening lower bounds, truncated search and water reproof reproduced');
