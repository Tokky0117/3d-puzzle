// Dense geometry + exact goal search. No placeholder fixed block or random walk.
import {createNaturalGame} from '../layered-test/natural-game.mjs';
import {createNaturalPhysics} from '../layered-test/natural-physics.mjs';
import {geometryMetrics,shortestRouteMetrics,ablationMetrics} from './quality-audit.mjs';
import {assessBlockFirst} from './block-first-policy.mjs';
import {certify as certifyRequired} from './joint-exact.mjs';
import {causalRouteAudit} from './causal-route-audit.mjs';
const physics=createNaturalPhysics(),game=createNaturalGame(physics);
const clone=x=>JSON.parse(JSON.stringify(x)),eq=(a,b)=>a[0]===b[0]&&a[1]===b[1];
const cells=n=>Array.from({length:n*n},(_,i)=>[i%n,Math.floor(i/n)]);
const dirs=[[0,-1],[1,0],[0,1],[-1,0]];
function rng(seed){let x=seed>>>0||1;return ()=>{x^=x<<13;x^=x>>>17;x^=x<<5;return (x>>>0)/4294967296;};}
const pick=(a,R)=>a[Math.floor(R()*a.length)];
const integer=(a,b,R)=>a+Math.floor(R()*(b-a+1));
function shuffle(a,R){a=a.slice();for(let i=a.length-1;i>0;i--){const j=integer(0,i,R);[a[i],a[j]]=[a[j],a[i]];}return a;}
function pack(n,R,{density=[.5,.75],fixed=0,shape=[1,4],minPieces=3,maxPieces=5}={}){
 const area=n*n,target=integer(Math.ceil(area*density[0]),Math.floor(area*density[1]),R);
 const count=integer(minPieces,Math.min(maxPieces,Math.floor(target/shape[0])),R);
 let sizes=Array(count).fill(shape[0]),left=target-count*shape[0];
 while(left>0){const available=sizes.map((s,i)=>s<shape[1]?i:-1).filter(i=>i>=0);if(!available.length)return null;sizes[pick(available,R)]++;left--;}
 const free=cells(n),blocks=[];
 function take(p){free.splice(free.findIndex(q=>eq(q,p)),1);}
 for(let i=0;i<fixed;i++){const p=pick(free,R);if(!p)return null;take(p);blocks.push({fixed:true,cells:[p]});}
 for(const size of sizes.sort((a,b)=>b-a)){
  const p=pick(free,R);if(!p)return null;
  const part=[p];take(p);
  while(part.length<size){
   const options=free.filter(q=>part.some(p=>Math.abs(p[0]-q[0])+Math.abs(p[1]-q[1])===1));
   if(!options.length)return null;const q=pick(options,R);part.push(q);take(q);
  }
  blocks.push({fixed:false,cells:part});
 }
 return {blocks,free};
}
function layout(n,depth,R,config){
 const layers=[],free=[];
 for(let z=0;z<depth;z++){
  const p=pack(n,R,config);if(!p)return null;free.push(p.free);layers.push({holes:[],blocks:p.blocks,caves:[]});
 }
 const s={n,layers,ball:null,waters:[],stones:[],winds:[]};
 const special=config.special??'none';
 if(special!=='none'){
  const z=special==='water'&&depth>1?1:integer(0,depth-1,R);
  const q=pick(free[z],R);if(!q)return null;free[z]=free[z].filter(p=>!eq(p,q));
  if(special==='ice')layers[z].blocks.push({fixed:true,ice:true,cells:[q]});
  else if(special==='cave')layers[z].caves.push({cells:[{p:q,openings:shuffle(dirs,R).slice(0,integer(1,2,R))}]});
  else s[special==='stone'?'stones':'waters'].push({id:1,z,p:q});
 }
 // Hole constraints favor occupied cells: uncovering a hole becomes an actual
 // placement dependency rather than adding permanent dummy obstacles.
 const choices=layers.map((l,z)=>shuffle(l.blocks.filter(b=>!b.fixed).flatMap(b=>b.cells),R));
 for(let z=0;z<depth;z++){
  if(!choices[z].length)return null;
  layers[z].holes=[choices[z][0]];
 }
 const p=pick(free[0],R);if(!p)return null;s.ball={z:0,p};
 try{
  const t=physics.settle(s).state;
  if(t.failed||t.clear||t.ball.z!==0||t.heldBy!=null||t.riseSupport!=null||
     t.waters.length!==s.waters.length||t.stones.length!==s.stones.length||JSON.stringify(t.layers)!==JSON.stringify(s.layers))return null;
  const root={...s,ball:t.ball,waters:t.waters,stones:t.stones};game.initial(root);return {root,choices};
 }catch{return null;}
}
export function denseRun({n=4,depth=1,seed=7813,attempts=200,cap=8000,minimum=8,maximum=18,goalTrials=4,wanted=4,config={},screen={},required=[],causal=false}={}){
 const R=rng(seed),accepted=[],records=[],counts={};const start=Date.now();
 function record(row){counts[row.status]=(counts[row.status]??0)+1;records.push(row);}
 for(let i=0;i<attempts&&accepted.length<wanted;i++){
  const candidate=layout(n,depth,R,config);
  if(!candidate){record({attempt:i,status:'no-stable-layout'});continue;}
  const {root,choices}=candidate;
  for(const goal of choices[depth-1].slice(0,goalTrials)){
   const stage=clone(root);stage.layers[depth-1].holes=[goal];
   let state;try{state=game.initial(stage);}catch{record({attempt:i,status:'invalid-start',stage});continue;}
   const proof=game.solve(state,cap,{maxMoves:maximum});
   const d=proof.path?.length;
   if(proof.status!=='solved'||d<minimum){record({attempt:i,status:proof.status==='solved'?'below-target':proof.status,stage,proof});continue;}
   if(proof.path.filter(a=>a.kind==='move').length<(screen.minSlides??4)){record({attempt:i,status:'too-few-witness-slides',stage,proof});continue;}
   const route=shortestRouteMetrics(stage,d,cap,{perLayer:causal});
   if(route.status!=='solved'||route.minimumSlides<(screen.minSlides??4)){record({attempt:i,status:'route-deferred',stage,proof,route});continue;}
   const audit={geometry:geometryMetrics(stage),route,ablation:ablationMetrics(stage,d,cap)};
   const review=assessBlockFirst(audit,screen);
   if(!review.accepted){record({attempt:i,status:'quality-deferred',stage,proof,audit,review});continue;}
   const effectProof=required.length?certifyRequired(stage,required,d,cap):null;
   if(effectProof&&effectProof.status!=='certified'){record({attempt:i,status:'effect-deferred',stage,proof,audit,review,effectProof});continue;}
   const row={attempt:i,status:'accepted',stage,proof,audit,review,required,effectProof,...(causal?{causal:causalRouteAudit(stage,proof.path)}:{})};record(row);accepted.push(row);break;
  }
 }
 return {version:'dense-goal-v1',settings:{n,depth,seed,attempts,cap,minimum,maximum,goalTrials,wanted,config,screen,required,...(causal?{causal:true}:{})},counts,elapsedMs:Date.now()-start,accepted,records};
}

