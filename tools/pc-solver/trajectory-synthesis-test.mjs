import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {extractTrajectory,synthesizeTrajectory,replaySynthesis} from './trajectory-synthesis.mjs';
import {evaluateDenseCandidate} from './dense-goal.mjs';
import {shortestRouteMetrics} from './quality-audit.mjs';
import {createNaturalGame} from '../layered-test/natural-game.mjs';
const read=f=>JSON.parse(readFileSync(new URL('./joint-trials/'+f,import.meta.url),'utf8'));
const data=read('4x4-trajectory-synthesis-v1.json'),game=createNaturalGame();
let count=0;
for(const row of data.rows){
 const trace=extractTrajectory(row.stage,row.path);
 assert.deepEqual(trace,row.report.trace);
 for(const a of row.report.arms){
  const pool=synthesizeTrajectory(row.stage,trace,{...row.report.settings,mode:a.mode});
  const {stages,...rest}=pool;
  assert.deepEqual(rest,a.pool);
  assert.deepEqual(stages,a.rows.map(r=>r.stage));
  for(const r of a.rows){
   assert.deepEqual(replaySynthesis(r.stage,row.path,row.required),r.replay);
   count++;
   if(process.argv.includes('--full')&&r.proof){
    const {proofCap,minimum,maximum}=row.report.settings;
    assert.deepEqual(evaluateDenseCandidate({id:r.proof.id,stage:r.stage},{cap:proofCap,minimum,maximum,required:row.required}),r.proof);
   }
  }
 }
}
assert.equal(count,50);
const totals=Object.fromEntries(['initial','trajectory','contacts'].map(mode=>{
 const arms=data.rows.map(r=>r.report.arms.find(a=>a.mode===mode));
 return [mode,['proposed','clears','accepted'].map(k=>arms.reduce((n,a)=>n+a.summary[k],0))];
}));
assert.deepEqual(totals,{initial:[24,0,0],trajectory:[12,9,1],contacts:[14,14,3]});
if(process.argv.includes('--full')){
 for(const r of read('4x4-trajectory-three-reproof-v1.json').rows){
  assert.deepEqual(game.solve(game.initial(r.stage),r.cap,{maxMoves:12}),r.proof);
  assert.deepEqual(shortestRouteMetrics(r.stage,r.proof.path.length,r.cap,{perLayer:true}),r.route);
 }
 const q=read('4x4-trajectory-three-quality-v1.json');
 assert.deepEqual(evaluateDenseCandidate({id:q.result.id,stage:q.result.stage},q.settings),q.result);
}
console.log('Trajectory synthesis and legal replay regressions passed');
