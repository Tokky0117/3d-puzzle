import {resolveMoves} from './natural-move-resolution.mjs';
// Experimental game-specific natural gimmick physics. Not wired to prototype 28.
// Fixed +y side gravity and fixed exterior wind sources.
// Rules 0.46. Optional exit overrides are retained only for comparison tests.
export function createNaturalPhysics({windCache=true}={}){
 // Bounded, private cache of immutable wind choices for search only.
 const windLayerCache=new Map(),windLayerCacheLimit=128;
 const clone=v=>JSON.parse(JSON.stringify(v));
 const pos=o=>`${o.z}:${o.p[0]},${o.p[1]}`;
 const same=(a,b)=>pos(a)===pos(b);
 const at=(list,o)=>list.find(v=>same(v,o));
 const hole=(s,o)=>s.layers[o.z].holes.some(p=>p[0]===o.p[0]&&p[1]===o.p[1]);
 const inside=(s,q)=>q.z>=0&&q.z<s.layers.length&&q.p.every(x=>Number.isInteger(x)&&x>=0&&x<s.n);
 const block=(s,q)=>s.layers[q.z].blocks.find(b=>b.cells.some(p=>p[0]===q.p[0]&&p[1]===q.p[1]));
 // Cave groups contain 1 or 2 cells; each cell lists cardinal opening vectors.
 // Vertical passage through caves is deliberately disabled in this experiment.
 const sameP=(a,b)=>a[0]===b[0]&&a[1]===b[1];
 const cardinal=d=>Array.isArray(d)&&d.length===2&&d.every(Number.isInteger)&&Math.abs(d[0])+Math.abs(d[1])===1;
 const caveAt=(s,o)=>(s.layers[o.z]?.caves||[]).flatMap(c=>c.cells).find(cell=>sameP(cell.p,o.p));
 const hasOpening=(cell,d)=>cell.openings.some(v=>sameP(v,d));
 function passage(s,from,to,type){
  const a=caveAt(s,from),b=caveAt(s,to);
  if(!a&&!b)return true;
  if(type!=="ball"||from.z!==to.z)return false;
  const d=[to.p[0]-from.p[0],to.p[1]-from.p[1]];
  return cardinal(d)&&(!a||hasOpening(a,d))&&(!b||hasOpening(b,d.map(v=>-v)));
 }
 function validateCaves(s){
  for(const [z,l] of s.layers.entries()){
   const used=new Set();
   for(const group of l.caves||[]){
    if(!Array.isArray(group.cells)||![1,2].includes(group.cells.length))throw Error("cave size");
    let external=0;
    for(const cell of group.cells){
     const o={z,p:cell.p};
     if(!Array.isArray(cell.p)||cell.p.length!==2||!inside(s,o)||block(s,o)||used.has(pos(o)))throw Error("invalid cave cell");
     used.add(pos(o));
     if(!Array.isArray(cell.openings)||cell.openings.length<1||cell.openings.length>2||!cell.openings.every(cardinal)||new Set(cell.openings.map(String)).size!==cell.openings.length)throw Error("invalid cave openings");
     for(const d of cell.openings){
      const p=[cell.p[0]+d[0],cell.p[1]+d[1]],other=group.cells.find(v=>sameP(v.p,p));
      if(other){if(!Array.isArray(other.openings)||!hasOpening(other,d.map(v=>-v)))throw Error("nonreciprocal cave connection");}
      else external++;
     }
    }
    if(group.cells.length===2){
     const [a,b]=group.cells,d=[b.p[0]-a.p[0],b.p[1]-a.p[1]];
     if(!cardinal(d)||!hasOpening(a,d)||!hasOpening(b,d.map(v=>-v))||external!==2)throw Error("invalid two-cell tunnel");
    }else if(external!==1&&external!==2)throw Error("invalid cave entrance count");
   }
  }
 }
 // A source enters the board at p in direction d. Distance counts grid edges
 // from the exterior source (first cell = 1); sources on one layer share parity.
 const gravity=[0,1],neg=d=>d.map(v=>-v),dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
 const sources=s=>s.winds??s.layers.find(l=>l.winds?.length)?.winds??[];
 function validateWinds(s){
  if(s.winds!==undefined&&s.layers.some(l=>l.winds?.length))throw Error('mixed wind schema');
  if(!s.winds&&s.layers.filter(l=>l.winds?.length).some(l=>JSON.stringify(l.winds)!==JSON.stringify(sources(s))))throw Error('inconsistent legacy wind sources');
  for(const [z,l] of s.layers.entries()){
   let parity=null;const used=new Set();
   if(l.winds!==undefined&&!Array.isArray(l.winds))throw Error("invalid winds");
   for(const w of sources(s)){
    if(!w||!Array.isArray(w.p)||w.p.length!==2||!inside(s,{z,p:w.p})||!cardinal(w.d)||inside(s,{z,p:[w.p[0]-w.d[0],w.p[1]-w.d[1]]}))throw Error("invalid wind source");
    const k=w.p.join(",")+":"+w.d.join(",");
    if(used.has(k))throw Error("duplicate wind source");used.add(k);
    const p=(w.p[0]+w.p[1])%2;
    if(parity!==null&&parity!==p)throw Error("wind source parity");parity=p;
   }
  }
 }
 function traceWindLayer(s,z,field){
  for(const w of sources(s)){
   let p=w.p.slice(),d=w.d.slice(),distance=1;const seen=new Set();
   while(inside(s,{z,p})&&!block(s,{z,p})){
    const q={z,p},cell=caveAt(s,q),incoming=neg(d);
    if(cell&&!hasOpening(cell,incoming))break;
    const outgoing=cell?cell.openings.find(v=>!sameP(v,incoming))??null:d;
    const state=pos(q)+":"+d.join(",");
    if(seen.has(state))break;seen.add(state);
    const k=pos(q),hits=field.get(k)||[];
    hits.push({d:outgoing?outgoing.slice():null,distance});field.set(k,hits);
    if(!outgoing)break;
    d=outgoing;p=[p[0]+d[0],p[1]+d[1]];distance++;
   }
  }
 }
 function windField(s){
  validateWinds(s);const field=new Map();
  for(let z=0;z<s.layers.length;z++)traceWindLayer(s,z,field);
  return field;
 }
 function windChoice(hits=[]){
  if(!hits.length)return {d:null,distance:Infinity,alignment:0};
  const nearest=new Map();let stop=Infinity;
  for(const h of hits){
   if(!h.d){stop=Math.min(stop,h.distance);continue;}
   const k=h.d.join(","),old=nearest.get(k);
   if(!old||h.distance<old.distance)nearest.set(k,h);
  }
  const cancelled=[];
  for(const h of [...nearest.values()]){
   const k=h.d.join(","),opp=neg(h.d).join(","),other=nearest.get(opp);
   if(nearest.has(k)&&other&&other.distance===h.distance){
    nearest.delete(k);nearest.delete(opp);cancelled.push(h);
   }
  }
  const ranked=[...nearest.values()].map(h=>({...h,alignment:dot(h.d,gravity)})).sort((a,b)=>a.distance-b.distance||b.alignment-a.alignment);
  const best=ranked[0],equal=ranked[1];
  const balance=Math.min(stop,...cancelled.map(h=>h.distance));
  // A perpendicular remaining wind can carry an object away from a balance point.
  if(best&&best.distance<=stop&&(!equal||best.distance!==equal.distance||best.alignment!==equal.alignment))return best;
  return {d:null,distance:Math.min(balance,best?.distance??Infinity),alignment:0};
 }
 // Only terrain geometry and exterior source vectors affect this layer's wind.
 // The layer index is included because field keys use world coordinates.
 function cachedLayerChoices(s,z){
  const layer=s.layers[z];
  const k=JSON.stringify([s.n,z,sources(s).map(w=>[w.p,w.d]),
   layer.blocks.map(b=>b.cells),
   (layer.caves??[]).map(g=>g.cells.map(c=>[c.p,c.openings]))]);
  if(windLayerCache.has(k)){
   const old=windLayerCache.get(k);
   windLayerCache.delete(k);windLayerCache.set(k,old);
   return old;
  }
  const field=new Map();traceWindLayer(s,z,field);
  const choices=new Map([...field].map(([p,hits])=>[p,windChoice(hits)]));
  windLayerCache.set(k,choices);
  if(windLayerCache.size>windLayerCacheLimit)windLayerCache.delete(windLayerCache.keys().next().value);
  return choices;
 }
 function rotateLayer(input,z,d){
  if(!Number.isInteger(z)||z<0||z>=input.layers.length||![1,-1].includes(d))throw Error("invalid layer rotation");
  const s=clone(input);validateCaves(s);
  const l=s.layers[z],rot=([x,y])=>d===1?[s.n-1-y,x]:[y,s.n-1-x],vec=([x,y])=>d===1?[-y,x]:[y,-x];
  l.holes=l.holes.map(rot);l.blocks.forEach(b=>b.cells=b.cells.map(rot));
  for(const g of l.caves||[])for(const c of g.cells){c.p=rot(c.p);c.openings=c.openings.map(vec);}
  for(const o of [s.ball,...(s.waters||[]),...(s.stones||[])])if(o.z===z)o.p=rot(o.p);
  validateCaves(s);return s;
 }
 const defaultOptions={nonTreasureExit:'drain',heldExit:'clear'};
 function settle(input,options=defaultOptions){
  return runSettlement(clone(input),options,true);
 }
 // The search passes an owned state from a legal action and needs no replay events.
 function settleForSearch(state,avoidEvent){
  const result=runSettlement(state,defaultOptions,false,avoidEvent);
  return result.events.length||result.proofEvents.length?null:result.state;
 }
 function runSettlement(s,options,recordEvents,avoidEvent){
  if(!["drain","block"].includes(options?.nonTreasureExit)||!["clear","block"].includes(options?.heldExit))throw Error("explicit experimental exit policies required");
  const events=[],proofEvents=[],seen=new Set(),momentum=new Map();
  let cachedWindField;
  const cachedWindLayers=new Map(),useLayerCache=windCache&&!recordEvents;
  function searchWindChoice(o){
   if(!cachedWindLayers.has(o.z))cachedWindLayers.set(o.z,cachedLayerChoices(s,o.z));
   return cachedWindLayers.get(o.z).get(pos(o))??windChoice();
  }
  s.waters??=[];s.stones??=[];s.heldBy??=null;s.clear??=false;s.failed??=false;
  if(s.clear||s.failed)return {state:s,events,proofEvents};
  validateCaves(s);validateWinds(s);
  for(const l of s.layers)for(const b of l.blocks)if(b.ice){if(b.cells.length!==1)throw Error('ice must be one cell');b.fixed=true;}
  const capture=()=>{const w=at(s.waters,s.ball);s.heldBy=w?.id??null;};
  const idSet=(list)=>new Set(list.map(o=>o.id)).size===list.length&&list.every(o=>Number.isInteger(o.id));
  if(!idSet(s.waters)||!idSet(s.stones))throw Error("invalid body IDs");
  const initial=[s.ball,...s.waters,...s.stones];
  if(initial.some(o=>!inside(s,o)||block(s,o)))throw Error("body outside empty cell");
  if([...s.waters,...s.stones].some(o=>caveAt(s,o)))throw Error("non-treasure in cave");
  if(new Set(s.waters.map(pos)).size!==s.waters.length||new Set(s.stones.map(pos)).size!==s.stones.length||s.stones.some(o=>same(o,s.ball)||at(s.waters,o)))throw Error("illegal overlap");
  if(s.heldBy!==null&&!s.waters.some(w=>w.id===s.heldBy&&same(w,s.ball)))throw Error("invalid retained treasure");
  capture();
  // A treasure that has just emerged is supported by its former carrier
  // directly below the opening. Keep support across turns until alignment is lost.
  const support=()=>s.riseSupport!=null&&s.heldBy===null&&s.waters.some(w=>w.id===s.riseSupport&&w.z===s.ball.z+1&&sameP(w.p,s.ball.p));
  const pruneSupport=()=>{if(!support())delete s.riseSupport;};
  pruneSupport();
  const bodies=()=>[
   ...s.waters.map(o=>({type:"water",key:`w:${o.id}`,o,held:s.heldBy===o.id})),
   ...s.stones.map(o=>({type:"stone",key:`s:${o.id}`,o,held:false})),
   ...(s.heldBy===null?[{type:"ball",key:"ball",o:s.ball,held:false}]:[])
  ];
  const dest=(o,kind,d)=>kind==="fall"?{z:o.z+1,p:o.p.slice()}:{z:o.z,p:[o.p[0]+d[0],o.p[1]+d[1]]};
  const outside=q=>q.z===s.layers.length;
  const mayExit=b=>b.type==="ball"|| (b.held?options.heldExit==="clear":options.nonTreasureExit==="drain");
  const event=(kind,extra={})=>{
   if(recordEvents)events.push({kind,...extra,state:clone(s)});
   else if(kind===avoidEvent)events.push(kind);
  };
  function markProof(kind){
   if((recordEvents||kind===avoidEvent)&&!proofEvents.includes(kind))proofEvents.push(kind);
  }
  function boardChanged(){
   // Freezing removes a water permanently. Between freezes, ice only disappears.
   // A board from an earlier ice configuration cannot recur in this settlement.
   seen.clear();
   cachedWindField=undefined;cachedWindLayers.clear();
  }
  function step(kind){
   if(kind==="wind"&&!sources(s).length)return false;
   const bs=bodies().sort((a,b)=>a.key.localeCompare(b.key));
   const map=new Map(bs.map(b=>[pos(b.o),b]));
   const field=kind==="wind"&&!useLayerCache?(cachedWindField??=windField(s)):null;
   const claims=new Map(),breaks=new Map(),directions=new Map(),freezes=[];
   for(const b of bs){
    const choice=kind==="wind"?(useLayerCache?searchWindChoice(b.o):windChoice(field.get(pos(b.o)))):{d:kind==="fall"?null:gravity,distance:0,alignment:0};
    const direction=kind==="fall"?"fall":choice.d?"slide:"+choice.d.join(","):null;
    directions.set(b.key,direction);
    if(kind!=="fall"&&!choice.d)continue;
    const q=dest(b.o,kind,choice.d);
    if(kind==="fall"&&(!hole(s,b.o)||caveAt(s,b.o)||(b.type==="ball"&&support())))continue;
    if(outside(q)){if(!mayExit(b))continue;}
    else {
     if(!inside(s,q)||!passage(s,b.o,q,b.type))continue;
     const obstacle=block(s,q);
     if(obstacle?.ice&&b.type==="water"){freezes.push({b,q});continue;}
     if(obstacle&&!(obstacle.ice&&(b.type==="ball"||b.type==="stone")&&momentum.get(b.key)===direction))continue;
     if(obstacle)breaks.set(b.key,obstacle);
    }
    const proposal={b,q,choice};
    const k=pos(q),list=claims.get(k)||[];list.push(proposal);claims.set(k,list);
   }
   const proposals=[...claims.values()].flat().map(({b,q,choice})=>{
    const next=map.get(pos(q));
    return {id:b.key,target:pos(q),distance:choice.distance,alignment:choice.alignment,occupant:next?.key??null,
     canCapture:!!next&&((b.type==="ball"&&next.type==="water"&&!next.held)||(b.type==="water"&&!b.held&&next.type==="ball"))};
   });
   const destinations=new Map([...claims.values()].flat().map(p=>[p.b.key,p.q]));
   const moving=new Map(resolveMoves(proposals).map(k=>[k,destinations.get(k)]));
   // Resolve ice impacts against the unchanged board. Freezing is a separate
   // microstep: defer ordinary motion, and restart priorities after a freeze.
   const broken=new Set([...moving].filter(([k])=>breaks.has(k)).map(([,q])=>pos(q)));
   const freezing=freezes.filter(({q})=>!broken.has(pos(q)));
   if(freezing.length){
    boardChanged();
    for(const {b} of freezing){
     s.waters=s.waters.filter(w=>w.id!==b.o.id);
     s.layers[b.o.z].blocks.push({fixed:true,ice:true,cells:[b.o.p.slice()]});
     momentum.delete(b.key);
     if(b.held){s.heldBy=null;s.failed=true;}
     event("freeze",{actor:b.key,position:{z:b.o.z,p:b.o.p.slice()}});
    }
    pruneSupport();return true;
   }
   // A mutually approaching unheld treasure/water pair captures at the
   // water's original cell, provided both are unique winning claims.
   const winners=new Map();
   for(const list of claims.values()){
    const ranked=list.slice().sort((a,b)=>a.choice.distance===b.choice.distance?b.choice.alignment-a.choice.alignment:a.choice.distance<b.choice.distance?-1:1);
    const [a,b]=ranked;if(!b||a.choice.distance!==b.choice.distance||a.choice.alignment!==b.choice.alignment)winners.set(a.b.key,a);
   }
   const ballClaim=winners.get("ball");
   if(ballClaim){
    const w=map.get(pos(ballClaim.q)),back=w&&winners.get(w.key);
    if(w?.type==="water"&&!w.held&&back&&same(back.q,ballClaim.b.o)){
     s.ball={z:w.o.z,p:w.o.p.slice()};capture();pruneSupport();momentum.delete("ball");momentum.delete(w.key);
     event("capture",{actor:w.key});return true;
    }
   }
   if(broken.size)boardChanged();
   for(const [k,q] of moving){
    const obstacle=breaks.get(k);if(!obstacle)continue;
    s.layers[q.z].blocks.splice(s.layers[q.z].blocks.indexOf(obstacle),1);
    momentum.delete(k);event("ice-break",{actor:k,position:q});
    if(k.startsWith("s:"))markProof("stone-break");
   }
   for(const b of bs){
    const d=directions.get(b.key);
    if(moving.has(b.key))momentum.set(b.key,d);
    else if(d&&momentum.get(b.key)===d)momentum.delete(b.key);
   }
   if(!moving.size)return false;
   const motions=[];
   const wasHeld=s.heldBy;
   for(const b of bs){
    const q=moving.get(b.key);if(!q)continue;
    if(recordEvents)motions.push({actor:b.key,from:{z:b.o.z,p:b.o.p.slice()},to:outside(q)?null:q});
    if(outside(q)){
     if(b.type==="water")s.waters=s.waters.filter(o=>o.id!==b.o.id);
     if(b.type==="stone")s.stones=s.stones.filter(o=>o.id!==b.o.id);
     if(b.type==="ball"||b.held){s.clear=true;s.heldBy=null;}
    }else{
     if((recordEvents||avoidEvent==="cave-exit")&&b.type==="ball"&&kind!=="fall"&&caveAt(s,b.o)&&!caveAt(s,q)){
      markProof("cave-exit");
     }
     b.o.z=q.z;b.o.p=q.p.slice();
     if(b.held)s.ball={z:q.z,p:q.p.slice()};
    }
   }
   if(!s.clear){capture();s.reached=Math.max(s.reached??0,s.ball.z);}pruneSupport();
   if(wasHeld!==s.heldBy){momentum.delete("ball");if(s.heldBy!==null)momentum.delete(`w:${s.heldBy}`);}
   event(s.clear?"goal":kind,{motions});return true;
  }
  function rise(){
   if(s.heldBy===null||s.ball.z===0)return false;
   const q={z:s.ball.z-1,p:s.ball.p.slice()};
   if(!hole(s,q)||block(s,q)||caveAt(s,q)||at(s.stones,q))return false;
   const from=clone(s.ball),carrier=s.heldBy;s.ball=q;capture();s.riseSupport=carrier;pruneSupport();momentum.delete("ball");
   event("rise",{from,to:q});return true;
  }
  let phase="fall";
  while(!s.clear&&!s.failed){
   const k=JSON.stringify([phase,s.ball,s.waters,s.stones,s.heldBy,s.riseSupport,s.reached,[...momentum.entries()].sort()]);
   if(seen.has(k)){s.failed=true;event("cycle");break;}seen.add(k);
   if(phase==="fall"){if(!step("fall"))phase="wind";continue;}
   if(phase==="wind"){phase=step("wind")?"fall":"slide";continue;}
   if(phase==="slide"){phase=step("slide")?"fall":"rise";continue;}
   if(rise()){phase="fall";continue;}break;
  }
  return {state:s,events,proofEvents};
 }
 return {settle,settleForSearch,rotateLayer,validateCaves,caveAt,passage,validateWinds,windField,windChoice};
}
