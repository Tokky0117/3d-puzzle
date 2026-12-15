import {screen,prune} from './ordinary-prune.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const read=name=>JSON.parse(readFileSync(new URL('./joint-trials/'+name+'.json',import.meta.url),'utf8'));
const parents=read('route-12').long,report=read('pruned-12');
assert.equal(parents.length,report.rows.length);
const sums=[0,1].map(()=>({blocks:0,active:0,possible:0,essential:0,stops:0,minSlides:0})),counts={};
for(const a of report.rows){
 const p=parents[a.index],r=prune(p.stage,p.shortest,report);
 assert.deepEqual(a.removed,r.removed);assert.deepEqual(a.stage,r.stage);
 assert.deepEqual(a.attempts,r.attempts);
 for(const t of a.attempts)counts[t.status]=(counts[t.status]??0)+1;
 const details=[p,a].map(({stage,audit,shortest},i)=>{
  const m=screen(stage,shortest,report.cap,true);
  assert.deepEqual(m.essential,audit.essential);
  assert.equal(m.minSlides,audit.minSlides);assert.equal(m.active.length,audit.activeWithinHorizon);
  assert(m.essential.every(x=>m.possible.includes(x)));
  assert(m.possible.every(x=>m.active.includes(x)));
  const row={blocks:audit.total,active:m.active.length,possible:m.possible.length,essential:m.essential.length,stops:m.stops,minSlides:m.minSlides};
  for(const k of Object.keys(row))sums[i][k]+=row[k];
  return row;
 });
 console.log(JSON.stringify({index:a.index,details}));
}
console.log(JSON.stringify({sums,counts,layouts:report.layouts,shapes:report.shapes}));
