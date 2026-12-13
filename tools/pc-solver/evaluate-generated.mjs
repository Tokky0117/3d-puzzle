// Quality assessment is separate from the Python production engine.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createNaturalGame} from '../layered-test/natural-game.mjs';
import {profile} from './natural-difficulty.mjs';
import {scaledLevel} from './vendor/gamefactory/quality.mjs';

const [file,...flags]=process.argv.slice(2);
if(!file||flags.some(f=>f!=='--verify-certificate'&&!/^--audit-budget=[1-9][0-9]*$/.test(f)))throw Error('Usage: node tools/pc-solver/evaluate-generated.mjs stage-0001.json [--verify-certificate] [--audit-budget=1000000]');
const report=JSON.parse(readFileSync(file,'utf8'));
const calibration=JSON.parse(readFileSync(new URL('./natural-difficulty-v1.json',import.meta.url),'utf8'));
const {stage,path,shortest,proofs,search,conditions}=report;
assert.ok(search.status==='solved'&&path.length===shortest);
assert.deepEqual(proofs.map(p=>p.event),conditions.required_events);
const game=createNaturalGame();
let s=game.initial(stage);
const events=new Set();
for(const a of path){
 const next=game.apply(s,a);
 assert.ok(next&&!next.state.failed);
 for(const e of next.events)events.add(e.kind);
 for(const e of next.proofEvents)events.add(e);
 s=next.state;
}
assert.ok(s.clear);
for(const p of proofs){
 assert.ok(events.has(p.event));
 assert.equal(p.maxMoves,shortest);
 assert.equal(p.without.status,'no-solution-within-depth');
}
// Optional independent audit. The Python certificate supplies the expected
// visited counts; this is a verification budget, not a generation limit.
let optimality='python-certificate-not-independently-rerun';
if(flags.includes('--verify-certificate')){
 const root=game.initial(stage);
 const check=(expected,options={})=>{
  assert.ok(Number.isSafeInteger(expected.visited)&&expected.visited>0&&expected.visited<Number.MAX_SAFE_INTEGER);
  const {path,...result}=game.solve(root,expected.visited+1,options);
  assert.deepEqual(result,expected);
  return path;
 };
 if(!conditions.search_mode||conditions.search_mode==='bfs'){
  assert.deepEqual(check(search),path);
  for(const proof of proofs)assert.deepEqual(check(proof.without,{avoidEvent:proof.event,maxMoves:shortest}),[]);
 }else{
  // Different exact algorithms can have different counts and witnesses.
  // Audit with the original ordered JS BFS, not the optimized visited count.
  const budget=Number(flags.find(f=>f.startsWith('--audit-budget='))?.split('=')[1]??1000000);
  assert.ok(Number.isSafeInteger(budget)&&budget>0);
  const solved=game.solve(root,budget);
  assert.equal(solved.status,'solved','independent audit incomplete or invalid');
  assert.equal(solved.path.length,shortest);
  for(const proof of proofs){
   const restricted=game.solve(root,budget,{avoidEvent:proof.event,maxMoves:shortest});
   assert.equal(restricted.status,'no-solution-within-depth','independent proof audit incomplete or invalid');
  }
 }
 optimality='independently-verified-by-existing-js';
}
const metrics=profile(stage,path);
console.log(JSON.stringify({
 source:file,stage_id:report.stage_id,geometry:{n:stage.n,layers:stage.layers.length},
 witness:'verified-by-existing-js',optimality,
 requiredEvents:proofs.map(p=>p.event),...metrics,
 draftLevel:scaledLevel(metrics.score,calibration.referenceScore),
 humanQuality:'not-evaluated'
},null,2));