// Repair only counterfactually flagged blocks, with full reproof after every
// deletion. The original remains an asset; the repair is a separate candidate.
export function repairDeferred(row,{cap=20000,minDensity=.45,minimum=8,maximum=24,maxRepairs=3,screen={},required=[]}={}){
 let current=row;const history=[];
 if(current.review?.accepted)return {status:'already-accepted',row:current,history};
 for(let round=0;round<maxRepairs;round++){
  const objects=current.audit?.ablation?.objects??[];
  const flagged=objects.filter(o=>o.deletion.status==='same-length'&&(o.kind==='fixed'||o.kind==='movable'&&o.immobilized?.status==='same-length'));
  let next=null;
  for(const o of flagged){
   const stage=clone(current.stage);stage.layers[o.z].blocks.splice(o.i,1);
   const g=geometryMetrics(stage);
   if(g.movableDensity<minDensity)continue;
   let root;try{root=game.initial(stage);}catch{continue;}
   const proof=game.solve(root,cap,{maxMoves:maximum});
   if(proof.status!=='solved'||proof.path.length<minimum)continue;
   const d=proof.path.length,route=shortestRouteMetrics(stage,d,cap);
   if(route.status!=='solved'||route.minimumSlides<(screen.minSlides??4))continue;
   const audit={geometry:g,route,ablation:ablationMetrics(stage,d,cap)};
   const review=assessBlockFirst(audit,screen);
   const effectProof=required.length?certifyRequired(stage,required,d,cap):null;
   if(effectProof&&effectProof.status!=='certified')continue;
   const candidate={attempt:row.attempt,status:review.accepted?'accepted':'quality-deferred',stage,proof,audit,review,required,effectProof};
   history.push({removed:{z:o.z,i:o.i,kind:o.kind},previousShortest:current.proof.path.length,newShortest:d,status:candidate.status});
   if(review.accepted)return {status:'accepted',row:candidate,history};
   if(review.reasons.length<current.review.reasons.length||
      review.reasons.length===current.review.reasons.length&&review.unusedMovable+review.sameLengthFixed<current.review.unusedMovable+current.review.sameLengthFixed){
      next=candidate;break;
   }
  }
  if(!next)break;current=next;
 }
 return {status:'quality-deferred',row:current,history};
}

