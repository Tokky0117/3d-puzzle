import assert from 'node:assert/strict';
import {createTrialEngine} from './natural-trial.mjs';
import {naturalTrialStages} from './natural-trial-stages.mjs';
import {trialStages} from './trial-stages.mjs';
import {stages as legacyStages} from './engine.mjs';
import {iceStages} from './ice-stages.mjs';
import {initialWaterStages} from './initial-water-stages.mjs';
import {certifiedSpecialStages} from './certified-special-stages.mjs';
import {createCheckpointStore,CHECKPOINT_KEY,AID_KEY} from './trial-aids.mjs';
const E=createTrialEngine(), stages=[...legacyStages,...trialStages,...iceStages,...initialWaterStages,...certifiedSpecialStages,...naturalTrialStages].map((st,i)=>st.id?st:{...st,id:'legacy-checkpoint-'+i+'-'+st.name});
const mem=new Map(),storage={getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)};
let store=createCheckpointStore(storage,stages);
for(const st of stages){
 const s=E.initialFormal(st);
 assert.equal(store.hasPoint(st.id),false);
 assert.equal(store.save(st.id,s,[],E),true);
 assert.deepEqual(store.restore(st.id,E).state,s);
 const a=[1,-1].map(d=>({kind:'rotate',z:0,d})).find(a=>{const r=E.tryAct(s,a);return r.status==='ok'&&!r.state.clear&&!r.state.failed;});
 if(a){
  const r=E.tryAct(s,a);
  if(!s.natural)r.state.layers[0].woodTurn=((s.layers[0].woodTurn||0)+a.d+4)%4;
  assert.equal(store.save(st.id,r.state,[a],E),true);
  store=createCheckpointStore(storage,stages);
  assert.deepEqual(store.restore(st.id,E).state,r.state);
  assert.deepEqual(store.restore(st.id,E).history,[]);
  assert.deepEqual(store.restore(st.id,E).actions,[a]);
 }
 assert.equal(store.save(st.id,{...s,failed:true},[],E),false);
}
assert.equal(createCheckpointStore(null,stages).save(stages[0].id,E.initialFormal(stages[0]),[],E),false);
const legacy=stages[0],legacyStorage=new Map([[AID_KEY,JSON.stringify({version:1,records:{[legacy.id]:{checkpoint:true,point:[]}}})]]);
const migrated=createCheckpointStore({getItem:k=>legacyStorage.get(k),setItem:(k,v)=>legacyStorage.set(k,v)},stages);
assert.deepEqual(migrated.restore(legacy.id,E).state,E.initialFormal(legacy));
assert.equal(legacyStorage.has(AID_KEY),true);
mem.set(CHECKPOINT_KEY,'{bad');
assert.equal(createCheckpointStore(storage,stages).hasPoint(stages[0].id),false);
console.log('Unconditional checkpoint: '+stages.length+' stages, replay, overwrite, persistence, legacy migration, failures: pass');
