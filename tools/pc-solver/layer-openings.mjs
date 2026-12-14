// Assign layer openings from reachable positions, not predefined routes.
// Missing holes are proposal-only terrain. Every completed stage is replayed
// with all permanent holes present from the initial state, then certified separately.
import {createNaturalGame} from '../layered-test/natural-game.mjs';
import {createNaturalPhysics} from '../layered-test/natural-physics.mjs';
const physics=createNaturalPhysics(),game=createNaturalGame(physics),copy=x=>JSON.parse(JSON.stringify(x)),key=p=>p.join(',');
const inv=(p,n,t)=>{let q=p.slice();for(let i=0;i<t;i++)q=[q[1],n-1-q[0]];return q;};
function eventLabels(r){
 const out=new Set([...r.events.map(e=>e.kind),...r.proofEvents]),s=r.state,b=s.ball;
 const moved=r.events.some(e=>e.kind==='rise'||e.motions?.some(m=>m.actor==='ball'));
 if(moved&&!s.clear&&!s.failed&&s.heldBy==null){
  const q={z:b.z,p:[b.p[0],b.p[1]+1]};
  if(s.stones.some(o=>o.z===q.z&&key(o.p)===key(q.p))&&physics.passage(s,b,q,'ball')||
     !physics.caveAt(s,b)&&s.layers[b.z].holes.some(p=>key(p)===key(b.p))&&s.stones.some(o=>o.z===b.z+1&&key(o.p)===key(b.p)))out.add('stone-stop');
 }
 return [...out].sort();
}
function partialRoot(stage,holes){
 const s=copy(stage);
 for(let z=0;z<holes.length;z++)s.layers[z].holes=holes[z];
 // Unassigned original holes are covered initially in dense layouts. Recheck
 // stability with the actual partial board using an identity-rotation-free replay.
 let root;
 try{root=game.initial(s);}catch{return null;}
 for(let z=holes.length;z<s.layers.length;z++)root.layers[z].holes=[];
 return root;
}
function replay(stage,holes,path){
 let s=partialRoot(stage,holes);if(!s)return null;
 let turns=stage.layers.map(()=>0),used=[],maxReached=s.ball.z,labels=new Set();
 for(const a of path){
  if(s.clear)break;
  const r=game.apply(s,a,{withStart:true});if(!r||r.state.failed)return null;
  if(a.kind==='rotate')turns[a.z]=(turns[a.z]+a.d+4)%4;
  for(const e of r.events){maxReached=Math.max(maxReached,e.state.ball.z);labels.add(e.kind);}
  for(const e of eventLabels(r))labels.add(e);
  s=r.state;used.push(a);
 }
 return {s,turns,path:used,maxReached,labels:[...labels].sort()};
}
function reachable(stage,branch,z,{cap,horizon,allowOpenCells,required=[],domain=null}){
 const {s,turns,path}=branch.replay;
 const target=new Set(stage.layers[z].blocks.filter(b=>!b.fixed&&!b.ice).flatMap(b=>b.cells.map(key)));
 const forbidden=new Set(stage.layers[z].blocks.filter(b=>b.fixed||b.ice).flatMap(b=>b.cells.map(key)));
 for(const g of stage.layers[z].caves??[])for(const c of g.cells)forbidden.add(key(c.p));
 const mask=ls=>required.filter(k=>ls.includes(k)).join('|');
 const rootLabels=mask(branch.replay.labels);
 const stateKey=(s,t,ls)=>game.key(s)+'|'+t+(required.length?'|'+ls:'');
 const nodes=[{s,t:turns[z],parent:-1,a:null,d:0,ls:rootLabels}],seen=new Set([stateKey(s,turns[z],rootLabels)]),hits=new Map();
 let expanded=0,limit=false;
 const prefix=i=>{let p=[];while(nodes[i].parent>=0){p.push(nodes[i].a);i=nodes[i].parent;}return [...path,...p.reverse()];};
 function register(state,t,i,a,ls){
  if(state.failed||state.clear||state.ball.z!==z)return;
  const p=inv(state.ball.p,stage.n,t),cell=key(p),k=cell+(required.length?'|'+ls:'');
  if(forbidden.has(cell)||(!allowOpenCells&&!target.has(cell))||(domain&&!domain.has(cell))||hits.has(k))return;
  const witness=prefix(i);if(a)witness.push(a);
  hits.set(k,{p,witness,covered:target.has(cell),ls});
 }
 register(s,turns[z],0,null,rootLabels);
 outer:for(let i=0;i<nodes.length;i++){
  const node=nodes[i];if(node.d+path.length>=horizon)continue;expanded++;
  for(const a of game.actions(node.s)){
   const r=game.apply(node.s,a,{withStart:true});
   if(!r||r.state.failed||r.state.clear)continue;
   const t=a.kind==='rotate'&&a.z===z?(node.t+a.d+4)%4:node.t;
   const ls=mask([...node.ls.split('|'),...eventLabels(r)]);
   register(r.start,t,i,a,ls);for(const e of r.events)register(e.state,t,i,a,ls);register(r.state,t,i,a,ls);
   const k=stateKey(r.state,t,ls);if(seen.has(k))continue;
   if(seen.size>=cap){limit=true;break outer;}
   seen.add(k);nodes.push({s:r.state,t,parent:i,a,d:node.d+1,ls});
  }
 }
 return {visited:seen.size,expanded,limit,hits:[...hits.values()]};
}
export function proposeLayerOpenings(stage,{cap=2400,horizon=24,beam=3,maxGoals=2,minimum=8,allowOpenCells=false,waterPairs=false,required=[],holeDomains=null}={}){
 if(![cap,horizon,beam,maxGoals].every(x=>Number.isInteger(x)&&x>0)||stage.layers.length>3)throw Error('invalid proposal settings');
 const depth=stage.layers.length,initial=replay(stage,[],[]);
 if(holeDomains!==null&&(!Array.isArray(holeDomains)||holeDomains.length!==depth))throw Error('invalid hole domains');
 if(!initial)return {version:'layer-openings-v1',status:'invalid-start',proposals:[],levels:[],visited:0};
 let frontier=[{holes:[],replay:initial}],visited=0,levels=[],proposals=[];
 for(let z=0;z<depth;z++){
  const next=[],record={z,branches:[],replayRejected:0,advanced:0};
  // The total reachable-state budget is split across layers and retained prefixes.
  // A small budget may miss valid assignments; no impossibility inference.
  const remaining=cap-visited,share=Math.floor(remaining/((depth-z)*frontier.length||1));
  if(share<1||!frontier.length)break;
  for(const b of frontier){
   const r=reachable(stage,b,z,{cap:share,horizon,allowOpenCells,required,domain:holeDomains?new Set(holeDomains[z].map(key)):null});visited+=r.visited;
   record.branches.push({holes:b.holes,visited:r.visited,expanded:r.expanded,limit:r.limit,hits:r.hits.map(h=>({p:h.p,depth:h.witness.length,covered:h.covered}))});
   const options=r.hits.map(h=>({holes:[h.p],witness:h.witness,covered:+h.covered}));
   // Water can require distinct descent and ascent openings. These are proposed
   // from observed reachable cells, not fixed coordinates; replay decides legality.
   if(waterPairs&&z<depth-1&&stage.waters.length){
    for(const h of r.hits)for(const other of r.hits){
     if(key(h.p)>=key(other.p))continue;
     for(const t of [h,other])options.push({holes:[h.p,other.p],witness:t.witness,covered:+h.covered+ +other.covered});
    }
   }
   for(const o of options){
    const holes=[...b.holes,o.holes],rr=replay(stage,holes,o.witness);
    if(!rr||z<depth-1&&rr.maxReached<=z||z===depth-1&&(!rr.s.clear||rr.path.length<minimum||!required.every(k=>rr.labels.includes(k)))){
     record.replayRejected++;continue;
    }
    record.advanced++;
    const row={holes,replay:rr,covered:o.covered};
    if(z===depth-1){
     const actual=copy(stage);actual.layers.forEach((l,i)=>l.holes=holes[i]);
     proposals.push({stage:actual,holes,witness:rr.path,labels:rr.labels});
    }else next.push(row);
   }
  }
  levels.push(record);
  if(z===depth-1)break;
  // Prefer a prefix which leaves the treasure in the next layer, with some
  // preparatory movement. Keep distinct hole assignments, not just long paths.
  const score=b=>{
   const r=b.replay,s=r.s;
   const effect=required.filter(k=>r.labels.includes(k)).length;
   const waterPotential=required.includes('rise')&&s.waters.some(w=>w.z===s.ball.z)?4:0;
   return r.path.length+2*r.path.filter(a=>a.kind==='move'&&a.z===z).length+4*(s.ball.z>z)+b.covered+40*effect+waterPotential+(required.includes('rise')&&s.heldBy!=null?8:0);
  };
  next.sort((a,b)=>score(b)-score(a));const distinct=new Set();
  frontier=next.filter(b=>{const k=JSON.stringify([b.holes,...(required.length?[required.filter(e=>b.replay.labels.includes(e))]:[])]);if(distinct.has(k))return false;distinct.add(k);return true;}).slice(0,beam);
 }
 proposals.sort((a,b)=>b.witness.length-a.witness.length);
 const distinct=new Set();
 proposals=proposals.filter(p=>{const k=JSON.stringify(p.holes);if(distinct.has(k))return false;distinct.add(k);return true;}).slice(0,maxGoals);
 return {version:'layer-openings-v1',status:proposals.length?'proposed':'no-proposal',visited,levels,proposals};
}
