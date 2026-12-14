// Conditional shortest exits for one ordinary layer in the fixed world frame.
import {createNaturalGame} from '../layered-test/natural-game.mjs';
const game=createNaturalGame(),key=p=>p.join(',');
export function exitPositions(stage){
 const h=stage.layers[0].holes[0],n=stage.n,positions=new Map();let p=h.slice();
 for(let turn=0;turn<4;turn++){const k=key(p);if(!positions.has(k))positions.set(k,{p:p.slice(),turns:[]});positions.get(k).turns.push(turn);p=[n-1-p[1],p[0]];}
 return [...positions.values()];
}
export function ordinaryExitProfile(stage,{cap=12000,maxMoves=26}={}){
 if(stage.layers.length!==1||stage.layers[0].holes.length!==1||stage.layers[0].blocks.some(b=>b.ice)||stage.layers[0].caves?.length||stage.waters?.length||stage.stones?.length||stage.winds?.length)throw Error('ordinary one layer required');
 if(!Number.isSafeInteger(cap)||cap<1||!Number.isSafeInteger(maxMoves)||maxMoves<0)throw Error('invalid limits');
 const root=game.initial(stage),targets=exitPositions(stage),found=new Map(),nodes=[{s:root,depth:0,parent:-1,a:null}],seen=new Set([game.key(root)]);
 let expanded=0,status='complete-within-depth';
 function path(i){const a=[];while(nodes[i].parent!==-1){a.push(nodes[i].a);i=nodes[i].parent;}return a.reverse();}
 search:for(let i=0;i<nodes.length;i++){
  const node=nodes[i];if(node.s.clear||node.depth>=maxMoves)continue;
  expanded++;
  for(const a of game.actions(node.s)){
   const r=game.apply(node.s,a);if(!r||r.state.failed)continue;const s=r.state,k=game.key(s);if(seen.has(k))continue;
   if(seen.size>=cap){status='limit';break search;}
   seen.add(k);const j=nodes.length;nodes.push({s,depth:node.depth+1,parent:i,a});
   if(s.clear){const p=key(s.ball.p);if(!found.has(p))found.set(p,{status:'solved',shortest:node.depth+1,path:path(j)});if(found.size===targets.length){status='all-exits-solved';break search;}}
  }
 }
 return {status,cap,maxMoves,visited:seen.size,expanded,exits:targets.map(t=>({...t,...(found.get(key(t.p))??{status:status==='limit'?'unknown-limit':'no-solution-within-depth'})}))};
}
