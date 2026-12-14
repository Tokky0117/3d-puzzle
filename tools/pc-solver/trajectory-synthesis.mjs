// Inverse layout synthesis from a legal witness: assign connected cell sets
// to all normal movable pieces jointly, rather than locally mutating one piece.
// Trajectory constraints are necessary for reproducing the recorded microstates,
// not necessary for solving the game in general. Exact replay is mandatory.
import {createNaturalGame} from '../layered-test/natural-game.mjs';
import {effectLabels} from './contrast-repair.mjs';
import {evaluateDenseCandidate} from './dense-goal.mjs';
const game=createNaturalGame(),copy=x=>JSON.parse(JSON.stringify(x));
const key=p=>p.join(','),movable=b=>!b.fixed&&!b.ice;
const dirs=[[0,-1],[1,0],[0,1],[-1,0]],mod=x=>(x%4+4)%4;
const local=(p,n,t)=>{let q=p.slice();for(let i=0;i<mod(t);i++)q=[q[1],n-1-q[0]];return q;};
const add=(p,q)=>[p[0]+q[0],p[1]+q[1]],sub=(p,q)=>[p[0]-q[0],p[1]-q[1]],inside=(p,n)=>p.every(x=>x>=0&&x<n);
function boardKey(s){return JSON.stringify(s.layers.map(l=>l.blocks.filter(movable).map(b=>b.cells.map(key).sort())));}
export function extractTrajectory(stage,path){
 const pieces=stage.layers.flatMap((l,z)=>l.blocks.filter(movable).map((b,id)=>({z,id,size:b.cells.length,anchor:b.cells[0],original:b.cells})));
 let s=game.initial(stage),turns=stage.layers.map(()=>0),frames=[],labels=new Set(),crossings=[];
 function frame(state,step,phase,stable){
  const offsets=pieces.map(p=>sub(local(state.layers[p.z].blocks.filter(movable)[p.id].cells[0],state.n,turns[p.z]),p.anchor));
  const forbidden=stage.layers.map(()=>new Set()),stops=[];
  const owner=stage.layers.map(()=>new Map());
  for(const [i,p] of pieces.entries())for(const q of p.original)owner[p.z].set(key(add(q,offsets[i])),i);
  for(const [z,l] of state.layers.entries()){
   for(const b of l.blocks.filter(b=>!movable(b)))for(const q of b.cells)forbidden[z].add(key(local(q,state.n,turns[z])));
   for(const g of l.caves??[])for(const c of g.cells)forbidden[z].add(key(local(c.p,state.n,turns[z])));
  }
  const actors=[...(!state.clear?[state.ball]:[]),...state.waters,...state.stones];
  for(const a of actors){
   forbidden[a.z].add(key(local(a.p,state.n,turns[a.z])));
   if(!stable||state.clear)continue;
   const q=[a.p[0],a.p[1]+1],checks=[{z:a.z,p:q,kind:'slide-stop'}];
   if(state.layers[a.z].holes.some(p=>key(p)===key(a.p))&&a.z+1<state.layers.length)checks.push({z:a.z+1,p:a.p,kind:'fall-stop'});
   if(state.heldBy!=null&&a===state.ball&&a.z>0&&state.layers[a.z-1].holes.some(p=>key(p)===key(a.p)))checks.push({z:a.z-1,p:a.p,kind:'rise-stop'});
   for(const c of checks){if(!inside(c.p,state.n))continue;const p=local(c.p,state.n,turns[c.z]),i=owner[c.z].get(key(p));if(i!==undefined)stops.push({piece:i,p:sub(p,offsets[i]),kind:c.kind});}
  }
  frames.push({step,phase,offsets,forbidden:forbidden.map(x=>[...x].sort()),stops});
 }
 frame(s,0,'initial',true);
 for(const [i,a] of path.entries()){
  if(s.clear)throw Error('action after clear');
  const r=game.apply(s,a,{withStart:true});if(!r||r.state.failed)throw Error('invalid trajectory');
  if(a.kind==='rotate')turns[a.z]=mod(turns[a.z]+a.d);
  frame(r.start,i+1,'start',false);let prev=r.start;
  for(const e of r.events){
   if(!e.state.clear&&e.state.ball.z!==prev.ball.z)crossings.push({step:i+1,kind:e.kind,from:prev.ball.z,to:e.state.ball.z});
   frame(e.state,i+1,e.kind,false);prev=e.state;
  }
  for(const l of effectLabels(r))labels.add(l);
  s=r.state;frame(s,i+1,'settled',true);
 }
 if(!s.clear)throw Error('trajectory not clearing');
 return {pieces,frames,labels:[...labels].sort(),crossings};
}
function shapes(n,allowed,size,must){
 const result=[],seen=new Set(),walk=(cells)=>{
  const k=cells.map(key).sort().join('|');if(seen.has(k))return;seen.add(k);
  if(cells.length===size){if(must.every(p=>cells.some(q=>key(q)===p)))result.push(cells);return;}
  for(const p of cells)for(const d of dirs){const q=add(p,d);if(inside(q,n)&&allowed.has(key(q))&&!cells.some(v=>key(v)===key(q)))walk([...cells,q]);}
 };
 for(const p of allowed)walk([p.split(',').map(Number)]);
 return result;
}
function random(seed){let x=seed>>>0||1;return ()=>{x^=x<<13;x^=x>>>17;x^=x<<5;return (x>>>0)/4294967296;};}
function shuffle(xs,R){const a=xs.slice();for(let i=a.length-1;i>0;i--){const j=Math.floor(R()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}
export function synthesizeTrajectory(stage,trace,{mode='trajectory',seed=34111,cap=3000,wanted=6}={}){
 if(!['initial','trajectory','contacts'].includes(mode)||!Number.isInteger(cap)||cap<1||!Number.isInteger(wanted)||wanted<1)throw Error('invalid synthesis settings');
 const frames=mode==='initial'?trace.frames.slice(0,1):trace.frames,n=stage.n,pieces=trace.pieces,R=random(seed),all=Array.from({length:n*n},(_,i)=>[i%n,Math.floor(i/n)]);
 const original=boardKey(stage),domains=pieces.map((p,i)=>{
  const forbidden=frames.map(f=>new Set(f.forbidden[p.z]));
  const allowed=new Set(all.filter(q=>frames.every((f,j)=>{const v=add(q,f.offsets[i]);return inside(v,n)&&!forbidden[j].has(key(v));})).map(key));
  const must=mode==='contacts'?[...new Set(frames.flatMap(f=>f.stops.filter(s=>s.piece===i).map(s=>key(s.p))))]:[];
  const options=shuffle(shapes(n,allowed,p.size,must),R);
  return {i,allowed:[...allowed].sort(),must:must.sort(),options};
 });
 const order=domains.slice().sort((a,b)=>a.options.length-b.options.length||a.i-b.i);
 const assigned=new Map(),results=[],seen=new Set([original]);let nodes=0,complete=0,invalid=0,limited=false;
 function compatible(i,cells,j,other){
  if(pieces[i].z!==pieces[j].z)return true;
  for(const f of frames){const used=new Set(other.map(q=>key(add(q,f.offsets[j]))));if(cells.some(q=>used.has(key(add(q,f.offsets[i])))))return false;}return true;
 }
 function dfs(depth){
  if(results.length>=wanted||limited)return;
  if(depth===order.length){
   complete++;const s=copy(stage);for(const [i,p] of pieces.entries())s.layers[p.z].blocks.filter(movable)[p.id].cells=assigned.get(i);
   const k=boardKey(s);if(seen.has(k))return;seen.add(k);
   try{game.initial(s);}catch{invalid++;return;}
   results.push(s);return;
  }
  const d=order[depth];
  for(const cells of d.options){if(nodes>=cap){limited=true;return;}nodes++;
   if([...assigned].some(([j,other])=>!compatible(d.i,cells,j,other)))continue;
   assigned.set(d.i,cells);dfs(depth+1);assigned.delete(d.i);
   if(results.length>=wanted||limited)return;
  }
 }
 dfs(0);
 return {mode,seed,cap,wanted,nodes,complete,invalid,status:limited?'limit':results.length>=wanted?'wanted':'exhausted',domains:domains.map(d=>({i:d.i,allowed:d.allowed,must:d.must,options:d.options.length})),stages:results};
}
export function replaySynthesis(stage,path,required=[]){
 let s;try{s=game.initial(stage);}catch{return {status:'invalid-start',steps:0,labels:[]};}
 const labels=new Set();
 for(const [i,a] of path.entries()){
  if(s.clear)return {status:'clear',steps:i,labels:[...labels].sort(),required:required.every(x=>labels.has(x))};
  const r=game.apply(s,a,{withStart:true});if(!r||r.state.failed)return {status:r?'failed':'illegal',steps:i,labels:[...labels].sort()};
  for(const l of effectLabels(r))labels.add(l);s=r.state;
 }
 return {status:s.clear?'clear':'not-clear',steps:path.length,labels:[...labels].sort(),required:required.every(x=>labels.has(x))};
}
export function compareTrajectory(stage,path,{required=[],seed=34111,cap=3000,wanted=6,proofCap=6000,minimum=8,maximum=26,maxProofs=2}={}){
 let t=Date.now();const trace=extractTrajectory(stage,path),traceMs=Date.now()-t,arms=[];
 for(const mode of ['initial','trajectory','contacts']){
  t=Date.now();const pool=synthesizeTrajectory(stage,trace,{mode,seed,cap,wanted}),synthesisMs=Date.now()-t;
  t=Date.now();const rows=pool.stages.map((stage,i)=>({i,stage,replay:replaySynthesis(stage,path,required)})),replayMs=Date.now()-t;
  const eligible=rows.filter(r=>r.replay.status==='clear'&&r.replay.required&&r.replay.steps>=minimum).slice(0,maxProofs);
  for(const row of eligible){t=Date.now();row.proof=evaluateDenseCandidate({id:mode+':'+row.i,stage:row.stage},{cap:proofCap,minimum,maximum,required});row.proofMs=Date.now()-t;}
  arms.push({mode,pool:{...pool,stages:undefined},rows,synthesisMs,replayMs,summary:{proposed:rows.length,clears:rows.filter(r=>r.replay.status==='clear').length,effectClears:rows.filter(r=>r.replay.status==='clear'&&r.replay.required).length,proved:eligible.length,accepted:eligible.filter(r=>r.proof.status==='accepted').length,primaryVisited:eligible.reduce((n,r)=>n+r.proof.proof.visited,0),elapsedMs:(mode==='initial'?0:traceMs)+synthesisMs+replayMs+eligible.reduce((n,r)=>n+r.proofMs,0)}});
 }
 return {version:'trajectory-synthesis-v1',settings:{required,seed,cap,wanted,proofCap,minimum,maximum,maxProofs},trace,traceMs,arms};
}
