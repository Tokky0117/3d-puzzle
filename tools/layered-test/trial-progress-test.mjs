import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {trialStages} from './trial-stages.mjs';
import {trialShortest,thresholds,rateClear,readProgress,recordClear,visibleGoals,createProgressStore,STORAGE_KEY} from './trial-progress.mjs';

assert.equal(Object.keys(trialShortest).length,trialStages.length);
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
