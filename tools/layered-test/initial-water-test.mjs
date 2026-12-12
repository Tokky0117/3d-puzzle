import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {makeEngine} from './engine.mjs';
import {initialWaterStages as stages} from './initial-water-stages.mjs';
import {replayCheckpoint} from './trial-aids.mjs';
const E=makeEngine(),rot=(z=0,d=1)=>({kind:'rotate',z,d}),clone=E.clone;
const paths=[[rot()],[rot(),rot(),rot(1),rot(1)],[rot()]];
const kinds=new Set();let frames=0;
for(const [i,stage] of stages.entries()){
 const root=E.initialFormal(stage);
 assert.equal(root.moves,0);assert.equal(root.waters.length,stage.initialWaters.length);
 assert.equal(root.waterEnabled,false);assert.deepEqual(root.waters.map(({z,p})=>({z,p})),stage.initialWaters);
 let s=root;const history=[];
 for(const a of paths[i]){
  assert.equal(E.actions(s).some(a=>a.kind==='insert'),false);
  for(const p of s.layers[0].holes)assert.equal(E.tryAct(s,{kind:'insert',z:0,p}).status,'illegal');
  const before=clone(s);const r=E.tryAct(s,a);assert.equal(r.status,'ok',stage.name);
  assert.deepEqual(s,before);history.push(before);assert.equal(r.state.moves,s.moves+1);
  let count=s.waters.length;
  for(const f of r.frames){kinds.add(f.kind);frames++;assert.ok(f.state.waters.length<=count);count=f.state.waters.length;}
  s=r.state;
 }
 assert.ok(s.clear,stage.name+' witness');
 assert.deepEqual(history[0],E.initialFormal(stage));
 const sol=E.solve(E.initialFormal(stage),20000);assert.equal(sol.status,'solved',stage.name);
 assert.ok(sol.path.length<=paths[i].length);
 console.log(stage.name, 'shortest',sol.path.length,'visited',sol.visited);
}
for(const k of ['slide','fall','rise','ice-break','goal'])assert.ok(kinds.has(k),k+' coverage');
const base=stages[0];
for(const stage of [
 {...base,waterEnabled:true},{...base,initialWaters:null},{...base,initialWaters:[{z:2,p:[1,2]}]},
 {...base,initialWaters:[{z:0,p:[3,2]}]},{...base,initialWaters:[{z:0,p:[1,2]},{z:0,p:[1,2]}]},
 {...base,initialWaters:[{z:0,p:[1,0]}]},
 {...base,layers:[{holes:[[2,2]],blocks:[{fixed:true,cells:[[1,2]]}]}]}
])assert.throws(()=>E.initialFormal(stage));
assert.ok(replayCheckpoint(E,stages[1],[rot()]));
assert.equal(replayCheckpoint(E,stages[1],[{kind:'insert',z:0,p:[1,2]}]),null);
assert.ok(readFileSync(new URL('./sw.js',import.meta.url),'utf8').includes("'initial-water-stages.mjs'"));
console.log('Fixed initial water checks:',stages.length,'cases',frames,'frames');
