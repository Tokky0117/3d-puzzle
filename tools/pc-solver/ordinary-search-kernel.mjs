// Ordinary one-layer search kernel. No changes to official physics or v2 signature.
// Canonical states use the same binary key as ordinary-cache. All action codes
// identify pieces by their smallest cell, not their incidental array index.
import {createNaturalGame} from '../layered-test/natural-game.mjs';
import {ordinaryBinaryKey,encodeOrdinaryAsset} from './ordinary-cache.mjs';
const game=createNaturalGame();
const sort=(a,b)=>a-b, key=(n,h,b,blocks)=>String.fromCharCode(n,h,b,blocks.length,...blocks.flatMap(p=>[p.length,...p]));
export function parseKey(k){
 const n=k.charCodeAt(0),h=k.charCodeAt(1),b=k.charCodeAt(2),blocks=[];let i=4;
 for(let j=0;j<k.charCodeAt(3);j++){const size=k.charCodeAt(i++),p=[];for(let t=0;t<size;t++)p.push(k.charCodeAt(i++));blocks.push(p);}
 if(i!==k.length||n<2||n>12)throw Error('bad key');return {n,h,b,blocks};
}
const tables=new Map();
function geometry(n){
 if(tables.has(n))return tables.get(n);
 const step=Array.from({length:n*n},(_,p)=>{const x=p%n,y=Math.floor(p/n);return [y?p-n:-1,x<n-1?p+1:-1,y<n-1?p+n:-1,x?p-1:-1];});
 const rot=[Array.from({length:n*n},(_,p)=>(n-1-p%n)*n+Math.floor(p/n)),Array.from({length:n*n},(_,p)=>(p%n)*n+n-1-Math.floor(p/n))];
 const v={step,rot};tables.set(n,v);return v;
}
export function successors(k){
 const {n,h,b,blocks}=parseKey(k),{step,rot}=geometry(n);
 const occ=new Int16Array(n*n);occ.fill(-1);blocks.forEach((p,i)=>p.forEach(c=>occ[c]=i));
 function settle(h,b,blocks,occupancy){
  while(b!==h&&step[b][2]>=0&&occupancy[step[b][2]]===-1)b=step[b][2];
  return {clear:b===h,k:key(n,h,b,blocks)};
 }
 const out=[];
 for(let a=0;a<2;a++){
  const map=rot[a],pieces=blocks.map(p=>p.map(c=>map[c]).sort(sort)).sort((p,q)=>p[0]-q[0]);
  const o=new Int16Array(n*n);o.fill(-1);pieces.forEach((p,i)=>p.forEach(c=>o[c]=i));
  out.push({action:a,...settle(map[h],map[b],pieces,o)});
 }
 // A slide changes only one piece. Reinsert its byte range by first
 // cell instead of copying, sorting and flattening all other pieces.
 const starts=[4];
 for(const p of blocks)starts.push(starts.at(-1)+1+p.length);
 for(let i=0;i<blocks.length;i++)for(let d=0;d<4;d++){
  const p=blocks[i],q=p.map(c=>step[c][d]);
  if(q.some(c=>c<0||c===b||occ[c]!==-1&&occ[c]!==i))continue;
  const o=occ.slice();p.forEach(c=>o[c]=-1);q.forEach(c=>o[c]=i);
  let ball=b;
  while(ball!==h&&step[ball][2]>=0&&o[step[ball][2]]===-1)ball=step[ball][2];
  let j=i;
  while(j>0&&blocks[j-1][0]>q[0])j--;
  while(j+1<blocks.length&&blocks[j+1][0]<q[0])j++;
  const moved=String.fromCharCode(q.length,...q);
  const head=String.fromCharCode(n,h,ball,blocks.length);
  const body=j<i
   ?k.slice(4,starts[j])+moved+k.slice(starts[j],starts[i])+k.slice(starts[i+1])
   :k.slice(4,starts[i])+k.slice(starts[i+1],starts[j+1])+moved+k.slice(starts[j+1]);
  out.push({action:2+4*p[0]+d,clear:ball===h,k:head+body});
 }
 return out;
}
// Relaxation: ignore all blocks and allow the ball to stop at any cell
// along its downward ray after each move or rotation, including no motion.
// Every real edge projects to one abstract edge. Reverse BFS gives a
// consistent admissible lower bound, not a heuristic guess.
const distances=[];
export function lowerBound(k){
 const n=k.charCodeAt(0),h=k.charCodeAt(1),b=k.charCodeAt(2),{rot}=geometry(n),area=n*n;
 const index=n*144+h,hit=distances[index];
 if(hit)return hit[b];
 let orbit=[h];for(let i=0;i<3;i++)if(!orbit.includes(rot[1][orbit.at(-1)]))orbit.push(rot[1][orbit.at(-1)]);
 let dist;
 {
  const predecessors=Array.from({length:orbit.length*area},()=>[]);
  const ix=(h,b)=>orbit.indexOf(h)*area+b;
  for(const hole of orbit)for(let ball=0;ball<area;ball++){
   const u=ix(hole,ball);
   for(const map of [null,...rot]){
    const hh=map?map[hole]:hole,bb=map?map[ball]:ball;
    for(let t=bb;t<area;t+=n)predecessors[ix(hh,t)].push(u);
   }
  }
  dist=new Int16Array(predecessors.length);dist.fill(-1);const q=[];
  for(const hole of orbit){const i=ix(hole,hole);dist[i]=0;q.push(i);}
  for(let i=0;i<q.length;i++)for(const p of predecessors[q[i]])if(dist[p]<0){dist[p]=dist[q[i]]+1;q.push(p);}
  for(let i=0;i<dist.length;i++)if(dist[i]<0)dist[i]=0;
  for(let i=0;i<orbit.length;i++)distances[n*144+orbit[i]]=dist.subarray(i*area,(i+1)*area);
 }
 return distances[index][b];
}
export function stageFromKey(k){
 const {n,h,b,blocks}=parseKey(k),p=c=>[c%n,Math.floor(c/n)];
 return {n,layers:[{holes:[p(h)],blocks:blocks.map(c=>({fixed:false,cells:c.map(p)})),caves:[]}],ball:{z:0,p:p(b)},waters:[],stones:[],winds:[]};
}
export function actionCode(s,a){
 return a.kind==='rotate'?(a.d===1?1:0):2+4*Math.min(...s.layers[0].blocks[a.i].cells.map(([x,y])=>y*s.n+x))+a.d;
}
export function officialWitness(rootKey,codes){
 const stage=stageFromKey(rootKey);let s=game.initial(stage);const path=[];
 if(ordinaryBinaryKey(s)!==rootKey)throw Error('unstable root');
 for(const c of codes){
  const a=c<2?{kind:'rotate',z:0,d:c?1:-1}:{kind:'move',z:0,i:s.layers[0].blocks.findIndex(p=>Math.min(...p.cells.map(([x,y])=>y*s.n+x))===Math.floor((c-2)/4)),d:(c-2)%4};
  const r=game.apply(s,a);if(!r||r.state.failed)throw Error('kernel witness illegal');s=r.state;path.push(a);
 }
 if(!s.clear)throw Error('kernel witness not clear');
 const encoded=encodeOrdinaryAsset(stage,path);if(encoded.key!==rootKey)throw Error('witness root mismatch');
 return {stage,path,bytes:encoded.bytes,shortest:path.length};
}

