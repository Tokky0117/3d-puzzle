// Counterexample-guided geometry proposals. Keep all legal variants as assets.
// The old clearing witness is diagnostic only; every variant needs new proof.
import {createNaturalGame} from '../layered-test/natural-game.mjs';
import {shortestRouteMetrics,geometryMetrics} from './quality-audit.mjs';
import {certify} from './joint-exact.mjs';
import {evaluateDenseCandidate} from './dense-goal.mjs';
const game=createNaturalGame(),copy=x=>JSON.parse(JSON.stringify(x)),key=p=>p.join(',');
const dirs=[[0,-1],[1,0],[0,1],[-1,0]],movable=b=>!b.fixed&&!b.ice;
const adj=(a,b)=>Math.abs(a[0]-b[0])+Math.abs(a[1]-b[1])===1;
const inv=(p,n,t)=>{let q=p.slice();for(let i=0;i<t;i++)q=[q[1],n-1-q[0]];return q;};
function connected(cells){
 if(!cells.length)return false;
 const seen=[cells[0]];for(let i=0;i<seen.length;i++)for(const p of cells)if(!seen.includes(p)&&adj(p,seen[i]))seen.push(p);
 return seen.length===cells.length;
}
function trace(stage,path,z){
 let s=game.initial(stage),t=0,visited=new Set(),contact=new Set(),first=null;
 function observe(state){
  for(const o of [state.ball,...state.waters,...state.stones])if(o.z===z){
   visited.add(key(inv(o.p,stage.n,t)));
   for(const d of dirs){const p=[o.p[0]+d[0],o.p[1]+d[1]];if(p.every(v=>v>=0&&v<stage.n))contact.add(key(inv(p,stage.n,t)));}
  }
 }
 observe(s);
 for(const [i,a] of path.entries()){
  const r=game.apply(s,a,{withStart:true});if(!r||r.state.failed)throw Error('invalid source witness');
  if(a.z===z&&a.kind==='rotate')t=(t+a.d+4)%4;
  observe(r.start);for(const e of r.events)if(!e.state.clear)observe(e.state);
  s=r.state;if(first===null&&s.ball.z>=z)first=i+1;
 }
 if(!s.clear)throw Error('source witness not clear');
 return {visited,contact,first:first??0};
}
function replayPrefix(stage,path,z){
 let s=game.initial(stage),steps=0,weakMoves=0,firstWeak=null;
 for(const a of path){
  if(s.clear)break;
  if(a.z===z&&firstWeak===null)firstWeak=steps;
  const r=game.apply(s,a);if(!r||r.state.failed)return {steps,weakMoves,firstWeak,terminal:r?'failed':'illegal',reached:s.ball.z};
  if(a.kind==='move'&&a.z===z)weakMoves++;
  s=r.state;steps++;
 }
 return {steps,weakMoves,firstWeak,terminal:s.clear?'clear':'not-clear',reached:s.ball.z};
}
function stageSignature(s){return JSON.stringify(s.layers.map(l=>l.blocks.map(b=>[b.fixed,!!b.ice,b.cells.map(key).sort()])).concat([s.waters,s.stones]));}
export function geometryProposals(stage,path,z,{maxShape=4,allowSpecial=true}={}){
 const l=stage.layers[z],n=stage.n,traceInfo=trace(stage,path,z),occupied=new Set(l.blocks.flatMap(b=>b.cells.map(key)));
 const actor=new Set([stage.ball,...stage.waters,...stage.stones].filter(o=>o.z===z).map(o=>key(o.p)));
 const cave=new Set((l.caves??[]).flatMap(g=>g.cells.map(c=>key(c.p))));
 const all=Array.from({length:n*n},(_,i)=>[i%n,Math.floor(i/n)]);
 const empty=all.filter(p=>!occupied.has(key(p))&&!actor.has(key(p))&&!cave.has(key(p)));
 const seen=new Set(),out=[];
 function add(next,edit){
  const sig=stageSignature(next);if(seen.has(sig))return;seen.add(sig);
  try{game.initial(next);}catch{return;}
  const replay=replayPrefix(next,path,z);
  const touches=edit.cells.filter(p=>traceInfo.visited.has(key(p))).length;
  const contacts=edit.cells.filter(p=>traceInfo.contact.has(key(p))).length;
  const disrupt=replay.terminal!=='clear'&&replay.steps>=traceInfo.first-1?2:0;
  const score=3*touches+contacts+disrupt-(replay.steps<traceInfo.first-1?5:0);
  out.push({id:out.length,stage:next,edit,replay,score});
 }
 for(const [i,b] of l.blocks.entries()){
  if(!movable(b))continue;
  for(const p of b.cells){
   const remain=b.cells.filter(q=>q!==p);if(!connected(remain))continue;
   for(const q of empty)if(remain.some(v=>adj(v,q))){
    const next=copy(stage);next.layers[z].blocks[i].cells=[...remain,q];add(next,{kind:'reshape',z,i,cells:[p,q]});
   }
   for(const [j,c] of l.blocks.entries())if(j!==i&&movable(c)&&c.cells.length<maxShape&&c.cells.some(q=>adj(p,q))){
    const next=copy(stage);next.layers[z].blocks[i].cells=remain;next.layers[z].blocks[j].cells.push(p);add(next,{kind:'transfer',z,i,j,cells:[p]});
   }
  }
  for(const d of dirs){
   const dest=b.cells.map(p=>[p[0]+d[0],p[1]+d[1]]);
   if(dest.some(p=>p.some(v=>v<0||v>=n)||actor.has(key(p))||cave.has(key(p))||(occupied.has(key(p))&&!b.cells.some(q=>key(q)===key(p)))))continue;
   const next=copy(stage);next.layers[z].blocks[i].cells=dest;add(next,{kind:'translate',z,i,cells:[...b.cells,...dest]});
  }
 }
 if(allowSpecial)for(const field of ['waters','stones'])for(const [i,o] of stage[field].entries())if(o.z===z){
  for(const p of empty){const next=copy(stage);next[field][i].p=p;add(next,{kind:'relocate-'+field,z,i,cells:[o.p,p]});}
 }
 return {z,trace:{visited:[...traceInfo.visited].sort(),contact:[...traceInfo.contact].sort(),first:traceInfo.first},candidates:out};
}
function shuffle(xs,seed){let s=seed>>>0||1;const a=xs.slice();for(let i=a.length-1;i>0;i--){s^=s<<13;s^=s>>>17;s^=s<<5;const j=Math.floor((s>>>0)/4294967296*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}
export function compareGeometryRepair(source,{z,seed=29011,budget=10,cap=6000,minimum=8,maximum=26,required=source.required??[],maxFull=2}={}){
 const start=Date.now(),stage=source.stage,path=source.proof.normal?.path??source.proof.path;
 const original=shortestRouteMetrics(stage,path.length,cap,{perLayer:true});
 if(original.status!=='solved')throw Error('source route unverified');
 if(z===undefined)z=original.layerSlides.reduce((a,b)=>b.minimum<a.minimum?b:a).z;
 const pool=geometryProposals(stage,path,z),poolMs=Date.now()-start;
 const baseline=shuffle(pool.candidates,seed).slice(0,budget);
 const directed=pool.candidates.slice().sort((a,b)=>b.score-a.score||a.id-b.id).slice(0,budget);
 const unique=new Map([...baseline,...directed].map(c=>[c.id,c])),rows=[];
 for(const c of unique.values()){
  const t=Date.now(),root=game.initial(c.stage),proof=game.solve(root,cap,{maxMoves:maximum});
  let status=proof.status,route=null,effect=null,improved=false;
  if(status==='solved'){
   if(proof.path.length<minimum)status='below-target';
   else{
    route=shortestRouteMetrics(c.stage,proof.path.length,cap,{perLayer:true});
    if(route.status!=='solved')status='route-deferred';
    else if(route.layerSlides[z].minimum<=original.layerSlides[z].minimum||route.layerSlides.some((v,i)=>v.minimum<original.layerSlides[i].minimum))status='not-improved';
    else{
     effect=required.length?certify(c.stage,required,proof.path.length,cap):null;
     improved=!effect||effect.status==='certified';status=improved?'improved':'effect-deferred';
    }
   }
  }
  rows.push({...c,status,proof,route,effect,improved,elapsedMs:Date.now()-t});
 }
 const full=[];const best=rows.filter(r=>r.improved).sort((a,b)=>b.route.layerSlides[z].minimum-a.route.layerSlides[z].minimum||b.route.minimumSlides-a.route.minimumSlides||a.id-b.id).slice(0,maxFull);
 for(const r of best){const t=Date.now(),result=evaluateDenseCandidate({id:'repair:'+r.id,stage:r.stage},{cap,minimum,maximum,required});full.push({id:r.id,result,elapsedMs:Date.now()-t});}
 function summary(order){const rs=order.map(c=>rows.find(r=>r.id===c.id));return {ids:rs.map(r=>r.id),tested:rs.length,improved:rs.filter(r=>r.improved).length,fullAccepted:rs.filter(r=>full.some(f=>f.id===r.id&&f.result.status==='accepted')).length,primaryVisited:rs.reduce((s,r)=>s+r.proof.visited,0),estimatedScreenMs:rs.reduce((s,r)=>s+r.elapsedMs,0)};}
 return {version:'geometry-repair-v1',settings:{z,seed,budget,cap,minimum,maximum,required,maxFull},original,trace:pool.trace,poolSize:pool.candidates.length,poolMs,baseline:summary(baseline),directed:summary(directed),rows,full};
}
