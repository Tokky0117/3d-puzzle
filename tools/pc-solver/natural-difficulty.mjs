import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {makeEngine} from '../layered-test/engine.mjs';
import {createNaturalGame} from '../layered-test/natural-game.mjs';
import {createNaturalPhysics} from '../layered-test/natural-physics.mjs';
import {choiceMetrics,weightedScore,scaledLevel} from './vendor/gamefactory/quality.mjs';

const read=url=>JSON.parse(readFileSync(new URL(url,import.meta.url),'utf8'));
const physics=createNaturalPhysics();
const game=createNaturalGame(physics);
const legacy=makeEngine();
const samePosition=(a,b)=>a.z===b.z&&String(a.p)===String(b.p);
const referenceId='reference-600';
const weights=Object.freeze({
 shortest:1,preparationMoves:0.5,meanLog2Choices:2,layerFalls:3,layerRises:5,
});

function isDry(state){
 return !state.waters?.length&&!state.stones?.length&&!state.winds?.length&&
  state.layers.every(layer=>!layer.caves?.length&&!layer.winds?.length&&layer.blocks.every(block=>!block.ice));
}

function choiceKey(state){
 // Cell order inside a piece, and the ordering of floor holes, have no effect on a move.
 const layers=state.layers.map(layer=>({
  ...layer,
  holes:layer.holes.toSorted(),
  blocks:layer.blocks.map(block=>({...block,cells:block.cells.toSorted()})),
 }));
 return game.key({...state,layers});
}

function countChoices(state,previous,dry){
 const current=choiceKey(state);
 const choices=new Set();
 for(const action of game.actions(state)){
  if(dry&&action.z!==state.ball.z)continue;
  const next=game.apply(state,action).state;
  if(next.failed)continue;
  const key=choiceKey(next);
  if(key!==current&&key!==previous)choices.add(key);
 }
 return choices.size;
}

export function profile(stage,path){
 let state=game.initial(stage);
 const dry=isDry(state);
 const choices=[];
 let previous=null,preparationMoves=0,layerFalls=0,layerRises=0;
 for(const action of path){
  choices.push(countChoices(state,previous,dry));
  const next=game.apply(state,action);
  if(!next||next.state.failed)throw Error('invalid difficulty witness');
  let position=action.kind==='rotate'?physics.rotateLayer(state,action.z,action.d).ball:state.ball;
  let moved=false;
  for(const event of next.events){
   const ball=event.state.ball;
   if(event.kind==='goal'||!samePosition(position,ball))moved=true;
   layerFalls+=Math.max(0,ball.z-position.z);
   layerRises+=Math.max(0,position.z-ball.z);
   position=ball;
  }
  if(!moved)preparationMoves++;
  previous=choiceKey(state);
  state=next.state;
 }
 if(!state.clear)throw Error('difficulty witness did not clear');
 const metrics={shortest:path.length,preparationMoves,layerFalls,layerRises,...choiceMetrics(choices)};
 return {...metrics,score:weightedScore(Object.entries(weights).map(([key,weight])=>[metrics[key],weight]))};
}

function compareDryStep(a,b){
 if(!a||!b||a.state.failed||a.state.clear!==b.state.clear||
    !samePosition(a.state.ball,b.state.ball)||JSON.stringify(a.state.layers)!==JSON.stringify(b.state.layers)){
  throw Error('dry physics differs between engines');
 }
}

export function loadDryReference(id){
 const certificate=read('./'+id+'.json');
 const {stage:source,witness,layers:reports,shortest}=certificate;
 const {n,start,layers}=source;
 const stage={n,ball:{z:0,p:start},layers};
 if(certificate.proof!=='dry-unique-entry-v1'||source.waterEnabled!==false||source.initialWaters!==undefined||
    source.winds!==undefined||source.stones!==undefined||source.waters!==undefined||
    !isDry(stage)||n!==10||layers.length!==3||reports.length!==layers.length||shortest!==witness.length){
  throw Error('invalid dry reference');
 }

 let state=game.initial(stage),old=legacy.initial(source),offset=0;
 const movesByLayer=[];
 for(const [z,report] of reports.entries()){
  if(layers[z].holes.length!==1||report.z!==z||!samePosition(state.ball,{z,p:report.entrance})||
     !Number.isSafeInteger(report.local_shortest)||report.local_shortest<1){
   throw Error('invalid reference entrance or length');
  }
  game.initial({n,ball:{z:0,p:report.entrance},layers:[layers[z]]});
  if(z>0){
   // At first entry no action can have changed the lower layer's original pieces.
   const available=new Set();
   let point=layers[z-1].holes[0];
   for(let turn=0;turn<4;turn++){
    if(!layers[z].blocks.some(block=>block.cells.some(cell=>String(cell)===String(point))))available.add(String(point));
    point=[n-1-point[1],point[0]];
   }
   if(available.size!==1||!available.has(String(report.entrance)))throw Error('reference entrance is not unique');
  }
  for(let step=0;step<report.local_shortest;step++){
   const action=witness[offset++];
   if(state.clear||state.ball.z!==z||action?.z!==z)throw Error('invalid dry reference witness');
   const legal=game.actions(state);
   if(JSON.stringify(legal)!==JSON.stringify(legacy.actions(old)))throw Error('dry legal actions differ');
   for(const alternative of legal)compareDryStep(game.apply(state,alternative),legacy.act(old,alternative));
   state=game.apply(state,action).state;
   old=legacy.act(old,action).state;
  }
  // Each stable entrance matches the previous layer's exit, so no depth
  // can be skipped and the independent local optima add to the global optimum.
  if(String(state.ball.p)!==String(report.exit)||(z+1<layers.length&&state.ball.z!==z+1))throw Error('wrong dry exit');
  movesByLayer.push(report.local_shortest);
 }
 if(!state.clear||offset!==shortest)throw Error('dry reference did not clear');
 return {stage,witness,movesByLayer};
}

export function buildNaturalDifficultyReport(){
 const references=['reference-400',referenceId].map(id=>{
  const {stage,witness,movesByLayer}=loadDryReference(id);
  return {id,n:stage.n,layers:stage.layers.length,movesByLayer,...profile(stage,witness)};
 });
 const referenceScore=references.find(row=>row.id===referenceId).score;
 const level=score=>scaledLevel(score,referenceScore);
 const batches=read('../layered-test/natural-generated-stages.json');
 const groups=batches.map(({id,stages})=>({
  id,
  puzzles:stages.map(({stage,path,shortest,search,proofs},index)=>{
   if(search.status!=='solved'||path.length!==shortest)throw Error('missing catalogue shortest proof');
   const metrics=profile(stage,path);
   return {
    puzzle:index+1,n:stage.n,layers:stage.layers.length,
    requiredEvents:proofs.map(proof=>proof.event),
    ...metrics,draftLevel:level(metrics.score),
   };
  }).sort((a,b)=>a.score-b.score||a.puzzle-b.puzzle),
 }));
 return {
  version:1,calibration:'draft',referenceId,referenceScore,weights,
  references:references.map(row=>({...row,draftLevel:level(row.score)})),
  groups,
 };
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 console.log(JSON.stringify(buildNaturalDifficultyReport(),null,2));
}
