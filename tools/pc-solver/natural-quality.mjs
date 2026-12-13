// Descriptive game-specific quality signals, separate from difficulty.
// These describe the supplied replay, not all solutions or human enjoyment.
import {createNaturalGame,naturalProofEvents} from '../layered-test/natural-game.mjs';
const game=createNaturalGame();
const proofEvents=new Set(naturalProofEvents);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const ballPosition=s=>[s.ball.z,...s.ball.p];
const actorPositions=s=>[(s.waters??[]).map(o=>[o.id,o.z,...o.p]),(s.stones??[]).map(o=>[o.id,o.z,...o.p]),s.heldBy??null,s.riseSupport??null];
function operation(a){return [a.kind,a.z,a.i??null,a.d];}
export function qualityProfile(stage,path){
 let state=game.initial(stage);
 const counts=new Map(),pairs=new Map(),runs=[];
 const layers=new Set(),visited=new Set([game.key(state)]);
 let earlierLayerActions=0,earlierLayerTreasureEffects=0,treasureEffectActions=0,
     actorEffectActions=0,preparationRun=0,repeatedInputActions=0,revisitedStates=0,
     multiEventActions=0,previous=null,maxPreparationRun=0;
 for(const a of path){
  const before=state;
  const next=game.apply(before,a,{withStart:true});
  if(!next||next.state.failed)throw Error('invalid quality witness');
  if(before.clear)throw Error('witness continues after clear');
  const eventNames=new Set([...next.events.map(e=>e.kind),...next.proofEvents].filter(e=>proofEvents.has(e)));
  const tags=[...eventNames].sort();
  let treasureEffect=next.state.clear;
  let prior=ballPosition(next.start);
  for(const e of next.events){
   const now=ballPosition(e.state);
   if(!same(prior,now))treasureEffect=true;
   prior=now;
  }
  if(!same(prior,ballPosition(next.state)))treasureEffect=true;
  if(treasureEffect){
   treasureEffectActions++;
   if(preparationRun){runs.push(preparationRun);maxPreparationRun=Math.max(maxPreparationRun,preparationRun);}
   preparationRun=0;
  }else preparationRun++;
  if(!same(actorPositions(next.start),actorPositions(next.state)))actorEffectActions++;
  if(a.z<before.ball.z){
   earlierLayerActions++;
   if(treasureEffect)earlierLayerTreasureEffects++;
  }
  layers.add(a.z);
  for(const e of tags)counts.set(e,(counts.get(e)??0)+1);
  if(tags.length>1)multiEventActions++;
  for(let i=0;i<tags.length;i++)for(let j=i+1;j<tags.length;j++){
   const pair=tags[i]+'+'+tags[j];pairs.set(pair,(pairs.get(pair)??0)+1);
  }
  const op=operation(a);
  if(previous&&same(op,previous))repeatedInputActions++;
  previous=op;
  state=next.state;
  const key=game.key(state);
  if(visited.has(key))revisitedStates++;
  visited.add(key);
 }
 if(!state.clear)throw Error('quality witness did not clear');
 return {
  version:1,scope:'supplied-clearing-path',humanQuality:'not-evaluated',
  moves:path.length,treasureEffectActions,actorEffectActions,
  preparationRuns:runs,maxPreparationRun,
  earlierLayerActions,earlierLayerTreasureEffects,operatedLayers:[...layers].sort((a,b)=>a-b),
  repeatedInputActions,revisitedStates,multiEventActions,
  mechanismActions:Object.fromEntries([...counts].sort()),
  mechanismCooccurrence:Object.fromEntries([...pairs].sort()),
  // Co-occurrence and preparation are signals, not causal necessity or fun.
  rankingStatus:'uncalibrated'
 };
}
