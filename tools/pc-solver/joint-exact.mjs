// Exact oracle-based joint route/exit/geometry proposals. Experimental reference,
// not an exhaustive enumerator or a learned model. No fixed strategy templates.
import {createNaturalGame} from '../layered-test/natural-game.mjs';
import {createNaturalPhysics} from '../layered-test/natural-physics.mjs';
import {qualityProfile} from './natural-quality.mjs';
import {boundedSearch,vacancyDependencies,selectDiverse} from './vendor/reasoning-portfolio.mjs';
const physics=createNaturalPhysics(),game=createNaturalGame(physics);
const dirs=[[0,-1],[1,0],[0,1],[-1,0]],copy=x=>JSON.parse(JSON.stringify(x));
const same=(a,b)=>String(a)===String(b);
const rot=(p,n,d)=>d===1?[n-1-p[1],p[0]]:[p[1],n-1-p[0]];
const inv=(p,n,t)=>{for(let i=0;i<t;i++)p=rot(p,n,-1);return p;};
const cell=(z,p)=>[z,...p].join(',');
function rng(seed){let s=seed>>>0||1;return ()=>{s^=s<<13;s^=s>>>17;s^=s<<5;return (s>>>0)/4294967296;};}
const pick=(xs,R)=>xs[Math.floor(R()*xs.length)];
const shuffle=(xs,R)=>{xs=xs.slice();for(let i=xs.length-1;i>0;i--){const j=Math.floor(R()*(i+1));[xs[i],xs[j]]=[xs[j],xs[i]];}return xs;};
const inside=(p,n)=>p.every(x=>x>=0&&x<n);
const allCells=n=>Array.from({length:n*n},(_,i)=>[i%n,Math.floor(i/n)]);
const solid=(s,z,p)=>s.layers[z].blocks.some(b=>b.cells.some(q=>same(p,q)));
const actorAt=(s,z,p)=>[s.ball,...s.waters,...s.stones].some(o=>o&&o.z===z&&same(o.p,p));
export const profiles=[
 {id:'ordinary-one',depth:1,pieces:2,fixed:3,min:4,required:[]},
 {id:'ordinary-two',depth:2,pieces:3,fixed:4,min:5,required:[]},
 {id:'stone-one',depth:1,pieces:2,fixed:3,stones:1,min:4,required:['stone-stop']},
 {id:'stone-two',depth:2,pieces:2,fixed:4,stones:1,min:5,required:['stone-stop']},
 {id:'ice',depth:1,pieces:2,fixed:2,ice:1,min:4,required:['ice-break']},
 {id:'cave',depth:1,pieces:2,fixed:2,caves:1,min:4,required:['cave-exit']},
 {id:'water',depth:2,pieces:2,fixed:4,waters:1,min:5,required:['rise']},
 {id:'freeze',depth:1,pieces:2,fixed:2,waters:1,ice:1,min:4,required:['freeze']},
 {id:'stone-ice',depth:1,pieces:2,fixed:2,stones:1,ice:1,min:4,required:['stone-break']},
 {id:'ordinary-three',depth:3,pieces:3,fixed:5,min:6,required:[]},
];
function geometry(n,p,R){
 const s={n,layers:Array.from({length:p.depth},()=>({holes:[],blocks:[],caves:[]})),ball:null,waters:[],stones:[],winds:[]};
 const free=(z)=>allCells(n).filter(q=>!solid(s,z,q)&&!physics.caveAt(s,{z,p:q})&&!actorAt(s,z,q));
 const put=(z,fixed,ice,size)=>{
  const cells=free(z);if(!cells.length)return false;
  const shape=[pick(cells,R)];
  while(shape.length<size){
   const adjacent=cells.filter(q=>!shape.some(x=>same(q,x))&&shape.some(x=>Math.abs(x[0]-q[0])+Math.abs(x[1]-q[1])===1));
   if(!adjacent.length)break;shape.push(pick(adjacent,R));
  }
  s.layers[z].blocks.push({fixed, ...(ice?{ice:true}:{}),cells:shape});return true;
 };
 // A permanently covered placeholder hole lets the real oracle explore routes
 // before the actual exit coordinate has been assigned.
 const last=p.depth-1;
 if(!put(last,true,false,1))return null;
 s.layers[last].holes=[s.layers[last].blocks[0].cells[0].slice()];
 for(let i=1;i<p.fixed;i++)if(!put(Math.floor(R()*p.depth),true,false,1))return null;
 for(let i=0;i<p.pieces;i++)if(!put(i%p.depth,false,false,(p.minShape??1)+Math.floor(R()*((p.maxShape??3)-(p.minShape??1)+1))))return null;
 for(let i=0;i<(p.ice??0);i++)if(!put(Math.floor(R()*p.depth),true,true,1))return null;
 for(let i=0;i<(p.caves??0);i++){
  const z=Math.floor(R()*p.depth),q=pick(free(z),R);if(!q)return null;
  const d=shuffle(dirs,R),count=1+Math.floor(R()*2);
  s.layers[z].caves.push({cells:[{p:q,openings:d.slice(0,count)}]});
 }
 for(let z=0;z<last;z++){
  const cells=allCells(n).filter(q=>!s.layers[z].blocks.some(b=>b.fixed&&b.cells.some(c=>same(c,q)))&&!physics.caveAt(s,{z,p:q}));
  if(!cells.length)return null;
  s.layers[z].holes=shuffle(cells,R).slice(0,p.waters?2:1);
 }
 let q=pick(free(0),R);if(!q)return null;s.ball={z:0,p:q};
 for(const [field,count] of [['stones',p.stones??0],['waters',p.waters??0]]){
  for(let i=0;i<count;i++){
   const z=field==='waters'&&p.depth>1?1:Math.floor(R()*p.depth),q=pick(free(z),R);
   if(!q)return null;s[field].push({id:i+1,z,p:q});
  }
 }
 // Solve the initial stability constraints using the unmodified physics.
 // No created/destroyed material, held treasure or moved starting layer.
 try{
  const settled=physics.settle(s);
  const t=settled.state;
  if(t.failed||t.clear||t.ball.z!==0||t.heldBy!=null||t.riseSupport!=null||
     t.waters.length!==s.waters.length||t.stones.length!==s.stones.length||
     JSON.stringify(t.layers)!==JSON.stringify(s.layers))return null;
  const stage={...s,ball:t.ball,waters:t.waters,stones:t.stones};
  game.initial(stage);return stage;
 }catch{return null;}
}
function stoneStop(r){
 const s=r.state;
 if(s.clear||s.failed||s.heldBy!=null||!s.stones.length)return false;
 const b=s.ball;
 // Only count actual auto-movement followed by a stone obstruction, not a
 // static neighbor, rotation alone, or closed cave side.
 const moved=r.events.some(e=>e.motions?.some(m=>m.actor==='ball')||e.kind==='rise');
 if(!moved)return false;
 const slide={z:b.z,p:[b.p[0],b.p[1]+1]};
 const down={z:b.z+1,p:b.p.slice()};
 return (s.stones.some(o=>o.z===slide.z&&same(o.p,slide.p))&&physics.passage(s,b,slide,'ball'))||
  (!physics.caveAt(s,b)&&s.layers[b.z].holes.some(q=>same(q,b.p))&&
   s.stones.some(o=>o.z===down.z&&same(o.p,down.p)));
}
function labels(r){
 return [...new Set([...r.events.map(e=>e.kind),...r.proofEvents,...(stoneStop(r)?['stone-stop']:[])])].sort();
}
function replay(stage,path,trace=false){
 let state;try{state=game.initial(stage);}catch{return {status:'invalid-start'};}
 const used=new Set(),executed=[],frames=[];
 const orientation=stage.layers.map(()=>0);
 if(trace)frames.push({step:0,phase:'initial',cells:occupancy(state,orientation),state:copy(state)});
 for(const a of path){
  if(state.clear)break;
  const r=game.apply(state,a,{withStart:true});if(!r)return {status:'illegal'};
  if(r.state.failed)return {status:'failed'};
  executed.push(a);for(const label of labels(r))used.add(label);
  if(trace){
   if(a.kind==='rotate')orientation[a.z]=(orientation[a.z]+a.d+4)%4;
   frames.push({step:executed.length,phase:'action',action:a,cells:occupancy(r.start,orientation),state:copy(r.start)});
   for(const e of r.events)frames.push({step:executed.length,phase:e.kind,event:e,cells:occupancy(e.state,orientation),state:copy(e.state)});
  }
  state=r.state;
 }
 return {status:state.clear?'clear':'not-clear',path:executed,labels:[...used].sort(),frames};
}
function occupancy(s,orientation){
 const out={};const add=(z,p,id)=>{const k=cell(z,inv(p,s.n,orientation[z]));(out[k]??=[]).push(id);};
 for(const [z,l] of s.layers.entries()){
  let movable=0;for(const b of l.blocks){
   const id=b.fixed?(b.ice?'ice':'fixed'):'block:'+z+':'+movable++;
   for(const q of b.cells)add(z,q,id);
  }
  for(const g of l.caves??[])for(const c of g.cells)add(z,c.p,'cave');
 }
 if(!s.clear)add(s.ball.z,s.ball.p,'ball');
 for(const [field,tag] of [['waters','water'],['stones','stone']])for(const a of s[field])add(a.z,a.p,tag+':'+a.id);
 return out;
}
export function certify(stage,required,upper,cap){
 const root=game.initial(stage),normal=game.solve(root,cap,{maxMoves:upper});
 if(normal.status!=='solved')return {status:'unverified',normal};
 const path=normal.path,observed=replay(stage,path);
 if(observed.status!=='clear')throw Error('solver witness replay disagreement');
 const avoid={};
 if(!required.every(e=>observed.labels.includes(e)))return {status:'counterexample',normal,observed};
 for(const e of required){
  if(e==='stone-stop'){
   avoid[e]=boundedSearch(root,{key:game.key,goal:s=>s.clear,cap,maxDepth:path.length,
    successors:function*(s){for(const a of game.actions(s)){const r=game.apply(s,a,{withStart:true});
     if(r&&!r.state.failed&&!stoneStop(r))yield {action:a,state:r.state};}}});
  }else avoid[e]=game.solve(root,cap,{avoidEvent:e,maxMoves:path.length});
  if(avoid[e].status==='solved')return {status:'counterexample',normal,avoid};
  if(avoid[e].status!=='no-solution-within-depth')return {status:'unverified',normal,avoid};
 }
 return {status:'certified',normal,avoid};
}
function profile(stage,proof){
 const path=proof.normal.path,r=replay(stage,path,true),deps=vacancyDependencies(r.frames);
 const meaningful=deps.filter(d=>d.removed.some(x=>x.startsWith('stone:')||x.startsWith('water:')||x==='ice'||x.startsWith('block:')||x==='ball')&&d.entered.some(x=>x==='ball'||x.startsWith('block:')));
 const role=new Map();
 for(const e of meaningful)for(const id of e.removed){const set=role.get(id)??new Set();set.add('vacate-for:'+e.entered.map(x=>x.split(':')[0]).sort().join('+'));role.set(id,set);}
 if(r.labels.includes('stone-stop'))for(const stone of stage.stones){const set=role.get('stone:'+stone.id)??new Set();if(stage.stones.length===1)set.add('stop-ball');role.set('stone:'+stone.id,set);}
 const base=qualityProfile(stage,path),features=[
  'depth:'+stage.layers.length,'length:'+Math.floor(path.length/3),
  ...r.labels.map(e=>'event:'+e),...meaningful.map(e=>'link:'+e.removed.map(x=>x.split(':')[0]).sort().join('+')+'>'+e.entered.map(x=>x.split(':')[0]).sort().join('+')),
  ...stage.layers.flatMap(l=>l.blocks.filter(b=>!b.fixed).map(b=>'shape-size:'+b.cells.length)),
  ...path.map(a=>'action:'+a.kind+':'+a.z)
 ];
 return {quality:{...base,observedVacancyReuses:meaningful.length,
  observedRoleVariety:[...role].map(([id,set])=>({id,roles:[...set].sort()})),
  multiRoleCount:[...role.values()].filter(s=>s.size>1).length,features:[...new Set(features)].sort(),
  interpretation:'path observations, not proof of causality or human enjoyment'},
  causal:{scope:'witness-observation',frames:r.frames,edges:meaningful}};
}
function propose(stage,p,R,{walks=3,horizon=12,cap=5000,maxProofs=4,screen=null}={}){
 const root=game.initial(stage),n=stage.n,last=p.depth-1,records=[];
 let proofs=0;
 for(let w=0;w<walks;w++){
  let state=root,path=[],turn=0,seen=new Set([game.key(root)]),used=new Set(),targets=new Set();
  for(let t=0;t<horizon;t++){
   const options=[];
   for(const a of shuffle(game.actions(state),R).slice(0,9)){
    const r=game.apply(state,a,{withStart:true});
    if(!r||r.state.failed||r.state.clear||seen.has(game.key(r.state)))continue;
    const ls=labels(r);
    const novelty=ls.filter(x=>!used.has(x)).length;
    const priority=R()*3+2*(r.state.ball.z-state.ball.z)+novelty*.3+ls.filter(x=>p.required.includes(x)&&!used.has(x)).length*4+(a.kind==='move'?(p.slideBias??0):0);
    options.push({a,r,ls,priority});
   }
   if(!options.length)break;
   options.sort((a,b)=>b.priority-a.priority);
   const {a,r,ls}=options[0];
   path.push(a);if(a.kind==='rotate'&&a.z===last)turn=(turn+a.d+4)%4;
   state=r.state;seen.add(game.key(state));ls.forEach(e=>used.add(e));
   if(path.length<p.min||!p.required.every(e=>used.has(e)))continue;
   const positions=[...r.events.map(e=>e.state.ball),state.ball].filter(b=>b.z===last);
   for(const b of shuffle(positions,R)){
    if(physics.caveAt(state,b))continue;
    const goal=inv(b.p,n,turn),target=String(goal);
    if(targets.has(target))continue;targets.add(target);
    const actual=copy(stage);actual.layers[last].holes=[goal];
    const witness=replay(actual,path);
    if(witness.status!=='clear'||witness.path.length<p.min||!p.required.every(e=>witness.labels.includes(e))){
     records.push({stage:actual,proposedPath:path.slice(),status:witness.status==='clear'?'intent-mismatch':witness.status});continue;
    }
    const proof=certify(actual,p.required,witness.path.length,cap);proofs++;
    let status=proof.status==='certified'?(proof.normal.path.length<p.min?'below-target':
       !proof.normal.path.some(a=>a.kind==='move')?'rotation-only':'accepted'):proof.status;
    const qualityScreen=status==='accepted'&&screen?screen(actual,proof,p):null;
    if(qualityScreen&&!qualityScreen.accepted)status='quality-deferred';
    records.push({stage:actual,proposedPath:path.slice(),witness,proof,status,...(qualityScreen?{qualityScreen}:{})});
    if(status==='accepted')return {accepted:{stage:actual,proof,...profile(actual,proof),...(qualityScreen?{qualityScreen}:{})},records};
    if(proofs>=maxProofs)return {records};
   }
  }
 }
 return {records};
}
export function generatePool({n=4,seed=8711,attempts=120,perGroup=2,cap=6000,groups=profiles,walks=3,horizon=12,screen=null,maxProofs=4}={}){
 if(!Number.isInteger(n)||n<2||n>12)throw Error('size');
 const R=rng(seed),accepted=[],records=[],counts={};
 const seen=new Set();
 for(const p of groups){
  const start=Date.now();let found=0,attempted=0;
  for(let i=0;i<attempts&&found<perGroup;i++){
   attempted++;const stage=geometry(n,p,R);
   if(!stage){records.push({group:p.id,attempt:i,status:'no-stable-geometry'});continue;}
   const result=propose(stage,p,R,{walks,horizon,cap,screen,maxProofs});
   for(const row of result.records)records.push({group:p.id,attempt:i,...row});
   if(!result.records.length)records.push({group:p.id,attempt:i,status:'no-witness',stage});
   if(result.accepted){
    const k=game.key(game.initial(result.accepted.stage));
    if(seen.has(k))continue;seen.add(k);
    accepted.push({group:p.id,required:p.required,attempt:i,...result.accepted});found++;
   }
  }
  counts[p.id]={attempted,accepted:found,ms:Date.now()-start};
 }
 return {version:'joint-exact-oracle-v1',screened:!!screen,seed,n,counts,accepted,records};
}
export function chooseTrial(pool,count=10){
 return selectDiverse(pool.accepted,count,{group:x=>x.group,features:x=>x.quality.features,
  metrics:x=>[x.quality.observedVacancyReuses,x.quality.multiRoleCount,x.quality.maxPreparationRun,x.quality.actorEffectActions,-x.quality.repeatedInputActions]});
}
export function verifyTrial(rows,cap=60000){
 return rows.map(row=>{
  const proof=certify(row.stage,row.required,row.proof.normal.path.length,cap);
  if(proof.status!=='certified'||proof.normal.path.length!==row.proof.normal.path.length)throw Error('trial reproof failed '+row.group);
  return {group:row.group,shortest:proof.normal.path.length,required:row.required,visited:proof.normal.visited,avoid:proof.avoid};
 });
}
