// Reverse construction from a proven ordinary seed. A reverse step is
// accepted only when the actual forward kernel reaches the current state.
// Generated witnesses are upper bounds, never labelled shortest.
import {parseKey,successors,officialWitness} from './ordinary-search-kernel.mjs';
const cmp=(a,b)=>a-b;
function encode(n,h,b,blocks){const p=blocks.map(q=>q.slice().sort(cmp)).sort((a,b)=>a[0]-b[0]);return String.fromCharCode(n,h,b,p.length,...p.flatMap(q=>[q.length,...q]));}
function random(seed){let x=seed>>>0||1;return ()=>{x^=x<<13;x^=x>>>17;x^=x<<5;return (x>>>0)/4294967296;};}
export function reverseConstruct(root,witness,{seed=34123,steps=12,attempts=48}={}){
 if(!Number.isSafeInteger(steps)||steps<1||steps>1000||!Number.isSafeInteger(attempts)||attempts<1)throw Error('bad reverse budget');
 officialWitness(root,witness);const r=random(seed),pick=a=>a[Math.floor(r()*a.length)],seen=new Set([root]);
 let current=root,path=witness.slice(),slides=0,rotations=0;
 for(let depth=0;depth<steps;depth++){
  const {n,h,blocks}=parseKey(current);let found=null;
  for(let tries=0;tries<attempts&&!found;tries++){
   let pieces=blocks.map(p=>p.slice()),hole=h,action;
   if(r()<.18){
    const forward=r()<.5?0:1;
    const inv=c=>forward===0?(c%n)*n+n-1-Math.floor(c/n):(n-1-c%n)*n+Math.floor(c/n);
    pieces=pieces.map(p=>p.map(inv));hole=inv(h);action=forward;
   }else{
    const i=Math.floor(r()*pieces.length),d=Math.floor(r()*4);
    const dirs=[[0,-1],[1,0],[0,1],[-1,0]],[dx,dy]=dirs[d];
    const q=pieces[i].map(c=>[c%n-dx,Math.floor(c/n)-dy]);
    if(q.some(([x,y])=>x<0||y<0||x>=n||y>=n))continue;
    pieces[i]=q.map(([x,y])=>y*n+x).sort(cmp);action=2+4*pieces[i][0]+d;
   }
   const occupied=new Set(pieces.flat());
   if(occupied.size!==pieces.flat().length||occupied.has(hole))continue;
   const starts=[];for(let b=0;b<n*n;b++)if(b!==hole&&!occupied.has(b)&&(b>=n*(n-1)||occupied.has(b+n)))starts.push(b);
   if(!starts.length)continue;
   // Prefer predecessors that move a piece, and try every stable ball start
   // in a seeded random cyclic order before changing the geometry again.
   const start=Math.floor(r()*starts.length);
   for(let j=0;j<starts.length;j++){
    const k=encode(n,hole,starts[(start+j)%starts.length],pieces);
    if(seen.has(k))continue;
    if(successors(k).some(t=>t.action===action&&!t.clear&&t.k===current)){found={k,action};break;}
   }
  }
  if(!found)break;
  current=found.k;seen.add(current);path.unshift(found.action);
  if(found.action<2)rotations++;else slides++;
 }
 officialWitness(current,path);
 return {root:current,witness:path,addedSteps:slides+rotations,slides,rotations};
}
