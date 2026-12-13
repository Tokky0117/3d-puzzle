import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {trialStages} from './trial-stages.mjs';
import {trialShortest,thresholds,rateClear,readProgress,recordClear,visibleGoals,createProgressStore,STORAGE_KEY} from './trial-progress.mjs';

import {certifiedSpecialShortest,certifiedSpecialStages} from './certified-special-stages.mjs';
import {naturalTrialStages,naturalTrialShortest} from './natural-trial-stages.mjs';
assert.equal(Object.keys(trialShortest).length,trialStages.length+certifiedSpecialStages.length+naturalTrialStages.length);
for(const [id,shortest] of Object.entries({...certifiedSpecialShortest,...naturalTrialShortest})){
 assert.equal(thresholds(id).shortest,shortest);assert.equal(rateClear(id,shortest),3);
 assert.equal(rateClear(id,Math.ceil(shortest*13/10)+1),1);
 const records=Object.create(null);recordClear(records,id,shortest);
 assert.equal(visibleGoals(readProgress(JSON.stringify({version:1,records})),id).bestStars,3);
}
let checks=0;
for(const {id} of trialStages){
 const c=JSON.parse(readFileSync(new URL('../pc-solver/'+id+'.json',import.meta.url),'utf8'));
 const {shortest,star2}=thresholds(id);
 assert.equal(shortest,c.shortest);
 assert.equal(star2,Math.ceil(1.3*shortest));
 assert.equal(rateClear(id,shortest-1),0);
 assert.equal(rateClear(id,shortest),3);
 assert.equal(rateClear(id,shortest+1),2);
 assert.equal(rateClear(id,star2),2);
 assert.equal(rateClear(id,star2+1),1);
 for(const first of [1,2,3]){
  const records=Object.create(null);
  assert.deepEqual(visibleGoals(records,id),{bestMoves:null,bestStars:0,star2:null,star3:null});
  const moves=first===3?shortest:first===2?star2:star2+1;
  const result=recordClear(records,id,moves);
  assert.equal(result.stars,first);
  assert.deepEqual(visibleGoals(records,id),{bestMoves:moves,bestStars:first,star2,star3:first>=2?shortest:null});
  const saved=readProgress(JSON.stringify({version:1,records}));
  assert.deepEqual(visibleGoals(saved,id),visibleGoals(records,id));
  const repeat=recordClear(saved,id,star2+5);
  assert.equal(repeat.stars,1);
  assert.equal(repeat.changed,false);
  assert.equal(recordClear(saved,id,shortest).stars,3);
  assert.equal(visibleGoals(saved,id).star3,shortest);
  assert.equal(visibleGoals(saved,id).bestMoves,shortest);
  checks+=9;
 }
}
const id=trialStages[0].id,{shortest,star2}=thresholds(id);
const data=new Map(),storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};
let store=createProgressStore(storage);
assert.equal(store.goals(id).bestStars,0);
assert.equal(store.clear(id,star2+1).stars,1);
store=createProgressStore(storage);
assert.equal(store.goals(id).star2,star2);assert.equal(store.goals(id).star3,null);
assert.equal(store.clear(id,star2).stars,2);
store=createProgressStore(storage);
assert.equal(store.goals(id).star3,shortest);
assert.equal(store.clear(id,shortest).stars,3);
assert.equal(store.clear(id,star2+7).stars,1);
assert.equal(createProgressStore(storage).goals(id).bestStars,3);
assert.ok(data.has(STORAGE_KEY));
assert.equal(store.goals('legacy'),null);assert.equal(store.clear('legacy',1),null);
assert.equal(store.clear(id,NaN),null);assert.equal(store.clear(id,shortest-1),null);
assert.equal(Object.keys(readProgress('{broken')).length,0);
const denied=createProgressStore({getItem(){throw Error('denied')},setItem(){throw Error('denied')}});
assert.equal(denied.available,false);assert.equal(denied.clear(id,shortest).stars,3);assert.equal(denied.goals(id).bestStars,3);
console.log('Trial star evaluation, disclosure and persistence: pass, '+trialStages.length+' stages / '+checks+' scenario assertions');

 // Storage migration: legacy payloads, exact keys and bytes, distinct historical error policies.
import {createGameStorage} from './gamefactory-storage.mjs';
import {createDiscoveryStore,HOLE_KEY} from './hole-discovery.mjs';
import {createAidStore,AID_KEY} from './trial-aids.mjs';
const legacyStage=trialStages[0],legacyId=legacyStage.id,legacyShortest=thresholds(legacyId).shortest;
const mem=new Map(),backend={getItem:k=>mem.get(k)??null,setItem:(k,v)=>mem.set(k,v)};
for(const [key,make,strict] of [[STORAGE_KEY,()=>createProgressStore(backend),false],[HOLE_KEY,()=>createDiscoveryStore(backend,trialStages),true],[AID_KEY,()=>createAidStore(backend,trialStages),true]]){
 for(const raw of [null,'','null','{}','{"version":99,"records":{}}','{"version":1,"records":{}}']){
  mem.set(key,raw);assert.equal(make().available,true,key+' valid or empty');
 }
 mem.set(key,'{bad');assert.equal(make().available,!strict,key+' legacy malformed policy');
}
const legacyProgress={version:1,records:{[legacyId]:{bestMoves:legacyShortest,bestStars:3,reveal2:true,reveal3:true}}};
mem.set(STORAGE_KEY,JSON.stringify(legacyProgress));
assert.equal(createProgressStore(backend).goals(legacyId).bestStars,3);
assert.equal(mem.get(STORAGE_KEY),JSON.stringify(legacyProgress));
const initialHole=legacyStage.layers[0].holes[0],holeValue={version:1,records:{[legacyId]:['0:'+initialHole.join(',')]}};
mem.set(HOLE_KEY,JSON.stringify(holeValue));assert.equal(createDiscoveryStore(backend,trialStages).available,true);
assert.equal(mem.get(HOLE_KEY),JSON.stringify(holeValue));
const aidValue={version:1,records:{[legacyId]:{undo:true,checkpoint:true,point:[]}}};
mem.set(AID_KEY,JSON.stringify(aidValue));const loadedAid=createAidStore(backend,trialStages);
assert.equal(loadedAid.enabled(legacyId,'undo'),true);assert.equal(loadedAid.hasPoint(legacyId),true);
assert.equal(mem.get(AID_KEY),JSON.stringify(aidValue));
let blocked=true;const flaky={getItem(){if(blocked)throw Error('denied');return null;},setItem(k,v){if(blocked)throw Error('denied');mem.set(k,v);}};
const io=createGameStorage(flaky,'recover');assert.equal(io.read(),null);assert.equal(io.available,false);
assert.equal(io.write({a:1}),false);blocked=false;assert.equal(io.write({a:1}),true);assert.equal(io.available,true);
assert.equal(mem.get('recover'),'{"a":1}');
const sw=readFileSync(new URL('sw.js',import.meta.url),'utf8');assert.ok(sw.includes("'gamefactory-storage.mjs'"));
console.log('GameFactory save compatibility: pass');
