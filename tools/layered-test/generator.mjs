import {makeEngine} from './engine.mjs';
function makeGenerator(makeEngine){
 const E=makeEngine(),eq=(a,b)=>a[0]===b[0]&&a[1]===b[1],clone=E.clone;
 function audit(stage,path){
  let s=E.initial(stage);
  let holes=stage.layers.map((l,z)=>l.holes.map((p,i)=>({id:z+':'+i,p:p.slice()})));
  const total=holes.flat().map(h=>h.id),ball=new Set(),water=new Set(),supported=new Set(),counts={rotate:0,move:0,insert:0,fall:0,rise:0,slide:0},trajectory=[];
  function mark(set,z,p){const h=holes[z]?.find(h=>eq(h.p,p));if(h)set.add(h.id);}
  for(const a of path){
   const r=E.tryAct(s,a);if(r.status!=='ok')throw Error("invalid replay "+r.status);counts[a.kind]++;
   if(a.kind==='rotate'){let rot=([x,y])=>a.d===1?[stage.n-1-y,x]:[y,stage.n-1-x];holes[a.z].forEach(h=>h.p=rot(h.p));}
   let prev=r.frames[0].state;
   for(const f of r.frames.slice(1)){
    const m=f.ballMove;
    if(m){
     if(m.to===null||m.to.z>m.from.z){mark(ball,m.from.z,m.from.p);counts.fall++;}
     else if(m.to.z<m.from.z){mark(ball,m.to.z,m.to.p);counts.rise++;}
     else {counts.slide++;const b=m.from;const p=E.plan(prev,'fall');if(E.hole(prev.layers[b.z],b.p)&&!p.ball){
       const below=E.waterAt(prev,b.z+1,b.p),same=E.waterAt(prev,b.z,b.p);
       if((below&&!p.water.includes(below.id))||(same&&!p.water.includes(same.id)))mark(supported,b.z,b.p);
     }}
    }
    for(const w of f.waterMoves||[])if(!w.to||w.to.z>w.from.z)mark(water,w.from.z,w.from.p);
    trajectory.push({kind:f.kind,ball:f.state.ball,waters:f.state.waters.length});
    prev=f.state;
   }s=r.state;
  }
  return {clear:s.clear,counts,holeCount:total.length,ballHoles:[...ball].sort(),waterHoles:[...water].sort(),supportedHoles:[...supported].sort(),unusedByBall:total.filter(id=>!ball.has(id)),allHolesUsed:total.every(id=>ball.has(id)),trajectory};
 }
 function rng(seed){let s=seed>>>0;return max=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return Math.floor(s/4294967296*max);};}
 function candidate(options,rand){
  const {n,depth,waterEnabled=false,holesPerLayer=1,blocksPerLayer=2,maxBlockSize=2}=options;
  const point=()=>[rand(n),rand(n)],start=[rand(n),n-1],layers=[];
  for(let z=0;z<depth;z++){
   const holes=[],h=z===depth-1?1:holesPerLayer;
   while(holes.length<h){const p=point();if(!holes.some(q=>eq(q,p)))holes.push(p);}
   let blocks=[],used=new Set(z===0?[String(start)]:[]);
   for(let j=0;j<blocksPerLayer;j++){
    let p=point();if(used.has(String(p)))continue;
    let cells=[p];used.add(String(p));const size=1+rand(maxBlockSize);
    for(let k=1;k<size;k++){const neighbors=cells.flatMap(([x,y])=>[[x+1,y],[x-1,y],[x,y+1],[x,y-1]]).filter(q=>q.every(v=>v>=0&&v<n)&&!used.has(String(q)));if(!neighbors.length)break;const q=neighbors[rand(neighbors.length)];cells.push(q);used.add(String(q));}
    blocks.push({fixed:rand(3)===0,cells});
   }
   layers.push({holes,blocks});
  }
  return {name:"生成候補",n,start,layers,waterEnabled};
 }
 // Canonicalize global x reflection and per-layer block/holes list order, preserving gravity and layer order.
 function fingerprint(stage){
  const variant=reflect=>{const p=([x,y])=>[reflect?stage.n-1-x:x,y].join(',');return JSON.stringify([stage.n,!!stage.waterEnabled,p(stage.start),stage.layers.map(l=>[l.holes.map(p).sort(),l.blocks.map(b=>[!!b.fixed,b.cells.map(p).sort()]).map(JSON.stringify).sort()])]);};
  return [variant(false),variant(true)].sort()[0];
 }
 function generate(options={}){
  const o={seed:1,n:3,depth:2,waterEnabled:false,holesPerLayer:1,blocksPerLayer:2,maxBlockSize:2,minMoves:4,maxMoves:10,required:[],attempts:200,cap:8000,count:1,requireWaterAdvantage:false,...options};
  if(!Number.isInteger(o.n)||o.n<2||o.n>8||!Number.isInteger(o.depth)||o.depth<1||o.depth>3||!Number.isInteger(o.holesPerLayer)||o.holesPerLayer<1||o.holesPerLayer>o.n*o.n||!Number.isInteger(o.blocksPerLayer)||o.blocksPerLayer<0||!Number.isInteger(o.maxBlockSize)||o.maxBlockSize<1||!Number.isInteger(o.attempts)||o.attempts<1||!Number.isInteger(o.count)||o.count<1||!Number.isInteger(o.cap)||o.cap<1||o.minMoves<0||o.maxMoves<o.minMoves)throw Error("invalid generator options");
  if(!o.waterEnabled&&o.depth>1&&o.holesPerLayer>1)throw Error("Multiple holes per layer require rise for strict ball coverage");
  const random=rng(o.seed),seen=new Set(),accepted=[],stats={attempted:0,invalid:0,duplicate:0,unsolvable:0,limit:0,moveRange:0,holes:0,mechanic:0,waterAdvantage:0,accepted:0};
  for(let i=0;i<o.attempts&&accepted.length<o.count;i++){
   stats.attempted++;const st=candidate(o,random);let initial;
   try{initial=E.initial(st);}catch{stats.invalid++;continue;}
   const fp=fingerprint(st);if(seen.has(fp)){stats.duplicate++;continue;}seen.add(fp);
   const sol=E.solve(initial,o.cap);if(sol.status!=="solved"){stats[sol.status==="limit"?"limit":"unsolvable"]++;continue;}
   const k=sol.path.length;if(k<o.minMoves||k>o.maxMoves){stats.moveRange++;continue;}
   const detail=audit(st,sol.path);
   if(!detail.clear||!detail.allHolesUsed||detail.supportedHoles.length>1){stats.holes++;continue;}
   if(o.required.some(m=>!detail.counts[m])){stats.mechanic++;continue;}
   let dry=null;
   if(o.requireWaterAdvantage){
    if(!o.waterEnabled){stats.waterAdvantage++;continue;}
    const x=E.solve(E.initial({...st,waterEnabled:false}),o.cap);
    dry={status:x.status,moves:x.path?.length??null};
    if(x.status==="limit"||x.status==="solved"&&x.path.length<=k){stats.waterAdvantage++;continue;}
   }
   accepted.push({stage:st,shortest:k,path:sol.path,visited:sol.visited,audit:detail,withoutWater:dry,fingerprint:fp});stats.accepted++;
  }
  return {options:o,stats,accepted};
 }
 return {generate,audit,fingerprint};
}
const generator=makeGenerator(makeEngine);
export {makeGenerator,generator};
