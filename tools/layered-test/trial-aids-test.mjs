import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {makeEngine} from './engine.mjs';
import {trialStages} from './trial-stages.mjs';
import {aidTargets} from './trial-aid-targets.mjs';
import {createAidStore,replayCheckpoint,AID_KEY,MAX_CHECKPOINT_MOVES} from './trial-aids.mjs';
import {rateClear} from './trial-progress.mjs';
const E=makeEngine();
let checked=0;
for(const stage of trialStages){
 const report=JSON.parse(readFileSync(new URL('../pc-solver/'+stage.id+'.json',import.meta.url),'utf8'));
 const id=stage.id,mem=new Map(),storage={getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)};
 let aids=createAidStore(storage,trialStages),s=E.initialFormal(stage),actions=[],first=null,second=null,firstUnlock={},saved=null;
 assert.equal(aids.enabled(id,'undo'),false);assert.equal(aids.enabled(id,'checkpoint'),false);
 assert.equal(aids.save(id,s,actions),false);assert.equal(aids.restore(id,E),null);
 assert.equal(aids.markers(id,s,aidTargets[id].undo.z).some(m=>m.kind==='undo'),true);
 assert.deepEqual(aids.observe(id,s),[]);
 for(const a of report.witness){
  const r=E.tryAct(s,a);assert.equal(r.status,'ok');
  if(a.kind==='rotate')r.state.layers[a.z].woodTurn=((s.layers[a.z].woodTurn||0)+a.d+4)%4;
  s=r.state;actions.push(a);
  for(const k of aids.observe(id,s))firstUnlock[k]=s.moves;
  if(!s.clear&&aids.enabled(id,'checkpoint')){
   if(!first){assert.ok(aids.save(id,s,actions));first={state:E.clone(s),actions:actions.slice()};}
   else if(!second){assert.ok(aids.save(id,s,actions));second={state:E.clone(s),actions:actions.slice()};}
  }
  checked++;
 }
 assert.ok(s.clear);assert.equal(rateClear(id,s.moves),3);
 assert.ok(firstUnlock.undo>0&&firstUnlock.checkpoint>firstUnlock.undo);
 assert.ok(first);
 saved=second??first;
 aids=createAidStore(storage,trialStages);
 assert.ok(aids.enabled(id,'undo')&&aids.enabled(id,'checkpoint'));
 assert.equal(aids.markers(id,E.initialFormal(stage),aidTargets[id].undo.z).some(m=>m.kind==='undo'),false);
 assert.equal(aids.hasPoint(id),true);
 const restored=aids.restore(id,E);
 assert.deepEqual(restored.state,saved.state);assert.deepEqual(restored.actions,saved.actions);
 assert.equal(restored.history.length,saved.actions.length);
 assert.equal(restored.history.at(-1).moves,saved.state.moves-1);
 assert.equal(aids.save(id,s,actions),false);
 for(const other of trialStages.filter(x=>x.id!==id))assert.equal(aids.enabled(other.id,'undo'),false);
 assert.equal(replayCheckpoint(E,stage,report.witness),null);
 assert.equal(replayCheckpoint(E,stage,[{kind:'rotate',z:99,d:1}]),null);
 assert.equal(replayCheckpoint(E,stage,Array(MAX_CHECKPOINT_MOVES+1).fill({kind:'rotate',z:0,d:1})),null);
 mem.set(AID_KEY,'{bad');assert.equal(createAidStore(storage,trialStages).enabled(id,'undo'),false);
}
assert.equal(createAidStore(null,trialStages).enabled('legacy','undo'),true);
console.log('Aid targets, checkpoint overwrite, full replay, isolation and persistence: pass, '+trialStages.length+' stages / '+checked+' moves');
