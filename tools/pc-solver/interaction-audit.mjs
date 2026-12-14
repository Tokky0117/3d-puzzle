// Game-specific all-shortest milestone diagnostics; no quality threshold or pruning.
import {createNaturalGame} from '../layered-test/natural-game.mjs';
import {createNaturalPhysics} from '../layered-test/natural-physics.mjs';
const physics=createNaturalPhysics(),game=createNaturalGame(physics);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function observations(r){
 const s=r.state,b=s.ball,labels=new Set([...r.events.map(e=>e.kind),...r.proofEvents]);
 const moved=r.events.some(e=>e.motions?.some(m=>m.actor==='ball')||e.kind==='rise');
 if(moved&&!s.clear&&!s.failed&&s.heldBy==null&&(
 s.stones.some(o=>o.z===b.z&&o.p[0]===b.p[0]&&o.p[1]===b.p[1]+1&&physics.passage(s,b,{z:o.z,p:o.p},'ball'))||
 !physics.caveAt(s,b)&&s.layers[b.z].holes.some(q=>same(q,b.p))&&s.stones.some(o=>o.z===b.z+1&&same(o.p,b.p))))labels.add('stone-stop');
 let prev=r.start;
 for(const e of r.events){const next=e.state;
  if(next.clear&&!prev.clear)labels.add('exit:'+prev.ball.z);
  else if(!next.clear&&next.ball.z>prev.ball.z)for(let z=prev.ball.z;z<next.ball.z;z++)labels.add('exit:'+z);
  prev=next;
 }
 return labels;
}
export function interactionAudit(stage,depth,required=[],cap=60000){
 if(!Number.isSafeInteger(depth)||depth<0||!Number.isSafeInteger(cap)||cap<1)throw Error('bad budget');
 const root=game.initial(stage),nodes=[{s:root,d:0,edges:[]}],seen=new Map([[game.key(root),0]]);
 let shortest=null,goals=[],expanded=0;
 for(let i=0;i<nodes.length;i++){
  const n=nodes[i];
  if(n.s.clear){if(shortest===null)shortest=n.d;if(n.d===shortest)goals.push(i);continue;}
  if(n.d>=depth||(shortest!==null&&n.d>=shortest))continue;
  expanded++;
  for(const a of game.actions(n.s)){
   const r=game.apply(n.s,a,{withStart:true});if(!r||r.state.failed)continue;
   const k=game.key(r.state);let j=seen.get(k);
   if(j===undefined){if(nodes.length>=cap)return {status:'incomplete',visited:nodes.length,expanded};j=nodes.length;seen.set(k,j);nodes.push({s:r.state,d:n.d+1,edges:[]});}
   if(nodes[j].d===n.d+1)n.edges.push({j,a,labels:observations(r)});
  }
 }
 if(shortest===null)return {status:'no-solution-within-depth',visited:nodes.length,expanded};
 const optimal=new Set(goals);
 for(let i=nodes.length-1;i>=0;i--)if(nodes[i].edges.some(e=>optimal.has(e.j)))optimal.add(i);
 // DP over prefixes that have not yet encountered each milestone. Min/max
 // counts are independent extrema, not necessarily attained on the same route.
 function milestone(label,layer=null){
  const lo=Array(nodes.length).fill(Infinity),hi=Array(nodes.length).fill(-Infinity);
  lo[0]=hi[0]=0;
  let first=Infinity,last=-Infinity,min=Infinity,max=-Infinity;
  for(let i=0;i<nodes.length;i++){if(!optimal.has(i)||lo[i]===Infinity)continue;
   for(const e of nodes[i].edges){if(!optimal.has(e.j))continue;
    const c=e.a.kind==='move'&&(layer===null||e.a.z===layer)?1:0;
    if(e.labels.has(label)){first=Math.min(first,nodes[e.j].d);last=Math.max(last,nodes[e.j].d);min=Math.min(min,lo[i]+c);max=Math.max(max,hi[i]+c);}
    else{lo[e.j]=Math.min(lo[e.j],lo[i]+c);hi[e.j]=Math.max(hi[e.j],hi[i]+c);}
   }
  }
  return {label,layer,mandatory:goals.every(i=>lo[i]===Infinity),firstStep:first===Infinity?null:first,lastFirstStep:last===-Infinity?null:last,minSlidesThroughFirst:min===Infinity?null:min,maxSlidesThroughFirst:max===-Infinity?null:max};
 }
 const crossMin=Array(nodes.length).fill(Infinity),crossMax=Array(nodes.length).fill(-Infinity);crossMin[0]=crossMax[0]=0;
 for(let i=0;i<nodes.length;i++)if(optimal.has(i))for(const e of nodes[i].edges)if(optimal.has(e.j)){
  const c=e.a.z<nodes[i].s.ball.z?1:0;
  crossMin[e.j]=Math.min(crossMin[e.j],crossMin[i]+c);crossMax[e.j]=Math.max(crossMax[e.j],crossMax[i]+c);
 }
 return {status:'solved',depth:shortest,visited:nodes.length,expanded,effects:required.map(l=>milestone(l)),exits:stage.layers.map((_,z)=>milestone('exit:'+z,z)),upperActionsWhileBallBelow:{min:Math.min(...goals.map(i=>crossMin[i])),max:Math.max(...goals.map(i=>crossMax[i]))}};
}
