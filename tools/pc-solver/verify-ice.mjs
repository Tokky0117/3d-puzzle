import {readFileSync} from 'node:fs';
import {deepStrictEqual as eq,ok} from 'node:assert/strict';
import {makeEngine} from '../layered-test/engine.mjs';
const E=makeEngine(),{cases}=JSON.parse(readFileSync(process.argv[2],'utf8'));
const sort=p=>p.slice().sort((a,b)=>a[1]-b[1]||a[0]-b[0]);
const snap=s=>({n:s.n,layers:s.layers.map(l=>({holes:sort(l.holes),blocks:l.blocks.map(b=>({fixed:b.fixed,cells:sort(b.cells),...(b.ice?{ice:true}:{})}))})),ball:s.ball,waters:s.waters.map(w=>({z:w.z,p:w.p})).sort((a,b)=>a.z-b.z||a.p[1]-b.p[1]||a.p[0]-b.p[0]),reached:s.reached,clear:s.clear,waterEnabled:s.waterEnabled});
let actions=0,frames=0,breaks=0,proofs=0,limits=0;
const rows=[];
for(const c of cases){
 let s=E.initialFormal(c.stage);eq(snap(s),c.initial,c.stage.name+' initial');
 for(const step of c.steps){
  const r=E.act(s,step.action);ok(r,c.stage.name+' illegal');
  eq(r.frames.map(f=>({kind:f.kind,state:snap(f.state)})),step.frames,c.stage.name+' frames');
  actions++;frames+=r.frames.length;breaks+=r.frames.filter(f=>f.kind==='ice-break').length;s=r.state;
 }
 if(c.solution){
  const ordinary=E.clone(c.stage);for(const l of ordinary.layers)for(const b of l.blocks)delete b.ice;
  const checks=[[c.stage,c.solution],[ordinary,c.no_break]];
  for(const [stage,rust] of checks){
   const js=E.solve(E.initialFormal(stage),20000);
   if(rust.status==='solved'){
    let end=E.initialFormal(stage);
    for(const a of rust.path){const r=E.act(end,a);ok(r,c.stage.name+' illegal Rust witness');end=r.state;}
    ok(end.clear,c.stage.name+' Rust witness fails');
   }
   if(js.status==='limit'||rust.status==='limit'){limits++;continue;}
   eq(rust.status,js.status,c.stage.name+' BFS status');
   if(js.status==='solved')eq(rust.path.length,js.path.length,c.stage.name+' shortest');
   proofs++;
  }
  rows.push({name:c.stage.name,normal:c.solution.status,shortest:c.solution.status==='solved'?c.solution.path.length:null,noBreak:c.no_break.status,noBreakShortest:c.no_break.status==='solved'?c.no_break.path.length:null});
 }
}
ok(breaks>=5,'missing ice break coverage');
ok(proofs>=8,'insufficient exact search comparisons');
console.log(JSON.stringify({cases:cases.length,actions,frames,breaks,proofs,limits,rows},null,2));
