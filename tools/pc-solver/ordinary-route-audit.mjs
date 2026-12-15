// Independent official BFS. Game keys retain block identity through turns.
// Intersect the moved sets of all shortest prefixes, then all goal states.
import {createNaturalGame} from '../layered-test/natural-game.mjs';
const game=createNaturalGame();
export function auditRoute(stage,depth,cap=20000,{order=false}={}){
 const s=game.initial(stage),goals=[];
 const queue=[{s,d:0,must:0n,slides:0}],seen=new Map([[game.key(s),queue[0]]]);
 let essential=null,minSlides=Infinity,first=Infinity,active=0n;
 for(let i=0;i<queue.length;i++){
  const v=queue[i],state=v.s;v.s=null;
  if(state.clear){
   first=Math.min(first,v.d);
   if(v.d===first){
    if(order)goals.push(v);
    essential=essential===null?v.must:essential&v.must;
    minSlides=Math.min(minSlides,v.slides);
   }
   continue;
  }
  if(v.d>=Math.min(first,depth))continue;
  for(const a of game.actions(state)){
   const t=game.apply(state,a).state;
   if(t.failed)continue;
   const bit=a.kind==='move'?1n<<BigInt(a.i):0n;
   active|=bit;
   const k=game.key(t),prev=seen.get(k);
   const must=v.must|bit,slides=v.slides+Number(bit!==0n);
   if(!prev){
    if(seen.size>=cap)return {status:'incomplete',visited:seen.size};
    const next={s:t,d:v.d+1,must,slides};
    if(order)next.parents=[[v,bit]];
    seen.set(k,next);queue.push(next);
   }else if(prev.d===v.d+1){
    if(order)prev.parents.push([v,bit]);
    prev.must&=must;prev.slides=Math.min(prev.slides,slides);
   }
  }
 }
 if(essential===null)return {status:'no-goal-within-depth',visited:seen.size};
 const ids=bits=>stage.layers[0].blocks.map((_,i)=>i).filter(i=>bits&(1n<<BigInt(i)));
 // A must precede B iff A is in every shortest prefix reaching
 // every optimal B edge. Later B edges cannot invalidate this condition.
 const precedence=[];
 if(order){
  const prior=new Map(),optimal=new Set(goals);
  for(let i=queue.length-1;i>0;i--){
   const child=queue[i];if(!optimal.has(child))continue;
   for(const [parent,bit] of child.parents){
    optimal.add(parent);
    if(bit&essential)prior.set(bit,(prior.get(bit)??essential)&parent.must);
   }
  }
  for(const j of ids(essential))for(const i of ids(prior.get(1n<<BigInt(j))))precedence.push([i,j]);
 }
 return {status:'solved',...(order?{precedence}:{}),shortest:first,minSlides,essential:ids(essential),activeWithinHorizon:ids(active).length,total:stage.layers[0].blocks.length,visited:seen.size};
}
