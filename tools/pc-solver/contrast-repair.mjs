// Game-specific counterexample-guided proposal experiment.
// Replaying a negative witness only blocks that witness, never proves necessity.
import {createNaturalGame} from '../layered-test/natural-game.mjs';
import {createNaturalPhysics} from '../layered-test/natural-physics.mjs';
import {geometryProposals} from './geometry-repair.mjs';
import {shortestRouteMetrics} from './quality-audit.mjs';
import {certify} from './joint-exact.mjs';
const physics=createNaturalPhysics(),game=createNaturalGame(physics),copy=x=>JSON.parse(JSON.stringify(x)),key=p=>p.join(',');
export function effectLabels(r){
 const out=new Set([...r.events.map(e=>e.kind),...r.proofEvents]),s=r.state,b=s.ball;
 const moved=r.events.some(e=>e.kind==='rise'||e.motions?.some(m=>m.actor==='ball'));
 if(moved&&!s.clear&&!s.failed&&s.heldBy==null){
  const q={z:b.z,p:[b.p[0],b.p[1]+1]};
  if(s.stones.some(o=>o.z===q.z&&key(o.p)===key(q.p))&&physics.passage(s,b,q,'ball')||
     !physics.caveAt(s,b)&&s.layers[b.z].holes.some(p=>key(p)===key(b.p))&&s.stones.some(o=>o.z===b.z+1&&key(o.p)===key(b.p)))out.add('stone-stop');
 }
 return [...out].sort();
}
const mask=(required,ls)=>required.filter(e=>ls.includes(e)).join('|');
export function findEffectPath(stage,required,{cap=12000,horizon=26}={}){
 if(!Number.isInteger(cap)||cap<1||!Number.isInteger(horizon)||horizon<0)throw Error('invalid budget');
 const root=game.initial(stage),nodes=[{s:root,ls:'',parent:-1,a:null,d:0}],seen=new Set([game.key(root)+'|']);
 let expanded=0;
 for(let i=0;i<nodes.length;i++){
  const n=nodes[i];
  if(n.s.clear){if(n.ls===mask(required,required)){const path=[];let j=i;while(nodes[j].parent>=0){path.push(nodes[j].a);j=nodes[j].parent;}return {status:'solved',path:path.reverse(),visited:seen.size,expanded};}continue;}
  if(n.d>=horizon)continue;expanded++;
  for(const a of game.actions(n.s)){
   const r=game.apply(n.s,a,{withStart:true});if(!r||r.state.failed)continue;
   const ls=mask(required,[...n.ls.split('|'),...effectLabels(r)]),k=game.key(r.state)+'|'+ls;
   if(seen.has(k))continue;
   if(seen.size>=cap)return {status:'limit',path:[],visited:seen.size,expanded};
   seen.add(k);nodes.push({s:r.state,ls,parent:i,a,d:n.d+1});
  }
 }
 return {status:'no-effect-solution-within-depth',path:[],visited:seen.size,expanded};
}
const inv=(p,n,t)=>{let q=p.slice();for(let i=0;i<t;i++)q=[q[1],n-1-q[0]];return q;};
export function replayEffect(stage,path){
 let s;try{s=game.initial(stage);}catch{return {status:'invalid-start',steps:0,labels:[],trace:[]};}
 const ls=new Set(),trace=[],turns=stage.layers.map(()=>0);
 function observe(state,step,phase){
  const b=state.ball;if(state.clear)return;
  trace.push({step,phase,z:b.z,p:inv(b.p,state.n,turns[b.z]),held:state.heldBy??null});
 }
 observe(s,0,'initial');
 for(const [i,a] of path.entries()){
  if(s.clear)return {status:'clear',steps:i,labels:[...ls].sort(),trace};
  const r=game.apply(s,a,{withStart:true});if(!r)return {status:'illegal',steps:i,labels:[...ls].sort(),trace};
  if(a.kind==='rotate')turns[a.z]=(turns[a.z]+a.d+4)%4;
  for(const e of effectLabels(r))ls.add(e);
  observe(r.start,i+1,'start');for(const e of r.events)observe(e.state,i+1,e.kind);
  s=r.state;if(s.failed)return {status:'failed',steps:i+1,labels:[...ls].sort(),trace};
 }
 return {status:s.clear?'clear':'not-clear',steps:path.length,labels:[...ls].sort(),trace};
}
function boardKey(s){return JSON.stringify(s.layers.map(l=>[l.holes.map(key).sort(),l.blocks.map(b=>[b.fixed,!!b.ice,b.cells.map(key).sort()])]).concat([s.waters,s.stones]));}
export function contrastProposals(stage,positive,negative,required,{maxShape=4,maxHoles=2}={}){
 const pos=replayEffect(stage,positive),neg=replayEffect(stage,negative);
 if(pos.status!=='clear'||!required.every(e=>pos.labels.includes(e))||neg.status!=='clear'||required.every(e=>neg.labels.includes(e)))throw Error('invalid contrast');
 const candidates=[],seen=new Set([boardKey(stage)]),cell=(z,p)=>z+':'+key(p);
 const pCells=new Set(pos.trace.map(t=>cell(t.z,t.p))),nCells=new Set(neg.trace.map(t=>cell(t.z,t.p)));
 function add(s,edit){
  const k=boardKey(s);if(seen.has(k))return;seen.add(k);
  const pp=replayEffect(s,positive);if(pp.status==='invalid-start')return;
  const nn=replayEffect(s,negative),preserved=pp.status==='clear'&&required.every(e=>pp.labels.includes(e)),blocked=nn.status!=='clear'||required.every(e=>nn.labels.includes(e))||nn.steps>negative.length;
  const contrast=edit.cells.reduce((sum,p)=>sum+Number(nCells.has(cell(edit.z,p))&&!pCells.has(cell(edit.z,p))),0);
  candidates.push({id:candidates.length,stage:s,edit,positive:{status:pp.status,steps:pp.steps,labels:pp.labels},negative:{status:nn.status,steps:nn.steps,labels:nn.labels},preserved,blocked,contrast,score:100*Number(preserved)+40*Number(blocked)+contrast});
 }
 for(let z=0;z<stage.layers.length;z++){
  for(const c of geometryProposals(stage,positive,z,{maxShape}).candidates)add(c.stage,c.edit);
  const l=stage.layers[z],last=z===stage.layers.length-1;
  const forbidden=new Set([...l.blocks.filter(b=>b.fixed).flatMap(b=>b.cells),...(l.caves??[]).flatMap(g=>g.cells.map(c=>c.p))].map(key));
  const cells=Array.from({length:stage.n**2},(_,i)=>[i%stage.n,Math.floor(i/stage.n)]).filter(p=>!forbidden.has(key(p)));
  for(const [i,h] of l.holes.entries()){
   for(const p of cells){if(l.holes.some(q=>key(q)===key(p)))continue;const s=copy(stage);s.layers[z].holes[i]=p;add(s,{kind:'replace-hole',z,cells:[h,p]});}
   if(!last&&l.holes.length>1){const s=copy(stage);s.layers[z].holes.splice(i,1);add(s,{kind:'remove-hole',z,cells:[h]});}
  }
  if(!last&&l.holes.length<maxHoles)for(const p of cells){if(l.holes.some(q=>key(q)===key(p)))continue;const s=copy(stage);s.layers[z].holes.push(p);add(s,{kind:'add-hole',z,cells:[p]});}
 }
 return {positive:pos,negative:neg,candidates};
}
export function proveContrastCandidate(c,required,{cap=8000,horizon=26,min=8}={}){
 const normal=game.solve(game.initial(c.stage),cap,{maxMoves:horizon});
 if(normal.status!=='solved'||normal.path.length<min)return {status:normal.status==='solved'?'below-target':normal.status,normal};
 const effect=certify(c.stage,required,normal.path.length,cap);
 if(effect.status!=='certified')return {status:effect.status,normal,effect};
 const route=shortestRouteMetrics(c.stage,normal.path.length,cap,{perLayer:true});
 return {status:route.status==='solved'?'certified':'route-deferred',normal,effect,route};
}
