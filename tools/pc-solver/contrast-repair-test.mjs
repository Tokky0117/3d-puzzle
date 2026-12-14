import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {replayEffect,contrastProposals,proveContrastCandidate} from './contrast-repair.mjs';
import {evaluateDenseCandidate} from './dense-goal.mjs';
const read=f=>JSON.parse(readFileSync(new URL('./joint-trials/'+f,import.meta.url),'utf8'));
const comparison=read('4x4-contrast-repair-v1.json');
for(const r of comparison.rows){
 const c=r.contrast,pool=contrastProposals(c.stage,c.positive,c.negative,r.required);
 assert.equal(pool.candidates.length,r.poolSize);
 for(const v of r.results){
  const {proof,elapsedMs,...proposal}=v;
  assert.deepEqual(pool.candidates[v.id],proposal);
  assert.deepEqual(proveContrastCandidate(proposal,r.required,{cap:6000,horizon:26,min:8}),proof);
 }
}
assert.equal(comparison.rows.reduce((s,r)=>s+r.random.certified,0),3);
assert.equal(comparison.rows.reduce((s,r)=>s+r.directed.certified,0),6);
for(const q of read('4x4-contrast-quality-v1.json').rows){
 const r=comparison.rows.find(r=>r.source===q.source&&r.index===q.index),c=r.results.find(v=>v.id===q.id);
 assert.deepEqual(evaluateDenseCandidate({id:q.result.id,stage:c.stage},{cap:6000,minimum:8,maximum:26,required:r.required}),q.result);
}
console.log('Contrast repair proposals, effect proofs and full quality audits reproduced');
