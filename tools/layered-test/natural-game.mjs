import {createNaturalPhysics} from './natural-physics.mjs';
export const naturalProofEvents=Object.freeze(["ice-break","freeze","rise","wind","cave-exit","stone-break"]);
export function createNaturalGame(physics=createNaturalPhysics()){
 const {settle,settleForSearch,rotateLayer,validateCaves,validateWinds,caveAt}=physics;
 const clone=s=>JSON.parse(JSON.stringify(s)),dirs=[[0,-1],[1,0],[0,1],[-1,0]];
 const eq=(a,b)=>a[0]===b[0]&&a[1]===b[1];
 const inside=(s,p)=>Array.isArray(p)&&p.length===2&&p.every(v=>Number.isInteger(v)&&v>=0&&v<s.n);
 const legacyCanon=v=>JSON.stringify(v,(_k,x)=>x&&typeof x==="object"&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
 // Natural game states are JSON data. Order the object fields once, then use
 // native JSON serialization without a replacer on every scalar/array entry.
 // Retain every field (including metadata), actor ID, and piece order.
 function orderedJson(x){
  if(!x||typeof x!=="object")return x;
  if(Array.isArray(x))return x.map(orderedJson);
  const out=Object.create(null);
  for(const k of Object.keys(x).sort())out[k]=orderedJson(x[k]);
  return out;
 }
 const canon=v=>JSON.stringify(orderedJson(v));
 const keyFields=s=>[s.n,s.ball,s.waters??[],s.stones??[],s.heldBy??null,s.riseSupport??null,!!s.clear,!!s.failed,s.reached??0,s.winds??null,s.layers];
 // Keep the public key representation identical, including field order.
 function key(s){return canon(keyFields(s));}
 function legacyKey(s){return legacyCanon(keyFields(s));}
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
 function moveBoard(s,a){
  if(a.kind==="rotate")return rotateLayer(s,a.z,a.d);
  const t=clone(s),d=dirs[a.d],block=t.layers[a.z].blocks[a.i];
  block.cells=block.cells.map(p=>[p[0]+d[0],p[1]+d[1]]);
  return t;
 }
 function apply(s,a,{withStart=false}={}){
  if(!legal(s,a))return null;
  const start=moveBoard(s,a);
  const result=settle(start);
  return withStart?{start,...result}:result;
 }
 function searchSuccessor(board,avoidEvent){
  if(settleForSearch)return settleForSearch(board,avoidEvent);
  const result=settle(board);
  if(!result||result.events.some(event=>event.kind===avoidEvent)||result.proofEvents?.includes(avoidEvent))return null;
  return result.state;
 }
 function solve(root,cap=50000,{avoidEvent,maxMoves,keyMode='ordered'}={}){
  if(!['ordered','legacy'].includes(keyMode))throw Error('bad key mode');
  const searchKey=keyMode==='legacy'?legacyKey:key;
  if(!Number.isInteger(cap)||cap<0)throw Error("bad cap");
  if(avoidEvent!==undefined&&!naturalProofEvents.includes(avoidEvent))throw Error("bad avoided event");
  if(maxMoves!==undefined&&(!Number.isSafeInteger(maxMoves)||maxMoves<0))throw Error("bad move limit");
  if(!cap)return {status:"limit",path:[],visited:0,expanded:0};
  const nodes=[{s:root,parent:0,a:null,depth:0}],seen=new Set([searchKey(root)]);
  for(let i=0;i<nodes.length;i++){
   const {s,depth}=nodes[i];
   nodes[i].s=null;
   if(s.clear){let path=[],j=i;while(nodes[j].a){path.push(nodes[j].a);j=nodes[j].parent;}return {status:"solved",path:path.reverse(),visited:seen.size,expanded:i};}
   if(depth===maxMoves)continue;
   let limited=false;
   for(const a of actions(s)){
    const next=searchSuccessor(moveBoard(s,a),avoidEvent);
    if(!next||next.failed)continue;
    const k=searchKey(next);if(seen.has(k))continue;
    if(seen.size>=cap){limited=true;continue;}
    seen.add(k);nodes.push({s:next,parent:i,a,depth:depth+1});
   }
   if(limited)return {status:"limit",path:[],visited:seen.size,expanded:i+1};
  }
  const status=maxMoves===undefined?"unsolvable":"no-solution-within-depth";
  return {status,path:[],visited:seen.size,expanded:nodes.length};
 }
 return {initial,legal,actions,apply,solve,key,legacyKey};
}
