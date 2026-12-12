import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {makeEngine} from '../layered-test/engine.mjs';
const E=makeEngine(),report=JSON.parse(readFileSync(process.argv[2],'utf8'));
assert.equal(report.mode,'initial-water');
assert.ok(Array.isArray(report.candidates));
assert.equal(report.status,report.candidates.length?'experimental-candidates':'no-candidate');
assert.equal(report.stats.accepted??0,report.candidates.length);
const optimalOnly=report.water_policy==='optimal-only';
assert.ok(optimalOnly||report.water_policy===undefined,'unknown water policy');
function checkProof(proof,shortest,allowLonger){
 if(proof.status==='unsolvable')return;
 assert.ok(allowLonger,'unexpected solvable restricted result');
 if(proof.status==='no_clear_within'){assert.equal(proof.path.length,0);return;}
 assert.equal(proof.status,'solved');assert.ok(Array.isArray(proof.path));assert.ok(proof.path.length>shortest,'no shortest-path advantage');
}
function compareProof(js,rust){
 if(js.status==='limit')return;
 assert.equal(js.status,rust.status);
 if(js.status==='solved')assert.equal(js.shortest,rust.path.length);
}
function restricted(root,cap,forbidRise=false,forbidBreak=false,maxMoves=null){
 const q=[{s:root,g:0}],seen=new Set([E.key(root)]);
 for(let i=0;i<q.length;i++){
  const {s,g}=q[i];if(s.clear)return {status:'solved',shortest:g};
  if(maxMoves!==null&&g>=maxMoves)continue;
  let limited=false;
  for(const a of E.actions(s)){
   assert.notEqual(a.kind,'insert');
   const r=E.tryAct(s,a);if(r.status!=='ok'||forbidRise&&r.frames.some(f=>f.kind==='rise')||forbidBreak&&r.frames.some(f=>f.kind==='ice-break'))continue;
   const key=E.key(r.state);if(seen.has(key))continue;
   if(seen.size>=cap){limited=true;continue;}
   seen.add(key);q.push({s:r.state,g:g+1});
  }
  if(limited)return {status:'limit'};
 }
 return {status:maxMoves===null?'unsolvable':'no_clear_within'};
}
for(const c of report.candidates){
 const st=c.stage;assert.equal(st.waterEnabled,false);assert.ok(st.initialWaters.length>=1);assert.equal(c.without_each_water.length,st.initialWaters.length);assert.equal(c.shortest,c.witness.length);assert.ok(c.shortest>=report.min);
 assert.equal(c.normal.status,'solved');checkProof(c.without_initial_water,c.shortest,optimalOnly);checkProof(c.without_rise,c.shortest,optimalOnly);
 let s=E.initialFormal(st),rises=0,falls=0,breaks=0;
 const turns=st.layers.map(()=>0),used=new Set(),outer=new Set();
 const measure=state=>{if(!c.outer_usage)return;const {z,p}=state.ball;let [x,y]=p;for(let i=0;i<turns[z];i++)[x,y]=[y,st.n-1-x];const k=z+':'+x+','+y;used.add(k);const {core,offset}=c.outer_usage;if(x<offset||y<offset||x>=offset+core||y>=offset+core)outer.add(k);};measure(s);
 for(const a of c.witness){assert.notEqual(a.kind,'insert');const r=E.tryAct(s,a);assert.equal(r.status,'ok');if(a.kind==='rotate')turns[a.z]=(turns[a.z]+a.d+4)%4;for(const f of r.frames){measure(f.state);if(f.kind==='rise')rises++;if(f.kind==='fall')falls++;if(f.kind==='ice-break')breaks++;}s=r.state;}
 assert.ok(s.clear);if(c.outer_usage){assert.equal(st.n,c.outer_usage.core+2);assert.equal(used.size,c.outer_usage.visited_cells);assert.equal(outer.size,c.outer_usage.outer_cells);assert.ok(outer.size>0);assert.equal(new Set([...outer].map(k=>k.split(':')[0])).size,c.outer_usage.outer_layers);if(c.outer_requirement){assert.ok(outer.size>=c.outer_requirement.cells);assert.ok(c.outer_usage.outer_layers>=c.outer_requirement.layers);}}
 assert.equal(rises,c.rises);assert.ok(rises>0);assert.equal(falls,c.falls);assert.equal(breaks,c.breaks);
 // Independently check proof where bounded JS search completes. Limit stays unknown.
 const normal=restricted(E.initialFormal(st),report.cap);
 const window=proof=>{if(proof.status!=='no_clear_within')return null;assert.equal(c.water_proof_window,c.shortest);return c.shortest;};
 const dry=restricted(E.initialFormal({...st,initialWaters:[]}),report.cap,false,false,window(c.without_initial_water));
 const noRise=restricted(E.initialFormal(st),report.cap,true,false,window(c.without_rise));
 if(normal.status!=='limit'){assert.equal(normal.status,'solved');assert.equal(normal.shortest,c.shortest);}
 compareProof(dry,c.without_initial_water);
 compareProof(noRise,c.without_rise);
 const each=[];
 for(const [i,water] of st.initialWaters.entries()){
  const proof=c.without_each_water[i];assert.equal(proof.index,i);assert.deepEqual(proof.removed,water);checkProof(proof.result,c.shortest,optimalOnly);
  const reduced={...st,initialWaters:st.initialWaters.filter((_,j)=>j!==i)};
  const result=restricted(E.initialFormal(reduced),report.cap,false,false,window(proof.result));
  compareProof(result,proof.result);
  each.push(result);
 }
 let noBreak=null;
 if(report.require_break){
  assert.ok(breaks>0);assert.equal(c.without_break.status,'unsolvable');
  noBreak=restricted(E.initialFormal(st),report.cap,false,true);
  if(noBreak.status!=='limit')assert.equal(noBreak.status,'unsolvable');
 }
 if(report.strict){
  assert.equal(c.strict_hole_audit,'pass');assert.equal(c.audit.status,'pass');
  assert.ok(c.audit.goals>0);assert.ok(c.audit.visited<=report.audit_cap);
 }
 console.log(JSON.stringify({name:st.name,shortest:c.shortest,normal,dry,noRise,each,noBreak,strict:c.strict_hole_audit}));
}
console.log(JSON.stringify({status:'pass',candidates:report.candidates.length,stats:report.stats}));
