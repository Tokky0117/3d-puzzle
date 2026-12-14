// Multi-source forward graph, reverse distance propagation on legal directed edges.
// Ordinary movable-only states, same class. A cap hit is not a proof.
import {createNaturalGame} from '../layered-test/natural-game.mjs';
import {ordinaryBinaryKey} from './ordinary-cache.mjs';
import {ordinaryClassCodec} from './ordinary-class-codec.mjs';
const game=createNaturalGame(),anchor=(s,b)=>Math.min(...b.cells.map(([x,y])=>y*s.n+x));
function policy(s,a){return a.kind==='rotate'?{kind:'rotate',z:0,d:a.d}:{kind:'move',z:0,d:a.d,anchor:anchor(s,s.layers[0].blocks[a.i])};}
function actual(s,p){if(p.kind==='rotate')return p;const i=s.layers[0].blocks.findIndex(b=>anchor(s,b)===p.anchor);if(i<0)throw Error('policy block missing');return {kind:'move',z:0,i,d:p.d};}
export function solveOrdinaryGraph(roots,{cap=50000,maxMoves=20}={}){
 if(!roots.length||!Number.isSafeInteger(cap)||cap<1||!Number.isSafeInteger(maxMoves)||maxMoves<0)throw Error('invalid graph arguments');
 const header=ordinaryClassCodec(ordinaryBinaryKey(roots[0])).header;
 for(const s of roots)if(s.clear||s.failed||s.layers.length!==1||s.ball.z!==0||s.layers[0].holes.length!==1||s.layers[0].blocks.some(b=>b.fixed||b.ice)||s.layers[0].caves?.length||s.stones?.length||s.waters?.length||s.winds?.length||ordinaryClassCodec(ordinaryBinaryKey(s)).header!==header)throw Error('ordinary roots of one class required');
 const nodes=[],seen=new Map(),rootIds=[],goals=[];let expanded=0,edges=0;
 function add(s,g){const k=ordinaryBinaryKey(s);if(seen.has(k))return seen.get(k);if(nodes.length>=cap)return -1;const i=nodes.length;seen.set(k,i);nodes.push({s,g,incoming:[],d:Infinity,next:null});return i;}
 function limit(){return {status:'limit',visited:nodes.length,expanded,edges,results:roots.map(()=>({status:'limit',path:[]}))};}
 for(const s of roots){const i=add(s,0);if(i<0)return limit();rootIds.push(i);}
 for(let i=0;i<nodes.length;i++){
  const n=nodes[i];if(n.g>=maxMoves)continue;expanded++;
  for(const a of game.actions(n.s)){
   const r=game.apply(n.s,a);if(!r||r.state.failed)continue;edges++;
   const p=policy(n.s,a);
   if(r.state.clear){if(n.d===Infinity){n.d=1;n.next=p;goals.push(i);}continue;}
   if(n.g+1>=maxMoves)continue;
   const j=add(r.state,n.g+1);if(j<0)return limit();nodes[j].incoming.push({i,p});
  }
 }
 // Every outgoing action from every node at minimum root depth < maxMoves
 // was inspected. Reverse BFS from one-step-to-goal nodes gives exact root
 // distances within maxMoves, even if motion is not reversible.
 for(let i=0;i<goals.length;i++){const n=nodes[goals[i]];for(const e of n.incoming){const p=nodes[e.i];if(p.d!==Infinity)continue;p.d=n.d+1;p.next=e.p;goals.push(e.i);}}
 const results=roots.map((root,j)=>{
  const d=nodes[rootIds[j]].d;if(d>maxMoves)return {status:'no-solution-within-depth',path:[]};
  let s=root;const path=[];
  for(let left=d;left>0;left--){
   const n=nodes[seen.get(ordinaryBinaryKey(s))];if(!n||n.d!==left||!n.next)throw Error('broken graph policy');
   const a=actual(s,n.next),r=game.apply(s,a);if(!r||r.state.failed)throw Error('illegal graph path');s=r.state;path.push(a);
  }
  if(!s.clear)throw Error('graph path did not clear');return {status:'solved',path};
 });
 return {status:'complete',visited:nodes.length,expanded,edges,results};
}
