// Game-specific witness diagnostics. Not a proof of all-shortest necessity.
import {createNaturalGame} from '../layered-test/natural-game.mjs';
import {createNaturalPhysics} from '../layered-test/natural-physics.mjs';
const physics=createNaturalPhysics(),game=createNaturalGame(physics);
const mod=x=>(x%4+4)%4;
const local=(p,n,o)=>{let q=p.slice();for(let i=0;i<mod(o);i++)q=[q[1],n-1-q[0]];return q.join(',');};
const movable=b=>!b.fixed&&!b.ice;
const cells=(s,z,id,o)=>s.layers[z].blocks.filter(movable)[id].cells.map(p=>local(p,s.n,o)).sort();
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const uniq=a=>[...new Set(a)].sort();
function intent(s,a,o){
 if(a.kind==='rotate')return {...a};
 if(!s.layers[a.z].blocks[a.i]||!movable(s.layers[a.z].blocks[a.i]))throw Error('not movable');
 return {kind:'move',z:a.z,id:s.layers[a.z].blocks.slice(0,a.i).filter(movable).length,d:mod(a.d-o[a.z])};
}
function resolve(s,a,o){
 if(a.kind==='rotate')return a;
 let id=0;const i=s.layers[a.z].blocks.findIndex(b=>movable(b)&&id++===a.id);
 return i<0?null:{kind:'move',z:a.z,i,d:mod(a.d+o[a.z])};
}
function labels(r){
 const s=r.state,b=s.ball;
 const moved=r.events.some(e=>e.motions?.some(m=>m.actor==='ball')||e.kind==='rise');
 const stop=moved&&!s.clear&&!s.failed&&s.heldBy==null&&(
  s.stones.some(o=>o.z===b.z&&o.p[0]===b.p[0]&&o.p[1]===b.p[1]+1&&physics.passage(s,b,{z:o.z,p:o.p},'ball'))||
  !physics.caveAt(s,b)&&s.layers[b.z].holes.some(q=>same(q,b.p))&&s.stones.some(o=>o.z===b.z+1&&same(o.p,b.p)));
 return uniq([...r.events.map(e=>e.kind),...r.proofEvents,...(stop?['stone-stop']:[])]);
}
const special=new Set(['ice-break','freeze','rise','capture','cave-exit','stone-stop','stone-break']);
function execute(s,a,o){
 const raw=resolve(s,a,o),r=raw&&game.apply(s,raw,{withStart:true});if(!r)return null;
 const next=o.slice();if(a.kind==='rotate')next[a.z]=mod(next[a.z]+a.d);
 return {r,o:next,labels:labels(r)};
}
export function causalRouteAudit(stage,path){
 let s=game.initial(stage),o=stage.layers.map(()=>0),prefix=[{s,o}],steps=[],intents=[],visits=[],restores=[];
 const layers=stage.layers.map((_,z)=>({z,moves:0,rotations:0,ballMotionSteps:0,entries:0,upperLayerActionsAfterDescent:0}));
 const positions=stage.layers.flatMap((l,z)=>l.blocks.filter(movable).map((_,id)=>({z,id,history:[{step:0,cells:cells(s,z,id,0)}]})));
 for(const [k,a] of path.entries()){
  if(s.clear||s.failed)throw Error('action after terminal state');
  const step=k+1,t=intent(s,a,o),x=execute(s,t,o);if(!x||x.r.state.failed)throw Error('invalid witness at '+step);
  const {r}=x;intents.push(t);
  if(a.kind==='move')layers[a.z].moves++;else layers[a.z].rotations++;
  if(a.z<s.ball.z)layers[a.z].upperLayerActionsAfterDescent++;
  // Track cells occupied by each piece after the explicit action, before physics.
  // Movable blocks do not move during settlement.
  const occupied=new Map(positions.map(p=>[p.z+':'+p.id,cells(r.start,p.z,p.id,x.o[p.z])]));
  const motionLayers=new Set(),crossings=[];let prev=r.start;
  for(const e of r.events){
   const next=e.state;
   if(!next.clear&&!same(prev.ball,next.ball)){
    motionLayers.add(prev.ball.z);motionLayers.add(next.ball.z);
    if(prev.ball.z!==next.ball.z){crossings.push({from:prev.ball.z,to:next.ball.z});layers[next.ball.z].entries++;}
    visits.push({step,z:next.ball.z,cell:local(next.ball.p,s.n,x.o[next.ball.z]),actor:'ball',occupied});
   }
   for(const [field,actor] of [['waters','water'],['stones','stone']])for(const b of next[field]){
    const old=prev[field].find(q=>q.id===b.id);
    if(old&&!same(old,b))visits.push({step,z:b.z,cell:local(b.p,s.n,x.o[b.z]),actor,occupied});
   }
   if(next.clear&&!prev.clear)motionLayers.add(prev.ball.z);prev=next;
  }
  if(a.kind==='move'){
   const piece=positions.find(p=>p.z===a.z&&p.id===t.id),after=cells(r.state,a.z,t.id,x.o[a.z]);
   for(let i=piece.history.length-2;i>=0;i--){
    const old=piece.history[i];if(!same(old.cells,after))continue;
    const evidence=visits.filter(v=>v.z===a.z&&v.step>old.step&&v.step<step&&old.cells.includes(v.cell)&&!v.occupied.get(a.z+':'+t.id).includes(v.cell)).map(({occupied,...v})=>v);
    restores.push({z:a.z,id:t.id,fromStep:old.step,returnStep:step,evidence});break;
   }
   piece.history.push({step,cells:after});
  }
  for(const z of motionLayers)layers[z].ballMotionSteps++;
  steps.push({step,action:t,ballBefore:s.ball,ballAfter:r.state.clear?null:r.state.ball,labels:x.labels,crossings});
  s=r.state;o=x.o;prefix.push({s,o});
 }
 if(!s.clear)throw Error('witness does not clear');
 const swaps=[];
 for(let i=0;i+1<intents.length;i++){
  const a=intents[i],b=intents[i+1],p=prefix[i];if(same(a,b))continue;
  const first=execute(p.s,b,p.o);let status='first-illegal',effectChanged=null;
  if(first){
   if(first.r.state.clear||first.r.state.failed)status='early-terminal';
   else{
    const second=execute(first.r.state,a,first.o);
    if(!second)status='second-illegal';
    else{
     status=game.key(second.r.state)===game.key(prefix[i+2].s)?'same-endpoint':'different-endpoint';
     const original=uniq([...steps[i].labels,...steps[i+1].labels].filter(l=>special.has(l)));
     const swapped=uniq([...first.labels,...second.labels].filter(l=>special.has(l)));
     effectChanged=!same(original,swapped);
    }
   }
  }
  swaps.push({steps:[i+1,i+2],kinds:[a.kind,b.kind],layers:[a.z,b.z],status,effectChanged});
 }
 const specialSteps=steps.filter(s=>s.labels.some(l=>special.has(l))).map(s=>({step:s.step,action:s.action,labels:s.labels.filter(l=>special.has(l))}));
 return {version:'causal-route-v1',scope:'single legal clearing witness; swaps are local counterfactuals, not global necessity',length:path.length,layers,steps,restores,swaps,specialSteps,
  metrics:{restores:restores.length,restoresWithPassage:restores.filter(r=>r.evidence.length).length,
   testedSwaps:swaps.length,illegalSwaps:swaps.filter(s=>s.status.endsWith('illegal')).length,
   changedEndpointSwaps:swaps.filter(s=>s.status==='different-endpoint').length,sameEndpointSwaps:swaps.filter(s=>s.status==='same-endpoint').length,
   specialChangedSwaps:swaps.filter(s=>s.effectChanged).length,crossLayerSwaps:swaps.filter(s=>s.layers[0]!==s.layers[1]).length,
   specialSteps:specialSteps.length,firstSpecialStep:specialSteps[0]?.step??null,minimumLayerMoves:Math.min(...layers.map(l=>l.moves)),minimumLayerBallMotionSteps:Math.min(...layers.map(l=>l.ballMotionSteps))}};
}
