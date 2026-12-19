// Ordinary-only deletion screening. Keep the board in its original frame,
// rotate gravity instead. Track each piece by the position of its first cell.
import {createNaturalGame} from '../layered-test/natural-game.mjs';
import {ordinaryBinaryKey} from './ordinary-cache.mjs';
import {supportBound} from './ordinary-search-kernel.mjs';
const game=createNaturalGame();
export function screen(stage,depth,cap=5000,detail=false,{distinct=false,maskCap=cap,levelMetrics=false}={}){
 const discover=depth===null;
 if(discover)depth=Infinity;
 else if(!Number.isSafeInteger(depth)||depth<1)throw Error('invalid depth');
 if(!Number.isSafeInteger(cap)||cap<1)throw Error('invalid screen budget');
 if(distinct&&(discover||!Number.isSafeInteger(maskCap)||maskCap<1))throw Error('distinct audit needs a proven depth and a positive mask budget');
 if(levelMetrics&&!distinct)throw Error('level metrics require a distinct audit');
 const n=stage.n,l=stage.layers[0],cell=([x,y])=>y*n+x;
 if(l.blocks.some(p=>p.fixed||p.ice)||stage.layers.length!==1)throw Error('ordinary only');
 ordinaryBinaryKey(game.initial(stage));
 const hole=cell(l.holes[0]),ball=cell(stage.ball.p);
 if(l.blocks.some(p=>p.cells.some(c=>cell(c)===hole)))throw Error('covered exit');
 const step=Array.from({length:n*n},(_,p)=>[p>=n?p-n:-1,p%n<n-1?p+1:-1,p+n<n*n?p+n:-1,p%n?p-1:-1]);
 const parts=l.blocks.map(p=>p.cells.map(c=>cell(c)-cell(p.cells[0])));
 const ids=parts.map((_,i)=>1n<<BigInt(i));
 const occ=new Int16Array(n*n);
 const start=String.fromCharCode(2,ball,...l.blocks.map(p=>cell(p.cells[0])));
 const queue=[{key:start,d:0,may:0n,must:0n,slides:0}],seen=new Map([[start,queue[0]]]);
 const goals=[];
 if(distinct)queue[0].parents=[];
 if(levelMetrics)queue[0].costs=[0,0,0,0,0];
 const goalCosts=[Infinity,Infinity,Infinity,Infinity,Infinity];
 // Rotate absolute cells from the fixed frame into the kernel's +y gravity frame.
 const rotations=distinct?[0,1,2,3].map(dir=>Array.from({length:n*n},(_,p)=>{
  for(let i=dir;i!==2;i=(i+1)%4)p=p%n*n+n-1-Math.floor(p/n);
  return p;
 })):null;
 function bound(dir,b,anchors){
  const map=rotations[dir],pieces=parts.map((offsets,i)=>
   offsets.map(offset=>map[anchors.charCodeAt(i+2)+offset]).sort((a,b)=>a-b));
  pieces.sort((a,b)=>a[0]-b[0]);
  return supportBound(String.fromCharCode(n,map[hole],map[b],pieces.length,
   ...pieces.flatMap(piece=>[piece.length,...piece])));
 }
 const stops=detail?new Set([ball]):null;
 let possible=0n,active=0n,essential=null,minSlides=Infinity;
 for(let i=0;i<queue.length;i++){
  const node=queue[i],{key,d,must,slides,may}=node;
  if(d>=depth)break;
  const g=key.charCodeAt(0),b=key.charCodeAt(1);
  occ.fill(-1);
  for(let j=0;j<parts.length;j++){
   const anchor=key.charCodeAt(j+2);
   for(const offset of parts[j])occ[anchor+offset]=j;
  }
  function visit(dir,j,anchor,slideDir=-1){
   let p=b;
   while(p!==hole&&step[p][dir]>=0&&occ[step[p][dir]]<0)p=step[p][dir];
   if(detail)stops.add(p);
   const used=detail&&j>=0?may|ids[j]:may;
   const moves=slides+Number(j>=0),required=j<0?must:must|ids[j];
   function updateCosts(costs){
    for(let i=0;i<4;i++)costs[i]=Math.min(costs[i],node.costs[i]+Number(slideDir===i));
    costs[4]=Math.min(costs[4],node.costs[4]+Number(p!==b));
   }
   if(p===hole){
    if(depth===Infinity)depth=d+1;
    if(d+1<depth)return false;
    if(detail)possible|=used;
    essential=essential===null?required:essential&required;
    if(levelMetrics)updateCosts(goalCosts);
    minSlides=Math.min(minSlides,moves);
    if(distinct)goals.push([node,j<0?0n:ids[j]]);
    return true;
   }
   if(d+1===depth)return true;
   const next=String.fromCharCode(dir,p)+(j<0?key.slice(2):key.slice(2,j+2)+String.fromCharCode(anchor)+key.slice(j+3));
   const old=seen.get(next);
   if(!old){
    if(distinct&&d+1+bound(dir,p,next)>depth)return true;
    const child={key:next,d:d+1,may:used,must:required,slides:moves};
    if(levelMetrics){child.costs=[Infinity,Infinity,Infinity,Infinity,Infinity];updateCosts(child.costs);}
    if(distinct)child.parents=[[node,j<0?0n:ids[j]]];
    seen.set(next,child);queue.push(child);
   }else if(old.d===d+1){
    if(levelMetrics)updateCosts(old.costs);
    if(detail)old.may|=used;
    if(distinct)old.parents.push([node,j<0?0n:ids[j]]);
    old.must&=required;old.slides=Math.min(old.slides,moves);
   }
   return true;
  }
  if(!visit((g+1)%4,-1)||!visit((g+3)%4,-1))return {status:'shorter'};
  for(let j=0;j<parts.length;j++){
   const a=key.charCodeAt(j+2),part=parts[j];
   directions:for(let dir=0;dir<4;dir++){
    for(const offset of part){
     const t=step[a+offset][dir];
     if(t<0||t===b||occ[t]>=0&&occ[t]!==j)continue directions;
    }
    const next=step[a][dir];
    for(const o of part)occ[a+o]=-1;
    for(const o of part)occ[next+o]=j;
    active|=ids[j];
    if(!visit(g,j,next,dir))return {status:'shorter'};
    for(const o of part)occ[next+o]=-1;
    for(const o of part)occ[a+o]=j;
   }
  }
  if(seen.size>cap)return distinct?{status:'incomplete',reason:'state-limit',visited:seen.size}:{status:'incomplete'};
 }
 if(essential===null)return {status:discover?'unsolvable':'no-goal-within-depth'};
 const list=mask=>ids.flatMap((bit,i)=>mask&bit?[i]:[]);
 if(distinct){
  const minDistinct=minimumDistinct(queue,goals,maskCap),visited=seen.size;
  if(minDistinct===null)return {status:'incomplete',reason:'mask-limit',visited};
  return {status:'solved',minDistinct,visited,...(levelMetrics?{minDirectionalMoves:Math.min(...goalCosts.slice(0,4)),minBallMovingMoves:goalCosts[4]}:{})};
 }
 return {status:'solved',...(discover?{shortest:depth}:{}),essential:list(essential),minSlides,active:list(active),...(detail?{stops:stops.size,possible:list(possible)}:{})};
}