// Fixed candidate pool for matched-order experiments. Every layout and goal
// consumes the same seeded random stream independent of the later ranking.
export function denseCandidatePool({n=4,depth=1,seed=7813,attempts=40,goalTrials=2,config={}}={}){
 const R=rng(seed),candidates=[],failures=[];
 for(let i=0;i<attempts;i++){
  const candidate=layout(n,depth,R,config);
  if(!candidate){failures.push({attempt:i,status:'no-stable-layout'});continue;}
  for(const [j,goal] of candidate.choices[depth-1].slice(0,goalTrials).entries()){
   const stage=clone(candidate.root);stage.layers[depth-1].holes=[goal];
   try{game.initial(stage);}catch{failures.push({attempt:i,goal:j,status:'invalid-start'});continue;}
   candidates.push({id:i+':'+j,attempt:i,goal:j,stage});
  }
 }
 return {settings:{n,depth,seed,attempts,goalTrials,config},candidates,failures};
}
// Same acceptance logic as denseRun. A deferred candidate remains a record.
export function evaluateDenseCandidate(candidate,{cap=8000,minimum=8,maximum=22,screen={},required=[],causal=true}={}){
 const {stage}=candidate,base={id:candidate.id,attempt:candidate.attempt,stage};
 const root=game.initial(stage),proof=game.solve(root,cap,{maxMoves:maximum}),d=proof.path.length;
 if(proof.status!=='solved'||d<minimum)return {...base,status:proof.status==='solved'?'below-target':proof.status,proof};
 if(proof.path.filter(a=>a.kind==='move').length<(screen.minSlides??4))return {...base,status:'too-few-witness-slides',proof};
 const route=shortestRouteMetrics(stage,d,cap,{perLayer:causal});
 if(route.status!=='solved'||route.minimumSlides<(screen.minSlides??4))return {...base,status:'route-deferred',proof,route};
 const audit={geometry:geometryMetrics(stage),route,ablation:ablationMetrics(stage,d,cap)};
 const review=assessBlockFirst(audit,screen);
 if(!review.accepted)return {...base,status:'quality-deferred',proof,audit,review};
 const effectProof=required.length?certifyRequired(stage,required,d,cap):null;
 if(effectProof&&effectProof.status!=='certified')return {...base,status:'effect-deferred',proof,audit,review,effectProof};
 return {...base,status:'accepted',proof,audit,review,required,effectProof,...(causal?{causal:causalRouteAudit(stage,proof.path)}:{})};
}
