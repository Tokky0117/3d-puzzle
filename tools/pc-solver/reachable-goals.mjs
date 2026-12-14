// Propose exits from real reachable treasure positions on dense boards.
// A no-exit board is a proposal-only relaxation, never an accepted stage.
import {createNaturalGame} from '../layered-test/natural-game.mjs';
const game=createNaturalGame();
const copy=x=>JSON.parse(JSON.stringify(x));
const key=p=>p.join(',');
const inverse=(p,n,t)=>{let q=p.slice();for(let i=0;i<t;i++)q=[q[1],n-1-q[0]];return q;};
export function proposeReachableGoals(stage,{cap=600,horizon=14,minimum=8,maxGoals=3}={}){
 if(!Number.isInteger(cap)||cap<1||!Number.isInteger(horizon)||horizon<0)throw Error('invalid proposal budget');
 const last=stage.layers.length-1,root=game.initial(stage);
 const targets=new Set(stage.layers[last].blocks.filter(b=>!b.fixed&&!b.ice).flatMap(b=>b.cells.map(key)));
 // Start from a legal stable state; the covered original exit cannot affect
 // settlement initially. Remove only the final-layer exit in this relaxation.
 root.layers[last].holes=[];
 const nodes=[{s:root,turn:0,depth:0,parent:-1,a:null}];
 const stateKey=(s,t)=>game.key(s)+'|'+t;
 const seen=new Set([stateKey(root,0)]),first=new Map();
 let expanded=0,limited=false;
 const pathTo=i=>{const out=[];while(nodes[i].parent>=0){out.push(nodes[i].a);i=nodes[i].parent;}return out.reverse();};
 const register=(s,t,i,a,d)=>{
  if(s.failed||s.clear||s.ball.z!==last)return;
  const p=inverse(s.ball.p,s.n,t),k=key(p);
  if(targets.has(k)&&!first.has(k))first.set(k,{goal:p,depth:d,witness:[...pathTo(i),a]});
 };
 // Complete layers are not required: missing proposals are unknown, not impossible.
 outer:for(let i=0;i<nodes.length;i++){
  const {s,turn,depth}=nodes[i];if(depth>=horizon)continue;expanded++;
  for(const a of game.actions(s)){
   const r=game.apply(s,a,{withStart:true});if(!r||r.state.failed||r.state.clear)continue;
   const t=a.kind==='rotate'&&a.z===last?(turn+a.d+4)%4:turn;
   register(r.start,t,i,a,depth+1);
   for(const e of r.events)register(e.state,t,i,a,depth+1);
   register(r.state,t,i,a,depth+1);
   const k=stateKey(r.state,t);if(seen.has(k))continue;
   if(seen.size>=cap){limited=true;break outer;}
   seen.add(k);nodes.push({s:r.state,turn:t,depth:depth+1,parent:i,a});
  }
 }
 const proposals=[],rejected=[];
 for(const p of [...first.values()].sort((a,b)=>b.depth-a.depth)){
  if(p.depth<minimum){rejected.push({goal:p.goal,depth:p.depth,status:'early-reach'});continue;}
  const actual=copy(stage);actual.layers[last].holes=[p.goal];let s;
  try{s=game.initial(actual);}catch{rejected.push({goal:p.goal,depth:p.depth,status:'invalid-start'});continue;}
  let used=0,legal=true;
  for(const a of p.witness){if(s.clear)break;const r=game.apply(s,a);if(!r||r.state.failed){legal=false;break;}s=r.state;used++;}
  if(!legal||!s.clear||used<minimum){rejected.push({goal:p.goal,depth:p.depth,status:!legal?'illegal-witness':s.clear?'short-witness':'not-clear'});continue;}
  proposals.push({goal:p.goal,relaxedDepth:p.depth,witness:p.witness.slice(0,used),stage:actual});
  if(proposals.length>=maxGoals)break;
 }
 return {version:'reachable-goals-v1',status:limited?'limit':'horizon-complete',visited:seen.size,expanded,observedTargets:first.size,proposals,rejected};
}
