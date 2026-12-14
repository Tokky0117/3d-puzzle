// Shared exact suffix cache for ordinary one-layer puzzles, fixed world gravity.
// Binary keys omit arbitrary block indices; policy moves identify a block by its
// smallest occupied cell in the current state. No special pieces or fixed blocks.
import {createNaturalGame} from '../layered-test/natural-game.mjs';
const game=createNaturalGame(),cell=(n,p)=>p[1]*n+p[0],minCell=(n,b)=>Math.min(...b.cells.map(p=>cell(n,p)));
const LIMIT=65534,BOUND=65535,MAGIC=[79,65,67,1];
function check(s){
 if(s.n<2||s.n>12||s.layers.length!==1||s.layers[0].holes.length!==1||s.layers[0].caves?.length||s.layers[0].blocks.some(b=>b.fixed||b.ice)||s.waters?.length||s.stones?.length||s.winds?.length||s.ball.z!==0||s.heldBy!=null||s.riseSupport!=null)throw Error('ordinary movable-only one layer required');
}
export function ordinaryBinaryKey(s){
 const n=s.n,l=s.layers[0],blocks=l.blocks.map(b=>b.cells.map(p=>cell(n,p)).sort((a,b)=>a-b)).sort((a,b)=>a[0]-b[0]);
 return String.fromCharCode(n,cell(n,l.holes[0]),cell(n,s.ball.p),blocks.length,...blocks.flatMap(b=>[b.length,...b]));
}
function encodeAction(s,a){return a.kind==='rotate'?(a.d===1?1:0):2+4*minCell(s.n,s.layers[0].blocks[a.i])+a.d;}
function decodeAction(s,c){
 if(c<2)return {kind:'rotate',z:0,d:c===1?1:-1};
 const i=s.layers[0].blocks.findIndex(b=>minCell(s.n,b)===Math.floor((c-2)/4));if(i<0)throw Error('cached block missing');
 return {kind:'move',z:0,i,d:(c-2)%4};
}
function advance(s,a){const r=game.apply(s,a);if(!r||r.state.failed)throw Error('invalid cache policy');return r.state;}
export class OrdinaryCache{
 constructor(){this.records=new Map();}
 lower(k,d){
  if(d<=0)return;
  const old=this.records.get(k);if(old&&old.action!==BOUND){if(old.d<d)throw Error('inconsistent lower bound');return;}
  if(!old||old.d<d)this.records.set(k,{d,action:BOUND});
 }
 exact(k,d,action){
  const old=this.records.get(k);if(old&&(old.d>d||old.action!==BOUND&&old.d!==d))throw Error('inconsistent exact distance');
  if(!old||old.action===BOUND)this.records.set(k,{d,action});
 }
 suffix(s){
  const path=[],start=this.records.get(ordinaryBinaryKey(s));if(!start||start.action===BOUND)throw Error('missing exact suffix');
  for(let d=start.d;d>0;d--){
   const r=this.records.get(ordinaryBinaryKey(s));if(!r||r.d!==d||r.action===BOUND||s.clear)throw Error('broken suffix');
   const a=decodeAction(s,r.action);path.push(a);s=advance(s,a);
  }
  if(!s.clear)throw Error('suffix not clear');return path;
 }
 binary(){
  const count=this.records.size;let size=8;for(const k of this.records.keys())size+=6+k.length;
  const a=new Uint8Array(size),v=new DataView(a.buffer);a.set(MAGIC);v.setUint32(4,count,true);let p=8;
  for(const [k,r] of this.records){v.setUint16(p,k.length,true);p+=2;for(let i=0;i<k.length;i++)a[p++]=k.charCodeAt(i);v.setUint16(p,r.d,true);v.setUint16(p+2,r.action,true);p+=4;}return a;
 }
 static fromBinary(a){
  if(a.length<8||MAGIC.some((x,i)=>x!==a[i]))throw Error('cache version mismatch');
  const v=new DataView(a.buffer,a.byteOffset,a.byteLength),c=new OrdinaryCache();let p=8;
  for(let i=0;i<v.getUint32(4,true);i++){
   if(p+2>a.length)throw Error('truncated cache');const n=v.getUint16(p,true);p+=2;if(n<4||p+n+4>a.length)throw Error('truncated cache');
   const k=String.fromCharCode(...a.subarray(p,p+n));p+=n;const d=v.getUint16(p,true),action=v.getUint16(p+2,true);p+=4;
   if(!d||d>LIMIT||action!==BOUND&&action>577||c.records.has(k))throw Error('invalid cache record');c.records.set(k,{d,action});
  }
  if(p!==a.length)throw Error('trailing cache data');return c;
 }
}
// Forward BFS, exact suffixes as terminal edges, admissible lower bounds.
// A hit is not a global proof: expand all remaining prefixes that can beat
// the best witness. On any cap hit, do not learn a new proof.
export function solveCachedOrdinary(root,cap=5000,{maxMoves=26,cache=null,learnBounds=true}={}){
 check(root);
 if(!Number.isSafeInteger(cap)||cap<1||!Number.isInteger(maxMoves)||maxMoves<0||maxMoves>=LIMIT)throw Error('bad limits');
 const rk=ordinaryBinaryKey(root),nodes=[{s:root,k:rk,parent:-1,a:null,g:0}],seen=new Set([rk]);let best=null,expanded=0,exactHits=0,boundPrunes=0,limited=false;
 function prefix(i){const out=[];while(nodes[i].parent!==-1){out.push(nodes[i].a);i=nodes[i].parent;}return out.reverse();}
 search:for(let i=0;i<nodes.length;i++){
  const {s,k,g}=nodes[i];if(best&&g>=best.length)break;
  if(s.clear){best=prefix(i);break;}
  const r=cache?.records.get(k);
  if(r&&r.action!==BOUND){
   exactHits++;if(g+r.d<=maxMoves&&(!best||g+r.d<best.length))best=[...prefix(i),...cache.suffix(s)];continue;
  }
  if(g>=maxMoves||r&&(g+r.d>maxMoves||best&&g+r.d>=best.length)){if(r)boundPrunes++;continue;}
  expanded++;
  for(const a of game.actions(s)){
   const t=advance(s,a);
   if(t.clear){if(!best||g+1<best.length)best=[...prefix(i),a];continue;}
   if(best&&g+1>=best.length||g+1>=maxMoves)continue;
   const k2=ordinaryBinaryKey(t);if(seen.has(k2))continue;
   if(seen.size>=cap){limited=true;break search;}
   seen.add(k2);nodes.push({s:t,k:k2,parent:i,a,g:g+1});
  }
 }
 if(limited)return {status:'limit',path:[],visited:seen.size,expanded,exactHits,boundPrunes};
 if(cache){
  const lower=best?best.length:maxMoves+1;
  if(learnBounds)for(const n of nodes)cache.lower(n.k,lower-n.g);
  if(best){let s=root;for(let i=0;i<best.length;i++){const a=best[i];cache.exact(ordinaryBinaryKey(s),best.length-i,encodeAction(s,a));s=advance(s,a);}if(!s.clear)throw Error('invalid learned path');}
 }
 return {status:best?'solved':'no-solution-within-depth',path:best??[],visited:seen.size,expanded,exactHits,boundPrunes};
}

