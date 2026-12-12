// Independent JS audit of all shortest paths, including changing ice inventory.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {makeEngine} from '../layered-test/engine.mjs';
const E=makeEngine();
function audit(stage,shortest,cap){
 const root=E.initialFormal(stage),n=stage.n;
 const holeId=(z,p,rot)=>{let q=p.slice();for(let i=0;i<rot[z];i++)q=[q[1],n-1-q[0]];
  assert.ok(stage.layers[z].holes.some(h=>String(h)===String(q)),'original hole identity mismatch');
  return z+':'+q;
 };
 const total=stage.layers.reduce((a,l)=>a+l.holes.length,0);
 const key=(s,m)=>JSON.stringify([E.key(s),m.rot,[...m.used].sort(),m.support]);
 const initial={rot:stage.layers.map(()=>0),used:new Set(),support:''};
 const queue=[{s:root,m:initial,g:0,parent:-1}],seen=new Set([key(root,initial)]);
 let goals=0;
 for(let i=0;i<queue.length;i++){
  const {s,m,g}=queue[i];
  if(s.clear){goals++;
   if(g<shortest||m.used.size!==total||m.support==='many'){
    const path=[];for(let j=i;queue[j].parent>=0;j=queue[j].parent)path.unshift(queue[j].a);
    return {status:g<shortest?'shorter-than-expected':'counterexample',goals,path,visited:seen.size};
   }
   continue;
  }
  if(g>=shortest)continue;
  for(const a of E.actions(s)){
   const r=E.tryAct(s,a);if(r.status!=='ok')continue;
   const next={rot:m.rot.slice(),used:new Set(m.used),support:m.support};
   if(a.kind==='rotate'&&stage.layers[a.z].holes.length>1)next.rot[a.z]=(next.rot[a.z]+a.d+4)%4;
   // Single-hole identity does not depend on orientation.
   const id=(z,p)=>stage.layers[z].holes.length===1?z+':'+stage.layers[z].holes[0]:holeId(z,p,next.rot);
   for(let j=1;j<r.frames.length;j++){
    const f=r.frames[j],before=r.frames[j-1].state,b=before.ball;
    if(f.kind==='fall'||f.kind==='goal')next.used.add(id(b.z,b.p));
    if(f.kind==='rise')next.used.add(id(f.state.ball.z,f.state.ball.p));
    if(f.kind==='slide'&&E.hole(before.layers[b.z],b.p)){
     const plan=E.plan(before,'fall'),below=E.waterAt(before,b.z+1,b.p),same=E.waterAt(before,b.z,b.p);
     if(below&&!plan.water.includes(below.id)||same&&!plan.water.includes(same.id)){
      const k=id(b.z,b.p);next.support=next.support&&next.support!==k?'many':k;
     }
    }
   }
   const k=key(r.state,next);if(seen.has(k))continue;
   if(seen.size>=cap)return {status:'limit',goals,visited:seen.size};
   seen.add(k);queue.push({s:r.state,m:next,g:g+1,parent:i,a});
  }
 }
 return {status:goals?'pass':'no-optimal-goal',goals,visited:seen.size};
}
const report=JSON.parse(readFileSync(process.argv[2],'utf8'));
assert.equal(report.mode,'variable-hole-audit');
for(const r of report.rows){
 if(r.status==='unverified-shortest'){console.log(JSON.stringify({name:r.stage.name,status:r.status}));continue;}
 const js=audit(r.stage,r.shortest,report.cap);
 if(js.status!=='limit'&&r.status!=='limit')assert.equal(js.status,r.status,r.stage.name);
 if(r.status==='counterexample'||r.status==='shorter-than-expected'){
  let s=E.initialFormal(r.stage);for(const a of r.audit.counterexample){const q=E.tryAct(s,a);assert.equal(q.status,'ok');s=q.state;}assert.ok(s.clear);
 }
 console.log(JSON.stringify({name:r.stage.name,shortest:r.shortest,rust:r.audit,js}));
}
console.log(JSON.stringify({status:'pass',cases:report.rows.length}));
