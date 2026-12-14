import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {denseCandidatePool,evaluateDenseCandidate} from './dense-goal.mjs';
import {rankDensePool} from './candidate-knowledge.mjs';
import {proposeReachableGoals} from './reachable-goals.mjs';
const read=f=>JSON.parse(readFileSync(new URL('./joint-trials/'+f,import.meta.url),'utf8'));
const comparison=read('4x4-knowledge-comparison-v1.json');
for(const run of comparison.runs){
 const pool=denseCandidatePool(run.settings),ranked=rankDensePool(pool);
 assert.deepEqual(pool.candidates.map(c=>c.id),run.orderings.baseline);
 assert.deepEqual(ranked.map(r=>r.candidate.id),run.orderings.knowledge);
 for(const e of ranked)assert.deepEqual(e.knowledge,run.records.find(r=>r.id===e.candidate.id).knowledge);
}
const results=read('4x4-reachable-goals-v1.json');
const selected=read('4x4-dense-selected.json').selected;
for(const c of results.checks){
 const p=selected.find(p=>p.id===c.id);
 const r=proposeReachableGoals(p.stage,{cap:5000,horizon:22,minimum:8,maxGoals:10});
 assert.deepEqual(r.proposals.map(x=>({goal:x.goal,witness:x.witness.length})),c.proposals);
 assert.equal(r.visited,c.visited);
}
for(const run of results.runs){
 const pool=denseCandidatePool(run.settings);
 assert.deepEqual(pool.candidates.map(c=>c.id),run.rows.map(r=>r.id));
 for(const c of pool.candidates){
  const row=run.rows.find(r=>r.id===c.id),probe=proposeReachableGoals(c.stage,run.proposalSettings);
  assert.deepEqual(probe,row.probe);
  for(const [i,p] of probe.proposals.entries()){
   const actual=evaluateDenseCandidate({id:c.id+':p'+i,attempt:c.attempt,stage:p.stage},run.proofSettings);
   assert.deepEqual(actual,row.proposed[i]);
  }
 }
}
console.log('Matched ranking and reachable goal proposals reproduced');
