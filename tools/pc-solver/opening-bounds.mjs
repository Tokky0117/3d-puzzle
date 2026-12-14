// Necessary opening conditions from a relaxation in each layer's own coordinates.
// Ignore actors, caves, fixed blocks, ice, gravity and all inter-layer constraints.
// Normal movable blocks only translate under explicit moves; layer rotations
// preserve local occupancy. Thus the relaxed minimum is a lower bound, not a
// solvability proof. No fixed shape templates.
const dirs=[[0,-1],[1,0],[0,1],[-1,0]],key=p=>p.join(',');
export function openingBounds(stage,z,{horizon=2,cap=1200}={}){
 if(!Number.isInteger(horizon)||horizon<0||!Number.isInteger(cap)||cap<1)throw Error('invalid opening budget');
 const n=stage.n,root=stage.layers[z].blocks.filter(b=>!b.fixed&&!b.ice).map(b=>b.cells.map(p=>p[1]*n+p[0]).sort((a,b)=>a-b));
 const stateKey=bs=>bs.map(b=>b.join(',')).join('|'),initial=new Set(root.flat()),first=Array(n*n).fill(null);
 const queue=[{bs:root,d:0}],seen=new Set([stateKey(root)]);let completeDepth=-1,expanded=0,limit=false;
 for(let d=0;d<=horizon;d++){
  const level=queue.filter(q=>q.d===d);
  // A complete level allows a certified bound even if the next level is cut off.
  for(const {bs} of level){const used=new Set(bs.flat());for(let i=0;i<n*n;i++)if(first[i]===null&&!used.has(i))first[i]=d;}
  completeDepth=d;
  if(d===horizon||!level.length)break;
  outer:for(const {bs} of level){
   expanded++;const occupied=new Map(bs.flatMap((b,i)=>b.map(p=>[p,i])));
   for(let i=0;i<bs.length;i++)for(const [dx,dy] of dirs){
    const dest=bs[i].map(p=>[p%n+dx,Math.floor(p/n)+dy]);
    if(dest.some(([x,y])=>x<0||x>=n||y<0||y>=n))continue;
    const cells=dest.map(([x,y])=>y*n+x).sort((a,b)=>a-b);
    if(cells.some(p=>occupied.has(p)&&occupied.get(p)!==i))continue;
    const next=bs.slice();next[i]=cells;const k=stateKey(next);if(seen.has(k))continue;
    if(seen.size>=cap){limit=true;break outer;}
    seen.add(k);queue.push({bs:next,d:d+1});
   }
  }
  if(limit)break;
 }
 return {z,horizon,visited:seen.size,expanded,completeDepth,status:limit?'limit':'complete',
  cells:first.map((d,i)=>({p:[i%n,Math.floor(i/n)],covered:initial.has(i),firstVacancy:d,lowerBound:d??completeDepth+1}))};
}
export function openingDomains(stage,{minimum=stage.layers.map(()=>2),cap=1200}={}){
 if(minimum.length!==stage.layers.length||minimum.some(x=>!Number.isInteger(x)||x<0))throw Error('invalid layer minima');
 const layers=minimum.map((m,z)=>openingBounds(stage,z,{horizon:Math.max(0,m-1),cap}));
 return {minimum,layers,visited:layers.reduce((n,l)=>n+l.visited,0),domains:layers.map((l,z)=>l.cells.filter(c=>c.lowerBound>=minimum[z]).map(c=>c.p))};
}
export function stageOpeningCertificate(stage,{horizon=3,cap=1200}={}){
 const layers=stage.layers.map((l,z)=>{
  const r=openingBounds(stage,z,{horizon,cap}),byCell=new Map(r.cells.map(c=>[key(c.p),c]));
  const holes=l.holes.map(p=>byCell.get(key(p)));
  return {z,holes,minimum:Math.min(...holes.map(h=>h.lowerBound)),visited:r.visited,completeDepth:r.completeDepth,status:r.status};
 });
 return {scope:'necessary normal-block translations before the treasure or its carrier can leave each layer through any hole; rotations do not vacate holes in local coordinates',layers};
}