// Compact asset: canonical initial key plus 2-byte actions, independent of
// arbitrary piece order. A decoder always checks the full legal replay.
export function encodeOrdinaryAsset(stage,path){
 let s=game.initial(stage);check(s);
 const key=ordinaryBinaryKey(s),bytes=new Uint8Array(path.length*2),v=new DataView(bytes.buffer);
 for(let i=0;i<path.length;i++){v.setUint16(2*i,encodeAction(s,path[i]),true);s=advance(s,path[i]);}
 if(!s.clear)throw Error('asset does not clear');return {key,bytes};
}
export function decodeOrdinaryAsset(k,bytes){
 const n=k.charCodeAt(0),hole=k.charCodeAt(1),ball=k.charCodeAt(2),count=k.charCodeAt(3),point=i=>[i%n,Math.floor(i/n)];
 if(!Number.isInteger(n)||n<2||n>12||hole>=n*n||ball>=n*n||bytes.length%2)throw Error('invalid asset');
 let p=4;const blocks=[];for(let i=0;i<count;i++){const size=k.charCodeAt(p++);if(!size||p+size>k.length)throw Error('bad block length');const cells=[];for(let j=0;j<size;j++){const c=k.charCodeAt(p++);if(c>=n*n)throw Error('bad cell');cells.push(point(c));}blocks.push({fixed:false,cells});}
 if(p!==k.length)throw Error('bad asset key');
 const stage={n,layers:[{holes:[point(hole)],blocks,caves:[]}],ball:{z:0,p:point(ball)},waters:[],stones:[],winds:[]};
 let s=game.initial(stage);if(ordinaryBinaryKey(s)!==k)throw Error('noncanonical asset');
 const path=[],v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 for(let i=0;i<bytes.length;i+=2){const a=decodeAction(s,v.getUint16(i,true));path.push(a);s=advance(s,a);}
 if(!s.clear)throw Error('asset replay failed');return {stage,path,shortest:path.length};
}
