import {makeEngine} from './engine.mjs';
import {createNaturalGame} from './natural-game.mjs';
import {createNaturalPhysics} from './natural-physics.mjs';

const physics=createNaturalPhysics();
const naturalGame=createNaturalGame(physics);
const samePosition=(a,b)=>a.z===b.z&&String(a.p)===String(b.p);
const windByState=new WeakMap();

export function createTrialEngine(){
 const legacy=makeEngine();

 function initialFormal(stage){
  if(!stage.natural)return legacy.initialFormal(stage);
  if(stage.layers.length>3||stage.n>12)throw Error('formal stage maximum 12x12, 3 layers');
  const {n,layers,ball,waters,stones,winds}=stage;
  return {...naturalGame.initial({n,layers,ball,waters,stones,winds}),natural:true,moves:0};
 }

 function tryAct(state,action){
  if(!state.natural)return legacy.tryAct(state,action);
  const result=naturalGame.apply(state,action,{withStart:true});
  if(!result)return {status:'illegal'};
  const stamp=s=>({...s,moves:state.moves+1});
  if(action.kind==='rotate'){
   const turn=((state.layers[action.z].woodTurn??0)+action.d+4)%4;
   for(const snapshot of [result.start,...result.events.map(event=>event.state),result.state]){
    snapshot.layers[action.z].woodTurn=turn;
   }
  }
  const frames=[{kind:action.kind,state:stamp(result.start),ballMove:null,waterMoves:[],stoneMoves:[]}];
  for(const event of result.events){
   const previous=frames.at(-1).state;
   const next=stamp(event.state);
   const ballMove=next.clear?{from:previous.ball,to:null}:
    samePosition(previous.ball,next.ball)?null:{from:previous.ball,to:next.ball};
   const changes=prefix=>(event.motions??[]).filter(m=>m.actor.startsWith(prefix)).map(m=>({
    id:Number(m.actor.slice(2)),from:m.from,to:m.to,
   }));
   frames.push({kind:event.kind,state:next,ballMove,waterMoves:changes('w:'),stoneMoves:changes('s:')});
  }
  return {status:'ok',state:stamp(result.state),frames,proofEvents:result.proofEvents};
 }

 return {
  ...legacy,initialFormal,tryAct,
  legal:(state,action)=>state.natural?naturalGame.legal(state,action):legacy.legal(state,action),
  act(state,action){const r=tryAct(state,action);return r.status==='ok'?r:null;},
 };
}

export function trialWindArrows(state,view){
 if(!state.natural||(!state.winds?.length&&!state.layers.some(layer=>layer.winds?.length)))return [];
 if(!windByState.has(state)){
  const layers=state.layers.map(()=>[]);
  for(const [key,hits] of physics.windField(state)){
   const [depth,cell]=key.split(':');
   const z=Number(depth),p=cell.split(',').map(Number),d=physics.windChoice(hits).d;
   if(d&&!physics.caveAt(state,{z,p}))layers[z].push({p,d});
  }
  windByState.set(state,layers);
 }
 return windByState.get(state)[view]??[];
}
