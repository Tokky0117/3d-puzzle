import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {makeEngine} from './engine.mjs';
import {trialStages} from './trial-stages.mjs';
import {trialLevels} from './trial-levels.mjs';
import {floorPoint,worldPoint,createDiscoveryStore,HOLE_KEY} from './hole-discovery.mjs';
const E=makeEngine();
const metrics=JSON.parse(readFileSync(new URL('../pc-solver/trial-difficulty-v128.json',import.meta.url),'utf8'));
assert.deepEqual(Object.keys(trialLevels).sort(),trialStages.map(s=>s.id).sort());
for(const row of metrics.rows)assert.equal(trialLevels[row.id],row.draftLevel);
assert.equal(trialLevels['reference-600'],100);
assert.ok(trialLevels['dry-12-3layer-98']>100);
let checks=0;
for(let n=2;n<=12;n++)for(let x=0;x<n;x++)for(let y=0;y<n;y++)for(let t=0;t<4;t++){
 const p=[x,y];assert.deepEqual(floorPoint(n,worldPoint(n,p,t),t),p);checks++;
}
const stage={id:'sample',n:4,layers:[{holes:[[1,1],[2,0]],blocks:[{fixed:false,cells:[[1,1]]},{fixed:true,cells:[[2,0]]}]}]};
const memory=new Map(),storage={getItem:k=>memory.get(k),setItem:(k,v)=>memory.set(k,v)};
let store=createDiscoveryStore(storage,[stage]);const initial=structuredClone(stage);
assert.equal(store.observe(stage.id,initial),false);assert.deepEqual(store.covered(stage.id,initial,0),[]);
const open=structuredClone(initial);open.layers[0].blocks[0].cells=[[0,1]];
assert.equal(store.observe(stage.id,open),true);
assert.deepEqual(store.covered(stage.id,initial,0),[[1,1]]);
assert.equal(store.observe(stage.id,open),false);
const rot=structuredClone(initial);rot.layers[0].woodTurn=1;rot.layers[0].holes=rot.layers[0].holes.map(p=>worldPoint(4,p,1));
for(const b of rot.layers[0].blocks)b.cells=b.cells.map(p=>worldPoint(4,p,1));
assert.deepEqual(store.covered(stage.id,rot,0),[[2,1]]);
store=createDiscoveryStore(storage,[stage]);
assert.deepEqual(store.covered(stage.id,rot,0),[[2,1]]);
assert.deepEqual(store.covered('other',initial,0),[]);
memory.set(HOLE_KEY,JSON.stringify({version:1,records:{sample:['0:1,1','0:3,3','1:0,0']}}));
store=createDiscoveryStore(storage,[stage]);assert.deepEqual(store.covered(stage.id,initial,0),[[1,1]]);
const denied=createDiscoveryStore({getItem(){throw Error('denied')},setItem(){throw Error('denied')}},[stage]);
denied.observe(stage.id,open);assert.equal(denied.available,false);assert.deepEqual(denied.covered(stage.id,initial,0),[[1,1]]);
// Real certified replays: maintain UI woodTurn and verify that rotation never changes physical hole identity.
let replayed=0;
for(const st of trialStages){
 const report=JSON.parse(readFileSync(new URL('../pc-solver/'+st.id+'.json',import.meta.url),'utf8'));
 let s=E.initialFormal(st);const record=createDiscoveryStore(null,[st]);record.observe(st.id,s);
 for(const a of report.witness){
  const r=E.tryAct(s,a);assert.equal(r.status,'ok');
  if(a.kind==='rotate')r.state.layers[a.z].woodTurn=((s.layers[a.z].woodTurn||0)+a.d+4)%4;
  s=r.state;
  for(const [z,l] of s.layers.entries()){
   assert.deepEqual(l.holes.map(p=>floorPoint(s.n,p,l.woodTurn||0).join(',')).sort(),st.layers[z].holes.map(String).sort());
  }
  record.observe(st.id,s);replayed++;
 }
 assert.ok(s.clear);
}
console.log('Draft levels and persistent hole identities: pass, '+checks+' coordinate round trips / '+replayed+' replay actions');