// Walk backwards through the shortest-path DAG. For two suffixes from the
// same state, a subset of moved IDs is at least as good for every prefix.
function minimumDistinct(queue,goals,cap){
 let retained=0;
 function add(node,mask){
  const masks=node.masks??=new Set();
  for(const old of masks)if((mask&old)===old)return true;
  for(const old of masks)if((mask&old)===mask){masks.delete(old);retained--;}
  masks.add(mask);
  return ++retained<=cap;
 }
 for(const [node,mask] of goals)if(!add(node,mask))return null;
 for(let i=queue.length-1;i>0;i--){
  const node=queue[i];
  if(!node.masks)continue;
  retained-=node.masks.size;
  for(const [parent,bit] of node.parents){
   for(const mask of node.masks)if(!add(parent,mask|bit))return null;
  }
  delete node.masks;
 }
 let minimum=Infinity;
 for(let mask of queue[0].masks){
  let count=0;
  while(mask){mask&=mask-1n;count++;}
  minimum=Math.min(minimum,count);
 }
 return minimum;
}

// Preserve original piece IDs across successive deletions. Test the
// complete resulting board each time: safe deletions need not compose.
export function prune(stage,depth,{cap=5000,extra=8}={}){
 if(!Number.isSafeInteger(depth)||depth<1||!Number.isSafeInteger(cap)||cap<1||!Number.isSafeInteger(extra)||extra<0)throw Error('invalid pruning budget');
 const base=screen(stage,depth,cap);
 if(base.status!=='solved')return {status:base.status};
 const blocks=stage.layers[0].blocks,all=blocks.map((_,i)=>i),attempts=[];
 function test(removed){
  const ids=all.filter(i=>!removed.includes(i));
  const candidate={...stage,layers:[{...stage.layers[0],blocks:ids.map(i=>blocks[i])}]};
  const record={removed};attempts.push(record);
  let result;
  try{result=screen(candidate,depth,cap);}
  catch(e){if(e.message!=='unstable start')throw e;record.status='unstable';return null;}
  record.status=result.status;
  if(result.status!=='solved')return null;
  const essential=result.essential.map(i=>ids[i]);
  const active=result.active.length;
  Object.assign(record,{essential,active,minSlides:result.minSlides});
  if(result.minSlides<base.minSlides||!base.essential.every(i=>essential.includes(i))||active<base.active.length)return null;
  return {stage:candidate,removed,essential,active,minSlides:result.minSlides,ids};
 }
 const options=all.map(i=>test([i])).filter(Boolean);
 options.sort((a,b)=>b.essential.length-a.essential.length||b.active-a.active||b.minSlides-a.minSlides);
 if(!options.length)return {status:'no-selection',attempts};
 let best=options[0];
 for(const option of options.slice(1,1+extra)){
  const id=option.removed[0];
  if(best.essential.includes(id))continue;
  const next=test([...best.removed,id]);
  if(next&&next.active>=best.active&&best.essential.every(i=>next.essential.includes(i))&&next.minSlides>=best.minSlides)best=next;
 }
 return {status:'selected',...best,attempts};
}
