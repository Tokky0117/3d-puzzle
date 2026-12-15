import {successors,officialWitness} from './ordinary-search-kernel.mjs';
const n=12,area=n*n;
const neighbors=Array.from({length:area},(_,i)=>[i-n,i+n,i%n?i-1:-1,i%n<n-1?i+1:-1].filter(x=>x>=0&&x<area));
function random(seed,index){
 let x=(seed^Math.imul(index+1,0x9e3779b9))>>>0||1;
 return a=>{x^=x<<13;x^=x>>>17;x^=x<<5;return a[Math.floor((x>>>0)*a.length/4294967296)];};
}
function layout(pick){
 const free=new Set([pick(neighbors.map((_,i)=>i))]);
 const vacancies=pick([5,6,7,8]);
 while(free.size<vacancies){
  let p=pick([...free]);
  for(let i=pick([2,3,4,5,6]);i>0;i--)p=pick(neighbors[p]);
  free.add(p);
 }
 const remaining=new Set(neighbors.map((_,i)=>i).filter(i=>!free.has(i))),blocks=[];
 while(remaining.size){
  const piece=[pick([...remaining])];remaining.delete(piece[0]);
  while(piece.length<4){
   const options=piece.flatMap(p=>neighbors[p]).filter(p=>remaining.has(p));
   if(!options.length)break;
   const p=pick(options);piece.push(p);remaining.delete(p);
  }
  blocks.push(piece.sort((a,b)=>a-b));
 }
 blocks.sort((a,b)=>a[0]-b[0]);
 const b=pick([...free].filter(p=>!free.has(p+n)));
 return {free,b,blocks};
}
function world(p,turns){
 for(let i=0;i<turns;i++)p=(n-1-p%n)*n+Math.floor(p/n);
 return p;
}
// Use a temporary marker on an occupied cell only during construction.
// Discard transitions hitting it. Choose an initially empty goal after
// observing a route, then replay with the real goal in official physics.
export function buildRoute(seed,index,probe=640){
 const {free,b,blocks}=layout(random(seed,index));
 const start=String.fromCharCode(n,blocks[0][0],b,blocks.length,...blocks.flatMap(p=>[p.length,...p]));
 const queue=[{k:start,turns:0,path:[]}],seen=new Set([start]),targets=new Map();
 for(let i=0;i<queue.length&&i<probe;i++){
  const {k,turns,path}=queue[i];
  for(const t of successors(k)){
   if(t.clear||seen.has(t.k))continue;
   seen.add(t.k);
   const direction=(turns+(t.action===1?1:t.action===0?3:0))%4;
   const next={k:t.k,turns:direction,path:[...path,t.action]};
   queue.push(next);
   const h=world(t.k.charCodeAt(2),direction);
   if(h!==b&&free.has(h)&&!targets.has(h))targets.set(h,next.path);
  }
 }
 const choices=[];
 for(const [h,path] of targets){
  const root=String.fromCharCode(n,h)+start.slice(2);
  let k=root;
  const witness=[];
  for(const a of path){
   const t=successors(k).find(x=>x.action===a);
   if(!t)throw Error('missing route edge');
   witness.push(a);k=t.k;if(t.clear)break;
  }
  const {path:actions}=officialWitness(root,witness);
  const pieces=new Set(actions.filter(a=>a.kind==='move').map(a=>a.i)).size;
  choices.push({root,witness,pieces});
 }
 choices.sort((a,b)=>(b.pieces+b.witness.length)-(a.pieces+a.witness.length));
 return choices[0]??null;
}

// Control: identical pieces and ball, uniformly random initially empty hole.
export function denseControl(seed,index){
 const pick=random(seed,index),{free,b,blocks}=layout(pick);
 const h=pick([...free].filter(c=>c!==b));
 return String.fromCharCode(n,h,b,blocks.length,...blocks.flatMap(p=>[p.length,...p]));
}
export function addRoute(search,seed,index,probe=640){
 const a=buildRoute(seed,index,probe);
 if(!a)return false;
 return search.enqueue(a.root,{strategy:'route',seed,index,probe,witnessPieces:a.pieces},a.witness);
}