// One-step relaxation. Rotations settle exactly. Only the supporting
// piece can release a stable ball in a slide. All other slides project
// to a wait. Include wait even if no such slide exists.
// h <= H = 1 + min h(projected successor) <= 1 + h(real successor)
// so H remains consistent and dominates the original PDB.
export function supportBound(k){
 const n=k.charCodeAt(0),h=k.charCodeAt(1),b=k.charCodeAt(2);
 if(h===b)return 0;
 const {step,rot}=geometry(n),area=n*n;
 // Index pieces by their length byte in the key. Avoid rebuilding all
 // piece arrays when only the piece below the ball can change its fall.
 const occ=new Uint16Array(area);
 for(let i=4;i<k.length;){
  const id=i,end=i+1+k.charCodeAt(i);
  for(i++;i<end;i++)occ[k.charCodeAt(i)]=id;
 }
 let best=lowerBound(k);
 for(let i=0;i<2;i++){
  let c=b;
  const d=i===0?3:1;
  while(c!==h&&step[c][d]>=0&&!occ[step[c][d]])c=step[c][d];
  best=Math.min(best,distances[n*144+rot[i][h]][rot[i][c]]);
 }
 const id=occ[b+n];
 if(id&&best>0)directions:for(let d=0;d<4;d++){
  for(let j=id+1;j<=id+k.charCodeAt(id);j++){
   const c=step[k.charCodeAt(j)][d];
   if(c<0||c===b||occ[c]&&occ[c]!==id)continue directions;
  }
  let c=b;
  while(c!==h&&c+n<area){
   const next=c+n;
   if(occ[next]&&occ[next]!==id||occ[step[next][d^2]]===id)break;
   c=next;
  }
  best=Math.min(best,distances[n*144+h][c]);
 }
 return best+1;
}
