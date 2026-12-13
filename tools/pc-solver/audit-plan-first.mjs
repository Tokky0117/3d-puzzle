// Independent, depth-bounded JS BFS audit. A resource limit is NOT proof.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createNaturalGame} from '../layered-test/natural-game.mjs';
const [file,rawBudget='250000']=process.argv.slice(2);
const budget=Number(rawBudget);
assert.ok(file&&Number.isSafeInteger(budget)&&budget>0);
const {stage,path,shortest,proofs}=JSON.parse(readFileSync(file,'utf8'));
assert.ok(Number.isSafeInteger(shortest)&&path.length===shortest);
const game=createNaturalGame();
const root=game.initial(stage);
let state=root;
const events=new Set();
for(const a of path){
 const r=game.apply(state,a);
 assert.ok(r&&!r.state.failed);
 for(const e of r.events)events.add(e.kind);
 for(const e of r.proofEvents)events.add(e);
 state=r.state;
}
assert.ok(state.clear);
for(const p of proofs)assert.ok(events.has(p.event));
const checks=[];
const normal=game.solve(root,budget,{maxMoves:shortest});
checks.push({kind:'shortest',status:normal.status,visited:normal.visited});
if(normal.status!=='limit'){
 assert.equal(normal.status,'solved');
 assert.equal(normal.path.length,shortest);
}
for(const p of proofs){
 const r=game.solve(root,budget,{avoidEvent:p.event,maxMoves:shortest});
 checks.push({kind:p.event,status:r.status,visited:r.visited});
 if(r.status!=='limit')assert.equal(r.status,'no-solution-within-depth');
}
console.log(JSON.stringify({file,shortest,witness:'verified-by-existing-js',
 status:checks.some(c=>c.status==='limit')?'audit-incomplete':'independently-verified',
 budget,checks}));
