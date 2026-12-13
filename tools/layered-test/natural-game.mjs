import {createNaturalPhysics} from './natural-physics.mjs';
export function createNaturalGame(physics=createNaturalPhysics()){
 const {settle,rotateLayer,validateCaves,validateWinds,caveAt}=physics;
 const clone=s=>JSON.parse(JSON.stringify(s)),dirs=[[0,-1],[1,0],[0,1],[-1,0]];
 const eq=(a,b)=>a[0]===b[0]&&a[1]===b[1];
 const inside=(s,p)=>Array.isArray(p)&&p.length===2&&p.every(v=>Number.isInteger(v)&&v>=0&&v<s.n);
 const canon=v=>JSON.stringify(v,(_k,x)=>x&&typeof x==="object"&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
 // Keep actor IDs and ordered pieces: conservative identity; no symmetry pruning yet.
 function key(s){return canon([s.n,s.ball,s.waters??[],s.stones??[],s.heldBy??null,s.riseSupport??null,!!s.clear,!!s.failed,s.reached??0,s.winds??null,s.layers]);}
 function initial(input){
  const s=clone(input);
  if(!Number.isInteger(s.n)||s.n<2||s.n>12||!Array.isArray(s.layers)||s.layers.length<1||s.layers.length>5||s.ball?.z!==0||s.clear||s.failed||s.riseSupport!=null)throw Error("bad initial state");
  s.layers.forEach((l,z)=>{
   if(!Array.isArray(l.holes)||!l.holes.length||z===s.layers.length-1&&l.holes.length!==1||l.holes.some(p=>!inside(s,p))||new Set(l.holes.map(String)).size!==l.holes.length)throw Error("bad holes");
   const used=new Set();
   for(const b of l.blocks){
    if(typeof b.fixed!=="boolean"||!Array.isArray(b.cells)||!b.cells.length||b.ice&&(!b.fixed||b.cells.length!==1))throw Error("bad block");
    for(const p of b.cells){if(!inside(s,p)||used.has(String(p)))throw Error("bad block occupancy");used.add(String(p));}
    const seen=[b.cells[0]];
    for(let i=0;i<seen.length;i++)for(const p of b.cells)if(!seen.some(q=>eq(q,p))&&Math.abs(p[0]-seen[i][0])+Math.abs(p[1]-seen[i][1])===1)seen.push(p);
    if(seen.length!==b.cells.length)throw Error("disconnected block");
   }
  });
  validateCaves(s);validateWinds(s);
  const r=settle(s);
  if(r.events.length||r.state.clear||r.state.failed)throw Error("unstable start");
  return r.state;
 }
 function legal(s,a){
  if(s.clear||s.failed||!a||!Number.isInteger(a.z)||a.z<0||a.z>s.ball.z||a.z>=s.layers.length)return false;
  if(a.kind==="rotate")return a.d===1||a.d===-1;
  if(a.kind!=="move"||!Number.isInteger(a.i)||!Number.isInteger(a.d)||!dirs[a.d])return false;
  const l=s.layers[a.z],b=l.blocks[a.i];if(!b||b.fixed||b.ice)return false;
  const d=dirs[a.d],actors=[s.ball,...(s.waters??[]),...(s.stones??[])];
  return b.cells.every(p=>{const q=[p[0]+d[0],p[1]+d[1]];
   return inside(s,q)&&!l.blocks.some((other,i)=>i!==a.i&&other.cells.some(p=>eq(p,q)))&&!caveAt(s,{z:a.z,p:q})&&!actors.some(o=>o.z===a.z&&eq(o.p,q));
  });
 }
 function actions(s){
  const out=[];if(s.clear||s.failed)return out;
  for(let z=0;z<=s.ball.z;z++){
   for(const d of [-1,1])out.push({kind:"rotate",z,d});
   s.layers[z].blocks.forEach((b,i)=>{if(!b.fixed&&!b.ice)for(let d=0;d<4;d++){const a={kind:"move",z,i,d};if(legal(s,a))out.push(a);}});
  }return out;
 }
 function apply(s,a){
  if(!legal(s,a))return null;
  let t;
  if(a.kind==="rotate")t=rotateLayer(s,a.z,a.d);
  else{t=clone(s);const d=dirs[a.d];t.layers[a.z].blocks[a.i].cells=t.layers[a.z].blocks[a.i].cells.map(p=>[p[0]+d[0],p[1]+d[1]]);}
  return settle(t);
 }
 function solve(root,cap=50000){
  if(!Number.isInteger(cap)||cap<0)throw Error("bad cap");
  if(!cap)return {status:"limit",path:[],visited:0,expanded:0};
  const nodes=[{s:root,parent:0,a:null}],seen=new Set([key(root)]);
  for(let i=0;i<nodes.length;i++){
   const {s}=nodes[i];
   if(s.clear){let path=[],j=i;while(nodes[j].a){path.push(nodes[j].a);j=nodes[j].parent;}return {status:"solved",path:path.reverse(),visited:seen.size,expanded:i};}
   let limited=false;
   for(const a of actions(s)){
    const r=apply(s,a);if(!r||r.state.failed)continue;
    const k=key(r.state);if(seen.has(k))continue;
    if(seen.size>=cap){limited=true;continue;}
    seen.add(k);nodes.push({s:r.state,parent:i,a});
   }
   if(limited)return {status:"limit",path:[],visited:seen.size,expanded:i+1};
  }
  return {status:"unsolvable",path:[],visited:seen.size,expanded:nodes.length};
 }
 return {initial,legal,actions,apply,solve,key};
}
