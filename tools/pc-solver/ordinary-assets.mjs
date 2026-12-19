// Ordinary one-layer asset generation. No initially covered exits, no special objects.
import {createNaturalGame} from '../layered-test/natural-game.mjs';
import {geometryMetrics,shortestRouteMetrics,ablationMetrics} from './quality-audit.mjs';
import {assessBlockFirst} from './block-first-policy.mjs';
const game=createNaturalGame(),copy=x=>JSON.parse(JSON.stringify(x));
const key=p=>p.join(','),cmp=(a,b)=>a[1]-b[1]||a[0]-b[0],adj=(a,b)=>Math.abs(a[0]-b[0])+Math.abs(a[1]-b[1])===1;
function rng(seed,index){let x=(seed^Math.imul(index+1,0x9e3779b9))>>>0||1;return ()=>{x^=x<<13;x^=x>>>17;x^=x<<5;return (x>>>0)/4294967296;};}
const pick=(a,r)=>a[Math.floor(r()*a.length)];
function shuffle(a,r){a=a.slice();for(let i=a.length-1;i>0;i--){const j=Math.floor(r()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}
export function assetSettings(options={}){
 const s={n:4,seed:34121,pairs:8,cap:5000,maxMoves:26,qualityCap:5000,qualityMin:8,minSlides:4,minEssentialMovables:2,minPieces:3,maxPieces:5,minShape:1,maxShape:4,minDensity:.5,maxDensity:.75,packAttempts:24,groupSpan:1,...options};
 for(const k of ['n','seed','pairs','cap','maxMoves','qualityCap','qualityMin','minSlides','minEssentialMovables','minPieces','maxPieces','minShape','maxShape','packAttempts','groupSpan'])if(!Number.isSafeInteger(s[k])||s[k]<0)throw Error('invalid '+k);
 if(s.n<2||s.n>12||s.seed>0xffffffff||s.pairs<1||s.cap<1||s.maxMoves<1||s.packAttempts<1||s.groupSpan<1||s.minPieces<1||s.maxPieces<s.minPieces||s.minShape<1||s.maxShape<s.minShape||s.maxShape>s.n*s.n||!(s.minDensity>0&&s.minDensity<=s.maxDensity&&s.maxDensity<1))throw Error('invalid settings');
 if(Math.max(Math.ceil(s.n*s.n*s.minDensity),s.minPieces*s.minShape)>Math.min(Math.floor(s.n*s.n*s.maxDensity),s.n*s.n-2,s.maxPieces*s.maxShape))throw Error('infeasible packing settings');
 return s;
}
function pack(s,r){
 const area=s.n*s.n,targets=[];
 for(let c=s.minPieces;c<=Math.min(s.maxPieces,area);c++)for(let t=Math.max(c*s.minShape,Math.ceil(area*s.minDensity));t<=Math.min(c*s.maxShape,Math.floor(area*s.maxDensity),area-2);t++)targets.push([c,t]);
 if(!targets.length)return null;
 const [count,target]=pick(targets,r),sizes=Array(count).fill(s.minShape);
 for(let left=target-count*s.minShape;left>0;left--){const i=pick(sizes.map((v,i)=>v<s.maxShape?i:-1).filter(i=>i>=0),r);sizes[i]++;}
 let free=Array.from({length:area},(_,i)=>[i%s.n,Math.floor(i/s.n)]),blocks=[];
 function take(p){free=free.filter(q=>key(q)!==key(p));}
 for(const size of sizes.sort((a,b)=>b-a)){
  if(!free.length)return null;const p=pick(free,r),cells=[p];take(p);
  while(cells.length<size){const choices=free.filter(q=>cells.some(p=>adj(p,q)));if(!choices.length)return null;const q=pick(choices,r);cells.push(q);take(q);}
  blocks.push({fixed:false,cells:cells.sort(cmp)});
 }
 blocks.sort((a,b)=>cmp(a.cells[0],b.cells[0]));
 return {blocks,free};
}
// Exact geometry in the fixed gravity frame; do not conflate rotated starts.
export function geometryKey(n,blocks){return n+':'+blocks.map(b=>b.cells.map(key).sort().join(';')).sort().join('|');}
export function stageKey(stage){return geometryKey(stage.n,stage.layers[0].blocks)+':'+key(stage.ball.p)+':'+key(stage.layers[0].holes[0]);}
export function replayAsset(stage,path){
 let state=game.initial(stage),turns=0;
 for(const a of path){const r=game.apply(state,a);if(!r||r.state.failed)throw Error('invalid replay');state=r.state;if(a.kind==='rotate')turns=(turns+a.d+4)%4;}
 if(!state.clear)throw Error('replay did not clear');
 return {exitWorld:state.ball.p.slice(),quarterTurns:turns};
}
export function generateLayout(index,options={},solve=game.solve,{rankPair}={}){
 const s=assetSettings(options);if(!Number.isSafeInteger(index)||index<0||index>0xfffffffe)throw Error('invalid layout index');
 const r=rng(s.seed,index);let layout=null;if(s.groupSpan>1)layout=templatePack(s,index,r);else for(let i=0;i<s.packAttempts&&!layout;i++)layout=pack(s,r);
 if(!layout)return {index,status:'packing-failed',assets:[],counts:{}};
 const {blocks,free}=layout,occupied=new Set(blocks.flatMap(b=>b.cells.map(key)));
 // A stable start must have support in +y; confirm with official initial().
 const starts=free.filter(([x,y])=>y===s.n-1||occupied.has(key([x,y+1])));
 const pairs=shuffle(starts.flatMap(p=>free.filter(h=>key(h)!==key(p)).map(h=>[p,h])),r);
 if(rankPair){
  const ranked=pairs.map(pair=>({pair,score:rankPair(blocks,...pair)}));
  ranked.sort((a,b)=>b.score-a.score);
  pairs.splice(0,pairs.length,...ranked.map(row=>row.pair));
 }
 const assets=[],counts={};let attempted=0,searchVisited=0,qualityVisited=0;
 const add=k=>counts[k]=(counts[k]??0)+1;
 for(const [p,h] of pairs){
  if(attempted>=s.pairs)break;
  const stage={n:s.n,layers:[{holes:[h],blocks:copy(blocks),caves:[]}],ball:{z:0,p},waters:[],stones:[],winds:[]};
  let root;try{root=game.initial(stage);}catch{add('invalid-start');continue;}
  attempted++;const proof=solve(root,s.cap,{maxMoves:s.maxMoves});searchVisited+=proof.visited;add(proof.status);
  if(proof.status!=='solved')continue;
  const d=proof.path.length,witnessSlides=proof.path.filter(a=>a.kind==='move').length;
  const row={id:'ordinary-'+s.n+'-'+s.seed+'-'+index+'-'+attempted,key:stageKey(stage),stage,shortest:d,proof,replay:replayAsset(stage,proof.path),quality:{status:'not-screened'}};
  if(!s.qualityCap)row.quality={status:'disabled'};
  else if(d<s.qualityMin||witnessSlides<s.minSlides)row.quality={status:'below-screen'};
  else{
   const route=shortestRouteMetrics(stage,d,s.qualityCap);qualityVisited+=route.visited??0;
   if(route.status!=='solved'||route.minimumSlides<s.minSlides)row.quality={status:route.status==='solved'?'below-screen':'deferred',route};
   else{
    const audit={geometry:geometryMetrics(stage),route,ablation:ablationMetrics(stage,d,s.qualityCap)};
    for(const o of audit.ablation.objects)qualityVisited+=(o.deletion?.visited??0)+(o.immobilized?.visited??0);
    const review=assessBlockFirst(audit,{minSlides:s.minSlides,minEssentialMovables:s.minEssentialMovables});
    row.quality={status:review.accepted?'accepted':'deferred',audit,review};
   }
  }
  add('quality-'+row.quality.status);assets.push(row);
 }
 return {index,status:'complete',geometryKey:geometryKey(s.n,blocks),freeCells:free.length,eligiblePairs:pairs.length,attempted,counts,searchVisited,qualityVisited,assets};
}

// Generate different placements of a fixed shape multiset. Template selection
// and placement streams are independent so any layout index is resumable.
function templatePack(s,index,r){
 const group=Math.floor(index/s.groupSpan),tr=rng(s.seed,group);
 let template=null;
 for(let i=0;i<s.packAttempts&&!template;i++)template=pack(s,tr);
 if(!template)return null;
 const n=s.n;
 function variants(b){
  let p=b.cells.map(q=>q.slice()),out=[],seen=new Set();
  for(let t=0;t<4;t++){
   const x=Math.min(...p.map(q=>q[0])),y=Math.min(...p.map(q=>q[1]));
   p=p.map(q=>[q[0]-x,q[1]-y]).sort(cmp);const k=p.map(key).join(';');
   if(!seen.has(k)){seen.add(k);out.push(p);}
   p=p.map(([x,y])=>[-y,x]);
  }return out;
 }
 const shapes=template.blocks.map(variants).sort((a,b)=>b[0].length-a[0].length);
 const grid=Array.from({length:n*n},(_,i)=>[i%n,Math.floor(i/n)]);
 for(let attempt=0;attempt<s.packAttempts;attempt++){
  const used=new Set(),blocks=[];
  for(const shape of shapes){
   const choices=[];
   for(const p of shape)for(const [x,y] of grid){
    const cells=p.map(([dx,dy])=>[x+dx,y+dy]);
    if(cells.every(q=>q[0]<n&&q[1]<n&&!used.has(key(q))))choices.push(cells);
   }
   if(!choices.length)break;
   const cells=pick(choices,r).sort(cmp);for(const p of cells)used.add(key(p));blocks.push({fixed:false,cells});
  }
  if(blocks.length===shapes.length){blocks.sort((a,b)=>cmp(a.cells[0],b.cells[0]));return {blocks,free:grid.filter(p=>!used.has(key(p)))};}
 }return null;
}
